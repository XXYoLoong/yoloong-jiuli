# JiuLi / 九璃 Production UI 重构总设计与执行提示词

当前 `MiaoMiao / 游龙喵喵` 项目的核心功能已经完成。

本阶段进入正式的：

**Production UI / UX Refactor**

本次工作的重点不是继续增加业务能力，而是将已经完成的系统改造为正式产品级界面。

首先完成品牌统一：

```text
旧品牌：
MiaoMiao
游龙喵喵
miaomiao.yoloong.com

新品牌：
JiuLi
九璃
jiuli.yoloong.com
```

所有面向用户的产品名称、Logo 区域、页面标题、Metadata、浏览器标题、PWA 名称等统一迁移至：

```text
九璃 / JiuLi
```

但是：

**不要因为品牌和 UI 重构，修改已经稳定运行的业务语义、数据结构和后端协议。**

---

# 一、设计目标

九璃不是普通后台管理系统。

最终产品由三个核心模块组成：

```text
JiuLi
│
├── ClawBot
│
├── AgentCenter
│
└── PersonalWeChat
```

三者地位平级。

其中：

```text
ClawBot
= 官方微信 Bot Channel

PersonalWeChat
= 普通微信客户端 Channel

AgentCenter
= Agent 智能能力中心
```

新的 UI 必须清楚表达这种架构关系。

整体采用：

**九天宫阙**

视觉体系。

但是不要做成：

```text
游戏首页
仙侠游戏官网
传统古风网页
廉价金色宫殿 UI
```

它仍然必须是一套：

**现代、高端、专业、可长期使用的 AI Agent Platform。**

九天宫阙负责空间氛围、视觉识别和品牌世界观。

现代产品设计负责信息架构和使用效率。

---

# 二、建立全局 Persistent App Shell

整个网站首先建立统一：

```text
JiuLiAppShell
```

结构：

```text
JiuLiAppShell
│
├── GlobalHeader
│
└── PageViewport
        │
        ├── Home
        │
        ├── ClawBot
        │
        ├── AgentCenter
        │
        └── PersonalWeChat
```

其中：

**GlobalHeader 永远存在。**

用户无论：

```text
首页
ClawBot
AgentCenter
PersonalWeChat
```

顶部 Header 的位置、尺寸和基础结构都不能变化。

页面切换时：

**Header 不重新创建、不跳动、不消失。**

可以改变：

```text
背景透明度
背景色
文字颜色
光影
当前模块导航
```

但不能改变：

```text
高度
核心位置
Logo 位置
搜索位置
通知位置
账户位置
```

---

# 三、Global Header

建议高度：

```text
64–72px
```

桌面端建议约：

```text
68px
```

使用：

```text
position: fixed
top: 0
left: 0
right: 0
z-index: GlobalShell
```

正文自动留出 Header 高度。

整个 Header 分为：

```text
┌────────────────────────────────────────────────────────────────┐
│ 九璃 Logo + JiuLi │          Center Zone         │ Search 🔔 User │
└────────────────────────────────────────────────────────────────┘
```

---

# 四、Header 左侧：品牌身份

左侧永远：

```text
九璃 Logo
九璃
JiuLi
```

不要再显示：

```text
MiaoMiao
游龙喵喵
```

Logo + 名称整体可以点击：

```text
→ 返回首页
```

但是视觉上不要做成普通链接。

它属于：

**Product Identity Area**

---

# 五、Header 中央区域

中央区域是：

```text
Contextual Navigation Zone
```

它根据页面发生变化。

## 首页

首页：

```text
中央区域为空。
```

不要出现：

```text
ClawBot
AgentCenter
PersonalWeChat
```

因为首页本身已经拥有三星系统作为主模块入口。

保持大量留白。

---

# 六、模块内部：顶部三模块快速切换

当用户进入：

```text
ClawBot
AgentCenter
PersonalWeChat
```

Header 中央区域自动出现：

```text
Module Switcher
```

它不是普通 Tab。

