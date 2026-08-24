import { AppError, cleanText } from '../shared/validation.mjs'

export async function handlePersonalWechatApi(runtime, request, response, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const base = '/api/channels/personal-wechat'

  if (request.method === 'GET' && path === base) {
    const light = url.searchParams.get('light') === '1'
    const includeHistory = url.searchParams.get('includeHistory') === '1'
    return sendJson(response, 200, {
      status: runtime.personalWechat.getStatus({ includeHistory }),
      accounts: await runtime.personalWechat.listAccountsFresh({ light, includeHistory }),
    })
  }

  if (request.method === 'POST' && path === `${base}/login`) {
    const body = await readJson(request)
    const result = await runtime.personalWechat.startLogin(body)
    return sendJson(response, 201, result)
  }

  if (request.method === 'POST' && path === `${base}/login/reset`) {
    const result = await runtime.personalWechat.resetLoginSessions()
    return sendJson(response, 200, result)
  }

  const accountMatch = path.match(/^\/api\/channels\/personal-wechat\/accounts\/([^/]+)(?:\/(.+))?$/)
  if (accountMatch) {
    const accountId = cleanText(accountMatch[1], 128)
    const action = accountMatch[2] || ''

    if (request.method === 'GET' && action === '') {
      const account = runtime.personalWechat.getAccount(accountId)
      if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
      return sendJson(response, 200, { account })
    }

    if (request.method === 'GET' && action === 'login/status') {
      const status = await runtime.personalWechat.pollLogin(accountId)
      return sendJson(response, 200, status)
    }

    if (request.method === 'GET' && action === 'runtime') {
      const runtimeStatus = await runtime.personalWechat.getRuntimeStatus(accountId)
      return sendJson(response, 200, { runtime: runtimeStatus })
    }

    if (request.method === 'GET' && action === 'remote-view') {
      const token = cleanText(url.searchParams.get('token'), 256)
      const remoteView = await runtime.personalWechat.getRuntimeAttachInfo(accountId, token)
      return sendJson(response, 200, { remoteView })
    }

    if (request.method === 'POST' && action === 'runtime/start') {
      const runtimeStatus = await runtime.personalWechat.startRuntime(accountId)
      return sendJson(response, 200, { runtime: runtimeStatus })
    }

    if (request.method === 'POST' && action === 'runtime/stop') {
      const runtimeStatus = await runtime.personalWechat.stopRuntime(accountId)
      return sendJson(response, 200, { runtime: runtimeStatus })
    }

    if (request.method === 'POST' && action === 'runtime/restart') {
      const runtimeStatus = await runtime.personalWechat.restartRuntime(accountId)
      return sendJson(response, 200, { runtime: runtimeStatus })
    }

    if (request.method === 'POST' && action === 'login/confirm') {
      const body = await readJson(request)
      const status = await runtime.personalWechat.confirmMockLogin(accountId, body)
      return sendJson(response, 200, status)
    }

    if (request.method === 'POST' && action === 'login/ack') {
      const body = await readJson(request)
      const status = await runtime.personalWechat.ackLogin(accountId, body)
      return sendJson(response, 200, status)
    }

    if (request.method === 'POST' && action === 'logout') {
      const result = await runtime.personalWechat.logout(accountId)
      return sendJson(response, 200, result)
    }

    if (request.method === 'POST' && action === 'login/resume') {
      const account = await runtime.personalWechat.resumeLoginSession(accountId)
      return sendJson(response, 200, { account })
    }

    if (request.method === 'POST' && action === 'mode') {
      const body = await readJson(request)
      const account = await runtime.personalWechat.setMode(accountId, body.mode)
      return sendJson(response, 200, { account })
    }

    if (request.method === 'POST' && action === 'bind-agent') {
      const body = await readJson(request)
      const agentId = cleanText(body.agentId, 128)
      const account = await runtime.personalWechat.bindAgent(accountId, agentId)
      return sendJson(response, 200, { account })
    }

    if (request.method === 'POST' && action === 'reply-rules') {
      const body = await readJson(request)
      const account = await runtime.personalWechat.setReplyRules(accountId, body)
      return sendJson(response, 200, { account })
    }

    if (request.method === 'POST' && action === 'send') {
      const body = await readJson(request)
      const result = await runtime.personalWechat.sendManualMessage(accountId, body)
      return sendJson(response, 201, result)
    }

    if (request.method === 'GET' && action === 'observer/events') {
      const events = runtime.personalWechatObserver.listRecentEvents(accountId, 100)
      return sendJson(response, 200, { events })
    }

    if (request.method === 'POST' && action === 'observer/inject') {
      const body = await readJson(request)
      const event = await runtime.personalWechatObserver.injectMockMessage(accountId, body)
      return sendJson(response, 201, { event })
    }

    if (request.method === 'GET' && action === 'conversation-bindings') {
      const account = runtime.personalWechat.getAccount(accountId)
      if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
      return sendJson(response, 200, {
        bindings: runtime.platformStore.listConversationBindings(accountId),
      })
    }

    if (request.method === 'POST' && action === 'conversation-bindings') {
      const body = await readJson(request)
      const conversationId = cleanText(body?.conversationId, 256)
      const targetAgentId = cleanText(body?.agentId, 128)
      if (!conversationId || !targetAgentId) {
        throw new AppError('conversationId / agentId 无效', 400, 'invalid_conversation_binding')
      }
      const binding = await runtime.platformStore.setConversationAgentBinding({
        accountId,
        conversationId,
        agentId: targetAgentId,
        conversationName: cleanText(body?.conversationName, 256),
        priority: Number(body?.priority || 0),
        rules: body?.rules && typeof body.rules === 'object' ? body.rules : null,
      })
      return sendJson(response, 201, { binding })
    }

    const removeConversationMatch = action.match(/^conversation-bindings\/([^/]+)$/)
    if (request.method === 'DELETE' && removeConversationMatch) {
      const removed = await runtime.platformStore.removeConversationAgentBinding(removeConversationMatch[1])
      if (!removed) throw new AppError('会话绑定不存在', 404, 'conversation_binding_not_found')
      return sendJson(response, 200, { removed: true, bindingId: removeConversationMatch[1] })
    }

    if (request.method === 'GET' && action === 'outbound') {
      const account = runtime.personalWechat.getAccount(accountId)
      if (!account) throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
      const log = runtime.personalWechatExecutor.listOutboundLog(account.desktopInstanceId)
      return sendJson(response, 200, { outbound: log })
    }
  }

  const viewerMatch = path.match(/^\/api\/channels\/personal-wechat\/instances\/([^/]+)\/viewer\/frame$/)
  if (request.method === 'GET' && viewerMatch) {
    const instanceId = cleanText(viewerMatch[1], 128)
    const token = cleanText(url.searchParams.get('token'), 256)
    const frame = runtime.personalWechat.getViewerFrame(instanceId, token)
    response.writeHead(200, {
      'Content-Type': frame.contentType,
      'Cache-Control': 'no-store',
    })
    response.end(frame.body)
    return true
  }

  const instanceViewerMatch = path.match(/^\/api\/channels\/personal-wechat\/instances\/([^/]+)\/viewer$/)
  if (request.method === 'GET' && instanceViewerMatch) {
    const instanceId = cleanText(instanceViewerMatch[1], 128)
    const token = cleanText(url.searchParams.get('token'), 256)
    const viewer = runtime.desktopInstances.getAuthorizedViewerInfo(instanceId, token)
    return sendJson(response, 200, { viewer })
  }

  return false
}

async function readJson(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}
