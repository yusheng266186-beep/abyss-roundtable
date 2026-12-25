// 剧本只给定发牌与选择。所有阶段、公告、死亡与胜负都由 match 生成。
import {preset,isSpeech} from './protocol.js'

export const simulations=[
  ['red','孤狼误推'],['split','分刀与反击'],['classic','经典原声'],['clash','同守同救'],
  ['extra','警徽交接'],['tear','自刀与撕徽'],['draw','两轮平安'],['full','四狼对决']
]
export const examples=Object.fromEntries(simulations.map(([mode],i)=>[mode,{
  ...preset(i+5),sheriff:['extra','tear','full'].includes(mode),focus:['extra','full'].includes(mode)
}]))
examples.guard=preset(8)

const large=['预言家','平民','狼人','女巫','平民','猎人','狼人','狼人','平民','守卫']
export const fixed={
  red:['狼人','平民','预言家','平民','平民'],
  split:['预言家','平民','狼人','平民','狼人','猎人'],
  classic:['预言家','平民','狼人','女巫','平民','平民','狼人'],
  clash:['预言家','平民','狼人','女巫','平民','平民','狼人','守卫'],
  extra:large.slice(0,9),tear:large,draw:[...large,'平民'],full:[...large,'狼人','平民']
}
fixed.guard=fixed.clash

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

// 每行是一夜及次日。未指定的选票为弃票，药瓶须明确给出动作。
const rounds={
  red:[
    {knife:2,check:4,vote:5},
    {knife:3,vote:4},
    {knife:4}
  ],
  split:[
    {knife:{3:2,5:6},check:4},
    {knife:{3:4,5:6},check:3,shot:5,vote:3}
  ],
  clash:[
    {knife:6,guard:6,medicine:['救',6],check:3,vote:3},
    {knife:1,guard:1,check:4,vote:5},
    {knife:2,guard:4,check:7}
  ],
  extra:[
    {knife:6,medicine:['毒',9],shot:8,check:2,vote:1,invite:[1,2]},
    {knife:2,medicine:['救',2],check:7,vote:3,invite:[3,5]},
    {knife:4,vote:7}
  ],
  tear:[
    {knife:3,guard:4,medicine:['救',3],check:3,vote:1},
    {knife:6,guard:2,medicine:['毒',3],shot:8,vote:7}
  ],
  draw:[
    {knife:9,guard:9,check:2},
    {knife:5,guard:5,check:4}
  ],
  full:[
    {knife:9,guard:1,medicine:['救',9],check:3,invite:[3,5],
      vote:{1:7,2:3,3:5,4:3,5:3,6:3,7:5,8:5,9:5,10:3,11:5},revote:3},
    {knife:6,guard:4,check:8,shot:11,vote:8,invite:[1,8]},
    {knife:1,guard:1,check:7,medicine:['毒',7]}
  ]
}

