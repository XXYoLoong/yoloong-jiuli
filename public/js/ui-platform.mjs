import { escapeHtml, formatTime, statusBadge } from './ui-utils.mjs'
import { initHomeVisuals, destroyHomeVisuals } from './home-visuals.mjs'

export const HOME_PAGE_META = {
  home: { title: '九天云阙', desc: 'MiaoMiao Agent Platform · 游龙 · 喵喵' },
  clawbot: { title: 'ClawBot', desc: '微信官方 Bot 接入 · Tencent iLink' },
  'personal-wechat': { title: 'PersonalWeChat', desc: '普通微信客户端 · Linux Desktop' },
  'agent-center': { title: 'AgentCenter', desc: '太虚主殿 · Agent 能力中心' },
}

export async function renderHomePortal({ fetchJson, onNavigate }) {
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
        <em>${agents} Agents</em>
      </button>
      <button type="button" class="temple-card" data-go="clawbot">
        <span class="temple-label">左阙</span>
        <strong>ClawBot</strong>
        <small>微信官方 Bot · iLink</small>
        <em>${clawbotOnline} 在线</em>
      </button>
      <button type="button" class="temple-card" data-go="personal-wechat">
        <span class="temple-label">右阙</span>
        <strong>PersonalWeChat</strong>
        <small>普通微信 · Linux Desktop</small>
        <em>${personalOnline > 0 ? `${personalOnline} 在线` : '尚未登录'}</em>
      </button>
    </div>
  `

  root.querySelectorAll('[data-go]').forEach((button) => {
    button.addEventListener('click', () => onNavigate(button.dataset.go))
  })

  initHomeVisuals(root)
}

export function renderAgentCenterWorkspace({ agents, selectedAgent, versions, bindings, onSelect, onSave }) {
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

export async function renderPersonalWechatPage({ fetchJson, showToast, onRefresh }) {
  const statusEl = document.querySelector('#pwx-status')
  const viewer = document.querySelector('#pwx-viewer')
  const side = document.querySelector('#pwx-side')
  if (!statusEl || !viewer || !side) return

  let payload
  let agents = []
  try {
    payload = await fetchJson('/api/channels/personal-wechat')
    const agentsPayload = await fetchJson('/api/agents')
    agents = agentsPayload.agents || []
  } catch (error) {
    statusEl.innerHTML = `<p class="empty">${escapeHtml(error.message)}</p>`
    return
  }

  const account = payload.accounts?.[0] || null
  const mode = String(account?.mode || 'AGENT').toUpperCase()
  const groupPolicy = account?.replyRules?.groupReply || 'mention_only'

  statusEl.innerHTML = account
    ? `<div class="pwx-status-line">${statusBadge(account.loginStatus)} <strong>${escapeHtml(account.displayName)}</strong> · Agent ${escapeHtml(account.agentName || '默认')} · <span class="pwx-mode-tag mode-${mode.toLowerCase()}">${escapeHtml(mode)}</span></div>`
    : '<p class="empty">尚未登录个人微信</p>'

  if (account?.viewer?.novncUrl) {
    viewer.innerHTML = `<iframe class="pwx-frame pwx-novnc" src="${escapeHtml(account.viewer.novncUrl)}" title="noVNC 远程桌面"></iframe>`
  } else if (account?.viewer?.viewerUrl) {
    viewer.innerHTML = `<img class="pwx-frame" src="${escapeHtml(account.viewer.viewerUrl)}" alt="Linux 微信客户端" />`
  } else {
    viewer.innerHTML = '<div class="pwx-frame placeholder">登录后将显示 Linux 微信客户端画面</div>'
  }

  let events = []
  let outbound = []
  if (account?.id) {
    try {
      const res = await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/observer/events`)
      events = res.events || []
      const outRes = await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/outbound`)
      outbound = outRes.outbound || []
    } catch { /* ignore */ }
  }

  const modeBtn = (label, value) => `
    <button type="button" class="btn btn-sm ${mode === value ? 'btn-primary' : 'btn-secondary'}" data-pwx-mode="${value}">${label}</button>
  `

  side.innerHTML = `
    <div class="stack">
      ${account ? `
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
        <div class="panel pwx-manual-panel ${mode === 'VIEW' ? 'disabled' : ''}">
          <div class="panel-head"><h3>人工发消息</h3><small>${mode === 'VIEW' ? 'VIEW 模式不可发送' : 'MANUAL / AGENT 可用'}</small></div>
          <div class="panel-body stack">
            <input id="pwx-send-conv" class="input" placeholder="会话 ID" />
            <input id="pwx-send-user" class="input" placeholder="对方 ID" />
            <textarea id="pwx-send-text" class="textarea" rows="3" placeholder="消息内容"></textarea>
            <button type="button" class="btn btn-primary" id="pwx-send-btn" ${mode === 'VIEW' ? 'disabled' : ''}>发送</button>
          </div>
        </div>
        <button type="button" class="btn btn-danger" id="pwx-logout">退出登录</button>
      ` : `
        <button type="button" class="btn btn-primary" id="pwx-login">登录微信</button>
      `}
      <div class="panel">
        <div class="panel-head"><h3>出站记录</h3><small>${outbound.length} 条</small></div>
        <div class="panel-body list pwx-outbound">${outbound.length === 0 ? '<p class="empty">暂无出站</p>' : outbound.slice(-10).reverse().map((o) => `
          <div class="list-item"><div><strong>${escapeHtml(o.toUserId || '—')}</strong><small>${escapeHtml(o.text || '')}${o.manual ? ' · 人工' : ''}</small></div></div>
        `).join('')}</div>
      </div>
      <div class="panel">
        <div class="panel-head"><h3>Observer 事件</h3></div>
        <div class="panel-body list pwx-events">${events.length === 0 ? '<p class="empty">暂无消息</p>' : events.slice(0, 20).map((e) => `
          <button type="button" class="list-item clickable pwx-event" data-conv="${escapeHtml(e.conversationId || '')}" data-user="${escapeHtml(e.senderId || '')}" data-text="${escapeHtml(e.text || '')}">
            <div><strong>${escapeHtml(e.senderName || e.senderId || '—')}</strong><small>${escapeHtml(e.text || '')}</small></div>
          </button>
        `).join('')}</div>
      </div>
    </div>
  `

  side.querySelector('#pwx-login')?.addEventListener('click', async () => {
    try {
      const created = await fetchJson('/api/channels/personal-wechat/login', { method: 'POST', body: '{}' })
      const accountId = created.account?.id
      if (!accountId) throw new Error('创建登录会话失败')
      await fetchJson(`/api/channels/personal-wechat/accounts/${accountId}/login/confirm`, {
        method: 'POST',
        body: JSON.stringify({ displayName: '九璃的个人微信' }),
      })
      showToast('个人微信登录成功（Mock）')
      onRefresh()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelectorAll('[data-pwx-mode]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/mode`, {
          method: 'POST',
          body: JSON.stringify({ mode: btn.dataset.pwxMode }),
        })
        showToast(`已切换为 ${btn.dataset.pwxMode} 模式`)
        onRefresh()
      } catch (error) {
        showToast(error.message, true)
      }
    })
  })

  side.querySelector('#pwx-agent')?.addEventListener('change', async (event) => {
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/bind-agent`, {
        method: 'POST',
        body: JSON.stringify({ agentId: event.target.value }),
      })
      showToast('Agent 已绑定')
      onRefresh()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelector('#pwx-group-policy')?.addEventListener('change', async (event) => {
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/reply-rules`, {
        method: 'POST',
        body: JSON.stringify({ groupReply: event.target.value }),
      })
      showToast('群聊策略已更新')
      onRefresh()
    } catch (error) {
      showToast(error.message, true)
    }
  })

  side.querySelector('#pwx-send-btn')?.addEventListener('click', async () => {
    const conversationId = side.querySelector('#pwx-send-conv')?.value?.trim()
    const toUserId = side.querySelector('#pwx-send-user')?.value?.trim()
    const text = side.querySelector('#pwx-send-text')?.value?.trim()
    if (!conversationId || !toUserId || !text) return showToast('请填写会话、对方与内容', true)
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/send`, {
        method: 'POST',
        body: JSON.stringify({ conversationId, toUserId, text }),
      })
      showToast('消息已发送')
      onRefresh()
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
    try {
      await fetchJson(`/api/channels/personal-wechat/accounts/${account.id}/logout`, { method: 'POST', body: '{}' })
      showToast('已退出登录')
      onRefresh()
    } catch (error) {
      showToast(error.message, true)
    }
  })
}

export { destroyHomeVisuals }
