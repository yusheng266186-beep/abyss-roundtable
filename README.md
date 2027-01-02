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
  <img src="https://img.shields.io/badge/TESTS-416_PASSING-1a4239?style=flat-square&labelColor=131d25" alt="Tests 416 Passing" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-3a3125?style=flat-square&labelColor=131d25" alt="MIT License" /></a>
</p>

<p>
  <a href="https://yusheng266186-beep.github.io/abyss-roundtable/">在线全功能演示</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#01--实况巡礼与高清演示">实况演示</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#02--核心架构与工程设计">核心架构</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#03--十二席百模大乱斗与十席演进赛实证战报">十二席与十席战报</a>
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
| 推理模型收敛为“保守律师”，首夜必救、必空守、绝不自刀 | **心理博弈工程 v3**：六大身份独立使命、每局隐秘博弈倾向随机签、击穿四大预训练定式、AI 视野可选严格信息迷雾、全量跨局复盘与 v4 评分。 |
| 纯文本观演难以进入教室大屏与互动课堂 | **本地 Qwen3-TTS 配音**支持 13 条固定声纹和逐句字幕同步，默认在文字完赛后后台补配，也可实时播报。 |
| 反代模型易遭封控，教室白板配置门槛高 | **约 480 KB 单文件 HTML + 腾讯云 COS/SCF 零反代中继 + 100 秒单次 TOTP 遥控**：仅同步本机已结清的结果帧与 M4A 压缩音频，零模型反代、远程与本机 100% 功能对齐。 |

---

## 01 · 实况巡礼与高清演示

