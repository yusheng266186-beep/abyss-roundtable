# 《盐湖之下》前后端接口契约 V2

[protocol.js](../web/js/protocol.js) 的生产公共核包括板子与纯规则函数、`choices`、`submit`、`project`、`connect` 和票型文案。[main.js](../web/js/main.js) 消费真实快照，负责演出、私屏和提交。测试状态机 `match()` 只存在于 [仓库测试夹具](../tests/fixtures/match.js)，不进入生产依赖树。判定顺序以 [游戏规则](game-design-v2.md) 为准。后端裁判统一接入五路命令行模型与常驻语音服务，本机浏览器与裁判交换快照和选择，教室白板按第 8 节接入中继或离线录像。模型适配器、语音服务内部调用方式由后端管理。

## 1. 连接与生命周期

1. 以 `web/` 为静态根，打开 `/?stream=%2Fgame%2Fevents%3Fs%3D凭证`。如果路径含查询参数，先对整个路径做 `encodeURIComponent`。前端以 `new URL(stream, location.href)` 解析并比较 `origin`，拒绝跨源。本机导演使用第 7 节的一次性入口。静态路由按白名单提供入口、样式、正式模块和资产，不托管 `web/tests/`、`web/README.md` 或仓库根目录的测试夹具。
2. 每次 GET 和 POST 均须显式携带 `/game/events?s=<本局单轨凭证>`。缺失或错轨返回 403，不使用共享观演 Cookie。浏览器用原生 `EventSource` 发起 GET。响应类型为 `text/event-stream`，使用 UTF-8，每次推送一个未命名的 `message`，格式为 `data: <完整快照 JSON>` 加两个换行。避免代理缓冲。心跳可用 SSE 注释行。快照不合并增量。`onmessage` 只处理未命名消息。
3. 每个会话在同一 `game` 内从正整数 `seq` 起严格递增。允许跳号。只接收安全整数，丢弃小于或等于当前序号的同局快照。断线由 EventSource 自动重连，重发最新完整帧即可。客户端仅保存最近的局和序号，换局允许序号重新起算，服务端不得穿插旧局。建议 SSE 的 `id` 采用局号和序号组合，客户端去重使用 JSON 内的字段。
4. 标准发送端同时写 `v: 2` 和 `version: 2`。现有接收器用 `(v ?? version) === 2` 兼容单字段。收到新局或席位变动时清空私屏。导演台按开局视角选轨，公开观演仅用盲猜视角。后端必须按下文校验并隔离数据，前端未内置通用 Schema 验证器。
5. 同一 URL 接受同源 POST。前端只在私屏有 `seat.turn` 时提交。演播倍速、暂停、重播、语音结束和视角切换都不向裁判发送行动。线上下一幕完全由服务器推送。不要用计时器代交、扣权或判弃。

连接建立和倍速、暂停改变时，服务端另发只读命名事件。导演、公开和私屏播放器用 `addEventListener('pace', …)` 接收，首帧前即可设置节奏。每个事件以空行结束。

```text
event: pace
data: {"speed":1,"paused":false}

```

`speed` 仅取 0.5、1、2。`paused` 为布尔值。事件不分配快照序号，不写入录像或第 2 节快照，也不包含推演、缓冲、交卷及权限信息。暂停冻结语音、分页、幕龄、镜头和动作音效。背景音乐独立循环，保持原速。展开全文或全思不改变语音进度，远端暂停和恢复始终生效。

`connect` 回调依次报告连接中 `connecting`、已连接 `connected`。错误时区分自动重连 `reconnecting` 与永久关闭 `closed`。停局或换局主动收回本轨时，服务端在结束连接前发送命名事件 `event: closed`（`data: {}`），播放器立即关流、清场，不等下一次重连。待机、等待首帧、断线均保留声画设置与重新连接入口。换局、切轨、撤权或返回待机时同步清空上一视角、撤销媒体地址，并丢弃离场会话的异步结果。

## 2. 完整快照 JSON Schema

以下为标准发送格式，采用 JSON Schema 2020-12。省略未发生的可选字段。除显式允许的 `null` 和零值以外，座号从 1 开始。人数关系、阶段条件、历史一致性及会话隔离还须满足第 3 至 6 节。Schema 描述传输中的 `frame`，显示用的 `view` 不在网络上回传。

