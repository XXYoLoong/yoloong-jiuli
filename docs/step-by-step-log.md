# Project Process Log

## Project Title
Yoloong JiuLi migration and PersonalWeChat V2 refactor

## Activity Log

### 2026-08-24 Round 1
- Request received: Migrate the existing `miaomiao.yoloong.com` deployment on `47.121.183.23` into the new `jiuli.yoloong.com` project and GitHub repository, retain ClawBot and AgentCenter, and rebuild PersonalWeChat along the supplied V2 PDR.
- Current action: Read the complete PUA, SSH transport, and process-log skills plus the full PDR; started parallel read-only audits for the local workspace, remote server, DNS/public endpoints, and GitHub repository.
- Key result: The local workspace initially contains only the PDR and `.obsidian`; it is not yet a Git repository and has no `AGENTS.md`. The PDR requires evidence freeze and a successful single-account Xpra gate before formal refactoring.
- Decision or adjustment: Preserve the PDR's additive/canary/feature-flag migration. Do not delete legacy code or run old and V2 runtimes against one Profile. Production changes wait for the evidence documents and Xpra proof.
- Next step: Collect remote code/database/service evidence, create `PERSONAL_WECHAT_CURRENT_EVIDENCE.md` and `PERSONAL_WECHAT_V2_MIGRATION_MATRIX.md`, then establish the new repository baseline.

### 2026-08-24 Round 2
- Current action: Verified the PDR's Xpra assumptions against the current official Xpra repositories and documentation.
- Key result: Xpra 6.5.2 remains the latest stable release; HTML5 defaults preserve sessions across disconnects (`reconnect=yes`, `exit_with_client=no`). Versions before 6.5.1 in the 6.x line and before 5.1.6 LTS carry published file-transfer/printing security fixes.
- Decision or adjustment: Pin matching Xpra server/HTML5 packages, bind only to loopback, and disable unneeded file transfer, printing, notification, webcam, audio, and remote-command surfaces after confirming exact flags from the installed version.
- Next step: Match the package channel and command-line flags to the server's detected OS, then prove the one-account desktop gate before touching observer or production traffic.

### 2026-08-24 Round 3
- Current action: Completed the local repository audit and obtained the first public-surface results while the server audit was narrowed to targeted evidence collection.
- Key result: The GitHub repository is reachable but truly empty (no refs or default branch). Local source is absent, so the current server release must be imported without its old Git metadata or runtime data. DNS for `jiuli.yoloong.com` and wildcard subdomains resolves to `47.121.183.23`, but HTTPS currently presents a mismatched certificate and falls through to an unrelated AI site; `miaomiao.yoloong.com` remains healthy.
- Decision or adjustment: Build a sanitized legacy baseline from the active server release. Treat the new Nginx vhost and certificate as required deployment work, with explicit default-vhost isolation. Keep the old site intact until the new domain and runtime gates pass.
- Next step: Finish targeted server evidence, freeze it into the required documents, and identify the exact source/data/deployment boundaries before copying anything.

### 2026-08-24 Round 4
- Current action: Completed read-only server evidence freeze and created the PDR-required current-evidence and migration-matrix documents.
- Key result: Ubuntu 24.04.3 is running release `20260821105947`; main DB integrity is `ok` with 32 PersonalWeChat accounts and 54 desktop/Profile rows. ClawBot, AgentCenter, and PersonalWeChat are co-located in the Core release. WeChat is 4.1.1.8. Xpra is absent, and the distribution candidate is obsolete 3.1.5.
- Decision or adjustment: Import a sanitized copy of the active release and use the official Xpra Noble stable repository with signature and version pinning. Treat the 54/32 mapping difference, empty `MIAOMIAO_SECRET`, and accumulated desktop processes as explicit migration items.
- Next step: Inspect the active release export boundary, create a checksummed sanitized source archive, import it locally, and establish `main` against the empty GitHub repository.

