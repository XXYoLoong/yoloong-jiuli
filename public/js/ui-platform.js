(function (global) {
  const { escapeHtml, formatTime } = global.MiaoMiaoUtils;
  const { initHomeVisuals, destroyHomeVisuals } = global.MiaoMiaoVisuals;

const HOME_PAGE_META = {
  home: { title: '九天云阙', desc: 'JiuLi Agent Platform · 游龙 · 九璃' },
  clawbot: { title: 'ClawBot', desc: '微信官方 Bot 接入 · Tencent iLink' },
  'personal-wechat': { title: 'PersonalWeChat', desc: '普通微信客户端 · Linux Desktop' },
  'agent-center': { title: 'AgentCenter', desc: '太虚主殿 · Agent 能力中心' },
}

async function renderHomePortal({ fetchJson, onNavigate }) {
  const root = document.querySelector('#home-portal')
  if (!root) return
  let overview = null
  try {
    overview = await fetchJson('/api/overview')
  } catch {
    overview = null
  }
  const metrics = overview?.metrics || {}
  const clawbotOnline = metrics.connectedWechatAccounts ?? 0
  const personalOnline = metrics.personalWechatOnline ?? 0
  const agents = metrics.enabledAgents ?? 0

  const agentEl = root.querySelector('[data-metric="agents"]')
  const clawbotEl = root.querySelector('[data-metric="clawbot"]')
  const personalEl = root.querySelector('[data-metric="personal"]')
  if (agentEl) agentEl.textContent = `${agents} Agents`
  if (clawbotEl) clawbotEl.textContent = `${clawbotOnline} 在线`
  if (personalEl) personalEl.textContent = personalOnline > 0 ? `${personalOnline} 在线` : '尚未登录'

  root._orbitMetrics = {
    enabledAgents: agents,
    defaultModel: metrics.defaultModel || '待配置',
    connectedWechatAccounts: clawbotOnline,
    clawbotStatus: clawbotOnline > 0 ? '路由正常' : '待接入',
    personalWechatOnline: personalOnline > 0 ? `${personalOnline} 在线` : '未登录',
    remoteViewStatus: personalOnline > 0 ? '可连接' : '待启动',
  }
  initHomeVisuals(root)
  root._setOrbitMetrics?.(root._orbitMetrics)
}

function renderAgentCenterWorkspace({ agents, selectedAgent, versions, bindings, onSelect, onSave }) {
  const list = document.querySelector('#agent-center-list')
  const workspace = document.querySelector('#agent-center-workspace')
  const inspector = document.querySelector('#agent-center-inspector')
  if (!list || !workspace || !inspector) return

  list.innerHTML = agents.length === 0
    ? '<p class="empty">暂无 Agent</p>'
    : agents.map((agent) => `
      <button type="button" class="agent-pick ${agent.agentId === selectedAgent?.agentId ? 'active' : ''}" data-agent="${escapeHtml(agent.agentId)}">
        <strong>${escapeHtml(agent.name)}</strong>
        <small>${escapeHtml(agent.defaultModel || '—')} · v${agent.version || 1}</small>
      </button>
    `).join('')

  list.querySelectorAll('[data-agent]').forEach((btn) => {
    btn.addEventListener('click', () => onSelect(btn.dataset.agent))
  })

  if (!selectedAgent) {
    workspace.innerHTML = '<p class="empty">选择或创建一个 Agent</p>'
    inspector.innerHTML = ''
    return
  }

  const sections = selectedAgent.promptSections || {}
  workspace.innerHTML = `
    <div class="ac-head">
      <h2>${escapeHtml(selectedAgent.name)}</h2>
      <span class="panel-meta">v${selectedAgent.version || 1} · ${escapeHtml(selectedAgent.defaultModel || '')}</span>
    </div>
    <div class="ac-tabs">
      <button type="button" class="ac-tab active" data-tab="prompt">人格 / Prompt</button>
      <button type="button" class="ac-tab" data-tab="model">模型</button>
      <button type="button" class="ac-tab" data-tab="channels">渠道</button>
      <button type="button" class="ac-tab" data-tab="versions">版本</button>
    </div>
    <div class="ac-panel active" data-panel="prompt">
      <label class="field"><span>主 System Prompt</span><textarea id="ac-system-prompt" class="textarea" rows="5">${escapeHtml(sections.systemPrompt || selectedAgent.systemPrompt || '')}</textarea></label>
      <label class="field"><span>人格 Persona</span><textarea id="ac-persona" class="textarea" rows="3">${escapeHtml(sections.persona || '')}</textarea></label>
      <label class="field"><span>行为规则</span><textarea id="ac-behavior" class="textarea" rows="3">${escapeHtml(sections.behaviorRules || '')}</textarea></label>
      <label class="field"><span>安全规则</span><textarea id="ac-safety" class="textarea" rows="3">${escapeHtml(sections.safetyRules || '')}</textarea></label>
      <label class="field"><span>输出风格</span><textarea id="ac-output" class="textarea" rows="2">${escapeHtml(sections.outputStyle || '')}</textarea></label>
      <label class="field"><span>附加指令</span><textarea id="ac-custom" class="textarea" rows="2">${escapeHtml(sections.customInstructions || '')}</textarea></label>
    </div>
    <div class="ac-panel" data-panel="model" hidden>
      <label class="field"><span>默认模型</span><input id="ac-model" class="input" value="${escapeHtml(selectedAgent.defaultModel || '')}" /></label>
      <label class="field"><span>Temperature</span><input id="ac-temp" class="input" type="number" step="0.1" value="${selectedAgent.temperature ?? 0.7}" /></label>
      <label class="field"><span>Max Tokens</span><input id="ac-tokens" class="input" type="number" value="${selectedAgent.maxTokens ?? 900}" /></label>
    </div>
    <div class="ac-panel" data-panel="channels" hidden>
      <p class="hint">账号级绑定在 ClawBot / PersonalWeChat 页面配置；此处显示会话级规则。</p>
      <div class="list">${bindings.length === 0 ? '<p class="empty">暂无会话绑定</p>' : bindings.map((item) => `
        <div class="list-item"><div><strong>${escapeHtml(item.conversationName || item.conversationId)}</strong><small>${escapeHtml(item.agentId)}</small></div></div>
      `).join('')}</div>
    </div>
    <div class="ac-panel" data-panel="versions" hidden>
      <div class="list">${versions.length === 0 ? '<p class="empty">暂无版本</p>' : versions.map((v) => `
        <div class="list-item"><div><strong>v${v.version}</strong><small>${formatTime(v.createdAt)} ${v.isCurrent ? '· 当前' : ''}</small></div>
        ${v.isCurrent ? '' : `<button type="button" class="btn btn-sm btn-secondary" data-restore="${v.version}">恢复</button>`}</div>
      `).join('')}</div>
    </div>
    <div class="actions"><button type="button" class="btn btn-primary" id="ac-save-btn">保存并创建新版本</button></div>
  `

  workspace.querySelectorAll('.ac-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      workspace.querySelectorAll('.ac-tab').forEach((t) => t.classList.toggle('active', t === tab))
      workspace.querySelectorAll('.ac-panel').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== tab.dataset.tab
        panel.classList.toggle('active', panel.dataset.panel === tab.dataset.tab)
      })
    })
  })

  workspace.querySelector('#ac-save-btn')?.addEventListener('click', () => onSave(collectAgentForm(selectedAgent)))
  workspace.querySelectorAll('[data-restore]').forEach((btn) => {
    btn.addEventListener('click', () => onSave({ restoreVersion: Number(btn.dataset.restore) }))
  })

  inspector.innerHTML = `
    <h3>Runtime</h3>
    <dl class="account-meta">
      <dt>状态</dt><dd>${selectedAgent.enabled ? 'Running' : 'Disabled'}</dd>
      <dt>Steps</dt><dd>${selectedAgent.maxAgentSteps ?? 8}</dd>
      <dt>Timeout</dt><dd>${selectedAgent.agentTimeoutMs ?? 60000}ms</dd>
      <dt>Tools</dt><dd>${(selectedAgent.tools || []).length}</dd>
    </dl>
  `
}

