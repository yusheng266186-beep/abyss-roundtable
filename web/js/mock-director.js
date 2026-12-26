// 离线裁判逐幕产出与 SSE 同形的快照。模型给出剧本选择，真人回合暂停在 yield。
// 独立示例局只指定发牌和行动，判死、轮序、亮票与判胜均按同一契约计算。
import {ids,submit,match} from './protocol.js'
import {examples,fixed,story,annotate} from './sim-scenarios.js'
export {examples} from './sim-scenarios.js'

const shuffled = list => {
  const copy=[...list]
  for (let i=copy.length-1;i>0;i--) {
    const j=Math.floor(Math.random()*(i+1))
    ;[copy[i],copy[j]]=[copy[j],copy[i]]
  }
  return copy
}
// 模型和声线固定按席号取用，底牌、轮序与狼队裁决顺序独立抽签。
const firstOf = list => shuffled(list)[0]
const roleMap = list => Object.fromEntries(list.map((r,i)=>[i+1,r]))
function deal(config,mode) {
  const {n}=config
  const roles=roleMap(fixed[mode] || shuffled([...Array(config.wolves).fill('狼人'),...config.gods,...Array(config.villagers).fill('平民')]))
  const wolves=ids(n).filter(id=>roles[id]==='狼人')
  const game='demo-'+Date.now()+'-'+Math.random().toString(36).slice(2)
  return {game,roles,queue:fixed[mode]?wolves:shuffled(wolves),
    direction:mode==='classic'?-1:fixed[mode]?1:firstOf([-1,1]),
    last:fixed[mode]?ids(n):shuffled(ids(n)),
    first:mode==='classic'?[7,1,2,3,4,5,6]:fixed[mode]?ids(n):shuffled(ids(n))}
}

// 组内只读已公告信息。按同一份历史打分，接管重放时不会重新抽取策略。
function evidence(history) {
  const suspicion=new Map(), trust=new Set(), reports=new Map(), changed=new Set(), leads=new Map()
  const add=(id,n)=>suspicion.set(id,(suspicion.get(id)||0)+n)
  for (const {speaker,line,ballot} of history) {
    if (speaker) {
      for (const [,seat,result] of line.matchAll(/(\d{1,2})号\s*(金水|查杀)/g)) {
        reports.set(+seat,result)
        trust.add(speaker)
        add(+seat,result==='查杀'?12:-9)
      }
      const lead=line.match(/归票\s*(\d{1,2})号/)
      if (lead) {leads.set(speaker,+lead[1]);add(+lead[1],.55)}
    }
    if (ballot && ballot.kind!=='elect') {
      for (const vote of ballot.votes) {
        if (vote.target) add(vote.target,.5*vote.weight)
        if (leads.has(vote.id) && leads.get(vote.id)!==vote.target) add(vote.id,1)
      }
      for (const vote of ballot.changes || []) {
        changed.add(vote.id)
        add(vote.id,1.4)
      }
      leads.clear()
    }
  }
  return {suspicion,trust,reports,changed}
}

