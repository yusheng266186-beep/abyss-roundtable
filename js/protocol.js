// 《盐湖之下》V2。座号从 1 起，所有列表按公告或轮序排列，回合没有截止时间。
// SSE 每条 message 为一个完整 JSON 快照（重连仅取递增的 seq）：
// {v:2, game, seq, config, day, phase, alive, badge, order, direction,
//  title, line, speaker?, thinking?, pair?, shot?, ballots, history, result?, roles?, recap?, postgame?,
//  observer?:{title?,line?,audio?,cues?,speaker?,quote?,detail?,dialogue?,role?,fx?,target?,nights?}, seat?:{id,role,rights,brief,records,turn?,potions?}}
// history 只含公开记录 {day,title,speaker?,line,links?,ballot?}。roles、recap 与 finale（含 nights、ratings）只随终局发送。
// 夜间对外只有 night。服务器按会话分流，玩家流禁止附 observer 或他席私讯，
// 未结清的共同行动不得广播。不广播其他人的提交、改错、锁定与顺序。
// turn = {id,kind,label,choices:[{action,target?}],round?,error?,attempts?,audience}。
// POST {v:2,game,turn,seat,submissionId,choice:{action,target? 或 text?},note?}，私记单独保存。
// 服务器验证会话、席位与回合，锁定后幂等，非法时只给本人重发包含原因的 turn。
// 交接必须在组结清的边界，服务端验证视野和一人一席后才下发 seat，继承原席记录。

// v 与 version 均为 2。fx 是本幕演出名，动作只消费快照，不反写裁判。
// 公开：speech/duel + links[{from,to,tone:'red'|'gold',cue?}]，waiting + voters，
// run/stay + candidates（stay 另含 stage），reveal + ballots（含 changes），
// dawn/exile + gone，shot + shot，badge/transfer/tear
// + source/target，finale + result/roles/recap。history 的 gone、shot 标记公开出局。
// 私密：仅 observer 可带 fx=plot/knife/guard/inspect/save/poison/clash、source、target、
// pack、inspectResult、clash、identities、potions、thoughts、action、decisionKind、decisionNotes、nights。
// 心声和逐夜 reasons 仅在定案后写入导演轨，终局也不随翻牌公开。共屏按整夜单幕投影。
// observer.nights 只含已结清的动作。刀、守未定时省略，空刀、空守记 0。
// 每夜含 day、pending、plots[{round,entries}]，黎明结清时才填 deaths 并撤销 pending。
// 刀票按入夜队序记 {id,target}，弃票为 0。加时才有 knifeFirstVotes，
// 定刀后才有 knifeVotes，重投仍平票才有 knifeDecider。旧录像可全部省略。
export const GODS = ['预言家','女巫','猎人','守卫']
export const SELF = ['禁止','仅首夜','全程']
export const GPT_MODELS = ['GPT-6.3 Astra','GPT-6.2 Astra','GPT-6.2 Sol','GPT-6.1 Terra','GPT-6.1 Sol',
  'GPT-6 Astra','GPT-6 Sol','GPT-6 Luna','GPT-5.6 Luna']
export const MODELS = ['OpenAI 6.3Astra','Gemini Neon','Gemini Helium','OpenAI 6.2Sol','混元 Hy4.1','深度 DeepSeek',
  '月之暗面 Kimi3.2','通义 Qwen4Max','稀宇 MiniMax','智谱 GLM-5.4','Claude Opus','字节豆包',...GPT_MODELS,'Gemini Hydrogen']
