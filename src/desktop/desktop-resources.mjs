const DISPLAY_BASE = 100
const DISPLAY_SLOTS = 80
const VNC_BASE = 5910

/** FNV-1a hash — stable unique slot per instance id. */
export function hashInstanceId(instanceId) {
  let h = 2166136261
  for (let i = 0; i < instanceId.length; i += 1) {
    h ^= instanceId.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function resourcesForSlot(slot) {
  const normalized = ((slot % DISPLAY_SLOTS) + DISPLAY_SLOTS) % DISPLAY_SLOTS
  return {
    displayId: `:${DISPLAY_BASE + normalized}`,
    vncPort: VNC_BASE + normalized,
  }
}

export function defaultResourcesForInstance(instanceId) {
  return resourcesForSlot(hashInstanceId(instanceId))
}

export function findResourceCollisions(instances = []) {
  const byDisplay = new Map()
  const byPort = new Map()
  const collisions = new Set()
  for (const inst of instances) {
    if (inst.displayId) {
      const other = byDisplay.get(inst.displayId)
      if (other) {
        collisions.add(inst.instanceId)
        collisions.add(other)
      } else {
        byDisplay.set(inst.displayId, inst.instanceId)
      }
    }
    if (inst.vncPort) {
      const other = byPort.get(inst.vncPort)
      if (other) {
        collisions.add(inst.instanceId)
        collisions.add(other)
      } else {
        byPort.set(inst.vncPort, inst.instanceId)
      }
    }
  }
  return collisions
}

export function allocateUniqueResources(instances = [], instanceId) {
  const usedDisplays = new Set(
    instances.filter((item) => item.instanceId !== instanceId).map((item) => item.displayId).filter(Boolean),
  )
  const usedPorts = new Set(
    instances.filter((item) => item.instanceId !== instanceId).map((item) => item.vncPort).filter(Boolean),
  )

  const preferred = defaultResourcesForInstance(instanceId)
  if (!usedDisplays.has(preferred.displayId) && !usedPorts.has(preferred.vncPort)) {
    return preferred
  }

  for (let slot = 0; slot < DISPLAY_SLOTS; slot += 1) {
    const candidate = resourcesForSlot(slot)
    if (!usedDisplays.has(candidate.displayId) && !usedPorts.has(candidate.vncPort)) {
      return candidate
    }
  }

  const error = new Error('没有可用的桌面显示槽位')
  error.code = 'desktop_slots_exhausted'
  throw error
}