```json
{
  "$schema":"https://json-schema.org/draft/2020-12/schema",
  "title":"盐湖之下 V2 完整快照",
  "type":"object","additionalProperties":false,
  "required":["v","version","game","seq","config","day","phase","alive","badge","order","direction","title","line","quiet","human","ballots","history"],
  "properties":{
    "v":{"const":2},"version":{"const":2},
    "game":{"type":"string","minLength":1},"seq":{"type":"integer","minimum":1,"maximum":9007199254740991},
    "config":{"$ref":"#/$defs/config"},"day":{"$ref":"#/$defs/day"},
    "voiceMode":{"enum":["deferred","realtime","off"]},
    "phase":{"enum":["ready","night","dawn","last","shot","run","campaign","stay","waiting","reveal","badge","speak","focus","pk","exile","transfer","turn","end"]},
    "createdAt":{"type":"string"},
    "fx":{"enum":["night","speech","duel","run","stay","waiting","reveal","dawn","exile","shot","badge","transfer","tear","finale"]},
    "alive":{"$ref":"#/$defs/ids"},"badge":{"$ref":"#/$defs/id0"},"human":{"$ref":"#/$defs/id0"},
    "order":{"$ref":"#/$defs/ids"},"direction":{"enum":[1,-1]},"quiet":{"enum":[0,1,2]},
    "title":{"type":"string"},"line":{"type":"string"},
    "speaker":{"$ref":"#/$defs/id"},"pair":{"$ref":"#/$defs/pair"},
    "audio":{"type":"string","minLength":1},"still":{"type":"string"},
    "cues":{"type":"array","minItems":1,"items":{"type":"array","minItems":2,"maxItems":2,
      "prefixItems":[{"type":"number","minimum":0},{"type":"string","minLength":1}]}},
    "links":{"type":"array","items":{"$ref":"#/$defs/link"}},
    "thinking":{"type":"object","additionalProperties":false,"required":["seats","label"],
      "properties":{"seats":{"$ref":"#/$defs/ids","minItems":1},"label":{"type":"string","minLength":1}}},
    "candidates":{"$ref":"#/$defs/ids"},"stage":{"$ref":"#/$defs/ids"},
    "kind":{"$ref":"#/$defs/kind"},"voters":{"$ref":"#/$defs/ids"},
    "ballots":{"type":"array","items":{"$ref":"#/$defs/ballot"}},
    "history":{"type":"array","items":{"$ref":"#/$defs/entry"}},
    "gone":{"$ref":"#/$defs/ids"},"shot":{"$ref":"#/$defs/pair"},
    "source":{"$ref":"#/$defs/id"},"target":{"$ref":"#/$defs/id0"},
    "result":{"enum":["好人胜","狼人胜","和局"]},"roles":{"$ref":"#/$defs/roles"},
    "recap":{"$ref":"#/$defs/strings"},
    "postgame":{"type":"array","maxItems":12,"items":{
      "type":"object","additionalProperties":false,"required":["id","model","role","speech","lessons"],
      "dependentRequired":{"audio":["cues"],"cues":["audio"]},
      "properties":{"id":{"$ref":"#/$defs/id"},"model":{"type":"string","minLength":1},"role":{"$ref":"#/$defs/role"},
        "execution":{"$ref":"#/$defs/execution"},
        "speech":{"type":"string","minLength":1},"reflection":{"type":"string","minLength":1},
        "lessons":{"type":"array","minItems":1,"maxItems":3,"uniqueItems":true,"items":{"type":"string","minLength":1,"maxLength":60}},
        "audio":{"type":"string","pattern":"^/voice/[A-Za-z0-9_-]{1,100}/p-(?:[1-9]|1[0-2])\\.wav$"},"cues":{"$ref":"#/properties/cues"}}}},
    "finale":{"type":"object","additionalProperties":false,"required":["order","goal"],
      "properties":{"order":{"$ref":"#/$defs/ids"},"goal":{"enum":["屠边","屠城"]},
        "nights":{"type":"array","items":{"$ref":"#/$defs/night"}},
        "executions":{"type":"object","propertyNames":{"pattern":"^([1-9]|1[0-2])$"},
          "additionalProperties":{"type":"array","items":{"$ref":"#/$defs/execution"}}},
        "ratings":{"$ref":"#/$defs/ratings"}}},
    "observer":{"$ref":"#/$defs/observer"},"seat":{"$ref":"#/$defs/seat"}
  },
  "dependentRequired":{"audio":["cues"]},
  "allOf":[
    {"not":{"required":["observer","seat"]}},
    {"if":{"properties":{"phase":{"const":"end"}}},
     "then":{"required":["result","roles","recap","finale"]},
     "else":{"not":{"anyOf":[{"required":["result"]},{"required":["roles"]},{"required":["recap"]},{"required":["finale"]},{"required":["postgame"]}]}}},
    {"if":{"properties":{"phase":{"enum":["speak","campaign","last","focus","pk"]}}},"then":{"required":["speaker"]}},
    {"if":{"properties":{"phase":{"const":"focus"}}},"then":{"required":["pair"]}},
    {"if":{"properties":{"phase":{"enum":["run","stay"]}}},"then":{"required":["candidates"]}},
    {"if":{"properties":{"phase":{"const":"stay"}}},"then":{"required":["stage"]}},
    {"if":{"properties":{"phase":{"enum":["night","turn","end"]}}},"then":{"not":{"required":["thinking"]}}},
    {"if":{"properties":{"phase":{"const":"waiting"}}},"then":{"required":["kind","voters"],"properties":{"voters":{"minItems":1}}}},
    {"if":{"properties":{"phase":{"const":"reveal"}}},"then":{"required":["kind"],"properties":{"ballots":{"minItems":1}}}},
    {"if":{"properties":{"phase":{"enum":["dawn","exile","shot"]}}},"then":{"required":["gone"]}},
    {"if":{"properties":{"phase":{"const":"shot"}}},"then":{"required":["shot"]}},
    {"if":{"properties":{"phase":{"const":"transfer"}}},"then":{"required":["source","target"]}},
    {"if":{"properties":{"phase":{"const":"badge"}}},"then":{"required":["target"]}},
    {"if":{"properties":{"phase":{"const":"turn"}}},"then":{"required":["seat"]}}
  ],
  "$defs":{
    "id":{"type":"integer","minimum":1,"maximum":12},
    "id0":{"type":"integer","minimum":0,"maximum":12},
    "day":{"type":"integer","minimum":1,"maximum":22},
    "ids":{"type":"array","uniqueItems":true,"items":{"$ref":"#/$defs/id"}},
    "pair":{"type":"array","minItems":2,"maxItems":2,"uniqueItems":true,"items":{"$ref":"#/$defs/id"}},
    "strings":{"type":"array","items":{"type":"string"}},
    "execution":{
      "type":"object","additionalProperties":false,
      "required":["actualProvider","actualModel","fallbackUsed","crossModelSubstituted","effectiveEffort"],
      "properties":{"actualProvider":{"enum":["codex","agy","doubao","codebuddy","codebuddy-intl"]},
        "actualModel":{"type":"string","minLength":1},"fallbackUsed":{"type":"boolean"},
        "crossModelSubstituted":{"type":"boolean"},"effectiveEffort":{"enum":["low","medium","high","xhigh","max"]},
        "day":{"$ref":"#/$defs/day"},"kind":{"type":"string"},"polish":{"type":"boolean"}}
    },
    "ratings":{
      "type":"object","additionalProperties":false,"required":["version","mvp","svp","ranking","seats"],
      "properties":{"version":{"enum":[2,3,4]},"mvp":{"$ref":"#/$defs/id"},"svp":{"$ref":"#/$defs/id0"},
        "ranking":{"$ref":"#/$defs/ids","minItems":5,"maxItems":12},
        "seats":{"type":"object","propertyNames":{"pattern":"^([1-9]|1[0-2])$"},
          "additionalProperties":{"$ref":"#/$defs/rating"}}}
    },
    "rating":{
      "type":"object","additionalProperties":false,
      "required":["id","model","role","camp","won","score","grade","title","tags","comment"],
      "properties":{"id":{"$ref":"#/$defs/id"},"model":{"type":"string"},"role":{"$ref":"#/$defs/role"},
        "camp":{"enum":["好人","狼人"]},"won":{"type":"boolean"},
        "score":{"type":"integer","minimum":50,"maximum":99},"grade":{"enum":["S","A+","A","B","C"]},
        "title":{"enum":["MVP","SVP",""]},
        "tags":{"type":"array","minItems":1,"maxItems":2,"uniqueItems":true,"items":{"type":"string","minLength":1}},
        "comment":{"type":"string","minLength":1}}
    },
    "night":{
      "type":"object","additionalProperties":false,"required":["day","deaths"],
      "properties":{"day":{"$ref":"#/$defs/day"},"knife":{"$ref":"#/$defs/id"},"guard":{"$ref":"#/$defs/id"},
        "save":{"$ref":"#/$defs/id"},"poison":{"$ref":"#/$defs/id"},
        "check":{"type":"object","additionalProperties":false,"required":["id","day","target","result"],
          "properties":{"id":{"$ref":"#/$defs/id"},"day":{"$ref":"#/$defs/day"},"target":{"$ref":"#/$defs/id"},"result":{"enum":["金水","查杀"]}}},
        "deaths":{"type":"array","maxItems":2,"items":{"type":"object","additionalProperties":false,"required":["id","cause"],
          "properties":{"id":{"$ref":"#/$defs/id"},"cause":{"enum":["刀死","毒死","奶穿死"]}}}}}
    },
    "knifeVotes":{
      "type":"array","minItems":1,"maxItems":4,
      "items":{"type":"object","additionalProperties":false,"required":["id","target"],
        "properties":{"id":{"$ref":"#/$defs/id"},"target":{"$ref":"#/$defs/id0"}}}
    },
    "decisionKind":{"enum":["run","stay","elect","vote","revote","knife"]},
    "decisionNote":{
      "type":"object","additionalProperties":false,"required":["id","quote"],
      "properties":{"id":{"$ref":"#/$defs/id"},"day":{"$ref":"#/$defs/day"},"role":{"$ref":"#/$defs/role"},
        "kind":{"enum":["speak","campaign","last","focus","pk","knife","guard","check","medicine","run","stay","elect","vote","revote","shot","transfer"]},
        "quote":{"type":"string"},"action":{"type":"string"},"target":{"$ref":"#/$defs/id0"},
        "weight":{"enum":[0,1,1.5]},"round":{"enum":[1,2]},"tags":{"$ref":"#/$defs/strings","maxItems":2}}
    },
    "nightReasons":{
      "type":"object","additionalProperties":false,
      "properties":{"knife":{"type":"array","minItems":1,"maxItems":8,
          "items":{"$ref":"#/$defs/decisionNote","required":["action","round","target"]}},
        "guard":{"$ref":"#/$defs/decisionNote","required":["action"]},
        "check":{"$ref":"#/$defs/decisionNote","required":["action"]},
        "medicine":{"$ref":"#/$defs/decisionNote","required":["action"]}}
    },
    "liveNight":{
      "type":"object","additionalProperties":false,"required":["day","pending","plots"],
      "dependentRequired":{"knifeVotes":["knife"],"knifeDecider":["knifeFirstVotes","knifeVotes"]},
      "properties":{"day":{"$ref":"#/$defs/day"},"pending":{"type":"boolean"},
        "plots":{"type":"array","maxItems":3,"items":{"type":"object","additionalProperties":false,"required":["round","entries"],
          "properties":{"round":{"type":"integer","minimum":1,"maximum":3},"entries":{"$ref":"#/$defs/observer/properties/dialogue"}}}},
        "knifeVotes":{"$ref":"#/$defs/knifeVotes"},"knifeFirstVotes":{"$ref":"#/$defs/knifeVotes","minItems":2},
        "knifeDecider":{"$ref":"#/$defs/id"},"reasons":{"$ref":"#/$defs/nightReasons"},
        "knife":{"$ref":"#/$defs/id0"},"knifeSource":{"$ref":"#/$defs/id"},"guard":{"$ref":"#/$defs/id0"},
        "check":{"type":"object","additionalProperties":false,"required":["actor","target","result"],
          "properties":{"actor":{"$ref":"#/$defs/id"},"target":{"$ref":"#/$defs/id"},"result":{"enum":["金水","查杀"]}}},
        "save":{"$ref":"#/$defs/id"},"poison":{"$ref":"#/$defs/id"},"clash":{"type":"boolean"},
        "deaths":{"$ref":"#/$defs/night/properties/deaths"}}
    },
    "role":{"enum":["狼人","预言家","女巫","猎人","守卫","平民"]},
    "roles":{"type":"object","propertyNames":{"pattern":"^([1-9]|1[0-2])$"},"additionalProperties":{"$ref":"#/$defs/role"}},
    "config":{
      "type":"object","additionalProperties":false,
      "required":["n","wolves","gods","villagers","self","sheriff","focus","judgeVoice","seats"],
      "properties":{
        "n":{"type":"integer","minimum":5,"maximum":12},
        "wolves":{"type":"integer","minimum":1,"maximum":4},
        "gods":{"type":"array","minItems":1,"maxItems":4,"uniqueItems":true,"items":{"enum":["预言家","女巫","猎人","守卫"]}},
        "villagers":{"type":"integer","minimum":1,"maximum":6},
        "self":{"enum":["禁止","仅首夜","全程"]},"sheriff":{"type":"boolean"},"focus":{"type":"boolean"},
        "judgeVoice":{"type":"string"},
        "seats":{"type":"array","minItems":5,"maxItems":12,"items":{
          "type":"object","additionalProperties":false,"required":["id","model","voice"],
          "properties":{"id":{"$ref":"#/$defs/id"},"model":{"type":"string"},"voice":{"type":"string"},
            "gender":{"enum":["male","female"]},"coat":{"enum":[1,2,3,4,6,7,8,9]}},
          "if":{"required":["gender"]},
          "then":{"if":{"properties":{"gender":{"const":"male"}}},
            "then":{"properties":{"voice":{"enum":["灵阅川","灵渊霆","灵惊鸿","灵旭扬","灵断尘","灵思齐"]},"coat":{"enum":[1,3,4,7]}}},
            "else":{"properties":{"voice":{"enum":["灵妙音","灵妩月","灵惜蕊","灵语烟","灵语萱","灵慈萱"]},"coat":{"enum":[2,6,8,9]}}}}}}
      }
    },
    "link":{
      "type":"object","additionalProperties":false,"required":["from","to","tone"],
      "properties":{"from":{"$ref":"#/$defs/id"},"to":{"$ref":"#/$defs/id"},"tone":{"enum":["red","gold"]},
        "cue":{"type":"integer","minimum":-1},"start":{"type":"number","minimum":0},"until":{"type":"number","minimum":0}}
    },
    "kind":{"enum":["elect","vote","revote"]},
    "vote":{"type":"object","additionalProperties":false,"required":["id","target","weight"],
      "properties":{"id":{"$ref":"#/$defs/id"},"target":{"$ref":"#/$defs/id0"},"weight":{"enum":[0,1,1.5]}}},
    "votes":{"type":"array","items":{"$ref":"#/$defs/vote"}},
    "ballot":{
      "type":"object","additionalProperties":false,"required":["kind","votes","excluded","totals","leaders"],
      "properties":{
        "kind":{"$ref":"#/$defs/kind"},"votes":{"$ref":"#/$defs/votes","minItems":1},"excluded":{"$ref":"#/$defs/ids"},
        "totals":{"type":"object","propertyNames":{"pattern":"^([1-9]|1[0-2])$"},"additionalProperties":{"type":"number","minimum":1,"multipleOf":0.5}},
        "leaders":{"$ref":"#/$defs/ids"},"changes":{"$ref":"#/$defs/votes"}
      },
      "if":{"properties":{"kind":{"const":"revote"}}},"then":{"required":["changes"]}
    },
    "entry":{
      "type":"object","additionalProperties":false,"required":["day","title","line"],
      "properties":{"day":{"$ref":"#/$defs/day"},"title":{"type":"string"},"line":{"type":"string"},
        "speaker":{"anyOf":[{"$ref":"#/$defs/id"},{"type":"null"}]},
        "ballot":{"anyOf":[{"$ref":"#/$defs/ballot"},{"type":"null"}]},
        "links":{"type":"array","items":{"$ref":"#/$defs/link"}},
        "gone":{"$ref":"#/$defs/ids"},"shot":{"$ref":"#/$defs/pair"}}
    },
    "observer":{
      "type":"object","additionalProperties":false,"required":["identities","thoughts","potions","role"],
      "dependentRequired":{"audio":["cues"]},
      "properties":{
        "audio":{"type":"string","minLength":1},"cues":{"$ref":"#/properties/cues"},
        "identities":{"$ref":"#/$defs/roles"},"role":{"anyOf":[{"$ref":"#/$defs/role"},{"type":"null"}]},
        "potions":{"type":"object","additionalProperties":false,"required":["heal","poison"],
          "properties":{"heal":{"type":"boolean"},"poison":{"type":"boolean"}}},
        "thoughts":{"type":"array","items":{"$ref":"#/$defs/decisionNote","required":["day","kind"]}},
        "action":{"type":"string"},"decisionKind":{"$ref":"#/$defs/decisionKind"},
        "decisionNotes":{"type":"array","maxItems":12,"items":{"$ref":"#/$defs/decisionNote","required":["role","kind","action"]}},
        "title":{"type":"string"},"line":{"type":"string"},"speaker":{"$ref":"#/$defs/id"},
        "quote":{"type":"string"},"detail":{"type":"string"},"tags":{"$ref":"#/$defs/strings"},
        "dialogue":{"type":"array","minItems":1,"maxItems":4,"items":{
          "type":"object","additionalProperties":false,"required":["id","text"],
          "properties":{"id":{"$ref":"#/$defs/id"},"text":{"type":"string","minLength":1}}}},
        "guardian":{"$ref":"#/$defs/id"},
        "fx":{"enum":["plot","knife","guard","inspect","save","poison","clash","pass"]},
        "source":{"$ref":"#/$defs/id"},"target":{"$ref":"#/$defs/id"},
        "pair":{"$ref":"#/$defs/ids"},"pack":{"$ref":"#/$defs/ids"},
        "inspectResult":{"enum":["金水","查杀"]},"clash":{"type":"boolean"},
        "nights":{"type":"array","items":{"$ref":"#/$defs/liveNight"}}
      }
    },
    "seat":{
      "type":"object","additionalProperties":false,"required":["id","role","rights","records","brief"],
      "properties":{"id":{"$ref":"#/$defs/id"},"role":{"$ref":"#/$defs/role"},"rights":{"type":"string"},
        "brief":{"$ref":"#/$defs/strings","minItems":1},"potions":{"$ref":"#/$defs/observer/properties/potions"},
        "records":{"$ref":"#/$defs/strings"},"turn":{"$ref":"#/$defs/turn"}}
    },
    "turn":{
      "type":"object","additionalProperties":false,"required":["id","kind","label","audience","choices"],
      "properties":{
        "id":{"type":"string","minLength":1},
        "kind":{"enum":["plot","knife","guard","check","medicine","last","shot","run","campaign","stay","elect","transfer","speak","invite","focus","vote","pk","revote"]},
        "label":{"type":"string"},"audience":{"enum":["仅狼队","全场","仅裁判"]},
        "round":{"type":"integer","minimum":1,"maximum":3},
        "reason":{"type":"string"},"error":{"type":"string"},"attempts":{"enum":[0,1,2]},
        "choices":{"type":"array","minItems":1,"items":{"$ref":"#/$defs/choice"}}
      }
    },
    "choice":{
      "type":"object","additionalProperties":false,"required":["action"],
      "properties":{"action":{"enum":["过","发言","弃票","刀","空守","守","不验","验","不用药","救","毒","放弃本枪","开枪","不参选","参选","退水","留选","投","撕徽","交徽","不邀约","邀请"]},"target":{"$ref":"#/$defs/id"}}
    }
  }
}
```

## 3. 字段与演出

### 公开快照

| 字段 | 含义与生成条件 |
| --- | --- |
| `v`、`version`、`game`、`seq` | 协议版本、局标识和本流序号，见第 1 节。 |
| `config` | 每帧重发开局板子。`n` 席数，`wolves` 狼数，`gods` 不重复神职名，`villagers` 民数，`self` 自救档（新局默认「全程」，录像沿用开局值），`sheriff` 警长，`focus` 对质，`judgeVoice` 法官声线。按座号升序发满 `seats`，下标为 `id - 1`。新局每项包含座号 `id`、模型显示名 `model`、声线 `voice`、性别 `gender` 和背影编号 `coat`。为兼容旧录像，校验时允许省略后两项。 |
| `day`、`phase`、`fx` | 第 1 夜与第 1 天共用轮次 1。阶段决定公开演出，阶段与动作名按下表对应。缺省动效时省略 `fx`。 |
| `alive`、`badge`、`human` | 在场座号数组、持徽席、真人席。无徽或无真人用 0。失主离场至本批判胜前可暂存旧徽，终局不再交接。 |
| `order`、`direction`、`quiet` | 当天公开轮序，未排定用空数组。顺行 1，逆行 −1。连续完整空轮数，任意减员清零，平安日且整轮无人死亡才加一。 |
| `title`、`line`、`speaker`、`pair` | 本幕标题和完整原文，发言者座号，对质双方按发言顺序组成的数组。遗言席可已离场。 |
| `audio`、`cues`、`still`、`links` | 公开公告和发言可选的录音地址与分句，发言还可附静帧预显句及光弦，见第 5 节。 |
| `kind`、`voters` | 投票种类为竞选 `elect`、初票 `vote`、复票 `revote`。暗投仅列有资格的座号，顺序不表示提交顺序。 |
| `thinking` | 可选公开推演状态，例如 `{"seats":[1,3],"label":"深度推演中"}`。等待五路命令行模型时，随完整快照发送公开轮到的一席或整组，结束后省略。前端补「（不限时）」，只渲染微环与文字。 |
| `ballots` | 本轮已揭的票。竞选结清后清空，初票保留至复票结束，次夜清空。暗投本轮票尚未揭晓时不加入。 |
| `history` | 从首夜起累积的公开记录，按公告顺序排列。`day/title/line` 必填，发言可附 `speaker`，亮票附 `ballot`，出局附 `gone`，枪决另附 `shot`。公告的 `speaker/ballot` 可空。 |
| `gone`、`shot` | 本批直接出局座号按升序排列，平安时为空数组。实际开枪另发一幕，`shot=[射手,目标]` 且 `gone=[目标]`。不公开放弃或禁枪。 |
| `source`、`target` | 交徽时为失主和新持徽席，撕毁时目标 0。加冕仅发目标，无人当选为 0。 |
| `result`、`roles` | 仅终局。结果取好人胜、狼人胜、和局之一，身份表包含全部座号，JSON 对象键为十进制座号字符串。 |
| `recap`、`finale` | 仅终局。前者为按发生次序排列的中文字符串数组，记录逐夜行动、实际死因、复票、放逐、枪决和空轮判和等，禁止夹带私记。后者含翻牌顺序 `order` 和开局目标 `goal`。顺序必须恰好覆盖全部座号。 |
| `finale.ratings` | 新局首个终局帧即附全员评分，`finale.ratings.version = 4`（历史旧局 `v2 / v3` 归档评分原样保留），与赛后心得开关无关。含荣誉席号 `mvp`、`svp`、全席名次 `ranking` 和以座号为键的 `seats`。非终局不发送。 |
| `postgame` | 可选，仅终局。按座号列出成功复盘的模型身份、公开发言 `speech`、可选深度反思 `reflection`、1 至 3 条公开心得与可选原声和分句。每条心得不超过 60 字。 |