export const EFFORTS=['low','medium','high','xhigh','max']
export function resolveVoiceMode({voiceMode,voice}) {
  if (voiceMode===undefined) return voice===false?'off':'deferred'
  if (!['deferred','realtime','off'].includes(voiceMode)) throw new RangeError('语音模式无效')
  return voiceMode
}
export const JUDGE_VOICE='灵决冥'
export const VOICES_BY_GENDER={
  male:['灵阅川','灵渊霆','灵惊鸿','灵旭扬','灵断尘','灵思齐'],
  female:['灵妙音','灵妩月','灵惜蕊','灵语烟','灵语萱','灵慈萱']
}
export const VOICE_GENDER=Object.fromEntries([
  [JUDGE_VOICE,'male'],
  ...Object.entries(VOICES_BY_GENDER).flatMap(([gender,voices])=>voices.map(voice=>[voice,gender]))
])
export const COATS_BY_GENDER={male:[1,3,4,7],female:[2,6,8,9]}
export const voiceGender=voice=>VOICE_GENDER[voice]==='female'?'female':'male'
export const seatGender=seat=>seat?.gender==='male' || seat?.gender==='female'?seat.gender:voiceGender(seat?.voice)
const presetGender=id=>id%2?'male':'female'
export const defaultVoice=(gender,id)=>VOICES_BY_GENDER[gender][Math.floor((id-1)/2)]

export function defaultCoat(gender,id) {
  const coats=COATS_BY_GENDER[gender]
  // 预设每两席换一款。同一性别连坐时，另一席错开两款。
  const offset=gender===presetGender(id)?0:2
  return coats[(Math.floor((id-1)/2)+offset)%coats.length]
}
export const ids = n => Array.from({length:n}, (_,i) => i+1)
export const numbers = list => list.map(i=>i+'号').join('、') || '无'
const HAS_VOICE_TAG = /\[(?:Breathing|Cough|Sigh|Laughter|Uhm|Surprise-(?:ah|oh)|Dissatisfaction-hnn|Confirmation-en|Question-(?:ei|ah|en|oh|huh))\]/i
const VOICE_TAG = /\[(?:Breathing|Cough|Sigh|Laughter|Uhm|Surprise-(?:ah|oh)|Dissatisfaction-hnn|Confirmation-en|Question-(?:ei|ah|en|oh|huh))\][ \t]*/gi
export const stripVoiceTags = text => typeof text==='string' && HAS_VOICE_TAG.test(text)
  ? text.replace(VOICE_TAG,'').replace(/[ \t]{2,}/g,' ').replace(/^[ \t]+|[ \t]+$/gm,'').trim()
  : text

const cleanDialogue=entries=>entries.map(d=>({...d,text:stripVoiceTags(d.text)}))
const cleanTags=tags=>Array.isArray(tags)?tags.filter(t=>typeof t==='string').map(t=>stripVoiceTags(t).trim()).filter(Boolean).slice(0,2):[]
export function cleanDecisionNotes(list) {
  if (!Array.isArray(list)) return []
  const notes=[]
  for (const item of list) {
    if (!Number.isInteger(item?.id) || item.id<1 || item.id>12 || typeof item.quote!=='string') continue
    const quote=stripVoiceTags(item.quote).trim()
    if (!quote) continue
    const action=typeof item.action==='string' && stripVoiceTags(item.action).trim()
    const tags=cleanTags(item.tags)
    const note={id:item.id,quote,...(action && {action}),...(tags.length && {tags})}
    if (Number.isInteger(item.day)) note.day=item.day
    if (Object.hasOwn(ACTIONS,item.kind)) note.kind=item.kind
    if (typeof item.role==='string') note.role=item.role
    if (Number.isInteger(item.target) && item.target>=0 && item.target<=12) note.target=item.target
    if ([0,1,1.5].includes(item.weight)) note.weight=item.weight
    if ([1,2].includes(item.round)) note.round=item.round
    notes.push(note)
  }
  return notes
}
export function cleanNight(night) {
  const {reasons,plots,...clean}=night
  if (plots) clean.plots=plots.map(p=>({...p,entries:cleanDialogue(p.entries)}))
  if (reasons) {
    const knife=cleanDecisionNotes(reasons.knife)
    const notes=knife.length?{knife}:{}
    for (const key of ['guard','check','medicine']) {
      const [note]=cleanDecisionNotes([reasons[key]])
      if (note) notes[key]=note
    }
    if (Object.keys(notes).length) clean.reasons=notes
  }
  return clean
}

