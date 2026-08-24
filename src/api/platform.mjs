function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

export async function handlePlatformApi(runtime, request, response, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  if (request.method !== 'GET') return false

  if (path === '/api/overview') {
    const store = runtime.platformStore
    const health = runtime.health.report()
    const accounts = store.listAccounts('wechat')
    const sessions = store.listSessions()
    const agents = store.listAgents()
    const personalWechatStatus = runtime.personalWechat.getStatus()
    return sendJson(response, 200, {
      services: health.services,
      metrics: {
        ...health.metrics,
        agents: agents.length,
        enabledAgents: agents.filter((item) => item.enabled).length,
        sessions: sessions.length,
        identities: store.listIdentities().length,
        memories: store.listMemories().length,
        tools: store.listTools().length,
        personalWechatAccounts: personalWechatStatus.accounts,
        personalWechatOnline: personalWechatStatus.online,
        personalWechatHistoricalAccounts: personalWechatStatus.historicalAccounts,
        todayMessages: accounts.reduce((sum, item) => sum + Number(item.messageCount || 0), 0),
      },
      model: {
        provider: runtime.config.model.provider,
        name: runtime.gateway.model,
        configured: Boolean(runtime.gateway.configured),
      },
    })
  }

  if (path === '/api/models') return false

  if (path === '/api/tools') {
    return sendJson(response, 200, { tools: runtime.platformStore.listTools() })
  }

  if (path === '/api/memories') {
    return sendJson(response, 200, { memories: runtime.platformStore.listMemories().slice(0, 100) })
  }

  if (path === '/api/bindings') {
    return sendJson(response, 200, { bindings: runtime.platformStore.listBindings() })
  }

  if (path === '/api/system') {
    const health = runtime.health.report()
    const deepseek = runtime.platformStore.getModelProvider('deepseek')
    return sendJson(response, 200, {
      service: health.service,
      version: health.version,
      services: health.services,
      host: runtime.config.service.host,
      port: runtime.config.service.port,
      databaseKind: runtime.config.database.kind,
      redisEnabled: runtime.config.redis.enabled,
      ilinkBaseUrl: runtime.config.ilink.apiBaseUrl,
      ilinkBotType: runtime.config.ilink.defaultBotType,
      webSearch: {
        supported: Boolean(deepseek),
        defaultEnabled: deepseek?.webSearchEnabled !== false,
        provider: deepseek?.providerId || null,
        model: deepseek?.defaultModel || null,
        via: 'deepseek-responses-api',
      },
    })
  }

  return false
}
