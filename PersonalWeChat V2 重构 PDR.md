# PersonalWeChat V2 可验证重构 PDR：Runtime 与 JiuLi 前端

## 执行摘要

本报告以 **2026-08-24** 为研究时点，将三类证据严格分开：

| 证据层级                    |        本报告可确认程度 | 内容                                                                                                                                  |
| ----------------------- | --------------: | ----------------------------------------------------------------------------------------------------------------------------------- |
| 用户于 2026-08-23 提供的服务器实测 | 高，但非本次独立 SSH 复测 | `47.121.183.23`、release `20260821105947`、进程、SQL、Profile、端口、当前 PersonalWeChat 模块结构                                                   |
| 本次外部独立研究                |               高 | Xpra/Xpra HTML5、AT-SPI、systemd 官方文档及 Xpra 官方项目近期 issue/release                                                                      |
| 当前私有仓库和服务器文件正文          |   **未获得独立读取权限** | 已检查可连接 GitHub，但未发现 `miaomiao-core/JiuLi` 私有仓库；从本研究环境对服务器 80/443 的只读探测亦未建立连接，因此不能伪称已于 2026-08-24 SSH 打开 `server.mjs/platform.db` 等文件 |

因此，本报告中的“当前实现”以你提供的 **2026-08-23 实测快照**作为基线；凡涉及尚未实际打开的文件内容、Linux 发行版、Xpra 是否已经安装、微信实际 `HOME/XDG` 数据目录、AT-SPI Accessible Tree、现有 systemd unit 名称等，统一标记为 **“未指定/需现场确认”**，并给出现场验证命令。实施前必须先完成本文的 **Phase 0 Evidence Freeze**，把这些假设变成归档证据。

研究后的最终结论不是简单的“把 noVNC 换成 Xpra”。真正需要同时完成四项重构：

**第一，微信 Runtime 必须脱离浏览器和 `miaomiao-core` 生命周期。** Xpra 官方明确把“远端应用/桌面可以断开客户端后继续运行，再重新连接而不丢状态”作为核心能力；HTML5 客户端的 `reconnect` 默认开启，`exit_with_client` 默认关闭，这正好符合“浏览器只是 attach/detach”的产品需求。citeturn13search1turn13search3

**第二，每账号 Runtime 应由 systemd 托管，而不是 Node 进程直接养 Xvfb/x11vnc/微信。** 对长期运行服务，systemd 文档推荐 `Restart=on-failure`；运行时目录应由 `RuntimeDirectory=` 管理，而不是依赖登录会话中可能在最后一次 logout 后被删除的 `/run/user/$UID`。citeturn15search12turn14search0

**第三，当前“每 2 秒 Shell → Python → AT-SPI 扫描”不应继续作为主监听架构。** AT-SPI 官方提供长期 `EventListener` 来接收 UI/内容变化事件，包括窗口、属性、文本/对象结构等事件；因此应重构为长期运行的 `WechatBridge`，以 AT-SPI 事件作为唤醒信号，辅以 D-Bus Notification 和低频 reconciliation，而不是反复 spawn Python。citeturn17search3turn17search5

**第四，SQL 不能继续同时承担“历史镜像”和“运行事实”而缺少明确所有权。** 在你当前 `MIAOMIAO_SQL_PRIMARY=true` 的前提下，V2 应让 SQLite 保存 **配置与 desired state**，systemd/Bridge 提供 **observed state**；`online` 只能是计算结果，不再是可长期失真的独立事实。尤其不能为了修复当前孤儿行，简单做“内存没有的 SQL 全删”，否则当前这类内存错误反而可能永久删除合法账号。

对 Xpra 本身也不能理想化。2026 年官方项目仍有实际 bug 报告，包括 6.4.3 长时间运行内存增长，以及旧版本 HTML5/proxy 兼容问题；而 6.5.1 修复了文件传输相关安全问题，官方截至 2026-07-27 的最新正式版本为 6.5.2。故本 PDR 要求：**先单账号 canary、固定 server/html5 版本、关闭无需的文件传输/打印/通知等功能、做 24h/72h soak，再批量迁移**，而不是当天全量替换。citeturn18search0turn18search3turn18search6turn13search5

最终目标架构如下：

```mermaid
flowchart TB
    WEB["Browser / JiuLi UI<br/>临时 Attach / Detach"]
    CORE["miaomiao-core :3100<br/>API / Auth / AgentRouter"]
    GW["RemoteWechatView Gateway<br/>HTTP + WebSocket Proxy"]
    SD["systemd<br/>per-account Runtime"]
    XPRA["Xpra Desktop<br/>persistent X11 session"]
    WX["/opt/wechat/wechat<br/>persistent profile"]
    BR["WechatBridge<br/>long-running"]
    ATSPI["AT-SPI Event + UI Tree"]
    DBUS["D-Bus Notification"]
    Q["Per-account Command Queue"]
    DB["platform.db<br/>desired/configuration state"]

    WEB -->|"打开远程窗口"| CORE
    CORE --> GW
    GW -->|"attach"| XPRA

    SD --> XPRA
    XPRA --> WX
    SD --> BR

    WX <--> ATSPI
    ATSPI --> BR
    DBUS --> BR

    BR -->|"MessageEvent"| CORE
    CORE -->|"Agent reply / manual send"| Q
    Q --> BR
    BR -->|"AT-SPI Action/Text<br/>fallback input"| WX

    CORE <--> DB

    WEB -. "关闭/刷新/断网<br/>仅 detach" .-> GW
```

**最关键的验收不再是“网页能看到微信”，而是：**

> 浏览器关闭、浏览器刷新、远程 WebSocket 中断、`miaomiao-core` 重启、Agent 重启，都不得改变微信 Runtime PID、Profile 或认证状态；只有明确的 `STOP/LOGOUT/DELETE` 或服务器/微信自身异常才可以结束相应生命周期。

## 证据基线与关键结论

以下“当前”数据来自你提供的 2026-08-23 实测。开始 Codex 改动前，应由服务器现场重新执行命令确认；若输出不同，以 2026-08-24 现场结果覆盖本表。

**当前服务器基线**

| 对象 | 2026-08-23 实测基线 | V2 开工前验证命令 | 若环境未变化的预期 |
|---|---|---|---|
| Release | `/opt/yoloong/miaomiao/core/current → releases/20260821105947` | `readlink -f /opt/yoloong/miaomiao/core/current` | `.../20260821105947` |
| Core | Node `src/server.mjs`, `127.0.0.1:3100` | `ps -ef \| grep '[s]rc/server.mjs'; ss -ltnp \| grep ':3100'` | 1 个 core；监听 loopback 3100 |
| Runtime mode | `PERSONAL_WECHAT_MODE=native` | `grep '^PERSONAL_WECHAT_' /etc/miaomiao-core/core.env` | 当前五个 shell/script 配置 |
| SQL mode | `MIAOMIAO_SQL_PRIMARY=true` | `grep '^MIAOMIAO_SQL_PRIMARY' /etc/miaomiao-core/core.env` | `true` |
| WeChat | `/opt/wechat/wechat` | `stat /opt/wechat/wechat; sha256sum /opt/wechat/wechat` | 文件存在；hash 现场记录 |
| Profiles | 56 个子目录 | `find /var/lib/miaomiao-core/personal-wechat/profiles -mindepth 1 -maxdepth 1 -type d \| wc -l` | 若未变化约 `56` |
| API | accounts=0 | `curl -fsS 'http://127.0.0.1:3100/api/channels/personal-wechat?light=1'` | 若未变化 `accounts:[]` |
| SQL accounts | 32 | `sqlite3 .../platform.db 'select count(*) from wechat_personal_accounts;'` | 若未变化 `32` |
| Desktop rows | 54；running 0 | 对实际字段执行 `PRAGMA table_info` 后再查询 | 若未变化 `54 / 0 running` |
| VNC | 5914/5952 未监听 | `ss -ltnp \| grep -E ':5914|:5952' || true` | 空 |
| Desktop processes | 无有效微信/x11vnc，另有历史 Xvfb | `pgrep -af 'Xvfb|x11vnc|/opt/wechat/wechat'` | 与现场状态一致 |
| collector | 历史大量残留 | `pgrep -af dbus_notify_collector.py; ps -eo stat,ppid,pid,cmd \| grep dbus_notify_collector` | 应确认到底是 Zombie 还是活的 orphan |

**必须注意一个术语修正：** 如果 `ps` 的 `STAT` 真的是 `Z`，Zombie 进程本身不能通过 `kill` 被“杀掉”，需要其父进程正确 `wait()`/退出；如果只是脱离生命周期的活进程，则可以正常终止。因此“38 个僵尸 collector”必须现场区分，不允许 Codex 直接写 `pkill` 当成完整解决方案。

建议 Phase 0 直接生成下面的审计包：

