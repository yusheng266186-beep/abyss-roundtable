// 《盐湖之下》V2。座号从 1 起，所有列表按公告或轮序排列，回合没有截止时间。
// SSE 每条 message 为一个完整 JSON 快照（重连仅取递增的 seq）：
// {v:2, game, seq, config, day, phase, alive, badge, order, direction,
//  title, line, speaker?, thinking?, pair?, shot?, ballots, history, result?, roles?, recap?,
//  observer?:{title?,line?,audio?,cues?,speaker?,quote?,detail?,dialogue?,role?,fx?,target?}, seat?:{id,role,rights,brief,records,turn?,potions?}}
// history 只含公开记录 {day,title,speaker?,line,links?,ballot?}。roles、recap 与 finale.nights 只随终局发送。
// 夜间对外只有 night。服务器按会话分流，玩家流禁止附 observer 或他席私讯，
// 未结清的共同行动不得广播。不广播其他人的提交、改错、锁定与顺序。
// turn = {id,kind,label,choices:[{action,target?}],error?,attempts?,audience}。
// POST {v:2,game,turn,seat,choice:{action,target? 或 text?},note?}，私记单独保存。
// 服务器验证会话、席位与回合，锁定后幂等，非法时只给本人重发包含原因的 turn。
// 交接必须在组结清的边界，服务端验证视野和一人一席后才下发 seat，继承原席记录。

// v 与 version 均为 2。fx 是本幕演出名，动作只消费快照，不反写裁判。
// 公开：speech/duel + links[{from,to,tone:'red'|'gold',cue?}]，waiting + voters，
// run/stay + candidates（stay 另含 stage），reveal + ballots（含 changes），
// dawn/exile + gone，shot + shot，badge/transfer/tear
// + source/target，finale + result/roles/recap。history 的 gone、shot 标记公开出局。
// 私密：仅 observer 可带 fx=plot/knife/guard/inspect/save/poison/clash、source、target、
// pack、inspectResult、clash、identities、potions、thoughts。共屏按整夜单幕投影。
export const GODS = ['预言家','女巫','猎人','守卫']
export const SELF = ['禁止','仅首夜','全程']
export const MODELS = ['OpenAI GPT','Google Gemini','Anthropic Claude','DeepSeek','字节豆包','通义千问',
  '月之暗面 Kimi','智谱 GLM','稀宇 MiniMax','阶跃星辰 Step','小米 MiMo','Claude Sonnet']
const VOICES = ['灵阅川','灵妙音','灵渊霆','灵妩月','灵惊鸿','灵惜蕊','灵旭扬','灵语烟','灵断尘','灵语萱','灵思齐','灵慈萱']
export const JUDGE_VOICE='灵决冥'
export const ids = n => Array.from({length:n}, (_,i) => i+1)
export const numbers = list => list.map(i=>i+'号').join('、') || '无'

export function preset(n=7) {
  const gods = {5:[0],6:[0,2],7:[0,1],8:[0,1,3],9:[0,1,2]}[n] || [0,1,2,3]
  const wolves = Math.floor(n/3)
  return {n, wolves, gods:gods.map(i=>GODS[i]), villagers:n-wolves-gods.length,
    self:SELF[1], focus:false, sheriff:false, judgeVoice:JUDGE_VOICE,
    seats:ids(n).map(id=>({id,model:MODELS[id-1],voice:VOICES[id-1]}))}
}

export function validate(c) {
  const {n,wolves:w,gods,villagers:m} = c, g = gods.length
  const errors = []
  if (!Number.isInteger(n) || n<5 || n>12) errors.push('人数应为 5 至 12')
  if (w!==Math.floor(n/3)) errors.push('应有 '+Math.floor(n/3)+' 狼')
  if (![w,w+1].includes(g) || g>4 || (n===5 && g!==1)) errors.push('神职人数不符')
  if (new Set(gods).size!==g || gods.some(r=>!GODS.includes(r))) errors.push('神职不可重复或越界')
  if (m!==n-w-g || m<w || m>w+2 || !Number.isInteger(m)) errors.push('民数应补足全桌且在狼数至狼数加二之间')
  if (!SELF.includes(c.self)) errors.push('自救档无效')
  return {errors, goal:g>=3 && m>=3?'屠边':'屠城'}
}