### 2026-08-24 Round 5
- Current action: Imported a checksummed, allowlisted source archive from the active release, initialized local `main`, and connected the empty GitHub remote.
- Key result: The 416,760-byte archive matched SHA-256 on server and workstation. It contains source, frontend, scripts, tests, and package manifests only; secret scans found no real credentials. The temporary server archive was removed after transfer.
- Decision or adjustment: The user clarified that only the locally supplied PersonalWeChat V2 PDR is authoritative. All server-derived Markdown/architecture/deployment documents were quarantined outside the tracked source tree; server code remains untrusted input that must pass behavioral and automated verification. Certificate work will use free Let's Encrypt automated renewal.
- Next step: Re-run all audits using only the local PDR, source, tests, and observed runtime contracts; establish a passing baseline under a Node version compatible with production.

### 2026-08-24 Round 6
- Current action: Re-established the imported source under Node 24 LTS, implemented additive SQL/runtime/frontend reliability slices, and ran the full automated suite.
- Key result: `better-sqlite3` was upgraded to a Node 24-compatible release; the SQL runtime-state migration, generation-fenced heartbeat, pure-read account listing, observer coalescing, partial JSONL handling, multi-account Remote View controller, explicit runtime allowlist, and mandatory HTTP/WebSocket viewer tokens are implemented. The full suite passes 79/79.
- Decision or adjustment: Browser attach/reconnect remains view-only and cannot start or stop WeChat. V2 auto-resume requires all three conditions: the account is online, explicitly allowlisted, and has persisted `desiredState=running`.
- Next step: Prove the PDR's isolated single-account Xpra gate on the server, including a real QR-code login, before deploying the formal runtime templates.

### 2026-08-24 Round 7
- Current action: Installed signed and pinned Xpra 6.5.3 packages from the official Noble repository, disabled the package's unsolicited system socket, and created an isolated systemd canary on display `:200` and loopback port `6200`.
- Key result: The canary has its own HOME/XDG directories, Xauthority, Profile lock, DBus session, and AT-SPI socket. Xpra's HTML5 handshake required the matching `xpra-client` and `xpra-client-gtk3` packages because of upstream server-side imports; after installing the exact matching versions, a visible browser rendered the real WeChat QR login screen. No old Profile was opened.
- Decision or adjustment: Keep the canary transport behind an SSH tunnel until the authenticated same-origin gateway is deployed. Xpra file transfer, printing, clipboard, notifications, webcam, audio, mDNS, remote commands, and direct public listening remain disabled. The system service persists when the browser detaches.
- Next step: Wait for the QR login confirmation while installing the formal runtime helper/units, publish the trusted Git baseline, and bring up the independent Jiuli HTTPS vhost.

### 2026-08-24 Round 8
- Current action: Completed the real QR login, browser detach/reconnect test, and independent Jiuli apex TLS bootstrap.
- Key result: The canary reached the real WeChat main chat UI. With the browser closed, Xpra reported zero clients while systemd stayed active with zero restarts and the same WeChat PID; reconnect returned to the authenticated session without another scan. `jiuli.yoloong.com` now has an ECDSA Let's Encrypt certificate, HTTP-to-HTTPS redirect, a dedicated Nginx vhost, and a versioned static release. Public strict TLS and the untouched Miaomiao site both return 200.
- Decision or adjustment: The ECS instance has no RAM role and no stored Aliyun DNS API credential, so an automatically renewable wildcard DNS-01 certificate cannot yet be issued. The apex uses Certbot HTTP-01 with its active renewal timer; unknown HTTP wildcard hosts return 404, while wildcard HTTPS remains an explicit follow-up requiring minimal DNS automation authority.
- Next step: Finish the authenticated Xpra same-origin gateway and long-running Bridge, commit and push the trusted repository baseline, then deploy the new Core behind the Jiuli vhost without cutting over the old site.