function strategy(kind,id,s,options,role) {
  const {alive,day,badge,history}=s
  const pack=role==='狼人'?s.queue:[]
  const checks=role==='预言家'?s.checks:[]
  const {suspicion,trust,reports,changed}=evidence(history)
  const say=text=>({action:'发言',text})
  const pick=target=>options.find(c=>c.target===target) || options[0]
  const other=alive.filter(x=>x!==id && !pack.includes(x))
  const rank=(list,score)=>[...list].sort((a,b)=>score(b)-score(a))[0]
  const value=x=>(trust.has(x)?8:0)+(badge===x?4:0)+(reports.get(x)==='金水'?3:0)
  const score=x=>{
    const checked=checks.find(c=>c.target===x)
    if (checked) return checked.result==='查杀'?100:-100
    return (suspicion.get(x)||0)+(pack.length?value(x):0)+((x*7+id*3+day)%13)/16
  }
  const suspect=rank(other,score)
  const targets=options.flatMap(c=>c.target?[c.target]:[])
  if (kind==='plot' || kind==='knife') {
    const aim=rank(other,x=>value(x)*20+(x*5+day*3)%13)
    if (kind==='knife') return pick(aim)
    const threat=badge===aim?'多出的半票太危险。':trust.has(aim)?'再让他报一次验人就晚了。':'先留会互相怀疑的那几位。'
    if (pack.length===1) return say(s.round===1?aim+'号得走。'+threat:'刀'+aim+'号。天亮我就追问谁在等平票。')
    const place=pack.indexOf(id)
    return say(s.round===1?['我提'+aim+'号。'+threat,'刀'+aim+'号可以。我去踩你，别急着反驳。',
      '谁被点了谁自己辩，别给人抓到两张同票。','我去问验人顺序。你们听谁急着改口。'][place]:
      ['就定'+aim+'号。天亮我先把水搅浑。','白天我跟着查杀走，留个人能说上话。',
        '要是平安夜，谁都别抢着报刀口。','我站得远些，留着复票再动。'][place])
  }
  if (kind==='check') {
    const fresh=targets.filter(x=>!checks.some(c=>c.target===x))
    return pick(rank(fresh.length?fresh:targets,score))
  }
  if (kind==='guard') return pick(rank(targets,x=>value(x)+(id===x?1:0)))
  if (kind==='medicine') {
    const save=options.find(c=>c.action==='救')
    if (day===1 || save?.target===id) return save || options[0]
    const poison=options.find(c=>c.action==='毒' && c.target===suspect)
    if (poison && (reports.get(suspect)==='查杀' || (!save && score(suspect)>0))) return poison
    return save || options[0]
  }
  if (kind==='run') return options[Number(role==='预言家' || s.order.indexOf(id)<2 || pack[0]===id)]
  if (kind==='stay') return options[Number(role==='预言家' || pack.length>0 || s.order[0]===id)]
  if (kind==='transfer' || kind==='elect') return pick(rank(targets,x=>pack.includes(x)?30:value(x)-score(x)))
  if (kind==='revote') return pick(rank(targets.filter(x=>!pack.includes(x)),score))
  if (['shot','vote','invite'].includes(kind)) return pick(suspect)
  const check=checks.at(-1)
  const report=check?'预言家，'+check.target+'号'+check.result+'。':''
  const choose=list=>list[(id+day)%list.length]
  if (kind==='campaign') return say(check?report+'给我警徽，明早再对一轮。':pack.length?
    '我来拿徽。谁要报验人，先把今晚的打算说清楚。':
    s.order[0]===id?'我先上警试试，听听有几个人敢跟我争。':'我想听一句，拿到徽以后，你最怕谁弃票？')
  const box=history.findLast(h=>h.ballot && h.ballot.kind!=='elect')
  const votes=box?.ballot.votes || []
  const accuser=votes.find(v=>v.target===id)?.id
  if (kind==='last') {
    if (check) return say(report+'我没机会再验一次了，别记错这一条。')
    if (accuser) return say('从'+accuser+'号那一票往回看，谁在帮他凑票？')
    return say(role==='猎人'?'先听完遗言。真能开枪，我会自己选。':'别忙着猜我的身份。谁先认定我有身份，问他理由。')
  }
  if (kind==='pk') {
    const mine=votes.find(v=>v.id===id).target
    return say((mine?'我投的是'+mine+'号。':'我弃票了。')+choose([
      '请问'+accuser+'号，你凭哪句话投我？','把我推走，谁能从这堆同票里藏起来？','复票前看清楚，谁一直没说自己信谁。']))
  }
  if (kind==='focus') return say(choose(['你敢把最信和最疑的两个人一起说出来吗？',
    '咱俩互邀，至少有一件事想得一样。你先想问我什么？','你说服我还不够。明天翻出票来，你希望谁跟你同票？']))
  if (check?.result==='查杀' && suspect===check.target) return say(report+'今天归票'+suspect+'号。谁要保他，请现在说。')
  if (pack[0]===id && day===1 && s.config.gods.includes('预言家'))
    return say('我才是预言家，'+suspect+'号查杀。听谁急着救他。')
  const vote=votes.find(v=>v.id===suspect)
  const why=changed.has(suspect)?'复票改了主意，哪句话说动了你？':
    vote?.target?'第'+box.day+'天投了'+vote.target+'号，今天还认那票吗？':
    vote?'上次弃票，这次总有答案了吧？':reports.get(suspect)==='查杀'?
      choose(['有人报你查杀，你准备拍什么身份？','谁敢拿一张好人牌来保你？','如果查杀是假的，谁最想让它坐实？']):
      choose(['要是只剩最后一票，你敢投谁？','你最怕谁跳出来报验人？','先挑个人保，明天我找你对账。','谁改口会让你跟着改票？'])
  const lead=id===badge?'我手里多半票，先问':role==='女巫'?'我先不交底，想问':pack.length?'替大家问':'我想问'
  return say(report+lead+suspect+'号，'+why+'我暂时归票'+suspect+'号。')
}

