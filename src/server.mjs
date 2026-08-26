import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { access, readFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WeChatAdapter } from './adapters/wechat-adapter.mjs'
import { WebAdapter } from './adapters/web-adapter.mjs'
import { ChannelRouter } from './channel-router/channel-router.mjs'
import { MiaoMiaoCore } from './core/miaomiao-core.mjs'
import { MIAOMIAO_IDENTITY } from './identity/persona.mjs'
import { ConversationMemory } from './memory/conversation-memory.mjs'
import { ModelGatewayRouter } from './model-gateway/model-gateway-router.mjs'
import { StateStore } from './state/state-store.mjs'
import { AppError, cleanText, safeId } from './shared/validation.mjs'
import { loadAppConfig } from './infrastructure/config/app-config.mjs'
import { createLogger } from './infrastructure/logging/logger.mjs'
import { createHealthService } from './infrastructure/health/health-service.mjs'
import { DatabaseRuntime } from './infrastructure/database/db.mjs'
import { PlatformStore } from './infrastructure/database/platform-store.mjs'
import { WechatAccountService } from './channels/wechat-ilink/account-service.mjs'
import { WechatWorkerManager } from './channels/wechat-ilink/worker-manager.mjs'
import { handleWechatChannelApi } from './api/wechat-channels.mjs'
import { handleAgentsApi } from './api/agents.mjs'
import { handleSessionsApi } from './api/sessions.mjs'
import { handlePlatformApi } from './api/platform.mjs'
import { handleModelsApi } from './api/models.mjs'
import { handleMessagesApi } from './api/messages.mjs'
import { MessagePipeline } from './core/pipeline.mjs'
import { AgentRuntime } from './agent-center/runtime/agent-runtime.mjs'
import { AgentRouter } from './agent-center/router/agent-router.mjs'
import { ToolRegistry } from './agent-center/tools/tool-registry.mjs'
import { handlePersonalWechatApi } from './api/personal-wechat.mjs'
import { migrate as runSqlMigrate } from './infrastructure/database/migrate.mjs'
import { DesktopInstanceManager } from './desktop/instance-manager.mjs'
import { NativeDesktopRunner } from './desktop/native-desktop-runner.mjs'
import { attachVncWebSocketProxy } from './desktop/vnc-websocket-proxy.mjs'
import {
  attachXpraWebSocketGateway,
  handleXpraHttpGateway,
} from './desktop/xpra-gateway.mjs'
import { RemoteViewService } from './desktop/remote-view.mjs'
import { PersonalWechatService } from './channels/personal-wechat/service.mjs'
import { WechatObserver } from './channels/personal-wechat/observer/wechat-observer.mjs'
import { WechatExecutor } from './channels/personal-wechat/executor/wechat-executor.mjs'
import { PersonalWechatWorkerManager } from './channels/personal-wechat/worker-manager.mjs'
import {
  parsePersonalWechatV2Allowlist,
  SystemdPersonalWechatRuntimeController,
} from './channels/personal-wechat/runtime-controller.mjs'
import { channelMessageFromWebDebug } from './adapters/web-channel-message.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const publicDir = resolve(process.env.MIAOMIAO_PUBLIC_DIR || join(here, '..', 'public'))
const dataDir = resolve(process.env.MIAOMIAO_DATA_DIR || join(here, '..', 'data'))
const appConfig = loadAppConfig(process.env)
const host = appConfig.service.host
const port = appConfig.service.port
const maxBodyBytes = 64 * 1024
const rateBuckets = new Map()
const logger = createLogger({ service: appConfig.service.name, level: appConfig.service.logLevel })

function securityHeaders(contentType = 'application/json; charset=utf-8') {
  return {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
  }
}

function sendJson(response, status, body, extraHeaders = {}) {
  response.writeHead(status, { ...securityHeaders(), ...extraHeaders })
  response.end(JSON.stringify(body))
}

function clientIp(request) {
  const forwarded = request.headers['x-forwarded-for']
  return String(forwarded || request.socket.remoteAddress || 'unknown').split(',')[0].trim()
}