### 2026-08-24 Round 9
- Current action: Published the trusted baseline, deployed Node 24.19 LTS and a SQL-v4 Jiuli Core on loopback port `3200`, then transferred the authenticated canary from the temporary unit into the formal per-account Desktop and Bridge units.
- Key result: The formal Desktop owns display `:200`, Xpra loopback `6200`, the isolated V2 Profile, outer `flock`, DBus/AT-SPI session, and persisted generation. Core restarts leave the Desktop PID unchanged. The old Core and `miaomiao.yoloong.com` remain active and untouched; the Jiuli staging Core keeps ClawBot background workers disabled to prevent duplicate polling.
- Decision or adjustment: Server Markdown remains quarantined and non-authoritative. The real WeChat 4.1.1.8 accessibility tree exposes only the application/frame shell and no chat-list children, so the Bridge remains generation-fenced and healthy as a process but reports the AT-SPI semantic source as unavailable instead of fabricating observed messages.
- Next step: Complete the public same-origin Xpra browser gate, run the final regression suite, and retain the old deployment until real receive/group-mention/load/soak gates pass.

### 2026-08-24 Round 10
- Current action: Switched only `jiuli.yoloong.com` to the new Core, corrected the same-origin Xpra iframe/CSP path, and exercised the production PersonalWeChat page in a headed browser.
- Key result: Strict HTTPS serves the new Core on port `3200`; the PersonalWeChat page lists the formal canary and renders the live, authenticated WeChat desktop inside the same-origin iframe. Viewer access is token-gated, browser detach does not control Runtime, and the Miaomiao vhost remains available. Manual-send API execution reaches the serialized native action path and records an outbound action.
- Decision or adjustment: The canary account currently has no ordinary sendable contact (only the Tencent News subscription), so UI action execution was proven but end-recipient delivery was not claimed. The old deployment will not be deleted before the PDR's real receive, group @, 500-send, and 24/72-hour soak gates.
- Next step: Freeze an immutable release containing the live fixes, rotate the viewer credential, run full local and production health checks, then begin measured soak rather than deleting the rollback source early.

### 2026-08-24 Round 11
- Current action: Added a read-only five-minute soak recorder for the cutover environment and prepared it as a hardened systemd timer.
- Key result: Each durable JSONL snapshot records the immutable release, new and legacy Core health, SQL integrity, formal Desktop/Bridge unit PID and restart counters, PersonalWeChat desired/observed state, heartbeat data, and durable event count. A separate atomic `latest.json` supports immediate inspection.
- Decision or adjustment: Bridge semantic-source warnings remain explicit evidence rather than being converted into false success. The recorder never starts, stops, or restarts either runtime, and the legacy deployment remains in place until the PDR migration gates and soak duration pass.
- Next step: Deploy the timer with the next immutable release, confirm the first production snapshot, and use the accumulated record for the 24/72-hour gate.

### 2026-08-24 Round 12
- Current action: Deployed the five-minute soak timer and enabled renderer accessibility for the next formal WeChat restart.
- Key result: The first settled production snapshot reports SQL integrity `ok`, healthy local/legacy/public HTTP, authenticated WeChat, and zero restarts for the new Core and formal Desktop/Bridge. It truthfully retains the Bridge semantic-tree warning.
- Decision or adjustment: Add Chromium/Electron's renderer accessibility switch to the existing isolated launch command as a reversible compatibility adjustment, then judge it only by the live AT-SPI tree and Bridge result.
- Next step: Publish the compatibility release, restart only the canary Runtime, and inspect the actual semantic tree before changing any parser.

### 2026-08-24 Round 13
- Current action: Repaired a release-permission regression exposed by the canary restart and restored the formal Desktop/Bridge immediately.
- Key result: Core release permission normalization had removed execute bits from direct systemd Runtime entrypoints. Restoring the tightly allowlisted runtime entrypoints returned both units to `active` with fresh PIDs and zero post-repair restarts; no Profile or SQL data was changed.
- Decision or adjustment: Make executable restoration part of the Core installer while keeping the sudoers file non-executable. This converts the live repair into repeatable deployment behavior.
- Next step: Complete the live renderer-accessibility tree probe, retain or revert the flag based on evidence, then run the stage regression suite.

