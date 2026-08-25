/**
 * Tool registry for AgentCenter. Runtime execution loop will be added later.
 */
export class ToolRegistry {
  constructor({ store }) {
    this.store = store
  }

  list() {
    return this.store.listTools()
  }

  get(toolId) {
    return this.store.listTools().find((item) => item.toolId === toolId) || null
  }

  resolveForAgent(agentId) {
    const agent = this.store.getAgent(agentId)
    const all = this.store.listTools().filter((item) => item.enabled)
    const allowed = Array.isArray(agent?.tools) ? agent.tools : []
    if (allowed.length === 0) return all
    return all.filter((item) => allowed.includes(item.toolId))
  }
}