function rateAllowed(key, limit, windowMs) {
  const now = Date.now()
  const bucket = rateBuckets.get(key)
  if (!bucket || now - bucket.startedAt >= windowMs) {
    rateBuckets.set(key, { startedAt: now, count: 1 })
    return true
  }
  bucket.count += 1
  return bucket.count <= limit
}

async function readJson(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maxBodyBytes) throw new AppError('请求内容过大', 413, 'body_too_large')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  } catch {
    throw new AppError('JSON 格式无效', 400, 'invalid_json')
  }
}

async function handleApi(runtime, request, response, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/'

  if (request.method === 'GET' && (path === '/health' || path === '/api/health')) {
    return sendJson(response, 200, {
      ...runtime.health.report(),
      identity: MIAOMIAO_IDENTITY,
      architecture: 'modular-monolith',
      layers: ['AgentCenter', 'Channel Adapters', 'Platform Gateway', 'Identity', 'Safety'],
      primaryFlow: 'channel -> channel-message -> agent-router -> agent-runtime -> channel-response',
      agentCenter: 'online',
      model: runtime.gateway.model,
      deepseekConfigured: runtime.gateway.configured,
      time: new Date().toISOString(),
    })
  }

  if (request.method === 'GET' && path === '/v1/status') {
    return sendJson(response, 200, {
      agent: MIAOMIAO_IDENTITY,
      core: 'online',
      modelGateway: runtime.gateway.configured ? 'online' : 'not-configured',
      adapters: {
        wechat: { status: 'online', role: 'primary-channel' },
        web: { status: 'online', role: 'console' },
      },
    })
  }

  if (request.method === 'POST' && path === '/v1/chat') {
    if (!rateAllowed(`web:${clientIp(request)}`, 20, 10 * 60_000)) {
      return sendJson(response, 429, { error: 'rate_limited', message: '请求过于频繁，请稍后再试' })
    }
    const body = await readJson(request)
    const text = cleanText(body?.message ?? body?.content, 4000)
    if (!text) throw new AppError('请输入消息', 400, 'message_required')
    const sessionId = safeId(body?.sessionId)
    const channelMessage = channelMessageFromWebDebug({
      sessionId,
      text,
    })
    const agentId = cleanText(body?.agentId, 128) || null
    const { reply } = await runtime.agentRouter.handle(channelMessage, { agentId })
    return sendJson(response, 200, runtime.web.toHttpReply(reply))
  }

  const legacyBridgePath = path === '/bridge/test'
    || path === '/bridge/register'
    || path === '/wechat/message'
    || path === '/v1/bridge/register'
    || path === '/v1/channel/messages'
    || path === '/v1/wechat/inbound'
    || path === '/v1/wechat/outbox'
    || path === '/v1/wechat/ack'
    || /^\/v1\/wechat\/outbox\/[^/]+\/ack$/.test(path)
  if (legacyBridgePath) {
    return sendJson(response, 410, {
      error: 'legacy_android_bridge_removed',
      message: 'Android Bridge 链路已下线，请使用 Channel Account + WeChat iLink 接入。',
    })
  }

  const wechatHandled = await handleWechatChannelApi(runtime, request, response, url)
  if (wechatHandled !== false || response.writableEnded) return true

  const agentsHandled = await handleAgentsApi(runtime, request, response, url)
  if (agentsHandled !== false || response.writableEnded) return true

  const sessionsHandled = await handleSessionsApi(runtime, request, response, url)
  if (sessionsHandled !== false || response.writableEnded) return true

  const platformHandled = await handlePlatformApi(runtime, request, response, url)
  if (platformHandled !== false || response.writableEnded) return true

  const modelsHandled = await handleModelsApi(runtime, request, response, url)
  if (modelsHandled !== false || response.writableEnded) return true

  const messagesHandled = await handleMessagesApi(runtime, request, response, url)
  if (messagesHandled !== false || response.writableEnded) return true

  const personalHandled = await handlePersonalWechatApi(runtime, request, response, url)
  if (personalHandled !== false || response.writableEnded) return true

  return false
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

async function serveStatic(response, pathname, headOnly = false) {
  const normalized = pathname === '/' ? '/index.html' : pathname
  let filePath = resolve(publicDir, `.${normalized}`)
  if (normalized.startsWith('/novnc/')) {
    const relative = normalized.replace(/^\/novnc\//, '')
    if (!relative || relative.includes('..')) return false
    const novncRoot = resolve(here, '..', 'node_modules', '@novnc', 'novnc')
    const publicNovncPath = resolve(publicDir, 'novnc', relative)
    try {
      await access(publicNovncPath)
      filePath = publicNovncPath
    } catch {
      filePath = resolve(novncRoot, relative)
      if (!filePath.startsWith(novncRoot)) return false
    }
  } else if (!filePath.startsWith(`${publicDir}\\`) && !filePath.startsWith(`${publicDir}/`)) {
    return false
  }
  try {
    const content = await readFile(filePath)
    const contentType = mimeTypes[extname(filePath)] || 'application/octet-stream'
    const headers = securityHeaders(contentType)
    if (normalized.startsWith('/novnc/')) {
      delete headers['X-Frame-Options']
      headers['Content-Security-Policy'] =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"
    }
    headers['Cache-Control'] = /\.(webp|png|svg|ico)$/.test(filePath) ? 'public, max-age=2592000' : 'no-cache'
    response.writeHead(200, headers)
    response.end(headOnly ? undefined : content)
    return true
  } catch {
    return false
  }
}

export async function buildRuntime(options = {}) {
  const runtimeDataDir = options.dataDir || dataDir
  const database = new DatabaseRuntime({ dataDir: runtimeDataDir })
  await database.load()
  if (!database.status().ready && process.env.MIAOMIAO_AUTO_MIGRATE !== 'false') {
    try {
      const mig = await runSqlMigrate({ dataDir: runtimeDataDir })
      await database.load()
      logger.info('sql_auto_migrate_ok', { tableCount: mig.sql.tableCount })
    } catch (error) {
      logger.warn('sql_auto_migrate_failed', { error: error.message })
    }
  }
  const store = options.store || new StateStore(runtimeDataDir)
  if (!options.store) await store.load()
  const platformStore = options.platformStore || new PlatformStore(runtimeDataDir)
  if (!options.platformStore) await platformStore.load()
  const gateway = options.gateway || new ModelGatewayRouter({
    platformStore,
    secret: process.env.MIAOMIAO_SECRET || 'miaomiao-local-dev',
    envFallback: {
      apiKey: process.env.DEEPSEEK_API_KEY || '',
      baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
      model: process.env.DEEPSEEK_MODEL || 'deepseek-v4-pro',
    },
  })
  const memory = new ConversationMemory(store)
  const toolRegistry = new ToolRegistry({ store: platformStore })
  const agentRuntime = new AgentRuntime({
    modelGateway: gateway,
    memory,
    store: platformStore,
    toolRegistry,
  })
  const agentRouter = new AgentRouter({ store: platformStore, runtime: agentRuntime, logger })
  const pipeline = new MessagePipeline({ store: platformStore, agentRouter, logger })
  const core = new MiaoMiaoCore({ agentRuntime })
  const wechatAccounts = new WechatAccountService({
    store: platformStore,
    config: appConfig,
    logger,
    clientFactory: options.clientFactory,
  })
  const personalDataDir = runtimeDataDir
  const personalMode = process.env.PERSONAL_WECHAT_MODE || 'mock'
  const nativeRunner = personalMode === 'native' ? new NativeDesktopRunner({ logger }) : null
  const desktopInstances = new DesktopInstanceManager({
    store: platformStore,
    dataDir: personalDataDir,
    logger,
    mode: personalMode,
    nativeRunner,
  })
  const runtimeV2Enabled = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.PERSONAL_WECHAT_RUNTIME_V2 || '').toLowerCase())
  const runtimeV2Accounts = parsePersonalWechatV2Allowlist(
    process.env.PERSONAL_WECHAT_RUNTIME_V2_ACCOUNTS || '',
  )
  const personalWechatRuntimeController = options.personalWechatRuntimeController
    || new SystemdPersonalWechatRuntimeController({
      store: platformStore,
      instanceManager: desktopInstances,
      enabled: runtimeV2Enabled,
      allowedAccounts: runtimeV2Accounts,
      helperPath: process.env.PERSONAL_WECHAT_RUNTIME_HELPER
        || '/usr/local/sbin/jiuli-pwx-runtime-ctl',
      defaultRemoteTransport: process.env.PERSONAL_WECHAT_REMOTE_TRANSPORT || 'xpra',
      logger,
    })
  const remoteView = new RemoteViewService({ instanceManager: desktopInstances })
  const personalWechatExecutor = new WechatExecutor({
    instanceManager: desktopInstances,
    store: platformStore,
    logger,
  })
  const personalWechatObserver = new WechatObserver({
    store: platformStore,
    instanceManager: desktopInstances,
    logger,
    getActionQueue: (instanceId) => personalWechatExecutor.getQueue(instanceId),
    batchWindowMs: Number(process.env.PERSONAL_WECHAT_BATCH_WINDOW_MS || 3500),
    batchMaxWaitMs: Number(process.env.PERSONAL_WECHAT_BATCH_MAX_WAIT_MS || 12_000),
  })
  const personalWechat = new PersonalWechatService({
    store: platformStore,
    instanceManager: desktopInstances,
    observer: personalWechatObserver,
    remoteView,
    executor: personalWechatExecutor,
    runtimeController: personalWechatRuntimeController,
    logger,
  })

  const runtime = {
    config: appConfig,
    logger,
    database,
    platformStore,
    store,
    gateway,
    core,
    agentRuntime,
    toolRegistry,
    health: createHealthService({ config: appConfig, gateway, database, platformStore }),
    router: new ChannelRouter(core),
    wechat: new WeChatAdapter(),
    web: new WebAdapter(),
    wechatAccounts,
    wechatWorkers: null,
    pipeline,
    agentRouter,
    desktopInstances,
    personalWechat,
    personalWechatObserver,
    personalWechatExecutor,
    personalWechatRuntimeController,
    personalWechatWorkers: null,
  }
  runtime.personalWechatWorkers = new PersonalWechatWorkerManager({
    runtime,
    executor: personalWechatExecutor,
    logger,
  })
  personalWechatObserver.onMessages = (accountId, events) =>
    runtime.personalWechatWorkers.handleObserverEvents(accountId, events)
  runtime.wechatWorkers = new WechatWorkerManager({ runtime, accountService: wechatAccounts, logger })
  if (options.ilinkClientFactory) runtime.ilinkClientFactory = options.ilinkClientFactory
  if (!options.disableWorkers) runtime.wechatWorkers.start()
  await personalWechat.resumeOnlineAccounts()
  runtime.shutdown = () => {
    runtime.wechatWorkers?.stop()
    for (const account of platformStore.listPersonalWechatAccounts()) {
      personalWechatObserver.stop(account.id)
    }
  }
  return runtime
}

