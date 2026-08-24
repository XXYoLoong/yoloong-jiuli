function parseJson(value, fallback = null) {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

const defaultState = () => ({
  version: 2,
  channelAccounts: {},
  loginSessions: {},
  allowedUsers: {},
  cursors: {},
  processedMessages: {},
  contextTokens: {},
  agents: {},
  agentBindings: {},
  conversationAgentBindings: {},
  agentVersions: {},
  personalWechatAccounts: {},
  personalWechatRuntimeStates: {},
  desktopInstances: {},
  observerEvents: [],
  users: {},
  channelIdentities: {},
  sessions: {},
  memories: {},
  tools: {},
  modelProviders: {},
  messageLogs: [],
})

/**
 * Load platform state from SQLite primary tables.
 */
export function loadStateFromSql(sqlDb) {
  const state = defaultState()

  for (const row of sqlDb.all('SELECT * FROM agents')) {
    const promptSections = parseJson(row.memory_policy_json, null)
    state.agents[row.agent_id] = {
      agentId: row.agent_id,
      name: row.name,
      avatarUrl: row.avatar_url,
      description: row.description,
      systemPrompt: row.system_prompt,
      promptSections,
      defaultModel: row.default_model,
      temperature: row.temperature,
      maxTokens: row.max_tokens,
      maxAgentSteps: row.max_agent_steps,
      agentTimeoutMs: row.agent_timeout_ms,
      tools: parseJson(row.tools_policy_json, []),
      enabled: Boolean(row.enabled),
      version: 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM channel_accounts')) {
    state.channelAccounts[row.account_id] = {
      accountId: row.account_id,
      channel: row.channel,
      displayName: row.display_name,
      botId: row.bot_id,
      botTokenEnc: row.bot_token_enc,
      baseUrl: row.base_url,
      ownerUserId: row.owner_user_id,
      status: row.status,
      connectedAt: row.connected_at,
      lastSyncAt: row.last_sync_at,
      messageCount: row.message_count,
      metadata: parseJson(row.metadata_json, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM agent_channel_bindings')) {
    state.agentBindings[row.binding_id] = {
      bindingId: row.binding_id,
      agentId: row.agent_id,
      accountId: row.account_id,
      enabled: Boolean(row.enabled),
      priority: row.priority,
      createdAt: row.created_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM conversation_agent_bindings')) {
    const key = `${row.account_id}:${row.conversation_id}`
    state.conversationAgentBindings[key] = {
      bindingId: row.binding_id,
      accountId: row.account_id,
      conversationId: row.conversation_id,
      conversationName: row.conversation_name,
      agentId: row.agent_id,
      enabled: Boolean(row.enabled),
      priority: row.priority,
      rules: parseJson(row.rules_json, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM agent_versions')) {
    const key = `${row.agent_id}:v${row.version}`
    state.agentVersions[key] = {
      versionId: row.version_id,
      agentId: row.agent_id,
      version: row.version,
      config: parseJson(row.config_json, {}),
      isCurrent: Boolean(row.is_current),
      createdAt: row.created_at,
    }
    if (row.is_current && state.agents[row.agent_id]) {
      state.agents[row.agent_id].version = row.version
    }
  }

  for (const row of sqlDb.all('SELECT * FROM model_providers')) {
    state.modelProviders[row.provider_id] = {
      providerId: row.provider_id,
      displayName: row.display_name,
      baseUrl: row.base_url,
      apiKeyEnc: row.api_key_enc,
      defaultModel: row.default_model,
      enabled: Boolean(row.enabled),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM tools')) {
    state.tools[row.tool_id] = {
      toolId: row.tool_id,
      name: row.name,
      description: row.description,
      schema: parseJson(row.schema_json, {}),
      enabled: Boolean(row.enabled),
      timeoutMs: row.timeout_ms,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM desktop_instances')) {
    const metadata = parseJson(row.metadata_json, {})
    state.desktopInstances[row.instance_id] = {
      instanceId: row.instance_id,
      profileId: row.profile_id,
      profilePath: row.profile_path,
      mode: row.mode,
      status: row.status,
      wechatStatus: row.wechat_status,
      vncPort: row.vnc_port,
      viewerToken: row.viewer_token,
      displayName: row.display_name,
      mockInboundQueue: metadata.mockInboundQueue || [],
      mockOutboundLog: metadata.mockOutboundLog || [],
      observeOffset: metadata.observeOffset || 0,
      displayId: metadata.displayId || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM wechat_personal_accounts')) {
    state.personalWechatAccounts[row.id] = {
      id: row.id,
      profileId: row.profile_id,
      displayName: row.display_name,
      detectedIdentity: row.detected_identity,
      desktopInstanceId: row.desktop_instance_id,
      loginStatus: row.login_status,
      agentId: row.agent_id,
      mode: row.mode,
      replyRules: parseJson(row.reply_rules_json, {}),
      createdAt: row.created_at,
      lastLoginAt: row.last_login_at,
      lastSeenAt: row.last_seen_at,
      updatedAt: row.updated_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM wechat_personal_runtime_state')) {
    state.personalWechatRuntimeStates[row.account_id] = {
      accountId: row.account_id,
      desiredState: row.desired_state,
      runtimeState: row.runtime_state,
      wechatState: row.wechat_state,
      bridgeState: row.bridge_state,
      remoteViewState: row.remote_view_state,
      displayId: row.display_id,
      remoteTransport: row.remote_transport,
      remotePort: row.remote_port,
      lastHeartbeatAt: row.last_heartbeat_at,
      lastError: row.last_error,
      runtimeGeneration: row.runtime_generation,
      updatedAt: row.updated_at,
    }
  }

  for (const row of sqlDb.all('SELECT * FROM observer_events ORDER BY created_at DESC LIMIT 500')) {
    state.observerEvents.push({
      eventId: row.event_id,
      accountId: row.account_id,
      instanceId: row.instance_id,
      type: row.type,
      conversationType: row.conversation_type,
      conversationId: row.conversation_id,
      senderId: row.sender_id,
      senderName: row.sender_name,
      text: row.text,
      mentioned: Boolean(row.mentioned),
      messageId: row.message_id,
      raw: parseJson(row.metadata_json, {}),
      createdAt: row.created_at,
    })
  }

  return state
}