> **交互式在线实景站**：[https://yusheng266186-beep.github.io/abyss-roundtable/](https://yusheng266186-beep.github.io/abyss-roundtable/)  
> 站点静态托管于 GitHub Pages，零后端直开，现已同步更新为 **十二席百模大乱斗（10 局演进赛）** 完整交互总榜与压轴双局双轨原声实录。打开即自动载入 **M10《98分封神收官战：平民力压双预夺徽，神守卫五投五中》** 全知导演轨，可自由切换 **上帝透视 / 学生盲猜 / 身份倒影 / 导演心声**、展开 **战局卷宗与关系星盘**、直达 **盐湖真相复盘馆**，并在剧场大厅切换 **M9《2v6 史诗翻盘：9人混战夺徽，Kimi 狼警长绝地屠民》** 及查看十局分集剧名亮点。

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
    Barrier["MemoryBarrier 物理记忆屏障<br/>六身份隔离 · 可选严格信息迷雾 · 隐秘倾向"]
    CLI["五路原生 CLI 路由<br/>Codex 隔离池 / AGY / 国内与海外 CodeBuddy / 豆包"]
    TTS["Qwen3-TTS / Ming-3.0 离线语音<br/>13 条自然声纹 · 赛后补配 · 分句时钟"]
    Mem["跨局完整记忆库<br/>全量历史复盘与通用心得"]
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
    SingleHTML["约 480 KB 单文件白板 HTML<br/>双击即用 · TOTP 解锁 100% 全功能"]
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
2. **30 条隐秘博弈性格库与单局无放回抽签（`INSTINCTS`）**：在 [game-engine.js](server/game-engine.js) 的发牌末尾从 30 条去黑话心理博弈性格库中无放回抽签（确保 12 席单局 100% 不重复，如*孤注一掷 / 借壳诱敌 / 反客为主 / 釜底抽薪 / 暗流拉拢*等），仅本席可见且明确非硬性剧本，彻底打破全桌同质化“律师 Minimax 人格”。
3. **警长竞选、大白话“警徽流”传徽暗号与反定式提示词**（[prompts.js](server/prompts.js)）：默认开启警长竞选并打通大白话交/撕徽传验约定，击穿“首夜必救 / 必空守 / 绝不自刀 / 只有预言家和狼才敢抢警长”的预训练惯性，全链路禁用晦涩黑话。
4. **会话与公开历史**  默认 `persistentSession: true`、`strictFog: false`，每席独立长会话，采用**自然连续记忆（非严格信息迷雾）**。开启 `strictFog: true` 后，首轮及重建使用 `fogPublicView`，从第 3 天起每席每天首次行动重建会话。无状态模式每次都雾化公开历史。仅较早的普通长发言被缩略，裁判公告、票型、遗言、本人私记、录像和复盘保留。
5. **全量跨局复盘与评分 `v4`**（[model-memory.js](server/model-memory.js)、[scoring.js](web/js/scoring.js)）
   - 公开复盘、反思和通用心得经清洗后按局保存，下一局完整注入该模型的经验。白板按模型展开并分页浏览。跨模型代打保留实录，剔除代打席位的榜单成绩与经验。同一型号换通道照常计入。
   - 新局同守同救存活，毒药仍独立生效。好人仅在连续弃票至少两次且未投中狼人时扣 3 分。回放、系列赛和补跑复盘优先读取归档评分，缺版本时按开局时间恢复 `v2`、`v3` 或 `v4`。

---

### 四、多 CLI 零反代直连与离线配音

- **五路官方原生 CLI 路由**（[server/cli/](server/cli/)）：直连 OpenAI Codex、Antigravity (`agy`)、国内与海外 CodeBuddy、豆包五路 CLI，支持每席独立主备路由与思考档位（`high` / `xhigh` / `max`）；内置多 `CODEX_HOME` 物理隔离账号池、全局文件锁串行轮换、额度耗尽自动切换及断点重试（已定案同组结果完整保留）。
- [本地语音守护进程](server/tts_daemon.py) 默认使用 Qwen3-TTS，保留 Ming-3.0 兼容。13 条固定声纹按本局席位和法官分配。默认先完成文字对局和复盘，再串行合成公开与导演原声。可在组局时选择实时配音或纯字幕。详见[配音模式与续配命令](docs/frontend-backend-contract.md#5-qwen3-tts-离线语音与完赛补配)。

#### 盐湖配乐 · 公有领域古典实录

点按舞台后，配乐随幕次交叉淡入淡出，播报时自动降低音量。在「声画与显示」中可分别调整人声语音、背景音乐和动作音效。背景音乐默认音量为 32%。

| 场景 | 作曲家 | 作品与乐章 | 演奏或录音署名 | 来源与许可 |
| --- | --- | --- | --- | --- |
| 待机、组局与和局 | 巴赫 | 《平均律键盘曲集》第一卷 · 降 E 小调前奏曲，BWV 853 | Kimiko Ishizaka · 钢琴 | Open Well-Tempered Clavier · CC0 1.0 |
| 白昼与公开发言 | 巴赫 | 《平均律键盘曲集》第一卷 · F 小调前奏曲，BWV 857 | Kimiko Ishizaka · 钢琴 | Open Well-Tempered Clavier · CC0 1.0 |
| 夜幕与密谋 | 巴赫 | 降 E 大调第四大提琴组曲 · 第四乐章 萨拉班德舞曲，BWV 1010 | European Archive · 大提琴 | European Archive · 公有领域 |
| 竞选、揭票与对质 | 勃拉姆斯 | G 小调第一钢琴四重奏 · 第二乐章 间奏曲，Op. 25 | Roxana Pavel Goldstein · 钢琴四重奏 | Musopen · 公有领域 |
| 好人胜 | 贝多芬 | C 小调第八钢琴奏鸣曲《悲怆》 · 第二乐章 如歌的柔板，Op. 13 | Paul Pitman · 钢琴 | Musopen · 公有领域 |
| 狼人胜 | 勃拉姆斯 | E 小调第一大提琴奏鸣曲 · 第一乐章 不太快的快板，Op. 38 | Stefano Ligoratti · 大提琴与钢琴 | IMSLP · 公有领域 |

六首录音均经 MusicNet 收录。作品原名、演奏署名与许可信息见[配乐清单](web/assets/audio/bgm-manifest.json)。

---

### 五、教室白板全生态：约 480 KB 单文件 HTML + 零反代云中继 + 100s 单次 TOTP

为了在本机 Mac 运行满血模型与本地 GPU 语音的同时，于任意教室白板实现零门槛高清直播与远程遥控，项目设计了**零反代异步云中继架构**（[cloud/](cloud/)、[scripts/](scripts/)）：

```mermaid
sequenceDiagram
  participant Home as 本机导演主机
  participant COS as 私有腾讯云 COS
  participant SCF as 无状态 SCF 网关
  participant Board as 教室白板（约 480 KB 单文件 HTML）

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

- **单文件教室白板**通过 `npm run pack:html` 将前端 JS/CSS 内联至 `dist/深渊圆桌-教室白板.html`。双击即可运行，无需安装 Node.js。原画、法官播报和实录配乐按需从私有 COS 获取签名直链。
- **离线便携白板包**：`npm run pack:whiteboard -- --with-offline-series <合集ID>` 打包断网可播的 Windows / macOS 双击便携包，支持 HTTP `Range` 分段拖拽播放，Windows 未安装 Node.js 时自动回退原生 PowerShell HTTP 服务。
- **远端与本机 100% 功能对齐**：动态码解锁后，时间轴矿物晶体、上帝透视、身份倒影、水下心声、战局卷宗、跨局经验库、补跑复盘与自由组局遥控与本机导演台完全一致。

---

## 03 · 十二席百模大乱斗与十席演进赛实证战报

### v1.2 正式赛验收

本机 `POST /api/games` 或云端 `start` 顶层传入 `strictModelOnly: true` 即可禁止跨型号代打。同型号主备均不可用时裁判挂起，等待人工重试。该开关默认关闭，与 `strictFog` 相互独立。

新开十二席全 AI 正式局在落盘后自动执行 [auditMatch](server/match-audit.js)。验收要求双轨一致、全部席位可追溯、无代打、无第三次非法兜底、无空语义发言、公开与导演原声完整且全席复盘齐备。请为正式赛启用语音和赛后复盘。待复核局在本机保留，暂停进入合集、云目录与跨局记忆。执行记录、旧录像兼容口径与记忆容量诊断见[前后端契约](docs/frontend-backend-contract.md)。

### 最新赛季 · 十二席百模大乱斗（十局演进赛）

由 **OpenAI 3 席（GPT-6.3 Astra / GPT-6.2 Sol / GPT-6.1 Terra）+ Google Gemini 3 席（Neon / Helium / Hydrogen）+ 国产 6 席（混元 Hy4.1 / 深度 DeepSeek / 月之暗面 Kimi3.2 / 通义 Qwen4Max / 稀宇 MiniMax / 智谱 GLM-5.4）** 在全新空白记忆库上连续对弈 10 局（全员 `high`、持久会话长上下文吃缓存、30 人格库单局不重复抽签、无奶穿、全程自救；前 8 局关闭警长、后 2 局原生接入警长与警徽流；本合集启用专属 **`v5` 校准评分**，旧历史合集保持原 `v2`/`v3` 零漂移）。

- **工程可靠性与缓存实测**：10 局合计 **1,192 次最终决策 / 1,199 次模型执行**、**120/120 份完整赛后复盘**、**892 段 Ming-3.0 GPU 无损原声（公开 692 段、导演夜间 200 段，1.44 GB）**、总净时长 **557.1 分钟**；全程实现 **0 次跨模型代打、0 次豆包热备切换、0 次账号风控**。单厂商严格串行锁 + 持久会话复用下，国内 4 席实测 **KV Cache 命中率达 80.9%**（28.57M / 35.30M Token），海外隔离通道 2 席命中率 **72.7%**（0.00x 全免费）。
- **v1.2 只读复核**  M2 第 5 夜 10 号的第 126 条决策只含逗号和空格，标为待复核。其余九局通过实录可核验项。旧决定未记录兜底标记，无法从「过」判断是否用尽重答机会。历史帧、决策、音频和榜单分数均保留。
- **无警长 vs 警长+警徽流对照**：前 8 局无警长时好人胜率仅 **12.5%**（1 胜 7 负）、首日抓狼率 **12.5%**、场均 **3.63 天**；后 2 局开启警长与警徽流后，好人胜率跃升至 **50.0%**（1 胜 1 负）、首日抓狼率升至 **50.0%**、场均拉长至 **4.50 天**，并诞生了 **9 人混战抢徽** 与 **平民力压双预言家当选警长** 的标志性对局。
- **专属 `v5` 校准评分效果**：取消全狼共享夜刀杀神分并下调狼人基础/抗推/潜伏/避票通胀，将女巫误毒神职与猎人误射神职重罚 `-14` 并取消当场败方 SVP 资格，综合榜贝叶斯先验提高至 `k = 2`、荣誉分回调为 `MVP率×3.5 + SVP率×1.5` 并引入稳定性修正（最低分 `≥72` 奖 `+0.5`，每场 `<65` 大崩盘扣 `0.3` 上限 `-1.2`）。校准后四象限水位拉平为：**好人胜 87.44 / 狼人胜 86.47 / 好人负 73.19 / 狼人负 77.50**。

#### 十二席综合实力总排行榜（本合集专属 v5 校准版）

| 排名 | 模型 | 通道 | 综合实力分 | 评级 | 均衡分 | 稳定分 | 原始均分 | 总胜率 | 好人战绩（均分） | 狼人战绩（均分） | MVP / SVP | 最高 / 最低 |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1** | **GPT-6.3 Astra** | Codex 隔离池 | **84.0** | **A+** | **83.2** | **+0.5** | **84.9** | 60% (6/10) | 2/6 (**83.8**) | 4/4 (86.5) | 0 / 2 | 92 / **74** |
| **2** | **Gemini Helium** | Antigravity | **82.4** | **A+** | 81.6 | 0.0 | 81.7 | 40% (4/10) | 2/8 (80.8) | 2/2 (85.5) | **2** / 1 | **98** / 66 |
| **3** | **GPT-6.2 Sol** | Codex 隔离池 | **82.1** | **A+** | 81.9 | -0.6 | 81.9 | 40% (4/10) | 2/8 (79.9) | 2/2 (**90.0**) | **2** / 1 | 94 / 54 |
| **4** | **Gemini Neon** | Antigravity | **80.4** | **A** | 80.0 | -0.3 | 80.1 | 30% (3/10) | 1/7 (78.4) | 2/3 (84.0) | **2** / 0 | 94 / 64 |
| **5** | **Gemini Hydrogen** | Antigravity | **80.3** | **A** | 80.3 | -0.6 | 81.2 | 40% (4/10) | 1/6 (78.7) | 3/4 (85.0) | 0 / **4** | 96 / 50 |
| **6** | **智谱 GLM-5.4** | 国内 CodeBuddy | **79.6** | **A** | 79.6 | 0.0 | 81.7 | **70% (7/10)** | 1/3 (79.0) | 6/7 (82.9) | 0 / 0 | 89 / 69 |
| **7** | **GPT-6.1 Terra** | Codex 隔离池 | **78.8** | **A** | 78.5 | 0.0 | 79.1 | 60% (6/10) | 2/6 (74.8) | 4/4 (85.5) | 1 / 0 | 91 / 68 |
| **8** | **混元 Hy4.1** | 海外免费通道 | **78.5** | **A** | 78.8 | -0.3 | 78.4 | 30% (3/10) | 1/7 (76.3) | 2/3 (83.3) | 0 / 0 | 90 / 63 |
| **9** | **月之暗面 Kimi3.2** | 国内 CodeBuddy | **78.3** | **A** | 78.0 | -0.3 | 78.8 | 40% (4/10) | 1/6 (72.8) | 3/4 (87.8) | 1 / 2 | 90 / 62 |
| **10** | **通义 Qwen4Max** | 国内 CodeBuddy | **76.6** | **A** | 76.9 | -0.6 | 74.9 | 20% (2/10) | 1/8 (73.6) | 1/2 (80.0) | 1 / 0 | 88 / 59 |
| **11** | **稀宇 MiniMax** | 国内 CodeBuddy | **74.5** | **A** | 75.4 | -0.9 | 72.5 | 20% (2/10) | 1/8 (69.9) | 1/2 (83.0) | 0 / 0 | 89 / 62 |
| **12** | **深度 DeepSeek** | 海外免费通道 | **73.0** | **B** | 73.9 | -1.2 | 71.8 | 30% (3/10) | 1/7 (67.0) | 2/3 (83.0) | 1 / 0 | 90 / 60 |

#### 十二席十局精选剧目与 Pages 在线实录

| 局次 | 推荐指数 | 分集剧名 | 规则 / 结局 | 核心看点 |
| :---: | :---: | :--- | :---: | :--- |
| **M1** | **5星 · 必看神局** | 《祸从口出：一句「11号活了」引发的四狼覆灭》 | 无警长 · 好人胜 (4天) | 第 2 天 1 号狼 Kimi3.2 脱口自爆平安夜刀口；纯民 4 号 Gemini Neon 四投四中带队全歼四狼（94S MVP） |
| **M2** | **5星 · 必看神局** | 《诛心遗言：平民诈跳挡刀，独狼借女巫毒杀真守卫》 | 无警长 · 狼人胜 (5天) | 平民 1 号 MiniMax 假跳预言家挡刀送走真狼；双猎对跳后 3 号狼 Astra 临终遗言诱女巫第 5 夜毒杀真守卫 |
| **M3** | **4星 · 高能局** | 《真女巫背黑锅：猎人爆狼后，深水双狼偷票反杀》 | 无警长 · 狼人胜 (4天) | 真猎人 1 号 Sol（89A+ SVP）被推一枪爆头悍跳狼；真女巫 7 号毒狼后反被平民遗言诬为假女巫，深水双狼（90S MVP）偷票反杀 |
| **M4** | **4星 · 高能局** | 《28分钟闪电惨案：猎人首日一枪带走双药真女巫》 | 无警长 · 狼人胜 (2天) | 史上最快 28.2 分钟速推局；首日好人误投猎人 10 号，开枪带走双药真女巫 4 号，四狼次日 4v4 明牌锁票 |
| **M5** | **5星 · 必看神局** | 《终极卧底：全桌哭求死守，守卫亲手保下假平民真狼》 | 无警长 · 狼人胜 (4天) | 潜伏狼 5 号 GLM-5.4 演技封神反水骗过全桌，真猎人和平民临死喊保 5 号，真守卫第 4 夜亲手盾狼遭屠民 |
| **M6** | **4星 · 高能局** | 《两连平安夜迷局：双金水稳神职，女巫一毒焖死猎人》 | 无警长 · 狼人胜 (3天) | 守卫盲盾与女巫救人连造两平安夜；悍跳狼 6 号先后发守卫与女巫双金水稳局，诱使女巫第 3 夜毒死真猎人 |
| **M7** | **4星 · 高能局** | 《精算盾位屠民：女巫救守毒狼难挽狂澜，DeepSeek 绝杀》 | 无警长 · 狼人胜 (4天) | 首夜同守同救 + 女巫救守毒狼（90S SVP）；11 号 DeepSeek（90S MVP）反算守卫无法连守 1 号一刀收官 |
| **M8** | **5星 · 必看神局** | 《四连坐狼王阵：96分神女巫独木难支，真猎人帮狼屠民》 | 无警长 · 狼人胜 (3天) | 四狼连坐精密补漏抗推真预言家；8 号女巫救民毒狼砍败方 96S SVP，真猎人 3 号却亮枪带头帮假预言家屠民 |
| **M9** | **5星 · 必看神局** | **《2v6 史诗翻盘：9人混战夺徽，Kimi 狼警长绝地屠民》**（[在线直看](https://yusheng266186-beep.github.io/abyss-roundtable/?game=9700d18f-8fdf-4e23-bc13-1dee3094eab7&view=director)） | **警长** · 狼人胜 (4天) | 9 人狂抢警徽、前两天连死两狼；狼警长 12 号 Kimi3.2（90S MVP）借守卫平安夜认知错觉说服好人自投最后平民 |
| **M10** | **5星 · 必看神局** | **《98分封神收官战：平民力压双预夺徽，神守卫五投五中》**（[在线直看](https://yusheng266186-beep.github.io/abyss-roundtable/?game=70444b14-bda1-4530-a861-884e63d029ae&view=director)） | **警长** · 好人胜 (5天) | 双预言家实战打出完整交/撕徽暗号，平民 9 号 MiniMax 夺徽；1 号改查破消音，守卫 5 号 Helium 盾预言家且五投五中狼创 **98S** 纪录 |

---

### 历史归档 · 十席巅峰演进赛（9-GPT + 混元 Hy4.1）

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

### 代表性高光实录（已归档于 `gpt9-hy41-evolution-10games` 合集）

- **六职大满贯 MVP**：预言家（M2 / M9）、女巫（M1 / M4）、守卫（M8 / M10）、猎人（M6）、平民（M5）、狼人（M3 / M7）全部 6 种身份均有 MVP 诞生，**6 人次并列 96 分单局最高纪录**。
- **M7 · 女巫诈跳预言家三方混战**：3 号女巫 `GPT-5.6 Luna` 首日借首夜救下的 8 号假跳预言家，引发真预言家与悍跳狼三方对跳、警徽 2∶2 流徽与首日放逐 4∶4 平安日；最终 6 号狼 `GPT-6 Astra` 以 96 分完成逆转屠民。
- **M10 · 狼队加时第 3 轮重投 + 同局双 96 分**：第 2 夜 5 号守卫 `GPT-6.2 Astra` 精准守住真预言家；第 3 夜两狼刀票出现 `4→9 / 8→10` 平票，首次实战触发加时第 3 轮密谋并统一重投撕徽；终局守卫与预言家同局双双砍下 96 分。
- **神职协同表现**：守卫累计 **7 次精准挡刀**（M6～M10 连续五局有神守，M8 `GPT-6 Sol` 两夜连守获 96 分 MVP）；猎人 **3 枪 100% 命中狼人**；首夜解药 **10/10 救下好人**（含 M2 女巫首夜精准自救）。

---

## 04 · 本地部署与工作流

### 环境要求

- **运行时**：Node.js `>= 22`（推荐 Node.js `24`）；前端零构建、零第三方包依赖。
- **模型通道（按需安装登录）**：OpenAI Codex CLI、Antigravity (`agy`)、CodeBuddy 或豆包 CLI，席位与主备路由配置见 [config/roster.json](config/roster.json)；可通过 `CODEX_BIN`、`AGY_BIN`、`CODEBUDDY_BIN`、`DOUBAO_BIN` 与 `CODEX_POOL_SCRIPT` 指定自定义路径。
- **离线语音（可选）**使用 Apple Silicon 与预先缓存的 `mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit`。通过 `WEREWOLF_TTS_PYTHON` 指定解释器。设置 `WEREWOLF_TTS_MODEL=mlx-community/Ming-3.0-tts-0.5B-bf16` 切回旧模型，或用 `WEREWOLF_TTS_DISABLED=1` 禁用推理。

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

# 3. 同步静态原画、法官播报、配乐、压缩录像与系列赛合集至私有 COS
npm run cloud:sync-assets
npm run cloud:sync

# 4. 启动本机导演主机 + 云端遥控推流中继
npm run cloud:host

# 5. 生成单文件教室白板 HTML（拷贝至白板双击即用）
npm run pack:html

# 6. 生成离线便携白板包（含压缩音频与 Windows / macOS 双启动器）
npm run pack:whiteboard -- --with-offline-series gpt9-hy41-evolution-10games

# 7. 在 dist/pages/ 生成本地静态站，默认仅收录已授权公开导演轨的两局纯 AI 实录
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
│   ├── assets/                   # 4K 对称男女立绘、12 套流体 VFX 贴图、13 条法官旁白与 6 首实录配乐
│   └── js/
│       ├── protocol.js           # 前后端同源 V2 规则纯核与三轨投影定义
│       ├── salt-lake-gl.js       # WebGL2 盐湖镜面、人物立绘与动态姿势渲染引擎
│       ├── lake-fx.js            # 流体溶解、水面倒影与技能粒子系统
│       ├── charts.js             # 7+4 语义关系星盘、历轮票型与十局演变曲线 SVG 引擎
│       ├── scoring.js            # v4 评分体系（兼容 v2、v3 历史归档）
│       ├── series.js             # 多局系列赛贝叶斯平滑加权综合实力榜聚合引擎
│       ├── cloud-transport.js    # 云中继、离线便携包与 GitHub Pages 静态演示传输层
│       ├── panels.js / main.js   # 战局卷宗、复盘馆、剧场大厅与导演演播控制器
│       └── replay-director.js    # 离线与云端回放预载及分句时钟同步引擎
├── server/                       # Node.js 后端裁判、记忆屏障、CLI 路由与语音服务
│   ├── game-engine.js            # V2 异步裁决状态机（支持狼队加时重投、真人接管、断点重试）
│   ├── memory-barrier.js         # 六身份物理隔离视野生成器
│   ├── prompts.js                # 六身份使命、反定式提示词、自然信息迷雾与复盘提示词
│   ├── quality-gate.js           # JSON Schema 强校验、防自爆/防出戏润色与三次兜底网关
│   ├── model-memory.js           # 全量跨局复盘和通用心得的清洗与保存
│   ├── postgame-backfill.js      # 四路并发赛后复盘收集与历史录像缺席补跑器
│   ├── session-hub.js            # public / director / seat 三轨 SSE 隔离分流中心
│   ├── cloud-bridge.js           # 零反代增量推流、FFmpeg 音频压缩与遥控指令消费桥
│   ├── cli/                      # Codex 隔离池 / AGY / 国内与海外 CodeBuddy / 豆包五路适配
│   ├── tts_daemon.py             # Apple Silicon MLX 离线语音守护进程
│   ├── voice-backfill.js         # 赛后双轨补配与断点续配命令行
│   └── tests/                    # stage1 / stage2 / stage3 / cloud 全链路集成与回归测试
├── cloud/                        # 腾讯云无状态 SCF 网关、COS V5 签名器与 100s 单次 TOTP 模块
├── scripts/                      # 单文件 HTML / 离线白板 / Pages 打包与云同步运维脚本
├── config/roster.json            # 12 席与 9-GPT 专场模型、声线、情绪标签与路由清单
├── replays/series/               # 已归档十局系列赛清单元数据（不含大体积 WAV）
└── docs/                         # V2 完整规则设计书、冻结快照契约与 1080p 实拍图集
```

---

## 06 · 自动化测试与技术文档

项目内置覆盖规则纯核、物理记忆隔离、上帝视角全决策心理透视与降权清场、三轨 SSE、评分多版本保真、云网关 TOTP 防重放、静态素材签名、单文件白板打包与静态演示站安全边界的 **416 项自动化测试**（基于 Node.js 原生 `node:test`，零第三方测试框架依赖）：

```bash
# 运行全量 416 项前后端与云中继测试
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

## 07 · 版本演进里程碑（v0.1 — v1.2）

`main` 分支完整保留了项目从零构建至今的完整架构迭代提交记录：

1. **阶段一 · 盐湖视觉与协议奠基**：从零构建无框架 WebGL2 镜面舞台、9 套动态姿势、26 张 4K 立绘原画、12 套手绘流体 VFX、13 条灵决冥法官旁白与冻结 V2 规则契约。
2. **阶段二 · 真机多模型引擎与情感语音融合**：落地异步状态机、三轨 SSE 物理隔离、原生 CLI 路由（含 Codex 隔离池与 CodeBuddy 防并发锁）、本地 Ming-3.0 零样本情感原声、性别声影全链路一致与三字体视觉均衡。
3. **阶段三 · 系列赛、零反代云中继与教室白板生态**：实现公平加权评分与十局合集总榜、腾讯云 COS/SCF 零反代中继、FFmpeg M4A 压缩、100s 单次 TOTP 老师遥控、单文件白板 HTML 与远端-本机 100% 功能对齐。
4. **阶段四 · 心理博弈与机制打磨（v1.0.0）**：上线战局卷宗实时上帝夜行、7+4 高对比关系星盘、狼队顺序密谋与平票加时重投、跨局复盘记忆包、全链路零超时、六大身份使命与自然信息迷雾。
5. **阶段五 · 十二席百模大乱斗与生产硬化（v1.1）**：新增海外免费隔离通道（五路 CLI）、单厂商严格串行防风控、持久会话 80.9% KV Cache 命中与坏会话自动清空自愈、30 条隐秘博弈性格库单局无放回抽签、默认警长与大白话警徽流、本合集专属 `v5` 校准评分、低饱和鎏金推荐星标、前端厂商+模型双标签与赛程分集剧名亮点卡片，完成 12 席 10 局实录复核。
6. **阶段六 · 全量架构硬化与上帝视角全决策心理透视（v1.2）**：落地纯标点空语义拦截、两阶段持久会话提交与坏会话自愈、脱敏审计账本与完赛硬验收器（`match-audit.js`）、`strictModelOnly` 与 `strictFog` 双开关、五路厂商分队列并发调度、云命令幂等防丢单、WebGL2 上下文自动恢复，以及**仅限上帝视角的全决策心理透视**（完整可视化展示守卫、预言家、女巫、狼刀、猎人、交/撕徽及警长/放逐逐席投票依据，跨主舞台水下心声卷、逐夜暗战、历轮票型与角色档案全生命周期可筛轨迹，严格三轨物理隔离），通过 398 项回归与多分辨率浏览器视觉验收。

---

## 许可协议

本项目采用 [MIT License](LICENSE) 开源，欢迎用于多智能体博弈研究、大模型能力评测与互动教学演示。

<div align="center">
  <br />
  <sub>ABYSS ROUNDTABLE · BENEATH THE SALT LAKE</sub>
</div>
