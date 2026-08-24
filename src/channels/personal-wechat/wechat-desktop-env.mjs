import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function parseSessionEnvFile(profilePath = '') {
  if (!profilePath) return {}
  try {
    const content = readFileSync(join(profilePath, 'session.env'), 'utf8')
    const env = {}
    for (const line of content.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue
      const eq = trimmed.indexOf('=')
      env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1)
    }
    return env
  } catch {
    return {}
  }
}

export function buildWechatDesktopEnv(instance, extra = {}) {
  const display = instance?.displayId || ':90'
  const profile = instance?.profilePath || ''
  const home = profile || process.env.WECHAT_HOME || '/var/lib/miaomiao-core'
  const session = parseSessionEnvFile(profile)
  return {
    ...process.env,
    ...session,
    DISPLAY: display,
    HOME: home,
    WECHAT_HOME: home,
    XAUTHORITY: profile ? join(profile, '.Xauthority') : (process.env.XAUTHORITY || ''),
    PWX_PROFILE: profile,
    ...extra,
  }
}
