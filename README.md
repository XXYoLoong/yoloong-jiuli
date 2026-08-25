# Yoloong JiuLi

JiuLi is the production platform for ClawBot, AgentCenter, and persistent per-account PersonalWeChat runtimes.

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

Product implementation references are maintained under [`docs/`](./docs/).