// 同一张表生成提交栏和第三次非法的唯一兜底。动作与正文分离。
export const ACTIONS = {
  plot:['密谋','过'], knife:['刀票','弃票','刀'], guard:['守护','空守','守'],
  check:['查验','不验','验'], medicine:['用药','不用药'], last:['遗言','过'],
  shot:['猎人开枪','放弃本枪','开枪'], run:['竞选报名','不参选','参选'],
  campaign:['竞选发言','过'], stay:['留选','退水','留选'], elect:['竞选票','弃票','投'],
  transfer:['警徽处置','撕徽','交徽'], speak:['发言','过'], invite:['焦点邀约','不邀约','邀请'],
  focus:['焦点对质','过'], vote:['放逐初票','弃票','投'], pk:['平票对决','过'], revote:['复票','弃票','投']
}
export const isSpeech = kind => ['plot','last','campaign','speak','focus','pk'].includes(kind)
export const label = c => c.text || c.action+(c.target?c.target+'号':'')

export function choices(kind,id,s) {
  const [,pass,verb] = ACTIONS[kind]
  const other = s.alive.filter(x=>x!==id)
  const result = [{action:pass}]
  const add = (action,list) => list.forEach(target=>result.push({action,target}))
  if (isSpeech(kind)) result.push({action:'发言'})
  else if (kind==='run' || kind==='stay') result.push({action:verb})
  else if (kind==='medicine') {
    const self = s.config.self
    if (s.heal && s.knife && (s.knife!==id || self==='全程' || (self==='仅首夜' && s.day===1))) add('救',[s.knife])
    if (s.poison) add('毒',other)
  } else if (kind==='guard') add(verb,s.alive.filter(x=>x!==s.guard))
  else if (kind==='elect' || kind==='revote') add(verb,s.stage)
  else add(verb,kind==='knife'?s.alive:other)
  return result
}

export function submit(turn,choice,attempts=0) {
  const exact = turn.choices.find(c=>c.action===choice?.action && c.target===choice?.target)
  const speech = exact?.action==='发言'
  const valid = exact && Object.keys(choice).length===(speech || exact.target ? 2:1) &&
    (!speech || (typeof choice.text==='string' && choice.text.trim()))
  if (valid) return {choice}
  if (attempts>=2) return {choice:turn.choices[0],fallback:true}
  const reason = speech?'发言不能为空':turn.reason || '动作或目标不合法，请按下列选项只提交一次选择'
  return {attempts:attempts+1,error:reason}
}

// 整组锁定后才能调用。竞选无权重加成，弃票与无票权分开。
export function tally(kind,alive,answers,badge) {
  const votes=[], totals={}, excluded=[]
  for (const id of alive) {
    if (!answers[id]) { excluded.push(id); continue }
    const target=answers[id].target || 0
    const weight=!target?0:kind!=='elect' && id===badge?1.5:1
    votes.push({id,target,weight})
    if (target) totals[target]=(totals[target]||0)+weight
  }
  const top=Math.max(0,...Object.values(totals))
  return {kind,votes,excluded,totals,leaders:Object.keys(totals).map(Number).filter(id=>totals[id]===top)}
}

export function knifeResult(queue,answers) {
  const {leaders}=tally('knife',queue,answers)
  if (leaders.length<2) return {target:leaders[0],queue}
  const judge=queue.find(id=>leaders.includes(answers[id].target))
  return {target:answers[judge].target,queue:[...queue.filter(id=>id!==judge),judge],judge}
}