export function createAppServer(runtime) {
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
    try {
      if (await handleXpraHttpGateway(runtime, request, response, url)) return
      const handled = await handleApi(runtime, request, response, url)
      if (handled !== false || response.writableEnded) return
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (await serveStatic(response, url.pathname, request.method === 'HEAD')) return
      }
      sendJson(response, 404, { error: 'not_found', message: '没有找到这个地址' })
    } catch (error) {
      const status = Number(error.status) || 500
      if (status >= 500) {
        runtime.logger.error('request_failed', {
          method: request.method,
          path: url.pathname,
          errorCode: error.code || error.message,
        })
      }
      sendJson(response, status, {
        error: error.code || (status >= 500 ? 'service_error' : 'invalid_request'),
        message: status >= 500 ? '服务暂时不可用，请稍后再试' : error.message,
      })
    }
  })
  attachVncWebSocketProxy(server, {
    instanceManager: runtime.desktopInstances,
    logger: runtime.logger,
  })
  attachXpraWebSocketGateway(server, runtime)
  return server
}

if (process.argv[1] && basename(process.argv[1]) === 'server.mjs') {
  const runtime = await buildRuntime({ disableWorkers: appConfig.service.disableWorkers })
  const server = createAppServer(runtime)
  server.listen(port, host, () => runtime.logger.info('service_started', { host, port }))
  const shutdown = () => {
    runtime.shutdown?.()
    const forceExit = setTimeout(() => process.exit(0), 5_000)
    forceExit.unref()
    server.closeAllConnections?.()
    server.close(() => process.exit(0))
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}
