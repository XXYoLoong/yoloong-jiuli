(function () {
  const PAGE_META = {
    home: { title: '九天云阙', desc: 'MiaoMiao Agent Platform · 游龙 · 喵喵' },
    clawbot: { title: 'ClawBot', desc: '微信官方 Bot 接入 · Tencent iLink' },
    channels: { title: 'ClawBot', desc: '微信官方 Bot 接入 · Tencent iLink' },
    'personal-wechat': { title: 'PersonalWeChat', desc: '普通微信客户端 · Linux Desktop' },
    'agent-center': { title: 'AgentCenter', desc: '太虚主殿 · Agent 能力中心' },
    agents: { title: 'AgentCenter', desc: '太虚主殿 · Agent 能力中心' },
    system: { title: '系统', desc: 'Core 运行时与环境信息' },
    models: { title: '模型', desc: 'Model Gateway' },
    tools: { title: 'Tools', desc: '工具注册表' },
    memory: { title: 'Memory', desc: '长期记忆' },
    history: { title: '聊天记录', desc: '历史对话查询' },
    debug: { title: '调试', desc: 'Web Adapter 测试' },
  }

  function switchPage(page) {
    if (page === 'channels') page = 'clawbot'
    if (page === 'agents') page = 'agent-center'
    const shell = document.querySelector('.shell')
    shell?.classList.toggle('home-active', page === 'home')
    shell?.classList.add('page-transition')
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
    const meta = PAGE_META[page] || PAGE_META.home
    const title = document.querySelector('#page-title')
    const desc = document.querySelector('#page-desc')
    if (title) title.textContent = meta.title
    if (desc) desc.textContent = meta.desc
    if (typeof window.MiaoMiaoOnPage === 'function') window.MiaoMiaoOnPage(page)
    window.setTimeout(() => shell?.classList.remove('page-transition'), 650)
  }

  window.MiaoMiaoSwitchPage = switchPage

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => window.MiaoMiaoSwitchPage(btn.dataset.page))
  })
  document.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => window.MiaoMiaoSwitchPage(btn.dataset.go))
  })
  document.querySelectorAll('[data-page-jump]').forEach((btn) => {
    btn.addEventListener('click', () => window.MiaoMiaoSwitchPage(btn.dataset.pageJump))
  })

  function updateHomeMetrics(metrics) {
    const root = document.querySelector('#home-portal')
    if (!root) return
    const agents = root.querySelector('[data-metric="agents"]')
    const clawbot = root.querySelector('[data-metric="clawbot"]')
    const personal = root.querySelector('[data-metric="personal"]')
    if (agents) agents.textContent = `${metrics.enabledAgents ?? 0} Agents`
    if (clawbot) clawbot.textContent = `${metrics.connectedWechatAccounts ?? 0} 在线`
    if (personal) {
      personal.textContent = (metrics.personalWechatOnline ?? 0) > 0
        ? `${metrics.personalWechatOnline} 在线`
        : '尚未登录'
    }
  }

  fetch('/api/overview')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('offline'))))
    .then((data) => {
      updateHomeMetrics(data.metrics || {})
      const status = document.querySelector('#sidebar-status')
      if (status) {
        status.classList.add('online')
        status.classList.remove('offline')
        status.textContent = 'Platform 在线'
      }
    })
    .catch(() => {
      const status = document.querySelector('#sidebar-status')
      if (status) {
        status.classList.add('offline')
        status.classList.remove('online')
        status.textContent = 'Core 离线'
      }
    })

  if (window.MiaoMiaoVisuals?.initHomeVisuals) {
    const root = document.querySelector('#home-portal')
    if (root) window.MiaoMiaoVisuals.initHomeVisuals(root)
  }

  window.MiaoMiaoUpdateHomeMetrics = updateHomeMetrics
  switchPage('home')
})()