**评分和荣誉。** [共享评分模块](../web/js/scoring.js) 按本局实际席位记录 `id/model/role/camp/won`，包括真人与已离场同伴。每席另有整数分数 `score`、评级 `grade`、荣誉 `title`、一至两个事实标签 `tags` 和一句短评 `comment`。分数限于 50～99，90、82、74、65 分起依次为 S、A+、A、B，低于 65 为 C。全席按分数降序排列，同分依次优先胜方、存活者、小座号。胜方和败方各自排名最高的席位分别获 MVP 和 SVP。和局全员 `won=false`，全场第一为 MVP。和局或无败方时 `svp=0`，无荣誉席的 `title` 为空字符串。

公开轨、导演轨、角色档案、系列赛、补跑和经验写入统一调用 `resolveReplayRatings(frame, meta)`。已封存的 v2、v3、v4 评分原样采用。无有效版本时，按录像 `createdAt`（UTC）恢复，2026-12-28 13:00 以前为 v2，此后至 2026-12-30 14:40 以前为 v3，再往后或日期缺失时使用 v4。缺少 `finale.nights` 时和逐夜图表共用 `recap` 解析。整个过程只使用终局客观记录，不调用模型，不读取私记，不改写录像。

| 单局 v4 项目 | 计分依据 |
| --- | --- |
| 起分与发言 | 基础 62，胜 +7、和 +3，存活 +2。至少有一次有效公开发言时加 `min(5, 2 + 非过发言次数)`，平民另加 1。全「过」扣 6，无发言机会不扣。 |
| 女巫、守卫 | 实际保护好人活过当夜时，解药首夜救民 +2、救神 +6，次夜起 +12。守卫挡刀首夜 +16，次夜起 +12。同守同救首夜救民 +2、救神 +5、守卫 +12，次夜起两者各 +9。误救自刀存活狼 −4。按毒死记录，毒狼 +12、误毒好人 −10。 |
| 预言家、猎人 | 查出已出局狼人 +10、仍在场狼人 +7、好人 +3，同一目标只计一次。猎人带狼 +13、误射 −10。 |
| 警徽 | 以裁判公告为准。当选警长的好人 +3、狼人 +6。交徽给同阵营时预言家 +5、其他身份 +4，交给敌方 −2。 |
| 好人投票 | 每天按本人复票计一次，没有复票权则沿用初票。投狼 +5、误投神 −3、误投民 −2，复票改投狼 +3，投狼的关键半票 +4。好人连续弃票至少两次且全局没有投中狼扣 3 分。平民无误投、最多弃票一次时，一次命中另加 2，两次及以上另加 5。竞选票不计。 |
| 狼人个人表现 | 自刀骗解药且活过当夜 +8。夜刀实际击杀神职，在场狼每人 +3，最多 +6。参加焦点对质且当轮未被放逐每次 +3，上限 6。有放逐初票且该日结束仍在场每轮 +2，上限 4。放逐投好人每票 +3，投中当轮被放逐的神职再加 6、平民再加 4。参与非全弃的放逐投票且未被投每次 +2，上限 3。 |
| 高分折算 | 累计分 `points` 超过 88 时折为 `88 + Math.round((points - 88) / 2.5)`，再将最终得分限制到 50～99。 |

**赛后更新。** 原终局先行发布。播放器继续订阅，收到同局更高序号的终局时仅更新复盘区，保留翻牌和当前阅读位置。实时模式先将 `/voice/<局号>/p-<座号>.wav` 加入公开白名单再推送。默认模式先推送文字，配音完成后重新打开录像即可听取。真人席不参加，个别失败的模型可缺席。补跑只更新已有终局，不重算旧局胜负。

新复盘要求模型提交 `speech`、`reflection`、`lessons` 和 `voice_emotion` 四项。仅发言参与原声合成。固定声纹合成暂未启用情绪参数驱动。发言与反思去除语音标签后各须非空，最多保留 360 字。本地、单文件白板与云端公开轨均展示终局反思。旧录像缺少该字段时直接省略，补跑保留已有席位原文和原声。

`validate(config)` 要求 5 至 12 席，狼数为总数除以 3 向下取整。神数等于狼数或多一，至多 4，五席限一神。民数补足全桌，介于狼数和狼数加二之间。神和民开局都至少三席为屠边，其余屠城。目标全局固定。结算先清同批死亡、遗言和猎人枪，再依次查全灭、清狼、屠边或屠城、狼数严格多于好人且无活猎人和持毒活女巫、连续两整轮无减员。人数相等不会提前判胜。判定使用整批结清后的存活名单和毒药余量，因人数优势判胜时将原因记入 `recap`。

**夜间守护。** 每夜重置当夜守护目标，仅存活守卫本夜定案才能写入。上夜目标只用于禁连守，空守同时清除连守限制。守卫已出局时，后续夜不再有守护。同守同救且未中毒的刀口存活（无奶穿）。解药耗尽后女巫看不到刀口或空刀。黎明判死和终局 `finale.nights[].guard` 都只认当夜目标，未守时省略该键。逐夜记录仅在终局可附，按夜次列出实际刀、守、验、救、毒和直接死者。

**空轮。** 入夜锁定人数。晨间有直接死亡或枪决则清零，晨间判胜一律传入 0，不能按空轮判和。日终结清放逐、遗言与猎人一枪后，再比对入夜人数。整轮无人死亡才将 `quiet` 加一，否则清零。日终判胜按阵营优先级检查后才可因连续两整轮无减员判和。

**公开提示。** `thinking` 只允许公开席号和中性提示，禁止身份、思考内容、耗时、完成状态或行动。共同选择全程使用同一份公开资格名单，不随交卷增删或排序。暗投 `waiting` 按完整 `voters` 名单投影。夜间、私有回合和终局省略该字段。公开脉络与出局小标只从 `history` 中的裁判公告和已揭票箱生成。直接出局的公告标题以「黎明」或「放逐」结尾，枪决带 `shot`，夜亡一律只标夜次。

### 阶段和全部动效名

| `phase` | 投影所得 `fx` | 必要事件内容 |
| --- | --- | --- |
| `ready` | 省略 | 白天推演、接管或本席定案回执，首夜待遗言者继续在场 |
| `night` | `night` | 整夜统一公开标题和「天黑了。」 |
| `dawn`、`exile`、`shot` | 同阶段名 | `gone`，枪决加 `shot` |
| `speak`、`campaign`、`last`、`pk` | `speech` | 常规发言、竞选、遗言、平票对决，均有 `speaker` |
| `focus` | `duel` | `pair` 与 `speaker`，仅恰有一对互邀才依序发两幕 |
| `run`、`stay` | 同阶段名 | 整组报名或留选结清后一次公告。两幕均带报名名单 `candidates`，留选幕再附最终名单 `stage` |
| `waiting`、`reveal` | 同阶段名 | 暗投发 `kind/voters`，揭票发 `kind` 与更新后的 `ballots` |
| `badge` | `badge` | 加冕或无徽，`target=badge` |
| `transfer` | 有徽为 `transfer`，无徽为 `tear` | `source/target` 与更新后的 `badge` |
| `turn` | 省略 | 白天仅发给待行动的真人。夜间真人仍用 `night` |
| `end` | `finale` | `result/roles/recap/finale` 齐全 |

每份 `ballot` 的 `votes` 为已结清的有效选民记录，`id` 为选民，`target` 为去向，`weight` 为权重。弃票两值都是 0，普通投票为 1，警长有权投出的初票或复票为 1.5。竞选始终为 1。无权的活人仅列在 `excluded`，已离场者不列。`totals` 以座号字符串为键，只计正票。`leaders` 为最高正票的全部座号，无正票为空数组。复票限台下投台上，独立重新计票。`changes` 是把复票与初票按选民匹配后去向变化的**新票记录**数组，含改弃或弃转投，未改变时为空。原票从初票中查。仍平票或无票为平安日。

仅在投影的 `phase` 和 `fx` 都为 `reveal` 时，按最后一轮 `ballots` 持续绘制投票箭头和正票徽标。普通票用冰蓝，警长票加粗描金，改投用朱砂红，改投的警长保留粗箭。弃票只在脚下留环。所有并列领先者都标金色。暗投期间不显示票数和去向。

战局卷宗的关系星盘按轮展示已公开的记录。放逐含初票与复票，用绯红实线，竞选另用天青实线，警长加权用炽红粗一档的实线，枪决用橙红直线。改投用紫色长虚线，支持用玉绿点线，质疑用琥珀短虚线。警长改投保留炽红箭尖，选中加权且未选改投时整条显示为炽红实线。图例可多选，取所选类别的并集。未选择时只显示白天关系，夜间技能须有导演权限并主动选择。

无选民时直接跳过 `waiting`、`reveal`，不写入空 `ballot`。全员留选时发布 `badge` 公告无选民、无徽。全员上台完成对决后，保留初票，直接发布 `exile` 公告无选民、平安日。有人有票权但全弃时仍须同亮全部弃票。

## 4. 三路会话硬隔离

服务端先按会话裁剪并独立编号，再序列化 SSE。学生端不得接收可用前端切换恢复的全知流。教室共屏须使用单独授权的公开流。

| 会话 | 允许下发 | 必须排除 |
| --- | --- | --- |
| 隔离导演 | 公开快照及 `observer`，无真人，`human=0` | `seat`、未结清的个人答复、提交与修正进度 |
| 学生盲猜或真人共屏 | 公开字段。整夜只发一次暗幕，独立连续编号，日间只发布已结清的公共事件和资格信息 | `observer`、`seat`、夜行细节、他人私讯、锁定和纠错信息、局部票型 |
| 单席私屏 | 公开数据与且仅与当前授权席匹配的 `seat`。只有本人待决时提供 `seat.turn` | `observer`、其他席私讯与选择进度、可反推其他身份的额外夜间帧 |

狼队按入夜队序轮流密谋，多狼两轮，孤狼一轮。每席定案后，同轮后续活狼可见此前连续定案的原话。未定稿、改错和私记不传给同伴。每轮全部定案后才向导演发布一幕。每次刀票均同时暗投，齐备后才能在活狼间共享。初票最高正票有多个并列目标时，先向当夜活狼交明初票及并列目标，按原队序加时密谋一轮，再独立重投一次。任一轮全弃为空刀，唯一最高正票直接落刀。仅重投仍并列时按队序取首名投给并列目标的活狼裁决，并只把该狼移至队尾。

已离场的狼不获新夜情报。非狼不获知刀票、狼队顺序或密谋。女巫仅在仍持解药时获知原始刀口或空刀，不能自救也照见，耗尽解药后连是否空刀都不透露。预言家仅得本席查验的阵营，守卫只知上夜实际守护对象。两药皆无、无枪权或没有目标直接略过。任何流的公开历史都不含这些私讯。终局可以公布实际死因与夜行动，仍不公开席位私记。

### 导演字段与倒影

