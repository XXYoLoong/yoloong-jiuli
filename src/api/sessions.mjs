import { AppError, cleanText } from '../shared/validation.mjs'

export async function handleSessionsApi(runtime, request, response, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  if (request.method === 'GET' && path === '/api/sessions') {
    const params = url.searchParams
    const sessions = runtime.platformStore.listSessionsFiltered({
      channel: cleanText(params.get('channel'), 32) || '',
      accountId: cleanText(params.get('accountId'), 128) || '',
      agentId: cleanText(params.get('agentId'), 128) || '',
      q: cleanText(params.get('q'), 200) || '',
    })
    return sendJson(response, 200, { sessions })
  }
  const match = path.match(/^\/api\/sessions\/([^/]+)(?:\/(.+))?$/)
  if (!match) return false
  const sessionId = cleanText(match[1], 128)
  const action = match[2] || ''

  if (request.method === 'GET' && action === '') {
    const session = runtime.platformStore.listSessions().find((item) => item.sessionId === sessionId)
    if (!session) throw new AppError('会话不存在', 404, 'session_not_found')
    return sendJson(response, 200, { session })
  }

  if (request.method === 'GET' && action === 'messages') {
    const params = url.searchParams
    const result = runtime.platformStore.listMessageLogs({
      sessionId,
      limit: Math.min(Math.max(Number(params.get('limit') || 200), 1), 500),
      offset: Math.max(Number(params.get('offset') || 0), 0),
    }, runtime.store)
    return sendJson(response, 200, result)
  }

  return false
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}
