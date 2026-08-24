(function () {
  const PAGE_META = {
    home: { title: '九天云阙', desc: 'JiuLi Agent Platform · 游龙 · 九璃' },
    clawbot: { title: 'ClawBot', desc: '微信官方 Bot 接入 · Tencent iLink' },
    channels: { title: 'ClawBot', desc: '微信官方 Bot 接入 · Tencent iLink' },
    'personal-wechat': { title: 'PersonalWeChat', desc: '个人微信客户端 · Linux Desktop' },
    'agent-center': { title: 'AgentCenter', desc: '太虚主殿 · Agent 能力中心' },
    agents: { title: 'AgentCenter', desc: '太虚主殿 · Agent 能力中心' },
    system: { title: '系统', desc: 'Core 运行时与环境信息' },
    models: { title: '模型', desc: 'Model Gateway' },
    tools: { title: 'Tools', desc: '工具注册表' },
    memory: { title: 'Memory', desc: '长期记忆' },
    history: { title: '聊天记录', desc: '历史对话查询' },
    debug: { title: '调试', desc: 'Web Adapter 测试' },
  }
  const MODULES = ['clawbot', 'agent-center', 'personal-wechat']
  const MODULE_ORDER = {
    clawbot: ['agent-center', 'clawbot', 'personal-wechat'],
    'agent-center': ['clawbot', 'agent-center', 'personal-wechat'],
    'personal-wechat': ['clawbot', 'personal-wechat', 'agent-center'],
  }
  let lastModule = 'agent-center'

  function normalizePage(page) {
    if (page === 'channels') return 'clawbot'
    if (page === 'agents') return 'agent-center'
    return page || 'home'
  }

  function arrangeModuleSwitcher(page) {
    if (MODULES.includes(page)) lastModule = page
    const activeModule = MODULES.includes(page) ? page : lastModule
    const order = MODULE_ORDER[activeModule] || MODULE_ORDER['agent-center']
    document.querySelectorAll('#module-switcher .nav-item').forEach((button) => {
      const module = normalizePage(button.dataset.page)
      button.style.order = String(order.indexOf(module))
      button.classList.toggle('active', module === activeModule && page !== 'home')
      if (module === activeModule && page !== 'home') button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    })
  }

  function setShellPage(rawPage) {
    const page = normalizePage(rawPage)
    const shell = document.querySelector('.shell')
    const isHome = page === 'home'
    shell?.classList.toggle('home-active', isHome)
    document.body.dataset.activePage = page
    document.querySelector('.global-header')?.setAttribute('data-header-theme', isHome ? 'cloud' : 'module')
    arrangeModuleSwitcher(page)
    const meta = PAGE_META[page] || PAGE_META.home
    const title = document.querySelector('#page-title')
    const desc = document.querySelector('#page-desc')
    if (title) title.textContent = meta.title
    if (desc) desc.textContent = meta.desc
  }

  function switchPage(rawPage) {
    const page = normalizePage(rawPage)
    const shell = document.querySelector('.shell')
    setShellPage(page)
    shell?.classList.add('page-transition')
    document.querySelectorAll('.page').forEach((section) => {
      const key = normalizePage(section.dataset.page)
      const match = key === page
      section.hidden = !match
      section.classList.toggle('active', match)
    })
    if (typeof window.MiaoMiaoOnPage === 'function') window.MiaoMiaoOnPage(page)
    window.setTimeout(() => shell?.classList.remove('page-transition'), 520)
  }

  window.JiuLiShell = { setPage: setShellPage, normalizePage }
  window.MiaoMiaoSwitchPage = switchPage

  document.querySelectorAll('.nav-item').forEach((button) => {
    button.addEventListener('click', () => window.MiaoMiaoSwitchPage(button.dataset.page))
  })
  document.querySelectorAll('[data-go]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault()
      window.MiaoMiaoSwitchPage(button.dataset.go)
    })
  })
  document.querySelectorAll('[data-page-jump]').forEach((button) => {
    button.addEventListener('click', () => {
      closeGlobalPanels()
      window.MiaoMiaoSwitchPage(button.dataset.pageJump)
    })
  })

  document.querySelectorAll('[data-module-frame]').forEach((frame) => {
    const module = frame.dataset.moduleFrame
    const key = `jiuli-module-nav-collapsed:${module}`
    const toggle = frame.querySelector('.module-nav-toggle')
    const restore = localStorage.getItem(key) === '1'
    frame.classList.toggle('nav-collapsed', restore)
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(!restore))
      toggle.addEventListener('click', () => {
        const collapsed = frame.classList.toggle('nav-collapsed')
        localStorage.setItem(key, collapsed ? '1' : '0')
        toggle.setAttribute('aria-expanded', String(!collapsed))
        toggle.setAttribute('aria-label', collapsed ? '展开本地导航' : '折叠本地导航')
      })
    }
    frame.querySelectorAll('.module-local-item').forEach((item) => {
      const label = item.querySelector('b')?.textContent?.trim()
      if (label) item.title = label
      item.addEventListener('click', () => {
        frame.querySelectorAll('.module-local-item').forEach((candidate) => candidate.classList.toggle('active', candidate === item))
        const target = item.dataset.localSection && document.getElementById(item.dataset.localSection)
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
        if (item.dataset.localPwxPanel) {
          document.querySelector(`#pwx-side [data-pwx-panel-target="${item.dataset.localPwxPanel}"]`)?.click()
        }
      })
    })
  })

  const searchPanel = document.querySelector('#global-search-panel')
  const searchTrigger = document.querySelector('#global-search-trigger')
  const searchInput = document.querySelector('#global-search-input')
  const searchEmpty = document.querySelector('#global-search-empty')
  const notificationPanel = document.querySelector('#notification-panel')
  const notificationTrigger = document.querySelector('#notification-trigger')
  const accountMenu = document.querySelector('#account-menu')
  const accountTrigger = document.querySelector('#account-trigger')

  function closeGlobalPanels() {
    if (searchPanel) searchPanel.hidden = true
    if (notificationPanel) notificationPanel.hidden = true
    if (accountMenu) accountMenu.hidden = true
    notificationTrigger?.setAttribute('aria-expanded', 'false')
    accountTrigger?.setAttribute('aria-expanded', 'false')
  }

  function openSearch() {
    closeGlobalPanels()
    if (!searchPanel) return
    searchPanel.hidden = false
    searchInput.value = ''
    searchInput.dispatchEvent(new Event('input'))
    window.setTimeout(() => searchInput.focus(), 20)
  }

  searchTrigger?.addEventListener('click', openSearch)
  searchInput?.addEventListener('input', () => {
    const query = searchInput.value.trim().toLocaleLowerCase('zh-CN')
    let visible = 0
    document.querySelectorAll('#global-search-results [data-command-label]').forEach((item) => {
      const match = !query || item.dataset.commandLabel.toLocaleLowerCase('zh-CN').includes(query)
      item.hidden = !match
      if (match) visible += 1
    })
    if (searchEmpty) searchEmpty.hidden = visible > 0
  })
  notificationTrigger?.addEventListener('click', (event) => {
    event.stopPropagation()
    const willOpen = notificationPanel?.hidden
    closeGlobalPanels()
    if (notificationPanel && willOpen) notificationPanel.hidden = false
    notificationTrigger.setAttribute('aria-expanded', String(Boolean(willOpen)))
  })
  accountTrigger?.addEventListener('click', (event) => {
    event.stopPropagation()
    const willOpen = accountMenu?.hidden
    closeGlobalPanels()
    if (accountMenu && willOpen) accountMenu.hidden = false
    accountTrigger.setAttribute('aria-expanded', String(Boolean(willOpen)))
  })
  document.querySelectorAll('[data-global-close]').forEach((button) => button.addEventListener('click', closeGlobalPanels))
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault(); openSearch()
    } else if (event.key === 'Escape') {
      closeGlobalPanels(); searchTrigger?.focus()
    }
  })
  document.addEventListener('click', (event) => {
    if (!notificationPanel?.hidden && !notificationPanel.contains(event.target)) closeGlobalPanels()
    if (!accountMenu?.hidden && !accountMenu.contains(event.target)) closeGlobalPanels()
  })

  function updateHomeMetrics(metrics) {
    const root = document.querySelector('#home-portal')
    if (!root) return
    const personalOnline = metrics.personalWechatOnline ?? 0
    root.querySelector('[data-metric="agents"]')?.replaceChildren(document.createTextNode(`${metrics.enabledAgents ?? 0} Agents`))
    root.querySelector('[data-metric="clawbot"]')?.replaceChildren(document.createTextNode(`${metrics.connectedWechatAccounts ?? 0} 在线`))
    root.querySelector('[data-metric="personal"]')?.replaceChildren(document.createTextNode(personalOnline > 0 ? `${personalOnline} 在线` : '尚未登录'))
    root._setOrbitMetrics?.({
      enabledAgents: metrics.enabledAgents ?? 0,
      defaultModel: metrics.defaultModel || '待配置',
      connectedWechatAccounts: metrics.connectedWechatAccounts ?? 0,
      clawbotStatus: (metrics.connectedWechatAccounts ?? 0) > 0 ? '路由正常' : '待接入',
      personalWechatOnline: personalOnline > 0 ? `${personalOnline} 在线` : '未登录',
      remoteViewStatus: personalOnline > 0 ? '可连接' : '待启动',
    })
  }

  fetch('/api/overview')
    .then((response) => response.ok ? response.json() : Promise.reject(new Error('offline')))
    .then((data) => updateHomeMetrics(data.metrics || {}))
    .catch(() => {})

  window.JiuLiVisuals?.initHomeVisuals(document.querySelector('#home-portal'))
  window.MiaoMiaoUpdateHomeMetrics = updateHomeMetrics
  switchPage('home')
})()
