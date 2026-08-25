import { AppError, cleanText } from '../shared/validation.mjs'

function responsesBaseUrl(baseUrl) {
  return String(baseUrl || 'https://api.deepseek.com').replace(/\/v1\/?$/, '').replace(/\/$/, '')
}

function toInputItems(messages = []) {
  return messages.map((message) => ({
    type: 'message',
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: [{
      type: message.role === 'assistant' ? 'output_text' : 'input_text',
      text: String(message.content || ''),
    }],
  }))
}

export function extractResponsesOutputText(payload) {
  const chunks = []
  for (const item of payload?.output || []) {
    if (item.type !== 'message') continue
    for (const part of item.content || []) {
      if (part.type === 'output_text' && part.text) chunks.push(part.text)
    }
  }
  return cleanText(chunks.join('\n'), 12000)
}

export class DeepSeekResponsesGateway {
  constructor({ apiKey, baseUrl, model, fetchImpl = fetch }) {
    this.apiKey = apiKey
    this.baseUrl = responsesBaseUrl(baseUrl)
    this.model = model
    this.fetchImpl = fetchImpl
  }

  get configured() {
    return Boolean(this.apiKey)
  }

  async generate({ systemPrompt, messages, model, maxTokens = 900, webSearchEnabled = true }) {
    if (!this.apiKey) throw new AppError('模型 API 尚未配置', 503, 'model_not_configured')
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 90_000)
    try {
      const body = {
        model: model || this.model,
        instructions: systemPrompt,
        input: toInputItems(messages),
        max_output_tokens: maxTokens,
        stream: false,
      }
      if (webSearchEnabled) {
        body.tools = [{ type: 'web_search' }]
        body.tool_choice = 'auto'
      }
      const upstream = await this.fetchImpl(`${this.baseUrl}/responses`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      const payload = await upstream.json().catch(() => ({}))
      if (!upstream.ok) {
        throw new AppError(payload?.error?.message || payload?.message || `Responses HTTP ${upstream.status}`, 502, 'model_upstream_error')
      }
      if (payload?.status === 'failed') {
        throw new AppError(payload?.error?.message || 'Responses 生成失败', 502, 'model_upstream_error')
      }
      const content = extractResponsesOutputText(payload)
      if (!content) throw new AppError('模型返回了空内容', 502, 'empty_model_reply')
      return {
        content,
        model: payload.model || model || this.model,
        usage: payload.usage || null,
        webSearchUsed: Boolean((payload.output || []).some((item) => item.type === 'web_search_call')),
      }
    } catch (error) {
      if (error.name === 'AbortError') throw new AppError('模型响应超时', 504, 'model_timeout')
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }
}

export function isDeepSeekProvider(provider, credentials) {
  const baseUrl = String(credentials?.baseUrl || provider?.baseUrl || '').toLowerCase()
  return provider?.providerId === 'deepseek' || baseUrl.includes('deepseek.com')
}
