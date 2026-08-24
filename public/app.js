const platform = window.MiaoMiaoPlatform || {}
const {
  HOME_PAGE_META,
  renderHomePortal,
  renderAgentCenterWorkspace,
  renderPersonalWechatPage,
  destroyHomeVisuals,
} = platform

if (!window.MiaoMiaoPlatform) {
  console.error('[jiuli] ui-platform.js failed to load')
}

const PAGE_META = {
  home: { title: '九天云阙', desc: 'JiuLi Agent Platform · 游龙 · 九璃' },
  clawbot: { title: 'ClawBot', desc: '微信官方 Bot 接入 · Tencent iLink' },
  channels: { title: 'ClawBot', desc: '微信官方 Bot 接入 · Tencent iLink' },
  'personal-wechat': { title: 'PersonalWeChat', desc: '普通微信客户端 · Linux Desktop' },
  'agent-center': { title: 'AgentCenter', desc: '太虚主殿 · Agent 能力中心' },
  agents: { title: 'AgentCenter', desc: '太虚主殿 · Agent 能力中心' },
  overview: { title: '平台概览', desc: '平台运行状态与关键指标' },
  models: { title: '模型', desc: 'Model Gateway 与 Provider 状态' },
  tools: { title: 'Tools', desc: '可用工具与启用状态' },
  memory: { title: 'Memory', desc: '长期记忆条目' },
  history: { title: '聊天记录', desc: '查询与筛选历史对话' },
  system: { title: '系统', desc: 'Core 运行时与环境信息' },
  debug: { title: '调试', desc: 'Web Adapter 直连 Core 测试' },
}

const STATUS_LABELS = {
  connected: '已连接',
  disconnected: '未连接',
  connecting: '连接中',
  error: '异常',
  pending: '等待中',
}

let debugSessionId = localStorage.getItem('miaomiao-debug-session') || crypto.randomUUID()
localStorage.setItem('miaomiao-debug-session', debugSessionId)
let debugAgentId = localStorage.getItem('miaomiao-debug-agent') || ''

const els = {
  pageTitle: document.querySelector('#page-title'),
  pageDesc: document.querySelector('#page-desc'),
  sidebarStatus: document.querySelector('#sidebar-status'),
  refreshBtn: document.querySelector('#refresh-btn'),
  statsGrid: document.querySelector('#stats-grid'),
  overviewAccounts: document.querySelector('#overview-accounts'),
  overviewServices: document.querySelector('#overview-services'),
  accountsGrid: document.querySelector('#accounts-grid'),
  accountNameInput: document.querySelector('#account-name-input'),
  addAccountBtn: document.querySelector('#add-account-btn'),
  agentsList: document.querySelector('#agents-list'),
  agentEditor: document.querySelector('#agent-editor'),
  agentNameInput: document.querySelector('#agent-name-input'),
  createAgentBtn: document.querySelector('#create-agent-btn'),
  bindAgentSelect: document.querySelector('#bind-agent-select'),
  bindAccountSelect: document.querySelector('#bind-account-select'),
  bindPreview: document.querySelector('#bind-preview'),
  bindAgentBtn: document.querySelector('#bind-agent-btn'),
  modelsList: document.querySelector('#models-list'),
  modelFormTitle: document.querySelector('#model-form-title'),
  modelProviderId: document.querySelector('#model-provider-id'),
  modelDisplayName: document.querySelector('#model-display-name'),
  modelBaseUrl: document.querySelector('#model-base-url'),
  modelDefaultModel: document.querySelector('#model-default-model'),
  modelApiKey: document.querySelector('#model-api-key'),
  modelEnabled: document.querySelector('#model-enabled'),
  modelWebSearch: document.querySelector('#model-web-search'),
  saveModelBtn: document.querySelector('#save-model-btn'),
  resetModelBtn: document.querySelector('#reset-model-btn'),
  deleteModelBtn: document.querySelector('#delete-model-btn'),
  historyChannel: document.querySelector('#history-channel'),
  historyAccount: document.querySelector('#history-account'),
  historyAgent: document.querySelector('#history-agent'),
  historyRole: document.querySelector('#history-role'),
  historyKeyword: document.querySelector('#history-keyword'),
  historySession: document.querySelector('#history-session'),
  historyFrom: document.querySelector('#history-from'),
  historyTo: document.querySelector('#history-to'),
  historyConvType: document.querySelector('#history-conv-type'),
  historySearchBtn: document.querySelector('#history-search-btn'),
  historyResetBtn: document.querySelector('#history-reset-btn'),
  historyLog: document.querySelector('#history-log'),
  historyCount: document.querySelector('#history-count'),
  historyMoreBtn: document.querySelector('#history-more-btn'),
  sessionsList: document.querySelector('#sessions-list'),
  sessionsCount: document.querySelector('#sessions-count'),
  modelModelsList: document.querySelector('#model-models-list'),
  debugAgentSelect: document.querySelector('#debug-agent-select'),
  debugAgentPreview: document.querySelector('#debug-agent-preview'),
  debugSessionIdInput: document.querySelector('#debug-session-id'),
  debugNewSessionBtn: document.querySelector('#debug-new-session'),
  debugViewHistoryBtn: document.querySelector('#debug-view-history'),
  toolsList: document.querySelector('#tools-list'),
  memoryList: document.querySelector('#memory-list'),
  systemInfo: document.querySelector('#system-info'),
  chatForm: document.querySelector('#chat-form'),
  chatInput: document.querySelector('#message-input'),
  messages: document.querySelector('#messages'),
  qrModal: document.querySelector('#qr-modal'),
  qrImage: document.querySelector('#qr-image'),
  qrPlaceholder: document.querySelector('#qr-placeholder'),
  qrStatus: document.querySelector('#qr-status'),
  qrFallbackLink: document.querySelector('#qr-fallback-link'),
  toast: document.querySelector('#toast'),
}

let pollTimer = null
let toastTimer = null
let accountsCache = []
let agentsCache = []
let modelsCache = []
let selectedAgentId = ''
let editingModelId = ''
let historyItems = []
let historyOffset = 0
let historyTotal = 0

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatTime(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('zh-CN', { hour12: false })
}

