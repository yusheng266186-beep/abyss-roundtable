// 离线裁判逐幕产出与 SSE 同形的快照。模型给出剧本选择，真人回合暂停在 yield。
// 独立示例局只指定发牌和行动，判死、轮序、亮票与判胜均按同一契约计算。
import {preset,ids,submit,match,isSpeech} from './protocol.js'

const audio = {
  3:['wolf-sly',[[0,'唉，我真是服了。'],[2,'一号，你这波演得也太拙劣了吧？'],[4.2,'哼，你一睁眼就给我发查杀？'],
    [6.5,'连心路历程都编不圆。'],[8.2,'怕不是昨晚在狼队里商量好要悍跳冲锋的吧？'],[10.9,'各位好人睁大眼睛看看，谁才是真正心虚的。']]],
  4:['lingkai',[[0,'各位冷静一下。'],[2.1,'昨晚我是女巫，我手里的解药已经用了。'],[5.1,'银水是谁我先不报。'],
    [7.1,'哼，谁要是今天敢乱带节奏推真预言家，'],[10.2,'今晚这瓶毒药，我就直接灌进谁嘴里。']]],
  5:['lingxiaorou',[[0,'哈？不是吧，二号你刚才还说保七号，'],[3.3,'怎么一听票型不对，立刻改口踩他？'],
    [6.4,'唉，你这波倒钩也太明显了吧，今天必须把你送走。']]]
}
const lines = {
  1:['昨夜的湖面很安静。你们说得越笃定，我越想听听理由。','我验了三号。查杀。','三号在替谁挡刀？'],
  2:['我先听完末置位的发言。今天没有证据，我不会轻易交票。','七号可以保。等等……他没投三号？那我收回，七号值得怀疑。','我得再听一遍。'],
  3:['把话说死，明天可就没退路了。要是真有把握，你敢把验人顺序也报出来吗？','五号替一号说话，连理由都懒得换。你们不觉得奇怪吗？','别让他们看出破绽。'],
  4:['六号走前只提了一个人。那个急着把话题带走的人，你在躲什么？','别急着下结论。','还有一瓶毒。'],
  5:['先别急着站队。把每个人说过的话记下来，明天总有人得改口。','我只问一句。','他改口太快了。'],
  7:['我没有身份可以拍，只能从发言找破绽。六号昨晚还在，今天已经听不到他了。','我相信三号，五号的逻辑里有个漏洞。','别看我，看他。']
}
const plans = [
  null,
  {3:['六号一直盯着我。今晚，让他闭嘴。','明天你先开口，把我放在怀疑名单里。'],
   7:['六号可以。一号要是跳预言家，我替你挡。','好。天亮以后，你我各走一边。']},
  {3:['一号恐怕已经验到我了。今晚就刀他。','他要是被救了，我就咬死五号跟他串供。'],
   7:['四号像女巫。先逼他把解药交出来。','我会保你。只要二号犹豫，我们就有机会。']},
  {7:['三号走了。四号那瓶毒还在。','天亮之前，我得先带走他。']}
]
const pk = {3:'五号在说谎。',5:'他怕的，从来不是我。'}
const shuffled = list => {
  const copy=[...list]
  for (let i=copy.length-1;i>0;i--) {
    const j=Math.floor(Math.random()*(i+1))
    ;[copy[i],copy[j]]=[copy[j],copy[i]]
  }
  return copy
}
// 显示组局预览前随机编排，开局时保留所见席次，底牌另行独立洗牌。
export function arrange(config) {
  const seats=shuffled(config.seats).map((seat,i)=>({...seat,id:i+1}))
  return {...config,seats}
}
const firstOf = list => shuffled(list)[0]
const roleMap = list => Object.fromEntries(list.map((r,i)=>[i+1,r]))
const fixed = {
  red:['狼人','平民','预言家','平民','平民'],
  clash:['预言家','平民','狼人','女巫','平民','平民','狼人','守卫'],
  classic:['预言家','平民','狼人','女巫','平民','平民','狼人'],
  extra:['预言家','平民','狼人','女巫','平民','猎人','狼人','狼人','平民'],
  guard:['预言家','平民','狼人','女巫','平民','平民','狼人','守卫']
}

fixed.tear=fixed.extra