| `observer` 内字段 | 定义 |
| --- | --- |
| `identities`、`role` | 全席身份表和当前行动者身份。无行动者时 `role=null`。 |
| `potions` | `heal` 和 `poison` 分别表示尚有解药和毒药。未配置女巫时不显示。 |
| `thoughts` | 按定案公布顺序累计的模型自述依据。每项含 `id/day/kind/quote`，新录像增加 `thoughts[].action`，有目标时附 `target`，可附 `tags`。刀票附 `round`。动作摘要由裁判按已定选择生成，如「验 8 号 · 狼人」「放弃开枪」。旧录像可只有发言心声。 |
| `action/quote/tags` | 单席守护、查验、用药、开枪、交徽或撕徽及公开发言的本幕摘要、依据和短标签。放弃开枪仅记入轨迹，随下一幕送达，不增设暴露枪权的公开幕。 |
| `decisionKind/decisionNotes` | 仅在整组定案的公布幕提供。报名 `run`、留选 `stay`、揭票 `reveal`（`elect/vote/revote`）与落刀 `night`（`knife`）按席记录有依据者的 `id/role/kind/action/quote` 和可选 `tags`。票型另附 `target/weight`，弃票均为 0，无权席不列入。狼刀按轮次和入夜队序排列，弃刀目标为 0。 |
| `title/line/speaker`、`quote/detail` | 当幕导演标题、台词、发言席、下方心声与补充信息。只在获准时覆盖公开层。 |
| `fx` | `plot` 密谋，`knife` 刀票结清，`guard` 守护，`inspect` 查验，`save` 救，`poison` 毒，`clash` 仅用于旧录像明确记录的奶穿，`pass` 神职未行动。空刀用 `knife` 并省略目标。 |
| `pack/pair` | 狼队幕的活狼队序和密谋参与席。可为一人或多人。密谋的 `speaker` 为当前主述席。 |
| `audio`、`cues` | 仅导演夜行幕可附，格式同顶层，录音须伴随真实分句起点。多狼按本轮密谋顺序逐席朗读。 |
| `tags` | 可选的 `observer.tags?: string[]`，仅导演可见。本幕心声可附一至两个短语，如 `["盘票型","藏银水"]`。省略或为空时前端从已授权的心声中提取，旧快照无需补字段。 |
| `dialogue` | 仅导演 `night` 的 `plot` 幕。每轮结清后按当夜活狼队序发一组 `[{"id":3,"text":"我提六号。"},{"id":7,"text":"过"}]`，每席恰好一条。保留首席 `quote` 与其余席 `detail` 兼容旧播放器。盲猜、共屏、私屏均不传此字段，活狼本席通过自己的 `seat` 继承已知信息。 |
| `nights` | 导演逐夜快照。每夜有 `day/pending/plots`。每轮 `plots[].round` 为 1、2 或加时的 3，`entries` 与该幕 `dialogue` 一致。未定刀时省略 `knife`，空刀为 0，`knifeSource` 是演出来源。黎明统一填写 `deaths` 并置 `pending=false`。 |
| `nights[].reasons` | 仅导演的逐夜依据。可含 `guard/check/medicine` 单条记录（`id/action/quote`，可附 `target/tags`）与 `knife` 数组。刀票初投为 `round=1`，加时重投为 `round=2`。两轮依据在最终落刀幕同时写入，密谋加时只可见已结清初票票型。 |
| `nights[].knifeVotes` | 最终刀票全部定案后填写。按入夜队序每名活狼一项 `{id,target}`，弃票的 `target=0`。 |
| `nights[].knifeFirstVotes` | 仅发生分歧加时时记录已结清的初票，结构同上。加时密谋幕可见初票，此时不含重投结果。 |
| `nights[].knifeDecider` | 仅重投仍平票时填写裁决狼座号。三个刀票扩展字段均可省略，旧录像只在授权范围内从已播落刀幕 `detail` 补读明细。公开终局 `finale.nights` 不含这些字段。 |
| `source/target`、`inspectResult`、`clash` | 行动来源、目标，真实查验为金水或查杀，新局守救重合仍发 `save`，不得根据相同目标推断奶穿。旧局可保留 `clash=true`，正式死亡记录优先。最终刀票仍平局时来源为裁决者。 |

`project(frame, god, privateSeat)` 从公开白名单重建画面。只有开启全知、持有 `observer` 且无 `seat/human/privateSeat` 时才展开导演字段。暗投等待幕只保留身份表、已公布的心声历史和药瓶。报名与留选公布幕另可附本组依据。模型以 `monologue` 自述行动权衡，建议 25～80 字，空白或仅含语音标签的答复不入轨迹，不补写推测。旧录像无需迁移。

公开轨、云端 `publicFrame()`、盲猜、真人共屏及私屏均不传导演依据和思绪标签。公开历史、票箱与 `finale.nights` 始终只记录客观事实，终局也禁止写入 `reasons`。终局评分自带的 `finale.ratings.seats[id].tags` 是按公开事实计算的评分标签，与心声无关。以下是投影后生成的字段，发送端不要放到顶层。

- 夜间取 `observer.source || observer.speaker`，枪决取 `shot[0]`，公开发言或对质取 `speaker`。身份按 `observer.identities[id] ?? observer.role ?? null` 查找。获得身份时 `reflectionSeat` 是该席号，`reflectionRole` 与 `view.observer.role` 为该身份。其他幕三者都为 `null`。不能从票向、目标或原话猜测。
- 盲猜、真人共屏和真人私屏都强制三者为 `null`，不含 `identities/potions/thoughts/quote/detail/tags/dialogue`。仅授权私屏可保留 `view.seat`。即使终局翻牌也不恢复水下身份演出。倒影开关只控制绘制，不改变投影数据。
- 仅在组与组之间完成交接。后端验证未透视、一人一席、在场及权限，继承权益、私讯和旧决定。接管请求见第 7 节，切换会话由服务端完成。本机导演点按视角按钮只改变本地显示。云端老师直播切换视角时按第 8 节重新订阅相应轨道。

### 席位外观与录像兼容

新局以 `config.seats[id-1]` 为准。组局时显式填写的 `gender` 必须为 `male` 或 `female`，与指定的玩家声线、背影一致。缺少声线时按性别补选，缺少背影时按性别和座号补选。冲突配置在开局前拒绝。组局预设仅作预览，正式发牌会重新抽签。

旧录像保留原声线与原声。舞台和档案优先读合法的 `gender`，缺失或无效时按 `voice` 反查，未知声线按男声兼容。男席使用背影 1、3、4、7，女席使用 2、6、8、9。背影缺失或不属于该组时，按座号从小到大统计同一性别的席位次序，依次循环选用，包含已离场席位。回放无需改写文件。

[美术清单](../web/assets/art/manifest.json) 的 36 项纹理包含 1 张湖景、9 张静立背影、18 张男女成对的动作立绘、1 张旧版朱红立绘、1 张空衣和 6 张身份倒影。人物按 `anchorX` 对齐双靴，兜帽 `coat-5` 仅留作中性素材。两种发言、对质、遗言、狼人、预言家、守卫和猎人的女版使用 `-f` 后缀。女巫男版为 `pose-witch-m`，女版为 `pose-witch`。盲猜、真人共屏和私屏夜间始终只显示静立背影或空衣。

### 模型阵容与路由

`MODELS` 前 12 项保持预设顺序，5～12 席的默认阵容不变。九款 GPT 与 Gemini Hydrogen 共十款扩展型号可在 `config.seats[].model` 中按完整名称指定，也可以在自由组局选 9 席后点「GPT 专场」一次选齐。再次点按恢复默认阵容。模型抽签后按显示名匹配 [路由表](../config/roster.json) 的 `seats`，再查 `extraModels`。专场主备均使用表中同一 Codex 模型，下表为路由历史默认档位，正式开局以实际请求档位为准。组局厅可逐席选择全部 22 个模型键。

| 显示名 | 缩略名 | Codex 模型 | 思考档位 |
| --- | --- | --- | --- |
| GPT-6.3 Astra | 6.3Astra | `gpt-6.3-astra` | `xhigh` |
| GPT-6.2 Astra | 6.2Astra | `gpt-6.2-astra` | `xhigh` |
| GPT-6.2 Sol | 6.2Sol | `gpt-6.2-sol` | `xhigh` |
| GPT-6.1 Terra | 6.1Terra | `gpt-6.1-terra` | `max` |
| GPT-6.1 Sol | 6.1Sol | `gpt-6.1-sol` | `xhigh` |
| GPT-6 Astra | 6Astra | `gpt-6-astra` | `xhigh` |
| GPT-6 Sol | 6Sol | `gpt-6-sol` | `xhigh` |
| GPT-6 Luna | 6Luna | `gpt-6-luna` | `max` |
| GPT-5.6 Luna | 5.6Luna | `gpt-5.6-luna` | `max` |
| Gemini Hydrogen | Hydrogen | `agy:gemini-4-hydrogen-high`（备 `gemini-helium-high`） | `high` |

`混元 Hy4.1` 与 `深度 DeepSeek` 主通道优先走海外免费隔离会话 `codebuddy-intl`（独立 `HOME`，不透传国内 API Key/internal 环境变量），其余国产席位保持国内 `codebuddy` 主通道与 `doubao` 热备。`doubao`、`codebuddy-intl`、`codebuddy` 微信态与 `agy` 均内置单厂商串行排队与可配置防风控冷却间隔；主通道遇 `LIMIT`、`AUTH`、`UNSUPPORTED` 或 `ARGS` 时跳过二次重试直接切换热备。

### 持久会话与统一思考档位

新开对局默认全员采用 `effort: 'high'` 思考强度（保留历史合集实录中的原档位标注，亦支持显式覆写），并默认启用「一局一席一独立长会话」模式（`persistentSession: true`）：每个 AI 席位拥有独立工作目录与会话 ID，整局保持字节级恒定的 `systemPrompt` 与统一 `SESSION_SCHEMA`，首轮传入完整战况、后续回合仅追加新增公开记录与私有情报增量以命中五路 CLI（`codex` / `agy` / `codebuddy` / `codebuddy-intl` / `doubao`）的上下文缓存并自然延续记忆；Codex 优先粘滞原 Plus 槽位，发生换槽、主备切换或续话异常时自动回退为全量战况重建新会话，对局结束或终止后自动清理本局临时会话目录。

默认长会话使用**自然连续记忆（非严格信息迷雾）**。开局顶层另有两个独立布尔开关，默认均为 `false`，本机和云端共用，录像元数据保留原值。

- `strictFog: true` 让首轮、换槽、切路与重建提示均使用 `fogPublicView` 和雾化提醒。第 3 天起每席当日第一次行动清空上轮会话与游标，同一天可继续使用增量提示。无状态请求始终使用雾化历史。只缩略早于前一天的普通长发言，保留遗言、裁判公告、票型与本人私有事实。
- `strictModelOnly: true` 只调主路由和同型号热备，允许 `canonicalModel` 显式绑定的别名。拒绝实际回报异型号的答卷。可用通道均失败时保持原回合与已锁定选择，等导演重试。复盘及补跑同样禁止异型号。默认模式保留原跨型号回退。
- 同批独立行动按抽签后各席主路由的 `provider` 分队列，队内串行、队间并行，切热备时仍按实际厂商串行。所有席位使用批前快照，真人与 AI 全组定案才揭晓。

开局顶层 `effort` 可取 `low/medium/high/xhigh/max`，`persistentSession` 须为布尔值。录像元数据记录 `effectiveEffort` 和 `persistentSession`，复盘及无状态重试沿用有效档位。续话提供各席生死、空轮数、候选席、已揭票箱增量和本席最终定案回执。首轮与重建同样提供回合指引。润色只改发言正文，定案、公开历史、个人档案及复盘输入同步更新。公开复盘严禁复述私记原句。正式路由答卷必须提供 `choice`、`monologue` 和 `tags`。发言须提供合法 `voice_emotion`，静默动作缺省或错填时按中性处理。无路由信息的旧接口允许省略元数据。去掉语气标签与不可见字符后，发言必须至少含一个文字或数字。润色不能增删或替换明确提及的座号。

只有校验通过才提交会话和游标。空答卷立即清空绑定，同一回合第二次非法也清空，下一次按完整上下文重建。传输错误不计答卷次数。

通宵轮换默认关闭。仅当裁判进程设置 `WEREWOLF_CODEX_DRAIN_ALL=1` 时，先以 1% 的五小时余量门槛选槽，必要时检查白名单中仍有五小时和周余量的隔离槽位。撞限额后在同一把锁内标记冷却并换槽，本轮不复用已尝试的槽位。全池不可用时返回 `LIMIT`，主备同路时直接交由裁判挂起原回合。

## 5. Qwen3-TTS 离线语音与完赛补配

开局顶层字段 `voiceMode` 决定本局演播方式，写入新快照和录像元数据。显式指定时优先于旧布尔字段 `voice`，非法值返回 400。缺省时仅 `voice: false` 对应 `off`，其余情况（包括 `voice: true`）均为 `deferred`。

| 语音模式 | 对局和赛后复盘 | 文字录像完赛落盘后 |
| --- | --- | --- |
| `deferred`（默认） | 只发布文字，不请求合成，不播放静态法官音。自动推进无需等候朗读，手动步进、暂停、真人定案和导演授权仍有效 | 自动排入配音队列，下一局可立即开跑 |
| `realtime` | 逐幕合成、预演和控速，支持打断和停局取消。合成不可用时保留字幕 | 保存已发布的录音 |
| `off` | 纯字幕，静音 | 不自动补配 |

`POST /api/replays/:id/voice-backfill` 可对任意已完赛录像手动补配。后台按入队顺序逐局执行，与实时语音共用一个逐条串行的推理入口。公开原声按公开序号命名为 `<seq>-<speaker 或 0>.wav`，无动效的准备幕静默，共屏每夜只播首次入夜。两轨沿用相同的公开地址和分句。复盘更新沿用首次终局判决的录音，每席只读 `postgame[].speech`，写入 `p-<id>.wav`。夜行按导演序号生成 `d-<seq>-0.wav`，密谋逐席合成后拼接，只写入 `observer.audio/cues`。公开 `audioFiles/audioCount` 包含主幕和复盘原声，导演原声单列 `directorAudioCount`。