function resolveQrSrc(payload) {
  if (payload.qrcodeImageDataUrl) return payload.qrcodeImageDataUrl
  const content = String(payload.qrcodeImgContent || '').trim()
  if (content.startsWith('data:image/')) return content
  if (content.startsWith('http://') || content.startsWith('https://')) return content
  if (content) return `data:image/png;base64,${content.replace(/\s/g, '')}`
  const url = payload.qrcodeImageUrl || ''
  if (url.startsWith('http://') || url.startsWith('https://')) return url
  return ''
}

function statusBadge(status) {
  const cls = ['connected', 'connecting', 'pending'].includes(status) ? status : 'disconnected'
  const label = STATUS_LABELS[status] || status
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`
}

function showToast(message, isError = false, durationMs = 3200) {
  if (!els.toast) return
  els.toast.textContent = message
  els.toast.classList.toggle('error', isError)
  els.toast.hidden = false
  clearTimeout(toastTimer)
  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      els.toast.hidden = true
    }, durationMs)
  }
}

function upsertAccount(account) {
  if (!account?.accountId) return
  const index = accountsCache.findIndex((item) => item.accountId === account.accountId)
  if (index >= 0) accountsCache[index] = account
  else accountsCache.unshift(account)
  renderAccountViews()
}

function accountMetaHtml(account) {
  return `
    <dl class="account-meta">
      <dt>账号 ID</dt><dd class="mono">${escapeHtml(account.accountId)}</dd>
      <dt>Bot ID</dt><dd>${escapeHtml(account.botId || '未绑定')}</dd>
      <dt>微信用户</dt><dd>${escapeHtml(account.ownerUserId || '—')}</dd>
      <dt>绑定 Agent</dt><dd>${escapeHtml(account.boundAgentName || account.boundAgentId || '默认')}</dd>
      <dt>连接时间</dt><dd>${formatTime(account.connectedAt)}</dd>
      <dt>最后同步</dt><dd>${formatTime(account.lastSyncAt)}</dd>
      <dt>消息数</dt><dd>${account.messageCount ?? 0}</dd>
    </dl>
  `
}

function accountCardHtml(account) {
  const canDisconnect = account.status === 'connected' || account.status === 'connecting'
  return `
    <article class="account-card" data-account-id="${escapeHtml(account.accountId)}">
      <div class="account-card-head">
        <input type="text" class="account-name" value="${escapeHtml(account.displayName)}" maxlength="120" aria-label="账号显示名" />
        ${statusBadge(account.status)}
      </div>
      ${accountMetaHtml(account)}
      <div class="actions">
        <button type="button" class="btn btn-sm btn-primary" data-login="${escapeHtml(account.accountId)}">扫码登录</button>
        <button type="button" class="btn btn-sm btn-secondary" data-save="${escapeHtml(account.accountId)}">保存名称</button>
        <button type="button" class="btn btn-sm btn-secondary" data-disconnect="${escapeHtml(account.accountId)}" ${canDisconnect ? '' : 'disabled'}>断开</button>
        <button type="button" class="btn btn-sm btn-danger" data-delete="${escapeHtml(account.accountId)}">删除</button>
      </div>
    </article>
  `
}

function renderAccountViews() {
  if (els.accountsGrid) {
    els.accountsGrid.innerHTML = accountsCache.length === 0
      ? '<p class="empty">暂无账号，请先添加微信 Channel Account</p>'
      : accountsCache.map(accountCardHtml).join('')
    bindAccountGridEvents()
  }

  if (els.overviewAccounts) {
    els.overviewAccounts.innerHTML = accountsCache.length === 0
      ? '<p class="empty">暂无微信账号</p>'
      : accountsCache.map((account) => `
        <div class="list-item">
          <div>
            <strong>${escapeHtml(account.displayName)}</strong>
            <small>
              ${statusBadge(account.status)}
              Bot ${escapeHtml(account.botId || '未绑定')}
              · Agent ${escapeHtml(account.boundAgentName || '默认')}
              · 消息 ${account.messageCount ?? 0}
            </small>
          </div>
        </div>
      `).join('')
  }

  renderBindOptions()
  renderBindPreview()
}

function renderBindOptions() {
  if (!els.bindAccountSelect) return
  const selected = els.bindAccountSelect.value
  els.bindAccountSelect.innerHTML = '<option value="">选择微信账号</option>'
  for (const account of accountsCache) {
    const option = document.createElement('option')
    option.value = account.accountId
    option.textContent = `${account.displayName} (${STATUS_LABELS[account.status] || account.status})`
    els.bindAccountSelect.append(option)
  }
  if (selected && accountsCache.some((item) => item.accountId === selected)) {
    els.bindAccountSelect.value = selected
  }
}

function renderBindPreview() {
  if (!els.bindPreview) return
  const accountId = els.bindAccountSelect?.value
  const account = accountsCache.find((item) => item.accountId === accountId)
  if (!account) {
    els.bindPreview.textContent = '选择账号后可预览当前绑定信息'
    return
  }
  els.bindPreview.innerHTML = `
    <strong>${escapeHtml(account.displayName)}</strong><br />
    Bot ${escapeHtml(account.botId || '未绑定')} · 微信 ${escapeHtml(account.ownerUserId || '—')}<br />
    当前 Agent：<strong>${escapeHtml(account.boundAgentName || account.boundAgentId || '默认')}</strong>
  `
}

function bindAccountGridEvents() {
  if (!els.accountsGrid) return
  els.accountsGrid.querySelectorAll('[data-login]').forEach((button) => {
    button.addEventListener('click', () => startLogin(button.dataset.login).catch((error) => showToast(error.message, true)))
  })
  els.accountsGrid.querySelectorAll('[data-save]').forEach((button) => {
    button.addEventListener('click', () => saveAccountName(button.dataset.save).catch((error) => showToast(error.message, true)))
  })
  els.accountsGrid.querySelectorAll('[data-disconnect]').forEach((button) => {
    button.addEventListener('click', () => disconnectAccount(button.dataset.disconnect).catch((error) => showToast(error.message, true)))
  })
  els.accountsGrid.querySelectorAll('[data-delete]').forEach((button) => {
    button.addEventListener('click', () => deleteAccount(button.dataset.delete).catch((error) => showToast(error.message, true)))
  })
}

async function fetchJson(url, options) {
  const response = await fetch(url, options)
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.message || '请求失败')
  return payload
}

function setOnline(online) {
  els.sidebarStatus.classList.toggle('online', online)
  els.sidebarStatus.classList.toggle('offline', !online)
  els.sidebarStatus.textContent = online ? 'Platform 在线' : 'Core 离线'
}

function switchPage(page) {
  if (page === 'channels') page = 'clawbot'
  if (page === 'agents') page = 'agent-center'
  window.JiuLiShell?.setPage(page)
  const shell = document.querySelector('.shell')
  shell?.classList.add('page-transition')
  const prevHome = document.querySelector('.page.active[data-page="home"]')
  if (prevHome && page !== 'home') destroyHomeVisuals(document.querySelector('#home-portal'))
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const target = btn.dataset.page === 'channels' ? 'clawbot' : btn.dataset.page === 'agents' ? 'agent-center' : btn.dataset.page
    btn.classList.toggle('active', target === page)
  })
  document.querySelectorAll('.page').forEach((section) => {
    const key = section.dataset.page
    const match = key === page || (page === 'clawbot' && key === 'channels') || (page === 'agent-center' && key === 'agents')
    section.hidden = !match
    section.classList.toggle('active', match)
  })
  const meta = PAGE_META[page] || HOME_PAGE_META[page] || PAGE_META.overview
  els.pageTitle.textContent = meta.title
  els.pageDesc.textContent = meta.desc
  if (typeof window.MiaoMiaoOnPage === 'function') window.MiaoMiaoOnPage(page)
  window.setTimeout(() => shell?.classList.remove('page-transition'), 650)
}

function listItem(title, subtitle, extra = '') {
  const div = document.createElement('div')
  div.className = 'list-item'
  div.innerHTML = `<div><strong>${title}</strong><small>${subtitle}</small></div>${extra}`
  return div
}

async function checkHealth() {
  try {
    const overview = await fetchJson('/api/overview')
    setOnline(true)
    renderOverview(overview)
    return overview
  } catch {
    setOnline(false)
    els.statsGrid.innerHTML = ''
    els.overviewServices.textContent = '无法连接 Core，请检查服务状态。'
    return null
  }
}

function renderOverview(overview) {
  const metrics = overview.metrics || {}
  const services = overview.services || {}
  els.statsGrid.innerHTML = [
    { label: 'ClawBot 在线', value: metrics.connectedWechatAccounts ?? 0 },
    { label: 'PersonalWeChat', value: metrics.personalWechatOnline ?? 0 },
    { label: 'Agent', value: metrics.enabledAgents ?? 0 },
    { label: '会话', value: metrics.sessions ?? 0 },
    { label: '今日消息', value: metrics.todayMessages ?? 0 },
  ].map((item) => `
    <div class="stat-card">
      <div class="label">${item.label}</div>
      <div class="value">${item.value}</div>
    </div>
  `).join('')

  els.overviewServices.innerHTML = [
    ['Core', services.agent],
    ['WeChat', services.wechat],
    ['Database', services.database],
    ['Model', services.model],
  ].map(([name, state]) => listItem(name, state || 'unknown').outerHTML).join('')
}

async function loadAccounts() {
  const payload = await fetchJson('/api/channels/wechat/accounts')
  accountsCache = payload.accounts || []
  renderAccountViews()
}

async function loadAgents() {
  const payload = await fetchJson('/api/agents')
  agentsCache = payload.agents || []
  if (!selectedAgentId && agentsCache[0]) selectedAgentId = agentsCache[0].agentId

  if (els.agentsList) {
    els.agentsList.innerHTML = agentsCache.length === 0
      ? '<p class="empty">暂无 Agent</p>'
      : ''
    for (const agent of agentsCache) {
      const item = listItem(agent.name, `${agent.defaultModel} · ${agent.enabled ? '启用' : '停用'}`)
      item.classList.add('clickable')
      if (agent.agentId === selectedAgentId) item.classList.add('active')
      item.dataset.agentId = agent.agentId
      item.addEventListener('click', () => {
        selectedAgentId = agent.agentId
        els.agentsList.querySelectorAll('.list-item').forEach((node) => {
          node.classList.toggle('active', node.dataset.agentId === selectedAgentId)
        })
        renderAgentEditor()
      })
      els.agentsList.append(item)
    }
  }

  if (els.bindAgentSelect) {
    const selected = els.bindAgentSelect.value
    els.bindAgentSelect.innerHTML = '<option value="">选择 Agent</option>'
    for (const agent of agentsCache) {
      const option = document.createElement('option')
      option.value = agent.agentId
      option.textContent = agent.name
      els.bindAgentSelect.append(option)
    }
    if (selected) els.bindAgentSelect.value = selected
  }

  if (els.agentEditor) renderAgentEditor()
  renderHistoryFilters()
  renderDebugPanel()
}

function renderAgentEditor() {
  if (!els.agentEditor) return
  const agent = agentsCache.find((item) => item.agentId === selectedAgentId)
  if (!agent) {
    els.agentEditor.innerHTML = '<p class="empty">请从左侧选择一个 Agent</p>'
    return
  }
  const modelOptions = modelsCache.map((provider) => {
    const models = provider.models?.length ? provider.models : [provider.defaultModel]
    return models.map((model) => `<option value="${escapeHtml(model)}" ${model === agent.defaultModel ? 'selected' : ''}>${escapeHtml(provider.displayName)} · ${escapeHtml(model)}</option>`).join('')
  }).join('')
  els.agentEditor.innerHTML = `
    <div class="agent-editor-form stack">
      <input class="input" id="edit-agent-name" value="${escapeHtml(agent.name)}" maxlength="120" placeholder="Agent 名称" />
      <input class="input" id="edit-agent-desc" value="${escapeHtml(agent.description || '')}" maxlength="500" placeholder="描述" />
      <select class="select" id="edit-agent-model">${modelOptions || `<option value="${escapeHtml(agent.defaultModel)}">${escapeHtml(agent.defaultModel)}</option>`}</select>
      <textarea id="edit-agent-prompt" placeholder="System Prompt（留空则使用默认人格）">${escapeHtml(agent.systemPrompt || '')}</textarea>
      <div class="grid-2">
        <input class="input" id="edit-agent-temp" type="number" min="0" max="2" step="0.1" value="${agent.temperature ?? 0.7}" placeholder="Temperature" />
        <input class="input" id="edit-agent-max-tokens" type="number" min="128" max="8192" step="64" value="${agent.maxTokens ?? 900}" placeholder="Max Tokens" />
      </div>
      <label class="checkbox-row"><input type="checkbox" id="edit-agent-enabled" ${agent.enabled ? 'checked' : ''} /> 启用 Agent</label>
      <div class="actions">
        <button type="button" class="btn btn-primary" id="save-agent-btn">保存配置</button>
        <button type="button" class="btn btn-secondary" id="debug-agent-btn">在此 Agent 下调试</button>
        ${agent.agentId !== 'agent_miaomiao_default' ? '<button type="button" class="btn btn-danger" id="delete-agent-btn">删除 Agent</button>' : ''}
      </div>
      <small style="color:var(--text-muted)">Agent ID: ${escapeHtml(agent.agentId)}</small>
    </div>
  `
  document.querySelector('#save-agent-btn')?.addEventListener('click', () => saveAgent(agent.agentId).catch((error) => showToast(error.message, true)))
  document.querySelector('#debug-agent-btn')?.addEventListener('click', () => openDebugForAgent(agent.agentId))
  document.querySelector('#delete-agent-btn')?.addEventListener('click', () => deleteAgent(agent.agentId).catch((error) => showToast(error.message, true)))
}

async function saveAgent(agentId) {
  const body = {
    name: document.querySelector('#edit-agent-name')?.value.trim(),
    description: document.querySelector('#edit-agent-desc')?.value.trim(),
    defaultModel: document.querySelector('#edit-agent-model')?.value,
    systemPrompt: document.querySelector('#edit-agent-prompt')?.value.trim() || null,
    temperature: Number(document.querySelector('#edit-agent-temp')?.value || 0.7),
    maxTokens: Number(document.querySelector('#edit-agent-max-tokens')?.value || 900),
    enabled: document.querySelector('#edit-agent-enabled')?.checked,
  }
  if (!body.name) throw new Error('Agent 名称不能为空')
  const payload = await fetchJson(`/api/agents/${agentId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  selectedAgentId = payload.agent.agentId
  await loadAgents()
  showToast(`已保存 Agent「${payload.agent.name}」`)
}

async function deleteAgent(agentId) {
  const agent = agentsCache.find((item) => item.agentId === agentId)
  if (!window.confirm(`确定删除 Agent「${agent?.name || agentId}」？`)) return
  await fetchJson(`/api/agents/${agentId}`, { method: 'DELETE' })
  if (selectedAgentId === agentId) selectedAgentId = ''
  if (debugAgentId === agentId) debugAgentId = ''
  await loadAgents()
  showToast('Agent 已删除')
}

function openDebugForAgent(agentId) {
  debugAgentId = agentId
  localStorage.setItem('miaomiao-debug-agent', debugAgentId)
  switchPage('debug')
}

function renderDebugPanel() {
  if (els.debugSessionIdInput) els.debugSessionIdInput.value = debugSessionId
  if (!els.debugAgentSelect) return
  els.debugAgentSelect.innerHTML = agentsCache.map((agent) => (
    `<option value="${escapeHtml(agent.agentId)}" ${agent.agentId === debugAgentId ? 'selected' : ''}>${escapeHtml(agent.name)}</option>`
  )).join('')
  if (!debugAgentId && agentsCache[0]) debugAgentId = agentsCache[0].agentId
  if (debugAgentId) els.debugAgentSelect.value = debugAgentId
  renderDebugAgentPreview()
}

function renderDebugAgentPreview() {
  if (!els.debugAgentPreview) return
  const agent = agentsCache.find((item) => item.agentId === (els.debugAgentSelect?.value || debugAgentId))
  const deepseek = modelsCache.find((item) => item.providerId === 'deepseek')
  if (!agent) {
    els.debugAgentPreview.textContent = '选择 Agent 后可预览 Prompt 与模型'
    return
  }
  const promptPreview = agent.systemPrompt
    ? agent.systemPrompt.slice(0, 280) + (agent.systemPrompt.length > 280 ? '…' : '')
    : '（使用默认人格 Prompt）'
  const webSearchNote = deepseek?.webSearchEnabled !== false
    ? ' · 联网搜索默认开启（DeepSeek Responses API）'
    : ' · 联网搜索已关闭'
  els.debugAgentPreview.innerHTML = `
    <strong>${escapeHtml(agent.name)}</strong> · 模型 ${escapeHtml(agent.defaultModel)}${webSearchNote}<br />
    Prompt 预览：${escapeHtml(promptPreview)}
  `
}

function newDebugSession() {
  const next = crypto.randomUUID()
  localStorage.setItem('miaomiao-debug-session', next)
  debugSessionId = next
  if (els.debugSessionIdInput) els.debugSessionIdInput.value = next
  if (els.messages) els.messages.innerHTML = ''
  addChatMessage('assistant', '已开启新的调试会话。')
  showToast('已创建新调试会话')
}

function viewDebugHistory() {
  if (els.historySession) els.historySession.value = debugSessionId
  if (els.historyChannel) els.historyChannel.value = 'web'
  if (els.historyAgent && debugAgentId) els.historyAgent.value = debugAgentId
  switchPage('history')
  loadSessionsList().catch(console.error)
  loadHistory(true).catch(console.error)
}

async function loadModels() {
  const payload = await fetchJson('/api/models')
  modelsCache = payload.providers || []
  els.modelsList.innerHTML = modelsCache.length === 0
    ? '<p class="empty">暂无模型配置</p>'
    : ''
  for (const provider of modelsCache) {
    const item = listItem(
      provider.displayName,
      `${provider.enabled ? '启用' : '停用'} · ${provider.configured ? '已配置 Key' : '未配置 Key'} · ${provider.defaultModel}${provider.webSearchEnabled !== false ? ' · 联网' : ''}`,
    )
    item.classList.add('clickable')
    if (provider.providerId === editingModelId) item.classList.add('active')
    item.dataset.providerId = provider.providerId
    item.addEventListener('click', () => fillModelForm(provider))
    els.modelsList.append(item)
  }
  if (!editingModelId) resetModelForm()
  renderAgentEditor()
}

function fillModelForm(provider) {
  editingModelId = provider.providerId
  els.modelFormTitle.textContent = `编辑 · ${provider.displayName}`
  els.modelProviderId.value = provider.providerId
  els.modelProviderId.disabled = true
  els.modelDisplayName.value = provider.displayName
  els.modelBaseUrl.value = provider.baseUrl
  els.modelDefaultModel.value = provider.defaultModel
  els.modelModelsList.value = (provider.models?.length ? provider.models : [provider.defaultModel]).join('\n')
  els.modelApiKey.value = ''
  els.modelEnabled.checked = provider.enabled
  if (els.modelWebSearch) {
    els.modelWebSearch.checked = provider.webSearchEnabled !== false
    els.modelWebSearch.disabled = provider.providerId !== 'deepseek' && !String(provider.baseUrl || '').includes('deepseek.com')
  }
  els.deleteModelBtn.hidden = provider.providerId === 'deepseek'
  els.modelsList.querySelectorAll('.list-item').forEach((node) => {
    node.classList.toggle('active', node.dataset.providerId === editingModelId)
  })
}

function resetModelForm() {
  editingModelId = ''
  els.modelFormTitle.textContent = '添加模型配置'
  els.modelProviderId.value = ''
  els.modelProviderId.disabled = false
  els.modelDisplayName.value = ''
  els.modelBaseUrl.value = 'https://api.openai.com/v1'
  els.modelDefaultModel.value = ''
  els.modelModelsList.value = ''
  els.modelApiKey.value = ''
  els.modelEnabled.checked = true
  if (els.modelWebSearch) {
    els.modelWebSearch.checked = true
    els.modelWebSearch.disabled = false
  }
  els.deleteModelBtn.hidden = true
}

function isDeepSeekProviderConfig(body) {
  const id = String(body?.providerId || editingModelId || '').toLowerCase()
  const baseUrl = String(body?.baseUrl || '').toLowerCase()
  return id === 'deepseek' || baseUrl.includes('deepseek.com')
}

async function saveModel() {
  const models = els.modelModelsList.value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean)
  const body = {
    providerId: els.modelProviderId.value.trim(),
    displayName: els.modelDisplayName.value.trim(),
    baseUrl: els.modelBaseUrl.value.trim(),
    defaultModel: els.modelDefaultModel.value.trim(),
    enabled: els.modelEnabled.checked,
  }
  if (isDeepSeekProviderConfig(body)) {
    body.webSearchEnabled = els.modelWebSearch?.checked !== false
  }
  if (models.length) body.models = models
  else if (body.defaultModel) body.models = [body.defaultModel]
  const apiKey = els.modelApiKey.value.trim()
  if (apiKey) body.apiKey = apiKey
  if (!body.displayName || !body.baseUrl || !body.defaultModel) {
    showToast('请填写完整的模型配置', true)
    return
  }
  if (editingModelId) {
    await fetchJson(`/api/models/${editingModelId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    showToast('模型配置已更新')
  } else {
    if (!body.providerId) {
      showToast('请填写 Provider ID', true)
      return
    }
    await fetchJson('/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    showToast('模型配置已添加')
  }
  await loadModels()
}

async function deleteModel() {
  if (!editingModelId) return
  if (!window.confirm(`确定删除模型配置「${editingModelId}」？`)) return
  await fetchJson(`/api/models/${editingModelId}`, { method: 'DELETE' })
  resetModelForm()
  await loadModels()
  showToast('模型配置已删除')
}

function renderHistoryFilters() {
  if (!els.historyAccount || !els.historyAgent) return
  const accountValue = els.historyAccount.value
  const agentValue = els.historyAgent.value
  els.historyAccount.innerHTML = '<option value="">全部账号</option>'
  for (const account of accountsCache) {
    const option = document.createElement('option')
    option.value = account.accountId
    option.textContent = account.displayName
    els.historyAccount.append(option)
  }
  els.historyAgent.innerHTML = '<option value="">全部 Agent</option>'
  for (const agent of agentsCache) {
    const option = document.createElement('option')
    option.value = agent.agentId
    option.textContent = agent.name
    els.historyAgent.append(option)
  }
  if (accountValue) els.historyAccount.value = accountValue
  if (agentValue) els.historyAgent.value = agentValue
}

function parseDateInput(value) {
  if (!value) return 0
  const ts = new Date(value).getTime()
  return Number.isFinite(ts) ? ts : 0
}

function historyQuery(offset = 0) {
  const params = new URLSearchParams()
  if (els.historyChannel?.value) params.set('channel', els.historyChannel.value)
  if (els.historyAccount?.value) params.set('accountId', els.historyAccount.value)
  if (els.historyAgent?.value) params.set('agentId', els.historyAgent.value)
  if (els.historyRole?.value) params.set('role', els.historyRole.value)
  if (els.historyConvType?.value) params.set('conversationType', els.historyConvType.value)
  if (els.historyKeyword?.value.trim()) params.set('q', els.historyKeyword.value.trim())
  if (els.historySession?.value.trim()) params.set('sessionId', els.historySession.value.trim())
  const from = parseDateInput(els.historyFrom?.value)
  const to = parseDateInput(els.historyTo?.value)
  if (from) params.set('from', String(from))
  if (to) params.set('to', String(to))
  params.set('limit', '50')
  params.set('offset', String(offset))
  return `/api/messages?${params.toString()}`
}

function resetHistoryFilters() {
  if (els.historyChannel) els.historyChannel.value = ''
  if (els.historyAccount) els.historyAccount.value = ''
  if (els.historyAgent) els.historyAgent.value = ''
  if (els.historyRole) els.historyRole.value = ''
  if (els.historyConvType) els.historyConvType.value = ''
  if (els.historyKeyword) els.historyKeyword.value = ''
  if (els.historySession) els.historySession.value = ''
  if (els.historyFrom) els.historyFrom.value = ''
  if (els.historyTo) els.historyTo.value = ''
  loadSessionsList().catch(console.error)
  loadHistory(true).catch(console.error)
}

async function loadSessionsList() {
  if (!els.sessionsList) return
  const params = new URLSearchParams()
  if (els.historyChannel?.value) params.set('channel', els.historyChannel.value)
  if (els.historyAccount?.value) params.set('accountId', els.historyAccount.value)
  if (els.historyAgent?.value) params.set('agentId', els.historyAgent.value)
  if (els.historyKeyword?.value.trim()) params.set('q', els.historyKeyword.value.trim())
  const payload = await fetchJson(`/api/sessions?${params.toString()}`)
  const sessions = payload.sessions || []
  if (els.sessionsCount) els.sessionsCount.textContent = `${sessions.length} 个会话`
  const activeSession = els.historySession?.value.trim()
  els.sessionsList.innerHTML = sessions.length === 0
    ? '<p class="empty" style="padding:12px">暂无会话</p>'
    : sessions.map((session) => `
      <div class="session-item ${session.sessionId === activeSession ? 'active' : ''}" data-session-id="${escapeHtml(session.sessionId)}">
        <strong>${escapeHtml(session.channelUserId || session.sessionId)}</strong>
        <small>${escapeHtml(session.channel)} · Agent ${escapeHtml(session.agentId || '—')} · ${session.messageCount} 条 · ${formatTime(session.lastMessageAt)}</small>
      </div>
    `).join('')
  els.sessionsList.querySelectorAll('.session-item').forEach((node) => {
    node.addEventListener('click', () => {
      if (els.historySession) els.historySession.value = node.dataset.sessionId
      els.sessionsList.querySelectorAll('.session-item').forEach((item) => {
        item.classList.toggle('active', item.dataset.sessionId === node.dataset.sessionId)
      })
      loadHistory(true).catch((error) => showToast(error.message, true))
    })
  })
}

function renderHistoryItems() {
  if (!els.historyLog) return
  if (historyItems.length === 0) {
    els.historyLog.innerHTML = '<p class="empty">暂无匹配的聊天记录</p>'
  } else {
    els.historyLog.innerHTML = historyItems.map((item) => `
      <div class="history-item ${item.role}">
        <div class="history-meta">
          <strong>${item.role === 'user' ? '用户' : '助手'}</strong>
          <span>${formatTime(item.createdAt)}</span>
          <span>${escapeHtml(item.channel || '—')}</span>
          <span>${item.conversationType === 'private' ? '私聊' : escapeHtml(item.conversationType || '—')}</span>
          <span>用户 ${escapeHtml(item.channelUserId || '—')}</span>
          <span>Agent ${escapeHtml(item.agentId || '—')}</span>
          <span>Session ${escapeHtml(item.sessionId || '—')}</span>
          ${item.model ? `<span>Model ${escapeHtml(item.model)}</span>` : ''}
        </div>
        <div class="history-content">${escapeHtml(item.content)}</div>
      </div>
    `).join('')
  }
  if (els.historyCount) els.historyCount.textContent = `共 ${historyTotal} 条`
  if (els.historyMoreBtn) els.historyMoreBtn.hidden = historyItems.length >= historyTotal
}

async function loadHistory(reset = false) {
  if (reset) {
    historyOffset = 0
    historyItems = []
  }
  const payload = await fetchJson(historyQuery(historyOffset))
  historyTotal = payload.total || 0
  historyItems = reset ? (payload.items || []) : historyItems.concat(payload.items || [])
  renderHistoryItems()
}

async function loadMoreHistory() {
  if (historyItems.length >= historyTotal) return
  historyOffset = historyItems.length
  await loadHistory(false)
}

async function loadTools() {
  const payload = await fetchJson('/api/tools')
  els.toolsList.innerHTML = ''
  for (const tool of payload.tools || []) {
    els.toolsList.append(listItem(tool.name, tool.enabled ? '已启用' : '已关闭', tool.description || ''))
  }
}

async function loadMemory() {
  const payload = await fetchJson('/api/memories')
  const memories = payload.memories || []
  els.memoryList.innerHTML = memories.length === 0
    ? '<p class="empty">暂无独立长期记忆条目</p>'
    : ''
  for (const memory of memories) {
    els.memoryList.append(listItem(memory.scope, memory.content))
  }
}

async function loadSystem() {
  const payload = await fetchJson('/api/system')
  const ws = payload.webSearch || {}
  els.systemInfo.textContent = [
    `Service: ${payload.service} ${payload.version}`,
    `Host: ${payload.host}:${payload.port}`,
    `Database: ${payload.services?.database}`,
    `Redis: ${payload.services?.redis}`,
    `iLink: ${payload.ilinkBaseUrl} (botType ${payload.ilinkBotType})`,
    `Web Search: ${ws.defaultEnabled ? '默认开启' : '关闭'} (${ws.via || 'n/a'} · ${ws.model || 'n/a'})`,
  ].join('\n')
}

function getAccountNameInput(accountId) {
  const card = els.accountsGrid?.querySelector(`[data-account-id="${accountId}"]`)
  return card?.querySelector('.account-name') || null
}

async function saveAccountName(accountId) {
  const input = getAccountNameInput(accountId)
  const displayName = input?.value.trim()
  if (!displayName) throw new Error('显示名不能为空')
  const payload = await fetchJson(`/api/channels/wechat/accounts/${accountId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName }),
  })
  upsertAccount(payload.account)
  showToast(`已更新账号「${payload.account.displayName}」`)
}

