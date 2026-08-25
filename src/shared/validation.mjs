import { randomUUID } from 'node:crypto'

export class AppError extends Error {
  constructor(message, status = 400, code = 'invalid_request') {
    super(message)
    this.status = status
    this.code = code
  }
}

export function cleanText(value, maxLength = 4000) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

export function safeId(value, fallback = randomUUID()) {
  const cleaned = cleanText(value, 256)
  // iLink / WeChat IDs use forms like user@im.wechat and bot@im.bot
  return /^[\w.:@-]+$/u.test(cleaned) ? cleaned : fallback
}

export function requiredId(value, name) {
  const id = safeId(value, '')
  if (!id) throw new AppError(`${name} 无效`, 400, 'invalid_id')
  return id
}

/** Allows unicode conversation / sender identifiers from WeChat. */
export function requiredTextId(value, name, maxLength = 256) {
  const id = cleanText(value, maxLength)
  if (!id) throw new AppError(`${name} 无效`, 400, 'invalid_id')
  return id
}