定义为：

**Context-Aware Tri-Module Switcher**

始终显示三个模块。

当前模块必须位于中央。

例如当前：

```text
PersonalWeChat
```

显示：

```text
ClawBot     PersonalWeChat     AgentCenter
                 ↑
               Active
```

当前：

```text
ClawBot
```

可以显示：

```text
AgentCenter     ClawBot     PersonalWeChat
                  ↑
                Active
```

当前：

```text
AgentCenter
```

显示：

```text
ClawBot     AgentCenter     PersonalWeChat
                ↑
              Active
```

Active Module：

```text
淡金 / 云白底层光晕
更高文字权重
细边框
非常轻的宫阙纹理
```

不要使用厚重按钮。

点击另外一个模块：

```text
直接跨模块跳转
```

禁止要求：

```text
当前模块
→ 首页
→ 再选择其它模块
```

---

# 七、Header 右侧

从左到右：

```text
Global Search
Notification Center
Account Center
```

正式产品阶段删除：

```text
MiaoMiao Core 正常
DeepSeek 正常
System Healthy
```

之类测试状态。

生产产品 Header 不展示开发健康状态。

---

# 八、Global Search

搜索采用：

```text
Global Command Search
```

桌面：

```text
[ 🔍 搜索功能、Agent、账号、会话…   Ctrl K ]
```

它首先承担：

```text
页面导航
Agent 搜索
Channel Account 搜索
功能搜索
```

如果现有后端支持更多数据搜索，再扩展。

不要为了 UI 强行实现不存在的全文搜索系统。

---

# 九、Notification Center

Bell：

```text
🔔
```

是全局能力。

用于：

```text
平台错误
登录失效
PersonalWeChat 掉线
ClawBot 异常
Agent Runtime Error
模型异常
重要系统事件
需要用户确认的操作
```

有未读事件：

```text
红点
或数字 Badge
```

点击后：

```text
右侧 Notification Drawer
```

推荐分类：

```text
全部
异常
系统
Agent
Channel
```

Notification 必须支持：

```text
时间
来源
严重级别
简要描述
跳转目标
已读状态
```

不要把普通 Debug Log 全部塞进通知中心。

只有需要用户知道的事件才通知。

---

# 十、Account Center

最右侧：

```text
Avatar
用户名
⌄
```

点击显示：

```text
账号
偏好设置
主题
退出登录
```

保持非常克制。

---

# 十一、首页彻底取消左侧导航栏

访问：

```text
jiuli.yoloong.com
```

正式进入产品首页后：

**禁止出现 SideNav。**

首页结构：

```text
Global Header
      ↓
九天宫阙 Hero Space
      ↓
三星系统
      ↓
Context Status
```

除此之外不要堆普通后台卡片。

删除首页中类似：

```text
活跃会话
今日消息
模型调用
Tools 调用
错误数量
一排系统 Health
```

这种 Dashboard 信息。

首页不是运维面板。

首页负责：

**品牌 + 模块入口 + 当前核心状态。**

---

# 十二、首页核心交互：三星系统

首页核心组件正式定义为：

```text
Orbital Module Selector
```

或者代码层：

```text
TriModuleOrbit
```

三个实体：

```text
ClawBot
AgentCenter
PersonalWeChat
```

围绕一个不可见的椭圆 / 环形轨道运行。

概念：

```text
                  AgentCenter

              ╭────────────╮
       云雾 ╱                ╲ 云雾

ClawBot                            PersonalWeChat

              ╲                ╱
               ╰──────────────╯
```

真实界面表现为有透视关系的空间。

---

# 十三、第一阶段禁止真正制作 3D 宫殿模型

这一阶段：

**不要建 Blender 模型。**

不要：

```text
复杂 Three.js Scene
GLTF 宫殿
实时 3D 建筑模型
```

三星本体仍然是：

```text
DOM / Card
```

但利用：

```text
CSS perspective
transform-style: preserve-3d
translate3d()
scale()
opacity
blur
z-index
Motion
```

