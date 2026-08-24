import { loadILinkConfig, validateILinkConfig } from './ilink-config.mjs'

function booleanFromEnv(env, key, fallback = false) {
  const raw = String(env[key] ?? '')
  if (!raw) return fallback
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase())
}

export function loadAppConfig(env = process.env) {
  return {
    service: {
      name: 'miaomiao-core',
      version: '2.0.0',
      host: String(env.HOST || '127.0.0.1'),
      port: Number(env.PORT || 3100),
      logLevel: String(env.LOG_LEVEL || 'info'),
      disableWorkers: booleanFromEnv(env, 'MIAOMIAO_DISABLE_WORKERS', false),
    },
    data: {
      dir: String(env.MIAOMIAO_DATA_DIR || ''),
    },
    model: {
      provider: String(env.MODEL_PROVIDER || 'deepseek'),
      baseUrl: String(env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'),
      model: String(env.DEEPSEEK_MODEL || 'deepseek-v4-pro'),
      configured: Boolean(env.DEEPSEEK_API_KEY),
    },
    redis: {
      enabled: booleanFromEnv(env, 'REDIS_ENABLED', false),
      url: String(env.REDIS_URL || ''),
    },
    database: {
      kind: String(env.DB_KIND || 'sqlite'),
      url: String(env.DATABASE_URL || ''),
    },
    ilink: validateILinkConfig(loadILinkConfig(env)),
  }
}