配音独立于胜负状态。已完赛录像的 `status` 始终为 `ended`。`voiceStatus` 从 `pending`（待配）进入 `running`（执行中），全部校验通过后为 `ready`。中断时已提交部分录音为 `partial`，无成果为 `failed`。`voiceProgress` 的 `completed/total/skipped` 分别表示已处理、计划和沿用的录音数，包含导演轨和复盘，重复终局只计一次。`voiceModel` 记录合成服务报告的模型。每八条新录音和结束时提交一次，先在本局音频目录暂存，核对 WAV 和字幕时钟，重建双轨 JSON、增量 NDJSON 及公开白名单，最后发布 `meta.json`。有 `auditVersion` 的录像按同一审计规则复读，保留判决、座位和历史。

从仓库根目录执行下列命令。默认复用已对齐的有效 WAV，修复缺失文件、错误时钟和未完成的条目。`--force` 从头重配，包括已有的 Ming 原声。强制重配中断后，普通续跑会从已提交的前缀继续。输出每条进度、总耗时和 RTF（耗时除以新合成的音频秒数）。命令行只写目标录像，不更新模型经验。

```sh
npm run test:tts
npm run voice:backfill -- "$gameId"
npm run voice:backfill -- "$gameId" --force
```

命令行按需拉起并回收本机守护进程。另有常驻实例时配置 `WEREWOLF_TTS_URL` 与 `WEREWOLF_TTS_TOKEN`，两端使用同一个 `WEREWOLF_REPLAY_ROOT`。裁判自行管理的进程占用本机 3911 端口时，可直接用管理接口。要保留原版，先复制整个局目录到临时录像根，再指定该根运行命令行。

参与者排座、身份、性别和真人随机席号分别抽签。人数为偶数时男女各半，为奇数时等概率决定哪一方多一席，再洗牌分发。男女声线各六条，分池洗牌，同局不重复。背影每组四款用完再洗，跨轮相邻两款不同。真人遵循相同分配。演练时给定 `seed` 可复现抽签。正式接口不接受种子，每局独立随机。模型路由和跨局经验仍按 `model` 匹配。发言、密谋、复盘和录像重配均按本局 `config.seats[id-1].voice` 选声。下表是 `preset()` 的预览顺序，奇数席男声、偶数席女声。法官灵决冥为独立男声。

| 席号 | 声线 | 席号 | 声线 | 席号 | 声线 |
| --- | --- | --- | --- | --- | --- |
| 1 | 灵阅川 | 5 | 灵惊鸿 | 9 | 灵断尘 |
| 2 | 灵妙音 | 6 | 灵惜蕊 | 10 | 灵语萱 |
| 3 | 灵渊霆 | 7 | 灵旭扬 | 11 | 灵思齐 |
| 4 | 灵妩月 | 8 | 灵语烟 | 12 | 灵慈萱 |

默认离线模型为 `mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit`，缓存须包括 `speech_tokenizer/`。守护进程按模型实际采样率将[声纹清单](../server/voices/manifest.json)中的参考音转为常驻内存的单声道浮点波形。Qwen3-TTS 使用 24000 Hz，去除全部 14 种 Ming 专属英文标签，以 `lang_code="chinese"` 和声线对应的 `ref_audio/ref_text` 合成，无参考音则省略这两个参数。设置 `WEREWOLF_TTS_MODEL=mlx-community/Ming-3.0-tts-0.5B-bf16` 可切回 44100 Hz 的 Ming，保留控制标签、`lang_code="zh"`、`raw_text=True` 和 `trim_silence=False`，无锚点时沿用原始声线。两者的字幕均去掉控制标签，固定声纹忽略情绪参数。输出单声道 PCM_16 WAV，客户端仅接受 24000、44100 或 48000 Hz，按成品采样数计算分句和时长。默认自适应语速只对偏快的语句做保音高减速。

13 条声纹均用从容略慢的日常聊天语气，参考稿含 28～34 个汉字和 3 处逗号气口。正常播放时玩家目标为每秒 3.5～4.5 字，法官为每秒 3.3～4.2 字。参考音按去除首尾多余静音后的时长和汉字数质检。玩家允许每秒 3.4～4.6 字，目标 4.0 字，法官允许每秒 3.2～4.3 字，目标 3.75 字。每条最多试 10 次，首个语速合格、内部无长静音且结尾无突断的候选即采用。全部不合格则停止发布。

如需重新设计参考声纹，停止裁判后执行 `../tts-voice-test/.venv/bin/python server/scripts/build-natural-voices.py --rebuild-anchors`。该维护脚本使用 Ming 专属声纹设计指令，会重制参考音与静态法官旁白。日常补配直接使用现有声纹。

法官 `judgeVoice` 为 **灵决冥**。开启语音时，每条公开公告按实际人选、票型和结果合成，发言或过用本席声线。导演夜行录音位于 `observer.audio`，不得复制到顶层。仅在实时语音降级或旧录像缺少公告原声时使用[本地语音清单](../web/assets/audio/judge-manifest.json)的 13 条 WAV。已定案的连序发言或夜行可在播放期间预演下一幕，未发布的录音禁止读取。真人待决和可接管边界不得提前越过。

| 公开幕与条件 | 文件 |
| --- | --- |
| 当夜第一幕 `fx=night`，无导演动作、无私屏待决 | `judge-night.wav` |
| `dawn` 的 `gone` 为空或有出局者 | `judge-dawn-peace.wav` 或 `judge-dawn-loss.wav` |
| `badge` 且有人持徽，交徽，撕徽 | `judge-badge.wav`、`judge-transfer.wav`、`judge-tear.wav` |
| `reveal`，猎人实际 `shot` | `judge-reveal.wav`、`judge-shot.wav` |
| `exile` 有放逐者或平安日 | `judge-exile.wav` 或 `judge-peace-day.wav` |
| `finale` 好人胜、狼人胜、和局 | `judge-win-good.wav`、`judge-win-wolf.wav`、`judge-draw.wav` |

无徽也由模型播报，降级时无对应静态片段。盲猜每夜只播公开入口，任何私密动作、后续折叠帧和私屏定案均不得触发入夜播报。人声关闭、拖动时间轴或已有玩家录音时禁播法官。两者共用一个媒体元素及倍速，点按重播本幕可从头重听。录像自动演播等到媒体自然结束并满足本幕阅读保护时长才推进。线上仍由下一份快照推进，播报不会阻塞裁判。

五路 CLI 接入时，常规公开发言第 1 天建议 40～90 字，第 2 天起建议 80～160 字，篇幅不参与合法性判断。每次发言的 `line` 和对应 `history[].line` 保存同一份完整原文。导演流的 `observer.quote` 保留本席自愿提供的完整心声，每轮狼队密谋的 `observer.dialogue[].text` 分别保留每席完整意见。三者均不截断，不为分页拆分裁判回合。密谋整轮结清后才发送，盲猜、共屏和私屏都不得附带导演字段。

- 左上角「发言」等阶段主标题、公告标题、抽屉与复盘馆标题、真人定案标题、终局宣言、待机片名和操作按钮统一用常规字重宋体（`--song`，400）。阶段主标题字号为 `.78rem`，字距为 `.07em`。
- 单句公告正文、发言全文、三行提词句、战局卷宗和赛后复盘的发言正文使用无衬线体（`--sans`，400）。可点按跳读的提词句也按正文排版。章节信息、模型名、席号和统计读数保留无衬线体（`--sans` 或 `--display`），席号、票数和统计读数使用等宽数字（`tabular-nums`）。
- 水底心声、狼队密谋、私记、舞台氛围短注和终局副语使用常规字重楷体（`--kai`，400）。
- 首屏使用系统字体栈。非苹果电脑在联网且缺少本机宋体时，待盐湖原画就绪后按需从 jsDelivr 加载 Noto Serif SC 和 LXGW WenKai 的常规字重分片。单文件白板须先取得签名素材表。纯离线放映包、断网和 macOS 均不请求网络字体，字体源不可用时继续使用本机字形。文字保留单层轻影，不加粗描边、重字重、多层套框或内嵌粗阴影。
- 公告按左侧摘要与舞台右边距之间的净宽实测字号，保持字形比例，最多三行。报名和退水名单整段同屏，换行保留完整席号。玩家发言默认显示全文，可切换三行提词卷、调节三档字号、点句跳读。正文与心声共用四周羽化的雾面，白天正文用浅色，夜晚和强光白板用深青色。立场微签仅摘录本次公开原话中的口头声明，不读取心声、底牌或票箱，不写入裁判事实。
- 心声超过 28 字或补充信息较长时，导演可滚动密思折卷或点击「全思」。狼队长篇密谋独立滚动。展开任一卷暂缓录像自动切幕，语音继续，最后一卷收起后恢复自动切幕。线上仍以新快照为准，撤销权限时立即清除旧视角正文及标签。
- 单席行动和发言的心声卷显示身份、动作与依据。群体公布幕按席列出依据，刀票汇总放在首行。「全思」展开时留出席位牌与票数的位置，临时收起回放滑轨。切回盲猜、真人接管或授权失效时同步移除舞台及卷宗中的导演内容。
- 战局卷宗按夜展示已公布的狼刀、守护、查验和用药依据。历轮票型按历史记录的 `day`、票箱的 `kind` 和投票人 `id` 匹配心声，票重以该轮票箱为准。角色档案只在有记录时显示心声轨迹，超过三条且跨类别时可筛选发言、投票与竞选、技能与夜行。
- 优先按句末标点切分，每段以 38～60 字为宜，最长 65 字，短句不补字。句间默认停顿 220 毫秒，`pauseMs` 可取 0～5000。仅把单句内部连续超过 0.58 秒的静音压缩到 0.24 秒，在接缝处交叉淡化 15 毫秒。至少 8 字的句子若短于 0.35 秒或超过每秒 9.5 字，重试一次并采用较长的有效片段。合成为一段完整、同源可读的录音，`audio` 发送相对页面的地址或同源绝对地址。返回真实音频类型，例如 `audio/wav`。前端用 Fetch 读取整段后建立本地媒体源。
- `cues` 为按起点严格递增的二元数组，第一项从 0 开始，单位秒，可含小数。每句到下一句起点结束，末句到音频结束。时间以最终拼接和停顿处理后的媒体时钟为准，所有起点均小于录音时长。`cues` 只定位朗读高亮。提词段落和全文以 `line` 为准，保留未合成的标签、标点和换行。`still` 为兼容字段，不拼接到正文。音频载入或解码失败时从原文重新分页。首次播放受浏览器限制时显示「点击开启实时语音」，点击后从头补播当前幕。
- `links` 每项用 `from/to` 指向席位，`tone=red` 表示质疑，`gold` 表示支持。`cue` 为从 0 起的分句索引，−1 对应预显句，省略时不按分句过滤。`start/until` 可选，为从本幕开始计算的演出秒数。点名光弦只用于演出，不能充作选择。
- 无录音时省略 `audio/cues`，前端按标点拆分正文。两至五句显示分句点，超过五句可滑动细线或点按上下句，跳到对应的 `voice.currentTime` 或文本段。录像的 0.5、1、2 倍速调整播放与阅读节奏，不改变原始起点。直播按同一授权流内的推送顺序展示，当前原声尚未结束时可暂存后续快照，真人待决、换局和撤权优先处理。实时模式下服务端应在语音可读后再送发言快照。
- 「声画与显示」分别保存人声语音、背景音乐和动作音效的开关与音量。`arena.prefs.v1` 旧配置沿用原值，新增 `bgmMuted=false`、`bgmVolume=0.32`。用户首次交互解锁音频后，前端按投影幕次取用[六首实录](../web/assets/audio/bgm-manifest.json)。组局与和局沿用待机曲，整夜共用夜曲，竞选、暗投、揭票、对质、开枪和警徽动作共用紧张场景，其余白昼沿用日间曲。好人胜和狼人胜各用一首终曲。选曲不读取私密行动或局部票型。
- 场景切换交叉淡化 2 秒。人声发声时，配乐在约 0.35 秒内降至当前音量的 28%，暂停、结束或静音后约 1.2 秒恢复。页面隐藏时配乐淡出，返回时恢复。配乐缺失或解码失败时，语音与演播照常进行。

无录音时的整幕阅读预算与 [导演节奏模块](../server/director-pace.js) 的 `displayMs` 使用相同计算方式。取正文与心声中较长者的字符串长度，密谋正文按各席原话拼接。以每秒 6 字加 0.6 秒计算，同动作最短时长取较大值，未指定动作下限为 1600 毫秒。每页按原文字数占比分配该预算。有录音时裁判还保障媒体时长和对应法官片段的播放时间。阅读预算不参与任何行动的判定。

发言片段示例

```json
{
  "speaker":1,
  "line":"我昨夜验了三号，三号查杀。今天我建议大家先听三号解释，再核对昨天的票型。",
  "audio":"/voice/g42/16.wav",
  "cues":[[0,"我昨夜验了三号，三号查杀。"],[3.25,"今天我建议大家先听三号解释，再核对昨天的票型。"]],
  "links":[{"from":1,"to":3,"tone":"red","cue":0}]
}
```

## 6. 私屏定案、纠错与锁定