export function preset(n=7) {
  const gods = {5:[0],6:[0,2],7:[0,1],8:[0,1,3],9:[0,1,2]}[n] || [0,1,2,3]
  const wolves = Math.floor(n/3)
  return {n, wolves, gods:gods.map(i=>GODS[i]), villagers:n-wolves-gods.length,
    self:SELF[2], focus:false, sheriff:true, judgeVoice:JUDGE_VOICE,
    seats:ids(n).map(id=>{
      const gender=presetGender(id)
      return {id,model:MODELS[id-1],voice:defaultVoice(gender,id),gender,coat:defaultCoat(gender,id)}
    })}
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

export function normalizeConfig(input = {}) {
  const { n = 7 } = input
  if (!Number.isInteger(n) || n < 5 || n > 12) throw new RangeError('人数应为 5 至 12')
  const defaults = preset(n)
  const { wolves = defaults.wolves, gods = defaults.gods, villagers = n - wolves - gods?.length,
    self = defaults.self, sheriff = defaults.sheriff, focus = defaults.focus, judgeVoice = defaults.judgeVoice, seats = [] } = input
  if (!Array.isArray(gods) || !Array.isArray(seats) || seats.length > n ||
      typeof sheriff !== 'boolean' || typeof focus !== 'boolean' || typeof judgeVoice !== 'string') {
    throw new RangeError('板子格式无效')
  }
  const assigned = new Map()
  for (const [i, item] of seats.entries()) {
    const id = item?.id ?? i + 1
    if (!ids(n).includes(id) || assigned.has(id) || !item || typeof item !== 'object') throw new RangeError('席位无效')
    assigned.set(id, item)
  }
  const config = { n, wolves, gods: [...gods], villagers, self, sheriff, focus, judgeVoice,
    seats: defaults.seats.map(seat => {
      const { id } = seat
      const item = assigned.get(id) || {}
      const { model = seat.model } = item
      if (!MODELS.includes(model) || (item.voice !== undefined && typeof item.voice !== 'string')) throw new RangeError('模型或声线无效')
      const { gender = voiceGender(item.voice ?? seat.voice) } = item
      if (gender !== 'male' && gender !== 'female') throw new RangeError('席位性别无效')
      const { voice = defaultVoice(gender, id), coat = defaultCoat(gender, id) } = item
      if (item.gender !== undefined && !VOICES_BY_GENDER[gender].includes(voice)) throw new RangeError('声线与席位性别不符')
      if (!COATS_BY_GENDER[gender].includes(coat)) throw new RangeError('背影与席位性别不符')
      return { id, model, voice, gender, coat }
    }) }
  const { errors } = validate(config)
  if (errors.length) throw new RangeError(errors.join('，'))
  return config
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

export function visibleSpeech(text) {
  if (typeof text!=='string') return false
  const clean=stripVoiceTags(text.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu,''))
  return /[\p{L}\p{N}]/u.test(clean)
}

export function submit(turn,choice,attempts=0) {
  const exact = turn.choices.find(c=>c.action===choice?.action && c.target===choice?.target)
  const speech = exact?.action==='发言'
  const valid = exact && Object.keys(choice).length===(speech || exact.target ? 2:1) &&
    (!speech || visibleSpeech(choice.text))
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

export const plotRounds=pack=>pack.length===1?1:2
export const knifeVotes=(pack,answers)=>pack.map(id=>({id,target:answers[id].target || 0}))
export const describeKnives=(votes,separator='，')=>votes.map(({id,target})=>
  id+'号'+(target?'刀'+target+'号':'弃票')).join(separator)

// 只结算最终一轮。初票并列时保持原队序，先密谋加时再重投。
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
    else if (knife===id && guard!==id && save!==id) deaths.push({id,cause:'刀死'})
  }
  return deaths
}

