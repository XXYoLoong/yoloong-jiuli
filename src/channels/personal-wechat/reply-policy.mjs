/**
 * Decide whether an observed PersonalWeChat message should trigger Agent reply.
 * Phase 13: group / @ / private + VIEW / MANUAL / AGENT modes.
 */
export function evaluateReplyPolicy({ account, event, conversationBinding }) {
  const mode = String(account?.mode || 'AGENT').toUpperCase()

  if (mode === 'VIEW') {
    return { action: 'observe_only', reason: 'view_mode' }
  }

  if (conversationBinding?.agentId === 'disabled') {
    return { action: 'skip', reason: 'conversation_disabled' }
  }

  const rules = conversationBinding?.rules || account?.replyRules || {}
  const groupPolicy = rules.groupReply || 'mention_only'

  const conversationType = event.conversationType || 'private'
  const mentioned = Boolean(event.mentioned)

  if (conversationType === 'group') {
    if (groupPolicy === 'disabled') {
      return { action: 'skip', reason: 'group_disabled' }
    }
    if (groupPolicy === 'mention_only' && !mentioned) {
      return { action: 'skip', reason: 'group_not_mentioned' }
    }
  }

  if (mode === 'MANUAL') {
    return { action: 'observe_only', reason: 'manual_mode' }
  }

  if (mode === 'AGENT') {
    return { action: 'reply', reason: 'agent_mode' }
  }

  return { action: 'skip', reason: 'unknown_mode' }
}
