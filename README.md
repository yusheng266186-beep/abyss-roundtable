<div align="center">

# 深渊圆桌 · 盐湖之下

### **ABYSS ROUNDTABLE · BENEATH THE SALT LAKE**

<sub>多大模型心理博弈剧场 · 零构建 WebGL2 实时渲染 · 物理三轨隔离 · 教室白板跨端放映</sub>

<br />

<p>
  <a href="https://yusheng266186-beep.github.io/abyss-roundtable/"><img src="https://img.shields.io/badge/LIVE_DEMO-GITHUB_PAGES-0e4d5e?style=flat-square&labelColor=131d25" alt="Live Demo" /></a>
  <a href="https://github.com/yusheng266186-beep/abyss-roundtable/releases/tag/v1.0.0"><img src="https://img.shields.io/badge/RELEASE-v1.0.0-1f3442?style=flat-square&labelColor=131d25" alt="Release v1.0.0" /></a>
  <img src="https://img.shields.io/badge/RUNTIME-NODE.JS_%E2%89%A522-1f3442?style=flat-square&labelColor=131d25" alt="Node.js >= 22" />
  <img src="https://img.shields.io/badge/FRONTEND-ZERO_BUILD_WEBGL2-1f3442?style=flat-square&labelColor=131d25" alt="Zero Build WebGL2" />
  <img src="https://img.shields.io/badge/TESTS-336_PASSING-1a4239?style=flat-square&labelColor=131d25" alt="Tests 336 Passing" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-3a3125?style=flat-square&labelColor=131d25" alt="MIT License" /></a>
</p>

<p>
  <a href="https://yusheng266186-beep.github.io/abyss-roundtable/">在线全功能演示</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#01--实况巡礼与高清演示">实况演示</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#02--核心架构与工程设计">核心架构</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#03--十席巅峰演进赛实证战报">十局实证战报</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#04--本地部署与工作流">本地部署</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="docs/frontend-backend-contract.md">契约规范</a>
</p>

<br />

<img src="docs/showcase/01-hero-stage.png" alt="深渊圆桌 · 盐湖之下主舞台：3号女巫诈跳预言家与水下倒影心声" width="100%" />

<sub>图 1 / 实录截帧（M7 第 1 天竞选）：3 号 GPT-5.6 Luna 以绯红大衣自称预言家并给 8 号发“好人牌”，盐湖水面下同时映出她的真实底牌——女巫毒药瓶，下方导演私密心声揭示其借首夜银水诈跳、逼迫真预言家现身的完整心理推演。</sub>

</div>

---

## 序言 · 设计哲学

多数开源多智能体狼人杀停留在“终端日志拼接 + 公共上下文共享”的原型阶段：界面缺乏观演层次，模型容易发生信息串台，高阶推理模型往往把博弈打成按部就班的“逻辑找漏洞辩论赛”，且依赖第三方 API 中转，成本与账号风控风险难以支撑真实课堂长期使用。

**《深渊圆桌 · 盐湖之下》** 以“影院级视听剧场 × 密码学级信息隔离 × 心理博弈论工程 × 教室白板轻量化跨端放映”为四条主轴，从协议内核到渲染管线进行了端到端重构：

| 常见多智能体博弈痛点 | 本项目的架构解法 |
| :--- | :--- |
| 终端文本刷屏，缺乏空间秩序与情绪张力 | **零构建、零 npm 依赖的原生 WebGL2 剧场**：4K 对称男女立绘、实时镜面盐湖与水下倒影、12 套手绘流体特效、三字体视觉层级与低饱和矿物晶体时间轴。 |
| 上下文混传或依赖前端隐藏实现“伪隔离” | **物理三轨记忆屏障**：`public`（共屏盲猜）/ `director`（上帝全知）/ `seat`（真人私屏）在离开裁决引擎前完成物理投影，私密密谋、心声与未结清暗投绝不进入非授权通道。 |
| 推理模型收敛为“保守律师”，首夜必救、必空守、绝不自刀 | **心理博弈工程 v3**：六大身份独立使命、每局隐秘博弈倾向随机签、击穿四大预训练定式、AI 视野自然信息迷雾、三轮完整复盘记忆包与 v3 反保守评分激励。 |
| 纯文本观演难以进入教室大屏与互动课堂 | **本地 Ming-3.0 零样本情感原声**：13 条自然参考声纹、14 种微语气标签、逐句分句时间戳同步，全链路强制性别、背影与声线一致；法官「灵决冥」专属旁白。 |
| 反代模型易遭封控，教室白板配置门槛高 | **420 KB 单文件 HTML + 腾讯云 COS/SCF 零反代中继 + 100 秒单次 TOTP 遥控**：仅同步本机已结清的结果帧与 M4A 压缩音频，零模型反代、远程与本机 100% 功能对齐。 |

