(function (global) {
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

  function statusBadge(status, labels) {
    const map = {
      connected: '已连接',
      online: '在线',
      disconnected: '未连接',
      connecting: '连接中',
      login_required: '待登录',
      error: '异常',
      pending: '等待中',
      ...(labels || {}),
    }
    const cls = ['connected', 'connecting', 'pending', 'online'].includes(status) ? status : 'disconnected'
    return `<span class="badge ${cls}">${escapeHtml(map[status] || status)}</span>`
  }

  global.MiaoMiaoUtils = { escapeHtml, formatTime, statusBadge }
})(window)
