export class AgentBindingResolver {
  constructor({ store }) {
    this.store = store
  }

  resolve(accountId) {
    const binding = this.store.getAgentBindingForAccount(accountId)
    if (binding) {
      const agent = this.store.getAgent(binding.agentId)
      if (agent?.enabled) return agent
    }
    return this.store.getDefaultAgent()
  }
}
