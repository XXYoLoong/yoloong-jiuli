/**
 * Build effective system prompt from Agent record and optional prompt sections.
 */
export function buildAgentSystemPrompt(agent) {
  if (!agent) return ''
  if (agent.promptSections && typeof agent.promptSections === 'object') {
    const sections = agent.promptSections
    const parts = [
      sections.systemPrompt,
      sections.persona ? `【人格】\n${sections.persona}` : '',
      sections.behaviorRules ? `【行为规则】\n${sections.behaviorRules}` : '',
      sections.safetyRules ? `【安全规则】\n${sections.safetyRules}` : '',
      sections.outputStyle ? `【输出风格】\n${sections.outputStyle}` : '',
      sections.customInstructions ? `【附加指令】\n${sections.customInstructions}` : '',
    ].filter(Boolean)
    if (parts.length > 0) return parts.join('\n\n')
  }
  return agent.systemPrompt || ''
}

export function normalizePromptSections(input = {}) {
  return {
    systemPrompt: String(input.systemPrompt || '').trim(),
    persona: String(input.persona || '').trim(),
    behaviorRules: String(input.behaviorRules || '').trim(),
    safetyRules: String(input.safetyRules || '').trim(),
    outputStyle: String(input.outputStyle || '').trim(),
    customInstructions: String(input.customInstructions || '').trim(),
  }
}
