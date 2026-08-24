/**
 * Normalize platform agent record into AgentDefinition shape.
 * @param {object | null | undefined} record
 */
export function agentDefinitionFromRecord(record) {
  if (!record) return null
  return {
    id: record.agentId,
    name: record.name,
    description: record.description || undefined,
    avatar: record.avatarUrl || undefined,
    systemPrompt: record.systemPrompt,
    modelProvider: String(record.defaultModel || '').split('/')[0] || 'deepseek',
    model: record.defaultModel || 'deepseek/default',
    temperature: record.temperature,
    maxTokens: record.maxTokens,
    memoryPolicyId: record.memoryPolicyId || undefined,
    tools: Array.isArray(record.tools) ? record.tools : [],
    maxSteps: record.maxAgentSteps ?? 8,
    timeoutMs: record.agentTimeoutMs ?? 60000,
    enabled: record.enabled !== false,
    version: record.version ?? 1,
  }
}
