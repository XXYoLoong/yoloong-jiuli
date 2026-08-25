import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

function jsonOrNull(value) {
  if (value == null) return null
  return JSON.stringify(value)
}

/**
 * One-time import from platform.json into SQLite mirror tables.
 */
export async function importPlatformJson(sqlDb, dataDir) {
  const jsonPath = join(dataDir, 'platform.json')
  let state
  try {
    state = JSON.parse(await readFile(jsonPath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return { imported: false, reason: 'no_platform_json' }
    throw error
  }
  return syncStateToSql(sqlDb, state)
}

export function syncStateToSql(sqlDb, state) {
  const counts = {
    agents: 0,
    channelAccounts: 0,
    agentBindings: 0,
    conversationBindings: 0,
    agentVersions: 0,
    modelProviders: 0,
    tools: 0,
    personalAccounts: 0,
    desktopInstances: 0,
    observerEvents: 0,
  }

  sqlDb.transaction(() => {
    for (const agent of Object.values(state.agents || {})) {
      sqlDb.run(
        `INSERT OR REPLACE INTO agents (
          agent_id, name, avatar_url, description, system_prompt, default_model,
          temperature, max_tokens, max_agent_steps, agent_timeout_ms,
          memory_policy_json, tools_policy_json, enabled, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          agent.agentId,
          agent.name,
          agent.avatarUrl || null,
          agent.description || null,
          agent.systemPrompt || agent.promptSections?.systemPrompt || '',
          agent.defaultModel || 'deepseek-v4-pro',
          agent.temperature ?? 0.7,
          agent.maxTokens ?? 900,
          agent.maxAgentSteps ?? 8,
          agent.agentTimeoutMs ?? 60000,
          jsonOrNull(agent.promptSections),
          jsonOrNull(agent.tools),
          agent.enabled ? 1 : 0,
          agent.createdAt || Date.now(),
          agent.updatedAt || Date.now(),
        ],
      )
      counts.agents += 1
    }

    for (const account of Object.values(state.channelAccounts || {})) {
      sqlDb.run(
        `INSERT OR REPLACE INTO channel_accounts (
          account_id, channel, display_name, bot_id, bot_token_enc, base_url,
          owner_user_id, status, connected_at, last_sync_at, message_count,
          metadata_json, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          account.accountId,
          account.channel || 'wechat',
          account.displayName || account.accountId,
          account.botId || null,
          account.botTokenEnc || null,
          account.baseUrl || null,
          account.ownerUserId || null,
          account.status || 'disconnected',
          account.connectedAt || null,
          account.lastSyncAt || null,
          account.messageCount || 0,
          jsonOrNull(account.metadata),
          account.createdAt || Date.now(),
          account.updatedAt || Date.now(),
        ],
      )
      counts.channelAccounts += 1
    }

    for (const binding of Object.values(state.agentBindings || {})) {
      sqlDb.run(
        `INSERT OR REPLACE INTO agent_channel_bindings (
          binding_id, agent_id, account_id, enabled, priority, created_at
        ) VALUES (?,?,?,?,?,?)`,
        [
          binding.bindingId || `bind_${randomUUID()}`,
          binding.agentId,
          binding.accountId,
          binding.enabled ? 1 : 0,
          binding.priority || 0,
          binding.createdAt || Date.now(),
        ],
      )
      counts.agentBindings += 1
    }

    for (const binding of Object.values(state.conversationAgentBindings || {})) {
      sqlDb.run(
        `INSERT OR REPLACE INTO conversation_agent_bindings (
          binding_id, account_id, conversation_id, conversation_name, agent_id,
          enabled, priority, rules_json, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          binding.bindingId,
          binding.accountId,
          binding.conversationId,
          binding.conversationName || binding.conversationId,
          binding.agentId,
          binding.enabled ? 1 : 0,
          binding.priority || 0,
          jsonOrNull(binding.rules),
          binding.createdAt || Date.now(),
          binding.updatedAt || Date.now(),
        ],
      )
      counts.conversationBindings += 1
    }

    for (const row of Object.values(state.agentVersions || {})) {
      sqlDb.run(
        `INSERT OR REPLACE INTO agent_versions (
          version_id, agent_id, version, config_json, is_current, created_at
        ) VALUES (?,?,?,?,?,?)`,
        [
          row.versionId || `ver_${randomUUID()}`,
          row.agentId,
          row.version,
          jsonOrNull(row.config || row.snapshot),
          row.isCurrent ? 1 : 0,
          row.createdAt || Date.now(),
        ],
      )
      counts.agentVersions += 1
    }

    for (const provider of Object.values(state.modelProviders || {})) {
      sqlDb.run(
        `INSERT OR REPLACE INTO model_providers (
          provider_id, display_name, base_url, api_key_enc, default_model,
          enabled, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?)`,
        [
          provider.providerId,
          provider.displayName || provider.providerId,
          provider.baseUrl || '',
          provider.apiKeyEnc || null,
          provider.defaultModel || null,
          provider.enabled ? 1 : 0,
          provider.createdAt || Date.now(),
          provider.updatedAt || Date.now(),
        ],
      )
      counts.modelProviders += 1
    }

    for (const tool of Object.values(state.tools || {})) {
      sqlDb.run(
        `INSERT OR REPLACE INTO tools (
          tool_id, name, description, schema_json, enabled, timeout_ms, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?)`,
        [
          tool.toolId || tool.id || tool.name,
          tool.name,
          tool.description || null,
          jsonOrNull(tool.schema || tool.inputSchema || {}),
          tool.enabled ? 1 : 0,
          tool.timeoutMs || 30000,
          tool.createdAt || Date.now(),
          tool.updatedAt || Date.now(),
        ],
      )
      counts.tools += 1
    }

    for (const instance of Object.values(state.desktopInstances || {})) {
      sqlDb.run(
        `INSERT INTO desktop_instances (
          instance_id, profile_id, profile_path, mode, status, wechat_status,
          vnc_port, viewer_token, display_name, metadata_json, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(instance_id) DO UPDATE SET
          profile_id = excluded.profile_id,
          profile_path = excluded.profile_path,
          mode = excluded.mode,
          status = excluded.status,
          wechat_status = excluded.wechat_status,
          vnc_port = excluded.vnc_port,
          viewer_token = excluded.viewer_token,
          display_name = excluded.display_name,
          metadata_json = excluded.metadata_json,
          updated_at = excluded.updated_at`,
        [
          instance.instanceId,
          instance.profileId,
          instance.profilePath || null,
          instance.mode || 'mock',
          instance.status || 'stopped',
          instance.wechatStatus || null,
          instance.vncPort || null,
          instance.viewerToken || null,
          instance.displayName || null,
          jsonOrNull({
            mockInboundQueue: instance.mockInboundQueue,
            mockOutboundLog: instance.mockOutboundLog,
            displayId: instance.displayId,
            observeOffset: instance.observeOffset,
          }),
          instance.createdAt || Date.now(),
          instance.updatedAt || Date.now(),
        ],
      )
      counts.desktopInstances += 1
    }

    for (const account of Object.values(state.personalWechatAccounts || {})) {
      sqlDb.run(
        `INSERT INTO wechat_personal_accounts (
          id, profile_id, display_name, detected_identity, desktop_instance_id,
          login_status, agent_id, mode, reply_rules_json,
          created_at, last_login_at, last_seen_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET
          profile_id = excluded.profile_id,
          display_name = excluded.display_name,
          detected_identity = excluded.detected_identity,
          desktop_instance_id = excluded.desktop_instance_id,
          login_status = excluded.login_status,
          agent_id = excluded.agent_id,
          mode = excluded.mode,
          reply_rules_json = excluded.reply_rules_json,
          last_login_at = excluded.last_login_at,
          last_seen_at = excluded.last_seen_at,
          updated_at = excluded.updated_at`,
        [
          account.id,
          account.profileId,
          account.displayName || '个人微信',
          account.detectedIdentity || null,
          account.desktopInstanceId,
          account.loginStatus || 'login_required',
          account.agentId || null,
          account.mode || 'AGENT',
          jsonOrNull(account.replyRules),
          account.createdAt || Date.now(),
          account.lastLoginAt || null,
          account.lastSeenAt || null,
          account.updatedAt || Date.now(),
        ],
      )
      counts.personalAccounts += 1
    }

    sqlDb.run(
      `INSERT OR IGNORE INTO wechat_personal_runtime_state (
        account_id, desired_state, updated_at
      )
      SELECT id, 'stopped', strftime('%s','now') * 1000
      FROM wechat_personal_accounts`,
    )

    for (const event of state.observerEvents || []) {
      sqlDb.run(
        `INSERT OR REPLACE INTO observer_events (
          event_id, account_id, instance_id, type, conversation_type, conversation_id,
          sender_id, sender_name, text, mentioned, message_id, metadata_json, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          event.eventId || `obs_${randomUUID()}`,
          event.accountId,
          event.instanceId || null,
          event.type || 'message',
          event.conversationType || null,
          event.conversationId || null,
          event.senderId || null,
          event.senderName || null,
          event.text || null,
          event.mentioned ? 1 : 0,
          event.messageId || null,
          jsonOrNull(event.raw),
          event.createdAt || Date.now(),
        ],
      )
      counts.observerEvents += 1
    }
  })

  return { imported: true, counts }
}