制造空间深度。

这是：

**2.5D Spatial UI**

不是普通 Carousel。

---

# 十四、三个模块的视觉载体

三个模块不能表现为普通 SaaS Card。

为三个模块分别设计一张：

**九天宫阙建筑主题 Module Artwork**

每个都是一个独立宫殿视觉。

但是宫殿和信息必须融合。

推荐结构：

```text
┌────────────────────────────┐
│                            │
│       宫殿主体视觉          │
│                            │
│                            │
│     ── 云台 / 宫阙铭牌 ──   │
│                            │
│       AgentCenter          │
│       Agent 能力中心        │
│                            │
│       3 Agents             │
│                            │
│         进入               │
└────────────────────────────┘
```

不要：

```text
背景图片
+
上面突然压一张白色 SaaS Card
```

信息区域应该像：

```text
宫殿前的云台
玉阶上的铭牌
悬浮玉简
宫门前的信息台
```

但设计语言必须现代。

---

# 十五、三个宫殿的视觉等级

## AgentCenter

是智能核心。

视觉上可以：

```text
规模最大
主殿
纵深最强
淡金细节略多
```

## ClawBot

强调：

```text
连接
通讯
灵枢
云桥
```

使用稍偏：

```text
石青 / 天青
```

## PersonalWeChat

强调：

```text
真实客户端
连接人间
镜面
云镜
```

可稍偏：

```text
青玉 / 淡翠
```

但不要使用三个完全不同的设计系统。

它们必须仍然属于：

```text
同一座九天宫阙。
```

---

# 十六、三星轨道

轨道本身：

```text
Invisible Orbit
```

不要画一条明显圆圈。

利用：

```text
云流
薄雾
细微金色粒子
空间光
空气透视
```

暗示轨迹。

用户能感知：

```text
它们在围绕同一个系统运行
```

但看不到一条廉价轨道线。

---

# 十七、Card 永远朝向用户

虽然三个模块沿 3D Orbit 运行：

**每个 Card 始终正面朝向 Camera。**

这是典型：

```text
Billboarding
```

也就是说：

轨道位置发生旋转。

Card 自身进行：

```text
Counter Rotation
```

抵消父级旋转。

禁止出现：

```text
卡片转到侧面
文字歪掉
文字反过来
```

用户始终能够识别三个模块。

---

# 十八、Selection Axis

整个轨道存在一个：

```text
Selection Axis
```

即用户正前方中央位置。

只有进入这个位置的模块：

```text
isActive = true
```

表现：

```text
Scale 1
Opacity 1
Blur 0
完整信息
完整按钮
完整 Hover
pointer-events: auto
tabIndex = 0
```

另外两个：

```text
Scale 0.78–0.88
Opacity 0.55–0.75
轻度 depth blur
pointer-events: none
tabIndex = -1
```

**只有中央模块可以点击进入。**

严格执行这个规则。

避免三个浮动模块同时可点击造成误触。

---

# 十九、三星排列角度

三个模块相隔：

```text
120°
```

定义三个 Snap Point：

```text
0°
120°
240°
```

任何人工旋转结束后：

```text
自动吸附到最近的 120° Snap Point。
```

不能停在：

```text
37°
84°
176°
```

这种尴尬状态。

---

# 二十、自动运行

页面空闲时：

三星系统非常缓慢运行。

不是 Slider 自动换页。

视觉目标是：

```text
“整个系统正在缓慢运行。”
```

完整环绕周期应很慢。

建议：

```text
45–70 秒 / 一整圈
```

具体根据实际视觉调试。

但是用户一旦：

```text
Mouse Enter
Focus
Pointer Down
Drag
Touch
Keyboard Navigation
```

立即：

```text
暂停 Auto Rotation
```

并将最近模块柔和吸附至中央 Selection Axis。

用户离开交互区域一段时间后：

```text
再恢复慢速运行。
```

---

# 二十一、拖拽旋转