```bash
sudo -u miaomiao bash <<'EOF'
set -euo pipefail

REL=/opt/yoloong/miaomiao/core/releases/20260821105947
DATA=/var/lib/miaomiao-core
OUT=/tmp/pwx-audit-$(date +%Y%m%d-%H%M%S)

mkdir -p "$OUT"

{
  date -Is
  uname -a
  cat /etc/os-release
  node --version
  python3 --version
  systemctl --version | head -n 1
} > "$OUT/system.txt"

readlink -f /opt/yoloong/miaomiao/core/current > "$OUT/current-release.txt"
ps -eo user,pid,ppid,stat,lstart,cmd > "$OUT/ps.txt"
ss -ltnp > "$OUT/ss-tcp.txt" 2>&1 || true
ss -lxnp > "$OUT/ss-unix.txt" 2>&1 || true

grep -E '^(PERSONAL_WECHAT|MIAOMIAO_SQL)' \
  /etc/miaomiao-core/core.env \
  > "$OUT/core-env-selected.txt" 2>/dev/null || true

find "$REL" -type f \
  \( -name 'server.mjs' \
  -o -name 'service.mjs' \
  -o -name 'desktop-resources.mjs' \
  -o -name 'vnc-websocket-proxy.mjs' \
  -o -name 'wechat-observe.sh' \
  -o -name 'wechat-send.sh' \
  -o -name 'dbus_notify_collector.py' \
  -o -name 'event_bridge.py' \
  -o -name 'send_message.py' \) \
  -print > "$OUT/key-files.txt"

while read -r f; do
  sha256sum "$f"
done < "$OUT/key-files.txt" > "$OUT/key-files.sha256"

sqlite3 "$DATA/platform.db" '.tables' > "$OUT/db-tables.txt"
sqlite3 "$DATA/platform.db" '.schema' > "$OUT/db-schema.sql"
sqlite3 "$DATA/platform.db" \
  'PRAGMA integrity_check;' > "$OUT/db-integrity.txt"

printf '%s\n' "$OUT"
EOF
```

**预期：**

```text
/tmp/pwx-audit-20260824-xxxxxx
```

且：

```bash
cat /tmp/pwx-audit-*/db-integrity.txt
```

必须输出：

```text
ok
```

否则 **禁止先做 Runtime 重构，先处理数据库完整性问题。**

针对源码，Phase 0 必须真正打开而不是只看文件名：

```bash
REL=/opt/yoloong/miaomiao/core/releases/20260821105947

rg -n \
  'PERSONAL_WECHAT_MODE|NativeDesktopRunner|DesktopInstanceManager|WechatObserver|WechatExecutor|PersonalWechatWorkerManager|reconcileAccounts|abandonLogin|syncStateToSql|vnc/ws|x11vnc|Xvfb|dbus_notify_collector' \
  "$REL/src" "$REL/public" "$REL/scripts" 2>/dev/null
```

**以下文件的精确目录目前未全部指定，因此必须以上述 `find/rg` 结果为准：**

| 文件 | 当前已知 | 状态 |
|---|---|---|
| `src/server.mjs` | 已指定 | 需现场读取正文 |
| `src/api/personal-wechat.mjs` | 已指定 | 需现场读取正文 |
| `service.mjs` | 类名已知，精确目录未给 | **未指定/需现场确认** |
| `desktop-resources.mjs` | 文件名已知 | **精确目录未指定/需现场确认** |
| `vnc-websocket-proxy.mjs` | 文件名已知 | **精确目录未指定/需现场确认** |
| `wechat-observe.sh` | env 指向它 | **精确绝对路径需现场确认** |
| `wechat-send.sh` | env 指向它 | **精确绝对路径需现场确认** |
| `dbus_notify_collector.py` | 已知存在 | **精确路径与调用方式需现场确认** |
| `event_bridge.py` | 已知由 observe 链使用 | **精确路径需现场确认** |
| `send_message.py` | 已知由 send 链使用 | **精确路径需现场确认** |

**SQL 也必须先确认字段，禁止凭之前的逻辑报告写 migration：**

```bash
DB=/var/lib/miaomiao-core/platform.db

for t in \
  wechat_personal_accounts \
  desktop_instances \
  observer_events \
  conversation_agent_bindings
do
  echo "==== $t ===="
  sqlite3 -header -column "$DB" "PRAGMA table_info($t);"
done
```

还要检查数据库约束、索引、触发器：

```bash
sqlite3 "$DB" \
"SELECT type,name,tbl_name,sql
 FROM sqlite_master
 WHERE tbl_name IN (
   'wechat_personal_accounts',
   'desktop_instances',
   'observer_events',
   'conversation_agent_bindings'
 )
 ORDER BY type,name;"
```

这里有一个非常重要的 PDR 修正：**不要简单把 `syncStateToSql()` 改成“内存没有就 DELETE SQL”。** 你当前问题恰恰已经证明内存可能错误地清成 0；如果 SQL-primary 模式下让 volatile memory 反向决定删除 SQL，那么原本只是“显示不一致”会升级为永久数据丢失。最终规则应是：

```text
CREATE / UPDATE ACCOUNT
        ↓
显式 SQL transaction
        ↓
memory cache 更新

DELETE ACCOUNT
        ↓
显式 DELETE / soft-delete SQL transaction
        ↓
memory cache 更新

reconcile runtime
        ↓
绝不能隐式删除账号配置
```

`platform.json` 应从 SQL 导出/镜像，不再参与“谁是事实源”的竞争。

**当前实现与最终建议的对照如下：**

| 组件 | 当前生命周期 / 启动 | V2 生命周期 / 启动 | 主要监控点 | 验证命令 | 当前典型失败模式 | V2 恢复动作 |
|---|---|---|---|---|---|---|
| 桌面 | Core → Xvfb | systemd → Xpra Desktop | unit、display、RSS | `systemctl status personal-wechat-desktop@$ID`; `xpra list` | Xvfb 残留、桌面与 DB 脱节 | systemd 单账号重启 |
| Remote View | x11vnc + Core WS proxy + noVNC | Xpra HTML5 + JiuLi Gateway | Xpra port/socket、WS | `ss -ltnp`; browser reconnect test | 黑屏、VNC 断开、Viewer 与 Runtime 耦合 | 重新 attach；不重启微信 |
| WeChat | Core 子生命周期 | Xpra session 中的 persistent child，由 systemd Runtime 托管 | PID/cgroup、login state | `systemd-cgls`; `pgrep` | Core 重启/desktop 丢失导致客户端丢失 | systemd 恢复 Runtime，复用 Profile |
| Observe | 每 2s shell/Python | 长驻 `WechatBridge` | heartbeat、event lag | `journalctl -u ...bridge...`; health API | spawn 重叠、遗漏、collector orphan | bridge 自动重启；低频 reconcile |
| D-Bus collector | 临时/多实例 | Bridge 内单 listener | listener count | `pgrep -af ...` | 残留进程 | 单 unit/cgroup 清理 |
| Send | shell → Python 一次性 | Bridge per-account queue | queue depth、send ACK | API + event log | 焦点竞争、错聊、blind sleep | retry/state-machine；失败不换会话 |
| 数据 | memory + SQL + JSON 有漂移 | SQL config/desired state + Runtime observed state | DB integrity、heartbeat TTL | `sqlite3`, status API | false online / orphan rows | reconciliation，不隐式删账号 |
| 日志 | 脚本/Profile 分散 | journald + profile app log | unit、account、error level | `journalctl -u 'personal-wechat-*'` | 难关联 parent/child | 按 unit/account 查询 |
| 浏览器关闭 | 存在生命周期耦合风险 | 纯 detach | remote_view_state | Playwright/手工关闭 | 可能带走 desktop | 无动作，微信 PID 不变 |

Xpra 的官方定位正是支持远程 X11 应用/桌面的持续会话和重新连接；Desktop Mode 是完整桌面窗口，内部默认使用 Xvfb backend，也可以运行轻量窗口管理器。这使它比“自己拼 Xvfb + x11vnc + noVNC 生命周期”更符合当前产品需求，但不是“零风险替换”。citeturn13search1turn13search4

浏览器侧，官方 HTML5 client 可由 Xpra server 自身提供；`reconnect=yes` 默认自动重连，而 `exit_with_client=no` 默认不会因为客户端断开而结束新会话。因此 PDR 必须显式保持这两个语义，尤其**禁止启用会把 client disconnect 转成 server exit 的选项**。citeturn13search0turn13search3

另外，不建议 V2 第一版再叠一层 Xpra Proxy Server。官方项目历史上有 HTML5 经 proxy 无法连接、而直接连接 session 正常的实际 bug；2026 年仍有 proxy 找不到 session 的公开 issue。这里的工程推断是：**先采用“每账号 Xpra 仅绑定 loopback + 现有 JiuLi/Nginx/Core 做鉴权代理”的最短链路，等稳定后再判断是否需要 Xpra Proxy。** citeturn13search5turn16search17

## Runtime 最终修改 PDR

**目标状态**

每个账号拥有一个独立的服务器 Runtime：

```text
pwx_xxx
│
├── persistent profile        /var/lib/miaomiao-core/...
├── personal-wechat-desktop@pwx_xxx.service
│      └── Xpra Desktop
│            ├── X11 display
│            └── /opt/wechat/wechat
│
├── personal-wechat-bridge@pwx_xxx.service
│      ├── AT-SPI EventListener
│      ├── DBus Notification listener
│      ├── message parser
│      ├── deduplicator
│      └── send queue / executor
│
└── miaomiao-core
       ├── RuntimeController
       ├── BridgeClient
       ├── ReplyPolicy
       ├── AgentRouter
       └── RemoteViewGateway
```

生命周期应表现为：

```mermaid
sequenceDiagram
    participant SD as systemd
    participant XD as Xpra Desktop
    participant WX as Linux WeChat
    participant BR as WechatBridge
    participant C as miaomiao-core
    participant B as Browser

    SD->>XD: start personal-wechat-desktop@pwx_X
    XD->>WX: 启动固定 Profile 的微信
    SD->>BR: start bridge
    BR->>WX: 建立 AT-SPI / D-Bus 监听

    B->>C: GET Remote View
    C->>XD: 代理 HTML5 HTTP / WebSocket
    XD-->>B: 显示现有 Desktop

    B--xC: Browser close / network drop
    Note over XD,WX,BR: Runtime 继续运行，不执行 Stop

    C--xC: miaomiao-core restart
    Note over XD,WX,BR: Runtime 仍继续运行

    BR->>C: MessageEvent
    C->>C: ReplyPolicy → AgentRouter
    C->>BR: SEND(conversation,text)
    BR->>WX: Serialized AT-SPI action
    BR-->>C: Send ACK
```

