/**
 * Built-in tool executors for Agent Runtime loop.
 */
export async function executeToolCall(toolId, args = {}, context = {}) {
  switch (toolId) {
    case 'web.search':
      return {
        toolId,
        ok: true,
        result: {
          note: 'web.search is handled by DeepSeek Responses API built-in web_search tool',
          query: args.query || args.q || '',
        },
      }
    case 'memory.search': {
      const memory = context.memory
      const hits = memory?.search?.(args.query || '') || []
      return { toolId, ok: true, result: { hits } }
    }
    case 'echo':
      return { toolId, ok: true, result: { echo: args.text || args.message || '' } }
    default:
      return { toolId, ok: false, error: `unknown_tool:${toolId}` }
  }
}

export function parseToolCallsFromContent(content) {
  if (!content || typeof content !== 'string') return []
  const calls = []
  const blockRe = /```tool\s*([\s\S]*?)```/gi
  let match
  while ((match = blockRe.exec(content)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim())
      if (parsed?.tool) calls.push({ toolId: parsed.tool, args: parsed.args || {} })
    } catch { /* ignore malformed tool blocks */ }
  }
  const inlineRe = /\[tool:([a-z0-9._-]+)\]\((\{[\s\S]*?\})\)/gi
  while ((match = inlineRe.exec(content)) !== null) {
    try {
      calls.push({ toolId: match[1], args: JSON.parse(match[2]) })
    } catch { /* ignore */ }
  }
  return calls
}

export function stripToolBlocks(content) {
  return String(content || '')
    .replace(/```tool\s*[\s\S]*?```/gi, '')
    .replace(/\[tool:[^\]]+\]\(\{[\s\S]*?\}\)/gi, '')
    .trim()
}