整个 Orbit 支持：

```text
Pointer Drag
Touch Drag
```

用户拖动：

```text
三星系统整体旋转
```

不是：

```text
拖动单张 Card。
```

需要考虑：

```text
drag delta
drag velocity
momentum
inertia
snap
```

释放：

```text
根据手势速度
预测最终角度
↓
选择最近 Snap Point
↓
Spring 到目标
```

快速拖：

```text
可以加速轨道
```

慢拖：

```text
精确切换相邻模块
```

---

# 二十二、点击和拖拽必须严格区分

必须实现：

```text
Gesture Threshold
```

例如：

```text
Pointer movement < threshold
→ Click

Pointer movement >= threshold
→ Drag
```

禁止出现：

```text
用户想拖动
结果误触进入页面
```

Motion / Pointer Gesture 层必须解决此问题。

---

# 二十三、其他输入方式

三星系统必须同时支持：

```text
鼠标拖拽
触控拖动
鼠标滚轮
← →
键盘
```

键盘：

```text
Left
→ 上一个模块

Right
→ 下一个模块

Enter
→ 进入当前 Active Module
```

可以有非常克制的：

```text
←   →
```

辅助按钮。

不要破坏整体视觉。

---

# 二十四、首页状态区

轨道下面只保留：

```text
Context Status Panel
```

而且它只显示：

**当前中央 Active Module 的状态。**

例如 Active：

```text
ClawBot
```

显示：

```text
ClawBot

已连接账号
1

当前状态
已连接

当前 Agent
九璃喵
```

切换到：

```text
AgentCenter
```

状态区通过 Crossfade 更新：

```text
AgentCenter

已配置 Agent
3

正在运行
2

默认模型
DeepSeek
```

切换到：

```text
PersonalWeChat
```

显示：

```text
PersonalWeChat

当前连接
九璃

登录状态
在线

当前 Agent
九璃喵
```

如果未连接：

```text
当前连接
未登录
```

---

# 二十五、状态区和三星必须完全同步

状态来源：

```text
activeModule
```

禁止建立两个独立 Selection State。

必须：

```text
Orbit Active Module
        │
        ├── Card Interaction
        │
        └── Context Status Panel
```

共享同一个状态。

切换 Card：

```text
Status 同步切换。
```

---

# 二十六、首页背景

首页是真正完整的：

```text
九天宫阙 Spatial Hero
```

采用多层：

```text
Sky Layer
Cloud Layer Far
Mountain Layer
Palace Layer Far
Palace Layer Mid
Cloud Layer Near
Light / Particle Layer
Module Orbit
```

使用：

```text
2D artwork
CSS positioning
transform
parallax
```

即可。

不要第一阶段上完整 WebGL。

轻微鼠标移动：

```text
不同深度 Layer
产生 1–6px 不同位移
```

形成空气透视和纵深。

不能让背景明显跟着鼠标晃。

---

# 二十七、首页标题

不要放巨大的：

```text
JiuLi 九璃
```

压住整个背景。

品牌已经存在于 Header。

Hero 可以只有很克制的：

```text
九璃
JiuLi Agent Platform
```

甚至根据最终视觉可以完全不显示第二次 Logo。

重点应该留给三星系统。

---

# 二十八、从首页进入模块

用户中央选中：

```text
AgentCenter
```

点击：

```text
宫殿
或
进入 AgentCenter
```

页面执行：

```text
Active Card 向中央轻微推进
背景景深变化
Cloud Transition
↓
Router Navigation
↓
AgentCenter
```

整个过程：

```text
300–600ms
```

不要做 2 秒电影镜头。

效率优先。

Global Header 始终不消失。

---

# 二十九、模块页面重新加入 SideNav

三个模块内部允许左侧导航栏。

但是：

**不再存在一套所有模块通用的 SideNav。**

改成：

```text
Module Local Navigation
```

即：

```text
ClawBotSideNav
AgentCenterSideNav
PersonalWeChatSideNav
```