function story(kind,id,s,options,mode) {
  const {day,alive}=s
  const pick = target=>options.find(c=>c.target===target) || options[0]
  const say = text=>({action:'发言',text})
  if (kind==='plot' && mode==='classic') return say(plans[day][id][s.round-1])
  if (kind==='plot') return say(s.round===1
    ? (id===s.queue[0]?'今晚别分票，先动那个话最少的。':'我同意，明天我会站在你对面。')
    : (id===s.queue[0]?'刀口定了。天亮后，别替我解释。':'明白。只要他开口，我就跟票。'))
  if (mode==='classic') {
    const cue=day===2 && ((kind==='speak' && [4,5].includes(id)) || (kind==='pk' && id===3)) && audio[id]
    if (cue) return say((kind==='pk'?pk[id]:'')+cue[1].map(x=>x[1]).join(''))
    if (kind==='speak') return say(lines[id][day-1])
    if (kind==='pk') return say(pk[id])
    if (kind==='last') return say(id===6?'记住三号。他说过，天亮以后不会再有人怀疑他。':'七号，你不用再替我说话了。')
    if (kind==='vote') return pick(day===1?0:({1:3,2:5,3:5,4:3,5:3,7:5})[id])
    if (kind==='revote') return pick(id===7?5:3)
    if (kind==='knife') return pick([0,6,1,4][day])
    if (kind==='check') return pick([0,5,3,7][day])
    if (kind==='medicine') return pick([0,0,1,7][day])
  }
  if (mode==='red') {
    if (kind==='knife') return pick(alive.find(x=>x!==1))
    if (kind==='vote') return pick(alive.at(-1))
  }
  if (mode==='clash' && day===1 && ['knife','guard','medicine'].includes(kind)) return pick(6)
  if (mode==='draw') return options[0]
  if ((mode==='extra'||mode==='tear') && day===1) {
    if (kind==='knife') return pick(6)
    if (kind==='medicine') return pick(9)
    if (kind==='shot') return pick(8)
    if (kind==='vote') return pick(id===1?2:1)
  }
  if (kind==='run') return [1,2,5].includes(id)?options[1]:options[0]
  if (kind==='stay') return id===5?options[0]:options[1]
  if (kind==='elect') return options[1]
  if (kind==='transfer') return mode==='tear'?options[0]:pick(4)
  if (kind==='invite') return pick(id===alive[0]?alive[1]:id===alive[1]?alive[0]:0)
  if (mode==='custom' && (kind==='speak' || kind==='pk')) {
    const other=alive.filter(x=>x!==id)
    const to=other[(id+day)%other.length]+'号'
    if (kind==='pk') return say('我接受质疑。'+to+'，你把昨天的发言和今天的票型放在一起，再想想这一票。')
    return say([
      '我怀疑'+to+'。刚才说要看票型，怎么还没等大家说完就有了结论？',
      '我先保'+to+'。愿意把判断依据说清楚，比只报一个座号有用。',
      '我想问'+to+'，如果你怀疑的人今天没出局，明天会怎样验证他的说法？',
      '我相信'+to+'。这一轮先把支持和反对的理由记下来，明天再核对。',
      '我对'+to+'有疑问。先别急着替别人解释，我更想听你自己的判断。'
    ][(id+day)%5])
  }
  if (kind==='campaign') return say('让票型说话。如果我拿到警徽，我会把今天每一票的理由记清楚。')
  if (kind==='last') return say('我先走了。别忘了查一查，谁在最后一刻换了票。')
  if (kind==='focus') return say(id===alive[0]?'你为什么改口？':'因为我听完了所有人的发言。')
  if (isSpeech(kind)) return say(['这张票，我想留给说法前后矛盾的人。','昨晚风很大。谁能解释一下刚才的沉默？','别把猜测当证据。让我听听下一位怎么说。'][id%3])
  if (kind==='knife') return pick(alive.find(x=>!s.queue.includes(x)))
  if (mode==='custom' && kind==='medicine' && !s.heal) return options.at(-1)
  if (kind==='medicine') return options.find(c=>c.action==='救') || options[0]
  if (kind==='vote') return pick(alive[day%alive.length])
  return options[1] || options[0]
}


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

function annotate(mode,kind,id,s,role) {
  const clip=mode==='classic' && s.day===2 &&
    ((kind==='pk' && id===3) || (kind==='speak' && [4,5].includes(id))) && audio[id]
  const presentation=clip?{audio:'assets/audio/demo-'+clip[0]+'.wav',cues:clip[1],still:kind==='pk'?pk[id]:undefined}:{}
  const quote=mode==='classic'?(kind==='pk' && id===3?'他全说中了。':lines[id]?.[2]):
    role==='狼人'?'别让他看穿。':'我在等他改口。'
  if (mode==='classic') {
    const links=kind==='pk'?[[id===3?5:3]]:
      kind==='speak' && s.day===2?({1:[[3]],2:[[7,'gold',0,0,2.1],[7,'red',0,2.1]],3:[[5]],4:[[1,'gold',3]],5:[[2,'red',0],[2,'red',1],[2,'red',2]],7:[[3,'gold'],[5]]})[id]:
      kind==='last' && id===6?[[3]]:[]
    presentation.links=links.map(([to,tone='red',cue=0,start,until])=>({from:id,to,tone,cue,start,until}))
    if (kind==='pk' && id===3) presentation.links=[{from:3,to:5,tone:'red',cue:-1},{from:3,to:1,tone:'red',cue:1}]
  }
  return {presentation,observer:{quote:quote || '记住这一票。',wolf:role==='狼人'}}
}

export const examples = {
  red:preset(5),clash:preset(8),tear:{...preset(9),sheriff:true},
  classic:preset(), extra:{...preset(9),sheriff:true,focus:true}, guard:preset(8), draw:preset(5), full:preset(12)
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
    return match(config,{deal:this.deal,human,joinAt,preview:['full','custom'].includes(this.mode),
      decide:(...args)=>story(...args,this.mode),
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
  ['十二席满员阵列','full',f=>f.phase==='ready'],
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
