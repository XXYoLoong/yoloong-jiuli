import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { AppError } from '../shared/validation.mjs'

const execFileAsync = promisify(execFile)

async function resolveBinary(candidates) {
  for (const candidate of candidates) {
    try {
      await execFileAsync('sh', ['-c', `command -v ${candidate}`])
      return candidate
    } catch {
      if (candidate.startsWith('/')) {
        try {
          await execFileAsync('test', ['-x', candidate])
          return candidate
        } catch { /* try next */ }
      }
    }
  }
  return null
}

/**
 * Starts Xvfb + x11vnc for native PersonalWeChat desktop sessions.
 * WeChat UI launch is environment-specific — hook via PERSONAL_WECHAT_LAUNCH_CMD.
 */
export class NativeDesktopRunner {
  constructor({ logger = console } = {}) {
    this.logger = logger
    this.processes = new Map()
  }

  async ensureAvailable() {
    this.xvfbBin = await resolveBinary(['/usr/bin/Xvfb', 'Xvfb', 'xvfb-run'])
    this.x11vncBin = await resolveBinary(['/usr/bin/x11vnc', 'x11vnc'])
    if (!this.xvfbBin || !this.x11vncBin) {
      throw new AppError(
        'Native Desktop 需要 Xvfb 与 x11vnc（apt install xvfb x11vnc）',
        501,
        'native_desktop_deps_missing',
      )
    }
  }

  async isPortListening(port) {
    if (!port) return false
    try {
      await execFileAsync('bash', ['-c', `ss -ltn "sport = :${Number(port)}" | grep -q LISTEN`])
      return true
    } catch {
      return false
    }
  }

  async isDisplayUsable(displayId) {
    if (!displayId) return false
    const safeDisplay = String(displayId).replace(/'/g, '')
    try {
      await execFileAsync('bash', ['-c', `DISPLAY='${safeDisplay}' xdpyinfo >/dev/null 2>&1`])
      return true
    } catch {
      return false
    }
  }

  async isSessionRunning(displayId, vncPort) {
    if (!displayId || !vncPort) return false
    return (await this.isPortListening(vncPort)) && (await this.isDisplayUsable(displayId))
  }

  async cleanupDisplay(displayId, vncPort = null) {
    if (vncPort) {
      try {
        await execFileAsync('fuser', ['-k', `${vncPort}/tcp`])
      } catch { /* port may already be closed */ }
    }
    if (!displayId) return
    const safeDisplay = String(displayId).replace(/'/g, '')
    try {
      await execFileAsync('bash', ['-c', `pkill -f 'Xvfb ${safeDisplay} ' 2>/dev/null || true`])
    } catch { /* ignore */ }
  }

  async startBackgroundProcess(bin, args, envPrefix = '', useNohup = true) {
    const escaped = [bin, ...args]
      .map((part) => `'${String(part).replace(/'/g, `'\\''`)}'`)
      .join(' ')
    const prefix = useNohup ? `${envPrefix}nohup ` : envPrefix
    const suffix = useNohup ? ' >/dev/null 2>&1 &' : ''
    await execFileAsync('bash', ['-c', `${prefix}${escaped}${suffix}`])
  }

  async start({ instanceId, vncPort, profilePath, displayId = null }) {
    await this.ensureAvailable()
    const existing = this.processes.get(instanceId)
    const resolvedDisplayId = displayId || existing?.displayId || null
    const displayNum = resolvedDisplayId
      ? Number.parseInt(String(resolvedDisplayId).replace(':', ''), 10)
      : 100 + (Math.abs(hashString(instanceId)) % 80)
    const nextDisplayId = resolvedDisplayId || `:${displayNum}`

    if (await this.isSessionRunning(nextDisplayId, vncPort)) {
      this.processes.set(instanceId, { displayId: nextDisplayId, vncPort })
      this.logger.info('native_desktop_reused', { instanceId, displayId: nextDisplayId, vncPort, profilePath })
      return { displayId: nextDisplayId, vncPort }
    }

    await this.cleanupDisplay(nextDisplayId, vncPort)
    await this.stop(instanceId, vncPort, nextDisplayId)

    await this.startBackgroundProcess(this.xvfbBin, [
      nextDisplayId, '-screen', '0', '1280x800x24', '-ac',
    ])

    await sleep(800)

    await this.startBackgroundProcess(this.x11vncBin, [
      '-display', nextDisplayId,
      '-rfbport', String(vncPort),
      '-nopw',
      '-forever',
      '-shared',
      '-noxdamage',
      '-ping', '30',
      '-bg',
    ], `DISPLAY='${nextDisplayId}' `, false)

    let ready = false
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (await this.isPortListening(vncPort)) {
        ready = true
        break
      }
      await sleep(250)
    }
    if (!ready) {
      await this.stop(instanceId, vncPort)
      throw new AppError(`x11vnc 未在端口 ${vncPort} 监听`, 500, 'vnc_start_failed')
    }

    const launchCmd = process.env.PERSONAL_WECHAT_LAUNCH_CMD || ''
    if (launchCmd) {
      const resolved = launchCmd.replaceAll('{DISPLAY}', nextDisplayId).replaceAll('{PROFILE}', profilePath)
      try {
        await execFileAsync('bash', ['-c', resolved], {
          env: { ...process.env, DISPLAY: nextDisplayId },
          timeout: 120_000,
        })
      } catch (error) {
        await this.stop(instanceId, vncPort)
        throw new AppError(
          `微信客户端未能启动：${error.message || 'launch_failed'}`,
          503,
          'wechat_launch_failed',
        )
      }
    }

    this.processes.set(instanceId, { displayId: nextDisplayId, vncPort })
    this.logger.info('native_desktop_started', { instanceId, displayId: nextDisplayId, vncPort, profilePath })

    return { displayId: nextDisplayId, vncPort }
  }

  async stop(instanceId, vncPort = null, displayId = null) {
    const entry = this.processes.get(instanceId)
    const port = vncPort || entry?.vncPort
    const display = displayId || entry?.displayId
    if (port) {
      try {
        await execFileAsync('fuser', ['-k', `${port}/tcp`])
      } catch { /* port may already be closed */ }
    }
    if (display && (entry || displayId)) {
      try {
        await execFileAsync('bash', ['-c', `pkill -f 'Xvfb ${display} ' 2>/dev/null || true`])
      } catch { /* ignore */ }
    }
    this.processes.delete(instanceId)
    if (port) {
      this.logger.info('native_desktop_stopped', { instanceId, vncPort: port, displayId: display || null })
    }
    return true
  }
}

function hashString(value) {
  let h = 0
  for (let i = 0; i < value.length; i += 1) {
    h = (h * 31 + value.charCodeAt(i)) >>> 0
  }
  return h
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