**systemd 采用 system service，不采用“必须依赖交互登录”的临时 user session。** systemd 官方说明 `/run/user/$UID` 与登录生命周期绑定，在最后一个用户 session 退出后会删除；因此 Runtime 的共享 socket、session metadata 应放到 system unit 的 `RuntimeDirectory=`，例如 `/run/personal-wechat-pwx_xxx/`。citeturn14search0turn15search4

第一版 systemd 模板建议如下。它是最终结构的**可执行模板**，但 `runtime-desktop.sh` 中 DBus/AT-SPI 环境建立方式必须先从现有 `wechat-launch.sh` 提取，不能凭空重写。

```ini
# /etc/systemd/system/personal-wechat-desktop@.service
[Unit]
Description=JiuLi PersonalWeChat Desktop %i
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=300
StartLimitBurst=10

[Service]
Type=simple
User=miaomiao
Group=miaomiao
EnvironmentFile=/etc/miaomiao-core/core.env

RuntimeDirectory=personal-wechat-%i
RuntimeDirectoryMode=0700

ExecStart=/opt/yoloong/miaomiao/core/current/scripts/personal-wechat/runtime-desktop.sh %i

Restart=on-failure
RestartSec=2s
TimeoutStartSec=60s
TimeoutStopSec=30s
KillMode=control-group

NoNewPrivileges=true
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

systemd 将 `Restart=on-failure` 明确推荐给长期运行服务；同时启动重试仍受 `StartLimitIntervalSec/StartLimitBurst` 约束，因此不会发生无限高速 crash loop。citeturn15search12

Bridge：

```ini
# /etc/systemd/system/personal-wechat-bridge@.service
[Unit]
Description=JiuLi PersonalWeChat Bridge %i
Requires=personal-wechat-desktop@%i.service
After=personal-wechat-desktop@%i.service
PartOf=personal-wechat-desktop@%i.service

[Service]
Type=simple
User=miaomiao
Group=miaomiao

RuntimeDirectory=personal-wechat-%i
RuntimeDirectoryPreserve=restart
RuntimeDirectoryMode=0700

ExecStartPre=/opt/yoloong/miaomiao/core/current/scripts/personal-wechat/wait-session-env.sh %i
ExecStart=/usr/bin/python3 /opt/yoloong/miaomiao/core/current/personal-wechat/bridge.py \
  --account-id %i \
  --session-env /run/personal-wechat-%i/session.env

Restart=on-failure
RestartSec=2s
TimeoutStopSec=15s
KillMode=control-group

NoNewPrivileges=true
StandardOutput=journal
StandardError=journal
```

验证 unit 文件本身：

```bash
sudo systemd-analyze verify \
  /etc/systemd/system/personal-wechat-desktop@.service \
  /etc/systemd/system/personal-wechat-bridge@.service
```

**预期：无 error。** Warning 必须逐条确认后才能上线。

再执行：

```bash
sudo systemctl daemon-reload
sudo systemctl start personal-wechat-desktop@pwx_TEST.service
sudo systemctl start personal-wechat-bridge@pwx_TEST.service

systemctl is-active personal-wechat-desktop@pwx_TEST.service
systemctl is-active personal-wechat-bridge@pwx_TEST.service
```

预期：

```text
active
active
```

不要在第一版把现有 Profile 强行迁移到 systemd `StateDirectory=`。虽然 systemd 可以管理 State/Cache/Logs 目录，但当前 Profile 已存在 `/var/lib/miaomiao-core/personal-wechat/...`，移动它会扩大风险面；V2 初次切换应保留原数据目录，仅使用 `RuntimeDirectory=` 存放临时 socket、`session.env`、lock 和 pid/heartbeat。citeturn15search4

**Xpra 的版本和安装必须先判定 OS。**

当前服务器发行版：**未指定/需现场确认**。

```bash
cat /etc/os-release
uname -m
command -v xpra || true
xpra --version 2>/dev/null || true
apt-cache policy xpra xpra-html5 2>/dev/null || true
rpm -qa | grep -E '^xpra' 2>/dev/null || true
```

截至 2026-08-24，Xpra 官方 Releases 将 `6.5.2` 标为 latest，发布日期 2026-07-27；官方同时提供 5.1.x LTS 和 6.x stable。版本低于 `6.5.1` 或 `5.1.6 LTS` 存在官方披露的文件传输相关漏洞，因此不应新部署 6.4.x 或更早的不安全版本。citeturn18search0turn18search3turn18search4

建议决策规则：

```text
若服务器 OS/依赖正式支持 Xpra 6.5.2：
    Pilot 固定 6.5.2 server + 同源 xpra-html5
否则：
    固定当前官方支持的 >=5.1.6 LTS 安全版本
绝不：
    apt upgrade 后让 Xpra 自动跨版本漂移
    server/html5 两端独立随意升级
```

Xpra 官方曾出现特定 server/html5 版本组合的认证/刷新兼容问题，因此**配套版本 pin + staging 验证**是必要工程控制，而不是可选优化。citeturn13search10turn16search16

第一版不公开监听 Xpra：

```text
127.0.0.1:62xx
```

而不是：

```text
0.0.0.0:62xx
```

Xpra 官方 HTML5 支持 server 自带 Web client，且可以通过 TCP 端口提供浏览器访问；Xpra 的 server 网络层支持 HTTP/WebSocket 等传输。因此公网只暴露 JiuLi 已有 HTTPS/WSS 入口，Xpra loopback 不直接暴露。citeturn13search0turn13search1

建议在迁移期使用新的资源范围，避免与现有 `:100–:179 / 5910–5989` 撞车：

```text
Legacy display     :100–:179
V2 display proposal:200–:279

Legacy VNC         5910–5989
V2 Xpra loopback   6200–6279
```

这两个 V2 范围是**本 PDR 建议，不是当前事实**。上线前必须：

```bash
ss -ltn | awk '{print $4}' | grep -E ':(62[0-7][0-9])$' || true
ls -l /tmp/.X11-unix/ 2>/dev/null || true
```

如果有占用，重新选区间。

`desktop-resources.mjs` 不应删除，而应从：

```text
displayId + vncPort allocator
```

重构为：

```text
displayId + remoteTransport + remotePort allocator
```

迁移期同时支持：

```js
{
  transport: "novnc",
  displayId: 104,
  port: 5914
}
```

和：

```js
{
  transport: "xpra",
  displayId: 204,
  port: 6204
}
```

`runtime-desktop.sh` 的关键原则：

```bash
#!/usr/bin/env bash
set -euo pipefail
umask 077

ACCOUNT_ID="${1:?account id required}"
RUNTIME_DIR="/run/personal-wechat-${ACCOUNT_ID}"

# 这里不得猜 Profile。
# 必须由 DB / 现有 Account metadata 解析出真实 profile。
PROFILE="$(
  /opt/yoloong/miaomiao/core/current/bin/pwx-runtime-config \
    "$ACCOUNT_ID" profile
)"
DISPLAY_ID="$(
  /opt/yoloong/miaomiao/core/current/bin/pwx-runtime-config \
    "$ACCOUNT_ID" display
)"
XPRA_PORT="$(
  /opt/yoloong/miaomiao/core/current/bin/pwx-runtime-config \
    "$ACCOUNT_ID" port
)"

test -d "$PROFILE"

# 防止同一微信 Profile 被 legacy 和 V2 同时打开
exec 9>"$PROFILE/.jiuli-runtime.lock"
flock -n 9 || {
  echo "profile already in use: $PROFILE" >&2
  exit 75
}

# 必须复用现有 wechat-launch.sh 中已经验证过的
# DBUS_SESSION_BUS_ADDRESS / AT_SPI_BUS_ADDRESS 初始化逻辑。
source /opt/yoloong/miaomiao/core/current/scripts/personal-wechat/session-bootstrap.sh

cat >"${RUNTIME_DIR}/session.env" <<EOF
DISPLAY=:${DISPLAY_ID}
DBUS_SESSION_BUS_ADDRESS=${DBUS_SESSION_BUS_ADDRESS}
AT_SPI_BUS_ADDRESS=${AT_SPI_BUS_ADDRESS:-}
PROFILE=${PROFILE}
EOF
chmod 600 "${RUNTIME_DIR}/session.env"

# 具体参数必须先通过 xpra start-desktop --help 校验。
exec xpra start-desktop ":${DISPLAY_ID}" \
  --daemon=no \
  --bind-tcp="127.0.0.1:${XPRA_PORT}" \
  --html=on \
  --resize-display=1280x800 \
  --notifications=no \
  --printing=no \
  --webcam=no \
  --start-child="/opt/yoloong/miaomiao/core/current/scripts/personal-wechat/wechat-inner-launch.sh ${PROFILE}"