async function deleteAccount(accountId) {
  const account = accountsCache.find((item) => item.accountId === accountId)
  const label = account?.displayName || accountId
  if (!window.confirm(`确定删除账号「${label}」？\n这会断开连接并移除绑定记录，且不可恢复。`)) return
  await fetchJson(`/api/channels/wechat/accounts/${accountId}`, { method: 'DELETE' })
  accountsCache = accountsCache.filter((item) => item.accountId !== accountId)
  renderAccountViews()
  showToast(`已删除账号「${label}」`)
}

function openQrModal(account) {
  els.qrModal.hidden = false
  els.qrImage.hidden = true
  els.qrPlaceholder.hidden = false
  els.qrPlaceholder.textContent = '正在加载二维码…'
  els.qrStatus.textContent = account
    ? `正在为「${account.displayName}」生成二维码…`
    : '等待扫码…'
  els.qrFallbackLink.hidden = true
}

function closeQrModal() {
  els.qrModal.hidden = true
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

function showQrImage(src) {
  els.qrImage.onload = () => {
    els.qrImage.hidden = false
    els.qrPlaceholder.hidden = true
  }
  els.qrImage.onerror = () => {
    els.qrPlaceholder.hidden = false
    els.qrPlaceholder.textContent = '二维码图片加载失败，请使用下方链接'
    els.qrImage.hidden = true
  }
  els.qrImage.src = src
  if (src.startsWith('http://') || src.startsWith('https://')) {
    els.qrFallbackLink.href = src
    els.qrFallbackLink.hidden = false
  } else {
    els.qrFallbackLink.hidden = true
  }
}

async function startLogin(accountId) {
  const account = accountsCache.find((item) => item.accountId === accountId)
  openQrModal(account)
  const payload = await fetchJson(`/api/channels/wechat/accounts/${accountId}/login/qr`, { method: 'POST' })
  if (payload.account) upsertAccount(payload.account)
  const src = resolveQrSrc(payload)
  if (src) showQrImage(src)
  else els.qrPlaceholder.textContent = '未获取到二维码，请重试'
  els.qrStatus.textContent = '请使用微信扫码，并在手机上确认登录'
  pollLogin(accountId, payload.sessionId)
}

function pollLogin(accountId, sessionIdValue, attempt = 0) {
  if (els.qrModal.hidden) return
  if (attempt >= 40) {
    els.qrStatus.textContent = '扫码超时，请重新发起登录'
    return
  }
  fetchJson(`/api/channels/wechat/accounts/${accountId}/login/status?sessionId=${encodeURIComponent(sessionIdValue)}`)
    .then(async (payload) => {
      const statusText = STATUS_LABELS[payload.status] || payload.status
      els.qrStatus.textContent = `状态：${statusText}`
      if (payload.account) upsertAccount(payload.account)
      if (payload.status === 'confirmed') {
        closeQrModal()
        showToast(`账号「${payload.account?.displayName || '微信账号'}」已连接`)
        await loadAccounts()
        return
      }
      if (payload.status === 'expired') {
        els.qrStatus.textContent = '二维码已过期，请重新扫码'
        return
      }
      pollTimer = setTimeout(() => pollLogin(accountId, sessionIdValue, attempt + 1), 2000)
    })
    .catch((error) => {
      els.qrStatus.textContent = error.message || '轮询失败'
      pollTimer = setTimeout(() => pollLogin(accountId, sessionIdValue, attempt + 1), 3000)
    })
}

async function disconnectAccount(accountId) {
  const payload = await fetchJson(`/api/channels/wechat/accounts/${accountId}/disconnect`, { method: 'POST' })
  upsertAccount(payload.account)
  showToast(`已断开「${payload.account.displayName}」`)
}

async function createAccount() {
  const displayName = els.accountNameInput.value.trim() || '微信账号'
  const payload = await fetchJson('/api/channels/wechat/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName }),
  })
  els.accountNameInput.value = ''
  upsertAccount(payload.account)
  showToast(`已添加账号「${payload.account.displayName}」`)
}