每个模块拥有自己的二级信息架构。

---

# 三十、SideNav 必须可折叠

桌面展开：

```text
240–260px
```

建议：

```text
248px
```

折叠：

```text
64–76px
```

建议：

```text
72px
```

顶部右侧：

```text
Collapse Button
```

点击：

```text
Expanded
⇄
Collapsed
```

Collapsed：

```text
只显示 Icon
```

Hover：

```text
Tooltip
```

保存用户选择：

```text
localStorage / user preference
```

刷新后保持。

---

# 三十一、SideNav 从 Header 下方开始

结构：

```text
┌───────────────────────────────────────────────┐
│               Global Header                   │
├────────────┬──────────────────────────────────┤
│ Local Nav  │                                  │
│            │          Module Content           │
│            │                                  │
└────────────┴──────────────────────────────────┘
```

SideNav 不得覆盖 Global Header。

---

# 三十二、模块所有权原则

一个功能只能归属于：

**主要负责它的模块。**

例如 Agent 配置：

```text
Prompt
Persona
Model
Memory
Tools
Runtime
Version
```

它们都属于：

```text
AgentCenter
```

因此：

**禁止在 ClawBot 编辑 Agent。**

**禁止在 PersonalWeChat 编辑 Agent。**

---

# 三十三、ClawBot 与 Agent 的关系

ClawBot 内：

允许：

```text
选择 Agent
绑定 Agent
更换 Agent
查看 Agent 名称
查看 Agent 状态摘要
```

禁止：

```text
编辑 Prompt
编辑 Model
编辑 Memory
编辑 Tools
修改 Agent Runtime
```

例如：

```text
默认 Agent
[ 九璃喵 ▼ ]

[前往 AgentCenter 编辑]
```

点击编辑：

```text
直接 deep-link 到：

AgentCenter
→ 九璃喵
```

不是在当前页面打开 Agent 编辑器。

---

# 三十四、PersonalWeChat 同理

PersonalWeChat：

允许：

```text
当前绑定 Agent
选择 Agent
Conversation Binding
群聊绑定
私聊绑定
```

禁止：

```text
Agent Prompt 编辑
Model 编辑
Tools 编辑
Memory 编辑
```

需要修改：

```text
→ 直接进入 AgentCenter
```

---

# 三十五、AgentCenter

只有 AgentCenter 可以负责：

```text
Agent 创建
Agent 删除
Agent 复制
Agent 修改
Persona
Prompt
Model
Memory
Tools
Runtime
Version
Debug
Channel Binding
```

AgentCenter 是：

**Agent Intelligence Owner**

---

# 三十六、模块内顶部导航和 SideNav 的职责必须分开

Global Header 中央：

```text
切换大模块
```

Local SideNav：

```text
切换当前模块内部功能
```

绝不混淆。

例如：

```text
Global Header

ClawBot | AgentCenter | PersonalWeChat
```

AgentCenter SideNav：

```text
Agents
Models
Memory
Tools
Runtime
Versions
Bindings
...
```

两者不是一个层级。

---

# 三十七、ClawBot 页面

当前 ClawBot UI 和功能已经基本满意。

因此：

**不要推翻重做。**

主要完成：

```text
1. 去除旧全局 SideNav
2. 换为 ClawBot Local SideNav
3. 接入新的 Global Header
4. 统一九天宫阙视觉
5. Agent 编辑能力彻底归 AgentCenter
6. 保留 Agent Selector
```

已有：

```text
扫码
连接
启动
重新登录
账号信息
Allowed Users
日志
消息处理
```

全部保留。

---

# 三十八、PersonalWeChat 页面

当前核心结构同样保留：

```text
实时微信客户端
账号信息
VIEW / MANUAL / AGENT
监听配置
Agent Binding
会话规则
最近事件
登录 / 退出 / 重启
```

主要变化：

```text
Global Header
+
PersonalWeChat Local SideNav
+
九天宫阙视觉统一
```

