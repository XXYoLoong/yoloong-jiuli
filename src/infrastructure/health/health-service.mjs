export function createHealthService({ config, gateway, database, platformStore }) {
  const databaseStatus = database?.status?.()
  const connectedWechatAccounts = platformStore
    ? platformStore.listAccounts('wechat').filter((item) => item.status === 'connected').length
    : 0
  return {
    report() {
      return {
        status: 'ok',
        service: config.service.name,
        version: config.service.version,
        services: {
          database: databaseStatus?.ready ? 'ok' : 'pending_migration',
          redis: config.redis.enabled ? 'configured' : 'disabled',
          wechat: connectedWechatAccounts > 0 ? 'connected' : 'ready_for_ilink_accounts',
          agent: 'ok',
          model: gateway?.configured ? 'ok' : 'not_configured',
        },
        metrics: {
          connectedWechatAccounts,
          totalWechatAccounts: platformStore ? platformStore.listAccounts('wechat').length : 0,
        },
      }
    },
  }
}