`seat.brief` 是授权私屏独有的「本席所知」字符串数组，按当前时点生成，置于定案栏顶部。共屏和盲猜整段剥离 `seat`。旧快照缺少摘要时仍可查看本席记录。

| 身份 | 摘要内容 |
| --- | --- |
| 狼人 | 同伴座号与生死、在场狼的当前裁决序，以及本人参与的当夜密谋、已齐的刀票和已定的刀口。本席发言时可见同轮前序定案原话，加时可见初票和并列目标。新夜清空当夜摘要，保留合法历史。 |
| 女巫 | 余药状态。仅在用药环节已获刀讯且仍有解药时显示「本夜刀口：4号」或「本夜空刀」。不能自救也照见，失去解药后不提供新刀讯。 |
| 预言家 | 按夜次列出本席已完成的查验，例如「第1夜 5号 好人」。不验无结果，不报具体神职。 |
| 守卫 | 例如「上夜守护：4号（本夜禁守）」或「上夜未守」。不告知是否守中。 |
| 猎人、平民 | 在场、持徽与投票资格。猎人另列本批枪权。可做动作仍以 `turn.choices` 为准。 |

`seat.id` 是授权席号，`role` 是本人身份，`rights` 是生死、持徽、可用药瓶、上次守护或狼队顺序等适用权益的中文说明，`records` 是仅本席可见的历史字符串数组。每次重发完整记录，保留本席已定选择、合法私讯及真人自己写下的私记。接管继承原席已知查验等事实，不下发原模型的 `monologue`。没有轮到本人时省略 `turn`。

`turn.id` 在本次决定与重交期间固定。`kind` 指动作种类，密谋时 `round` 表示第几轮，3 为加时。`label` 为中文标题，`audience` 为「仅狼队」「全场」「仅裁判」之一。`choices` 只含合法动作和必需的单一目标，第一项固定为唯一兜底。`reason` 可预告限制，`error` 是本次退回原因，`attempts` 为已退回数，首次可省略。以下为一次合法退回的回合片段。

```json
{
  "id":"g42-28","kind":"guard","label":"守护","audience":"仅裁判",
  "choices":[{"action":"空守"},{"action":"守","target":1},{"action":"守","target":3},{"action":"守","target":5}],
  "reason":"上夜已守 4 号，本夜不可连守。",
  "attempts":1,"error":"上夜已守 4 号。本夜可守 1、3、5 号，或空守。"
}
```

### 请求与响应

向 SSE 的同源 URL 发送 `POST`，请求头为 `Content-Type: application/json`。请求体的 `turn` 为回合标识字符串，`seat` 为本人数字座号，`note` 为独立可选的本席私记，界面可传空字符串。

```json
{"v":2,"version":2,"game":"g42","turn":"g42-28","seat":5,"submissionId":"1d42f8c2-a7","choice":{"action":"守","target":3},"note":"先观察明天的票型。"}
```

普通行动的 `choice` 只传 `action` 与该选项要求的 `target`。选择「发言」时传 `{"action":"发言","text":"本次正文"}`，去除两侧空白后必须非空。过、空守、弃票等无目标动作只传 `action`。不接受额外键、多目标、缺项、越权或过期选项。正文长度、立场和真假不影响合法性。

| `turn.kind` | 可选动作与范围 | 首项及第三份非法时的唯一结果 |
| --- | --- | --- |
| `plot/last/campaign/speak/focus/pk` | 发言，密谋仅当夜活狼可见，其他发言面向全场 | 过 |
| `knife` | 刀任一入夜活人，含本人和同伴 | 弃票 |
| `guard` | 守入夜活人，可自守，上夜实际守护席除外 | 空守，打断连守 |
| `check` | 验其他入夜活人 | 不验 |
| `medicine` | 有解药且满足自救档时可救刀口，有毒药可毒其他入夜活人。两项互斥 | 不用药，不扣瓶 |
| `shot` | 普通刀死或被放逐的猎人，在同批遗言后开枪选择尚在场者 | 放弃本枪 |
| `run/stay` | 参选、留选，留选仅限报名者 | 不参选、退水 |
| `elect` | 非留选者投一名留选者 | 弃票 |
| `transfer` | 退场持徽者交徽给本批结清后的在场者 | 撕徽 |
| `invite` | 邀请另一名在场者 | 不邀约 |
| `vote/revote` | 初票投其他活人，复票限台下投一名台上者 | 弃票 |

1. 服务端先核验会话、局号、席号与当前回合。非本人的提交、已锁定回合的重发和过期请求不可消耗机会。按局号、回合号和席号锁定合法结果，重送已锁定结果幂等。未定案的两次重交仍用原回合号。每次人工定案附带非空字符串 `submissionId`，最长 128 字符。同一份网络重试复用原编号，服务端按局、回合、席号及编号去重。规则退回后再提交使用新编号。未附编号的旧调用仅保留锁定后的幂等性。
2. 只计明确提交的非法选择。点击禁选席、停留、断线和网络失败均不计。第一、第二次非法仅向本人用新 `seq` 重发相同回合、原合法选项、中文 `error` 和 `attempts=1/2`。其他人的已锁定选择不变。
3. 第三份仍非法，按表中首项直接结清并记录，撤去本回合的 `turn`，不得再发第四次请求机会。本人主动选择首项可立即结清。共同选择待全组锁定后才一次公布允许公开的结果。
4. 成功收件返回 204，仅显示「已送达 · 等待裁判裁决」。收到撤去本次 `turn` 的 SSE 快照才确认锁定。前端按局号、席号、回合号在内存中暂存正文和私记，切屏与两次退回均恢复，锁定或离场后清除。非 2xx 或网络错误只触发重试提示，不能代替规则退回。裁判应为已收件的本人推送更新，不能在公开流泄露提交先后、改错或锁定进度。

## 7. 同源导演控制面 API 与部署约定

### 7.1 入口与授权

本机使用终端打印的 `http://127.0.0.1:3900/?boot=<一次性引导码>`。页面立即用 `history.replaceState` 移除查询串，向 `POST /api/auth/bootstrap` 发送 `{bootstrapToken}`。裁判核销后返回 `{csrfToken}`，另签发独立随机会话 Cookie `arena_admin`，属性为 `Path=/api; HttpOnly; SameSite=Strict`。导演页将 `csrfToken` 写入本标签页的 `sessionStorage`，只在原页刷新时恢复。退出导演台、进入观演页和管理请求返回 403 时清除。禁用存储时授权仅在当前文档内有效。干净根地址返回待机页，只有会话 Cookie 的新标签不能管理对局。分享窗口使用 `noopener,noreferrer`。

所有其他管理接口均要求本机同源、会话 Cookie 和匹配的 `X-Admin-Session`，拒绝地址栏导航及受限来源。仅回环启动器可凭 `X-Admin-Token` 读取 `GET /api/health`。写操作须携带同源 Origin，POST 使用 JSON，最大 256 KB，超限返回 413。开局、控制、接管均携带 `expectedGame`（空闲为 null），在执行前核对，不符返回 409。正式开局拒绝 `seed` 或 `preview`。带观演凭证的页面不请求管理接口。

### 7.2 管理接口

| 请求 | 请求内容与响应 |
| --- | --- |
| GET `/api/session` | 返回 `{admin:true,status}`。 |
| GET `/api/state` | 返回对局状态和配音队列 `voiceQueue`。`current` 为当前任务（含 `game/force/completed/total/skipped`）或 `null`，`pending` 为按顺序排队的局号数组。空闲时 `status=idle`，`links={}`。有对局时包括 `game/status/voiceMode/day/phase/alive/human/blindStart/directorPeeked/canTakeover/links/pace`，可选 `fault` 和 `recordingError`。 |
| GET `/api/health` | 返回 `cli`、`tts`、`active`。常规检查可执行文件、登录标记及 Codex 的 `pool.available/slots/busy`。主动探活改用 `POST /api/health/probe`，提交 `{}` 后返回各自的 `probe`。语音使用 `model/ok/ready/standby/device/sampleRate/queueLength`，不可用时降级为字幕。 |
| POST `/api/games` 或 `/api/game` | 提交 `{config,human,blindStart,pace,speed,voiceMode,voice,memory,postgame,effort,persistentSession,strictFog,strictModelOnly}`，成功返回 201 和新局状态。板子沿用第 2 节，`human` 为 0（全模型）、具体席号或 `"random"`。随机入席从全部座号中等概率抽选，与底牌、模型、性别相互独立。响应的 `human` 始终为数字，`blindStart` 仅用于未选真人时的盲猜开局。默认 `pace="manual"`、`speed=1`、`voiceMode="deferred"`、`memory=true`、`postgame=true`。关闭记忆会同时跳过读写，仍可在本局展示赛后心得。关闭复盘只发布原终局。前局运行中会先停局归档。 |
| POST `/api/director/control` | 提交 `{action}`。支持 `step/manual/auto/pause/resume/retry/stop`。调速用 `{action:"speed",speed:0.5}`，可选 0.5、1、2。成功返回更新后的状态。 |
| POST `/api/takeover` | 提交 `{seat:席号}`。只在未透视、无真人且已结清的可接管边界允许接管在场席。成功返回更新状态、`seat` 和 `links.seat`，原导演凭证立即失效。不可接管返回 409。 |
| GET `/api/replays` | 返回按开局时间倒序的录像元数据数组，含 `game/createdAt/config/status/hasHuman/frames/audioCount/postgameCount/memory/effectiveEffort/persistentSession/classification` 及已有的 `result/voiceMode/voiceModel/voiceStatus/voiceProgress`。运行中隐藏导演轨计数。 |
| GET `/api/series` | 返回按合集创建时间倒序排列的可用系列赛摘要。目录不存在或没有完整合集时返回 `[]`。 |
| GET `/api/series/:id` | 返回 `{meta,overview,leaderboard,records,matches}`。合集不存在、清单无效、缺局或尚未归档时返回 404。 |
| GET `/api/replays/:id?view=public` | 返回单轨 `{meta,frames}`。默认公开轨。终局或停止后可取 `view=director`，运行中请求全知轨返回 403。两轨均不含私屏对象。 |
| POST `/api/replays/:id/voice-backfill` | 本机管理员提交 `{}` 或 `{"force":true}`，返回 202 和 `{game,voiceStatus:"pending"}`，进度见 `/api/state` 和 `/api/replays`。参数错误返回 400，录像不存在返回 404，未完赛、已入队、正在配音或正在补跑复盘返回 409。 |
| POST `/api/replays/:id/postgame` | 提交 `{}`，仅允许完整结束且仍缺 AI 席复盘的录像，只补缺席部分。返回 `{game,postgameCount,postgame}`，经验写入失败时附 `warning`。全席已齐、并发补跑或尚未结束返回 409。全部模型失败返回 502，可重试。 |
| GET `/api/memory` | 按模型正式名返回 `{games,lessons,lastSummary:{game,role,result,date,summary},rounds}`。永久保存全部有效通用心得和逐局复盘，旧库缺少 `rounds` 时按空数组读取。 |
| DELETE `/api/memory` | 清空模型经验，带 `?model=正式名` 时只清空该模型。成功返回 204。保留录像与已开局的上下文。 |
| DELETE `/api/replays/:id` | 删除两轨及其原声，成功返回 204。当前局仍在运行、待配音、配音中或补跑复盘时返回 409。 |

每份 `rounds[]` 含 `game/date/board/days/result`、逐轮战报 `recap`、本席 `self` 和其他成功复盘席位 `tableSummary[]`。两类席位都保留 `role/won/score/title/speech/reflection/lessons`，本席另含 `camp/grade/comment`，他席另含 `model`。评分与荣誉沿用终局口径。旧复盘缺少反思时记忆中留空。补齐后合并全桌发言，按局号覆盖该局记忆。同模型多席时另以 `seatId` 区分，每席独立保存，累计局数按局号去重。

开局只读一次，按模型名将 `{lessons,recentRounds}` 加入该模型的 `private.experience`，均为空时省略。复盘按结束时间从旧到新排列，移除语音标签、控制符和含提示注入词的句子。每局保留完整战报列表，每条最多 120 字。他席发言与反思分别最多保留 180、260 字。旧局仅供回顾，座位与底牌已重新随机分配，不得沿用旧局对应关系。整包不随对局快照下发。开局全量注入所有局次与心得，由官方 CLI 管理上下文压缩。白板按模型展开并分页显示，早年已被裁掉的记录不会自动恢复。纯心得来源索引仅在本机用于修订和去重。

`status` 还可为 `running/ended/stopped/failed/interrupted`。运行中出现 `fault.retryable=true` 时在原回合等待 `retry`，未透视时只返回脱敏提示。节奏状态 `pace` 包含 `mode/speed/paused/waiting/buffered/stopped`。步进与倍速只控制已结清画面的展示，真人与模型行动均无倒计时。

### 7.3 页内直播、分享与回放

导演台读取 `/api/state`，对运行中局在页内调用 `connect`。纯 AI 透视局连接 `links.director` 并默认透视。盲猜或真人局仅连接 `links.public`。计划透视（`directorExpected`）时在首个隐藏幕等待导演连接（`directorConnected`），实际发送透视快照后锁定 `directorPeeked`，本机切换显示不会恢复接管资格。导演页始终保留干净地址，不导航到状态中的 `entry`。真实切幕只消费 SSE，媒体结束和本幕分句不发步进指令。离开直播时调用返回函数的 `.close()` 释放连接。返回待机或载入录像不终止后台对局。终止直播后自动回到全员落座的待机幕。