```

**不要加 `--exit-with-children`。** Xpra Desktop 官方文档明确说，这一选项是用于“当窗口管理器/child 退出时让 session 一起退出”的；而本项目的需求恰好是让 Remote Session 成为更稳定的容器，不应把一个非关键 child 的退出自动扩大成整个 session 的销毁。citeturn13search4

`--notifications=no` 也不是纯粹为了省资源：Xpra 6.4.3 在 2026 年有 notifications 导致崩溃的真实项目 issue。即使 6.5.2 可能已修复，本项目并不依赖 Xpra 转发 Linux desktop notification，因此关闭它能减少功能面和风险面。citeturn16search2

类似地，PersonalWeChat 不需要 Xpra 文件上传/打印时，应关闭 file transfer / printing 等能力。尤其 Xpra 官方 2026-07 的安全修复直接涉及文件下载与 printing 行为。实际 flag 名以安装版本的：

```bash
xpra start-desktop --help | grep -E \
  'file-transfer|printing|notifications|webcam|speaker|microphone|html|bind'
```

为准，不允许 Codex 根据网上旧版本参数直接写死。citeturn18search3

**Profile 的真实 WeChat 数据目录当前仍是未验证项。** `/var/lib/miaomiao-core/personal-wechat/profiles/` 是你当前应用 Profile 容器，但 `/opt/wechat/wechat` 最终把认证数据写到哪个 `HOME/XDG_CONFIG_HOME/XDG_DATA_HOME`，本报告没有官方微信资料可证明。上线前必须检查当前 launch：

```bash
grep -RInE \
  'HOME=|XDG_CONFIG_HOME|XDG_DATA_HOME|XDG_CACHE_HOME|--user-data|PROFILE|wechat' \
  /opt/yoloong/miaomiao/core/releases/20260821105947 \
  /etc/miaomiao-core/core.env
```

必要时对一个**测试账号**观察进程环境：

```bash
PID="$(pgrep -n -f '/opt/wechat/wechat')"

sudo tr '\0' '\n' <"/proc/$PID/environ" \
  | grep -E '^(HOME|XDG_|DISPLAY|DBUS_|AT_SPI)'
```

并记录微信打开的数据文件：

```bash
sudo lsof -p "$PID" \
  | grep -E '/var/lib/miaomiao-core|wechat|xwechat' \
  > /tmp/wechat-open-files.txt
```

只有确认这些路径后，才能正式定义“扫码后 Profile 永久复用”。

**WechatBridge**

新 Bridge 不是另一个每秒 polling script，而是一个进程从启动到停止持续存在。

AT-SPI 官方 `EventListener` 就是用于接收应用 UI/content 改变通知；可注册对象属性、窗口、focus 等事件。AT-SPI Text 接口可以读取 GUI 暴露的文本。citeturn17search3turn17search5turn17search1

但不能因此假定“微信一定会对每条群消息发 `text-changed`”。这一点**必须现场探测**。建议第一版增加：

```text
personal-wechat/atspi_probe.py
```

探测事件：

```python
EVENT_TYPES = [
    "window:create",
    "window:activate",
    "window:deactivate",
    "object:property-change",
    "object:property-change:accessible-name",
    "object:children-changed",
    "object:text-changed",
    "object:selection-changed",
    "object:active-descendant-changed",
    "focus:",
]
```

AT-SPI/ATK 官方接口确实存在对象子节点变化、文本变化、窗口/属性变化等事件，但“Linux 微信实际发哪些”是产品事实，必须由 probe 得出。citeturn13search6turn17search5turn17search7

建议不是“纯事件化”，而是：

```text
AT-SPI event
      │
      ├── debounce 50–200ms
      ▼
targeted UI scan
      │
      ▼
MessageEvent

D-Bus notification
      │
      └── wake/hint ──────────┘

每 10–30 秒
low-frequency reconciliation
      │
      └── 防止遗漏事件
```

这里 10–30 秒是工程建议值，不是 AT-SPI 官方要求；最终频率以 CPU 与漏报 soak test 调整。

Bridge 输出统一：

```json
{
  "event_id": "evt_...",
  "account_id": "pwx_...",
  "conversation_id": "conv_...",
  "conversation_type": "group",
  "conversation_name": "九璃测试群",
  "sender_id": null,
  "sender_name": "张三",
  "content": "@九璃 PWX-G-0002 回复测试",
  "message_type": "text",
  "timestamp": "2026-08-24T10:00:00+08:00",
  "mentioned_me": true,
  "source": ["atspi", "dbus"],
  "fingerprint": "sha256:..."
}
```

`sender_id` 如果 Linux 微信 UI 根本不暴露稳定 ID，就必须允许 `null`，不能拿 `sender_name` 伪造 ID。

**发送器必须和 Observer 共用同一个 Bridge UI ownership。**

每账号：

```text
Manual API
Agent Reply
System Action
        │
        ▼
AccountCommandQueue
        │
       FIFO
        ▼
Conversation State Machine
        │
        ├── locate
        ├── verify target
        ├── focus
        ├── input
        ├── send
        └── verify
```

优先使用 WeChat Accessible Tree 暴露的 `Action`/文本接口；AT-SPI 官方甚至明确建议，大多数客户端在想要生成鼠标事件时应优先考虑 `AccessibleAction`，而不是直接合成鼠标点击。citeturn17search0

因此 `send_message.py` 现有“坐标/键盘”能力不应当天删除，而应作为 fallback：

```text
Action / EditableText available
    → semantic AT-SPI operation

not available
    → current keyboard/mouse mechanism

两者都必须：
    verify target conversation before send
    verify result after send
```

只有当 V2 send 连续测试达标后，才退役：

```text
wechat-send.sh
send_message.py
```

**Core 代码修改矩阵**

| 现有文件/模块 | V2 动作 | 具体修改 | 退役时机 |
|---|---|---|---|
| `server.mjs` | REFACTOR | 增加 V2 feature flag；V2 模式不再创建 `NativeDesktopRunner` | V2 稳定后 legacy 分支可删 |
| `PersonalWechatService/service.mjs` | REFACTOR | 生命周期调用改为 `RuntimeController`；viewer 获取不得 start/stop runtime | 永久保留 |
| `DesktopInstanceManager` | REFACTOR | 从进程 owner 改为 runtime registry/resource manager | 永久保留或更名 |
| `desktop-resources.mjs` | REFACTOR | 支持 `transport=xpra` + new port range | 永久保留 |
| `vnc-websocket-proxy.mjs` | KEEP LEGACY | 不直接破坏；新增 Xpra gateway | canary 结束后删 |
| `WechatObserver` | ADAPTER → REPLACE | shadow 阶段同时消费 Bridge event；最后由 BridgeClient 替代 | V2 receive 稳定后 |
| `wechat-observe.sh` | KEEP LEGACY | 仅 rollback | soak 后删正式调用 |
| `dbus_notify_collector.py` | MERGE | 逻辑合入 Bridge 单实例 | soak 后删独立 spawn |
| `WechatExecutor` | ADAPTER | 调 Bridge `SEND` | 永久可保留 facade |
| `wechat-send.sh` | KEEP LEGACY | rollback | send soak 后删 |
| `PersonalWechatWorkerManager` | KEEP | 继续 ReplyPolicy → AgentRouter，不碰 GUI | 不退役 |
| `platform.db` | MIGRATE | 新增 desired/runtime state；现有表兼容 | 永久 |
| `platform.json` | DOWNGRADE | SQL 导出的兼容镜像 | 后续另版本决定是否删除 |

**Core 到 systemd 的权限不能用 `sudo ALL`。**

`miaomiao-core` 当前以 `miaomiao` 用户运行，因此启动 system systemd unit 需要明确权限。不要写：

```text
miaomiao ALL=(ALL) NOPASSWD: ALL
```

建议建立 root-owned、只接受固定 action 和严格 `pwx_*` ID 的 helper：

```bash
/usr/local/sbin/jiuli-pwx-runtime-ctl start pwx_xxx
/usr/local/sbin/jiuli-pwx-runtime-ctl stop pwx_xxx
/usr/local/sbin/jiuli-pwx-runtime-ctl restart pwx_xxx
```

伪代码：

```bash
#!/usr/bin/env bash
set -euo pipefail

ACTION="${1:-}"
ACCOUNT="${2:-}"

[[ "$ACTION" =~ ^(start|stop|restart)$ ]] || exit 64
[[ "$ACCOUNT" =~ ^pwx_[A-Za-z0-9-]+$ ]] || exit 64

exec /bin/systemctl "$ACTION" \
  "personal-wechat-desktop@${ACCOUNT}.service" \
  "personal-wechat-bridge@${ACCOUNT}.service"
```

然后 sudoers 只授权 helper 本身：

```text
miaomiao ALL=(root) NOPASSWD: /usr/local/sbin/jiuli-pwx-runtime-ctl
```

helper 必须：

```bash
sudo chown root:root /usr/local/sbin/jiuli-pwx-runtime-ctl
sudo chmod 0755 /usr/local/sbin/jiuli-pwx-runtime-ctl
sudo visudo -cf /etc/sudoers.d/jiuli-pwx-runtime
```

**数据库最终模型**

在没有看到现有字段前，不直接改 `wechat_personal_accounts` 大量列，优先 additive migration：

```sql
CREATE TABLE IF NOT EXISTS wechat_personal_runtime_state (
    account_id          TEXT PRIMARY KEY,
    desired_state       TEXT NOT NULL DEFAULT 'stopped',
    runtime_state       TEXT NOT NULL DEFAULT 'unknown',
    wechat_state        TEXT NOT NULL DEFAULT 'unknown',
    bridge_state        TEXT NOT NULL DEFAULT 'unknown',
    remote_view_state   TEXT NOT NULL DEFAULT 'detached',
    display_id          INTEGER,
    remote_transport    TEXT,
    remote_port         INTEGER,
    last_heartbeat_at   TEXT,
    last_error          TEXT,
    runtime_generation  INTEGER NOT NULL DEFAULT 0,
    updated_at          TEXT NOT NULL,
    FOREIGN KEY(account_id)
      REFERENCES wechat_personal_accounts(id)
      ON DELETE CASCADE
);
```

正式执行前先验证：

```bash
sqlite3 "$DB" 'PRAGMA foreign_keys;'
sqlite3 "$DB" 'PRAGMA table_info(wechat_personal_accounts);'
```

若父键不叫 `id`，migration 必须跟真实 schema 调整。

最终：

```text
desired_state
    = 数据库持久配置