实时微信客户端仍然必须是视觉焦点。

不要让宫阙背景影响 Remote Desktop 阅读。

---

# 三十九、AgentCenter 页面

现有三栏：

```text
Agent List
Agent Workspace
Runtime Inspector
```

是正确的。

保留。

主要优化：

```text
新的 Global Header
AgentCenter Local SideNav
九天宫阙设计语言
更成熟的 Editing Surface
```

不要为了视觉把工作区做成花哨宫殿。

Agent 编辑区应该是：

```text
高可读
安静
精密
```

宫阙视觉主要出现在：

```text
背景
边界
空气感
光
层级
品牌细节
```

---

# 四十、视觉设计原则

整体关键词：

```text
九天宫阙
宏大
空灵
神圣
寂静
秩序
未来东方
```

主色：

```text
云白
石青
冷灰
墨青
淡金
```

禁止：

```text
大量纯金
大量大红
高饱和蓝紫
传统木纹
龙纹堆砌
游戏 HUD
廉价 Glassmorphism
```

---

# 四十一、Surface System

建立统一 Surface Token。

例如：

```text
Surface 0
纯背景 / 天空

Surface 1
轻玻璃工作区

Surface 2
浮层 Panel

Surface 3
Popover / Menu / Drawer
```

所有内容容器需要：

```text
足够对比度
适度 blur
极弱边框
非常克制的 shadow
```

不要所有 Card 都发光。

---

# 四十二、Adaptive Header Theme

Global Header 的布局永远不变。

但是可以根据页面背景：

```text
Light Glass
Cloud Glass
Dark Ink Glass
```

动态改变：

```text
background
backdrop-blur
foreground
border
```

要求：

**结构永远不变，只改变视觉 Theme Variant。**

---

# 四十三、动效体系

动效不应该只是：

```text
opacity
scale
```

建立统一 Motion Language：

```text
Cloud Reveal
Depth Shift
Soft Spring
Spatial Snap
Light Sweep
Mist Dissolve
```

但是：

```text
导航 150–250ms
Panel 200–320ms
Page 300–600ms
Orbit Snap 500–900ms
```

不要拖慢生产操作。

---

# 四十四、Reduce Motion

必须支持：

```css
@media (prefers-reduced-motion: reduce)
```

Reduce Motion：

```text
关闭自动 Orbit
关闭大型 Parallax
关闭大距离 Camera Motion
```

首页改为：

```text
静态中央模块
+
左右切换
```

功能完全不受影响。

---

# 四十五、三星系统的实现建议

如果当前项目为 React：

优先考虑现有依赖。

如果已经存在：

```text
Motion / Framer Motion
```

直接使用。

不要重复增加动画库。

推荐状态：

```ts
rotation
activeIndex
isDragging
isHovering
isFocused
autoRotateEnabled
```

位置计算：

```text
cardAngle =
index * 120 + rotation
```

空间位置：

```text
x = radiusX * sin(angle)
z = radiusZ * cos(angle)
y = smallVerticalOffset
```

再根据 Z：

```text
scale
opacity
blur
zIndex
```

Card 自身：

```text
counter rotate
```

保证永远朝 Camera。

---

# 四十六、不要为了首页第一阶段引入大型 3D Runtime

默认：

```text
CSS 3D
+
Motion
```

已经足够。

只有未来真正制作：

```text
可进入式宫殿
真实三维建筑
动态 Camera World
```

才考虑 Three.js / R3F。

当前阶段不需要。

---

# 四十七、移动端降级

桌面端：

```text
3D Orbit
```

移动端不要硬塞复杂 3D。

改为：

```text
Horizontal Snap Carousel
```

一次一个主模块。

左右露出少量相邻模块。

支持：

```text
Swipe
Snap
Tap
```

视觉仍然使用相同宫殿 Artwork。

---

# 四十八、禁止 UI 重构导致功能回退

这是本次任务的最高工程约束之一。

本项目：

**业务能力已经完成。**

UI 重构不能：