共屏地址由 `origin + '/?stream=' + encodeURIComponent(links.public)` 生成。私屏用 `links.seat`，仅交给本人在独立设备打开。换局后旧凭证失效，应分发新链接。只有监听 `0.0.0.0` 时，状态和体检接口才提供非内部 IPv4 的 `lanOrigins` 候选列表，回环监听时为空。选择可达的局域网地址替换分享链接的 `origin`，导演继续访问回环地址。

真实录像保存在 `replays/<局号>/`。双轨增量日志使用 NDJSON，结束写入完整 JSON。新局判决后另存含座号、轮次、环节、最终选择、兜底标记与脱敏执行记录的 `decisions.json`，仅供服务端复盘和审计，不随录像接口发送。旧录像仅从双轨已记录的内容恢复个人决定。启动时将遗留运行局标记为 interrupted，已写入判决和结束时间的保留为 ended。播放器只加载所选轨道，时间轴将同局连续两次终局公告合为最后一幕，继续使用第 3～4 节的投影规则。已发布的席位 WAV 通过 `/voice/<局号>/<文件名>.wav` 读取，支持 Range。导演专属 `d-<序号>-0.wav` 在直播时须附 `?s=<本局导演流凭证>`，结束后须携带全知回放接口返回的 `X-Replay-Session` 响应头作为请求头。公开与私屏链接均无权读取。[ReplayDirector](../web/js/replay-director.js) 按路径去重预载该轨的公开原声（含赛后复盘）、获授权的导演夜间录音与所需的静态法官片段。`preload(signal)` 优先加载当前幕及随后六幕，其他原声按幕序四路并发补齐。预载可取消，缺失按路径计数。`preloadWindow(centerIndex, radius, signal)` 可单独加载中心幕前后指定半径内的原声，复用同一授权与缓存。命中缓存可断网回放。缓存为空时只按需补取当前获准的录音，按同一路径缓存，失败时保留原文。公开请求不附带导演凭证，私密请求校验局号、幕次和视角，禁止重定向。

WebGL2 上下文丢失时暂停绘制，继续接收授权快照。上下文恢复后复用已解码原画重建着色器、纹理和顶点数组，从最新快照恢复。舞台全程支持触屏点按与拖动，无自定义快捷键。底部控制条默认展开，点按「收起」或「展开操控」切换。[录像时间轴](../web/js/replay-transport.js) 按当前视角和过滤条件生成，按住滑块预览，松手或取消即淡出。当前幕仍可访问时，过滤只更新步数与时间条。阅读、倒影、心声和白板偏好不重载人声。同一授权会话切换视角时仅保留两边共有的公开原声，私密文字、媒体、倒影和时间条标记同步撤除。换局或授权失效时清空媒体及待显示快照。

### 7.4 启动与退出

双击根目录的 `start-arena.command`，或在终端使用 `HOST=0.0.0.0 PORT=3900 ./start-arena.command` 开放教室局域网。脚本检查 Node.js 和端口，生成临时管理令牌，启动 `server/index.js` 并轮询体检。常规体检只查询语音状态，首次合成或主动探活时加载模型。`WEREWOLF_TTS_DISABLED=1` 禁用语音服务。就绪后脚本打开本机一次性导演入口。Ctrl+C 或关闭终端时脚本向本次启动的裁判发送 SIGTERM 并等待退出，由裁判归档、回收模型进程以及本地语音子进程。

### 7.5 系列赛合集

两条合集接口均为只读，沿用第 7.1 节的本机同源导演会话。未授权请求、跨源请求和受限观演链接返回 403。接口不返回双轨帧、心声、个人行动、录音路径或回放凭证。点选单局后另行请求第 7.2 节的公开或全知录像，沿用原回放鉴权与换局清理流程。

每套合集在 `<replayRoot>/series/<id>.json` 保存一份清单。可直接写入文件或在本机归档脚本中调用 [系列赛存储](../server/series-store.js) 的 `saveSeries`。以下为字段示意，实际十局顺序见[九席锦标赛清单](../replays/series/gpt9-evolution-10games.json)。

```json
{
  "id": "salt-cup",
  "title": "盐湖系列赛",
  "subtitle": "两局对照",
  "createdAt": "2026-12-27T02:30:00.000Z",
  "gameIds": ["game-a", "game-b"],
  "summary": "由导演撰写的赛后总复盘。",
  "highlights": [{"title": "看点", "text": "基于录像核实的单条观察。"}]
}
```

- `id` 与文件名一致，合集和录像编号只允许 1～100 位英文字母、数字、下划线和连字符。`title` 非空，`createdAt` 为带时区的日期时间。`gameIds` 至少一项，按赛程排列，局号不得重复。`subtitle`、`summary` 和 `highlights` 可省略。清单保存引用、文字及按局号记录的实际档位 `effectiveEffort`，移机时需一并迁移对应的单局录像目录。
- 只纳入 `status=ended` 且局号匹配的终局。逐局调用 `loadReplay(gameId, 'director')` 还原完整 `history`，再取 `frames.at(-1)`。增量日志末行可能只包含空历史。缺局时整套合集从摘要列表撤下，剩余录像恢复单独展示。多个合集可引用同一局，录像馆折叠区按局号去重。
- 摘要含 `id/title/subtitle/createdAt/gameIds/gameCount/goodWins/wolfWins/draws/totalAudio/totalDirectorAudio`、`champion {model,powerScore,rawAvgScore,avgScore,grade}` 和 `mvpLeader {model,mvp}`。并列 MVP 次数最多时，封面摘要取综合排名靠前者，详情保留并列名单。
- 详情的 `meta` 含清单中除 `gameIds` 外的字段。其余数据由[共享聚合函数](../web/js/series.js) 计算，按 `ratingVersion` 展示每局实际计分版本，混合合集分别说明。比例均以 0～1 返回，分母为零时返回 `null`，画面显示「—」。均分与平均轮数保留一位小数。

**执行归属。** 路由按主通道型号核对实际型号，异名同款由 `backup.canonicalModel` 显式绑定。录像决定的 `executions[]`、双轨终局的 `finale.executions[座号][]` 记录 `actualProvider`、`actualModel`、`effectiveEffort`、`fallbackUsed` 和 `crossModelSubstituted`。终局另附 `day/kind`，润色附 `polish`。复盘由 `postgame[].execution` 标记实际执行者。禁止公开凭据、槽位、线程号及目录。终局前不发布归属流水。跨模型代打保留单局事实，`matches[].substitutes` 列明席号、原模型与实际型号，该席不计系列赛和跨局记忆。仅复盘代打时排除该份心得。同型号换通道照常计入。若某一阵营全部席次被剔除，缺失的平滑均值取合集剩余有效席次均分。无有效 MVP 时 `mvpLeader` 为 `null`。

**本机决策账本与准入。** `decisions.json` 每条最终决定新增布尔 `gateFallback`，仅第三次非法取默认动作时为真。每份已交答卷含润色在 `executions[]` 追加从 1 起的 `attempt`、`durationMs`、`validationCode`、`requestedEffort/reportedEffort`、`requestedModel/reportedModel`。未回报值记 `null`。可选 `usage` 只收 `inputTokens/cachedTokens/outputTokens`。错误只存 `EMPTY_PAYLOAD/INVALID_SCHEMA/INVALID_CHOICE/EMPTY_SPEECH/GATE_FALLBACK` 等代码，合法为 `OK`。不保存原始输出、工作目录、槽位或线程号。上述审计字段均不进入双轨帧。

`sessionMode` 取 `created/resumed/rebuilt/stateless`。另用 `resumeRequested` 和 `resumeConfirmed` 分开记录请求与确认。仅供应商返回相同会话标识才确认续话。未返回标识，或只发送增量却收到陌生标识时，按无状态处理。判决次数按决定条数统计，模型执行次数按各条 `executions` 长度累加，独立赛后复盘另计。

`auditMatch(replayStore, gameId)` 只读核对公开轨与去除夜行私幕的导演轨、十二席身份和路由、终局执行投影、跨模型代打、兜底、空语义、双轨音频文件及复盘完整率，返回 `{ok,status,checks,issues}`。旧决定缺少兜底字段时用 `gateFallbackUnknown` 单列。新十二席全 AI 正式局在完赛、断点恢复或补跑后自动验收，`meta.audit.status` 为 `accepted` 才进入合集、云目录和后续经验。缺音频或复盘不完整的对局保留在本机，标为 `needs_review`。历史局不回填验收结果。分类 `classification` 缺省视为 `official`，`archived` 与 `interrupted` 不进入合集及云目录。

`memoryBudget(memory)` 对传入快照做只读统计，`models` 和 `total` 分别给出紧凑 JSON 字符数、UTF-8 字节数和参赛局次，`total.distinctGames` 是可按局号去重的局数。

**综合实力分。** 全局好人、狼人均分按本合集各阵营的全部有效席次分别计算。每个模型的 `goodAvg`、`wolfAvg` 为该模型分阵营的实际均分，零场为 `null`。`rawAvgScore` 为该模型全部实际出场的原始均分。

1. 各阵营加入一局该阵营的全局均分，得到 `goodSmooth = (goodSum + globalGoodAvg) / (goodGames + 1)` 和 `wolfSmooth = (wolfSum + globalWolfAvg) / (wolfGames + 1)`。
2. `wolfRatio` 是各局 `config.wolves / config.n` 的算术平均。按 `goodSmooth × (1 − wolfRatio) + wolfSmooth × wolfRatio` 得加权分 `balancedScore`，九人三狼局的好人、狼人权重分别为 2/3、1/3。
3. 荣誉分 `honorBonus = (8 × mvp + 3 × svp) / games`，分母为该模型的出场数。综合实力分 `powerScore` 为未舍入的加权分与荣誉分之和，最终保留一位小数。`balancedScore` 和各项均分也各自保留一位小数。榜单和封面中的兼容字段 `avgScore` 均等于 `powerScore`。

| 详情字段 | 统计口径 |
| --- | --- |
| `overview` | `games/goodWins/wolfWins/draws/avgDays` 来自判决和终局轮次。`totalAudio` 合计各局已发布的 `audioCount`，包含赛后原声。`totalDirectorAudio` 单列导演夜间原声，按 `directorAudioCount` 累计，旧局从导演轨去重计数。总览提示两项与合计。`totalPostgame` 为已发布复盘席次。起止时间齐全时，`totalDurationMin` 为各局 `endedAt - createdAt` 的分钟数之和，不含局间空档。 |
| `overview.skills` | `saveUses` 为用解药次数，`witchSaves` 为有效救下好人的次数，其中 `firstNightSaves` 仅计首夜。`witchPoisonWolf/witchPoisonGood` 按毒死身份计数，`hunterShotWolf/hunterShotGood` 按枪决目标计数，`seerKills/seerGood` 按查杀与金水次数计数。`focusPairs` 按出现互邀对质的轮次计场，双方发言只计一次。 |
| `overview.evolution` | `first` 取前 `Math.floor(games/2)` 局，`second` 取剩余局。两段和全程均有局数、胜和负、平均轮数、毒中狼人次数 `poisonHits`、总毒杀次数 `poisonUses` 与命中率 `poisonRate`。对比描述实测变化，不能单独证明记忆的因果作用。 |
| `leaderboard[]` | 按模型名跨座聚合。含 `rank/model/effort/matchesPlayed/games/wins/winRate`。`matchesPlayed` 为去重局数，`games` 为有效席次，胜率和荣誉分按席次计算、`goodGames/goodWins/goodRate` 和 `wolfGames/wolfWins/wolfRate`。各胜率以对应出场数为分母，和局计出场。`scores` 按局次保存参赛分数，另有 `powerScore/balancedScore/rawAvgScore/goodAvg/wolfAvg/honorBonus/avgScore/grade/minScore/maxScore/mvp/svp/topTags/lesson`。`grade` 用综合实力分套用第 2 节阈值。依次按 `powerScore`、MVP 次数、总胜率、最高分降序，再按模型名升序。标签按出现次数取前三，同频按首次出现顺序。档位依次取录像元数据、清单按局档位、清单 `efforts` 模型映射、历史路由默认值。跨局不同时列出各档位，心得优先取该模型当前最新一条经验，缺失时取本系列赛中该模型最近一次公开复盘的最后一条心得。公开云端榜单仍隐藏心得。 |
| `records[]` | `{kind,title,value,holders}` 分别表示综合冠军 `champion`（取 `powerScore`）、最多 MVP `mvp`、全席单局最高分 `peak`、最多 SVP `svp`。零次荣誉省略。`holders` 含获奖 `model`，单局最高分另含 `matchNo/role`，同一模型多次追平也逐局保留。 |
| `matches[]` | 按清单顺序返回 `matchNo/gameId/createdAt/result/days/audioCount/postgameCount/mvp/svp/mvpComment`。局次从 1 起，两项荣誉为 `{id,model,role,score,grade}`，无败方时 `svp=null`。 |

## 8. 教室白板云中继

### 8.1 边界与启动