### 2026-08-24 Round 14
- Current action: Completed the live renderer-accessibility experiment and reverted it based on the observed tree.
- Key result: With `--force-renderer-accessibility`, the running WeChat process disappeared entirely from the AT-SPI registry instead of exposing chat children. The experiment was therefore rejected rather than being carried forward as an unverified fix.
- Decision or adjustment: Restore the previously verified launch command and keep the Bridge warning honest. Further receive work must use evidence-backed targeted scanning or a clearly bounded fallback, not this renderer flag.
- Next step: Deploy the permission fix plus flag rollback, prove the authenticated desktop and prior AT-SPI shell are restored, and continue from that stable runtime.

### 2026-08-24 Round 15
- Current action: Reopened the real WeChat login, confirmed the saved account, and inspected the actual unread private and group-mention conversations.
- Key result: The live UI contains a private `游龙: 你好` message and a `YoLoong` group message from `游龙` mentioning `@LI`. Both were durably appended as UI-verified events, but Core did not consume them.
- Decision or adjustment: The V2 startup path ensured systemd Runtime ownership and returned without starting Core's durable observer, while the Core installer also reset the V2 allowlist on every release. Start the observer after each allowlisted V2 Runtime is ensured, and preserve an existing deployment allowlist.
- Next step: Deploy the fix, explicitly allowlist the formal canary, restart Core, and verify both messages traverse Agent routing and serialized native send.

### 2026-08-24 Round 16
- Current action: Deployed the V2 observer attachment fix, preserved the live Desktop PID, and consumed the first UI-verified private event.
- Key result: Core now records the real `游龙: 你好` event, but the reply worker waits on the AT-SPI-only semantic readiness probe even though SQL reports an authenticated/running V2 Runtime and the WeChat process is present on the bound display.
- Decision or adjustment: For allowlisted V2 accounts, accept the conjunction of desired/running/authenticated observed state, a running Desktop instance, and an actual WeChat process on the bound display as the reply readiness gate. AT-SPI remains the preferred semantic source but no longer blocks sending after a separately verified observation.
- Next step: Deploy the bounded readiness fix, requeue the two UI-verified events with new IDs, and capture the real private and group replies.

### 2026-08-24 Round 17
- Current action: Requeued the real messages under the bounded V2 readiness release and inspected the next live failure instead of broadening the fallback.
- Key result: The legacy Desktop row still reports display `:90`, while the authoritative V2 runtime state and live WeChat process use `:200`. Core also retained the legacy one-shot observer script from the copied environment, causing an irrelevant AT-SPI bus failure on `:90` before reading Bridge JSONL.
- Decision or adjustment: V2 reply readiness must use the runtime state's display ID, not the historical Desktop row. The Core observer consumes the formal Bridge JSONL directly and must not spawn the legacy observer script in V2 production.
- Next step: Deploy the display-source correction, disable legacy observer spawning, requeue both events, and verify the native replies in the actual UI.

### 2026-08-24 Round 18
- Current action: Deployed authoritative display readiness and inspected why the real WeChat process subsequently disappeared.
- Key result: The UI-triggered account reconcile path still treated the allowlisted V2 account as a legacy Desktop and attempted to launch a second WeChat on historical display `:90` against the same Profile. Those duplicate launches aborted and destabilized the formal `:200` session.
- Decision or adjustment: Every allowlisted V2 account must bypass legacy Desktop reconcile completely. Reconcile may attach Core's observer to an already-running V2 state, but it cannot probe, launch, revive, or stop the legacy Desktop instance.
- Next step: Deploy the reconcile isolation fix, restore the formal session once, and rerun the real replies without any competing launcher.