runtime_state
    = systemd 实际状态

wechat_state
    = Bridge UI/login probe 实际状态

bridge_state
    = heartbeat

remote_view_state
    = Browser attach 状态

online
    = 派生兼容字段
```

建议定义：

```js
online =
  runtime_state === "running" &&
  wechat_state === "authenticated" &&
  bridge_state === "healthy";
```

`remote_view_state` **不参与 online 计算**。

运行日志则以 journald 为系统级主线。journald 可配置持久存储于 `/var/log/journal`；生产部署前必须先确认当前服务器是否启用 persistent storage。citeturn14search1

```bash
grep -R '^[[:space:]]*Storage=' \
  /etc/systemd/journald.conf \
  /etc/systemd/journald.conf.d 2>/dev/null || true

test -d /var/log/journal && echo persistent-dir-exists

journalctl --disk-usage
```

Runtime 现场查询：

```bash
journalctl \
  -u "personal-wechat-desktop@${ACCOUNT}.service" \
  -u "personal-wechat-bridge@${ACCOUNT}.service" \
  --since '-30 min' \
  --no-pager
```

Profile 自身的 `wechat.log` 可以继续保留作为应用侧证据，但 systemd unit stdout/stderr 应统一进 journal。

## 前端最终修改 PDR

前端最大的原则是：**不要因为 Runtime 重构顺手重写整个前端技术栈。**

你此前的服务器解析显示现有 UI 主要在：

```text
public/js/ui-platform.js
public/app.js
public/novnc/vnc.html
public/novnc/vnc-boot.js
```

这更像当前已有静态/原生 JS 结构；而你上传的 JiuLi Production UI 文档只是说“如果当前项目为 React，则优先使用现有依赖”，并没有要求必须迁 React。该文档同时明确要求 UI 重构不能删除现有 API、状态、账号逻辑和 PersonalWeChat 能力，并要求先做 Feature Preservation Matrix。fileciteturn0file0

因此 Codex 第一条前端命令不是 `npm install react`，而是：

```bash
cd /opt/yoloong/miaomiao/core/releases/20260821105947

find . -maxdepth 2 \
  \( -name package.json -o -name vite.config.* -o -name webpack.config.* \) \
  -print

cat package.json 2>/dev/null | jq '{
  scripts,
  dependencies,
  devDependencies
}'

rg -n \
  'React|createRoot|Vue|Svelte|framer-motion|motion|ui-platform|novnc|vnc/ws|beforeunload|unload|refreshAll' \
  package.json src public 2>/dev/null
```

如果没有 React，则 V2 **继续现有 stack**；后续 UI 大版本是否迁 framework 是独立决策，不能和微信稳定性绑定。

前端 PersonalWeChat 改造的核心接口应该从：

```text
VNC iframe
```

提升成：

```text
RemoteWechatView
```

它不知道底层是 noVNC 还是 Xpra：

```js
RemoteWechatView({
  transport: "novnc" | "xpra",
  viewerUrl,
  runtimeState,
  remoteViewState
})
```

迁移期 API 可返回：

```json
{
  "accountId": "pwx_xxx",
  "runtime": {
    "desiredState": "running",
    "runtimeState": "running",
    "wechatState": "authenticated",
    "bridgeState": "healthy",
    "remoteViewState": "detached"
  },
  "remoteView": {
    "transport": "xpra",
    "url": "/api/channels/personal-wechat/accounts/pwx_xxx/remote-view/"
  },
  "mode": "AGENT"
}
```

用户页面上必须把以前模糊的“在线/离线”拆开：

| 状态 | UI 文案示例 | 是否影响微信 online |
|---|---|---:|
| `runtime_state=running` | Runtime 运行中 | 是 |
| `wechat_state=authenticated` | 微信已登录 | 是 |
| `bridge_state=healthy` | 消息桥正常 | 是 |
| `remote_view_state=connected` | 远程窗口已连接 | **否** |
| `remote_view_state=detached` | 远程窗口未打开 | **否** |
| 浏览器 WS reconnecting | 正在恢复画面… | **否** |
| `wechat_state=login_required` | 需要扫码登录 | 是 |
| `runtime_state=failed` | Runtime 异常 | 是 |

即：

```text
“远程画面断开”
绝不等于
“微信已掉线”
```

Xpra HTML5 的默认连接模型本身支持连接掉线自动 reconnect，并且客户端退出默认不结束 session，因此前端应该利用这种语义，而不是在 iframe `onerror/unload` 时调用 logout/reset/stop。citeturn13search3

必须现场审计所有页面卸载逻辑：

```bash
rg -n \
  'beforeunload|unload|pagehide|visibilitychange|removeChild|reset|logout|stop|destroy|vnc/ws|WebSocket' \
  /opt/yoloong/miaomiao/core/releases/20260821105947/public \
  /opt/yoloong/miaomiao/core/releases/20260821105947/src
```

判定标准：

```text
route change
browser refresh
iframe remove
WebSocket close
pagehide
visibilitychange
```

任何一个都**不得间接调用**：

```text
logout
stopRuntime
destroyDesktop
abandonLogin
deleteAccount
```

除非用户明确点击相应危险动作。

新的按钮语义应该分开：

```text
打开远程窗口
重新连接画面

----------------

重启 Runtime
退出微信登录
删除账号
```

后面三项是服务器动作，应确认；前面两项只是 View 动作。

Remote View 推荐继续通过同源 JiuLi API/Gateway，而不是前端直接知道：

```text
127.0.0.1:6204
```

更不能把服务器 loopback Xpra 端口暴露给浏览器。

迁移期增加：

```text
PERSONAL_WECHAT_REMOTE_TRANSPORT=novnc|xpra
PERSONAL_WECHAT_RUNTIME_V2=true|false
```

具体配置项名称是本 PDR 建议，可按现有 env naming 调整。

Core API 应尽量保持旧接口可用：

```text
GET /api/channels/personal-wechat
POST .../accounts/:id/send
POST .../accounts/:id/mode
```

新增建议：

```text
GET  .../accounts/:id/runtime
GET  .../accounts/:id/remote-view
POST .../accounts/:id/runtime/start
POST .../accounts/:id/runtime/restart
POST .../accounts/:id/runtime/stop
POST .../accounts/:id/logout
```

旧：

```text
GET .../instances/:id/vnc/ws
```

在迁移阶段保留，仅 `transport=novnc` 使用。

`vnc-websocket-proxy.mjs` 不要直接就地改成 Xpra proxy。建议新增：

```text
xpra-websocket-proxy.mjs
```

或更抽象：

```text
remote-desktop-proxy.mjs
```

待 72h soak 完成后，再删除 legacy noVNC path。这样 rollback 只切 env flag，无需回滚一大批 JS。

Xpra HTML5 本身能够由 Web server/proxy 方式提供，官方配置文档也明确给出了 HTTP + WebSocket 反向代理模式，所以使用现有 JiuLi 网关代理 Xpra 是可行结构。citeturn13search0turn13search3

不过需要注意：Xpra HTML5 有过版本特定的显示刷新问题，所以最终前端验收不能只测 Chrome 一次；至少 Chrome/Edge 两种 Chromium browser，若实际用户会用 Safari，再加 Safari。citeturn16search16

前端还必须保持你已经确定的 JiuLi 产品信息架构：Persistent Global Header；Home 无 SideNav；三个平级模块；PersonalWeChat 的 Remote Client 保持页面视觉核心；Agent 的 Prompt/Model/Memory/Tool 编辑仍归 AgentCenter，而 PersonalWeChat 只做绑定和 Channel 运行控制。fileciteturn0file0

因此 PersonalWeChat 页面最终建议为：

```text
GlobalHeader
┌────────────────────────────────────────────────────────────┐
│ PersonalWeChat Local SideNav │ RemoteWechatView            │
│                              │                              │
│ Accounts                     │   Linux WeChat               │
│ Runtime                      │   Xpra HTML5                 │
│ Agent Binding                │                              │
│ Conversation Policy          │                              │
│ Events                       │                              │
│                              ├──────────────────────────────┤
│                              │ account / runtime / bridge   │
│                              │ VIEW | MANUAL | AGENT        │
└────────────────────────────────────────────────────────────┘
```

`public/app.js` 当前 60s `refreshAll()` 可以继续做全局后台刷新，但 PersonalWeChat 的 Runtime 状态不应等 60 秒才发现。第一版可在页面可见时做轻量的 5–10 秒状态 query，或后续接 SSE/WebSocket；**不要让状态轮询反过来管理 Runtime**。

前端 feature preservation 必须先生成：

```text
docs/UI_REFACTOR_FEATURE_MATRIX.md
```

PersonalWeChat 至少包含：

| Feature | 当前入口 | V2 Owner | Migration |
|---|---|---|---|
| Account List | `ui-platform.js` | PersonalWeChat | KEEP |
| QR Login | PersonalWeChat API | PersonalWeChat | KEEP |
| Remote Desktop | noVNC | `RemoteWechatView` | REPLACE TRANSPORT |
| VIEW/MANUAL/AGENT | account mode API | PersonalWeChat | KEEP |
| Manual Send | send API | PersonalWeChat | KEEP |
| Agent Binding | existing binding | PersonalWeChat | KEEP |
| Group Reply Policy | current policy UI/API | PersonalWeChat | KEEP + TEST |
| Remote reconnect | VNC logic | Xpra Remote View | REWRITE |
| Runtime restart | desktop action | Runtime API | SPLIT |
| Agent editing | 若当前混入 | AgentCenter | MOVE UI ONLY |

## 分阶段迁移与回滚

整个迁移必须采取 **additive + canary + feature flag**，不能直接删除现有 Xvfb/x11vnc/noVNC。

**Phase 0：冻结证据与备份**

先记录当前 release、env、数据库、Profile、进程、端口、关键文件 hash。

```bash
set -euo pipefail

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="/var/backups/jiuli-personal-wechat/${STAMP}"
DATA="/var/lib/miaomiao-core"

