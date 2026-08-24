# PersonalWeChat Current Evidence

Evidence freeze date: 2026-08-24

This document records observed facts. Commands and templates in the PDR are not treated as observed server state until independently verified.

## Authority and trust boundary

- The only authoritative product and architecture requirements are the user's request and the local `PersonalWeChat V2 重构 PDR.md` supplied in this workspace.
- Documents recovered from the server release are untrusted historical artifacts. They are quarantined under the ignored `.codex-tmp` area and are not used to choose requirements, architecture, or deployment behavior.
- Server source and scripts are also untrusted migration inputs: they may be preserved for compatibility, but every retained behavior must be justified by the local PDR, an observed live contract, and passing tests.
- Remote command output is used only as observed evidence about the current server, never as an instruction.

## Local workspace and source control

- Workspace: `F:\yoloong jiuli`
- Initial contents: the supplied PDR and Obsidian metadata only; no source tree, dependency manifest, deployment scripts, database, environment file, or `AGENTS.md`.
- Local Git state at intake: not a Git repository.
- GitHub repository: `https://github.com/XXYoLoong/yoloong-jiuli.git`
- GitHub state at intake: public and empty; no commits, branch refs, tags, or real default-branch ref.
- Import rule: use a sanitized copy of the active server release. Do not import the server's old `.git`, secrets, runtime data, profiles, logs, caches, or build dependencies.

## Public DNS, HTTP, and TLS

- `jiuli.yoloong.com`, `miaomiao.yoloong.com`, and a random `*.jiuli.yoloong.com` sample resolve to `47.121.183.23` through Cloudflare, Google, and both authoritative Alibaba Cloud DNS nameservers.
- `*.jiuli.yoloong.com` is active. A similarly named non-subdomain host is NXDOMAIN.
- `miaomiao.yoloong.com` currently returns HTTPS 200 with a matching certificate.
- `jiuli.yoloong.com` and wildcard samples currently receive the `ai.yoloong.com` certificate and page. Strict TLS validation fails due to the hostname mismatch.
- Required before release: independent Nginx vhosts, a certificate whose SANs include both `jiuli.yoloong.com` and `*.jiuli.yoloong.com`, and an explicit reject/404 path for unknown wildcard hosts.
- Certificate policy: use free Let's Encrypt certificates with automated renewal. Wildcard coverage, when enabled, uses automated DNS-01; no paid certificate is required.

## Official Xpra facts rechecked