function dialogue(mode,kind,id,s,plan) {
  const {day,queue,round}=s
  const vote=typeof plan.vote==='object'?plan.vote[id]:plan.vote
  const knife=typeof plan.knife==='object'?plan.knife[id]:plan.knife
  if (kind==='plot') {
    if (mode==='split') return round===1?'我主张刀'+knife+'号，别再等了。':'我坚持原票。平票按队序裁决，定刀的人排去队尾。'
    if (mode==='tear' && day===1) return round===1?'今晚自刀三号，赌女巫会救。':'明天别急着认银水，先听预言家报验人。'
    if (queue.length===1) return round===1?'只剩我了。今晚先动'+knife+'号。':'刀口不改，天亮后从票型找突破。'
    return (round===1?['先刀'+knife+'号，试探一下守卫和女巫的选择。','同意。天亮我先听验人，再决定站边。','我去质疑警上的发言，别让预言家轻易归票。','明天我会质疑你，别急着解释。']:
      ['刀口就定'+knife+'号。白天各自找理由。','我跟刀。明天咱们分开站边。','我会盯着警上的退水，找机会改票。','我去接对质，替你们争取一轮。'])[queue.indexOf(id)]
  }
  if (kind==='last') {
    if (id===6 && s.config.gods.includes('猎人')) return '我会用这一枪留下判断。明天请你们接着查我的票线。'
    if (id===1 && s.badge===1) return mode==='tear'?'这枚警徽我不放心交给任何人。':'四号，接下来请替我把票型理清。'
    return '我先离场。请把今天的归票和明天的发言放在一起看。'
  }
  if (kind==='campaign') return ({1:'我会把验人顺序和理由交给大家，请给我这枚警徽。',2:'谁先认下好人，谁就得负责解释。警徽给我，我会追问到底。',5:'我来听两边的说法。等他们讲完，我退水投票。'})[id]
  if (kind==='focus') return id===plan.invite[0]?'你能解释一下，为什么要先给自己留改票的余地？':'因为我还在等你回答。你敢把明天的验人顺序也说出来吗？'
  if (kind==='pk' && mode==='red') return id===1?'我们只剩两个人。你投我，我也只能投你。':'台下没有选民。今晚，我恐怕等不到天亮了。'
  if (kind==='pk') return id===3?'五号跟着一号投我，却一直没有自己的判断。':'我相信一号的查验。刚才犹豫的几位，请把复票给三号。'
  if (mode==='draw') {
    const points=day===1?[
      '我验了二号，金水。今天先别急着推人。','平安夜能有好几种解释，我不会凭空认定有人被救。','先走一圈听听。我想给守卫再留一次机会。',
      '药还在我手里。其他的，明天再说。','我更想听后置位的判断，今天先弃票。','谁也没有证据的话，我愿意多等一轮。',
      '听见平安夜就跳身份，太冒险了。','我同意暂时不投，先别给狼队指路。','一轮不出人，明天还有机会核对。',
      '我不报昨晚守的号码。明天我会换人。','那就留一轮。明天如果还没人出局，我们就得考虑和局了。'
    ]:[
      '四号也是金水。连着两夜都没有查杀。','今天再弃票就是和局，大家想清楚。','我没找到足够的理由把人送走。',
      '昨晚我没用药。我只能说这么多。','两晚平安，我相信守卫有自己的判断。','我不会为了打破平局随便举票。',
      '二号的提醒我听见了，我接受和局。','我也弃票。平安日对我们未必是坏事。','今晚不会再有下一轮了，谁还有新的线索？',
      '两晚我守了不同的人，其他的我也无法确认。','没有人提出新的证据。最后这一票，我也放下。'
    ]
    return points[id-1]
  }
  if (s.checks.at(-1)?.id===id) {
    const {target,result}=s.checks.at(-1)
    return '我是预言家，昨夜验了'+target+'号，'+result+'。'+(result==='查杀'?'今天请把票给他。':'这一轮先听他的判断。')
  }
  if (mode==='split' && day===1) return ({3:'四号是金水，那就让他来听票吧。',4:'我想等一轮。明天如果有查杀，我一定投票。',5:'第一天只听到一份金水，今天我弃票。',6:'谁急着把票推给预言家，我这杆枪就先盯着谁。'})[id]
  if (mode==='tear' && id===4) return day===1?'三号是我救下的银水。预言家却报他查杀，难道是自刀？':'昨夜的毒已经用掉。别再用银水替人担保了。'
  if (mode==='clash' && id===8) return day===1?'昨夜我守了六号。若女巫也救了他，那就只有一种解释。':'第一夜我守了六号。女巫也救了他，所以我们还是失去了他。昨夜不能连守，我改守了一号。今天这一票要特别谨慎，平民已经不多了。'
  if (!vote || vote===id) return '我不接受这轮归票。把我推出去，明天谁来解释今天的分歧？'
  return ['我怀疑'+vote+'号，他把推测说得太肯定了。','我想问'+vote+'号，你愿意为刚才的判断负责吗？','我准备投给'+vote+'号。改票之前，我想听他解释。'][id%3]
}

export function story(kind,id,s,options,mode) {
  const {day,alive}=s
  const pick = target=>options.find(c=>c.target===target) || options[0]
  const say = text=>({action:'发言',text})
  if (kind==='plot' && mode==='classic') return say(plans[day][id][s.round-1])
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

  // 守卫私屏高光允许真人改变进程，其他席沿用合法的常规行动。
  if (mode==='guard') {
    if (kind==='knife') return pick(alive.find(x=>!s.queue.includes(x)))
    if (kind==='medicine') return options.find(c=>c.action==='救') || options[0]
    if (kind==='vote') return pick(alive[day%alive.length])
    return options[0]
  }
  const plan=rounds[mode][day-1]
  if (isSpeech(kind)) return say(dialogue(mode,kind,id,s,plan))
  if (kind==='run') return options[Number([1,2,5].includes(id))]
  if (kind==='stay') return options[Number(id!==5)]
  if (kind==='elect') return pick(1)
  if (kind==='transfer') return mode==='tear'?options[0]:pick(4)
  if (kind==='invite') return pick(plan.invite?.includes(id)?plan.invite.find(x=>x!==id):0)
  if (kind==='medicine') return plan.medicine?options.find(c=>c.action===plan.medicine[0] && c.target===plan.medicine[1]):options[0]
  const action=plan[kind]
  if (kind==='vote' && action===id) return pick(alive.find(x=>x!==id))
  return pick(typeof action==='object'?action[id]:action)
}

export function annotate(mode,kind,id,s,role) {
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
  return {presentation,observer:{quote:quote || '记住这一票。'}}
}