```text
删 API
删 Route
删状态
删数据库字段
删消息逻辑
删账号逻辑
删 Agent Runtime
删 PersonalWeChat 功能
删 ClawBot 功能
```

---

# 四十九、允许为 UI 重构连接层

“不允许丢功能”不代表：

```text
不能重构任何代码。
```

如果新 UI 要求：

```text
原来的一个页面
↓
拆成多个模块
```

允许修改：

```text
Frontend State Layer
Router
ViewModel
API Adapter
Component Composition
Feature Module
```

但是：

```text
后端业务 Contract
必须保持兼容。
```

如果确实必须修改 Contract：

必须：

```text
同时修改调用方
增加迁移层
完成测试
```

不能留下半断链路。

---

# 五十、重构前先生成 Feature Preservation Matrix

开始修改前：

扫描整个项目。

生成：

```text
docs/UI_REFACTOR_FEATURE_MATRIX.md
```

格式：

```text
Feature
Current Route
Current Component
Current API
Owner Module
New Route
New Component
Migration Type
Regression Test
```

例如：

```text
ClawBot QR Login
→ ClawBot
→ KEEP

Agent Prompt Editing
→ 当前混在 ClawBot
→ AgentCenter
→ MOVE UI ONLY

PersonalWeChat Remote View
→ PersonalWeChat
→ KEEP

Agent Binding
→ ClawBot / PersonalWeChat
→ KEEP SELECTOR
→ EDITING MOVES TO AgentCenter
```

任何现有功能必须在矩阵中有明确去向。

禁止：

```text
不知道这是什么
→ 删除
```

---

# 五十一、先建立视觉 Shell，再迁移页面

推荐执行顺序：

```text
Phase 1
完整审计现有页面 / Route / API / State

Phase 2
品牌 MiaoMiao → JiuLi

Phase 3
建立 GlobalHeader / JiuLiAppShell

Phase 4
建立模块级 Routing

Phase 5
首页去除 SideNav

Phase 6
实现 TriModuleOrbit

Phase 7
实现 Context Status Panel

Phase 8
实现 Module Switcher

Phase 9
建立 Module Local SideNav

Phase 10
迁移 ClawBot UI

Phase 11
迁移 PersonalWeChat UI

Phase 12
迁移 AgentCenter UI

Phase 13
统一九天宫阙 Visual System

Phase 14
完善 Notification / Search / Account Shell

Phase 15
Responsive / Accessibility

Phase 16
Regression Test

Phase 17
Production Build
```

---

# 五十二、域名迁移

目标正式域名：

```text
jiuli.yoloong.com
```

但是不要在 UI 重构时简单全局：

```text
replace("miaomiao", "jiuli")
```

先检查：

```text
Frontend Public URL
API Base URL
WebSocket URL
Nginx
CORS
CSRF Trusted Origin
Cookie Domain
OAuth Callback
QR Callback
Remote Desktop Proxy
Static Assets
Environment Variables
Canonical URL
PWA Manifest
```

品牌域名和内部服务地址是两个概念。

如果：

```text
内部 API 没必要改
```

则不要为了品牌迁移修改。

建议最终使用配置：

```text
PUBLIC_APP_NAME=JiuLi
PUBLIC_APP_NAME_ZH=九璃
PUBLIC_APP_URL=https://jiuli.yoloong.com
```

---

# 五十三、旧域名

如果生产环境允许：

```text
miaomiao.yoloong.com
```

在迁移期：

```text
301 / 308
→ jiuli.yoloong.com
```

不要立即让旧地址完全失效。

除非当前部署策略明确要求直接删除。

---

# 五十四、测试要求

UI 重构完成后必须验证至少：

## Global

```text
首页
Global Search
Notifications
Account Menu
跨模块切换
浏览器刷新
Deep Link
Back / Forward
```

## ClawBot

```text
扫码
保存
重新登录
启动
消息接收
消息回复
Allowed Users
Agent 选择
日志
```