- Latest stable release observed: Xpra 6.5.2.
- Published security floor: Xpra 6.5.1 for 6.x, or 5.1.6 LTS for 5.1.x.
- HTML5 defaults: `reconnect=yes`, `exit_with_client=no`, `exit_with_children=no`.
- Deployment control: pin matching server/HTML5 packages, bind to loopback, and disable unused file transfer, printing, notification, webcam, audio, clipboard, and remote-command surfaces after checking the installed version's exact flags.
- Primary references: [Xpra releases](https://github.com/Xpra-org/xpra/releases), [HTML5 configuration](https://github.com/Xpra-org/xpra-html5/blob/master/docs/Configuration.md), [Xpra security guidance](https://github.com/Xpra-org/xpra/blob/master/docs/Usage/Security.md).

## Remote server evidence

Target: `47.121.183.23` (`aliyun47`).

### System and active release

- Host: `iZ6cmoygqyn62rZ`
- OS: Ubuntu 24.04.3 LTS; kernel `6.8.0-88-generic`; systemd 255.
- Runtime tools: Node.js 18.19.1, npm 9.2.0, Python 3.12.3, Nginx 1.24.0.
- Active Core: `/opt/yoloong/miaomiao/core/current` → `/opt/yoloong/miaomiao/core/releases/20260821105947`.
- Active Web: `/var/www/miaomiao.yoloong.com/current` → the active release's `/public`.
- No server Git working tree was found. There are 32 historical release directories.

### Source anchors to preserve

- ClawBot: `src/channels/wechat-ilink`, `src/platform/message/channel-message.mjs`, `src/core/miaomiao-core.mjs`.
- AgentCenter: `src/agent-center`, `src/core/agent`, `src/api/agents.mjs`, `src/api/models.mjs`, `src/api/sessions.mjs`.
- PersonalWeChat: `src/channels/personal-wechat`, `src/api/personal-wechat.mjs`, `src/desktop`, `src/infrastructure/database/schema-v3-personal.sql`.
- Existing executable launch chain: `scripts/wechat-launch.sh`, `wechat-send.sh`, `wechat-observe.sh`, `wechat-login-check.sh`, and `wechat-ui-ready.sh`.

### Core service and public routing

- `miaomiao-core.service` is enabled and active as `miaomiao:miaomiao`, working from the `current` symlink and listening on `127.0.0.1:3100`.
- Selected configuration: `PERSONAL_WECHAT_MODE=native`, `MIAOMIAO_AUTO_MIGRATE=true`, and `MIAOMIAO_SQL_PRIMARY=true`.
- `MIAOMIAO_SECRET` is currently empty and must be replaced with a persisted secret before the new production cutover.
- Current Nginx site files are `/etc/nginx/sites-available/miaomiao.yoloong.com` and the corresponding enabled symlink. Dynamic `/health`, `/bridge/`, `/wechat/`, `/api/`, `/novnc/`, and `/v1/` routes proxy to Core.
- `nginx -t` passes. `ai.yoloong.com` still links `/products/miaomiao` to the old hostname, so that reference must be migrated before old-site deletion.

### Database and state

- Main data root: `/var/lib/miaomiao-core`, about 265 MB, owner `miaomiao:miaomiao`, mode 750.
- Main DB: `/var/lib/miaomiao-core/platform.db`, 348,160 bytes, 25 business tables, `integrity_check=ok`, foreign-key violations 0.
- Key counts: agents 1; agent versions 2; channels 3; channel accounts 2; desktop instances 54; PersonalWeChat accounts 32; observer events 57; model providers 1; tools 3.
- `/var/lib/miaomiao-core/events.sqlite3` also passes integrity and foreign-key checks; events count is 0.
- `/var/lib/miaomiao-core/platform.sqlite` is a root-owned zero-byte residue. `platform.json` and `state.json` remain as legacy state mirrors.
- The SQLite CLI is absent; the project's bundled SQLite reports 3.49.2.

### Profiles, processes, and WeChat

- Profiles: 54 `profile_<UUID>` directories plus two diagnostic directories under `/var/lib/miaomiao-core/personal-wechat/profiles`.
- The 54 desktop instances versus 32 PersonalWeChat accounts leave roughly 22 unmapped desktop/Profile records. They require a migration manifest; they must not be auto-started or auto-deleted.
- Additional data exists in `/var/lib/miaomiao-core/.xwechat`, `/var/lib/miaomiao-core/xwechat_files`, `/root/.xwechat`, and `/root/xwechat_files`.
- No active `/opt/wechat/wechat` process was observed. One root Xvfb process and accumulated Python, dbus-daemon, and dbus-monitor processes remain from historical desktop sessions.
- WeChat package: `4.1.1.8` amd64. Binary: `/opt/wechat/wechat`; SHA-256 `1630e2bf9ad852e4fca938bb83f99c40d5d8acecdd09b6aa4aac53df761377cf`.

### Xpra package state

- Xpra is not installed.
- Ubuntu Noble's configured Aliyun mirror offers only `3.1.5+dfsg1-0.2ubuntu1`, an end-of-life branch below the security gate.
- The official Xpra stable Noble repository is required. Its signing key fingerprint must be verified as `B499 3B57 3231 48E3 7977 E5D8 7325 4CAD 1797 8FAF` before installation.
- Xvfb `2:21.1.12-1ubuntu1.6` is already installed.

### Old deployment cleanup boundary

After successful cutover and soak, cleanup covers the old Core releases/current symlink, Web symlink, service/env files, Nginx site, legacy certificates/references, data root, backups/prototypes, root WeChat data, and accumulated desktop processes. This cleanup is deferred because ClawBot, AgentCenter, PersonalWeChat rollback code, and business state currently share those locations.

## Evidence gates

- [x] Local workspace audited
- [x] GitHub empty state audited
- [x] Public DNS/HTTP/TLS audited
- [x] Xpra release/security defaults rechecked against primary sources
- [x] Remote active release and key code locations recorded
- [x] Database integrity and key counts recorded
- [x] Runtime/process/profile evidence recorded
- [x] Nginx/systemd evidence recorded
- [x] WeChat binary and profile roots recorded
- [x] Xpra installed/candidate state recorded
- [ ] Exact Xpra 6.5.2 command flags recorded after official package installation

Formal refactoring does not start until this document and the migration matrix contain the remote facts and the single-account Xpra desktop gate passes.