function collectAgentForm(agent) {
  const root = document.querySelector('#agent-center-workspace')
  return {
    agentId: agent.agentId,
    name: agent.name,
    defaultModel: root.querySelector('#ac-model')?.value || agent.defaultModel,
    temperature: Number(root.querySelector('#ac-temp')?.value ?? agent.temperature),
    maxTokens: Number(root.querySelector('#ac-tokens')?.value ?? agent.maxTokens),
    promptSections: {
      systemPrompt: root.querySelector('#ac-system-prompt')?.value || '',
      persona: root.querySelector('#ac-persona')?.value || '',
      behaviorRules: root.querySelector('#ac-behavior')?.value || '',
      safetyRules: root.querySelector('#ac-safety')?.value || '',
      outputStyle: root.querySelector('#ac-output')?.value || '',
      customInstructions: root.querySelector('#ac-custom')?.value || '',
    },
  }
}

  const PWX_SELECTED_ACCOUNT_KEY = 'miaomiao-personal-wechat-account'
  let pwxSelectedAccountId = global.localStorage?.getItem(PWX_SELECTED_ACCOUNT_KEY) || ''
  let pwxPollTimer = null
  let pwxRefreshButtonBound = false
  let pwxLastUpdatedAt = 0
  let pwxPollError = ''
  let pwxViewerContext = { account: null, mode: 'AGENT', fetchJson: null, showToast: null, refreshPage: null, channelMode: 'native' }
  let pwxRemoteView = null

  function normalizeRemoteWechatView(account) {
    if (!account) return null
    const declared = account.remoteView
    const declaredTransport = String(declared?.transport || '').toLowerCase()
    if ((declaredTransport === 'novnc' || declaredTransport === 'xpra') && declared?.url) {
      return {
        accountId: account.id,
        transport: declaredTransport,
        url: declared.url,
      }
    }
    if (account.viewer?.novncUrl) {
      return {
        accountId: account.id,
        transport: 'novnc',
        url: account.viewer.novncUrl,
      }
    }
    if (account.viewer?.viewerUrl) {
      return {
        accountId: account.id,
        transport: 'mock',
        url: account.viewer.viewerUrl,
      }
    }
    return null
  }

  function selectPwxAccount(accounts = []) {
    const account = accounts.find((item) => item.id === pwxSelectedAccountId) || accounts[0] || null
    pwxSelectedAccountId = account?.id || ''
    if (pwxSelectedAccountId) global.localStorage?.setItem(PWX_SELECTED_ACCOUNT_KEY, pwxSelectedAccountId)
    else global.localStorage?.removeItem(PWX_SELECTED_ACCOUNT_KEY)
    return account
  }

  function isPwxUiLocked(uiLock) {
    if (uiLock === true) return true
    if (typeof uiLock === 'string') return ['held', 'locked', 'busy'].includes(uiLock.toLowerCase())
    if (!uiLock || typeof uiLock !== 'object') return false
    if (uiLock.held === true || uiLock.locked === true) return true
    return ['held', 'locked', 'busy'].includes(String(uiLock.state || '').toLowerCase())
  }

  function createRemoteWechatView({
    root,
    windowRef = global,
    onStateChange = () => {},
    onManualControlChange = async () => ({}),
  }) {
    let descriptor = null
    let stableKey = ''
    let mode = 'AGENT'
    let uiLock = null
    let disconnectTimer = null
    let connectTimer = null
    let connected = null
    let manualControlEnabled = false
    let manualControlBusy = false

    function frame() {
      return root.querySelector('iframe.pwx-remote-frame')
    }

    function setState(state) {
      onStateChange(state)
    }

    function clearTimers() {
      if (disconnectTimer) windowRef.clearTimeout(disconnectTimer)
      if (connectTimer) windowRef.clearTimeout(connectTimer)
      disconnectTimer = null
      connectTimer = null
    }

    function setConnectionOverlay(visible, message = '远程画面已断开，点击下方恢复') {
      const overlay = root.querySelector('.pwx-vnc-overlay')
      if (!overlay) return
      const msg = overlay.querySelector('.pwx-vnc-overlay-msg')
      if (msg) msg.textContent = message
      overlay.hidden = !visible
    }

    function setReconnectBusy(busy) {
      root.querySelectorAll('.pwx-vnc-reconnect-fab, #pwx-reconnect-inline').forEach((button) => {
        button.disabled = busy
        if (button.classList.contains('pwx-vnc-reconnect-fab')) button.textContent = busy ? '…' : '恢复'
      })
    }

    function interactionMessage() {
      if (isPwxUiLocked(uiLock)) return '自动操作中…'
      if (mode === 'VIEW') return '仅查看 · 点击右上角后允许手动操作'
      if (mode === 'AGENT') return 'Agent 自动回复中 · 点击右上角可人工接管'
      return '人工模式 · 点击右上角允许操作完整桌面'
    }

    function applyInteraction() {
      const activeFrame = frame()
      if (!activeFrame) return
      const locked = isPwxUiLocked(uiLock)
      if (mode !== 'MANUAL' || locked) manualControlEnabled = false
      const interactive = mode === 'MANUAL' && manualControlEnabled && !locked
      if (!interactive && root.ownerDocument?.activeElement === activeFrame) activeFrame.blur()
      activeFrame.tabIndex = interactive ? 0 : -1
      activeFrame.classList.toggle('pwx-remote-viewonly', !interactive)
      activeFrame.classList.toggle('pwx-novnc-viewonly', descriptor?.transport === 'novnc' && !interactive)
      if (descriptor?.transport === 'novnc') {
        activeFrame.contentWindow?.postMessage(
          { type: 'miaomiao-vnc', command: 'setViewOnly', value: !interactive },
          windowRef.location.origin,
        )
      }
      const shield = root.querySelector('.pwx-interaction-shield')
      if (shield) {
        shield.hidden = interactive
        const label = shield.querySelector('.pwx-viewer-mode-badge')
        if (label) label.textContent = interactionMessage()
      }
      const control = root.querySelector('#pwx-manual-control-toggle')
      if (control) {
        control.disabled = locked || manualControlBusy
        control.setAttribute('aria-pressed', interactive ? 'true' : 'false')
        control.textContent = manualControlBusy
          ? '切换中…'
          : (interactive ? '结束手动操作' : '允许手动操作')
      }
    }

    async function setManualControl(enabled) {
      const requested = Boolean(enabled)
      if (!requested) {
        manualControlEnabled = false
        applyInteraction()
        await onManualControlChange(false, { mode, uiLock, descriptor })
        return true
      }
      if (manualControlBusy || isPwxUiLocked(uiLock)) return false
      manualControlBusy = true
      applyInteraction()
      try {
        const result = await onManualControlChange(true, { mode, uiLock, descriptor })
        if (result === false) return false
        if (result?.mode) mode = String(result.mode).toUpperCase()
        if (Object.prototype.hasOwnProperty.call(result || {}, 'uiLock')) uiLock = result.uiLock
        if (mode !== 'MANUAL' || isPwxUiLocked(uiLock)) return false
        manualControlEnabled = true
        return true
      } finally {
        manualControlBusy = false
        applyInteraction()
      }
    }

    function normalizedUrl(url, bustCache = false) {
      try {
        const parsed = new URL(url, windowRef.location.origin)
        parsed.searchParams.delete('_t')
        if (descriptor?.transport === 'novnc') {
          parsed.searchParams.delete('viewOnly')
          parsed.searchParams.delete('viewonly')
        }
        if (bustCache) parsed.searchParams.set('_t', String(Date.now()))
        return parsed.origin === windowRef.location.origin ? parsed.pathname + parsed.search : parsed.href
      } catch {
        return url
      }
    }

    function isSameOriginUrl(url) {
      try {
        return new URL(url, windowRef.location.origin).origin === windowRef.location.origin
      } catch {
        return false
      }
    }

    function buildMarkup(view) {
      if (view.transport === 'mock') {
        return `<img class="pwx-frame pwx-mock-frame" src="${escapeHtml(view.url)}" alt="Linux 微信客户端" />`
      }
      const transportClass = view.transport === 'novnc' ? 'pwx-novnc' : 'pwx-xpra'
      const title = view.transport === 'novnc' ? 'noVNC 远程桌面' : 'Xpra 远程桌面'
      return `<div class="pwx-viewer-stack" data-remote-transport="${view.transport}">
        <iframe class="pwx-frame pwx-remote-frame ${transportClass}" src="${escapeHtml(normalizedUrl(view.url))}" title="${title}" allow="fullscreen"></iframe>
        <div class="pwx-interaction-shield" hidden><div class="pwx-viewer-mode-badge"></div></div>
        <button type="button" class="pwx-manual-control-toggle" id="pwx-manual-control-toggle" aria-pressed="false">允许手动操作</button>
        <div class="pwx-vnc-overlay" hidden>
          <p class="pwx-vnc-overlay-msg">远程画面已断开，点击下方恢复</p>
          <button type="button" class="btn btn-primary" id="pwx-reconnect-inline">恢复远程画面</button>
        </div>
      </div>`
    }

    function scheduleConnectWatch() {
      if (connectTimer) windowRef.clearTimeout(connectTimer)
      if (descriptor?.transport === 'mock') return
      connectTimer = windowRef.setTimeout(() => {
        if (connected !== true) {
          setConnectionOverlay(true, '远程画面长时间未响应，可点击恢复')
          setState('error')
        }
      }, 25_000)
    }

    function watchFrameLoad() {
      const activeFrame = frame()
      if (!activeFrame?.addEventListener) return
      activeFrame.addEventListener('load', () => {
        connected = true
        clearTimers()
        setConnectionOverlay(false)
        setState('connected')
        applyInteraction()
      }, { once: true })
    }

    function attach(nextDescriptor, options = {}) {
      if (!nextDescriptor?.url) {
        detach()
        return false
      }
      if (!isSameOriginUrl(nextDescriptor.url)) {
        detach()
        root.innerHTML = '<div class="pwx-frame placeholder"><p>远程画面地址无效</p><small>Remote View 必须通过当前站点的同源 Gateway 提供</small></div>'
        setState('error')
        return false
      }
      mode = String(options.mode || mode || 'AGENT').toUpperCase()
      uiLock = options.uiLock ?? null
      const nextKey = `${nextDescriptor.accountId || ''}:${nextDescriptor.transport}:${nextDescriptor.url}`
      const reusable = stableKey === nextKey
        && (nextDescriptor.transport === 'mock' ? Boolean(root.querySelector('.pwx-mock-frame')) : Boolean(frame()))
      descriptor = { ...nextDescriptor }
      if (!reusable) {
        manualControlEnabled = false
        clearTimers()
        connected = descriptor.transport === 'mock' ? true : null
        root.innerHTML = buildMarkup(descriptor)
        stableKey = nextKey
        if (descriptor.transport !== 'mock') {
          watchFrameLoad()
          scheduleConnectWatch()
          setState('connecting')
        } else {
          setState('connected')
        }
      }
      applyInteraction()
      return true
    }

    function updateInteraction(options = {}) {
      mode = String(options.mode || mode || 'AGENT').toUpperCase()
      if (Object.prototype.hasOwnProperty.call(options, 'uiLock')) uiLock = options.uiLock
      applyInteraction()
    }

    async function reconnect() {
      if (!descriptor?.url || descriptor.transport === 'mock') return false
      setReconnectBusy(true)
      setConnectionOverlay(true, '正在重新连接远程画面…')
      const activeFrame = frame()
      if (activeFrame) activeFrame.src = normalizedUrl(descriptor.url, true)
      else root.innerHTML = buildMarkup(descriptor)
      clearTimers()
      connected = null
      scheduleConnectWatch()
      applyInteraction()
      setState('reconnecting')
      setReconnectBusy(false)
      return true
    }

    function detach() {
      clearTimers()
      descriptor = null
      stableKey = ''
      connected = null
      root.innerHTML = ''
      setState('detached')
    }

    function showPlaceholder(html) {
      detach()
      root.innerHTML = html
    }

    function isAttached(accountId) {
      return Boolean(descriptor && descriptor.accountId === accountId && (frame() || root.querySelector('.pwx-mock-frame')))
    }

    windowRef.addEventListener('message', (event) => {
      const activeFrame = frame()
      if (!activeFrame || event.origin !== windowRef.location.origin) return
      if (event.source && event.source !== activeFrame.contentWindow) return
      const data = event.data
      const expectedType = descriptor?.transport === 'novnc' ? 'miaomiao-vnc' : 'jiuli-remote-view'
      if (!data || data.type !== expectedType) return
      if (data.transport && data.transport !== descriptor?.transport) return
      if (data.event === 'connected') {
        connected = true
        clearTimers()
        setConnectionOverlay(false)
        setState('connected')
        applyInteraction()
      } else if (data.event === 'ready') {
        applyInteraction()
      } else if (data.event === 'reconnecting') {
        connected = false
        setConnectionOverlay(true, '正在恢复远程画面…')
        setState('reconnecting')
      } else if (data.event === 'disconnected' || data.event === 'error') {
        connected = false
        if (disconnectTimer) windowRef.clearTimeout(disconnectTimer)
        disconnectTimer = windowRef.setTimeout(() => {
          setConnectionOverlay(true, data.event === 'error' ? '远程画面连接错误' : '远程画面连接已断开')
          setState('error')
        }, 5000)
      }
    })

    root.addEventListener('click', (event) => {
      const manualControl = event.target.closest('#pwx-manual-control-toggle')
      if (manualControl) {
        event.preventDefault()
        setManualControl(!manualControlEnabled).catch(() => {
          manualControlBusy = false
          applyInteraction()
        })
        return
      }
      const button = event.target.closest('#pwx-reconnect-inline, .pwx-vnc-reconnect-fab')
      if (!button || button.disabled) return
      event.preventDefault()
      reconnect().catch(() => setReconnectBusy(false))
    })

    return { attach, updateInteraction, setManualControl, reconnect, detach, showPlaceholder, isAttached }
  }

  function pwxModeLabel(mode) {
    const m = String(mode || 'AGENT').toUpperCase()
    return ({ AGENT: 'Agent 自动回复', MANUAL: '人工接管', VIEW: '仅查看' })[m] || m
  }

  function pwxStatePresentation(kind, value) {
    const state = String(value || 'unknown').toLowerCase()
    const catalog = {
      runtime: {
        running: ['运行中', 'ok'], starting: ['启动中', 'warn'], restarting: ['重启中', 'warn'],
        stopped: ['已停止', 'neutral'], failed: ['异常', 'bad'], unknown: ['未确认', 'neutral'],
      },
      wechat: {
        authenticated: ['已登录', 'ok'], online: ['已登录', 'ok'], login_required: ['等待登录', 'warn'],
        starting: ['启动中', 'warn'], offline: ['未登录', 'neutral'], failed: ['异常', 'bad'], unknown: ['未确认', 'neutral'],
      },
      bridge: {
        healthy: ['消息桥正常', 'ok'], running: ['消息桥正常', 'ok'], starting: ['同步中', 'warn'],
        reconciling: ['同步中', 'warn'], stale: ['心跳延迟', 'warn'], failed: ['消息桥异常', 'bad'],
        unhealthy: ['消息桥异常', 'bad'], stopped: ['未运行', 'neutral'], unknown: ['未确认', 'neutral'],
      },
      view: {
        connected: ['画面已连接', 'ok'], connecting: ['连接中', 'warn'], reconnecting: ['恢复中', 'warn'],
        error: ['画面异常', 'bad'], detached: ['画面未打开', 'neutral'], unknown: ['画面未打开', 'neutral'],
      },
    }
    return catalog[kind]?.[state] || [state === 'unknown' ? '未确认' : state, 'neutral']
  }

  function renderPwxStatusRail(statusEl, account, remoteViewState) {
    if (!statusEl) return
    const runtime = account?.runtime || {}
    const hasV2Runtime = runtime.enabled !== false && runtime.runtimeState && runtime.runtimeState !== 'unknown'
    const viewState = remoteViewState || statusEl.dataset.remoteViewState || runtime.remoteViewState || 'detached'
    statusEl.dataset.remoteViewState = viewState
    const states = [
      ['runtime', 'Runtime', hasV2Runtime ? runtime.runtimeState : (account?.desktopStatus || runtime.runtimeState || 'unknown')],
      ['wechat', 'WeChat', hasV2Runtime ? runtime.wechatState : (account?.wechatStatus || account?.loginStatus || runtime.wechatState || 'unknown')],
      ['bridge', 'Bridge', runtime.bridgeState || account?.bridgeStatus || 'unknown'],
      ['view', 'Remote view', viewState],
    ]
    statusEl.innerHTML = states.map(([kind, label, value]) => {
      const [text, tone] = pwxStatePresentation(kind, value)
      return `<dl class="pwx-state" data-pwx-state="${kind}" data-tone="${tone}"><dt>${label}</dt><dd>${escapeHtml(text)}</dd></dl>`
    }).join('')
  }

  function updatePwxModeBar(side, mode) {
    const normalized = String(mode || 'AGENT').toUpperCase()
    side.querySelectorAll('[data-pwx-mode]').forEach((btn) => {
      const active = btn.dataset.pwxMode === normalized
      btn.classList.toggle('btn-primary', active)
      btn.classList.toggle('btn-secondary', !active)
      btn.classList.toggle('is-active', active)
      btn.setAttribute('aria-pressed', active ? 'true' : 'false')
    })
  }

  function updatePwxStatusMode(statusEl, account, mode) {
    const runtimeWechatState = account?.runtime?.wechatState
    const authenticated = runtimeWechatState
      ? runtimeWechatState === 'authenticated'
      : account?.loginStatus === 'online'
    if (!statusEl || !account || !authenticated) return
    void mode
    renderPwxStatusRail(statusEl, account)
  }

  function updatePwxManualPanel(side, mode) {
    const normalized = String(mode || 'AGENT').toUpperCase()
    const existing = side.querySelector('#pwx-manual-panel')
    if (existing) existing.hidden = normalized !== 'MANUAL'
  }

  async function setPwxAccountMode(side, viewer, statusEl, accountId, nextMode) {
    const res = await pwxViewerContext.fetchJson(`/api/channels/personal-wechat/accounts/${accountId}/mode`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: nextMode }),
    })
    const account = res.account || pwxViewerContext.account
    const mode = String(account?.mode || nextMode).toUpperCase()
    pwxViewerContext.mode = mode
    if (account) pwxViewerContext.account = { ...pwxViewerContext.account, ...account, mode }
    updatePwxModeBar(side, mode)
    updatePwxStatusMode(statusEl, pwxViewerContext.account, mode)
    updatePwxManualPanel(side, mode)
    pwxRemoteView?.updateInteraction({ mode, uiLock: account?.runtime?.uiLock ?? account?.uiLock })
    pwxViewerContext.showToast?.(`已切换为 ${pwxModeLabel(mode)}`, false, 2500)
    return mode
  }

  function updatePwxSideLight(side, { events, outbound, pipelineHint, mode, account, statusEl }) {
    const syncState = side.querySelector('.pwx-sync-state')
    if (syncState) {
      syncState.dataset.stale = pwxPollError ? 'true' : 'false'
      syncState.textContent = pwxPollError
        ? `状态更新失败 · ${pwxPollError}`
        : `刚刚更新 · ${new Date(pwxLastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
    }
    const hint = side.querySelector('.pwx-pipeline-hint')
    if (hint) hint.textContent = pipelineHint
    if (mode) {
      updatePwxModeBar(side, mode)
      updatePwxManualPanel(side, mode)
      if (account && statusEl) updatePwxStatusMode(statusEl, account, mode)
      pwxViewerContext.mode = mode
      if (account) pwxViewerContext.account = { ...pwxViewerContext.account, ...account, mode }
    }
    const outboundSummary = side.querySelector('.pwx-outbound-count')
    if (outboundSummary) outboundSummary.textContent = `${outbound.length} 条`
    const outboundList = side.querySelector('.pwx-outbound')
    if (outboundList) {
      outboundList.innerHTML = outbound.length === 0
        ? '<div class="pwx-empty-state">暂无出站记录</div>'
        : renderPwxOutbound(outbound)
    }
    const eventsList = side.querySelector('.pwx-events')
    if (eventsList) {
      eventsList.innerHTML = events.length === 0
        ? '<div class="pwx-empty-state">消息桥尚未捕获新消息</div>'
        : renderPwxEvents(events)
    }
  }

  function shortPwxId(value) {
    const text = String(value || '')
    if (text.length <= 15) return text || '—'
    return `${text.slice(0, 8)}…${text.slice(-5)}`
  }

  function renderPwxEvents(events) {
    return events.slice(0, 12).map((event) => {
      const type = event.conversationType === 'group' ? '群聊' : '私聊'
      const mention = event.conversationType === 'group' ? (event.mentioned ? '已 @' : '未 @') : '直接消息'
      const route = event.routeStatus || event.routing?.status || event.metadata?.routeStatus || '待路由'
      return `<button type="button" class="list-item clickable pwx-event" data-conv="${escapeHtml(event.conversationId || '')}" data-user="${escapeHtml(event.senderId || '')}" data-text="${escapeHtml(event.text || '')}">
        <div>
          <span class="pwx-log-kicker">${escapeHtml(type)} · ${escapeHtml(mention)} · ${escapeHtml(route)}</span>
          <strong>${escapeHtml(event.senderName || event.senderId || '未知发送人')}</strong>
          <small>${escapeHtml(event.text || '（无文本内容）')}</small>
          <code>${escapeHtml(shortPwxId(event.conversationId))} / ${escapeHtml(shortPwxId(event.senderId))}</code>
        </div>
      </button>`
    }).join('')
  }

  function renderPwxOutbound(outbound) {
    return outbound.slice(-12).reverse().map((item) => {
      const failed = Boolean(item.error || item.failedAt || item.status === 'failed')
      const ack = item.ackStatus || item.deliveryStatus || item.status || (item.sentAt ? '执行完成 · 未回执' : '等待执行')
      return `<div class="list-item pwx-outbound-item" data-failed="${failed ? 'true' : 'false'}">
        <div>
          <span class="pwx-log-kicker">${escapeHtml(item.conversationType === 'group' ? '群聊发送' : '私聊发送')} · ${escapeHtml(ack)}</span>
          <strong>${escapeHtml(item.toUserName || item.toUserId || '未知接收方')}</strong>
          <small>${escapeHtml(item.error || item.text || '（无文本内容）')}</small>
          <code>${escapeHtml(shortPwxId(item.conversationId))} / ${escapeHtml(shortPwxId(item.toUserId))}</code>
        </div>
      </div>`
    }).join('')
  }

  function activatePwxPanel(side, name) {
    const target = name || 'account'
    side.dataset.pwxPanel = target
    side.querySelectorAll('[data-pwx-panel-target]').forEach((button) => {
      const active = button.dataset.pwxPanelTarget === target
      button.classList.toggle('active', active)
      button.setAttribute('aria-selected', active ? 'true' : 'false')
    })
    side.querySelectorAll('[data-pwx-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.pwxPanel !== target
    })
  }

  function stopPwxPoll() {
    if (pwxPollTimer) {
      clearInterval(pwxPollTimer)
      pwxPollTimer = null
    }
  }

  function startPwxPoll(renderFn) {
    stopPwxPoll()
    pwxPollTimer = setInterval(() => {
      if (!document.querySelector('.page.active[data-page="personal-wechat"]')) return
      renderFn({ light: true }).catch(() => {})
    }, 8_000)
  }

  function destroyPersonalWechatPage() {
    stopPwxPoll()
    pwxRemoteView?.detach()
  }

  function ensurePwxSideDelegation(side, viewer, statusEl) {
    if (side.dataset.pwxDelegation === '1') return
    side.dataset.pwxDelegation = '1'
    side.addEventListener('click', async (event) => {
      const panelButton = event.target.closest('[data-pwx-panel-target]')
      if (panelButton) {
        event.preventDefault()
        activatePwxPanel(side, panelButton.dataset.pwxPanelTarget)
        return
      }

      const modeBtn = event.target.closest('[data-pwx-mode]')
      if (modeBtn) {
        event.preventDefault()
        const nextMode = modeBtn.dataset.pwxMode
        const prevMode = pwxViewerContext.mode
        updatePwxModeBar(side, nextMode)
        modeBtn.disabled = true
        side.querySelectorAll('[data-pwx-mode]').forEach((b) => { b.disabled = true })
        try {
          await setPwxAccountMode(side, viewer, statusEl, pwxViewerContext.account?.id, nextMode)
        } catch (error) {
          updatePwxModeBar(side, prevMode)
          pwxRemoteView?.updateInteraction({ mode: prevMode, uiLock: pwxViewerContext.account?.runtime?.uiLock ?? pwxViewerContext.account?.uiLock })
          pwxViewerContext.showToast?.(error.message || '模式切换失败', true)
        } finally {
          side.querySelectorAll('[data-pwx-mode]').forEach((b) => { b.disabled = false })
        }
        return
      }

      const sendBtn = event.target.closest('#pwx-send-btn')
      if (sendBtn) {
        const accountId = pwxViewerContext.account?.id
        const conversationId = side.querySelector('#pwx-send-conv')?.value?.trim()
        const toUserId = side.querySelector('#pwx-send-user')?.value?.trim()
        const text = side.querySelector('#pwx-send-text')?.value?.trim()
        if (!conversationId || !toUserId || !text) {
          pwxViewerContext.showToast?.('请填写会话、对方与内容', true)
          return
        }
        try {
          await pwxViewerContext.fetchJson(`/api/channels/personal-wechat/accounts/${accountId}/send`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ conversationId, toUserId, text }),
          })
          pwxViewerContext.showToast?.('消息已发送')
          await pwxViewerContext.refreshPage?.({ light: true })
        } catch (error) {
          pwxViewerContext.showToast?.(error.message, true)
        }
      }
    })
  }

  function setPwxLoginLoading({ statusEl, viewer, side, showToast }) {
  renderPwxStatusRail(statusEl, { runtime: { runtimeState: 'starting', wechatState: 'starting', bridgeState: 'starting' } }, 'connecting')
  const placeholder = `<div class="pwx-frame placeholder">
    <p>正在启动远程桌面与微信…</p>
    <small>请勿重复点击，启动完成后会自动显示扫码界面</small>
  </div>`
  if (pwxRemoteView) pwxRemoteView.showPlaceholder(placeholder)
  else viewer.innerHTML = placeholder
  side.innerHTML = `<div class="stack pwx-side-stack">
    <p class="panel-meta">正在启动 Linux 虚拟桌面与微信客户端…</p>
    <button type="button" class="btn btn-primary btn-block" disabled>启动中…</button>
  </div>`
  showToast('正在启动远程桌面与微信，请稍候…', false, 0)
}

async function renderPersonalWechatPage({ fetchJson, showToast, onRefresh, resetStale = false, light = false }) {
  const statusEl = document.querySelector('#pwx-status')
  const viewer = document.querySelector('#pwx-viewer')
  const side = document.querySelector('#pwx-side')
  if (!statusEl || !viewer || !side) return
  if (!pwxRemoteView) {
    pwxRemoteView = createRemoteWechatView({
      root: viewer,
      onStateChange: (state) => {
        viewer.dataset.remoteViewState = state
        renderPwxStatusRail(statusEl, pwxViewerContext.account, state)
      },
      onManualControlChange: async (enabled) => {
        if (!enabled) {
          showToast('已关闭远程输入；Channel 保持人工模式', false, 2500)
          return { mode: pwxViewerContext.mode }
        }
        const accountId = pwxViewerContext.account?.id
        if (!accountId) return false
        try {
          let nextMode = pwxViewerContext.mode
          if (nextMode !== 'MANUAL') {
            nextMode = await setPwxAccountMode(side, viewer, statusEl, accountId, 'MANUAL')
          }
          showToast('已允许手动远程操作；Agent 自动回复已暂停', false, 3500)
          return {
            mode: nextMode,
            uiLock: pwxViewerContext.account?.runtime?.uiLock ?? pwxViewerContext.account?.uiLock ?? null,
          }
        } catch (error) {
          showToast(error.message || '无法切换到人工接管', true)
          throw error
        }
      },
    })
  }
  const refreshPage = (options = {}) => renderPersonalWechatPage({
    fetchJson,
    showToast,
    onRefresh,
    ...options,
  })
  if (!pwxRefreshButtonBound) {
    const refreshButton = document.querySelector('#refresh-btn')
    if (refreshButton) {
      pwxRefreshButtonBound = true
      refreshButton.addEventListener('click', () => {
        if (!document.querySelector('.page.active[data-page="personal-wechat"]')) return
        pwxViewerContext.refreshPage?.().catch(() => {})
      })
    }
  }

  const navEntry = performance.getEntriesByType('navigation')[0]
  const isPageReload = navEntry?.type === 'reload'

  let payload
  let agents = []
  try {
    // Do not auto-reset login sessions on page reload — that tears down VNC/wechat mid-login.
    void isPageReload
    const accountsUrl = light ? '/api/channels/personal-wechat?light=1' : '/api/channels/personal-wechat'
    payload = await fetchJson(accountsUrl)
    if (!light) {
      const agentsPayload = await fetchJson('/api/agents')
      agents = agentsPayload.agents || []
    }
  } catch (error) {
    pwxPollError = error.message || '状态接口不可用'
    if (!light) {
      renderPwxStatusRail(statusEl, { runtime: { runtimeState: 'failed', wechatState: 'unknown', bridgeState: 'unknown' } }, 'error')
      side.innerHTML = `<div class="pwx-empty-state" role="alert">${escapeHtml(error.message || 'PersonalWeChat 数据加载失败')}</div>`
    } else {
      const syncState = side.querySelector('.pwx-sync-state')
      if (syncState) {
        syncState.dataset.stale = 'true'
        syncState.textContent = `状态已过期 · ${pwxPollError}`
      }
    }
    return
  }

  const accounts = payload.accounts || []
  if (accounts.length) {
    const hydrateTargets = light
      ? accounts.filter((item) => item.id === pwxSelectedAccountId || (!pwxSelectedAccountId && item === accounts[0]))
      : accounts
    await Promise.all(hydrateTargets.map(async (item) => {
      try {
        const runtimePayload = await fetchJson(`/api/channels/personal-wechat/accounts/${item.id}/runtime`)
        if (runtimePayload?.runtime) item.runtime = { ...(item.runtime || {}), ...runtimePayload.runtime }
      } catch (error) {
        item.runtimeFetchError = error.message || 'runtime unavailable'
      }
    }))
  }
  pwxLastUpdatedAt = Date.now()
  pwxPollError = ''
  const account = selectPwxAccount(accounts)
  const channelMode = payload.status?.mode || 'native'
  const hasV2Runtime = account?.runtime?.enabled !== false && account?.runtime?.runtimeState && account.runtime.runtimeState !== 'unknown'
  const runtimeState = hasV2Runtime ? account.runtime.runtimeState : (account?.desktopStatus || account?.runtime?.runtimeState)
  const wechatState = hasV2Runtime ? account.runtime.wechatState : (account?.wechatStatus || account?.loginStatus || account?.runtime?.wechatState)
  const isOnline = hasV2Runtime && account?.runtime?.wechatState
    ? wechatState === 'authenticated'
    : account?.loginStatus === 'online'
  const loginRequired = hasV2Runtime && account?.runtime?.wechatState
    ? wechatState === 'login_required'
    : account?.loginStatus === 'login_required'
  const desktopRunning = runtimeState === 'running'
  const wechatReady = account?.wechatReady === true || (Boolean(account?.remoteView?.url) && loginRequired)
  const isPending = loginRequired && desktopRunning && wechatReady
  const isStarting = loginRequired && desktopRunning && !wechatReady
  const mode = String(account?.mode || 'AGENT').toUpperCase()
  const groupPolicy = account?.replyRules?.groupReply || 'mention_only'
  const uiLock = account?.runtime?.uiLock ?? account?.uiLock ?? null

  pwxViewerContext = { account, mode, fetchJson, showToast, refreshPage, channelMode }
  renderPwxStatusRail(statusEl, account, viewer.dataset.remoteViewState || 'detached')

  const remoteDescriptor = normalizeRemoteWechatView(account)
  const keepAttached = account?.id && pwxRemoteView.isAttached(account.id)
  const canAttach = remoteDescriptor && desktopRunning && (isOnline || isPending || keepAttached)
  if (canAttach) {
    pwxRemoteView.attach(remoteDescriptor, { mode, uiLock })
  } else {
    pwxRemoteView.showPlaceholder(`<div class="pwx-frame placeholder">
      <p>${isStarting ? '正在启动远程桌面与微信…' : isPending ? '远程桌面未就绪' : '尚未登录'}</p>
      <small>${isStarting ? '若长时间无画面，请刷新页面后重新点击「登录微信」' : isPending ? '请稍候或刷新页面重试' : '点击右侧「登录微信」开始'}</small>
    </div>`)
  }

  ensurePwxSideDelegation(side, viewer, statusEl)

  let events = []
  let outbound = []
  if (isOnline && account?.id) {
    try {
      const res = await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/observer/events`)
      events = res.events || []
      const outRes = await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/outbound`)
      outbound = outRes.outbound || []
    } catch { /* ignore */ }
  }

  const pipelineHint = !desktopRunning
    ? '远程桌面已停止，消息检测与自动回复不可用'
    : `消息链路：检测 ${events.length} 条 · 出站 ${outbound.length} 条${events.length > 0 && outbound.length === 0 && mode === 'AGENT' ? ' · Agent 已生成回复但可能未成功发送，请确认当前聊天窗口已打开' : ''}`

  if (light && account?.id && side.dataset.pwxAccountId === account.id && side.querySelector('.pwx-side-stack')) {
    updatePwxSideLight(side, { events, outbound, pipelineHint, mode, account, statusEl })
    pwxRemoteView.updateInteraction({ mode, uiLock })
    return
  }

  if (!light) {
    const agentSelect = side.querySelector('#pwx-agent')
    if (agentSelect) agents = agents.length ? agents : [{ agentId: account?.agentId, name: account?.agentName || '默认' }]
  } else if (side.querySelector('#pwx-agent')) {
    agents = [{ agentId: account?.agentId, name: account?.agentName || '默认' }]
  }

  const modeBtn = (label, value) => `
    <button type="button" class="btn btn-sm ${mode === value ? 'btn-primary is-active' : 'btn-secondary'}" data-pwx-mode="${value}" aria-pressed="${mode === value ? 'true' : 'false'}">${label}</button>
  `

  const accountWechatState = (item) => item.runtime?.enabled !== false && item.runtime?.wechatState !== 'unknown'
    ? item.runtime?.wechatState
    : (item.wechatStatus || item.loginStatus || 'unknown')
  const accountRuntimeState = (item) => item.runtime?.enabled !== false && item.runtime?.runtimeState !== 'unknown'
    ? item.runtime?.runtimeState
    : (item.desktopStatus || item.runtime?.runtimeState || 'unknown')
  const accountGroups = [
    ['在线账号', accounts.filter((item) => ['authenticated', 'online'].includes(accountWechatState(item)))],
    ['等待登录', accounts.filter((item) => accountWechatState(item) === 'login_required')],
    ['其他账号', accounts.filter((item) => !['authenticated', 'online', 'login_required'].includes(accountWechatState(item)))],
  ].filter(([, items]) => items.length)
  const accountOptions = accountGroups.map(([label, items]) => `<optgroup label="${label} · ${items.length}">${items.map((item) => {
    const itemRuntime = accountRuntimeState(item)
    const itemWechat = accountWechatState(item)
    return `<option value="${escapeHtml(item.id)}" ${item.id === account?.id ? 'selected' : ''}>${escapeHtml(item.displayName || '未命名账号')} · ${escapeHtml(shortPwxId(item.id))} · ${escapeHtml(itemRuntime)}/${escapeHtml(itemWechat)}</option>`
  }).join('')}</optgroup>`).join('')
  const accountPickerHtml = accounts.length ? `
    <div class="pwx-account-head">
      <label class="field pwx-account-picker"><span>个人微信账号 · ${accounts.length}</span>
        ${accounts.length > 8 ? `<input id="pwx-account-filter" class="input" type="search" placeholder="按名称或 ID 筛选 ${accounts.length} 个账号" autocomplete="off" />` : ''}
        <select id="pwx-account" class="select">${accountOptions}</select>
      </label>
      <div class="pwx-sync-state" data-stale="false">刚刚更新 · ${new Date(pwxLastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
    </div>
  ` : `<div class="pwx-account-head"><span class="pwx-section-label">个人微信账号</span><p class="pwx-panel-copy">当前没有账号</p></div>`

  const quickControlsHtml = isOnline ? `
    <div class="pwx-quick-controls">
      <div>
        <span class="pwx-section-label">Channel mode</span>
        <div class="pwx-mode-bar pwx-segmented" role="group" aria-label="微信 Channel 模式">
          ${modeBtn('Agent', 'AGENT')}${modeBtn('人工', 'MANUAL')}${modeBtn('查看', 'VIEW')}
        </div>
      </div>
      <label class="field"><span>绑定 Agent</span>
        <select id="pwx-agent" class="select">
          ${agents.map((agentItem) => `<option value="${escapeHtml(agentItem.agentId)}" ${agentItem.agentId === account.agentId ? 'selected' : ''}>${escapeHtml(agentItem.name)}</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>群聊回复</span>
        <select id="pwx-group-policy" class="select">
          <option value="mention_only" ${groupPolicy === 'mention_only' ? 'selected' : ''}>仅被 @ 时回复</option>
          <option value="all" ${groupPolicy === 'all' ? 'selected' : ''}>回复全部群消息</option>
          <option value="disabled" ${groupPolicy === 'disabled' ? 'selected' : ''}>不回复群聊</option>
        </select>
      </label>
    </div>` : ''

  let accountPanelHtml = ''
  if (!account) {
    accountPanelHtml = `
      <h3 class="pwx-panel-title">登录个人微信</h3>
      <p class="pwx-panel-copy">微信运行在独立 Linux 桌面中。扫码后，浏览器可以随时关闭。</p>
      <button type="button" class="btn btn-primary btn-block" id="pwx-login">登录微信</button>
    `
  } else if (loginRequired && !desktopRunning) {
    accountPanelHtml = `
      <h3 class="pwx-panel-title">${escapeHtml(account.displayName || '待登录账号')}</h3>
      <p class="pwx-panel-copy">此账号的 Runtime 已停止。请在 Runtime 页签启动，再从远程窗口完成扫码。</p>
      <dl class="pwx-runtime-list"><div><dt>账号 ID</dt><dd>${escapeHtml(shortPwxId(account.id))}</dd></div></dl>
    `
  } else if (isStarting) {
    accountPanelHtml = `
      <h3 class="pwx-panel-title">正在准备登录</h3>
      <p class="pwx-panel-copy">Linux 桌面与微信客户端正在启动，画面就绪后会显示二维码。</p>
      <button type="button" class="btn btn-secondary btn-block" id="pwx-cancel-login">取消</button>
    `
  } else if (isPending) {
    accountPanelHtml = `
      <h3 class="pwx-panel-title">等待手机确认</h3>
      <p class="pwx-panel-copy">在远程窗口扫码并在手机确认，然后完成登录确认。</p>
      <button type="button" class="btn btn-primary btn-block" id="pwx-ack-login">我已在手机上确认登录</button>
      <button type="button" class="btn btn-secondary btn-block" id="pwx-cancel-login">取消</button>
    `
  } else if (isOnline) {
    accountPanelHtml = `
      <h3 class="pwx-panel-title">${escapeHtml(account.displayName || '个人微信')}</h3>
      <p class="pwx-panel-copy">账号 ${escapeHtml(shortPwxId(account.id))} · ${escapeHtml(pwxModeLabel(mode))}</p>
      <dl class="pwx-runtime-list"><div><dt>完整账号 ID</dt><dd title="${escapeHtml(account.id)}">${escapeHtml(shortPwxId(account.id))}</dd></div><div><dt>当前 Agent</dt><dd>${escapeHtml(account.agentName || account.agentId || '默认')}</dd></div></dl>
      <button type="button" class="btn btn-ghost btn-block" id="pwx-add-account">添加另一个个人微信</button>
      <div class="pwx-danger-zone">
        <p class="pwx-panel-copy">退出登录会删除当前账号会话；关闭浏览器不会。</p>
        <button type="button" class="btn btn-danger btn-block" id="pwx-logout">退出微信登录</button>
      </div>
    `
  }

  const runtime = account?.runtime || {}
  const runtimePanelHtml = account ? `
    <h3 class="pwx-panel-title">Runtime 与画面</h3>
    <p class="pwx-panel-copy pwx-pipeline-hint">${escapeHtml(pipelineHint)}</p>
    <dl class="pwx-runtime-list">
      <div><dt>Runtime</dt><dd>${escapeHtml(runtime.runtimeState || runtimeState || 'unknown')}</dd></div>
      <div><dt>WeChat</dt><dd>${escapeHtml(runtime.wechatState || wechatState || 'unknown')}</dd></div>
      <div><dt>Bridge</dt><dd>${escapeHtml(runtime.bridgeState || 'unknown')}</dd></div>
      <div><dt>Transport</dt><dd>${escapeHtml(account.remoteView?.transport || runtime.remoteTransport || account.viewer?.mode || 'unavailable')}</dd></div>
      <div><dt>Generation</dt><dd>${escapeHtml(runtime.generation ?? runtime.runtimeGeneration ?? '—')}</dd></div>
    </dl>
    ${desktopRunning
      ? `<button type="button" class="btn btn-secondary btn-block" id="pwx-restart-runtime">重启 Runtime</button>
         <button type="button" class="btn btn-ghost btn-block" id="pwx-stop-runtime">停止 Runtime</button>`
      : `<button type="button" class="btn btn-primary btn-block" id="pwx-start-desktop">启动 Runtime</button>`}
  ` : '<div class="pwx-empty-state">选择账号后查看 Runtime</div>'

  const eventsPanelHtml = isOnline ? `
    <h3 class="pwx-panel-title">消息闭环</h3>
    <p class="pwx-panel-copy">按 conversation、sender、私聊/群聊、@、路由与发送回执核对链路。</p>
    <div id="pwx-manual-panel" ${mode === 'MANUAL' ? '' : 'hidden'}>
      <span class="pwx-section-label">人工发送</span>
      <div class="stack">
        <input id="pwx-send-conv" class="input" placeholder="Conversation ID" />
        <input id="pwx-send-user" class="input" placeholder="Sender / User ID" />
        <textarea id="pwx-send-text" class="textarea" rows="3" placeholder="消息内容"></textarea>
        <button type="button" class="btn btn-primary" id="pwx-send-btn">发送到当前会话</button>
      </div>
    </div>
    <div class="pwx-log-section"><div class="pwx-log-heading"><span>最近入站</span><small>${events.length} 条</small></div><div class="list pwx-log-list pwx-events">${events.length ? renderPwxEvents(events) : '<div class="pwx-empty-state">消息桥尚未捕获新消息</div>'}</div></div>
    <div class="pwx-log-section"><div class="pwx-log-heading"><span>最近出站</span><small class="pwx-outbound-count">${outbound.length} 条</small></div><div class="list pwx-log-list pwx-outbound">${outbound.length ? renderPwxOutbound(outbound) : '<div class="pwx-empty-state">暂无出站记录</div>'}</div></div>
  ` : '<div class="pwx-empty-state">微信登录后显示消息闭环</div>'

  const preferredPanel = side.dataset.pwxPanel || 'account'
  side.innerHTML = `<div class="pwx-side-stack">
    ${accountPickerHtml}
    ${quickControlsHtml}
    <nav class="pwx-local-nav" role="tablist" aria-label="个人微信控制区">
      <button type="button" data-pwx-panel-target="account" role="tab">账号</button>
      <button type="button" data-pwx-panel-target="runtime" role="tab">Runtime</button>
      <button type="button" data-pwx-panel-target="events" role="tab">事件</button>
    </nav>
    <div class="pwx-control-panels">
      <section class="pwx-control-panel" data-pwx-panel="account" role="tabpanel">${accountPanelHtml}</section>
      <section class="pwx-control-panel" data-pwx-panel="runtime" role="tabpanel">${runtimePanelHtml}</section>
      <section class="pwx-control-panel" data-pwx-panel="events" role="tabpanel">${eventsPanelHtml}</section>
    </div>
  </div>`
  if (account?.id) side.dataset.pwxAccountId = account.id
  else delete side.dataset.pwxAccountId
  ensurePwxSideDelegation(side, viewer, statusEl)
  updatePwxModeBar(side, mode)
  activatePwxPanel(side, preferredPanel)

  side.querySelector('#pwx-account-filter')?.addEventListener('input', (event) => {
    const query = event.target.value.trim().toLowerCase()
    const select = side.querySelector('#pwx-account')
    select?.querySelectorAll('option').forEach((option) => {
      option.hidden = Boolean(query) && !option.textContent.toLowerCase().includes(query)
    })
    select?.querySelectorAll('optgroup').forEach((group) => {
      group.hidden = [...group.querySelectorAll('option')].every((option) => option.hidden)
    })
  })

  side.querySelector('#pwx-account')?.addEventListener('change', async (event) => {
    pwxSelectedAccountId = event.target.value
    global.localStorage?.setItem(PWX_SELECTED_ACCOUNT_KEY, pwxSelectedAccountId)
    pwxRemoteView.detach()
    await refreshPage()
  })

  side.querySelector('#pwx-start-desktop')?.addEventListener('click', async () => {
    try {
      const action = hasV2Runtime || isOnline ? 'runtime/start' : 'login/resume'
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/${action}`, {
        method: 'POST',
        body: '{}',
      })
      showToast('Runtime 已启动')
      await refreshPage()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelector('#pwx-restart-runtime')?.addEventListener('click', async () => {
    if (!global.confirm('确定重启这个微信 Runtime？远程画面会短暂断开，但账号配置会保留。')) return
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/runtime/restart`, { method: 'POST', body: '{}' })
      showToast('Runtime 正在重启', false, 0)
      await refreshPage()
    } catch (error) {
      showToast(error.message || 'Runtime 重启失败', true)
    }
  })

  side.querySelector('#pwx-stop-runtime')?.addEventListener('click', async () => {
    if (!global.confirm('确定停止这个微信 Runtime？停止后消息检测与自动回复会暂停。')) return
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/runtime/stop`, { method: 'POST', body: '{}' })
      pwxRemoteView.detach()
      showToast('Runtime 已停止')
      await refreshPage()
    } catch (error) {
      showToast(error.message || 'Runtime 停止失败', true)
    }
  })

  side.querySelector('#pwx-reconnect-viewer')?.addEventListener('click', () => {
    pwxRemoteView.reconnect().then((started) => {
      if (started) showToast('正在恢复远程画面…', false, 0)
    }).catch((error) => {
      showToast(error.message || '恢复失败', true)
    })
  })

  side.querySelectorAll('#pwx-login, #pwx-add-account').forEach((loginButton) => {
    loginButton.addEventListener('click', async () => {
      if (loginButton.disabled) return
      setPwxLoginLoading({ statusEl, viewer, side, showToast })
      try {
        const created = await fetchJson('/api/channels/personal-wechat/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
        const accountId = created.account?.id
        if (!accountId) throw new Error('创建登录会话失败')
        pwxSelectedAccountId = accountId
        global.localStorage?.setItem(PWX_SELECTED_ACCOUNT_KEY, accountId)
        if (channelMode === 'mock') {
          await fetchJson(`/api/channels/personal-wechat/accounts/${accountId}/login/confirm`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ displayName: '测试个人微信' }),
          })
          showToast('Mock 模式登录成功')
        } else {
          showToast('远程桌面已启动，请在画面中用微信扫码登录')
        }
        await refreshPage()
      } catch (error) {
        showToast(error.message || '启动失败，请重试', true)
        await refreshPage()
      }
    })
  })

  side.querySelector('#pwx-ack-login')?.addEventListener('click', async () => {
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/login/ack`, {
        method: 'POST',
        body: '{}',
      })
      showToast('微信登录成功')
      await refreshPage()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelector('#pwx-cancel-login')?.addEventListener('click', async () => {
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/logout`, { method: 'POST', body: '{}' })
      showToast('已取消登录')
      pwxSelectedAccountId = ''
      global.localStorage?.removeItem(PWX_SELECTED_ACCOUNT_KEY)
      await refreshPage()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelector('#pwx-agent')?.addEventListener('change', async (event) => {
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/bind-agent`, {
        method: 'POST',
        body: JSON.stringify({ agentId: event.target.value }),
      })
      showToast('Agent 已绑定')
      await refreshPage()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelector('#pwx-group-policy')?.addEventListener('change', async (event) => {
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/reply-rules`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ groupReply: event.target.value }),
      })
      showToast('群聊策略已更新')
      await refreshPage()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelectorAll('.pwx-event').forEach((btn) => {
    btn.addEventListener('click', () => {
      const conv = side.querySelector('#pwx-send-conv')
      const user = side.querySelector('#pwx-send-user')
      if (conv) conv.value = btn.dataset.conv || ''
      if (user) user.value = btn.dataset.user || ''
      side.querySelector('#pwx-send-text')?.focus()
    })
  })

  side.querySelector('#pwx-logout')?.addEventListener('click', async () => {
    if (!confirm('确定退出个人微信？将断开远程桌面并清除当前会话。')) return
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/logout`, { method: 'POST', body: '{}' })
      showToast('已退出登录')
      pwxSelectedAccountId = ''
      global.localStorage?.removeItem(PWX_SELECTED_ACCOUNT_KEY)
      await refreshPage()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  if (!light) {
    startPwxPoll((opts) => renderPersonalWechatPage({
      fetchJson,
      showToast,
      onRefresh,
      ...opts,
    }))
  }
}

  global.MiaoMiaoPlatform = {
    HOME_PAGE_META,
    renderHomePortal,
    renderAgentCenterWorkspace,
    renderPersonalWechatPage,
    destroyPersonalWechatPage,
    createRemoteWechatView,
    normalizeRemoteWechatView,
    selectPwxAccount,
    destroyHomeVisuals,
  };
})(window);