本机裁判负责发牌、模型 CLI、Qwen3-TTS 或 Ming 语音、复盘和录像。桥接器只向独立私有 COS 桶推送已发布快照、转码原声、录像和系列赛统计，并处理遥控队列。SCF 没有模型调用、语音推理、任意 URL 转发、文件浏览或执行脚本的接口。白板向 SCF 取状态、增量和授权，直接向 COS 取大文件。模型凭据、个人决定、私屏、本机导演链接及 WAV 原档均留在本机。

本机仍可使用 `npm start`。未配置云地址时，原导演入口、同源会话、SSE、真人接管和 WAV 回放遵循第 7 节。便携页优先读 `?cloud=<网关源>`，其次读同目录 `cloud-config.json` 的唯一字段 `gatewayUrl`。本机裁判在该路径返回 `{}` 表示本机模式。仅携带 `offline-media/index.json` 和对应媒体时，缺少白板配置也能进入离线放映。网关使用 HTTPS，本机仿真允许回环 HTTP。解锁前应核对动态码栏显示的网关域名。

配置保存在仓库根目录的 `.env.cloud.local`，同名进程环境变量优先。该文件、构建目录和压缩缓存均不入 Git。请使用独立凭据，避免在命令行参数、网页地址或日志中填写密钥或动态码。

| 配置项 | 用途 |
| --- | --- |
| `TENCENT_APP_ID`、`COS_REGION`、`TENCENT_REGION` | 独立桶名为 `werewolf-arena-<APPID>`，地域依次取 `COS_REGION`、`TENCENT_REGION`、`ap-chengdu` |
| `TENCENT_SECRET_ID`、`TENCENT_SECRET_KEY` | 部署身份，只授予本项目需要的资源权限 |
| `COS_SECRET_ID`、`COS_SECRET_KEY` | 可单独指定对象存储身份，未指定时沿用部署身份。建议限制到独立桶 |
| `TEACHER_TOTP_SECRET`、`SESSION_SECRET` | 老师动态码的 Base32 密钥与独立随机签发密钥，部署时注入函数环境。前者去空白和短横线后转大写，至少 16 个字符，只含 A–Z 和 2–7 |
| `ALLOWED_ORIGINS` | 逗号分隔的白板来源，可含局域网主机和端口。默认已允许 `http://127.0.0.1:*` 和 `http://localhost:*` |
| `ARENA_DEPLOY_ID`、`GATEWAY_URL` | 部署器记录的归属标识和公网入口。更新前同时核验函数描述及桶内 `arena/deployment.json`，不认领已有同名资源 |
| `PORT`、`CLOUD_BRIDGE`、`CLOUD_OPEN_BROWSER` | 主机端口默认 3900，仅监听回环。后两项设为 0 可分别关闭中继和自动打开本机导演页 |
| `WEREWOLF_REPLAY_ROOT`、`WEREWOLF_TTS_DISABLED`、`WEREWOLF_TTS_TEMPO` | 录像根目录、禁用配音开关和本机语音速度。推流主机默认启用本机 MLX。未设置、`auto` 或无效值时按玩家与法官的语速上限自适应。显式指定 0.65～1.00 才固定系数，短词仍直出 |

- `cloud/totp.js` 的 `generateTotpSecret()` 用 20 个随机字节生成 32 字符密钥。在主机配置后，运行 `node scripts/totp-code.mjs --uri` 获取含密钥的绑定链接，仅在老师自己的终端使用。默认运行 `npm run totp` 只显示本组动态码与剩余有效秒数。手机、主机与网关应保持时钟同步。
- `node scripts/deploy-cloud.mjs --dry-run` 校验白名单并在本机打包，不发请求。只有去掉预演参数才部署。目标固定为 `default` 下的 `werewolf-arena-relay`，Nodejs20.19 HTTP 函数，128 MB、30 秒，不设置预置并发。启动文件在压缩包根目录，使用 LF 和 0755 权限。
- `node scripts/cloud-sync.mjs` 增量同步已结束录像和完整合集。桥接器与脚本共用本机 `ffmpeg`，优先使用 `aac_at`，失败后用 `aac`，单声道 64 kbps。缓存位于录像根目录的 `.cloud-cache/<局号>/`。只统计本次上传的压缩前后体积。
- `node scripts/cloud-host.mjs` 启动本机导演台与单个桥接器。云端导演轨接入即视为已透视，盲猜是白板初始视角。云端开局不提供真人接管。真人局只推公开直播。
- `node scripts/pack-whiteboard.mjs --with-offline-series gpt9-evolution-10games` 生成 `dist/whiteboard/`。省略合集参数可只带网页。将整个目录复制到白板。Windows 双击 `启动教室白板.bat`，优先运行 Node.js，未安装时自动使用系统 PowerShell。macOS 需安装 Node.js 22 或更高版本，双击 `启动教室白板.command`。临时静态服务只监听回环随机端口，不提供测试或说明文件。离线包只带公开轨、公开原声、赛后复盘和榜单。未部署时网关地址可留空，仍可离线放映。录像馆先显示离线索引，在线再合并同局号去重的云端目录。合集详情与公开录像优先从包内读取。

打包后的 `serve.mjs` 与 `serve.ps1` 对白名单内的静态文件返回 `Accept-Ranges: bytes`。无范围时返回 200。单段 `bytes=start-end`、`bytes=start-`、`bytes=-suffix` 返回 206，端点含首尾，超出文件末尾的部分截断。响应含 `Content-Range: bytes start-end/size` 和本段字节数 `Content-Length`。格式错误、多段、空范围或起点越界时返回 416 和 `Content-Range: bytes */size`。HEAD 只返回对应响应头。

### 8.2 COS 对象与提交顺序

所有业务键默认带 `arena/` 前缀。签名使用 [COS V5](https://cloud.tencent.com/document/api/436/7778)。[桶跨域规则](https://cloud.tencent.com/document/api/436/8279) 只列 GET、HEAD，由 COS 响应 OPTIONS 预检。网关通过 [HTTP 触发器](https://cloud.tencent.com/document/product/583/100227) 提供公网入口，从[触发器列表](https://cloud.tencent.com/document/api/583/44268)读取公网地址。

| 相对键 | 内容与可见范围 |
| --- | --- |
| `live/state.json` | 当前局号、双轨已提交序号、公开阶段、节奏、心跳、体检和故障。禁止直接签发 |
| `live/frames/<game>/<public或director>/<seq>.json` | 完整 V2 快照，各轨独立从 1 递增，公开轨每夜仅一幕 |
| `audio/<game>/<stem>.m4a` | 公开原声和 `p-<座号>` 赛后录音 |
| `audio-director/<game>/d-<序号>-0.m4a` | 导演夜间原声，只有老师选择全知轨才签发 |
| `static-assets/index.json`、`static-assets/<目录>/<文件名>` | 静态素材索引及原文件。目录限 `art`、`fx`、`audio`，文件扩展名限 `.json`、`.webp`、`.wav`、`.m4a`，M4A 的媒体类型为 `audio/mp4` |
| `replays/<game>/public.json`、`director.json` | 终局后的两份完整帧数组，只有公开终局公告可翻牌 |
| `replays/<game>/manifest.json` | `{meta,audio}`，其中 audio 是已发布 WAV 逻辑路径的去重列表。网关按局号、文件名和权限重新推导对象键，不接受客户端指定 COS 路径 |
| `catalog/replays.json`、`catalog/series.json`、`catalog/series/<id>.json` | 已结束录像摘要、完整合集摘要和聚合详情 |
| `control/commands/<cmdId>.json`、`control/acks/<cmdId>.json` | 白名单指令及回执，仅供桥接器和老师接口使用 |
| `control/totp/<counter>.json` | 网关独占的消费记录 `{counter,usedAt,expiresAt}`，不含动态码或密钥。过期时间为该步起点后 130 秒，供实例清理内存占位，COS 对象不会按该字段自动删除 |

动态码命中后，网关先在实例内占位，再检查对象是否存在。最终使用带 `If-None-Match: *` 和 `x-cos-forbid-overwrite: true` 的条件写入，写入成功才能签发票据。按 [COS 禁止覆盖规则](https://cloud.tencent.com/document/product/436/7749)，本部署使用未开启版本控制的桶。并发写入遇到 [409 FileAlreadyExists 或 412 PreconditionFailed](https://cloud.tencent.com/document/api/436/7730) 时按已使用处理。存储异常或写入返回版本号时拒绝签发。

每幕按原声、帧、状态的顺序提交。缺帧时保留断点，心跳或下一幕续传。复盘完成并落盘后自动归档本局，再更新目录。直播每 10 秒、空闲每 20 秒刷新心跳。停止时等待在途任务并发布 `online:false`。超过 45 秒没有心跳也判为离线。

### 8.3 网关 HTTP 接口

所有响应禁止缓存。OPTIONS 只允许已配置来源和 `Authorization`、`Content-Type` 请求头。POST 使用 JSON。老师解锁后仅在当前标签页的 `sessionStorage` 按网关源保留票据，请求携带 `Authorization: Bearer <token>`。凭据不随 COS、素材或离线请求发出。锁定、过期或老师授权失效时同步撤下遥控、故障详情、全知投影和媒体，切断导演流。若正在直播，则重新请求公开状态并接回可用的公开轨。

| 方法与路径 | 返回与约束 |
| --- | --- |
| GET `/health` | `{ok,service,ts}`，仅表示中继可用 |
| GET `/public/assets` | 返回 `{assets,expiresAt}`。网关逐项核对索引中 `assets/<目录>/<文件名>` 与桶内键的对应关系，签发有效期 12 小时的静态素材直链 |
| POST `/teacher/unlock` | 提交 `{code}`，兼容读取 `code ?? passcode`。去空白和短横线后须为 6 位数字字符串。成功返回 `{token,expiresAt}`。HMAC-SHA256 票据有效 12 小时，时间戳为毫秒 |
| GET `/teacher/session` | `{unlocked:true,expiresAt}`。除解锁与预检外，老师接口缺少合法票据均返回 403 |
| GET `/public/state`、`/teacher/state` | 公开仅含 `online,status,game,day,phase,pace,publicSeq,heartbeatAt`，省略预演进度。老师可见导演序号、体检和故障 |
| GET `/public/series`、`/public/series/:id`、`/public/replays` | 公开合集列表、排行榜和单局列表，结构沿用第 7 节。公开榜单 `lesson` 留空，单局终局仍展示已公开的复盘与心得 |
| GET `/public/replays/:game`、`/teacher/replays/:game?view=director` | 返回 `{meta,trackUrl,audioUrls}`。直链默认有效 600 秒。逻辑 WAV 路径映射到 M4A。优先读离线文件，原声按路径缓存在本页 |
| GET `/public/live/poll?game=<id>&after=<seq>`、`/teacher/live/poll?game=<id>&after=<seq>&view=director` | 返回 `{state,frames,audioUrls}`，从 after 后一帧开始，单次最多连续 12 帧，局号不符返回空帧。白板每 1.5 秒轮询，隐藏时改为 10 秒。老师两类取轨接口也接受 `view=public` |
| POST `/teacher/command` | 校验后返回 202 和 `{cmdId,status:"queued"}`。桥接器先标记在途，执行并写入回执后才删除命令。已有回执直接清理，本进程写回失败时只补回执 |
| GET `/teacher/command/:cmdId` | `status` 为 `pending`、`ok` 或 `error`，可附同步统计或错误说明。执行后重新读取状态 |

动态码采用 [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238.html) 的 HMAC-SHA1，步长 30 秒。本项目从当前步向过去逐步检查，接受区间为 `[counter × 30000, counter × 30000 + 100000)` 毫秒，拒绝未来步。每步仅可消费一次。格式错误、无效、过期或重复均返回 403，重复时提示「该组动态码已使用，请等待下一组」。单实例内同一来源连续失败 5 次后冷却 30 秒，期间返回 429 和 `Retry-After: 30`。

白板把 `frame.audio`、授权轨的 `frame.observer.audio` 和 `frame.postgame[].audio` 视为逻辑键。直播、重听与赛后连播都按原帧的 `audioUrls` 取签名 M4A，直链过期时从原局原轨重取本幕映射。录像优先用 `offlineUrls`，缺失时可取云端映射。映射不可用时保留字幕，白板不向本地请求 `/voice/`。

法官 WAV 和 `assets/audio/bgm-<场景>.m4a` 走静态素材通道。本机与便携白板直接读取同源文件。单文件白板在签名表就绪前保留目标场景，注册后按需加载配乐。同一曲目复用解码结果，不写入快照或录像的 `audioUrls`。

若主机在产生副作用后、回执持久化前崩溃，重启可能再次收到该命令。开局与控制可附 `expectedGame`，本机串行核对局号，防止迟到指令误操作新局。单主机按 1.5 秒间隔检查指令，连续空闲 5 分钟后改为 5 秒。超过两分钟仍未取走的旧指令返回失败。体检和同步独立回执，期间允许处理节奏指令。

- `start` 沿用 `config,pace,speed,voiceMode,voice,memory,postgame,blindStart,effort,persistentSession,strictFog,strictModelOnly`，强制 `human:0`。不接受种子、模型地址或自由命令。
- `control` 的 `action` 仅允许 `pause,resume,step,auto,manual,speed,retry,stop`。倍速为 0.5、1、2。
- `probe` 由家里主机调用已配置的模型和语音体检，仅回传状态摘要。
- `sync` 由家里主机增量同步录像和合集。
