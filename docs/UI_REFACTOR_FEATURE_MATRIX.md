# JiuLi Production UI 功能迁移矩阵

本矩阵仅映射本地《PersonalWeChat V2 重构 PDR》与《JiuLi - 九璃 Production UI 重构总设计与执行提示词》，不采用远端 Markdown 作为需求来源。

| Feature | Current Route | Current Component | Current API | Owner Module | New Route | New Component | Migration Type | Regression Test |
|---|---|---|---|---|---|---|---|---|
| Global Header | 全站 | `.global-header` | `/api/overview` | Platform | 全站固定 | `GlobalHeader` + ModuleSwitcher + Search/Notice/Account | REWRITE SHELL | header 固定、Home 隐藏模块切换、模块页中央 active |
| Home 三星选择 | `/` | `#home-portal` | `/api/overview` | Platform | `/` | `TriModuleOrbit` + `OrbitContext` | REWRITE | 三星等权；仅中央可点击/Tab；拖拽、滚轮、键盘、120° snap 同步 |
| Module Local Navigation | 各模块页 | 无统一本地导航 | 无 | 各模块 | 原路由 | `.module-local-nav` | ADD | 248/72 折叠、localStorage 记忆、移动端横向导航 |
| Account List | `personal-wechat` | PersonalWeChat account picker | `/api/personal-wechat/accounts` | PersonalWeChat | 原路由 | PersonalWeChat 控制台 | KEEP + ENHANCE | 分组、短 ID、真实 Runtime / 微信状态、筛选 |
| QR Login | `personal-wechat` | 登录操作区 | PersonalWeChat login API | PersonalWeChat | 原路由 | Login State | KEEP | 登录、扫码确认、取消与加载状态 |
| Remote Desktop | `personal-wechat` | `#pwx-viewer` | Remote View / noVNC / Xpra | PersonalWeChat | 原路由 | Remote View 主舞台 | REFRAME | 画面占主列，同源 URL，可恢复且不管理 Runtime 生命周期 |
| Runtime / WeChat / Bridge / View | `personal-wechat` | `#pwx-status` | runtime / bridge / remoteView | PersonalWeChat | 原路由 | Four-State Rail | SPLIT | 四态独立首屏常驻；断画面不等于微信掉线 |
| VIEW / MANUAL / AGENT | `personal-wechat` | mode panel | PersonalWeChat mode API | PersonalWeChat | 原路由 | Segmented Mode Control | KEEP | 三态首屏可见；仅 MANUAL 且 UI lock 空闲时可交互 |
| Manual Send | `personal-wechat` | manual send panel | PersonalWeChat send API | PersonalWeChat | 原路由 | Manual Send Panel | KEEP | conversation / sender 回填与发送 ACK / 失败可见 |
| Agent Binding | 两微信模块 | binding panel | Agent / binding APIs | AgentCenter | 原路由 | Read/Bind Panel | KEEP OWNER | 两微信模块只绑定；Prompt/Model/Memory/Tools 只在 AgentCenter 编辑 |
| Group Reply Policy | `personal-wechat` | group policy control | policy API | PersonalWeChat | 原路由 | Group Policy Control | KEEP + TEST | 仅 @、全部群消息、禁用群回复 |
| Event Closure | `personal-wechat` | events/outbound panels | events / outbound APIs | PersonalWeChat | 原路由 | Recent Events | ENHANCE | conversation、sender、私聊/群聊、@、路由、ACK / 失败闭环 |
| Remote Reconnect | `personal-wechat` | RemoteWechatView | remoteView | PersonalWeChat | 原路由 | Recovery State | REWRITE | 加载/空/错/过期状态与唯一恢复 CTA |
| Polling | `personal-wechat` | light poll | read-only status APIs | PersonalWeChat | 原路由 | Staleness Indicator | KEEP READ-ONLY | 页面可见时轮询；最后更新时间、502/错误、过期明确呈现 |
| ClawBot Account / Binding | `clawbot` | account grid / binding panel | ClawBot APIs | ClawBot | 原路由 | ClawBot Module Canvas | KEEP | 添加、扫码、断开、删除、绑定 Agent 全部保留 |
| Agent Workspace | `agent-center` | list / workspace / inspector | Agent APIs | AgentCenter | 原路由 | AgentCenter Module Canvas | KEEP OWNER | Prompt、Model、Channel、Versions、Runtime 保留 |
| Global Search | 无 | 无 | 无新增 API | Platform | 全站 | Command Search | ADD | Ctrl/Cmd+K、Escape、筛选与模块跳转 |
| Responsive / Accessible | 全站 | 分散 | 无 | Platform | 全站 | Responsive Shell | ENHANCE | 390px 控件先于 Remote View；focus、skip link、aria-live |

## 运行时不变量

- route change、browser refresh、iframe remove、WebSocket close、`pagehide` 或 `visibilitychange` 不得调用 logout、stop Runtime、destroy Desktop 或删除账号。
- 浏览器仅 attach/detach Remote View，不拥有微信 Runtime 生命周期。
- Legacy noVNC 在迁移门禁完成前继续作为 transport fallback。
