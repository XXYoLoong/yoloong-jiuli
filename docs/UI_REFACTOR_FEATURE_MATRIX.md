# JiuLi UI 重构功能保留矩阵

本矩阵只映射本地《PersonalWeChat V2 重构 PDR》与当前代码，不采用远端文档作为需求来源。

| Feature | V2 入口 / Owner | Migration | 当前实现与验收点 |
|---|---|---|---|
| Persistent Global Header | `public/index.html` | REWRITE SHELL | Home 无 SideNav；ClawBot、PersonalWeChat、AgentCenter 平级且始终可达 |
| Account List | `ui-platform.js` / PersonalWeChat | KEEP + ENHANCE | 保留账号选择；按在线、等待登录、其他分组；显示短 ID 与 Runtime/微信真实状态；账号较多时可筛选 |
| QR Login | PersonalWeChat API | KEEP | 保留登录、扫码确认、取消登录与加载状态 |
| Remote Desktop | `RemoteWechatView` | REPLACE TRANSPORT | 同一组件渐进支持 Xpra、noVNC 与 mock；同源 URL；远程窗口是页面视觉核心 |
| Runtime / WeChat / Bridge / View 状态 | PersonalWeChat | SPLIT | 四态独立常驻首屏；远程画面断开不等于微信掉线 |
| VIEW / MANUAL / AGENT | PersonalWeChat mode API | KEEP | 首屏分段控制；只有 MANUAL 且 UI lock 空闲时 iframe 可交互 |
| Manual Send | PersonalWeChat send API | KEEP | MANUAL 模式显示发送表单；最近事件可回填 conversation / sender |
| Agent Binding | PersonalWeChat | KEEP | 首屏可见并绑定；Prompt、Model、Memory、Tools 编辑仍属于 AgentCenter |
| Group Reply Policy | PersonalWeChat | KEEP + TEST | 首屏可选仅 @、全部群消息、禁用群回复 |
| Event closure | PersonalWeChat | ENHANCE | 展示 conversation、sender、私聊/群聊、@、路由与出站执行/回执或失败 |
| Remote reconnect | `RemoteWechatView` | REWRITE | 连接异常时提供唯一恢复画面的 CTA；reconnect 不调用 Runtime / logout API |
| Runtime actions | Runtime API | SPLIT | 启动、重启、停止与画面恢复分离；重启/停止需要明确确认 |
| Polling | PersonalWeChat | KEEP READ-ONLY | 页面可见时 8 秒轻量读取；不反向管理 Runtime；展示最后更新时间与过期错误 |
| Empty / loading / error / stale | PersonalWeChat | ADD | 空账号、登录加载、接口错误、轮询过期均有内联状态 |
| Responsive / accessible | Global + PersonalWeChat | ENHANCE | 390px 控制区先于画面；四态 2×2；可见 focus；skip link；状态 `aria-live` |
| ClawBot | ClawBot | KEEP | 原入口、账号、绑定与 API 保留 |
| Agent editing | AgentCenter | KEEP OWNER | Prompt / Model / Channel / Versions 工作区保留，不混入 PersonalWeChat |

## 不变量

- route change、browser refresh、iframe remove、WebSocket close、`pagehide` 或 `visibilitychange` 不得调用 logout、stop Runtime、destroy Desktop 或删除账号。
- 浏览器是 attach/detach 客户端，不拥有微信 Runtime 生命周期。
- Legacy noVNC 在迁移门禁完成前继续作为 transport fallback。