export function dawn(alive,{knife,guard,save,poison}) {
  const deaths=[]
  for (const id of [...alive].sort((a,b)=>a-b)) {
    if (poison===id) deaths.push({id,cause:'毒死'})
    else if (knife===id && (guard===id)===(save===id)) deaths.push({id,cause:guard===id?'奶穿死':'刀死'})
  }
  return deaths
}

export function verdict(roles,alive,goal,quiet) {
  const live=alive.map(id=>roles[id])
  if (!live.length) return '和局'
  if (!live.includes('狼人')) return '好人胜'
  if (goal==='屠边' && (!live.includes('平民') || !live.some(x=>GODS.includes(x)))) return '狼人胜'
  if (live.every(x=>x==='狼人')) return '狼人胜'
  return quiet>=2?'和局':null
}

export function around(list,first,step,n) {
  return ids(n).map(i=>(first-1+(i-1)*step+n)%n+1).filter(id=>list.includes(id))
}
export function mutual(alive,answers) {
  const pairs=[]
  for (const a of alive) {
    const b=answers[a]?.target
    if (a<b && answers[b]?.target===a) pairs.push([a,b])
  }
  return pairs.length===1?pairs[0]:[]
}

// 只选取公开轨。即使接入方把私密动作误放到顶层，也不能驱动声画或席位提示。
const publicEvents = {
  speak:'speech',last:'speech',campaign:'speech',pk:'speech',focus:'duel',
  waiting:'waiting',reveal:'reveal',dawn:'dawn',exile:'exile',shot:'shot',
  run:'run',stay:'stay',badge:'badge',end:'finale'
}
// 首夜与放逐的直接死者留遗言，枪下死者不再发言。
export const hasLastWords=(phase,day)=>phase==='exile' || (phase==='dawn' && day===1)

// 夜行取行动源，枪决取开枪者。不能根据目标、发言内容或亮票推断身份。
function actor(frame,observer) {
  if (frame.phase==='night') return observer.source || observer.speaker
  if (frame.phase==='shot') return frame.shot?.[0]
  if (['speech','duel'].includes(publicEvents[frame.phase])) return frame.speaker
}
export function project(frame,god=false,privateSeat=false) {
  const {phase,observer,seat}=frame
  const pub={reflectionRole:null,reflectionSeat:null,observer:{role:null}}
  const fields=['v','version','game','seq','config','day','phase','alive','badge','order','direction',
    'ballots','history','quiet','human']
  const fx=phase==='transfer'?(frame.badge?'transfer':'tear'):publicEvents[phase]
  // 公告只接受成对的公开录音和分句。导演夜行原声仅可从 observer 展开。
  if ((fx || phase==='night') && frame.audio && frame.cues?.length && !/(?:^|\/)d-\d+-0\.wav/.test(frame.audio)) {
    if (phase!=='night' || !observer?.fx && (!frame.fx || frame.fx==='night')) fields.push('audio','cues')
  }
  if (phase==='night') {
    pub.fx='night'
    pub.line='天黑了。'
    pub.title='第 '+frame.day+' 夜 · 暗幕'
  } else {
    if (fx) pub.fx=fx
    if (fx==='speech' || fx==='duel') fields.push('speaker','pair','still','links')
    if (phase==='waiting') fields.push('kind','voters')
    // 暗投始终展示整组选民，不能按模型返回顺序逐个熄灭。夜行与私有回合不投影推演者。
    if (frame.thinking && phase!=='turn' && phase!=='end') {
      const {seats,label}=frame.thinking
      pub.thinking={seats:phase==='waiting'?frame.voters:seats,label}
    }
    if (phase==='run' || phase==='stay') fields.push('candidates')
    if (phase==='stay') fields.push('stage')
    if (phase==='reveal') fields.push('kind')
    if (phase==='dawn' || phase==='exile' || phase==='shot') fields.push('gone','shot')
    if (phase==='badge' || phase==='transfer') fields.push('source','target')
    if (phase==='end') fields.push('result','roles','recap','finale')
    if (phase==='turn' && !privateSeat) {
      pub.title='第 '+frame.day+' 天'
      pub.line='等待定案。'
    } else fields.push('title','line')
  }
  for (const key of fields) if (key in frame) pub[key]=frame[key]
  if (seat) return privateSeat?{...pub,seat}:pub
  if (!god || !observer || frame.human || privateSeat) return pub
  if (phase==='waiting' || phase==='run' || phase==='stay') {
    const {identities,thoughts,potions}=observer
    return {...pub,identities,thoughts,potions}
  }
  const id=actor(frame,observer)
  const {role,dialogue,audio,cues,...details}=observer
  if (phase==='night' && observer.fx && audio && cues?.length) Object.assign(details,{audio,cues})
  if (phase==='night' && observer.fx==='plot' && dialogue) details.dialogue=dialogue
  const reflectionRole=id ? observer.identities?.[id] ?? role ?? null : null
  return {...pub,...details,observer:{role:reflectionRole},reflectionRole,reflectionSeat:reflectionRole?id:null}
}