## PersonalWeChat

```text
扫码登录
登录保持
退出账号
重新登录
Remote Desktop
VIEW
MANUAL
AGENT
监听
回复
群聊
Agent Binding
```

## AgentCenter

```text
Agent 创建
编辑
保存
复制
版本
Model
Memory
Tools
Runtime
Channel Binding
```

---

# 五十五、视觉回归测试

至少测试：

```text
1920×1080
1600×900
1440×900
1366×768
Tablet
Mobile
```

重点检查：

```text
Global Header 不位移
Orbit 不裁切
宫殿 Card 不压文字
Module Switcher 不溢出
SideNav 折叠正常
工作区没有被背景降低可读性
```

---

# 五十六、最终信息架构

最终产品应当形成：

```text
                       JiuLi / 九璃
                            │
                     Global App Shell
                            │
          ┌─────────────────┼─────────────────┐
          │                 │                 │
       ClawBot         AgentCenter      PersonalWeChat
          │                 │                 │
   Local SideNav      Local SideNav      Local SideNav
          │                 │                 │
          └─────────────────┼─────────────────┘
                            │
                       Shared Core
```

首页则是：

```text
                       Global Header
                            │
                     九天宫阙世界空间
                            │
                       TriModuleOrbit
                            │
         ┌──────────────────┼──────────────────┐
         │                  │                  │
      ClawBot          AgentCenter       PersonalWeChat
                            │
                   Context Status Panel
```

---

# 五十七、必须理解的产品逻辑

Global Header：

```text
我现在在哪个平台。
```

Module Switcher：

```text
我要去哪个核心模块。
```

Local SideNav：

```text
我在当前模块里做什么。
```

Agent Binding：

```text
这个 Channel 使用哪个 Agent。
```

AgentCenter：

```text
这个 Agent 到底是什么、有什么能力。
```

它们不是同一个导航层级。

---

# 五十八、最终设计原则

这次不要再生成一个：

```text
“九天宫阙皮肤的后台管理系统”
```

真正目标是：

**把九天宫阙变成九璃自身的空间交互语言。**

首页：

```text
空间感
世界观
三星系统
模块选择
```

业务页面：

```text
效率
信息层级
专业操作
```

两者共享：

```text
同一个 Header
同一个 Design System
同一个 Brand Language
```

但不能为了视觉统一，让所有页面都长得一样。

首页应该具有：

```text
品牌冲击力。
```

AgentCenter 应该具有：

```text
专业编辑效率。
```

ClawBot 应该具有：

```text
连接管理效率。
```

PersonalWeChat 应该具有：

```text
实时客户端控制效率。
```

---

# 五十九、执行要求

不要只给设计方案。

需要实际：

```text
审计现有代码
建立 Feature Matrix
建立 Design Tokens
重构 App Shell
完成新 Header
完成首页三星系统
完成 Local SideNav
迁移三个模块
保持所有功能
完成测试
执行 Production Build
```

优先调用项目中已经存在的：

```text
UI Design Skill
Frontend Skill
Accessibility Skill
Testing Skill
```

在架构边界明确的前提下允许自主优化具体实现。

不要机械照抄本提示中的尺寸或目录。

但是以下内容属于不可修改的产品要求：

```text
品牌改为 九璃 / JiuLi

主域名改为 jiuli.yoloong.com

Global Header 永久存在

首页没有左侧 SideNav

首页只有三个核心模块

首页采用三星 Orbital Module Selector

只有中央 Active Module 可点击

轨道可拖动并进行 120° Snap

底部状态与 Active Module 同步

模块页拥有各自独立可折叠 SideNav

Header 中央负责三个核心模块快速切换

ClawBot / PersonalWeChat 只能绑定 Agent

Agent 的具体编辑只能在 AgentCenter

当前已经完成的功能不得因 UI 重构而丢失
```

最终产物不应该看起来像一个 Demo。

目标是：

> **JiuLi / 九璃正式生产版本的完整 UI。**