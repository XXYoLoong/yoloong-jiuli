import { AppError, cleanText } from '../shared/validation.mjs'

export async function handleAgentsApi(runtime, request, response, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const base = '/api/agents'

  if (request.method === 'GET' && path === base) {
    return sendJson(response, 200, { agents: runtime.platformStore.listAgents() })
  }

  if (request.method === 'POST' && path === base) {
    const body = await readJson(request)
    const name = cleanText(body?.name, 120)
    if (!name) throw new AppError('Agent 名称不能为空', 400, 'agent_name_required')
    const agent = await runtime.platformStore.createAgent({ ...body, name })
    return sendJson(response, 201, { agent })
  }

  const match = path.match(/^\/api\/agents\/([^/]+)(?:\/(.+))?$/)
  if (!match) return false
  const agentId = cleanText(match[1], 128)
  const action = match[2] || ''

  if (request.method === 'GET' && action === '') {
    const agent = runtime.platformStore.getAgent(agentId)
    if (!agent) throw new AppError('Agent 不存在', 404, 'agent_not_found')
    return sendJson(response, 200, { agent })
  }

  if (request.method === 'PUT' && action === '') {
    const body = await readJson(request)
    const patch = pickAgentPatch(body)
    const agent = await runtime.platformStore.updateAgent(agentId, patch)
    if (!agent) throw new AppError('Agent 不存在', 404, 'agent_not_found')
    return sendJson(response, 200, { agent })
  }

  if (request.method === 'GET' && action === 'versions') {
    const agent = runtime.platformStore.getAgent(agentId)
    if (!agent) throw new AppError('Agent 不存在', 404, 'agent_not_found')
    return sendJson(response, 200, {
      agentId,
      currentVersion: agent.version || 1,
      versions: runtime.platformStore.listAgentVersions(agentId),
    })
  }

  const versionMatch = action.match(/^versions\/(\d+)(?:\/(.+))?$/)
  if (versionMatch) {
    const version = Number(versionMatch[1])
    const versionAction = versionMatch[2] || ''
    if (request.method === 'GET' && !versionAction) {
      const snapshot = runtime.platformStore.getAgentVersion(agentId, version)
      if (!snapshot) throw new AppError('Agent 版本不存在', 404, 'agent_version_not_found')
      return sendJson(response, 200, { version: snapshot })
    }
    if (request.method === 'POST' && versionAction === 'restore') {
      const agent = await runtime.platformStore.restoreAgentVersion(agentId, version)
      if (!agent) throw new AppError('Agent 版本不存在', 404, 'agent_version_not_found')
      return sendJson(response, 200, { agent, restoredFromVersion: version })
    }
  }

  if (request.method === 'POST' && action === 'bind-conversation') {
    const body = await readJson(request)
    const accountId = cleanText(body?.accountId, 128)
    const conversationId = cleanText(body?.conversationId, 256)
    const targetAgentId = cleanText(body?.agentId, 128)
    if (!accountId || !conversationId || !targetAgentId) {
      throw new AppError('accountId / conversationId / agentId 无效', 400, 'invalid_conversation_binding')
    }
    const binding = await runtime.platformStore.setConversationAgentBinding({
      accountId,
      conversationId,
      agentId: targetAgentId,
      conversationName: cleanText(body?.conversationName, 256),
      priority: Number(body?.priority || 0),
    })
    return sendJson(response, 201, { binding })
  }

  if (request.method === 'DELETE' && action === '') {
    const removed = await runtime.platformStore.deleteAgent(agentId)
    if (!removed) throw new AppError('Agent 不存在或不可删除', 404, 'agent_not_found')
    return sendJson(response, 200, { removed: true, agentId })
  }

  if (request.method === 'POST' && action === 'bind-account') {
    const body = await readJson(request)
    const accountId = cleanText(body?.accountId, 128)
    if (!accountId) throw new AppError('accountId 无效', 400, 'invalid_account_id')
    const binding = await runtime.platformStore.bindAgentToAccount({
      agentId,
      accountId,
      priority: Number(body?.priority || 0),
    })
    const account = runtime.wechatAccounts.getAccount(accountId)
    const agent = runtime.platformStore.getAgent(agentId)
    return sendJson(response, 201, { binding, account, agent })
  }

  return false
}

function pickAgentPatch(body) {
  const patch = {}
  const allowed = ['name', 'description', 'systemPrompt', 'promptSections', 'defaultModel', 'temperature', 'maxTokens', 'maxAgentSteps', 'agentTimeoutMs', 'enabled', 'avatarUrl', 'tools']
  for (const key of allowed) {
    if (key in body) patch[key] = body[key]
  }
  if ('name' in patch) patch.name = cleanText(patch.name, 120)
  if ('description' in patch) patch.description = cleanText(patch.description, 500)
  if ('systemPrompt' in patch) patch.systemPrompt = cleanText(patch.systemPrompt, 12000) || null
  if ('defaultModel' in patch) patch.defaultModel = cleanText(patch.defaultModel, 120)
  return patch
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
