# Yoloong JiuLi

JiuLi is the successor deployment for `miaomiao.yoloong.com`. It preserves the ClawBot and AgentCenter product areas and rebuilds PersonalWeChat around persistent, per-account desktop runtimes.

## Requirement authority

The only authoritative PersonalWeChat architecture and migration baseline is the locally supplied [`PersonalWeChat V2 重构 PDR.md`](./PersonalWeChat%20V2%20重构%20PDR.md).

Server-derived documents are not requirements and are not tracked. Imported server code is migration input only: it must be verified by tests and observed behavior before it is trusted or deployed. When observed behavior conflicts with the PDR, preserve product functionality and treat any high-level architectural change as an approval gate.

## Runtime baseline

- Node.js 24 LTS
- SQLite in WAL mode through `better-sqlite3`
- systemd-owned, per-account PersonalWeChat runtimes
- Xpra HTML5 remote desktop bound to loopback and exposed only through the authenticated application gateway
- DBus and AT-SPI for the persistent WeChat bridge
- Nginx with free, automatically renewed Let's Encrypt certificates

## Local verification

```bash
npm ci
npm run check
npm test
```

The evidence freeze, migration matrix, and chronological implementation record are under [`docs/`](./docs/).

## Deployment safety

The migration is additive and canary-first. Legacy and V2 runtimes must never open the same WeChat Profile concurrently. The old deployment remains available until the new domain, runtime, message, restart, and soak gates pass; only then may the old repository and deployment be removed.