export function connect(stream,onFrame,onStatus) {
  const url=new URL(stream,location.href)
  if (url.origin!==location.origin) throw Error('仅接受同源裁判')
  const source=new EventSource(url)
  let current,closed=false
  source.onopen=()=>onStatus('已连接裁判')
  source.onerror=()=>onStatus('等待裁判重连')
  source.onmessage=event=>{
    if (closed) return
    const frame=JSON.parse(event.data)
    if ((frame.v??frame.version)!==2 || !Number.isSafeInteger(frame.seq) || frame.seq<1) return
    if (frame.game===current?.game && frame.seq<=current.seq) return
    current=frame
    onFrame(frame)
  }
  const send=async (choice,note)=>{
    const {game,seat}=current
    const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({v:2,version:2,game,turn:seat.turn.id,seat:seat.id,choice,note})})
    if (!res.ok) throw Error('提交未送达，请重试')
  }
  send.close=()=>{
    closed=true
    source.onopen=source.onerror=null
    source.close()
  }
  return send
}

export function describeBallot(b) {
  const votes=b.votes.map(v=>v.id+'号'+(v.target?'投'+v.target+'号（'+v.weight+'票）':'弃票（0票）'))
  return votes.join('，')+'。无票权 '+numbers(b.excluded)+'。合计 '+totals(b)
}
export function totals(b) {
  if (!b.votes.length) return '无人有票权'
  return Object.entries(b.totals).map(([id,w])=>id+'号 '+w+'票').join('　') || '全员弃票'
}