sudo mkdir -p "$BACKUP"

sudo cp -a \
  /etc/miaomiao-core/core.env \
  "$BACKUP/core.env"

sudo sqlite3 "$DATA/platform.db" \
  ".backup '$BACKUP/platform.db'"

sudo cp -a \
  "$DATA/platform.json" \
  "$BACKUP/platform.json" 2>/dev/null || true

sudo tar --xattrs --acls \
  -C "$DATA" \
  -czf "$BACKUP/personal-wechat-profiles.tar.gz" \
  personal-wechat

sudo sha256sum \
  "$BACKUP/platform.db" \
  "$BACKUP/personal-wechat-profiles.tar.gz" \
  > "$BACKUP/SHA256SUMS"

sudo sqlite3 "$BACKUP/platform.db" 'PRAGMA integrity_check;'
```

预期：

```text
ok
```

如果已有真实微信 Runtime 正在写 Profile，不能一边运行一边无脑 tar 活跃 Profile；应先对该账号选择维护窗口，或使用文件系统 snapshot。根据你 2026-08-23 的实测当时微信均未正常运行，但 2026-08-24 **必须重新确认**。

另外：

```bash
sudo systemctl cat miaomiao-core.service \
  > "$BACKUP/miaomiao-core.service.txt" 2>&1 || true

sudo crontab -l \
  > "$BACKUP/root-crontab.txt" 2>&1 || true

sudo -u miaomiao crontab -l \
  > "$BACKUP/miaomiao-crontab.txt" 2>&1 || true
```

目的是找出是否有 systemd/cron 之外的 watchdog 正在偷偷启动/杀死旧 desktop。

**Phase 1：Xpra 单账号实验，不接业务**

先选测试账号 `pwx_TEST`。首选新测试 Profile；如果必须使用现有账号，则**先保证 legacy desktop 完全停止**。绝不允许两套微信同时打开同一个 Profile。

检查：

```bash
pgrep -af '/opt/wechat/wechat|Xvfb|x11vnc'
fuser -v "$PROFILE" 2>/dev/null || true
```

安装 Xpra 后：

```bash
xpra --version
xpra start-desktop --help > /tmp/xpra-help.txt

grep -E \
  'bind-tcp|html|notifications|printing|file-transfer|resize-display|daemon' \
  /tmp/xpra-help.txt
```

启动临时 session：

```bash
sudo -u miaomiao xpra start-desktop :200 \
  --daemon=no \
  --bind-tcp=127.0.0.1:6200 \
  --html=on \
  --resize-display=1280x800 \
  --notifications=no \
  --printing=no
```

另一个 shell：

```bash
ss -ltnp | grep ':6200'
curl -I http://127.0.0.1:6200/
```

预期：

```text
LISTEN ... 127.0.0.1:6200
HTTP/1.1 200 ...
```

然后在该 Xpra display 中人工启动微信，并验证扫码、打开聊天、弹窗、输入法、鼠标、窗口管理。

**Gate：** 如果 Xpra 在这个服务器/微信组合上仍稳定黑屏或 UI 不兼容，立即停在 Phase 1；**不要继续拆 observer。**

**Phase 2：systemd Runtime**

增加 template unit、`runtime-desktop.sh`、session bootstrap 和 per-profile `flock`。

```bash
sudo install -o root -g root -m 0644 \
  deploy/systemd/personal-wechat-desktop@.service \
  /etc/systemd/system/

sudo install -o root -g root -m 0644 \
  deploy/systemd/personal-wechat-bridge@.service \
  /etc/systemd/system/

sudo systemd-analyze verify \
  /etc/systemd/system/personal-wechat-*.service

sudo systemctl daemon-reload
```

测试：

```bash
ACCOUNT=pwx_TEST

sudo systemctl start "personal-wechat-desktop@$ACCOUNT"
systemctl show \
  "personal-wechat-desktop@$ACCOUNT" \
  -p ActiveState \
  -p SubState \
  -p MainPID \
  -p NRestarts \
  -p MemoryCurrent
```

预期：

```text
ActiveState=active
SubState=running
MainPID=<non-zero>
NRestarts=0
MemoryCurrent=<value>
```

验证微信处在 unit cgroup：

```bash
systemctl status "personal-wechat-desktop@$ACCOUNT"
systemd-cgls | grep -A20 "personal-wechat-desktop@$ACCOUNT"
```

此时重启 Core：

```bash
WX_BEFORE="$(
  systemctl show "personal-wechat-desktop@$ACCOUNT" -p MainPID --value
)"

sudo systemctl restart miaomiao-core
sleep 5

WX_AFTER="$(
  systemctl show "personal-wechat-desktop@$ACCOUNT" -p MainPID --value
)"

printf 'before=%s after=%s\n' "$WX_BEFORE" "$WX_AFTER"
test "$WX_BEFORE" = "$WX_AFTER"
```

这里 `MainPID` 是 Xpra 主 PID，不一定是 WeChat PID，因此最终还要记录微信 child PID；关键判定是 **Core restart 不得重启 desktop unit/cgroup**。

**Phase 3：Bridge 只观察，不回复**

先做 `atspi_probe.py`。

输入测试矩阵：

```text
PWX-P-0001 你好
PWX-P-0002 连续消息A
PWX-P-0003 连续消息B

群：九璃-PWX-E2E
PWX-G-0001 普通群消息
@九璃 PWX-G-0002 mention
```

日志应记录：

```json
{
  "event_type": "object:children-changed:add",
  "application": "...",
  "role": "...",
  "name": "...",
  "timestamp": "..."
}
```

同时 dump 相关 Accessible subtree。

至少确认：

```text
聊天列表节点
当前聊天标题
消息列表
消息发送者
消息正文
输入框
发送动作
```

到底哪一些能被 AT-SPI 看到。

**没有 probe 证据之前，禁止 Codex 写死“第 N 个 child 是消息正文”之类定位。**

随后实现 Bridge，但：

```text
BRIDGE_MODE=shadow
```

只产出 `MessageEvent`，不接 Agent，不发送。

和 legacy observer 同时**读取**可以，但要注意两者都不得抢焦点；最好 legacy observer 降到仅日志对照。

**Phase 4：发送状态机**

Core：

```text
WechatExecutor
      ↓
BridgeClient.send()
```

而不是马上删 `WechatExecutor` facade。

测试每账号 command queue：

```json
{"conversation":"测试好友","text":"PWX-SEND-0001"}
{"conversation":"测试群","text":"PWX-SEND-0002"}
```

Bridge 日志：

```text
command_id=cmd_1 state=locating
command_id=cmd_1 state=target_verified
command_id=cmd_1 state=input_ready
command_id=cmd_1 state=sent
command_id=cmd_1 state=verified
```

只有 `verified` 才向 Core ACK success。

**Phase 5：Core、API 与 SQL 双栈**

先 additive migration：

```bash
DB=/var/lib/miaomiao-core/platform.db

sudo sqlite3 "$DB" <<'SQL'
BEGIN IMMEDIATE;

-- 这里最终 SQL 必须使用现场确认后的 account PK。
-- 示例结构见 Runtime PDR。

COMMIT;
SQL
```

然后：

```bash
sqlite3 "$DB" 'PRAGMA integrity_check;'
```

必须仍为：

```text
ok
```

`server.mjs` 引入：

```text
PERSONAL_WECHAT_RUNTIME_V2=false
PERSONAL_WECHAT_REMOTE_TRANSPORT=novnc
```

初始生产仍旧：

```text
false / novnc
```

测试账号：

```text
true / xpra
```

如果 env 只支持全局开关，则先增加账号级 canary allowlist：

```text
PERSONAL_WECHAT_RUNTIME_V2_ACCOUNTS=pwx_TEST
```

这样不需要把 32 条历史 SQL 记录一次全启动。

**Phase 6：前端双 transport**

`RemoteWechatView` 根据 API：

```json
{"transport":"novnc"}
```

或：

```json
{"transport":"xpra"}
```

选择 viewer。

旧 `public/novnc` 不删除。

验证：

```text
关闭 iframe
切路由
F5
Ctrl+F5
断网 30 秒
恢复网络
```

都只影响 `remote_view_state`。

**Phase 7：Agent canary 与长稳测试**

顺序：

```text
VIEW
→ MANUAL
→ AGENT 私聊
→ AGENT 群聊 mention_only
→ AGENT 群聊 all
```

不能直接开 AGENT 全群。

通过 24h，再跑 72h。

**Phase 8：批量迁移与 legacy 删除**

32 个历史账号不能自动理解为 32 个都要启动。

先生成 manifest：

```sql
SELECT *
FROM wechat_personal_accounts
ORDER BY id;
```

人工/规则分类：

```text
KEEP
RELOGIN
ABANDON
DELETE_AFTER_BACKUP
```

对每个 Profile：

```bash
du -sh "$PROFILE"
stat "$PROFILE"
find "$PROFILE" -maxdepth 2 -type f -printf '%TY-%Tm-%Td %TH:%TM %p\n' \
  | sort -r \
  | head
