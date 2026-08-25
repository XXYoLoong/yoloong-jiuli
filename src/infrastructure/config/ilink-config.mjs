import { AppError } from '../../shared/validation.mjs'

function intFromEnv(env, key, fallback) {
  const raw = env[key]
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) {
    throw new AppError(`${key} 必须是非负数字`, 500, 'invalid_config')
  }
  return value
}

function listFromEnv(env, key) {
  return String(env[key] || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

export function loadILinkConfig(env = process.env) {
  return {
    apiBaseUrl: String(env.ILINK_API_BASE_URL || 'https://ilinkai.weixin.qq.com').replace(/\/$/, ''),
    defaultBotType: intFromEnv(env, 'ILINK_DEFAULT_BOT_TYPE', 3),
    botToken: String(env.ILINK_BOT_TOKEN || ''),
    botId: String(env.ILINK_BOT_ID || ''),
    allowedUsers: listFromEnv(env, 'ILINK_ALLOWED_USERS'),
    pollTimeoutMs: intFromEnv(env, 'ILINK_POLL_TIMEOUT_MS', 25_000),
    requestTimeoutMs: intFromEnv(env, 'ILINK_REQUEST_TIMEOUT_MS', 30_000),
    retryCount: intFromEnv(env, 'ILINK_RETRY_COUNT', 3),
    retryBackoffMs: intFromEnv(env, 'ILINK_RETRY_BACKOFF_MS', 1_000),
  }
}

export function validateILinkConfig(config) {
  if (!config.apiBaseUrl) throw new AppError('缺少 ILINK_API_BASE_URL', 500, 'missing_ilink_config')
  if (!Number.isFinite(config.defaultBotType) || config.defaultBotType <= 0) {
    throw new AppError('ILINK_DEFAULT_BOT_TYPE 配置无效', 500, 'invalid_config')
  }
  return config
}