// 回合状态机（V2 第四节）。每次 yield 是一个可展示的完整快照，只有 turn 等待输入。
// 1—5 夜间分轨，6—8 黎明同批结清，9—12 白天发言与票决，13—14 日终结算。
// deal 固定本局所有抽签，decide 仅适配本地剧本，不向实际模型传递全知状态。
export function* match(config,{deal,decide,annotate,human,joinAt=0,preview=false}) {
  const {goal,errors}=validate(config)
  if (errors.length) throw Error(errors.join('，'))
  const {n}=config
  const {roles,game,queue}=deal
  const history=[], nights=[]
  const s={config,day:1,alive:ids(n),heal:true,poison:true,badge:0,stage:[],order:[],queue,history,checks:[]}
  const thoughts=[]
  let direction=deal.direction
  let seq=0, first, quiet=0, night=false, ballots=[],records=[],recap=[]
  const own = id=>human===id
  const remember = text=>records.push('第 '+s.day+' 轮 · '+text)
  const prefix = ()=> '第 '+s.day+(night?' 夜':' 天')
  const active = role=>s.alive.find(id=>roles[id]===role)
  const publish = (title,line,speaker,ballot,extra)=>history.push({day:s.day,title:prefix()+' · '+title,line,speaker,ballot,...extra})
  let packBrief,knifeNotice,lastGuard,gunner
  function seatBrief(role,turn,f) {
    const alive=s.alive.includes(human)
    if (role==='狼人') {
      const others=queue.filter(id=>id!==human).map(id=>id+'号（'+(s.alive.includes(id)?'在场':'出局')+'）')
      const brief=['狼同伴：'+(others.join('、') || '无')]
      if (alive) brief.push('当前裁决序：'+numbers(s.queue.filter(id=>s.alive.includes(id))))
      return brief.concat(packBrief || [])
    }
    if (role==='女巫') {
      const stock=(s.heal?'解药一瓶':'解药已用')+' · '+(s.poison?'毒药一瓶':'毒药已用')
      return night && s.heal && knifeNotice?[knifeNotice,stock]:[stock]
    }
    if (role==='预言家') return s.checks.length?s.checks.map(c=>
      '第'+c.day+'夜 '+c.target+'号 '+(c.result==='查杀'?'狼人':'好人')):['尚无查验结果']
    if (role==='守卫') {
      const previous=night?lastGuard:s.guard
      return [previous?'上夜守护：'+previous+'号（'+(night?'本夜':'下夜')+'禁守）':'上夜未守']
    }
    const kind=turn?.kind || f.kind
    const excluded=kind==='elect' || kind==='revote' || kind==='pk' || f.phase==='pk' || f.phase==='stay'
    const eligible=alive && !(excluded && s.stage.includes(human))
    const brief=[(alive?'在场':'已出局')+' · '+(s.badge===human?'持徽':'未持徽'),
      eligible?(s.badge===human && kind!=='elect'?'放逐票 1.5 票':'有投票权 · 1 票'):'无投票权']
    if (role==='猎人') brief.push(gunner===human?'本批可开枪':alive?'普通刀死或放逐后可开枪':'无开枪权')
    return brief
  }
  function frame(phase,title,line,extra={},observer,turn) {
    const f={v:2,version:2,game,seq:++seq,config,day:s.day,phase,alive:[...s.alive],badge:s.badge,
      order:s.order,direction,title,line,quiet,human:human||0,fx:publicEvents[phase],ballots:[...ballots],history:[...history],...extra}
    if (human) {
      const role=roles[human]
      let rights=s.alive.includes(human)?'在场':'已离场'
      if (s.badge===human) rights+=' · 持徽'
      if (role==='女巫') rights+=' · '+(s.heal?'解药一瓶':'解药已用')+' · '+(s.poison?'毒药一瓶':'毒药已用')
      if (role==='守卫') rights+=' · 上次'+(s.guard?'守护 '+s.guard+' 号':'未守护')
      if (role==='狼人' && s.alive.includes(human)) rights+=' · 狼队顺序 '+numbers(s.queue.filter(x=>s.alive.includes(x)))
      f.seat={id:human,role,rights,brief:seatBrief(role,turn,f),records:[...records],turn}
      if (role==='女巫') f.seat.potions={heal:s.heal,poison:s.poison}
    } else {
      f.observer={identities:roles,thoughts:[...thoughts],
        potions:{heal:s.heal,poison:s.poison},...observer}
      f.observer.role=roles[actor(f,f.observer)] ?? null
    }
    return f
  }
  const nightFrame = (observer,turn)=>frame('night',prefix()+' · 暗幕','天黑了。',{fx:'night'},observer,turn)
  const titleFor = kind=>kind==='pk'?'平票对决':prefix()+' · '+ACTIONS[kind][0]
  // 仅演示裁判持有临时答案，绝不写入未揭票的快照。
  function* ask(kind,actors) {
    const answers={}
    for (const id of actors) {
      const options=choices(kind,id,s)
      if (own(id) && seq>=joinAt) {
        const audience=['plot','knife'].includes(kind)?'仅狼队':isSpeech(kind)?'全场':'仅裁判'
        const reason=kind==='guard' && s.guard?'上夜已守 '+s.guard+' 号，本夜不可连守。':undefined
        const turn={id:game+'-'+(seq+1),kind,label:ACTIONS[kind][0],audience,choices:options,reason}
        const input=yield night?nightFrame(null,turn):frame('turn',titleFor(kind),'请'+id+'号定案。',{},null,turn)
        answers[id]=input.choice
        remember(turn.label+' · '+label(input.choice))
        if (input.note) remember('私记 · '+input.note)
      } else {
        answers[id]=decide(kind,id,s,options)
        if (own(id)) remember(ACTIONS[kind][0]+' · '+label(answers[id]))
      }
    }
    return answers
  }
  function* speak(kind,actors) {
    for (const id of actors) {
      const ans=yield* ask(kind,[id])
      const line=label(ans[id])
      const {presentation,observer}=annotate(kind,id,s,roles[id])
      const extra={speaker:id,pair:kind==='focus'?actors:undefined,...presentation}
      if (own(id) && seq>=joinAt) {
        delete extra.links
        delete extra.audio
        delete extra.cues
        delete extra.still
      } else if (observer?.quote) thoughts.push({id,day:s.day,kind,quote:observer.quote})
      if (own(id) && seq<joinAt && observer?.quote) remember('私记 · '+observer.quote)
      // 公开点名用于光弦与星盘，不构成投票或裁判事实。
      if (!extra.links) {
        extra.links=[]
        for (const hit of line.matchAll(/(保|相信|金水|怀疑|质疑|踩|查杀|问|对|不信|归票)\s*(\d{1,2})\s*号|(\d{1,2})\s*号\s*(金水|查杀)/g)) {
          const to=Number(hit[2] || hit[3])
          if (to!==id && s.alive.includes(to)) extra.links.push({from:id,to,tone:['保','相信','金水'].includes(hit[1] || hit[4])?'gold':'red'})
        }
      }
      publish(ACTIONS[kind][0],line,id,null,{links:extra.links})
      yield frame(kind,titleFor(kind),line,extra,observer)
    }
  }
  function* vote(kind) {
    const voters=kind==='vote'?s.alive:s.alive.filter(id=>!s.stage.includes(id))
    if (!voters.length) return []
    yield frame('waiting',titleFor(kind),'同时暗投。',{kind,voters,thinking:{seats:voters,label:'深度推演中'}})
    const answers=yield* ask(kind,voters)
    const b=tally(kind,s.alive,answers,s.badge)
    if (kind==='revote') b.changes=b.votes.filter(v=>ballots[0].votes.find(a=>a.id===v.id)?.target!==v.target)
    ballots.push(b)
    const line=!b.leaders.length?'无人得票。':b.leaders.length===1?b.leaders[0]+'号领先。':'票数相同。'
    publish(ACTIONS[kind][0],describeBallot(b),null,b)
    if (kind==='revote') recap.push(prefix()+' · 复票 '+totals(b))
    yield frame('reveal',titleFor(kind)+' · 揭票',line,{kind})
    return b.leaders
  }
  function* badge() {
    if (!s.badge || s.alive.includes(s.badge)) return
    const id=s.badge
    const answers=yield* ask('transfer',[id])
    s.badge=answers[id].target || 0
    const line=s.badge?id+'号交徽给'+s.badge+'号。':id+'号撕徽。'
    publish('警徽',line)
    yield frame('transfer',prefix()+' · 警徽',line,{fx:s.badge?'transfer':'tear',source:id,target:s.badge})
  }
  function* election() {
    let noVoters=false
    const run=yield* ask('run',s.alive)
    const candidates=s.order.filter(id=>run[id].action==='参选')
    const line=candidates.length?numbers(candidates)+'参选。':'无人参选。'
    publish('报名',line)
    yield frame('run',prefix()+' · 警长竞选',line,{candidates})
    yield* speak('campaign',candidates)
    if (candidates.length) {
      const stay=yield* ask('stay',candidates)
      s.stage=candidates.filter(id=>stay[id].action==='留选')
      const list=s.stage.length?numbers(s.stage)+'留选。':'全部退水。'
      publish('退水',list)
      yield frame('stay',prefix()+' · 退水',list,{candidates,stage:s.stage})
      noVoters=s.stage.length===s.alive.length
      const leaders=s.stage.length>1?yield* vote('elect'):s.stage
      s.badge=leaders.length===1?leaders[0]:0
      ballots=[]
    }
    const elected=s.badge?s.badge+'号当选。':(noVoters?'全员留选，无选民。':'')+'本局无警徽。'
    publish('警长',elected)
    yield frame('badge',prefix()+' · 警徽',elected,{target:s.badge})
  }
  function* batch(deaths,morning,noVoters=false) {
    const gone=deaths.map(d=>d.id)
    s.alive=s.alive.filter(id=>!gone.includes(id))
    const phase=morning?'dawn':'exile'
    const line=gone.length?numbers(gone)+(morning?'出局。':'被放逐。'):morning?'平安夜。':noVoters?'全员上台，无选民。平安日。':'平安日。'
    const title=morning?'黎明':'放逐'
    if (morning && gone.length) quiet=0
    gunner=s.alive.length?deaths.find(d=>roles[d.id]==='猎人' && ['刀死','放逐'].includes(d.cause))?.id:undefined
    publish(title,line,null,null,{gone})
    if (!morning && gone.length) recap.push(prefix()+' · '+line)
    if (gone.length) yield frame(phase,prefix()+' · '+title,line,{gone})
    if (gone.length && hasLastWords(phase,s.day)) {
      yield* speak('last',around(gone,deal.last.find(id=>gone.includes(id)),direction,n))
    }
    if (gunner) {
      const id=gunner
      const target=(yield* ask('shot',[id]))[id].target
      gunner=undefined
      if (target) {
        s.alive=s.alive.filter(x=>x!==target)
        quiet=0
        const text=id+'号开枪，'+target+'号出局。'
        publish('猎人',text,null,null,{gone:[target],shot:[id,target]})
        recap.push(prefix()+' · '+text)
        yield frame('shot',prefix()+' · 猎人',text,{shot:[id,target],gone:[target]})
      }
    }
    // 平安批没有遗言或枪权，可在公告中直接显示结清后的空轮数。
    if (!morning) quiet=s.alive.length===s.start?quiet+1:0
    if (!gone.length) yield frame(phase,prefix()+' · '+title,line,{gone})
    const result=verdict(roles,s.alive,goal,morning?0:quiet)
    if (result) {
      if (quiet===2) recap.push('连续两整轮无减员。')
      publish('终局',result)
      yield frame('end','终局 · '+goal,result+'。',{result,roles,recap,finale:{order:ids(n),goal,nights}})
      return true
    }
    yield* badge()
    return false
  }

  if (preview) yield frame('ready',n+' 席 · '+goal,'全员落座。')
  if (human && s.queue.includes(human)) remember('狼队裁决顺序 '+numbers(s.queue))
  for (s.day=1;s.day<=2*n-2;s.day++) {
    let nightGuard
    lastGuard=s.guard
    packBrief=[]
    knifeNotice=undefined
    night=true
    ballots=[]
    s.order=[]
    s.start=s.alive.length
    s.queue=s.queue.filter(id=>s.alive.includes(id))
    publish('暗幕','入夜。')
    yield nightFrame()
    for (s.round=1;s.round<=2;s.round++) {
      const msg=yield* ask('plot',s.queue)
      const dialogue=s.queue.map(id=>({id,text:label(msg[id])}))
      const lines=dialogue.map(({id,text})=>id+'号 · '+text)
      if (s.queue.includes(human)) {
        const detail='密谋第'+s.round+'轮 · '+lines.join('　')
        remember(detail)
        packBrief.push(detail)
      }
      yield nightFrame({fx:'plot',pack:[...s.queue],title:prefix()+' · 密谋之'+(s.round===1?'一':'二'),line:s.queue.length>1?'狼队密谋。':'孤狼密谋。',pair:s.queue,
        speaker:s.queue[0],quote:dialogue[0].text,detail:lines.slice(1).join('　'),dialogue})
    }
    const knives=yield* ask('knife',s.queue)
    const decision=knifeResult(s.queue,knives)
    s.queue=decision.queue
    s.knife=decision.target
    const knife=s.knife?'刀落'+s.knife+'号。':'空刀。'
    const detail=Object.entries(knives).map(([id,c])=>id+'号'+label(c)).join('，')+'。裁决顺序 '+numbers(s.queue)
    if (s.queue.includes(human)) {
      remember(knife+detail)
      packBrief.unshift(knife+detail)
    }
    const source=decision.judge || s.queue[0]
    yield nightFrame({fx:'knife',source,target:s.knife,pack:[...s.queue],title:prefix()+' · 狼队',line:knife,detail,quote:'刀票已定。',speaker:source})
    const log=[knife,detail]
    let save,poison
    for (const [role,kind] of [['守卫','guard'],['预言家','check'],['女巫','medicine']]) {
      const id=active(role)
      if (!id || (kind==='medicine' && !s.heal && !s.poison)) continue
      if (own(id) && kind==='medicine') {
        if (s.heal) knifeNotice=s.knife?'本夜刀口：'+s.knife+'号':'本夜空刀'
        remember((s.heal?knife:'')+'余药 '+(s.heal?'解药 ':'')+(s.poison?'毒药':''))
      }
      const choice=(yield* ask(kind,[id]))[id]
      const {target,action}=choice
      let line=label(choice)
      if (kind==='guard') {
        nightGuard=target
        s.guard=target
      }
      if (kind==='check' && target) {
        s.checks.push({id,target,day:s.day,result:roles[target]==='狼人'?'查杀':'金水'})
        line+='，'+(roles[target]==='狼人'?'狼人':'好人')
        if (own(id)) remember(line)
      }
      if (action==='救') {s.heal=false; save=target}
      if (action==='毒') {s.poison=false; poison=target}
      log.push(id+'号'+line)
      const clash=!!save && save===nightGuard && action==='救'
      const fx=action==='救'?(clash?'clash':'save'):action==='毒'?'poison':kind==='check'?'inspect':kind
      yield nightFrame({title:prefix()+' · '+role,line:line+'。',speaker:id,source:id,target,clash,
        ...(clash?{guardian:active('守卫')}:{}),
        fx:target?fx:'pass',inspectResult:kind==='check' && target?(roles[target]==='狼人'?'查杀':'金水'):undefined})
    }
    const deaths=dawn(s.alive,{knife:s.knife,guard:nightGuard,save,poison})
    // 仅归档已结清的夜间事实，救治与同守同救须按死因分开。
    nights.push({day:s.day,knife:s.knife,guard:nightGuard,save,poison,deaths,check:s.checks.find(c=>c.day===s.day)})
    recap.push(prefix()+' · '+log.join('　')+'　'+(deaths.map(d=>d.id+'号'+d.cause).join('，')||'平安夜'))
    night=false
    if (yield* batch(deaths,true)) return
    first=first?around(s.alive,first%n+1,1,n)[0]:deal.first.find(id=>s.alive.includes(id))
    s.order=around(s.alive,first,direction,n)
    publish('轮序',(direction===1?'顺行':'逆行')+' · '+numbers(s.order))
    if (s.day===1 && config.sheriff) yield* election()
    yield* speak('speak',s.order)
    if (config.focus && s.alive.length>=4) {
      const pair=mutual(s.alive,yield* ask('invite',s.alive))
      if (pair.length) yield* speak('focus',s.order.filter(id=>pair.includes(id)))
    }
    let leaders=yield* vote('vote')
    const noVoters=leaders.length===s.alive.length
    if (leaders.length>1) {
      s.stage=leaders
      yield* speak('pk',s.order.filter(id=>leaders.includes(id)))
      leaders=yield* vote('revote')
    }
    if (yield* batch(leaders.length===1?[{id:leaders[0],cause:'放逐'}]:[],false,noVoters)) return
    direction*=-1
  }
}