### 2026-08-24 Round 19
- Current action: Verified both purported real replies from the rendered WeChat conversations and implemented the PDR frontend in parallel.
- Key result: `native_sent` was a false-positive executor acknowledgement: both private and group screenshots contained only left-aligned inbound bubbles. In parallel, the UI now exposes Runtime/WeChat/Bridge/Remote View state, large-account filtering, mode/Agent/group policy controls, event-chain stages, stale/error handling, and mobile-first controls.
- Decision or adjustment: Do not accept an executor exit code as delivery evidence. Keep real bubble inspection as the delivery gate, and expose the authoritative SQL runtime state directly in the account response so the frontend does not substitute legacy Desktop status.
- Next step: Fix the live sender session/focus path, deploy the frontend and runtime-state response together, then require a right-aligned bubble in both `游龙` and `YoLoong`.

### 2026-08-24 Round 20
- Current action: Diagnosed the live sender against Xpra display geometry and the systemd-owned accessibility session.
- Key result: An attached HTML client had resized display `:200` to `316x560`, while WeChat retained a `759x677` window. Pointer coordinates were clipped into the emoji toolbar, and the sender was not loading `/run/personal-wechat-<account>/session.env`, so AT-SPI could not attach to the live bus.
- Decision or adjustment: Fix Xpra at `1280x800` with `--resize-display=no`, repair an already-shrunk framebuffer before sending, pass the account ID into the executor, and load the matching systemd RuntimeDirectory session before AT-SPI/xdotool automation.
- Next step: Publish the immutable release, restart only the formal V2 Desktop to apply fixed display ownership, and rerun real private/group bubble verification.

### 2026-08-26 Round 21
- Current action: Froze the local and `aliyun47` receive/reply evidence before refactoring, including the immutable release, systemd processes, SQL state, durable inbox, live X11 windows, AT-SPI registry, and Core readiness contract.
- Key result: Core and both per-account units are alive, but the durable inbox and observer table contain no event after 2026-08-24. The restarted WeChat owns only a `292x396` saved-account login window plus helper windows; there is no sendable main window and AT-SPI exposes no WeChat application. The Bridge correctly reports `starting: visible WeChat main window not found`, while SQL/API still report `authenticated` and `wechatReady=true` because readiness accepts a WeChat process plus stale runtime state. `wechat-login-check.sh` compounds the false positive by inspecting the first class-matching helper window and recognizing QR login only. Independently, Core still dispatches one observer event at a time, so continuous messages cannot be jointly understood.
- Decision or adjustment: Treat source readiness, authenticated UI readiness, batching, routing, send execution, and post-send verification as separate contracts. Replace process-only readiness with a verified main-window/login-state probe; keep every group event observable, but trigger a reply only when a chronologically buffered batch contains an `@Ll` event; build one ordered Agent input per conversation batch; and never record `native_sent` unless target selection, input submission, and an outgoing-bubble proof all succeed.
- Next step: Implement the verified UI-state probe and durable ordered batching contract with focused tests, then restore the saved cloud login, deploy one immutable release, and audit the complete stage once.

### 2026-08-26 Round 22
- Current action: Completed the receive/reply contract refactor and performed the requested single concentrated audit for the stage.
- Key result: Core now collects a bounded quiet-window batch before dispatch, retains the JSONL checkpoint on transient failures, durably marks completed event IDs, preserves chronological text in one Agent turn, scopes PersonalWeChat group history to the group conversation, replies to a group batch only when its policy sees an `@Ll` event, and still persists non-mention group traffic. Runtime readiness now requires a viewable main WeChat window instead of a process/stale SQL flag. The native sender requires exact visible-title selection, exact focused-editor clipboard round-trip, and changed right-side green-bubble plus OCR evidence before recording `native_sent_verified`; an executed-but-unverified send is terminally flagged to avoid duplicate retries. Xpra defaults to an isolated persistent desktop so windows remain mapped while no browser is attached, and the deployment identity/profile contract is aligned with the live `jiuli` user and `/var/lib/jiuli-core` paths.
- Decision or adjustment: Keep receive, route, send, and delivery-proof states independent; keep one shared profile UI lock between OCR and sending; use a one-second bounded OCR reconciliation plus a 3.5-second Core quiet window; and preserve raw ordered batch events for later autonomous group-context work. The cloud saved login was restored to a real viewable prompt, but phone confirmation expired and the account now requires scanning the displayed `Ll` QR code.
- Verification: Full Node suite passes 114/114, Bridge Python suite passes 10/10, the additional post-audit group-session and deployment tests pass 24/24, all modified shell entrypoints pass `bash -n`, Python helpers compile, and `git diff --check` is clean.
- Next step: Build and deploy an immutable release without restarting the already-running desktop, verify dependencies and state transitions on `aliyun47`, then perform the real private/group/non-mention/batch acceptance after `Ll` completes QR login.