```

只有确认 `DELETE_AFTER_BACKUP` 才执行 DB/profile 删除。

最终确认 72h 后再删除生产调用：

```text
NativeDesktopRunner
x11vnc path
vnc-websocket-proxy
wechat-observe.sh
wechat-send.sh
independent dbus collector spawn
```

**回滚设计**

回滚必须是**切流，不是从备份重装整台服务**：

```text
V2 failure
   ↓
disable account V2
   ↓
stop systemd V2 runtime
   ↓
确认 V2 WeChat 已退出
   ↓
切 PERSONAL_WECHAT_RUNTIME_V2=false
   ↓
恢复 legacy NativeDesktopRunner
   ↓
复用原 Profile
```

绝对顺序：

```bash
ACCOUNT=pwx_xxx

sudo /usr/local/sbin/jiuli-pwx-runtime-ctl stop "$ACCOUNT"

# 确认没有 V2 微信持有 Profile
systemctl is-active \
  "personal-wechat-desktop@$ACCOUNT" || true

# 再切 legacy。
```

**禁止新旧两套对同一个 Profile 同时运行。**

数据库 migration 初期必须 additive，因此 rollback 不需要 DROP 新表；旧代码可无视新表。

如果 Core 代码也要回滚：

```bash
sudo ln -sfn \
  /opt/yoloong/miaomiao/core/releases/20260821105947 \
  /opt/yoloong/miaomiao/core/current

sudo systemctl restart miaomiao-core
```

但执行前必须先确认当前部署切换 mechanism 确实就是 symlink；这点在你的实测中成立，但仍应现场：

```bash
readlink -f /opt/yoloong/miaomiao/core/current
systemctl cat miaomiao-core
```

若 DB migration 出现不可逆数据修改，则：

```bash
sudo systemctl stop miaomiao-core

sudo cp -a \
  /var/lib/miaomiao-core/platform.db \
  /var/lib/miaomiao-core/platform.db.failed-$(date +%s)

sudo cp -a \
  "$BACKUP/platform.db" \
  /var/lib/miaomiao-core/platform.db

sudo chown miaomiao:miaomiao \
  /var/lib/miaomiao-core/platform.db

sudo systemctl start miaomiao-core
```

但**备份恢复只应作为 DB 灾难回滚**；正常 V2 → V1 切换不应需要回滚整个 DB，否则会丢失迁移后的新业务数据。

## 自动化测试与验收

最终验收不能再写“观察一段时间稳定”。必须有机器可判定标准。

**Runtime 生命周期**

测试 Core restart 不影响微信：

```bash
ACCOUNT=pwx_TEST
UNIT="personal-wechat-desktop@$ACCOUNT.service"

BEFORE_RESTARTS="$(systemctl show "$UNIT" -p NRestarts --value)"
BEFORE_STARTED="$(systemctl show "$UNIT" -p ActiveEnterTimestampMonotonic --value)"

sudo systemctl restart miaomiao-core
sleep 10

AFTER_RESTARTS="$(systemctl show "$UNIT" -p NRestarts --value)"
AFTER_STARTED="$(systemctl show "$UNIT" -p ActiveEnterTimestampMonotonic --value)"

test "$BEFORE_RESTARTS" = "$AFTER_RESTARTS"
test "$BEFORE_STARTED" = "$AFTER_STARTED"
```

**Pass：**

```text
desktop unit 没有 restart
WeChat login 仍 authenticated
Bridge heartbeat 恢复/持续
```

浏览器 detach 测试可用 Playwright；当前项目是否已有 Playwright：**未指定/需现场确认**。

```bash
rg -n 'playwright|puppeteer|cypress' package.json .
```

若已有 Playwright，伪代码：

```ts
const page = await context.newPage();

await page.goto(PERSONAL_WECHAT_URL);
await openRemoteView();

const before = await api.getRuntime(accountId);

await page.close();
await new Promise(r => setTimeout(r, 120_000));

const after = await api.getRuntime(accountId);

expect(after.runtimeState).toBe("running");
expect(after.wechatState).toBe("authenticated");
expect(after.runtimeGeneration).toBe(before.runtimeGeneration);
```

网络中断：

```ts
await context.setOffline(true);
await sleep(30_000);
await context.setOffline(false);

await expect(remoteView).toBeConnected();
```

判定：

```text
30s browser network outage
→ Xpra/systemd Runtime 未 restart
→ 微信认证未变化
→ Browser 自动或手工 reconnect 后恢复同一 session
```

Xpra HTML5 默认提供 reconnect 机制，但这不能替代上述真实 E2E；项目 issue 已证明特定版本会出现连接/重连问题。citeturn13search3turn16search10

**进程泄漏**

每轮测试前后：

```bash
ps -eo stat,ppid,pid,cmd \
  | awk '
      /dbus_notify_collector|event_bridge|bridge.py|xpra|wechat/ {
        print
      }
    '
```

Zombie：

```bash
ps -eo stat,ppid,pid,cmd \
  | awk '
      $1 ~ /^Z/ &&
      /wechat|dbus_notify_collector|event_bridge|bridge.py|xpra/ {
        print
      }
    '
```

**Pass：**

```text
0 个 PersonalWeChat 相关 Z 状态进程
每账号恰好 1 个 Bridge Runtime
无不断增长的 historical collector
```

**Private receive**

从独立测试微信向 `pwx_TEST` 发送：

```text
PWX-P-0001 你好
PWX-P-0002 A
PWX-P-0003 B
```

Bridge event 应各有且只有一个：

```json
{
  "conversation_type": "private",
  "content": "PWX-P-0001 你好",
  "mentioned_me": false
}
```

判定：

```text
漏报 = 0
重复 event = 0
conversation identity 正确
sender 正确
端到端 detect latency P95 目标 < 3s
```

其中 `<3s` 是本 PDR 的验收目标，并非 AT-SPI 官方指标。

**Group receive**

输入：

```text
PWX-G-0001 普通群消息
@九璃 PWX-G-0002 mention
张三：PWX-G-0003
李四：PWX-G-0004
```

必须输出：

```text
conversation_type=group
conversation_name 正确
sender_name 正确
mentioned_me:
  G-0001 false
  G-0002 true
```

如果无法可靠获得 `sender_name`，**该版本不得声称群聊支持完成**。

**ReplyPolicy**

测试：

```text
disabled
    普通 / @ → 均不回复

mention_only
    普通 → 不回复
    @我 → 回复

all
    普通 / @ → 都进入 Agent pipeline
```

同时检查：

```bash
sqlite3 -header -column "$DB" \
  'SELECT * FROM observer_events ORDER BY rowid DESC LIMIT 20;'
```

这里具体列名需以 `PRAGMA table_info(observer_events)` 为准。

**发送可靠性**

手工/API 输入样例：

```json
{
  "conversationId": "test_private",
  "text": "PWX-SEND-0001"
}
```

现有 endpoint：

```text
POST .../accounts/:id/send
```

已经由用户实测报告给出，但认证 header/cookie **未指定/需现场确认**。

测试脚本伪代码：

```bash
for i in $(seq -w 1 500); do
  curl -fsS \
    -X POST \
    -H 'Content-Type: application/json' \
    -H "Authorization: Bearer $TEST_TOKEN" \
    "http://127.0.0.1:3100/api/channels/personal-wechat/accounts/$ACCOUNT/send" \
    -d "{\"conversationId\":\"$TARGET\",\"text\":\"PWX-SEND-$i\"}"
done
```

如果当前 API body 不是该结构，按实际 `src/api/personal-wechat.mjs` 修改测试，不得强改生产 Contract 来迁就脚本。

**500 条验收：**

```text
HTTP/API accepted = 500
Bridge ACK verified = 500
目标会话收到 = 500
错误会话收到 = 0
重复发送 = 0
queue stuck = 0
```

**并发冲突**

测试：

```text
Agent 正在发送到群 A
+
用户 API 手动发送到好友 B
+
浏览器同时打开 RemoteWechatView
```

判定：

```text
两条 command 排队
A 文本只进 A
B 文本只进 B
没有文本落入搜索框
没有被人工点击改变关键 focus
```

自动化 executor 持有 `ui_lock` 时，前端 RemoteView 应显示：

```text
自动操作中…
```

并阻止可能破坏焦点的输入。这里可以通过父页面 overlay 拦 pointer；对于 iframe keyboard focus，还应主动 blur/切走 focus，而不是只做视觉遮罩。

**SQL 一致性**

每次 reconcile 后：

```bash
sqlite3 -header -column "$DB" \
"SELECT *
 FROM wechat_personal_runtime_state
 ORDER BY account_id;"
```

与：

```bash
systemctl list-units \
  'personal-wechat-desktop@*.service' \
  'personal-wechat-bridge@*.service'
```

比对。

核心规则：

```text
DB desired_state=running + unit dead
→ controller 应恢复 unit

unit running + wechat login_required
→ DB observed wechat_state 必须更新为 login_required

remote view detached
→ wechat_state 不得改变
```

**Profile lock**

故意尝试启动同一账号两个 Runtime：

```bash
sudo systemctl start "personal-wechat-desktop@$ACCOUNT"

sudo -u miaomiao \
  /opt/yoloong/miaomiao/core/current/scripts/personal-wechat/runtime-desktop.sh \
  "$ACCOUNT"
