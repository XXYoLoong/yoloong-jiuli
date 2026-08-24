# PersonalWeChat V2 Migration Matrix

Status vocabulary: `KEEP`, `ADD`, `REFACTOR`, `SHADOW`, `CUTOVER`, `DELETE_AFTER_SOAK`.

| Area | Item | Action | Gate / rationale |
|---|---|---|---|
| Product | ClawBot | KEEP | Preserve existing behavior and APIs; verify from active server release. |
| Product | AgentCenter | KEEP | Preserve editing, routing, memory, model, prompt, and tool behavior; PersonalWeChat only binds/runs channels. |
| Runtime | Existing PersonalWeChat legacy path | KEEP | Rollback path through canary and 72-hour soak. Never share a Profile with V2 concurrently. |
| Runtime | Per-account Xpra desktop | ADD | Single test Profile must pass display, input, login, detach, and reconnect before formal refactor. |
| Runtime | systemd desktop/bridge templates | ADD | Units verified with `systemd-analyze`; Core restart must not change desktop/WeChat PIDs. |
| Runtime | Profile lock | ADD | Second Runtime against the same Profile must fail deterministically. |
| Runtime | `NativeDesktopRunner` process ownership | REFACTOR | Replace ownership with constrained `RuntimeController`; keep adapter until cutover. |
| Remote view | noVNC path | KEEP | Remains feature-flagged rollback transport until soak passes. |
| Remote view | Xpra HTML5 gateway | ADD | Loopback-only Xpra; same-origin authenticated gateway. |
| Remote view | `RemoteWechatView` transport adapter | ADD | View attach/detach must not call stop/logout/delete. |
| Observe | Legacy polling observer | SHADOW | Read-only comparison during Bridge validation; must not compete for focus. |
| Observe | Long-running WechatBridge | ADD | AT-SPI events + D-Bus hints + low-frequency reconciliation. |
| Observe | Independent DBus collector spawning | DELETE_AFTER_SOAK | Delete only after single-listener Bridge has zero loss/leak evidence. |
| Send | `WechatExecutor` facade | REFACTOR | Preserve API while routing to Bridge command queue. |
| Send | Legacy shell/Python sender | KEEP | Fallback until target verification and 500-message send gate pass. |
| Send | Per-account send state machine | ADD | `locate → target_verified → input_ready → sent → verified`; ACK only after verification. |
| Core/API | Runtime V2 account allowlist | ADD | Canary one account; production defaults remain legacy/noVNC initially. |
| Core/API | Existing account/mode/send APIs | KEEP | Backward compatibility; inspect exact live contracts before edits. |
| Core/API | Runtime/remote-view endpoints | ADD | Separate Runtime, WeChat, Bridge, and View states. |
| SQL | Existing account/config tables | KEEP | SQL remains configuration/desired-state owner. Reconcile must never implicitly delete accounts. |
| SQL | Additive runtime-state table | ADD | Parent key, constraints, and migration SQL follow observed schema. |
| SQL | `online` compatibility state | REFACTOR | Derive from runtime + authenticated WeChat + healthy Bridge; exclude browser attachment. |
| Frontend | Current JiuLi stack | KEEP | Do not introduce a framework migration as part of Runtime stabilization. |
| Frontend | PersonalWeChat status UI | REFACTOR | Show Runtime, WeChat auth, Bridge, and Remote View states separately. |
| Deployment | Independent `jiuli` Nginx vhost | ADD | Prevent fallback to `ai.yoloong.com`; validate before reload. |
| Deployment | Apex + wildcard TLS certificate | ADD | SAN must contain both names; wildcard requires DNS-01. |
| Deployment | Current `miaomiao` deployment | DELETE_AFTER_SOAK | Delete only after new Git commit/tag, new-domain E2E, real WeChat tests, and agreed soak gates. |
| Repository | Sanitized active release baseline | CUTOVER | Import without old `.git`, secrets, DB, profiles, logs, caches, or `node_modules`; push `main`. |

## Non-negotiable order

1. Freeze local, public, server, source, database, and runtime evidence.
2. Import and commit a sanitized current baseline that preserves ClawBot, AgentCenter, and legacy PersonalWeChat.
3. Prove Xpra with one isolated test Profile.
4. Add systemd Runtime and Profile locking.
5. Probe the real WeChat Accessibility Tree before choosing selectors.
6. Run Bridge receive in shadow mode, then implement verified serialized sending.
7. Add SQL/Core/API/frontend dual-stack behavior behind account-level flags.
8. Run real login, detach/reconnect, Core restart, private/group, reply-policy, send, concurrency, and rollback tests.
9. Cut traffic to `jiuli.yoloong.com`, complete soak, then remove legacy production paths and the old deployment.

## Direction-change boundary

The following require user approval because they change the PDR's large direction: replacing Xpra with another transport, migrating the frontend framework, changing SQL as the configuration source of truth, removing canary/feature flags, allowing shared Profile use, or deleting legacy before the soak gate.
