const SENSITIVE_KEYS = ['token', 'authorization', 'apiKey', 'password', 'secret']

function mask(value) {
  const text = String(value || '')
  if (text.length <= 8) return '********'
  return `${text.slice(0, 4)}********${text.slice(-3)}`
}

function redactObject(data) {
  if (!data || typeof data !== 'object') return data
  if (Array.isArray(data)) return data.map((item) => redactObject(item))
  const output = {}
  for (const [key, value] of Object.entries(data)) {
    if (SENSITIVE_KEYS.some((sensitive) => key.toLowerCase().includes(sensitive))) {
      output[key] = mask(value)
      continue
    }
    output[key] = typeof value === 'object' ? redactObject(value) : value
  }
  return output
}

export function createLogger({ service = 'miaomiao-core', level = 'info' } = {}) {
  return {
    log(entry = {}) {
      const payload = {
        timestamp: new Date().toISOString(),
        level: entry.level || level,
        service,
        event: entry.event || 'app_log',
        requestId: entry.requestId || null,
        sessionId: entry.sessionId || null,
        channel: entry.channel || null,
        userId: entry.userId || null,
        duration: Number.isFinite(entry.duration) ? entry.duration : null,
        status: entry.status || null,
        error: entry.error || null,
        metadata: redactObject(entry.metadata || {}),
      }
      console.log(JSON.stringify(payload))
    },
    info(event, metadata) { this.log({ level: 'info', event, metadata }) },
    warn(event, metadata) { this.log({ level: 'warn', event, metadata }) },
    error(event, metadata) { this.log({ level: 'error', event, metadata }) },
  }
}