### 2026-08-26 Round 23
- Current action: Published the ordered-batch and verified-send refactor to `aliyun47`, then performed one concentrated deployment audit and one bounded repair cycle for the two failures exposed by that audit.
- Key result: Release `20260826165428-7f97912` is active. Core, Desktop, and Bridge are all `active/running` under `jiuli` with zero restarts; the WeChat Desktop PID remained `880711` across both deployments. The first audit caught an API-visible SQLite writer collision and a false `not_ready` result caused by Core lacking the Xpra authority cookie. SQLite now waits up to five seconds for the Bridge's short heartbeat transaction, and the session probe derives only the isolated Profile's `.Xauthority`. The PersonalWeChat API is back to HTTP 200, public health is 200, and the persistent runtime state now truthfully converges to `wechat_state=login_required` while the visible 292x396 login window is present.
- Decision or adjustment: Keep the desktop untouched until the user completes the `Ll` QR login. Treat `wechatReady=false` plus `login_required` as the authoritative block on message processing; do not infer authentication from a live WeChat process, an old account row, or a stale runtime snapshot. Preserve the current release and service PIDs for the real acceptance run.
- Verification: Local and deployed Node suites pass 115/115; deployed Bridge tests pass 10/10; Python syntax and `git diff --check` pass. The final audit confirms the immutable release path, all three services, Xpra `start-desktop :200`, the same WeChat PID, truthful `login_required`, PersonalWeChat API 200, and public health 200.
- Next step: Complete the cloud `Ll` QR login, verify the main chat window and authenticated state, then run the allowlisted local `Ll` private and `YoLoong` group tests with explicit action-time confirmation before the first real send.

### 2026-08-27 Round 24
- Request received: Pause login work and improve Remote View so the user can explicitly enable manual remote control and see one complete Linux desktop rather than a cropped/scaled WeChat fragment.
- Current action: Completed the explicit manual-control gate, full-desktop fit, immutable frontend/backend publication repair, public browser verification, and the single requested stage-end audit.
- Key result: Release `20260828113500-1db7548` is active for both Core and the Nginx static frontend. Remote View now starts strictly view-only with an `允许手动操作` button; enabling it switches the account to MANUAL before releasing iframe input, while ending the interaction blocks input again without unexpectedly resuming Agent replies. Xpra keeps the fixed desktop and renders the complete 1281x800 canvas at 883.69x551.88 in the browser, matching the 8:5 viewer without cropping. A real-browser check confirmed the button text, `aria-pressed=false`, and the exact 1.6 viewer/iframe ratio.
- Decision or adjustment: Keep automation and human input mutually exclusive through an explicit user-controlled interaction gate; preserve the fixed 1280x800 server desktop and scale that entire canvas inside the viewer. The first deployment exposed that Nginx still pointed to an older static release, so the Core installer now atomically publishes the matching immutable `public` directory and coordinated CSS/JS cache keys are regression-tested.
- Verification: The full local Node suite passes 116/116; the deployed focused release/UI suite passes 22/22; JavaScript syntax and `git diff --check` pass. The final audit confirms backend and frontend both resolve to `20260828113500-1db7548`, Core/Desktop/Bridge are `active/running` with zero restarts, and the Desktop PID remains `894616`. Login was intentionally untouched and remains truthfully `login_required`.
- Next step: Wait for the user to use the new manual-control button and complete login when convenient; only then resume private/group reply-chain acceptance.
