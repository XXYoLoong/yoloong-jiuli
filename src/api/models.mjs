import { AppError, cleanText } from '../shared/validation.mjs'

export async function handleModelsApi(runtime, request, response, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const base = '/api/models'

  if (request.method === 'GET' && path === base) {
    return sendJson(response, 200, { providers: runtime.platformStore.listModelProvidersPublic() })
  }

  if (request.method === 'POST' && path === base) {
    const body = await readJson(request)
    const displayName = cleanText(body?.displayName, 120)
    if (!displayName) throw new AppError('显示名称不能为空', 400, 'provider_name_required')
    const provider = await runtime.platformStore.createModelProvider(body)
    return sendJson(response, 201, { provider: runtime.platformStore.toPublicModelProvider(provider) })
  }

  const match = path.match(/^\/api\/models\/([^/]+)$/)
  if (!match) return false
  const providerId = cleanText(match[1], 128)

  if (request.method === 'PUT' && match) {
    const body = await readJson(request)
    const provider = await runtime.platformStore.updateModelProvider(providerId, body)
    if (!provider) throw new AppError('模型配置不存在', 404, 'provider_not_found')
    return sendJson(response, 200, { provider: runtime.platformStore.toPublicModelProvider(provider) })
  }

  if (request.method === 'DELETE' && match) {
    const removed = await runtime.platformStore.deleteModelProvider(providerId)
    if (!removed) throw new AppError('模型配置不存在', 404, 'provider_not_found')
    return sendJson(response, 200, { removed: true, providerId })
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