export class Director {
  constructor(mode='classic',config=examples[mode],human=0) {
    this.mode=mode
    this.frames=[]
    this.index=0
    this.furthest=0
    this.deal=deal(config,mode)
    this.generator=this.create(config,human)
    this.fill()
  }
  create(config,human,joinAt=0) {
    return match(config,{deal:this.deal,human,joinAt,preview:this.mode==='custom',
      decide:this.mode==='custom'?(kind,id,s,options)=>strategy(kind,id,s,options,this.deal.roles[id]):
        (...args)=>story(...args,this.mode),
      annotate:(...args)=>annotate(this.mode,...args)})
  }
  // 只允许未透视的自定义局在最新、已结清的幕间交接。复用原抽签和已定案选择。
  get canJoin() {
    const f=this.frame
    return this.mode==='custom' && !this.exposed && !f.seat && !f.result &&
      this.index===this.furthest && f.phase!=='waiting' && (f.phase!=='night' || !f.observer?.fx)
  }
  takeOver(id) {
    if (!this.canJoin || !this.frame.alive.includes(id)) return
    this.generator=this.create(this.frame.config,id,this.frame.seq)
    this.frames=[]
    this.fill()
    return this.frame
  }
  fill(input) {
    for (let step=this.generator.next(input);!step.done;step=this.generator.next()) {
      this.frames.push(step.value)
      if (step.value.seat?.turn) break
    }
  }
  get frame() {return this.frames[this.index]}
  seek(index) {
    this.index=Math.min(this.frames.length-1,Math.max(0,index))
    this.furthest=Math.max(this.index,this.furthest)
    return this.frame
  }
  decide(choice,note) {
    const seat=this.frame.seat, turn=seat.turn
    if (!turn || this.index!==this.frames.length-1) return
    const res=submit(turn,choice,turn.attempts)
    if (res.error) Object.assign(turn,res)
    else {
      delete seat.turn
      this.fill({choice:res.choice,note})
      this.seek(this.index+1)
    }
    return res
  }
}

// 开局视角属于本地观演偏好，不传入板子。看过透视后切回盲猜也不能接管。
export function startCustom(config,assigned=0,perspective='god') {
  const director=new Director('custom',config,assigned)
  const god=!assigned && perspective==='god'
  director.exposed=god
  return {director,god}
}

// 高光只索引真实回合，演出与复盘都来自这场对局。
export const scenes=[
  ['开局入夜','classic',f=>f.fx==='night'],
  ['双狼密谋','classic',f=>f.observer?.fx==='plot'],
  ['狼队落刀','classic',f=>f.observer?.fx==='knife'],
  ['守卫结界','clash',f=>f.observer?.fx==='guard'],
  ['同守同救 · 奶穿','clash',f=>f.observer?.clash],
  ['查验 · 金水','classic',f=>f.observer?.inspectResult==='金水'],
  ['查验 · 查杀','classic',f=>f.observer?.inspectResult==='查杀'],
  ['女巫救人','classic',f=>f.observer?.fx==='save'],
  ['女巫毒杀','classic',f=>f.observer?.fx==='poison'],
  ['黎明双亡','extra',f=>f.phase==='dawn'],
  ['白天激辩 · 语音','classic',f=>f.audio && f.speaker===4],
  ['焦点对质','extra',f=>f.phase==='focus'],
  ['警长竞选','extra',f=>f.phase==='run'],
  ['警徽加冕','extra',f=>f.phase==='badge'],
  ['交接警徽','extra',f=>f.fx==='transfer'],
  ['撕毁警徽','tear',f=>f.fx==='tear'],
  ['暗投蓄力','classic',f=>f.day===2 && f.phase==='waiting'],
  ['流光揭票 · 警长','extra',f=>f.phase==='reveal' && f.kind==='vote'],
  ['平票对决 · 3 号与 5 号','classic',f=>f.phase==='pk'],
  ['复票改投','classic',f=>f.phase==='reveal' && f.kind==='revote'],
  ['放逐出局','classic',f=>f.phase==='exile' && f.gone.length],
  ['猎人枪杀','extra',f=>f.phase==='shot'],
  ['真人点选纠错 · 私屏','guard',f=>f.seat?.turn,8],
  ['十二席满员阵列','full',f=>f.phase==='night'],
  ['好人胜 · 破晓','classic',f=>f.result],
  ['狼人胜 · 血月','red',f=>f.result],
  ['连续空轮 · 和局','draw',f=>f.result]
]
export function highlight(index) {
  const [,mode,find,human]=scenes[index]
  const d=new Director(mode,examples[mode],human)
  if (human) {
    // 首夜实际守四号，次夜用连守演示纠错。之前的每个选择均照常结清。
    for(let i=0;i<6;i++) {
      const f=d.seek(d.frames.length-1)
      if (f.day===2) break
      const turn=f.seat.turn
      d.decide(turn.kind==='guard'?turn.choices.find(c=>c.target===4):turn.choices[0])
    }
  }
  d.seek(d.frames.findIndex(find))
  return d
}
