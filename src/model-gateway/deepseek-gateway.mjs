import { AppError, cleanText } from '../shared/validation.mjs'

export class DeepSeekGateway {
  constructor({ apiKey, baseUrl = 'https://api.deepseek.com', model = 'deepseek-v4-pro', fetchImpl = fetch }) {
    this.apiKey = apiKey
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.model = model
    this.fetchImpl = fetchImpl
  }

  get configured() {
    return Boolean(this.apiKey)
  }

  async generate({ systemPrompt, messages }) {
    if (!this.apiKey) throw new AppError('DeepSeek API 尚未配置', 503, 'model_not_configured')
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 50_000)
    try {
      const upstream = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
          thinking: { type: 'disabled' },
          max_tokens: 900,
          stream: false,
        }),
        signal: controller.signal,
      })
      const payload = await upstream.json().catch(() => ({}))
      if (!upstream.ok) {
        throw new AppError(payload?.error?.message || `DeepSeek HTTP ${upstream.status}`, 502, 'model_upstream_error')
      }
      const content = cleanText(payload?.choices?.[0]?.message?.content, 12000)
      if (!content) throw new AppError('DeepSeek 返回了空内容', 502, 'empty_model_reply')
      return {
        content,
        model: payload.model || this.model,
        usage: payload.usage || null,
      }
    } catch (error) {
      if (error.name === 'AbortError') throw new AppError('DeepSeek 响应超时', 504, 'model_timeout')
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }
}