async function createAgent() {
  const name = els.agentNameInput.value.trim()
  if (!name) return
  await fetchJson('/api/agents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  els.agentNameInput.value = ''
  await loadAgents()
  showToast(`已创建 Agent「${name}」`)
}

async function bindAgent() {
  const agentId = els.bindAgentSelect.value
  const accountId = els.bindAccountSelect.value
  if (!agentId || !accountId) {
    showToast('请先选择 Agent 和微信账号', true)
    return
  }
  const payload = await fetchJson(`/api/agents/${agentId}/bind-account`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId }),
  })
  if (payload.account) upsertAccount(payload.account)
  else await loadAccounts()
  renderBindPreview()
  showToast(`已将账号绑定到 Agent「${payload.agent?.name || agentId}」`)
}

function addChatMessage(role, text, pending = false) {
  const div = document.createElement('div')
  div.className = `chat-msg ${role}${pending ? ' pending' : ''}`
  div.textContent = text
  els.messages.append(div)
  els.messages.scrollTop = els.messages.scrollHeight
  return div
}

async function sendMessage(text) {
  addChatMessage('user', text)
  const pending = addChatMessage('assistant', '思考中…', true)
  const submitBtn = els.chatForm.querySelector('button')
  submitBtn.disabled = true
  els.chatInput.disabled = true
  try {
    const payload = await fetchJson('/v1/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        message: text,
        sessionId: debugSessionId,
        agentId: els.debugAgentSelect?.value || debugAgentId || undefined,
      }),
    })
    pending.remove()
    const suffix = payload.webSearchUsed ? '\n\n（已使用联网搜索）' : ''
    addChatMessage('assistant', `${payload.reply}${suffix}`)
  } catch (error) {
    pending.remove()
    addChatMessage('assistant', `连接失败：${error.message || '请稍后再试'}`)
  } finally {
    submitBtn.disabled = false
    els.chatInput.disabled = false
    els.chatInput.focus()
  }
}

