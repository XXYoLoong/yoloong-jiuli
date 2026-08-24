import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { encryptSecret } from '../crypto/secret-box.mjs'
import { AppError } from '../../shared/validation.mjs'
import { SqlDatabase, defaultSchemaFiles } from './sql-db.mjs'
import { syncStateToSql } from './platform-json-import.mjs'
import { loadStateFromSql } from './platform-sql-load.mjs'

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
  personalWechatLoginHistory: [],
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

export class PlatformStore {
  constructor(dataDir, secret = process.env.MIAOMIAO_SECRET || '') {
    this.dataDir = dataDir
    this.secret = secret
    this.statePath = join(dataDir, 'platform.json')
    this.state = defaultState()
    this.writeQueue = Promise.resolve()
    this.sqlPrimary = process.env.MIAOMIAO_SQL_PRIMARY === 'true'
  }

  async load() {
    await mkdir(this.dataDir, { recursive: true })
    if (this.sqlPrimary) {
      await this.loadFromSql()
    } else {
      try {
        const parsed = JSON.parse(await readFile(this.statePath, 'utf8'))
        this.state = { ...defaultState(), ...parsed, version: 2 }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }
    if (!this.state.conversationAgentBindings) this.state.conversationAgentBindings = {}
    if (!this.state.agentVersions) this.state.agentVersions = {}
    if (!this.state.personalWechatAccounts) this.state.personalWechatAccounts = {}
    if (!this.state.personalWechatRuntimeStates) this.state.personalWechatRuntimeStates = {}
    if (!this.state.personalWechatLoginHistory) this.state.personalWechatLoginHistory = []
    if (!this.state.desktopInstances) this.state.desktopInstances = {}
    if (!this.state.observerEvents) this.state.observerEvents = []
    await this.ensureDefaultAgent()
    await this.ensureDefaultTools()
    await this.ensureDefaultModelProviders()
    await this.ensureWebSearchDefaults()
  }

  async loadFromSql() {
    const sqlDb = new SqlDatabase({ dataDir: this.dataDir })
    await sqlDb.open()
    await sqlDb.applySchemaFiles(defaultSchemaFiles())
    this.state = loadStateFromSql(sqlDb)
    sqlDb.close()
    try {
      const parsed = JSON.parse(await readFile(this.statePath, 'utf8'))
      this.state.loginSessions = parsed.loginSessions || {}
      this.state.allowedUsers = parsed.allowedUsers || {}
      this.state.cursors = parsed.cursors || {}
      this.state.processedMessages = parsed.processedMessages || {}
      this.state.contextTokens = parsed.contextTokens || {}
      this.state.users = parsed.users || this.state.users || {}
      this.state.channelIdentities = parsed.channelIdentities || this.state.channelIdentities || {}
      this.state.sessions = parsed.sessions || this.state.sessions || {}
      this.state.memories = parsed.memories || this.state.memories || {}
      this.state.messageLogs = parsed.messageLogs || this.state.messageLogs || []
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }

  async ensureWebSearchDefaults() {
    let changed = false
    for (const provider of Object.values(this.state.modelProviders || {})) {
      const isDeepSeek = provider.providerId === 'deepseek'
        || String(provider.baseUrl || '').includes('deepseek.com')
      if (isDeepSeek && provider.webSearchEnabled !== true) {
        provider.webSearchEnabled = true
        changed = true
      }
    }
    const webSearch = this.state.tools?.['web.search']
    if (webSearch && !webSearch.enabled) {
      webSearch.enabled = true
      webSearch.description = 'DeepSeek Responses API 联网检索'
      webSearch.updatedAt = Date.now()
      changed = true
    }
    if (changed) await this.persist()
  }

  async ensureDefaultModelProviders() {
    if (!this.state.modelProviders) this.state.modelProviders = {}
    if (Object.keys(this.state.modelProviders).length > 0) return
    const now = Date.now()
    const apiKey = process.env.DEEPSEEK_API_KEY || ''
    this.state.modelProviders.deepseek = {
      providerId: 'deepseek',
      displayName: 'DeepSeek',
      kind: 'openai-compatible',
      baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
      defaultModel: process.env.DEEPSEEK_MODEL || 'deepseek-v4-pro',
      models: [process.env.DEEPSEEK_MODEL || 'deepseek-v4-pro'],
      enabled: true,
      webSearchEnabled: String(process.env.DEEPSEEK_WEB_SEARCH || 'true').toLowerCase() !== 'false',
      apiKeyEnc: apiKey ? encryptSecret(apiKey, this.secret) : '',
      createdAt: now,
      updatedAt: now,
    }
    await this.persist()
  }

  async ensureDefaultAgent() {
    const existing = Object.values(this.state.agents)
    if (existing.length > 0) return
    const now = Date.now()
    const agentId = 'agent_miaomiao_default'
    this.state.agents[agentId] = {
      agentId,
      name: '九璃喵',
      avatarUrl: null,
      description: 'MiaoMiao 默认 Agent',
      systemPrompt: null,
      defaultModel: 'deepseek-v4-pro',
      temperature: 0.7,
      maxTokens: 900,
      maxAgentSteps: 8,
      agentTimeoutMs: 60_000,
      enabled: true,
      version: 1,
      tools: [],
      createdAt: now,
      updatedAt: now,
    }
    if (!this.state.agentVersions) this.state.agentVersions = {}
    this.state.agentVersions[`${agentId}:v1`] = {
      versionId: `${agentId}:v1`,
      agentId,
      version: 1,
      config: this.agentConfigSnapshot(this.state.agents[agentId]),
      isCurrent: true,
      createdAt: now,
    }
    await this.persist()
  }

  async ensureDefaultTools() {
    if (Object.keys(this.state.tools || {}).length > 0) return
    if (!this.state.tools) this.state.tools = {}
    const now = Date.now()
    const seed = [
      { toolId: 'memory.search', name: 'Memory Search', description: '检索用户与会话记忆', enabled: true },
      { toolId: 'web.search', name: 'Web Search', description: 'DeepSeek Responses API 联网检索', enabled: true },
      { toolId: 'calendar', name: 'Calendar', description: '日历查询（预留）', enabled: false },
    ]
    for (const tool of seed) {
      this.state.tools[tool.toolId] = { ...tool, timeoutMs: 30_000, createdAt: now, updatedAt: now }
    }
    await this.persist()
  }

  persist() {
    const snapshot = JSON.stringify(this.state)
    const temporary = `${this.statePath}.tmp`
    this.writeQueue = this.writeQueue.then(async () => {
      if (this.sqlPrimary) {
        const sqlDb = new SqlDatabase({ dataDir: this.dataDir })
        await sqlDb.open()
        try {
          await sqlDb.applySchemaFiles(defaultSchemaFiles())
          syncStateToSql(sqlDb, this.state)
        } finally {
          sqlDb.close()
        }
      }
      await writeFile(temporary, snapshot, { encoding: 'utf8', mode: 0o600 })
      await rename(temporary, this.statePath)
    })
    return this.writeQueue
  }

  enqueueSql(operation) {
    if (!this.sqlPrimary) {
      throw new AppError('PersonalWeChat Runtime V2 需要 SQL Primary', 500, 'runtime_sql_primary_required')
    }
    this.writeQueue = this.writeQueue.then(async () => {
      const sqlDb = new SqlDatabase({ dataDir: this.dataDir })
      await sqlDb.open()
      try {
        await sqlDb.applySchemaFiles(defaultSchemaFiles())
        return operation(sqlDb)
      } finally {
        sqlDb.close()
      }
    })
    return this.writeQueue
  }

  listAccounts(channel = 'wechat') {
    return Object.values(this.state.channelAccounts)
      .filter((item) => item.channel === channel)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  getAccount(accountId) {
    return this.state.channelAccounts[accountId] || null
  }

  async createAccount({ displayName, channel = 'wechat', baseUrl }) {
    const now = Date.now()
    const account = {
      accountId: `acc_${randomUUID()}`,
      channel,
      displayName,
      botId: null,
      botTokenEnc: null,
      baseUrl: baseUrl || 'https://ilinkai.weixin.qq.com',
      ownerUserId: null,
      status: 'disconnected',
      connectedAt: null,
      lastSyncAt: null,
      messageCount: 0,
      metadata: {},
      createdAt: now,
      updatedAt: now,
    }
    this.state.channelAccounts[account.accountId] = account
    await this.persist()
    return account
  }

  async updateAccount(accountId, patch) {
    const current = this.getAccount(accountId)
    if (!current) return null
    this.state.channelAccounts[accountId] = {
      ...current,
      ...patch,
      updatedAt: Date.now(),
    }
    await this.persist()
    return this.state.channelAccounts[accountId]
  }

  async deleteAccount(accountId) {
    delete this.state.channelAccounts[accountId]
    for (const [id, item] of Object.entries(this.state.allowedUsers)) {
      if (item.accountId === accountId) delete this.state.allowedUsers[id]
    }
    for (const [id, item] of Object.entries(this.state.agentBindings)) {
      if (item.accountId === accountId) delete this.state.agentBindings[id]
    }
    for (const [id, item] of Object.entries(this.state.loginSessions)) {
      if (item.accountId === accountId) delete this.state.loginSessions[id]
    }
    delete this.state.cursors[accountId]
    await this.persist()
  }

  async saveLoginSession(session) {
    this.state.loginSessions[session.sessionId] = session
    await this.persist()
    return session
  }

  getLoginSession(sessionId) {
    return this.state.loginSessions[sessionId] || null
  }

  listAllowedUsers(accountId) {
    return Object.values(this.state.allowedUsers).filter((item) => item.accountId === accountId)
  }

  async addAllowedUser(accountId, { channelUserId, nickname }) {
    const id = `allow_${randomUUID()}`
    const row = {
      id,
      accountId,
      channelUserId,
      nickname: nickname || channelUserId,
      enabled: true,
      createdAt: Date.now(),
      lastSeenAt: null,
    }
    this.state.allowedUsers[id] = row
    await this.persist()
    return row
  }

  async removeAllowedUser(id) {
    delete this.state.allowedUsers[id]
    await this.persist()
  }

  getCursor(accountId) {
    return this.state.cursors[accountId]?.cursorValue || ''
  }

  async setCursor(accountId, cursorValue) {
    this.state.cursors[accountId] = { cursorValue: cursorValue || '', updatedAt: Date.now() }
    await this.persist()
  }

  hasProcessed(messageId) {
    return Boolean(this.state.processedMessages[messageId])
  }

  async markProcessed(messageId, accountId) {
    this.state.processedMessages[messageId] = { accountId, processedAt: Date.now() }
    const ids = Object.keys(this.state.processedMessages)
    if (ids.length > 5000) {
      ids.sort((a, b) => this.state.processedMessages[a].processedAt - this.state.processedMessages[b].processedAt)
        .slice(0, ids.length - 5000)
        .forEach((id) => delete this.state.processedMessages[id])
    }
    await this.persist()
  }

  getContextToken(accountId, userId) {
    return this.state.contextTokens[`${accountId}:${userId}`]?.token || null
  }

  async setContextToken(accountId, userId, token) {
    this.state.contextTokens[`${accountId}:${userId}`] = { token, updatedAt: Date.now() }
    await this.persist()
  }

  listAgents() {
    return Object.values(this.state.agents).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  getAgent(agentId) {
    return this.state.agents[agentId] || null
  }

  getDefaultAgent() {
    return this.listAgents().find((item) => item.enabled) || null
  }

  async createAgent(body) {
    const now = Date.now()
    const agent = {
      agentId: `agent_${randomUUID()}`,
      name: body.name || 'New Agent',
      avatarUrl: body.avatarUrl || null,
      description: body.description || '',
      systemPrompt: body.systemPrompt || null,
      promptSections: body.promptSections || null,
      defaultModel: body.defaultModel || 'deepseek-v4-pro',
      temperature: Number(body.temperature ?? 0.7),
      maxTokens: Number(body.maxTokens ?? 900),
      maxAgentSteps: Number(body.maxAgentSteps ?? 8),
      agentTimeoutMs: Number(body.agentTimeoutMs ?? 60_000),
      enabled: body.enabled !== false,
      version: 1,
      tools: Array.isArray(body.tools) ? body.tools.map(String) : [],
      createdAt: now,
      updatedAt: now,
    }
    this.state.agents[agent.agentId] = agent
    await this.saveAgentVersionSnapshot(agent, { isCurrent: true })
    await this.persist()
    return agent
  }

  agentConfigSnapshot(agent) {
    return {
      name: agent.name,
      avatarUrl: agent.avatarUrl,
      description: agent.description,
      systemPrompt: agent.systemPrompt,
      promptSections: agent.promptSections || null,
      defaultModel: agent.defaultModel,
      temperature: agent.temperature,
      maxTokens: agent.maxTokens,
      maxAgentSteps: agent.maxAgentSteps,
      agentTimeoutMs: agent.agentTimeoutMs,
      enabled: agent.enabled,
      tools: agent.tools || [],
      memoryPolicyId: agent.memoryPolicyId || null,
    }
  }

  async saveAgentVersionSnapshot(agent, { isCurrent = false } = {}) {
    if (!this.state.agentVersions) this.state.agentVersions = {}
    const version = Number(agent.version || 1)
    const versionId = `${agent.agentId}:v${version}`
    for (const row of Object.values(this.state.agentVersions)) {
      if (row.agentId === agent.agentId) row.isCurrent = false
    }
    this.state.agentVersions[versionId] = {
      versionId,
      agentId: agent.agentId,
      version,
      config: this.agentConfigSnapshot(agent),
      isCurrent,
      createdAt: Date.now(),
    }
    return this.state.agentVersions[versionId]
  }

  listAgentVersions(agentId) {
    return Object.values(this.state.agentVersions || {})
      .filter((item) => item.agentId === agentId)
      .sort((a, b) => b.version - a.version)
  }

  getAgentVersion(agentId, version) {
    const versionId = `${agentId}:v${Number(version)}`
    return this.state.agentVersions?.[versionId] || null
  }

  async restoreAgentVersion(agentId, version) {
    const snapshot = this.getAgentVersion(agentId, version)
    if (!snapshot) return null
    const { restoredFromVersion, ...config } = snapshot.config
    return this.updateAgent(agentId, config)
  }

  async updateAgent(agentId, patch) {
    const current = this.getAgent(agentId)
    if (!current) return null
    const nextVersion = Number(current.version || 1) + 1
    const updated = {
      ...current,
      ...patch,
      version: nextVersion,
      updatedAt: Date.now(),
    }
    this.state.agents[agentId] = updated
    await this.saveAgentVersionSnapshot(updated, { isCurrent: true })
    await this.persist()
    return this.state.agents[agentId]
  }

  async deleteAgent(agentId) {
    if (agentId === 'agent_miaomiao_default') return false
    if (!this.getAgent(agentId)) return false
    delete this.state.agents[agentId]
    for (const [id, item] of Object.entries(this.state.agentBindings)) {
      if (item.agentId === agentId) delete this.state.agentBindings[id]
    }
    await this.persist()
    return true
  }

  getAgentBindingForAccount(accountId) {
    return Object.values(this.state.agentBindings)
      .filter((item) => item.accountId === accountId && item.enabled)
      .sort((a, b) => b.priority - a.priority)[0] || null
  }

  async bindAgentToAccount({ agentId, accountId, priority = 0 }) {
    for (const binding of Object.values(this.state.agentBindings)) {
      if (binding.accountId === accountId) binding.enabled = false
    }
    const bindingId = `bind_${randomUUID()}`
    const row = {
      bindingId,
      agentId,
      accountId,
      enabled: true,
      priority,
      createdAt: Date.now(),
    }
    this.state.agentBindings[bindingId] = row
    await this.persist()
    return row
  }

  listBindings() {
    return Object.values(this.state.agentBindings)
  }

  getConversationAgentBinding(accountId, conversationId) {
    const key = `${accountId}:${conversationId}`
    const binding = this.state.conversationAgentBindings?.[key]
    if (!binding || binding.enabled === false) return null
    return binding
  }

  listConversationBindings(accountId) {
    return Object.values(this.state.conversationAgentBindings || {})
      .filter((item) => item.accountId === accountId)
      .sort((a, b) => b.priority - a.priority)
  }

  async setConversationAgentBinding({
    accountId,
    conversationId,
    agentId,
    conversationName,
    priority = 0,
    rules = null,
  }) {
    if (!this.getAccount(accountId) && !this.getPersonalWechatAccount(accountId)) {
      throw new AppError('账号不存在', 404, 'account_not_found')
    }
    const key = `${accountId}:${conversationId}`
    const bindingId = this.state.conversationAgentBindings[key]?.bindingId || `convbind_${randomUUID()}`
    const row = {
      bindingId,
      accountId,
      conversationId,
      conversationName: conversationName || conversationId,
      agentId,
      enabled: true,
      priority: Number(priority || 0),
      rules: rules && typeof rules === 'object' ? rules : null,
      createdAt: this.state.conversationAgentBindings[key]?.createdAt || Date.now(),
      updatedAt: Date.now(),
    }
    this.state.conversationAgentBindings[key] = row
    await this.persist()
    return row
  }

  async removeConversationAgentBinding(bindingId) {
    for (const [key, binding] of Object.entries(this.state.conversationAgentBindings || {})) {
      if (binding.bindingId === bindingId) {
        delete this.state.conversationAgentBindings[key]
        await this.persist()
        return true
      }
    }
    return false
  }

  listTools() {
    return Object.values(this.state.tools)
  }

  listMemories() {
    return Object.values(this.state.memories || {}).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
  }

  listIdentities() {
    return Object.values(this.state.channelIdentities)
  }

  listUsers() {
    return Object.values(this.state.users)
  }

  async createUser({ userId, displayName }) {
    const now = Date.now()
    this.state.users[userId] = { userId, displayName, createdAt: now, updatedAt: now }
    await this.persist()
    return this.state.users[userId]
  }

  getChannelIdentity(channel, accountId, channelUserId) {
    return Object.values(this.state.channelIdentities).find((item) => (
      item.channel === channel && item.accountId === accountId && item.channelUserId === channelUserId
    )) || null
  }

  async createChannelIdentity({ channel, accountId, channelUserId, userId, nickname }) {
    const identityId = `ident_${randomUUID()}`
    const now = Date.now()
    const row = {
      identityId,
      channel,
      accountId,
      channelUserId,
      userId,
      nickname,
      createdAt: now,
      lastSeenAt: now,
    }
    this.state.channelIdentities[identityId] = row
    await this.persist()
    return identityId
  }

  async touchChannelIdentity(identityId) {
    const row = this.state.channelIdentities[identityId]
    if (!row) return
    row.lastSeenAt = Date.now()
    await this.persist()
  }

  findSession(channel, accountId, channelUserId) {
    return Object.values(this.state.sessions).find((item) => (
      item.channel === channel && item.accountId === accountId && item.channelUserId === channelUserId && item.status === 'active'
    )) || null
  }

  async createSession({ sessionId, channel, accountId, channelUserId, userId, agentId }) {
    const now = Date.now()
    const row = {
      sessionId,
      channel,
      accountId,
      channelUserId,
      userId,
      agentId,
      status: 'active',
      messageCount: 0,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    }
    this.state.sessions[sessionId] = row
    await this.persist()
    return row
  }

  async touchSession(sessionId, patch = {}) {
    const row = this.state.sessions[sessionId]
    if (!row) return null
    Object.assign(row, patch, { updatedAt: Date.now(), lastMessageAt: Date.now() })
    await this.persist()
    return row
  }

  async appendSessionMessage(sessionId) {
    const row = this.state.sessions[sessionId]
    if (!row) return
    row.messageCount += 1
    row.lastMessageAt = Date.now()
    row.updatedAt = Date.now()
    await this.persist()
  }

  listSessions() {
    return Object.values(this.state.sessions).sort((a, b) => b.lastMessageAt - a.lastMessageAt)
  }

  listSessionsFiltered(filters = {}) {
    let rows = this.listSessions()
    if (filters.channel) rows = rows.filter((item) => item.channel === filters.channel)
    if (filters.accountId) rows = rows.filter((item) => item.accountId === filters.accountId)
    if (filters.agentId) rows = rows.filter((item) => item.agentId === filters.agentId)
    if (filters.q) {
      const keyword = filters.q.toLowerCase()
      rows = rows.filter((item) => (
        item.sessionId.toLowerCase().includes(keyword)
        || item.channelUserId.toLowerCase().includes(keyword)
      ))
    }
    return rows
  }

  listModelProviders() {
    return Object.values(this.state.modelProviders || {}).sort((a, b) => a.displayName.localeCompare(b.displayName))
  }

  getModelProvider(providerId) {
    return this.state.modelProviders?.[providerId] || null
  }

  toPublicModelProvider(provider) {
    if (!provider) return null
    return {
      providerId: provider.providerId,
      displayName: provider.displayName,
      kind: provider.kind,
      baseUrl: provider.baseUrl,
      defaultModel: provider.defaultModel,
      models: provider.models || [],
      enabled: provider.enabled,
      webSearchEnabled: provider.webSearchEnabled !== false,
      configured: Boolean(provider.apiKeyEnc),
      apiKey: provider.apiKeyEnc ? '********' : '',
      createdAt: provider.createdAt,
      updatedAt: provider.updatedAt,
    }
  }

  listModelProvidersPublic() {
    return this.listModelProviders().map((item) => this.toPublicModelProvider(item))
  }

  async createModelProvider(body) {
    const now = Date.now()
    const providerId = cleanProviderId(body.providerId) || `provider_${randomUUID()}`
    if (this.state.modelProviders[providerId]) throw new AppError('模型配置 ID 已存在', 409, 'provider_exists')
    const apiKey = String(body.apiKey || '').trim()
    const row = {
      providerId,
      displayName: body.displayName || providerId,
      kind: body.kind || 'openai-compatible',
      baseUrl: String(body.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, ''),
      defaultModel: body.defaultModel || 'gpt-4.1',
      models: Array.isArray(body.models) ? body.models.map(String) : [String(body.defaultModel || 'gpt-4.1')],
      enabled: body.enabled !== false,
      webSearchEnabled: body.webSearchEnabled !== false,
      apiKeyEnc: apiKey && apiKey !== '********' ? encryptSecret(apiKey, this.secret) : '',
      createdAt: now,
      updatedAt: now,
    }
    this.state.modelProviders[providerId] = row
    await this.persist()
    return row
  }

  async updateModelProvider(providerId, body) {
    const current = this.getModelProvider(providerId)
    if (!current) return null
    const apiKey = String(body.apiKey || '').trim()
    const patch = {
      displayName: body.displayName ?? current.displayName,
      baseUrl: body.baseUrl ? String(body.baseUrl).replace(/\/$/, '') : current.baseUrl,
      defaultModel: body.defaultModel ?? current.defaultModel,
      models: Array.isArray(body.models) ? body.models.map(String) : current.models,
      enabled: body.enabled ?? current.enabled,
      webSearchEnabled: body.webSearchEnabled ?? current.webSearchEnabled ?? true,
      updatedAt: Date.now(),
    }
    if (apiKey && apiKey !== '********') patch.apiKeyEnc = encryptSecret(apiKey, this.secret)
    this.state.modelProviders[providerId] = { ...current, ...patch }
    await this.persist()
    return this.state.modelProviders[providerId]
  }

  async deleteModelProvider(providerId) {
    if (!this.getModelProvider(providerId)) return false
    delete this.state.modelProviders[providerId]
    await this.persist()
    return true
  }

  async appendMessageLog(entry) {
    if (!Array.isArray(this.state.messageLogs)) this.state.messageLogs = []
    const row = {
      logId: `msglog_${randomUUID()}`,
      sessionId: entry.sessionId || null,
      channel: entry.channel || 'wechat',
      accountId: entry.accountId || null,
      channelUserId: entry.channelUserId || null,
      userId: entry.userId || null,
      agentId: entry.agentId || null,
      role: entry.role,
      content: String(entry.content || '').slice(0, 12000),
      model: entry.model || null,
      conversationType: entry.conversationType || 'private',
      createdAt: entry.createdAt || Date.now(),
    }
    this.state.messageLogs.push(row)
    if (this.state.messageLogs.length > 10000) {
      this.state.messageLogs = this.state.messageLogs.slice(-10000)
    }
    await this.persist()
    return row
  }

  listMessageLogs(filters, stateStore = null) {
    let rows = Array.isArray(this.state.messageLogs) ? [...this.state.messageLogs] : []
    if (stateStore) rows = rows.concat(this.importStateStoreMessages(stateStore))
    rows.sort((a, b) => b.createdAt - a.createdAt)

    if (filters.channel) rows = rows.filter((item) => item.channel === filters.channel)
    if (filters.accountId) rows = rows.filter((item) => item.accountId === filters.accountId)
    if (filters.agentId) rows = rows.filter((item) => item.agentId === filters.agentId)
    if (filters.sessionId) rows = rows.filter((item) => item.sessionId === filters.sessionId)
    if (filters.role) rows = rows.filter((item) => item.role === filters.role)
    if (filters.q) {
      const keyword = filters.q.toLowerCase()
      rows = rows.filter((item) => String(item.content || '').toLowerCase().includes(keyword))
    }
    if (filters.from) rows = rows.filter((item) => item.createdAt >= filters.from)
    if (filters.to) rows = rows.filter((item) => item.createdAt <= filters.to)
    if (filters.conversationType) rows = rows.filter((item) => item.conversationType === filters.conversationType)

    const total = rows.length
    const items = rows.slice(filters.offset, filters.offset + filters.limit)
    return { total, items, limit: filters.limit, offset: filters.offset }
  }

  importStateStoreMessages(stateStore) {
    const imported = []
    const sessions = this.listSessions()
    for (const session of sessions) {
      const messages = stateStore.getConversation(session.sessionId)
      messages.forEach((message, index) => {
        imported.push({
          logId: `state_${session.sessionId}_${index}`,
          sessionId: session.sessionId,
          channel: session.channel,
          accountId: session.accountId,
          channelUserId: session.channelUserId,
          userId: session.userId,
          agentId: session.agentId,
          role: message.role,
          content: message.content,
          model: null,
          conversationType: 'private',
          createdAt: session.lastMessageAt - (messages.length - index) * 1000,
          imported: true,
        })
      })
    }
    return imported
  }

  listDesktopInstances() {
    return Object.values(this.state.desktopInstances || {}).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  getDesktopInstance(instanceId) {
    return this.state.desktopInstances?.[instanceId] || null
  }

  async createDesktopInstance(row) {
    const now = Date.now()
    const instance = {
      ...row,
      status: row.status || 'stopped',
      wechatStatus: row.wechatStatus || 'offline',
      mode: row.mode || 'mock',
      createdAt: row.createdAt || now,
      updatedAt: now,
    }
    this.state.desktopInstances[instance.instanceId] = instance
    await this.persist()
    return instance
  }

  async updateDesktopInstance(instanceId, patch) {
    const current = this.getDesktopInstance(instanceId)
    if (!current) return null
    this.state.desktopInstances[instanceId] = { ...current, ...patch, updatedAt: Date.now() }
    await this.persist()
    return this.state.desktopInstances[instanceId]
  }

  listPersonalWechatAccounts() {
    return Object.values(this.state.personalWechatAccounts || {}).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  getPersonalWechatAccount(accountId) {
    return this.state.personalWechatAccounts?.[accountId] || null
  }

  getPersonalAccountByInstance(instanceId) {
    return Object.values(this.state.personalWechatAccounts || {}).find((item) => item.desktopInstanceId === instanceId) || null
  }

  async createPersonalWechatAccount(row) {
    const now = Date.now()
    const account = {
      id: row.id || `pwx_${randomUUID()}`,
      profileId: row.profileId,
      displayName: row.displayName || '个人微信',
      detectedIdentity: row.detectedIdentity || null,
      desktopInstanceId: row.desktopInstanceId,
      loginStatus: row.loginStatus || 'login_required',
      agentId: row.agentId || null,
      mode: row.mode || 'AGENT',
      replyRules: row.replyRules || { groupReply: 'mention_only' },
      createdAt: now,
      lastLoginAt: row.lastLoginAt || null,
      lastSeenAt: row.lastSeenAt || null,
      updatedAt: now,
    }
    this.state.personalWechatAccounts[account.id] = account
    await this.persist()
    if (this.sqlPrimary) await this.ensurePersonalWechatRuntimeState(account.id)
    return account
  }

  async updatePersonalWechatAccount(accountId, patch) {
    const current = this.getPersonalWechatAccount(accountId)
    if (!current) return null
    this.state.personalWechatAccounts[accountId] = { ...current, ...patch, updatedAt: Date.now() }
    await this.persist()
    return this.state.personalWechatAccounts[accountId]
  }

  async deletePersonalWechatAccount(accountId) {
    if (!this.getPersonalWechatAccount(accountId)) return false
    if (this.sqlPrimary) {
      await this.enqueueSql((sqlDb) => {
        sqlDb.run('DELETE FROM wechat_personal_accounts WHERE id = ?', [accountId])
      })
    }
    delete this.state.personalWechatAccounts[accountId]
    delete this.state.personalWechatRuntimeStates[accountId]
    await this.persist()
    return true
  }

  listPersonalWechatRuntimeStates() {
    return Object.values(this.state.personalWechatRuntimeStates || {})
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  getPersonalWechatRuntimeState(accountId) {
    return this.state.personalWechatRuntimeStates?.[accountId] || null
  }

  async ensurePersonalWechatRuntimeState(accountId, seed = {}) {
    if (!this.getPersonalWechatAccount(accountId)) {
      throw new AppError('个人微信账号不存在', 404, 'personal_account_not_found')
    }
    const now = Date.now()
    const row = await this.enqueueSql((sqlDb) => {
      sqlDb.run(
        `INSERT INTO wechat_personal_runtime_state (
          account_id, desired_state, runtime_state, wechat_state, bridge_state,
          remote_view_state, display_id, remote_transport, remote_port,
          last_heartbeat_at, last_error, runtime_generation, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(account_id) DO NOTHING`,
        [
          accountId,
          seed.desiredState || 'stopped',
          seed.runtimeState || 'unknown',
          seed.wechatState || 'unknown',
          seed.bridgeState || 'unknown',
          seed.remoteViewState || 'detached',
          seed.displayId ?? null,
          seed.remoteTransport ?? null,
          seed.remotePort ?? null,
          seed.lastHeartbeatAt ?? null,
          seed.lastError ?? null,
          seed.runtimeGeneration ?? 0,
          now,
        ],
      )
      return sqlDb.get('SELECT * FROM wechat_personal_runtime_state WHERE account_id = ?', [accountId])
    })
    const runtimeState = runtimeStateFromSql(row)
    this.state.personalWechatRuntimeStates[accountId] = runtimeState
    return runtimeState
  }

  async setPersonalWechatDesiredState(accountId, desiredState, { incrementGeneration = false } = {}) {
    if (!new Set(['stopped', 'running']).has(desiredState)) {
      throw new AppError('Runtime desired state 无效', 400, 'invalid_runtime_desired_state')
    }
    await this.ensurePersonalWechatRuntimeState(accountId)
    const row = await this.enqueueSql((sqlDb) => {
      sqlDb.run(
        `UPDATE wechat_personal_runtime_state
         SET desired_state = ?,
             runtime_generation = runtime_generation + ?,
             updated_at = ?
         WHERE account_id = ?`,
        [desiredState, incrementGeneration ? 1 : 0, Date.now(), accountId],
      )
      return sqlDb.get('SELECT * FROM wechat_personal_runtime_state WHERE account_id = ?', [accountId])
    })
    const runtimeState = runtimeStateFromSql(row)
    this.state.personalWechatRuntimeStates[accountId] = runtimeState
    return runtimeState
  }

  async updatePersonalWechatRuntimeObservation(accountId, patch = {}, { expectedGeneration = null } = {}) {
    await this.ensurePersonalWechatRuntimeState(accountId)
    const columns = {
      runtimeState: 'runtime_state',
      wechatState: 'wechat_state',
      bridgeState: 'bridge_state',
      remoteViewState: 'remote_view_state',
      displayId: 'display_id',
      remoteTransport: 'remote_transport',
      remotePort: 'remote_port',
      lastHeartbeatAt: 'last_heartbeat_at',
      lastError: 'last_error',
    }
    const entries = Object.entries(patch).filter(([key]) => columns[key])
    if (entries.length === 0) return this.getPersonalWechatRuntimeState(accountId)
    const values = entries.map(([, value]) => value ?? null)
    const assignments = entries.map(([key]) => `${columns[key]} = ?`)
    assignments.push('updated_at = ?')
    values.push(Date.now(), accountId)
    let where = 'account_id = ?'
    if (expectedGeneration != null) {
      where += ' AND runtime_generation = ?'
      values.push(expectedGeneration)
    }
    const row = await this.enqueueSql((sqlDb) => {
      const result = sqlDb.run(
        `UPDATE wechat_personal_runtime_state SET ${assignments.join(', ')} WHERE ${where}`,
        values,
      )
      if (expectedGeneration != null && Number(result.changes) === 0) return null
      return sqlDb.get('SELECT * FROM wechat_personal_runtime_state WHERE account_id = ?', [accountId])
    })
    if (!row) return null
    const runtimeState = runtimeStateFromSql(row)
    this.state.personalWechatRuntimeStates[accountId] = runtimeState
    return runtimeState
  }

  recordPersonalWechatBridgeHeartbeat(accountId, generation, patch = {}) {
    return this.updatePersonalWechatRuntimeObservation(accountId, {
      ...patch,
      bridgeState: patch.bridgeState || 'healthy',
      lastHeartbeatAt: patch.lastHeartbeatAt || Date.now(),
    }, { expectedGeneration: generation })
  }

  async archivePersonalWechatLoginAttempt(account, reason = 'abandoned') {
    if (!this.state.personalWechatLoginHistory) this.state.personalWechatLoginHistory = []
    this.state.personalWechatLoginHistory.push({
      id: `pwx_hist_${randomUUID()}`,
      archivedAt: Date.now(),
      reason: String(reason || 'abandoned').slice(0, 64),
      account: { ...account },
    })
    if (this.state.personalWechatLoginHistory.length > 200) {
      this.state.personalWechatLoginHistory = this.state.personalWechatLoginHistory.slice(-200)
    }
    await this.persist()
    return true
  }

  listPersonalWechatLoginHistory(limit = 50) {
    return (this.state.personalWechatLoginHistory || [])
      .sort((a, b) => b.archivedAt - a.archivedAt)
      .slice(0, limit)
  }

  async deleteDesktopInstance(instanceId) {
    if (!this.getDesktopInstance(instanceId)) return false
    delete this.state.desktopInstances[instanceId]
    await this.persist()
    return true
  }

  async appendObserverEvent(event) {
    if (!Array.isArray(this.state.observerEvents)) this.state.observerEvents = []
    const row = {
      eventId: `obs_${randomUUID()}`,
      createdAt: Date.now(),
      ...event,
    }
    this.state.observerEvents.push(row)
    if (this.state.observerEvents.length > 500) {
      this.state.observerEvents = this.state.observerEvents.slice(-500)
    }
    await this.persist()
    return row
  }

  listObserverEvents(accountId, limit = 50) {
    return (this.state.observerEvents || [])
      .filter((item) => !accountId || item.accountId === accountId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
  }
}

function runtimeStateFromSql(row) {
  if (!row) return null
  return {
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

function cleanProviderId(value) {
  const cleaned = String(value || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 64)
  return cleaned || ''
}
