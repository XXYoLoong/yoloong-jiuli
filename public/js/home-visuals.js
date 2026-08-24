(function (global) {
  const MODULES = {
    'agent-center': {
      mark: '智', name: 'AgentCenter', summary: 'Agent 能力中心',
      metrics: [['智能体', 'enabledAgents', '个'], ['默认模型', 'defaultModel', '']],
    },
    clawbot: {
      mark: '联', name: 'ClawBot', summary: '官方微信 Bot 通道',
      metrics: [['在线账号', 'connectedWechatAccounts', '个'], ['路由状态', 'clawbotStatus', '']],
    },
    'personal-wechat': {
      mark: '镜', name: 'PersonalWeChat', summary: '个人微信客户端',
      metrics: [['Runtime', 'personalWechatOnline', ''], ['Remote View', 'remoteViewStatus', '']],
    },
  }

  const modulo = (value, length) => ((value % length) + length) % length

  function initHomeVisuals(root) {
    if (!root || root.dataset.visualsInit === '1') return
    const orbit = root.querySelector('#tri-module-orbit')
    const cards = Array.from(root.querySelectorAll('[data-orbit-module]'))
    const context = root.querySelector('#orbit-context')
    if (!orbit || cards.length !== 3 || !context) return

    root.dataset.visualsInit = '1'
    const reduced = global.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      || localStorage.getItem('jiuli-reduce-motion') === '1'
    let activeIndex = Math.max(0, cards.findIndex((card) => card.dataset.orbitModule === 'agent-center'))
    let autoTimer = 0
    let resumeTimer = 0
    let wheelLock = 0
    let pointer = null
    let suppressClick = false
    let lastInteraction = 0
    const cleanups = []

    function metricValue(metrics, key, suffix) {
      const value = metrics?.[key]
      if (value === undefined || value === null || value === '') return '—'
      return `${value}${suffix || ''}`
    }

    function renderContext() {
      const card = cards[activeIndex]
      const meta = MODULES[card.dataset.orbitModule]
      const metrics = root._orbitMetrics || {}
      context.classList.remove('context-enter')
      void context.offsetWidth
      context.querySelector('.orbit-context-mark').textContent = meta.mark
      context.querySelector('.orbit-context-copy').innerHTML = `<span>当前模块</span><strong>${meta.name}</strong><small>${meta.summary}</small>`
      context.querySelector('.orbit-context-metrics').innerHTML = meta.metrics.map(([label, key, suffix]) => (
        `<div><dt>${label}</dt><dd>${metricValue(metrics, key, suffix)}</dd></div>`
      )).join('')
      context.classList.add('context-enter')
    }

    function render(dragOffset = 0) {
      const width = Math.max(320, orbit.getBoundingClientRect().width || global.innerWidth)
      const sideX = Math.min(390, Math.max(210, width * 0.29))
      cards.forEach((card, index) => {
        let relative = modulo(index - activeIndex, cards.length)
        if (relative === 2) relative = -1
        const displaced = relative + dragOffset
        const distance = Math.min(1.2, Math.abs(displaced))
        const isActive = index === activeIndex && Math.abs(dragOffset) < 0.18
        card.style.setProperty('--orbit-x', `${displaced * sideX}px`)
        card.style.setProperty('--orbit-y', `${distance * 34}px`)
        card.style.setProperty('--orbit-scale', String(1 - distance * 0.2))
        card.style.setProperty('--orbit-opacity', String(1 - distance * 0.42))
        card.style.setProperty('--orbit-blur', `${distance * 1.8}px`)
        card.style.setProperty('--orbit-z', String(10 - Math.round(distance * 4)))
        card.classList.toggle('is-active', isActive)
        card.classList.toggle('is-side', !isActive)
        card.tabIndex = isActive ? 0 : -1
        card.style.pointerEvents = isActive ? 'auto' : 'none'
        if (isActive) card.setAttribute('aria-current', 'true')
        else card.removeAttribute('aria-current')
      })
      orbit.dataset.activeModule = cards[activeIndex].dataset.orbitModule
      if (Math.abs(dragOffset) < 0.01) renderContext()
    }

    function stopAuto() {
      global.clearTimeout(autoTimer)
      global.clearTimeout(resumeTimer)
      autoTimer = 0
      resumeTimer = 0
    }

    function scheduleAuto(delay = 18000) {
      stopAuto()
      if (reduced || document.hidden || orbit.matches(':hover') || orbit.matches(':focus-within')) return
      autoTimer = global.setTimeout(() => setActive(activeIndex + 1, 'auto'), delay)
    }

    function pauseAndResume(delay = 5000) {
      stopAuto()
      lastInteraction = Date.now()
      resumeTimer = global.setTimeout(() => {
        if (Date.now() - lastInteraction >= delay - 50) scheduleAuto()
      }, delay)
    }

    function setActive(nextIndex, source = 'control') {
      activeIndex = modulo(nextIndex, cards.length)
      orbit.classList.add('is-snapping')
      render()
      global.setTimeout(() => orbit.classList.remove('is-snapping'), reduced ? 0 : 520)
      if (source === 'auto') scheduleAuto()
      else pauseAndResume()
    }

    function enterActive() {
      const module = cards[activeIndex]?.dataset.orbitModule
      if (module) global.MiaoMiaoSwitchPage?.(module)
    }

    function onPointerDown(event) {
      if (event.button !== 0) return
      pointer = {
        id: event.pointerId,
        x: event.clientX,
        at: performance.now(),
        moved: false,
        card: event.target.closest?.('[data-orbit-module]') || null,
      }
      orbit.setPointerCapture?.(event.pointerId)
      orbit.classList.add('is-dragging')
      stopAuto()
    }

    function onPointerMove(event) {
      if (!pointer || pointer.id !== event.pointerId) return
      const delta = event.clientX - pointer.x
      if (Math.abs(delta) > 8) pointer.moved = true
      if (!pointer.moved) return
      event.preventDefault()
      const span = Math.min(390, Math.max(210, orbit.clientWidth * 0.29))
      render(Math.max(-1.1, Math.min(1.1, delta / span)))
    }

    function onPointerUp(event) {
      if (!pointer || pointer.id !== event.pointerId) return
      const current = pointer
      pointer = null
      orbit.classList.remove('is-dragging')
      orbit.releasePointerCapture?.(event.pointerId)
      const delta = event.clientX - current.x
      const elapsed = Math.max(1, performance.now() - current.at)
      const velocity = delta / elapsed
      suppressClick = Math.abs(delta) > 8
      global.setTimeout(() => { suppressClick = false }, 80)
      if (current.moved && (Math.abs(delta) > 54 || Math.abs(velocity) > 0.38)) {
        setActive(activeIndex + (delta < 0 ? 1 : -1), 'drag')
      } else {
        render()
        pauseAndResume()
        if (!suppressClick && current.card === cards[activeIndex]) enterActive()
      }
    }

    function onWheel(event) {
      if (Math.abs(event.deltaX) + Math.abs(event.deltaY) < 8 || Date.now() < wheelLock) return
      event.preventDefault()
      wheelLock = Date.now() + 500
      setActive(activeIndex + ((event.deltaX || event.deltaY) > 0 ? 1 : -1), 'wheel')
    }

    function onKeyDown(event) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault(); setActive(activeIndex - 1, 'keyboard')
      } else if (event.key === 'ArrowRight') {
        event.preventDefault(); setActive(activeIndex + 1, 'keyboard')
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); enterActive()
      }
    }

    function onParallax(event) {
      if (reduced) return
      const rect = root.getBoundingClientRect()
      const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2
      const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2
      root.style.setProperty('--parallax-x', x.toFixed(3))
      root.style.setProperty('--parallax-y', y.toFixed(3))
    }

    function listen(target, name, handler, options) {
      if (!target) return
      target.addEventListener(name, handler, options)
      cleanups.push(() => target.removeEventListener(name, handler, options))
    }

    listen(orbit, 'pointerdown', onPointerDown)
    listen(orbit, 'pointermove', onPointerMove, { passive: false })
    listen(orbit, 'pointerup', onPointerUp)
    listen(orbit, 'pointercancel', onPointerUp)
    listen(orbit, 'wheel', onWheel, { passive: false })
    listen(orbit, 'keydown', onKeyDown)
    listen(orbit, 'mouseenter', stopAuto)
    listen(orbit, 'mouseleave', () => scheduleAuto(5000))
    listen(orbit, 'focusin', stopAuto)
    listen(orbit, 'focusout', () => scheduleAuto(5000))
    listen(root, 'pointermove', onParallax, { passive: true })
    listen(root.querySelector('.orbit-prev'), 'click', () => setActive(activeIndex - 1, 'button'))
    listen(root.querySelector('.orbit-next'), 'click', () => setActive(activeIndex + 1, 'button'))
    listen(document, 'visibilitychange', () => document.hidden ? stopAuto() : scheduleAuto(5000))

    root._setOrbitMetrics = (metrics) => {
      root._orbitMetrics = { ...(root._orbitMetrics || {}), ...(metrics || {}) }
      renderContext()
    }
    root._setActiveOrbitModule = (module) => {
      const index = cards.findIndex((card) => card.dataset.orbitModule === module)
      if (index >= 0) setActive(index, 'external')
    }
    root._visualCleanup = () => {
      stopAuto()
      cleanups.forEach((cleanup) => cleanup())
      delete root._setOrbitMetrics
      delete root._setActiveOrbitModule
      delete root._visualCleanup
    }

    render()
    scheduleAuto()
  }

  function destroyHomeVisuals(root) {
    root?._visualCleanup?.()
    if (root) {
      root.dataset.visualsInit = ''
      root.style.removeProperty('--parallax-x')
      root.style.removeProperty('--parallax-y')
    }
  }

  global.JiuLiVisuals = { initHomeVisuals, destroyHomeVisuals }
  global.MiaoMiaoVisuals = global.JiuLiVisuals
})(window)
