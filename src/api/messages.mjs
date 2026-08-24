import { cleanText } from '../shared/validation.mjs'

export async function handleMessagesApi(runtime, request, response, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  if (request.method !== 'GET' || path !== '/api/messages') return false

  const params = url.searchParams
  const result = runtime.platformStore.listMessageLogs({
    channel: cleanText(params.get('channel'), 32) || '',
    accountId: cleanText(params.get('accountId'), 128) || '',
    agentId: cleanText(params.get('agentId'), 128) || '',
    sessionId: cleanText(params.get('sessionId'), 128) || '',
    role: cleanText(params.get('role'), 16) || '',
    q: cleanText(params.get('q'), 200) || '',
    from: Number(params.get('from') || 0) || 0,
    to: Number(params.get('to') || 0) || 0,
    conversationType: cleanText(params.get('conversationType'), 32) || '',
    limit: Math.min(Math.max(Number(params.get('limit') || 50), 1), 200),
    offset: Math.max(Number(params.get('offset') || 0), 0),
  }, runtime.store)

  return sendJson(response, 200, result)
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}