export function verdict(roles,alive,goal,quiet,{poison=false,recap}={}) {
  const live=alive.map(id=>roles[id])
  if (!live.length) return '和局'
  const wolves=live.filter(role=>role==='狼人').length
  if (!wolves) return '好人胜'
  if (goal==='屠边' && (!live.includes('平民') || !live.some(x=>GODS.includes(x)))) return '狼人胜'
  const good=live.length-wolves
  if (!good) return '狼人胜'
  if (wolves>good && !live.includes('猎人') && !(poison && live.includes('女巫'))) {
    recap?.push('狼数超过好人且好人已无反杀手段，狼人胜')
    return '狼人胜'
  }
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

// 任何一步跨模型代打都影响本席整局归属，后续切回主通道也保留。
export function substitutions(frame,id) {
  return (frame.finale?.executions?.[id] || []).filter(step=>step.crossModelSubstituted)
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

// 公开白名单中的嵌套数据也可能来自旧录像。仅保留终局客观评分自带的评语标签。
const privateKeys=new Set(['observer','thoughts','decisionNotes','decisionKind','quote','detail','reasons','monologue',
  'private_monologue','tags','plots','dialogue','knifeFirstVotes','knifeVotes','knifeDecider','knifeSource'])
function publicData(value,ratings) {
  if (!value || typeof value!=='object') return value
  let clean=value
  for (const key of Object.keys(value)) {
    const omit=privateKeys.has(key) && !(key==='tags' && ratings?.[value.id]===value)
    const next=omit?undefined:publicData(value[key],ratings)
    if (!omit && next===value[key]) continue
    if (clean===value) clean=Array.isArray(value)?[...value]:{...value}
    if (omit) delete clean[key]
    else clean[key]=next
  }
  return clean
}

export function project(frame,god=false,privateSeat=false) {
  const {phase,observer,seat}=frame
  const pub={reflectionRole:null,reflectionSeat:null,observer:{role:null}}
  const fields=['v','version','game','seq','config','voiceMode','day','phase','alive','badge','order','direction',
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
      pub.thinking=publicData({seats:phase==='waiting'?frame.voters:seats,label})
    }
    if (phase==='run' || phase==='stay') fields.push('candidates')
    if (phase==='stay') fields.push('stage')
    if (phase==='reveal') fields.push('kind')
    if (phase==='dawn' || phase==='exile' || phase==='shot') fields.push('gone','shot')
    if (phase==='badge' || phase==='transfer') fields.push('source','target')
    if (phase==='end') fields.push('createdAt','result','roles','recap','finale','postgame')
    if (phase==='turn' && !privateSeat) {
      pub.title='第 '+frame.day+' 天'
      pub.line='等待定案。'
    } else fields.push('title','line')
  }
  for (const key of fields) if (key in frame) pub[key]=publicData(frame[key],key==='finale'?frame.finale?.ratings?.seats:undefined)
  if (typeof pub.line==='string') pub.line=stripVoiceTags(pub.line)
  if (Array.isArray(pub.history)) pub.history=pub.history.map(h=>{
    if (typeof h?.line!=='string') return h
    const clean=stripVoiceTags(h.line)
    return clean===h.line?h:{...h,line:clean}
  })
  if (Array.isArray(pub.postgame)) pub.postgame=pub.postgame.map(({reflection,...item})=>{
    const clean=typeof reflection==='string' && stripVoiceTags(reflection).trim()
    return {...item,speech:stripVoiceTags(item.speech),...(clean && {reflection:clean}),
      lessons:Array.isArray(item.lessons)?item.lessons.map(stripVoiceTags):item.lessons}
  })
  if (seat) {
    if (!privateSeat) return pub
    return {...pub,seat:publicData({
      ...seat,
      brief:Array.isArray(seat.brief)?seat.brief.map(stripVoiceTags):seat.brief,
      records:Array.isArray(seat.records)?seat.records.map(stripVoiceTags):seat.records
    })}
  }
  if (!god || !observer || frame.human || privateSeat) return pub
  // 旧录像在白天也带此前的逐夜快照。等待幕不从夜报另行展开依据。
  if (observer.nights) pub.nights=observer.nights.map(night=>{
    if (phase!=='waiting' || !night.reasons) return cleanNight(night)
    const {reasons,...settled}=night
    return cleanNight(settled)
  })
  if (phase==='waiting' || phase==='run' || phase==='stay') {
    const {identities,thoughts,potions}=observer
    const prior=cleanDecisionNotes(thoughts)
    if (phase==='waiting') return {...pub,identities,potions,
      thoughts:prior.filter(t=>t.kind && (t.day<frame.day || t.day===frame.day && t.kind!==frame.kind))}
    return {...pub,identities,potions,thoughts:prior,...(observer.decisionNotes && {
      decisionNotes:cleanDecisionNotes(observer.decisionNotes),decisionKind:observer.decisionKind})}
  }
  const id=actor(frame,observer)
  // 终局字段只认顶层裁判公告，导演附轨不能提前揭牌或覆盖评分。
  const {role,dialogue,audio,cues,createdAt,result,roles,recap,finale,ratings,postgame,nights,...details}=observer
  for (const key of ['quote','detail','line','action']) if (typeof details[key]==='string') details[key]=stripVoiceTags(details[key])
  if (details.tags) details.tags=cleanTags(details.tags)
  if (details.thoughts) details.thoughts=cleanDecisionNotes(details.thoughts)
  if (details.decisionNotes) details.decisionNotes=cleanDecisionNotes(details.decisionNotes)
  if (phase==='night' && observer.fx && audio && cues?.length) Object.assign(details,{audio,cues})
  if (phase==='night' && observer.fx==='plot' && dialogue) details.dialogue=cleanDialogue(dialogue)
  const reflectionRole=id ? observer.identities?.[id] ?? role ?? null : null
  return {...pub,...details,observer:{role:reflectionRole},reflectionRole,reflectionSeat:reflectionRole?id:null}
}

export function connect(stream,onFrame,onStatus,onPace) {
  const url=new URL(stream,location.href)
  if (url.origin!==location.origin) throw Error('仅接受同源裁判')
  const source=new EventSource(url)
  let current,closed=false
  onStatus('connecting')
  source.onopen=()=>{if (!closed) onStatus('connected')}
  source.onerror=()=>{
    if (closed) return
    closed=source.readyState===EventSource.CLOSED
    onStatus(closed?'closed':'reconnecting')
  }
  source.addEventListener('closed',()=>{
    if (closed) return
    closed=true
    source.close()
    onStatus('closed')
  })
  if (onPace) source.addEventListener('pace',event=>{
    if (closed) return
    const {speed,paused}=JSON.parse(event.data)
    if ([.5,1,2].includes(speed) && typeof paused==='boolean') onPace({speed,paused})
  })
  source.onmessage=event=>{
    if (closed) return
    const frame=JSON.parse(event.data)
    if ((frame.v??frame.version)!==2 || !Number.isSafeInteger(frame.seq) || frame.seq<1) return
    if (frame.game===current?.game && frame.seq<=current.seq) return
    current=frame
    onFrame(frame)
  }
  const send=async (choice,note,submissionId)=>{
    const {game,seat}=current
    const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({v:2,version:2,game,turn:seat.turn.id,seat:seat.id,submissionId,choice,note})})
    if (res.status!==204) throw Error('未确认送达，请重试')
  }
  send.close=()=>{
    source.onopen=source.onerror=null
    if (!closed) source.close()
    closed=true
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