---

## 01 · 实况巡礼与高清演示

> **交互式在线实景站**：[https://yusheng266186-beep.github.io/abyss-roundtable/](https://yusheng266186-beep.github.io/abyss-roundtable/)  
> 站点静态托管于 GitHub Pages，零后端直开，内嵌两局完整十席巅峰实录（双轨快照 + 全量 M4A 压缩原声）与十局演进合集交互总榜。打开即自动载入 **M7《女巫诈跳三方混战流徽》** 全知导演轨，可自由切换 **上帝透视 / 学生盲猜 / 身份倒影 / 导演心声**、展开 **战局卷宗与关系星盘**、直达 **盐湖真相复盘馆**，并在剧场大厅切换 **M10《狼队加时重投 · 同局双 96 分收官战》**。

<div align="center">
  <img src="docs/showcase/demo-preview.gif" alt="深渊圆桌 35 秒全景演示预览" width="92%" />
  <br />
  <sub>图 2 / 全流程交互预览动图 · 1080p 含真实 Ming-3.0 情感原声完整视频见 <a href="https://github.com/yusheng266186-beep/abyss-roundtable/releases/download/v1.0.0/abyss-roundtable-demo.mp4">Release v1.0.0 视频附件（6.4 MB）</a></sub>
</div>

---

## 02 · 核心架构与工程设计

### 系统全景拓扑

```mermaid
flowchart LR
  subgraph Host["本机导演主机 · macOS / Node.js >= 22"]
    direction TB
    Engine["GameEngine V2 异步裁决引擎<br/>无限思考 · 规则纯核 · 狼队加时重投"]
    Barrier["MemoryBarrier 物理记忆屏障<br/>六身份隔离 · 自然信息迷雾 · 隐秘倾向"]
    CLI["四路原生 CLI 路由<br/>Codex 隔离池 / AGY / CodeBuddy / 豆包"]
    TTS["Ming-3.0 MLX 情感语音守护进程<br/>13 条自然声纹 · 14 种语气标签 · 分句时钟"]
    Mem["跨局完整记忆库<br/>最近 3 局全景复盘 + 12 条通用心得"]
    Hub["SessionHub 三轨分流<br/>public / director / seat + 增量录播"]

    Engine <--> Barrier
    Barrier <--> CLI
    Engine --> TTS
    Engine <--> Mem
    Engine --> Hub
  end

  subgraph LocalUI["局域网双屏与真人入席"]
    DirectorPage["本机导演台<br/>一次性 ?boot= 引导码"]
    BlindScreen["教室共屏 / 学生盲猜<br/>仅公开轨 · 支持局中接管"]
    SeatScreen["真人手机私屏<br/>独立凭证 · 暗投草稿防窥"]
  end

  subgraph Cloud["零反代云中继 · 腾讯云 COS + SCF"]
    Bridge["CloudBridge 增量同步<br/>仅推结清帧 + FFmpeg M4A 压缩 90%"]
    COS["私有 COS 桶<br/>公开轨 / 导演私轨 / 12h 签名素材"]
    SCF["无状态 SCF 网关<br/>100s 单次 TOTP 防重放 · 遥控回执"]
  end

  subgraph Whiteboard["教室白板与静态演示"]
    SingleHTML["420 KB 单文件白板 HTML<br/>双击即用 · TOTP 解锁 100% 全功能"]
    Pages["GitHub Pages 静态演示站<br/>离线双轨实录 + 原声 + 交互总榜"]
  end

  Hub --> DirectorPage
  Hub --> BlindScreen
  Hub --> SeatScreen
  Hub --> Bridge --> COS <--> SCF <--> SingleHTML
  Hub -. 静态打包 .-> Pages
```

---

### 一、零构建 WebGL2 东方盐湖剧场美学

前端不引入任何构建器或重型框架，完全基于 **原生 ES Modules + WebGL2 + Canvas 2D + SVG** 构建：

- **镜面盐湖与水下倒影管线**（[salt-lake-gl.js](web/js/salt-lake-gl.js)、[lake-fx.js](web/js/lake-fx.js)）：全屏 16∶9 舞台，角色背影立于盐湖水镜之上。开启上帝透视时，水面倒影实时浮现对应席位的真实身份图腾与手绘流体特效；切回学生盲猜时，水下全部私密元素瞬间清场归零。
- **性别、背影与声线全链路绑定**：内置 10 张 4K 无损透明男女对称背影立绘与 12 套手绘流体特效贴图（狼爪、冰盾、毒瓶、金血查验、碎盾奶穿、血月蚀日）。每局独立随机抽签性别，严格匹配同性别背影立绘与声纹，杜绝声影错配。
- **三字体视觉均衡体系**（[salt-lake.css](web/salt-lake.css)）：阶段主标题与核心控件采用宋体，导演水下心声采用楷体，长篇发言正文采用高可读无衬线体，统一校准三套字体的字重、字号与基线，适配教室远距离大屏。
- **双层演播时间轴与低饱和矿物晶体**：时间轴下方以克制的盐湖矿物菱形晶体标注放逐、枪决、技能、密谋与终局节点，支持单点跳转、0.5× / 1× / 2× 倍速与跳过等待幕。

<div align="center">
  <table>
    <tr>
      <td width="50%">
        <img src="docs/showcase/02-night-plot.png" alt="暗夜狼队加时第3轮密谋" />
        <p align="center"><sub><b>暗幕 · 狼队加时第 3 轮密谋（M10 第 3 夜）</b><br/>两狼初投平票后自动触发加时一轮对话对齐口径</sub></p>
      </td>
      <td width="50%">
        <img src="docs/showcase/05-finale-ceremony.png" alt="血月淹没盐湖终局仪式" />
        <p align="center"><sub><b>终局仪式 · 血月淹没盐湖（M7 狼人胜）</b><br/>阵营专属收束视觉与全席身份翻牌落幕</sub></p>
      </td>
    </tr>
  </table>
</div>

---

### 二、物理级三轨记忆隔离与确定性规则纯核

前后端共享同一份规则纯核（[web/js/protocol.js](web/js/protocol.js)），由后端记忆屏障（[server/memory-barrier.js](server/memory-barrier.js)）与三轨会话中心（[server/session-hub.js](server/session-hub.js)）保证物理隔离：

```mermaid
sequenceDiagram
  autonumber
  participant W1 as 狼人 A（队序 1）
  participant W2 as 狼人 B（队序 2）
  participant Eng as GameEngine + MemoryBarrier
  participant Pub as 公开轨（学生盲猜 / 观众）
  participant Dir as 导演轨（上帝透视）

  Eng->>Pub: 仅推送「第 N 夜 · 天黑了」单幕（无任何私密字段）
  Eng->>W1: 密谋第 1 轮（仅见本席底牌与历史密谋）
  W1-->>Eng: 提交密谋（不广播给非狼席位）
  Eng->>W2: 密谋第 1 轮（附带 W1 已定案前序原话，不含私记）
  W2-->>Eng: 接话协同，完成两轮顺序密谋
  par 同时暗投刀票
    Eng->>W1: 暗投目标（含自刀 / 同伴 / 弃票）
    Eng->>W2: 暗投目标（互不可见）
  end
  alt 最高正票并列（实证于 M10 第 3 夜 4→9 / 8→10）
    Eng->>W1: 公开初票与并列目标 → 启动加时第 3 轮密谋
    Eng->>W2: 接话妥协对齐 → 最终重投一次
  end
  Eng->>Dir: 整夜结清后单幕投影（含初票分歧、加时重投、守/验/救/毒全链）
  Eng->>Pub: 黎明统一公告出局名单（绝不泄露夜间行动与刀源）
```

- **全链路无限思考不限时**：彻底移除 CLI 思考超时、账号池排队超时、润色超时与语音合成超时，允许 `xhigh` / `max` 推理模型从容完成多轮深度推演，不因慢思考被强行截断或弃票。
- **战局卷宗（上帝透视）与 7+4 语义关系星盘**：战局卷宗实时归档逐夜狼刀、初票分歧与加时重投统一、守卫守护、预言家查验及女巫用药；关系星盘严格区分**放逐 / 竞选 / 警长 ×1.5 / 改投 / 支持 / 质疑 / 枪决**与**落刀 / 守护 / 查验 / 救毒**共 11 种高对比语义弧线，完整还原全场票型与站边演变。

<div align="center">
  <table>
    <tr>
      <td width="50%">
        <img src="docs/showcase/03-dossier-godview.png" alt="战局卷宗上帝透视逐夜暗战" />
        <p align="center"><sub><b>战局卷宗 · 逐夜暗战（M10 第 3 天上帝透视）</b><br/>完整呈现第 3 夜初票分歧、加时重投统一与全神职夜间动作</sub></p>
      </td>
      <td width="50%">
        <img src="docs/showcase/04-constellation.png" alt="关系星盘与历轮票型" />
        <p align="center"><sub><b>关系星盘与历轮票型（7+4 语义图谱）</b><br/>清晰分辨警徽 1.5 倍权重、改票轨迹、站边阵营与夜间技能链路</sub></p>
      </td>
    </tr>
  </table>
</div>

---

### 三、破除“逻辑辩论赛死锁”的 AI 心理博弈工程（v3）

基于两轮共 20 局锦标赛的实证数据分析，我们定位并系统性解决了高阶推理模型在狼人杀中的四大保守死锁（全员法庭式抠字眼辩论、100% 首夜女巫救人、100% 首夜守卫空守、0% 狼人自刀与 0% 好人假穿身份）：

1. **六大身份独立使命注入（`roleMission`）**：按底牌动态注入狼人、预言家、女巫、守卫、猎人、平民的专属战略使命，严格隔离他席，不写死具体打法脚本，唤醒平民争权、神职反猜与狼队舆论操控意识。
2. **每局隐秘博弈倾向（`INSTINCTS`）**：在 [game-engine.js](server/game-engine.js) 的发牌末尾追加独立随机抽签（*高风险豪赌 / 虚实钓鱼 / 强压抢权 / 反常潜行*），仅本席可见且明确非硬性剧本，打破全桌同质化“律师 Minimax 人格”。
3. **击穿预训练教科书定式与松绑字面一致条款**（[prompts.js](server/prompts.js)）：用纯通俗大白话点破“首夜必救 / 必空守 / 绝不敢对自己人落刀 / 只有预言家和狼才敢跳预言家”的惯性公式，明确区分“无计划糊涂露馅”与“有预谋的战术烟雾弹与翻牌收网”，全链路禁用晦涩黑话。
4. **AI 视野自然信息迷雾（`fogPublicView`）**：仅作用于发给 AI 模型的 `userPrompt` 公开历史序列化层，**零修改录像、观众视图与复盘材料**——自第 3 天起，早于前一天的普通发言自动衰减为保留立场与提及座号的模糊记忆，完整保留票型、公告、遗言与近期发言，阻止模型把前几天的逐字稿当证词逐字查重。
5. **三轮完整跨局记忆包与公平加权评分 `v3`**（[model-memory.js](server/model-memory.js)、[scoring.js](web/js/scoring.js)）：
   - 赛后全知复盘产出 **公开发言 `speech` + 给下一局自己的深度反思 `reflection` + 通用心得 `lessons`**，连同最近 3 局完整战报与其他 9 席的赛后总结注入下一局私有经验（严格过滤提示词注入并隔离历史座号）；
   - `v3` 评分激励校准：女巫首夜救平民降至 `+2`（首夜救神 `+6`，次夜起 `+12`）；新增**狼人自刀骗药 `+8`**并微调纯潜伏上限；**守卫首夜神守 `+16`**；**平民及其他神职当选警长同样 `+3`（`带队夺徽`）**；同时无损保留已归档 `v2` 历史合集分值，确保旧赛季榜单零漂移。

---

### 四、多 CLI 零反代直连与 Ming-3.0 零样本情感原声

- **四路官方原生 CLI 路由**（[server/cli/](server/cli/)）：直连 OpenAI Codex、Antigravity (`agy`)、CodeBuddy、豆包四路 CLI，支持每席独立主备路由与思考档位（`high` / `xhigh` / `max`）；内置多 `CODEX_HOME` 物理隔离账号池、全局文件锁串行轮换、额度耗尽自动切换及断点重试（已定案同组结果完整保留）。
- **本地 Ming-3.0 零样本情感语音守护进程**（[server/tts_daemon.py](server/tts_daemon.py)）：Apple Silicon MLX 本地常驻推理，13 条慢速质检自然声纹（6 男 + 6 女 + 灵决冥法官）配合 7 种情绪与 14 种微语气标签（`[Breathing]`、`[Sigh]`、`[Laughter]`、`[Question-huh]` 等，朗读引擎独享、屏幕文本与历史记录自动剥离），输出逐句分句时钟以驱动舞台精准同步。

---

### 五、教室白板全生态：420 KB 单文件 HTML + 零反代云中继 + 100s 单次 TOTP

为了在本机 Mac 运行满血模型与本地 GPU 语音的同时，于任意教室白板实现零门槛高清直播与远程遥控，项目设计了**零反代异步云中继架构**（[cloud/](cloud/)、[scripts/](scripts/)）：

```mermaid
sequenceDiagram
  participant Home as 本机导演主机
  participant COS as 私有腾讯云 COS
  participant SCF as 无状态 SCF 网关
  participant Board as 教室白板（420 KB 单文件 HTML）

  Note over Home,COS: 绝不反代任何大模型 API，彻底规避账号风控与高额流量费用
  Home->>COS: 增量推送已结清 JSON 帧 + FFmpeg 硬件压缩 M4A（体积压缩约 90%）
  Board->>SCF: 公开请求 GET /public/state · /public/series · /public/replays
  SCF-->>Board: 返回脱敏公开帧与短时只读预签名直链
  Note over Board,SCF: 教师需要开启上帝透视或遥控开局 / 倍速时
  Board->>SCF: POST /teacher/unlock { 6位 TOTP 动态码 }
  SCF->>COS: 原子条件写防重放（100 秒窗口内单次有效）
  SCF-->>Board: 签发 12 小时标签页独立票据（Bearer Token）
  Board->>SCF: 实时解锁上帝透视 / 身份倒影 / 心声与遥控指令
  Home->>COS: 异步轮询消费指令并写回独立回执
```

- **420 KB 单文件教室白板**：`npm run pack:html` 将完整前端 JS/CSS 内联为单个 HTML 文件（`dist/深渊圆桌-教室白板.html`），无需安装 Node.js 或配置环境，拷贝至教室白板双击即可运行，全部 4K 静态原画由私有 COS 签名分发。
- **离线便携白板包**：`npm run pack:whiteboard -- --with-offline-series <合集ID>` 打包断网可播的 Windows / macOS 双击便携包，支持 HTTP `Range` 分段拖拽播放，Windows 未安装 Node.js 时自动回退原生 PowerShell HTTP 服务。
- **远端与本机 100% 功能对齐**：动态码解锁后，时间轴矿物晶体、上帝透视、身份倒影、水下心声、战局卷宗、跨局经验库、补跑复盘与自由组局遥控与本机导演台完全一致。

---

## 03 · 十席巅峰演进赛实证战报

清空并归档旧记忆后，由 **9 款 GPT（Sol/Astra `xhigh` · Terra/Luna `max`）+ 混元 Hy4.1（`high`）** 携带最近三局完整复盘记忆包连续对弈十局（**好人 8 胜 / 狼人 2 胜**，场均 **3.2 轮**，产出 **698 段原声**、**100/100 赛后深度反思**、**14 场焦点对质**）：

<div align="center">
  <table>
    <tr>
      <td width="50%">
        <img src="docs/showcase/06-finale-report.png" alt="盐湖真相复盘馆与命运牌阵" />
        <p align="center"><sub><b>盐湖真相复盘馆（M7 终局）</b><br/>MVP 96·S 荣誉条、全席命运牌阵与 10 席原声复盘连播</sub></p>
      </td>
      <td width="50%">
        <img src="docs/showcase/07-series-leaderboard.png" alt="十席巅峰演进赛综合实力排行榜" />
        <p align="center"><sub><b>十席巅峰演进赛 · 完整记忆十局合集总榜</b><br/>双阵营贝叶斯平滑加权综合实力分与荣耀三甲跨局心得</sub></p>
      </td>
    </tr>
  </table>
</div>

### 十席综合实力排行榜

| 排名 | 模型（思考强度） | 综合实力分 | 评级 | 均衡分 | 荣誉分 | 原始均分 | 总胜率 | 好人战绩 | 狼人战绩 | MVP / SVP | 最高 / 最低 |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1** | **GPT-6.3 Astra** (`xhigh`) | **88.9** | **A+** | 86.5 | +2.4 | 88.0 | 80% (8/10) | 8/10 (88.0) | — | **3** / 0 | 94 / 70 |
| **2** | **GPT-6 Sol** (`xhigh`) | **87.9** | **A+** | 86.8 | +1.1 | 87.5 | 70% (7/10) | 6/7 (86.7) | 1/3 (89.3) | 1 / 1 | **96** / 79 |
| **3** | **GPT-6 Astra** (`xhigh`) | **86.7** | **A+** | 85.0 | +1.7 | 86.3 | 50% (5/10) | 4/5 (84.0) | 1/5 (88.6) | 1 / **3** | **96** / 74 |
| **4** | **GPT-6.2 Sol** (`xhigh`) | **85.4** | **A+** | 83.5 | +1.9 | 83.8 | 70% (7/10) | 5/5 (83.2) | 2/5 (84.4) | 2 / 1 | **96** / 70 |
| **5** | **GPT-6.1 Sol** (`xhigh`) | **84.6** | **A+** | 84.6 | +0.0 | 84.9 | 80% (8/10) | 7/8 (85.3) | 1/2 (83.5) | 0 / 0 | 94 / 72 |
| **6** | **GPT-6.2 Astra** (`xhigh`) | **83.9** | **A+** | 82.3 | +1.6 | 81.4 | 80% (8/10) | 8/10 (81.4) | — | 2 / 0 | **96** / 65 |
| **7** | **GPT-6.1 Terra** (`max`) | **83.9** | **A+** | 83.3 | +0.6 | 83.3 | 60% (6/10) | 6/8 (83.3) | 0/2 (83.5) | 0 / 2 | 92 / 71 |
| **8** | **GPT-6 Luna** (`max`) | **81.8** | **A** | 80.4 | +1.4 | 80.4 | 30% (3/10) | 2/3 (79.0) | 1/7 (81.0) | 1 / 2 | **96** / 59 |
| **9** | **混元 Hy4.1** (`high`) | **80.7** | **A** | 80.4 | +0.3 | 80.2 | 40% (4/10) | 4/6 (79.0) | 0/4 (82.0) | 0 / 1 | 90 / 61 |
| **10** | **GPT-5.6 Luna** (`max`) | **78.2** | **A** | 78.2 | +0.0 | 77.0 | 60% (6/10) | 6/8 (76.9) | 0/2 (77.5) | 0 / 0 | 89 / 58 |

### 代表性高光实录（Pages 演示站支持原声直看）

- **六职大满贯 MVP**：预言家（M2 / M9）、女巫（M1 / M4）、守卫（M8 / M10）、猎人（M6）、平民（M5）、狼人（M3 / M7）全部 6 种身份均有 MVP 诞生，**6 人次并列 96 分单局最高纪录**。
- **M7 · 女巫诈跳预言家三方混战（[在线直看 M7](https://yusheng266186-beep.github.io/abyss-roundtable/?game=f7a00ff2-4ebe-4560-a445-0f6ba9f3014c&view=director)）**：3 号女巫 `GPT-5.6 Luna` 首日借首夜救下的 8 号假跳预言家，引发真预言家与悍跳狼三方对跳、警徽 2∶2 流徽与首日放逐 4∶4 平安日；最终 6 号狼 `GPT-6 Astra` 以 96 分完成逆转屠民。
- **M10 · 狼队加时第 3 轮重投 + 同局双 96 分（[在线直看 M10](https://yusheng266186-beep.github.io/abyss-roundtable/?game=c8cca9a6-881b-43f4-95df-11dd4714fcf8&view=director)）**：第 2 夜 5 号守卫 `GPT-6.2 Astra` 精准守住真预言家；第 3 夜两狼刀票出现 `4→9 / 8→10` 平票，首次实战触发加时第 3 轮密谋并统一重投撕徽；终局守卫与预言家同局双双砍下 96 分。
- **神职协同表现**：守卫累计 **7 次精准挡刀**（M6～M10 连续五局有神守，M8 `GPT-6 Sol` 两夜连守获 96 分 MVP）；猎人 **3 枪 100% 命中狼人**；首夜解药 **10/10 救下好人**（含 M2 女巫首夜精准自救）。

---

## 04 · 本地部署与工作流

### 环境要求

- **运行时**：Node.js `>= 22`（推荐 Node.js `24`）；前端零构建、零第三方包依赖。
- **模型通道（按需安装登录）**：OpenAI Codex CLI、Antigravity (`agy`)、CodeBuddy 或豆包 CLI，席位与主备路由配置见 [config/roster.json](config/roster.json)；可通过 `CODEX_BIN`、`AGY_BIN`、`CODEBUDDY_BIN`、`DOUBAO_BIN` 与 `CODEX_POOL_SCRIPT` 指定自定义路径。
- **情感原声（可选）**：Apple Silicon Python 环境缓存 `mlx-community/Ming-3.0-tts-0.5B-bf16`（通过 `WEREWOLF_TTS_PYTHON` 或 `WEREWOLF_TTS_URL` 指定）；缺省时自动降级为纯字幕演播，也可通过 `WEREWOLF_TTS_DISABLED=1` 显式关闭。

### 本机启动与局域网联机

```bash
git clone https://github.com/yusheng266186-beep/abyss-roundtable.git
cd abyss-roundtable

# 命令行启动（终端打印一次性导演入口 /?boot=...）
npm start

# macOS 一键启动器（自动检测端口并唤起导演页）
./start-arena.command

# 教室局域网联机（支持学生移动设备独立私屏入席）
HOST=0.0.0.0 PORT=3900 ./start-arena.command
```

> **安全边界提示**：导演授权通过一次性 `?boot=` 兑换并仅保存于当前标签页 `sessionStorage`，兑换后 URL 自动清除。教室投屏请务必使用「剧场大厅 → 联机演播台」生成的独立**学生盲猜共屏链接**，切勿直接投屏导演页或真人私屏链接。

### 云中继部署与白板打包

```bash
# 1. 复制脱敏模板并填写私有腾讯云 COS / SCF / TOTP 配置（已被 .gitignore 忽略）
cp .env.cloud.example .env.cloud.local

# 2. 部署预演（零公网请求，核对压缩包与白名单校验）
npm run cloud:dry-run

# 3. 同步静态原画、压缩录像与系列赛合集至私有 COS
npm run cloud:sync-assets
npm run cloud:sync

# 4. 启动本机导演主机 + 云端遥控推流中继
npm run cloud:host

# 5. 生成 <450 KB 单文件教室白板 HTML（拷贝至白板双击即用）
npm run pack:html

# 6. 生成离线便携白板包（含压缩音频与 Windows / macOS 双启动器）
npm run pack:whiteboard -- --with-offline-series gpt9-hy41-evolution-10games

# 7. 生成 GitHub Pages 静态演示站产物（dist/pages/）
npm run pack:pages

# 8. 查看当前 6 位老师遥控 TOTP 动态码与剩余有效秒数
npm run totp
```

---

## 05 · 目录结构总览

```text
abyss-roundtable/
├── web/                          # 零构建前端剧场（原生 ES Modules + WebGL2 + Canvas 2D）
│   ├── index.html                # 16∶9 盐湖舞台入口
│   ├── salt-lake.css             # 东方微光玻璃质感、三字体层级与低饱和矿物晶体样式
│   ├── assets/                   # 4K 对称男女立绘、12 套流体 VFX 贴图、13 条法官旁白与音效
│   └── js/
│       ├── protocol.js           # 前后端同源 V2 规则纯核与三轨投影定义
│       ├── salt-lake-gl.js       # WebGL2 盐湖镜面、人物立绘与动态姿势渲染引擎
│       ├── lake-fx.js            # 流体溶解、水面倒影与技能粒子系统
│       ├── charts.js             # 7+4 语义关系星盘、历轮票型与十局演变曲线 SVG 引擎
│       ├── scoring.js            # v3 心理博弈评分体系（兼容保留 v2 历史归档）
│       ├── series.js             # 多局系列赛贝叶斯平滑加权综合实力榜聚合引擎
│       ├── cloud-transport.js    # 云中继、离线便携包与 GitHub Pages 静态演示传输层
│       ├── panels.js / main.js   # 战局卷宗、复盘馆、剧场大厅与导演演播控制器
│       └── replay-director.js    # 离线与云端回放预载及分句时钟同步引擎
├── server/                       # Node.js 后端裁判、记忆屏障、CLI 路由与语音服务
│   ├── game-engine.js            # V2 异步裁决状态机（支持狼队加时重投、真人接管、断点重试）
│   ├── memory-barrier.js         # 六身份物理隔离视野生成器
│   ├── prompts.js                # 六身份使命、反定式提示词、自然信息迷雾与复盘提示词
│   ├── quality-gate.js           # JSON Schema 强校验、防自爆/防出戏润色与三次兜底网关
│   ├── model-memory.js           # 最近三局完整记忆包与防注入跨局经验库
│   ├── postgame-backfill.js      # 四路并发赛后复盘收集与历史录像缺席补跑器
│   ├── session-hub.js            # public / director / seat 三轨 SSE 隔离分流中心
│   ├── cloud-bridge.js           # 零反代增量推流、FFmpeg 音频压缩与遥控指令消费桥
│   ├── cli/                      # Codex 隔离池 / AGY / CodeBuddy / 豆包四路原生适配
│   ├── tts_daemon.py             # Apple Silicon MLX Ming-3.0 零样本情感语音守护进程
│   └── tests/                    # stage1 / stage2 / stage3 / cloud 全链路集成与回归测试
├── cloud/                        # 腾讯云无状态 SCF 网关、COS V5 签名器与 100s 单次 TOTP 模块
├── scripts/                      # 单文件 HTML / 离线白板 / Pages 打包与云同步运维脚本
├── config/roster.json            # 12 席与 9-GPT 专场模型、声线、情绪标签与路由清单
├── replays/series/               # 已归档十局系列赛清单元数据（不含大体积 WAV）
└── docs/                         # V2 完整规则设计书、冻结快照契约与 1080p 实拍图集
```

---

## 06 · 自动化测试与技术文档

项目内置覆盖规则纯核、物理记忆隔离、三轨 SSE、评分双版本保真、云网关 TOTP 防重放、静态素材签名、单文件白板打包与静态演示站安全边界的 **336 项自动化测试**（基于 Node.js 原生 `node:test`，零第三方测试框架依赖）：

```bash
# 运行全量 336 项前后端与云中继测试
npm test

# 按模块拆分运行
npm run test:web     # 前端规则、评分、星盘、系列赛与交互回归测试
npm run test:server  # 后端引擎、记忆屏障、提示词、复盘与契约 Schema 校验
npm run test:cloud   # TOTP 防重放、COS V5 签名、云中继与单文件打包测试

# Python 语音守护进程语法检查
python3 -B -m py_compile server/tts_daemon.py
```

进一步查阅冻结规格与设计文档：
- [《盐湖之下》V2 完整规则与状态机设计书](docs/game-design-v2.md)
- [前后端冻结快照契约（JSON Schema）与云中继接口规范](docs/frontend-backend-contract.md)
- [前端渲染架构与浏览器回归说明](web/README.md)

---

## 07 · 版本演进里程碑（v0.1 — v1.0.0）

`main` 分支完整保留了项目从零构建至 `v1.0.0` 的 **50 余轮架构迭代提交记录**：

1. **阶段一 · 盐湖视觉与协议奠基**：从零构建无框架 WebGL2 镜面舞台、9 套动态姿势、26 张 4K 立绘原画、12 套手绘流体 VFX、13 条灵决冥法官旁白与冻结 V2 规则契约。
2. **阶段二 · 真机多模型引擎与情感语音融合**：落地异步状态机、三轨 SSE 物理隔离、四路原生 CLI 路由（含 Codex 隔离池与 CodeBuddy 防并发锁）、本地 Ming-3.0 零样本情感原声、性别声影全链路一致与三字体视觉均衡。
3. **阶段三 · 系列赛、零反代云中继与教室白板生态**：实现公平加权评分与十局合集总榜、腾讯云 COS/SCF 零反代中继、FFmpeg M4A 压缩、100s 单次 TOTP 老师遥控、420 KB 单文件白板 HTML 与远端-本机 100% 功能对齐。
4. **阶段四 · 心理博弈与机制终极打磨（v1.0.0）**：上线战局卷宗实时上帝夜行、7+4 高对比关系星盘、狼队顺序密谋与平票加时重投、三轮完整复盘记忆包、全链路零超时、六大身份使命、隐秘博弈倾向、自然信息迷雾与 `v3` 反保守评分激励。

---

## 许可协议

本项目采用 [MIT License](LICENSE) 开源，欢迎用于多智能体博弈研究、大模型能力评测与互动教学演示。

<div align="center">
  <br />
  <sub>ABYSS ROUNDTABLE · BENEATH THE SALT LAKE</sub>
</div>
