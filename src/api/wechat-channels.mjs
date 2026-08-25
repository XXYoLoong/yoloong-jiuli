import { AppError, cleanText } from '../shared/validation.mjs'

export async function handleWechatChannelApi(runtime, request, response, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const accountsBase = '/api/channels/wechat/accounts'

  if (request.method === 'GET' && path === accountsBase) {
    return sendJson(response, 200, { accounts: runtime.wechatAccounts.listAccounts() })
  }

  if (request.method === 'POST' && path === accountsBase) {
    const body = await readJson(request)
    const account = await runtime.wechatAccounts.createAccount(body)
    return sendJson(response, 201, { account })
  }

  const accountMatch = path.match(/^\/api\/channels\/wechat\/accounts\/([^/]+)(?:\/(.+))?$/)
  if (!accountMatch) return false
  const accountId = cleanText(accountMatch[1], 128)
  const action = accountMatch[2] || ''

  if (request.method === 'GET' && action === '') {
    const account = runtime.wechatAccounts.getAccount(accountId)
    if (!account) throw new AppError('微信账号不存在', 404, 'account_not_found')
    return sendJson(response, 200, { account })
  }

  if (request.method === 'PATCH' && action === '') {
    const body = await readJson(request)
    const account = await runtime.wechatAccounts.updateAccountProfile(accountId, body)
    return sendJson(response, 200, { account })
  }

  if (request.method === 'DELETE' && action === '') {
    await runtime.wechatAccounts.disconnect(accountId)
    runtime.wechatWorkers.stopWorker(accountId)
    await runtime.platformStore.deleteAccount(accountId)
    return sendJson(response, 200, { removed: true, accountId })
  }

  if (request.method === 'POST' && action === 'login/qr') {
    const login = await runtime.wechatAccounts.startLogin(accountId)
    return sendJson(response, 200, login)
  }

  if (request.method === 'GET' && action === 'login/status') {
    const sessionId = cleanText(url.searchParams.get('sessionId'), 128)
    if (!sessionId) throw new AppError('sessionId 无效', 400, 'invalid_session_id')
    const status = await runtime.wechatAccounts.pollLogin(sessionId)
    if (status.status === 'confirmed') runtime.wechatWorkers.ensureWorker(accountId)
    return sendJson(response, 200, status)
  }

  if (request.method === 'POST' && action === 'disconnect') {
    const account = await runtime.wechatAccounts.disconnect(accountId)
    runtime.wechatWorkers.stopWorker(accountId)
    return sendJson(response, 200, { account })
  }

  if (request.method === 'POST' && action === 'reconnect') {
    runtime.wechatWorkers.ensureWorker(accountId)
    const account = runtime.wechatAccounts.getAccount(accountId)
    return sendJson(response, 200, { account, reconnecting: true })
  }

  if (request.method === 'GET' && action === 'allowed-users') {
    return sendJson(response, 200, { users: runtime.wechatAccounts.listAllowedUsers(accountId) })
  }

  if (request.method === 'POST' && action === 'allowed-users') {
    const body = await readJson(request)
    const user = await runtime.wechatAccounts.addAllowedUser(accountId, body)
    return sendJson(response, 201, { user })
  }

  const removeAllowedMatch = action.match(/^allowed-users\/([^/]+)$/)
  if (request.method === 'DELETE' && removeAllowedMatch) {
    const result = await runtime.wechatAccounts.removeAllowedUser(removeAllowedMatch[1])
    return sendJson(response, 200, result)
  }

  if (request.method === 'GET' && action === 'conversation-bindings') {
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
    })
    return sendJson(response, 201, { binding })
  }

  const removeConversationMatch = action.match(/^conversation-bindings\/([^/]+)$/)
  if (request.method === 'DELETE' && removeConversationMatch) {
    const removed = await runtime.platformStore.removeConversationAgentBinding(removeConversationMatch[1])
    if (!removed) throw new AppError('会话绑定不存在', 404, 'conversation_binding_not_found')
    return sendJson(response, 200, { removed: true, bindingId: removeConversationMatch[1] })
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