async function loadAgentCenterPage() {
  await loadAgents()
  const agent = agentsCache.find((item) => item.agentId === selectedAgentId) || agentsCache[0] || null
  if (agent && !selectedAgentId) selectedAgentId = agent.agentId
  let versions = []
  let bindings = []
  if (selectedAgentId) {
    try {
      const payload = await fetchJson(`/api/agents/${selectedAgentId}/versions`)
      versions = payload.versions || []
    } catch { /* ignore */ }
    try {
      const bindPayload = await fetchJson('/api/bindings')
      bindings = bindPayload.bindings || []
    } catch { /* ignore */ }
  }
  renderAgentCenterWorkspace({
    agents: agentsCache,
    selectedAgent: agentsCache.find((item) => item.agentId === selectedAgentId) || null,
    versions,
    bindings,
    onSelect: (agentId) => {
      selectedAgentId = agentId
      loadAgentCenterPage().catch(console.error)
    },
    onSave: async (payload) => {
      try {
        if (payload.restoreVersion) {
          await fetchJson(`/api/agents/${selectedAgentId}/versions/${payload.restoreVersion}/restore`, { method: 'POST', body: '{}' })
          showToast('已恢复版本')
        } else {
          await fetchJson(`/api/agents/${payload.agentId}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
          showToast('Agent 已保存')
        }
        await loadAgentCenterPage()
      } catch (error) {
        showToast(error.message, true)
      }
    },
  })
}

document.querySelector('#agent-center-create')?.addEventListener('click', async () => {
  const name = document.querySelector('#agent-center-name')?.value?.trim()
  if (!name) return showToast('请输入 Agent 名称', true)
  try {
    const payload = await fetchJson('/api/agents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    selectedAgentId = payload.agent.agentId
    showToast('Agent 已创建')
    await loadAgentCenterPage()
  } catch (error) {
    showToast(error.message, true)
  }
})

async function refreshAll() {
  const overview = await checkHealth()
  if (overview?.metrics && window.MiaoMiaoUpdateHomeMetrics) {
    window.MiaoMiaoUpdateHomeMetrics(overview.metrics)
  }
  await Promise.all([
    loadAccounts(),
    loadAgents(),
    loadModels(),
    loadTools(),
    loadMemory(),
    loadSystem(),
  ])
  const activePage = document.querySelector('.page.active')?.dataset?.page
  if (activePage === 'home' && typeof renderHomePortal === 'function') {
    await renderHomePortal({ fetchJson, onNavigate: switchPage })
  }
  if (activePage === 'agent-center') await loadAgentCenterPage()
  if (activePage === 'personal-wechat') {
    return
  }
}

document.querySelectorAll('[data-close-modal]').forEach((el) => {
  el.addEventListener('click', closeQrModal)
})

els.refreshBtn?.addEventListener('click', () => refreshAll().catch(console.error))
els.addAccountBtn?.addEventListener('click', () => createAccount().catch((error) => showToast(error.message, true)))
els.createAgentBtn?.addEventListener('click', () => createAgent().catch((error) => showToast(error.message, true)))
els.bindAgentBtn?.addEventListener('click', () => bindAgent().catch((error) => showToast(error.message, true)))
els.bindAccountSelect?.addEventListener('change', renderBindPreview)
els.saveModelBtn?.addEventListener('click', () => saveModel().catch((error) => showToast(error.message, true)))
els.resetModelBtn?.addEventListener('click', resetModelForm)
els.deleteModelBtn?.addEventListener('click', () => deleteModel().catch((error) => showToast(error.message, true)))
els.historySearchBtn?.addEventListener('click', () => {
  loadSessionsList().catch(console.error)
  loadHistory(true).catch((error) => showToast(error.message, true))
})
els.historyResetBtn?.addEventListener('click', resetHistoryFilters)
els.historyMoreBtn?.addEventListener('click', () => loadMoreHistory().catch((error) => showToast(error.message, true)))
els.debugAgentSelect?.addEventListener('change', () => {
  debugAgentId = els.debugAgentSelect.value
  localStorage.setItem('miaomiao-debug-agent', debugAgentId)
  renderDebugAgentPreview()
})
els.debugNewSessionBtn?.addEventListener('click', newDebugSession)
els.debugViewHistoryBtn?.addEventListener('click', viewDebugHistory)

els.chatForm?.addEventListener('submit', (event) => {
  event.preventDefault()
  const text = els.chatInput.value.trim()
  if (!text) return
  els.chatInput.value = ''
  sendMessage(text)
})

els.chatInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    els.chatForm.requestSubmit()
  }
})

if (els.messages && els.messages.childElementCount === 0) {
  addChatMessage('assistant', '选择 Agent 后开始调试；消息会写入聊天记录。')
}

renderDebugPanel()

let pwxPageActive = false

window.MiaoMiaoOnPage = (page) => {
  if (pwxPageActive && page !== 'personal-wechat') {
    window.MiaoMiaoPlatform?.destroyPersonalWechatPage?.()
    pwxPageActive = false
  }
  if (page === 'home' && typeof renderHomePortal === 'function') {
    renderHomePortal({ fetchJson, onNavigate: switchPage }).catch(console.error)
  }
  if (page === 'agent-center') loadAgentCenterPage().catch(console.error)
  if (page === 'personal-wechat') {
    pwxPageActive = true
    renderPersonalWechatPage({
      fetchJson,
      showToast,
      resetStale: true,
      onRefresh: () => renderPersonalWechatPage({ fetchJson, showToast, onRefresh: refreshAll }),
    }).catch(console.error)
  }
  if (page === 'history') {
    loadSessionsList().catch(console.error)
    loadHistory(true).catch(console.error)
  }
  if (page === 'debug') renderDebugPanel()
}

window.MiaoMiaoSwitchPage = switchPage
window.__MIAOMIAO_BOOT__ = { ok: Boolean(window.MiaoMiaoPlatform), error: window.MiaoMiaoPlatform ? null : 'platform_js_failed' }
refreshAll().catch(console.error)
setInterval(() => refreshAll().catch(console.error), 60_000)