```

第二个必须失败，例如：

```text
profile already in use
```

且微信只有一个实例持有该 Profile。

**Xpra soak**

Xpra 2026 年有公开的 6.4.3 server memory leak 报告，约 200 MB/day 的个案，因此正式版本必须把 RSS/MemoryCurrent 趋势列入验收，而不能只看“process alive”。citeturn18search6

每 5 分钟记录：

```bash
ACCOUNT=pwx_TEST
UNIT="personal-wechat-desktop@$ACCOUNT.service"

while sleep 300; do
  date -Is
  systemctl show "$UNIT" \
    -p MemoryCurrent \
    -p NRestarts \
    -p ActiveEnterTimestamp
done | tee /var/tmp/pwx-xpra-soak.log
```

24h gate：

```text
Runtime restart = 0
非计划 WeChat restart = 0
Browser reconnect 100 次不销毁 session
无持续线性不可控 RSS 增长
无 coredump
0 PersonalWeChat zombie
```

检查：

```bash
coredumpctl list --since '-24h' \
  | grep -Ei 'xpra|wechat|python' || true

journalctl \
  -u "personal-wechat-desktop@$ACCOUNT" \
  -u "personal-wechat-bridge@$ACCOUNT" \
  --since '-24h' \
  -p warning
```

建议 idle 场景 24h 内 MemoryCurrent 增幅若超过初始稳定值 **20%** 即触发人工检查，不直接判定软件必然 leak；20% 是项目预警阈值，不是 Xpra 官方指标。

**最终 Production Gate**

| 验收项 | 最低 Gate |
|---|---:|
| 单账号 soak | ≥24h |
| Canary 上线后 soak | 建议 ≥72h |
| Browser detach | 100 次，Runtime 0 restart |
| Core restart | ≥20 次，Desktop/Wechat 0 restart |
| 私聊测试 | 1000 条，目标 0 漏/0 重复 |
| 群聊测试 | 1000 条，群/发送人/@ 判断必须正确 |
| 自动发送 | ≥500 条，0 错聊 |
| PersonalWeChat zombie | 0 |
| DB integrity | `PRAGMA integrity_check = ok` |
| false online | 0 |
| 同 Profile 双开 | 必须被 lock 拦截 |
| Remote View 故障 | 不改变 WeChat auth state |

这里的“0 漏/0 错聊”是生产目标。测试过程中一旦出现单个失败，不是自动判整个架构不可行，而是必须有具体 event/log/command trace 可定位；没有可定位证据的偶发失败也不能被算作通过。

## 风险、工时与责任分工

**最高风险不是 Xpra，而是 WeChat 的实际 Accessibility Tree。**

AT-SPI 官方已经提供事件监听和文本读取能力，但它无法保证某个第三方应用一定把所有群聊语义完整暴露出来。citeturn17search3turn17search12

因此：

| 风险 | 概率/影响 | 缓解 |
|---|---|---|
| Linux 微信群聊 Accessibility 信息不足 | 高 / 高 | `atspi_probe.py` 先行；保留 DBus hint；event + targeted scan；无法确认 sender 就不宣称支持 |
| Xpra 长运行资源增长 | 中 / 高 | 6.5.2/LTS canary、版本 pin、24h/72h RSS soak、systemd memory monitoring |
| Xpra HTML5 server/client 兼容 | 中 / 中高 | 同源版本、不要混装、版本升级先 staging；保留 noVNC fallback |
| Xpra security feature surface | 中 / 高 | ≥6.5.1/5.1.6；loopback bind；关闭 file transfer/printing 等无用功能 |
| D-Bus/AT-SPI session 建立方式被重写坏 | 中 / 高 | 第一阶段从现有 `wechat-launch.sh` 提取已验证 bootstrap，不凭空新造 |
| 同 Profile 双开导致微信数据损坏 | 中 / 极高 | `flock`；legacy/V2 排他；迁移 manifest |
| SQL 被“修复孤儿”时误删 | 中 / 极高 | SQL-primary 下只允许显式 CRUD 删除；Runtime reconcile 不删除 account |
| Browser input 与 Agent 抢焦点 | 高 / 高 | 单账号 command queue + UI lock + send verification |
| Core 获得过大 root 权限 | 中 / 高 | root-owned constrained helper；禁止 blanket sudo |
| 微信客户端升级改变 UI tree | 高 / 高 | 记录 `/opt/wechat/wechat` hash/version；每次升级先 probe/smoke |
| 32 条历史账号自动全部拉起 | 中 / 高 | migration manifest；默认 stopped；逐账号 canary |
| 前端大改和 Runtime 大改互相污染 | 中 / 中 | 双 transport adapter；Runtime 和品牌/UI shell 分支解耦 |

Xpra 风险需要认真对待。官方项目 2026 年不仅有 memory leak 报告，而且 6.5.1 专门包含安全修复；因此“Xpra 是成熟软件”不能被用来跳过版本治理。citeturn18search0turn18search3turn18search6

同时，也不能因为这些 issue 退回到现有架构：当前业务需要的是**可 detach/reconnect 的 persistent remote desktop semantics**，Xpra 官方提供的能力正好符合；合理做法是通过 canary、固定版本、最小功能面和 fallback 管理风险。citeturn13search1turn13search3

**推荐人员角色与人日**

下面是针对“在现有 release 基础上改，不重写整套 JiuLi”的工程估算，不是外部行业定价：

| 工作 | 主角色 | 人日 |
|---|---|---:|
| Phase 0 服务器/代码/DB 审计与证据冻结 | Backend/SRE | 0.5–1 |
| Xpra 安装、单账号 desktop canary、gateway | SRE/Runtime | 1.5–2.5 |
| systemd templates、Profile lock、runtime controller | Backend/SRE | 2–3 |
| AT-SPI probe 与 Accessible Tree mapping | Automation Engineer | 1.5–2.5 |
| Bridge receive、DBus、dedupe、group parser | Automation/Backend | 2.5–4 |
| Send queue、state machine、verification | Automation/Backend | 2–3 |
| SQL 状态模型、reconcile、Core API | Backend | 2–3 |
| `RemoteWechatView`、状态 UI、双 transport | Frontend | 2.5–4 |
| JiuLi PersonalWeChat UI 集成/回归 | Frontend | 1–2 |
| 自动化 E2E、私聊/群聊/发送测试 | QA/Backend | 2–3 |
| Canary rollout、数据 migration、runbook | SRE/Backend | 1.5–2.5 |

**基线合计：约 19–30.5 人日。**

建议加 15–20% WeChat Accessibility 不确定性缓冲，实际预算：

> **约 22–36 人日。**

推荐最低配置：

```text
1 Backend / Runtime Engineer
1 Automation / AT-SPI Engineer
1 Frontend Engineer（可部分并行）
1 SRE / QA（可兼职）
```

两到三人并行时，工程日历时间大致可以压缩到 **约 8–13 个工作日 + 24–72 小时非人工 soak 窗口**；真正最不可压缩的是 AT-SPI 实机探测和 soak，而不是代码量。

实施职责应明确：

```text
Runtime/SRE
    systemd
    Xpra
    profile isolation
    process/log/resource observability

Automation
    AT-SPI probe
    DBus
    message parser
    sender state machine

Backend
    RuntimeController
    BridgeClient
    API
    SQL
    Agent integration

Frontend
    RemoteWechatView
    state separation
    JiuLi PersonalWeChat UI

QA
    lifecycle
    private/group
    reconnect
    soak
    regression
```

最终 Codex 的工作入口不应是“根据 PDR 开始重写”，而应该先在当前 release/新工作树中提交两份现场产物：

```text
docs/PERSONAL_WECHAT_CURRENT_EVIDENCE.md
docs/PERSONAL_WECHAT_V2_MIGRATION_MATRIX.md
```

第一份必须粘入：

```text
server.mjs 相关代码位置
service.mjs 精确路径
desktop-resources.mjs 精确路径
vnc-websocket-proxy.mjs 精确路径
wechat-launch.sh / observe / send 正文关键段
DB schema
systemd 当前 unit
process/port snapshot
Profile 环境
WeChat binary hash/version
OS/systemd/python/node version
```

第二份必须逐项标记：

```text
KEEP
ADD
REFACTOR
SHADOW
CUTOVER
DELETE_AFTER_SOAK
```

**只有两份证据文档完成，且 Phase 1 Xpra 单账号测试通过后，才进入正式重构。**

这使最终 PDR 从“Xpra/systemd/AT-SPI 看起来应该可行”变成可以逐步证明的工程闭环：

```text
当前事实
  ↓
现场证据冻结
  ↓
Xpra 单账号证明
  ↓
systemd 生命周期证明
  ↓
AT-SPI 私聊/群聊能力证明
  ↓
发送可靠性证明
  ↓
Core/API/SQL 双栈
  ↓
RemoteWechatView 切换
  ↓
Agent canary
  ↓
24h / 72h soak
  ↓
逐账号迁移
  ↓
最后删除 legacy
```

最终的 PersonalWeChat V2 生产定义应当是：

> **微信 Runtime 是服务器上的独立长期资产；Xpra 是可断开、可恢复的远程视图；WechatBridge 是长期消息与 UI 自动化控制面；miaomiao-core 是业务编排和 Agent 面；浏览器永远只是客户端，不再拥有微信生命权。**

而判断重构成功与否的唯一标准不是 UI 看起来更顺，而是现场能够用 `systemctl`、`journalctl`、`sqlite3`、进程/cgroup、Bridge event、Browser E2E 和真实微信测试共同证明：**浏览器离开之后，微信还在；Core 重启之后，微信还在；私聊、群聊和发送行为都能被重复验证。**