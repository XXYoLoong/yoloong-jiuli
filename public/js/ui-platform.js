(function (global) {
  const { escapeHtml, formatTime, statusBadge } = global.MiaoMiaoUtils;
  const { initHomeVisuals, destroyHomeVisuals } = global.MiaoMiaoVisuals;

const HOME_PAGE_META = {
  home: { title: '九天云阙', desc: 'MiaoMiao Agent Platform · 游龙 · 喵喵' },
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

  if (root.querySelector('.temple-grid')) {
    const agentEl = root.querySelector('[data-metric="agents"]')
    const clawbotEl = root.querySelector('[data-metric="clawbot"]')
    const personalEl = root.querySelector('[data-metric="personal"]')
    if (agentEl) agentEl.textContent = `${agents} Agents`
    if (clawbotEl) clawbotEl.textContent = `${clawbotOnline} 在线`
    if (personalEl) personalEl.textContent = personalOnline > 0 ? `${personalOnline} 在线` : '尚未登录'
    root.querySelectorAll('[data-go]').forEach((button) => {
      if (button.dataset.bound === '1') return
      button.dataset.bound = '1'
      button.addEventListener('click', () => onNavigate(button.dataset.go))
    })
    if (root.dataset.visualsInit !== '1') initHomeVisuals(root)
    return
  }

  root.innerHTML = `
    <div class="sky-backdrop" aria-hidden="true"></div>
    <div class="home-hero">
      <p class="home-kicker">九天云阙</p>
      <h2 class="home-title">MiaoMiao</h2>
      <p class="home-sub">游龙 · 喵喵 · 多 Channel + 多 Agent 平台</p>
    </div>
    <div class="temple-grid">
      <button type="button" class="temple-card temple-center" data-go="agent-center">
        <span class="temple-label">太虚主殿</span>
        <strong>AgentCenter</strong>
        <small>Agents / Memory / Tools / Models</small>
        <em data-metric="agents">${agents} Agents</em>
      </button>
      <button type="button" class="temple-card" data-go="clawbot">
        <span class="temple-label">左阙</span>
        <strong>ClawBot</strong>
        <small>微信官方 Bot · iLink</small>
        <em data-metric="clawbot">${clawbotOnline} 在线</em>
      </button>
      <button type="button" class="temple-card" data-go="personal-wechat">
        <span class="temple-label">右阙</span>
        <strong>PersonalWeChat</strong>
        <small>普通微信 · Linux Desktop</small>
        <em data-metric="personal">${personalOnline > 0 ? `${personalOnline} 在线` : '尚未登录'}</em>
      </button>
    </div>
  `

  root.querySelectorAll('[data-go]').forEach((button) => {
    button.addEventListener('click', () => onNavigate(button.dataset.go))
  })

  initHomeVisuals(root)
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

  function createRemoteWechatView({ root, windowRef = global, onStateChange = () => {} }) {
    let descriptor = null
    let stableKey = ''
    let mode = 'AGENT'
    let uiLock = null
    let disconnectTimer = null
    let connectTimer = null
    let connected = null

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
      if (mode === 'VIEW') return '观看模式 · 不自动回复'
      if (mode === 'AGENT') return '观看模式 · Agent 自动回复中'
      return ''
    }

    function applyInteraction() {
      const activeFrame = frame()
      if (!activeFrame) return
      const interactive = mode === 'MANUAL' && !isPwxUiLocked(uiLock)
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
        <div class="pwx-vnc-overlay" hidden>
          <p class="pwx-vnc-overlay-msg">远程画面已断开，点击下方恢复</p>
          <button type="button" class="btn btn-primary" id="pwx-reconnect-inline">恢复远程画面</button>
        </div>
        <button type="button" class="pwx-vnc-reconnect-fab" title="恢复远程画面" aria-label="恢复远程画面">恢复</button>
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
        clearTimers()
        connected = descriptor.transport === 'mock' ? true : null
        root.innerHTML = buildMarkup(descriptor)
        stableKey = nextKey
        if (descriptor.transport !== 'mock') {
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
      const button = event.target.closest('#pwx-reconnect-inline, .pwx-vnc-reconnect-fab')
      if (!button || button.disabled) return
      event.preventDefault()
      reconnect().catch(() => setReconnectBusy(false))
    })

    return { attach, updateInteraction, reconnect, detach, showPlaceholder, isAttached }
  }

  function pwxModeLabel(mode) {
    const m = String(mode || 'AGENT').toUpperCase()
    return ({ AGENT: 'Agent 自动回复', MANUAL: '人工接管', VIEW: '仅查看' })[m] || m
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
    const normalized = String(mode || account.mode || 'AGENT').toUpperCase()
    statusEl.innerHTML = `<div class="pwx-status-line">${statusBadge('online')} <strong>${escapeHtml(account.displayName)}</strong> · Agent ${escapeHtml(account.agentName || '默认')} · <span class="pwx-mode-tag mode-${normalized.toLowerCase()}">${escapeHtml(pwxModeLabel(normalized))}</span></div>`
  }

  function updatePwxManualPanel(side, mode) {
    const normalized = String(mode || 'AGENT').toUpperCase()
    const existing = side.querySelector('#pwx-manual-panel')
    if (normalized === 'MANUAL') {
      if (existing) {
        existing.hidden = false
        return
      }
      const stack = side.querySelector('.pwx-side-stack')
      if (!stack) return
      const panel = document.createElement('details')
      panel.id = 'pwx-manual-panel'
      panel.className = 'pwx-advanced'
      panel.innerHTML = `
        <summary>人工发消息</summary>
        <div class="stack pwx-advanced-body">
          <input id="pwx-send-conv" class="input" placeholder="会话 ID" />
          <input id="pwx-send-user" class="input" placeholder="对方 ID" />
          <textarea id="pwx-send-text" class="textarea" rows="3" placeholder="消息内容"></textarea>
          <button type="button" class="btn btn-primary" id="pwx-send-btn">发送</button>
        </div>`
      const logoutBtn = stack.querySelector('#pwx-logout')
      if (logoutBtn) stack.insertBefore(panel, logoutBtn)
      else stack.appendChild(panel)
    } else if (existing) {
      existing.hidden = true
    }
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
    const hint = side.querySelector('.pwx-pipeline-hint')
    if (hint) hint.textContent = pipelineHint
    if (mode) {
      updatePwxModeBar(side, mode)
      updatePwxManualPanel(side, mode)
      if (account && statusEl) updatePwxStatusMode(statusEl, account, mode)
      pwxViewerContext.mode = mode
      if (account) pwxViewerContext.account = { ...pwxViewerContext.account, ...account, mode }
    }
    const outboundSummary = side.querySelector('.pwx-advanced .pwx-outbound')?.closest('details')?.querySelector('summary small')
    if (outboundSummary) outboundSummary.textContent = `${outbound.length} 条`
    const outboundList = side.querySelector('.pwx-outbound')
    if (outboundList) {
      outboundList.innerHTML = outbound.length === 0
        ? '<p class="empty">暂无出站</p>'
        : outbound.slice(-8).reverse().map((o) => `
          <div class="list-item"><div><strong>${escapeHtml(o.toUserId || '—')}</strong><small>${escapeHtml(o.text || '')}</small></div></div>
        `).join('')
    }
    const eventsList = side.querySelector('.pwx-events')
    if (eventsList) {
      eventsList.innerHTML = events.length === 0
        ? '<p class="empty">暂无消息</p>'
        : events.slice(0, 8).map((e) => `
          <button type="button" class="list-item clickable pwx-event" data-conv="${escapeHtml(e.conversationId || '')}" data-user="${escapeHtml(e.senderId || '')}" data-text="${escapeHtml(e.text || '')}">
            <div><strong>${escapeHtml(e.senderName || e.senderId || '—')}</strong><small>${escapeHtml(e.text || '')}</small></div>
          </button>
        `).join('')
    }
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
  statusEl.innerHTML = `<div class="pwx-status-line">${statusBadge('login_required')} <strong>正在启动</strong> · 远程桌面与微信加载中，大约需要 10–30 秒</div>`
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
      onStateChange: (state) => { viewer.dataset.remoteViewState = state },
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
    if (!light) statusEl.innerHTML = `<p class="empty">${escapeHtml(error.message)}</p>`
    return
  }

  const accounts = payload.accounts || []
  const account = selectPwxAccount(accounts)
  const channelMode = payload.status?.mode || 'native'
  const runtimeState = account?.runtime?.runtimeState || account?.desktopStatus
  const wechatState = account?.runtime?.wechatState || account?.wechatStatus || account?.loginStatus
  const isOnline = account?.runtime?.wechatState
    ? wechatState === 'authenticated'
    : account?.loginStatus === 'online'
  const loginRequired = account?.runtime?.wechatState
    ? wechatState === 'login_required'
    : account?.loginStatus === 'login_required'
  const desktopRunning = runtimeState === 'running'
  const wechatReady = account?.wechatReady === true || (Boolean(account?.remoteView?.url) && loginRequired)
  const isPending = loginRequired && desktopRunning && wechatReady
  const isStarting = loginRequired && desktopRunning && !wechatReady
  const mode = String(account?.mode || 'AGENT').toUpperCase()
  const groupPolicy = account?.replyRules?.groupReply || 'mention_only'
  const uiLock = account?.runtime?.uiLock ?? account?.uiLock ?? null

  if (isOnline) {
    updatePwxStatusMode(statusEl, account, mode)
  } else if (isPending) {
    statusEl.innerHTML = `<div class="pwx-status-line">${statusBadge('login_required')} <strong>等待扫码</strong> · 在左侧远程桌面中用微信扫码登录</div>`
  } else if (isStarting) {
    statusEl.innerHTML = `<div class="pwx-status-line">${statusBadge('login_required')} <strong>正在启动微信</strong> · 远程桌面加载中，请稍候…</div>`
  } else {
    statusEl.innerHTML = '<p class="empty">尚未连接个人微信，点击下方「登录微信」开始</p>'
  }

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

  pwxViewerContext = { account, mode, fetchJson, showToast, refreshPage, channelMode }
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
  const accountPickerHtml = accounts.length ? `
    <label class="field pwx-account-picker"><span>个人微信账号</span>
      <select id="pwx-account" class="select">
        ${accounts.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === account?.id ? 'selected' : ''}>${escapeHtml(item.displayName || item.id)} · ${escapeHtml(item.loginStatus || 'unknown')}</option>`).join('')}
      </select>
    </label>
  ` : ''

  let controlsHtml = ''
  if (!account || (loginRequired && !desktopRunning)) {
    controlsHtml = `
      <p class="panel-meta">在 Linux 服务器虚拟桌面中运行微信，扫码登录个人号。</p>
      <button type="button" class="btn btn-primary btn-block" id="pwx-login">登录微信</button>
    `
  } else if (isStarting) {
    controlsHtml = `
      <p class="panel-meta">正在启动 Linux 虚拟桌面与微信客户端…</p>
      <button type="button" class="btn btn-secondary btn-block" id="pwx-cancel-login">取消</button>
    `
  } else if (isPending) {
    controlsHtml = `
      <p class="panel-meta">① 等待远程桌面加载 → ② 微信扫码 → ③ 手机确认 → ④ 点下方按钮</p>
      <button type="button" class="btn btn-primary btn-block" id="pwx-ack-login">我已在手机上确认登录</button>
      <button type="button" class="btn btn-secondary btn-block" id="pwx-cancel-login">取消</button>
    `
  } else if (isOnline) {
    const desktopStopped = !desktopRunning
    const pipelineHint = desktopStopped
      ? '远程桌面已停止，消息检测与自动回复不可用'
      : `消息链路：检测 ${events.length} 条 · 出站 ${outbound.length} 条${events.length > 0 && outbound.length === 0 && mode === 'AGENT' ? ' · Agent 已生成回复但可能未成功发送，请确认当前聊天窗口已打开' : ''}`
    controlsHtml = `
      ${desktopStopped ? `
      <p class="panel-meta pwx-desktop-stopped">远程桌面已停止，消息检测与自动回复不可用。点击下方恢复。</p>
      <button type="button" class="btn btn-primary btn-block" id="pwx-start-desktop">恢复远程桌面</button>
      ` : `<p class="panel-meta pwx-pipeline-hint">${escapeHtml(pipelineHint)}</p>
      <button type="button" class="btn btn-secondary btn-block" id="pwx-reconnect-viewer">恢复远程画面</button>`}
      <details class="pwx-advanced">
        <summary>运行设置</summary>
        <div class="stack pwx-advanced-body">
          <p class="panel-meta pwx-mode-hint">Agent：自动回复，左侧画面仅观看 · 人工：可操作远程桌面 · 查看：仅观看不回复</p>
          <div class="pwx-mode-bar">
            ${modeBtn('Agent', 'AGENT')}
            ${modeBtn('人工', 'MANUAL')}
            ${modeBtn('查看', 'VIEW')}
          </div>
          <label class="field"><span>绑定 Agent</span>
            <select id="pwx-agent" class="select">
              ${agents.map((a) => `<option value="${escapeHtml(a.agentId)}" ${a.agentId === account.agentId ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
            </select>
          </label>
          <label class="field"><span>群聊回复策略</span>
            <select id="pwx-group-policy" class="select">
              <option value="mention_only" ${groupPolicy === 'mention_only' ? 'selected' : ''}>仅 @ 时回复</option>
              <option value="all" ${groupPolicy === 'all' ? 'selected' : ''}>全部群消息</option>
              <option value="disabled" ${groupPolicy === 'disabled' ? 'selected' : ''}>不回复群聊</option>
            </select>
          </label>
        </div>
      </details>
      ${mode === 'MANUAL' ? `
      <details class="pwx-advanced" id="pwx-manual-panel">
        <summary>人工发消息</summary>
        <div class="stack pwx-advanced-body">
          <input id="pwx-send-conv" class="input" placeholder="会话 ID" />
          <input id="pwx-send-user" class="input" placeholder="对方 ID" />
          <textarea id="pwx-send-text" class="textarea" rows="3" placeholder="消息内容"></textarea>
          <button type="button" class="btn btn-primary" id="pwx-send-btn">发送</button>
        </div>
      </details>
      ` : ''}
      <button type="button" class="btn btn-danger btn-block" id="pwx-logout">退出登录</button>
    `
  }

  const logsHtml = isOnline ? `
    <details class="pwx-advanced">
      <summary>出站记录 <small>${outbound.length} 条</small></summary>
      <div class="list pwx-outbound pwx-advanced-body">${outbound.length === 0 ? '<p class="empty">暂无出站</p>' : outbound.slice(-8).reverse().map((o) => `
        <div class="list-item"><div><strong>${escapeHtml(o.toUserId || '—')}</strong><small>${escapeHtml(o.text || '')}</small></div></div>
      `).join('')}</div>
    </details>
    <details class="pwx-advanced">
      <summary>最近消息</summary>
      <div class="list pwx-events pwx-advanced-body">${events.length === 0 ? '<p class="empty">暂无消息</p>' : events.slice(0, 8).map((e) => `
        <button type="button" class="list-item clickable pwx-event" data-conv="${escapeHtml(e.conversationId || '')}" data-user="${escapeHtml(e.senderId || '')}" data-text="${escapeHtml(e.text || '')}">
          <div><strong>${escapeHtml(e.senderName || e.senderId || '—')}</strong><small>${escapeHtml(e.text || '')}</small></div>
        </button>
      `).join('')}</div>
    </details>
  ` : ''

  side.innerHTML = `<div class="stack pwx-side-stack">${accountPickerHtml}${controlsHtml}${logsHtml}</div>`
  if (account?.id) side.dataset.pwxAccountId = account.id
  else delete side.dataset.pwxAccountId
  ensurePwxSideDelegation(side, viewer, statusEl)
  updatePwxModeBar(side, mode)

  side.querySelector('#pwx-account')?.addEventListener('change', async (event) => {
    pwxSelectedAccountId = event.target.value
    global.localStorage?.setItem(PWX_SELECTED_ACCOUNT_KEY, pwxSelectedAccountId)
    pwxRemoteView.detach()
    await refreshPage()
  })

  side.querySelector('#pwx-start-desktop')?.addEventListener('click', async () => {
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/login/resume`, {
        method: 'POST',
        body: '{}',
      })
      showToast('远程桌面已恢复')
      await refreshPage()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelector('#pwx-reconnect-viewer')?.addEventListener('click', () => {
    pwxRemoteView.reconnect().then((started) => {
      if (started) showToast('正在恢复远程画面…', false, 0)
    }).catch((error) => {
      showToast(error.message || '恢复失败', true)
    })
  })

  side.querySelector('#pwx-login')?.addEventListener('click', async () => {
    const loginBtn = side.querySelector('#pwx-login')
    if (loginBtn?.disabled) return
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
