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
  1:['五号我先保。三号，你问验人顺序，是怕今晚轮到你？','我验了三号。查杀。','三号在替谁挡刀？'],
  2:['七号开口就踩三号，我想看他真敢不敢投。','七号可以保。等等，昨天他踩三号，最后也弃票了。','我得再听一遍。'],
  3:['都盯着我干什么？预言家敢把今晚要验谁说出来吗？','五号替一号说话，连理由都懒得换。你们不觉得奇怪吗？','别让他们看出破绽。'],
  4:['六号走前只点了三号。七号，你怎么接得这么快？','别急着下结论。','还有一瓶毒。'],
  5:['先别急着站队。把每个人说过的话记下来，明天总有人得改口。','我只问一句。','他改口太快了。'],
  7:['六号把三号留给我们。那就从三号开始查。','我相信三号，五号的逻辑里有个漏洞。','别看我，看他。']
}
const plans = [
  null,
  {3:['今晚刀六号。你要不要跟我分开站？','明天你先开口，把我放在怀疑名单里。'],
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

// 只写各席在该次发言前听得到的线索。台词中的谎言不改动验人或票箱。
const debates={
  red:[
    {1:'我跳预言家，5号查杀。谁要捞他，先报身份。',3:'预言家在这里。4号金水，我想听五号自己说。',
      4:'两个人都跳，我偏信先开口的。归票5号。',5:'四号，你拿了三号的金水，却帮一号推我？'},
    {4:'三号倒了。昨天他给我金水，我却替狼投了票。',1:'你说三号是真预言家，那你昨天为什么不信他？'}
  ],
  split:[
    {1:'我是预言家，4号金水。今天别逼猎人亮枪。',3:'我保4号。要是有人跟一号对跳，我再交票。',
      4:'三号，跟着预言家认我，猜错了也轮不到你担责。',5:'没人对跳？我等一晚，看一号还报不报得出验人。',
      6:'五号把话说满了。要是一号倒了，你准备推谁？'},
    {3:'六号带走五号，剩下那匹狼会不会就藏在金水里？',1:'昨晚验了3号查杀。你怎么又不认四号了？',
      4:'昨天说保我，今天又踩我。归票3号。'}
  ],
  clash:[
    {1:'预言家，3号查杀。六号的死先别猜。',2:'我想问3号，你要拍身份，还是认这张查杀？',
      3:'我才是预言家，6号金水。有人专挑死人做文章。',4:'我昨晚救了六号。三号，你怎么偏偏验到他？',
      5:'三号拿死人当证人，谁能替他对账？',7:'我怀疑3号。拿一个没人能问的金水，太省事了。',
      8:'昨夜我守了六号。四号若真救过他，恐怕是我害了他。'},
    {2:'七号敢踩三号，我先认好。五号跟得太顺了。',1:'4号金水。守救撞在一起，确实能解释首夜。',
      8:'首夜我守了六号，四号说自己也救了六号。昨晚不能连守，我换到了一号。今天虽然平安，我可没说一定守中了。别拿这个替任何人作保。',
      7:'五号，你昨天只跟了一句。今天打算跟谁？',5:'我跟票？七号明明排在我后面，你们听反了。',
      4:'我想把毒留到今晚。白天这一票，我还是投五号。'}
  ],
  extra:[
    {1:'预言家，2号金水。我想验昨晚那一枪没碰到的人。',2:'拿到金水我也要问，警上怎么不肯先报？',
      3:'我怀疑1号。他等警徽到手才肯认二号。',4:'一号，你给对手发金水，是想堵住他的嘴吗？',
      5:'我把警徽投给你，可你只报了一个最安全的金水。',7:'二号连金水都不接，这票我跟二号。'},
    {2:'昨夜平安。昨天最先接我话推一号的是三号。',7:'我怀疑3号。昨天一号越解释，他倒越高兴。',
      5:'三号，你投一号当警长，又第一个跟二号翻脸。',4:'徽在我手上。我想听三号把前后两票串起来。',
      3:'五号也选了一号又放逐一号，怎么只查我？'}
  ],
  tear:[
    {1:'我验到3号查杀。今天谁替他解围，明晚我验谁。',2:'一号先别急着圈狼，万一有人敢拍女巫呢？',
      3:'我没身份。要是昨晚有人救过我，求你说一句。',4:'我救的就是三号。难道狼队敢拿自己人赌解药？',
      5:'三号敢当众问药，我信他没见过刀。',6:'三号赌的是女巫开口。一号，你敢赌我有枪吗？',
      7:'女巫都出来了。我保3号，归票1号。',8:'我信七号的判断。第一夜就自刀，图什么？',
      9:'一号要我在银水和查杀之间选，我选银水。',10:'我没守三号。至少四号说救人，时间对得上。'},
    {2:'三号和六号一起倒，六号还开了枪。七号，你说呢？',10:'第一夜我守四号。她要是狼，怎么敢认这瓶药？',
      9:'七号昨天第一个拿银水担保，我也上了当。',7:'八号跟我站边，我就得替他的底牌负责？',
      5:'八号接你那句“图什么”，连犹豫都没有。',4:'我把毒给了三号。今天不再拿银水保人，归票7号。'}
  ],
  full:[
    {1:'3号查杀。我想看看七号敢不敢先亮态度。',2:'我相信1号。三号，别等别人替你挑身份。',
      3:'我跳预言家，5号查杀。一号怎么绕开五号问七号？',4:'我先藏着昨晚的事。三号回答，为什么验五号？',
      5:'我退水投给一号，马上就成了你的查杀？',6:'我怀疑3号。真有查杀，怎么不来抢警徽？',
      7:'五号退得太快。我怀疑5号，先听他解释。',8:'我保3号。敢给退水的人查杀，说明他没想拉票。',
      9:'五号，你那一票到底是投预言家，还是投警徽？',10:'三号等一号亮完底牌才跳，今天我不信3号。',
      11:'七号说得对。五号，你退水是不是为了冲票？',12:'查杀撞查杀。首票我弃，等看谁舍得救谁。'},
    {2:'昨天八号保三号，复票却改了。哪句话打动了你？',1:'昨夜8号查杀。昨天我票挂七号，就想看谁救三号。',
      12:'五票推五号，复票又集体转身。我先问8号。',10:'十一号已经吃枪了。八号，解释你们的同票。',
      9:'我也改票了。五号问三号为何不上警，我答不上来。',8:'九号能被说服，凭什么我就只能是倒钩？',
      7:'我也改了，可我没说过要保三号。归票8号。',5:'七号，你没说保三号，票可是一点没少给我。',
      4:'先清八号。七号那张票，我记到今晚。'}
  ]
}

const farewells={
  red:{2:'孤狼最怕被验。今天若有人抢跳，听他先推谁。',5:'四号，明早你会明白，那张金水是真的。'},
  split:{2:'别急着让猎人出来，留给狼队猜。',3:'五号，到头来还是你那一刀要了我的命。'},
  clash:{6:'我没身份。别为了一个平民，逼两张神牌现身。',3:'我走了。刚才踩我最狠的那位，恭喜你。',5:'七号跟在我后面踩人，倒把我说成了跟票的。'},
  extra:{6:'听完九号的遗言，我再决定这枪给谁。',9:'我跟六号一起倒下，别把两条命都算在狼头上。',
    1:'二号，我验到的确实是好人。四号，替我查清这两票。',3:'你们送我走也好。七号，明早别忘了这场对质。'},
  tear:{1:'一瓶解药换一枚警徽。三号，你赌赢了。',7:'那晚我只算了解药，没算到四号会回头。'},
  full:{3:'一号，你报我的查杀，首票却投七号。记住这张票。',8:'七号，你说自己没保三号。好，这句话我记下了。'}
}

function dialogue(mode,kind,id,s,plan) {
  const {day,queue,round}=s
  const knife=typeof plan.knife==='object'?plan.knife[id]:plan.knife
  if (kind==='plot') {
    if (mode==='split') return (day===1?
      {3:['我选二号，先躲开猎人。','你想碰六号？我宁可把枪留到明天。'],5:['我想刀六号，趁他还没听过发言。','早晚得碰这杆枪。我不改。']}:
      {3:['四号拿了金水，今晚就动他。','六号昨天盯过你，别把枪递给他。'],5:['我还选六号。昨天轮到你，这次听我的。','他越是点我，越像在虚张声势。']})[id][round-1]
    if (mode==='tear' && day===1) return ({3:['刀我，赌一瓶解药。','天亮我只求救，绝不先认银水。'],
      7:['三号若能活，我替他坐实好人。','要是女巫不接话，我就踩你。'],8:['万一女巫藏药呢？','那我跟七号，等药瓶自己露面。']})[id][round-1]
    if (mode==='red') return [['先送走二号，明天给五号发查杀。','我得抢在真预言家之前开口。'],
      ['三号给四号金水，今晚得走。','只要剩两票，白天谁也出不去。'],['只剩四号了。','这次用不着编验人了。']][day-1][round-1]
    if (queue.length===1) return round===1?'刀'+knife+'号。赌他手里没有解药。':'等到天亮，别给他们开口的机会。'
    const press=day===1?'我先试'+knife+'号。你们谁接预言家？':'今晚换到'+knife+'号。昨天的票别再投成一排。'
    return (round===1?[press,'真有人跳，我就先踩队友做身份。','别都跟刀口较劲。我留着白天接话。','我盯着退水的，找机会把票分出去。']:
      ['刀'+knife+'号。明天谁被验了谁自己辩。','行。谁先保我，我第一个咬谁。','我不接查杀，等他们先分票。','你们谈验人，我去问谁敢改票。'])[queue.indexOf(id)]
  }
  if (kind==='last') return farewells[mode][id]
  if (kind==='campaign') return ({1:'给我警徽。等到常规发言，我头一个交验人。',2:'我问一句，验人为什么要等拿到徽才肯交？',5:'我准备退水。听清一号的承诺了，我要看他兑现。'})[id]
  if (kind==='focus') {
    if (mode==='extra') return ({1:'二号，你怀疑我，为什么还肯接金水？',2:'我只信自己的身份。你给我金水又不用付代价。',
      5:'我说过为什么退水。三号，你为什么翻票？',3:'你能反悔，我就不能听完二号再改主意？'})[id]
    return ({3:'五号，你退水那一刻，就认准一号了？',5:'对。倒是你，手握查杀，为什么连警都不上？',
      1:'八号，昨天你保三号，今天还认他是预言家吗？',8:'不认了。否则我复票为什么投他？'})[id]
  }
  if (kind==='pk' && mode==='red') return id===1?'我们只剩两个人。你投我，我也只能投你。':'台下没有选民。今晚，我恐怕等不到天亮了。'
  if (kind==='pk') return id===3?'一号那一票半投给了七号。他连自己的查杀都不信。':'三号到现在还没说，手握查杀为什么不上警。'
  if (mode!=='draw') return debates[mode][day-1][id]
  const points=day===1?[
      '我验了二号，金水。今天先别急着推人。','平安夜能有好几种解释，我不会凭空认定有人被救。','先走一圈听听。我想给守卫再留一次机会。',
      '药还在我手里。其他的，明天再说。','四号肯报余药却不说刀口，我愿意等一轮。','谁也没有证据的话，我愿意多等一轮。',
      '听见平安夜就跳身份，太冒险了。','我想问7号，你怕谁的身份暴露？这票我先留着。','一轮不出人，明天还有机会核对。',
      '我不报昨晚守的号码。明天我会换人。','那就留一轮。明天如果还没人出局，我们就得考虑和局了。'
    ]:[
      '四号也是金水。连着两夜都没有查杀。','今天再弃票就是和局，大家想清楚。','我怀疑8号。可两轮没人倒，我不想先动手。',
      '昨晚我没用药。我只能说这么多。','两晚平安，我相信守卫有自己的判断。','我不会为了打破平局随便举票。',
      '二号的提醒我听见了，我接受和局。','我也弃票。平安日对我们未必是坏事。','现在谁开第一票，谁就可能独自决定生死。',
      '两晚我守了不同的人，其他的我也无法确认。','没有人提出新的证据。最后这一票，我也放下。'
    ]
  return points[id-1]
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
    if (kind==='last') return say(id===6?'我点三号。先看谁急着跟我一起踩他。':'七号，你不用再替我说话了。')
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

function thought(mode,kind,id,s,role) {
  if (mode==='classic') {
    if (kind==='pk') return id===3?'他全说中了。':'他连自己的票都没解释。'
    if (kind==='last') return id===6?'会有人顺着我踩他吗？':'七号，别再保我。'
    if (s.day===1) return ({1:'五号是好人，先藏一夜。',2:'七号会真投吗？',3:'他怎么偏偏点我？',
      4:'解药还在。忍住。',5:'先记下七号。',7:'先踩队友，留条退路。'})[id]
    return lines[id][2]
  }
  if (kind==='last') return role==='狼人'?'最后再搅一次票。':s.badge===id?'徽还能托给谁？':'只够留下一条线索了。'
  if (kind==='campaign') return role==='预言家'?'得把半票握在手里。':id===5?'退水才能投票。':'看谁敢接我的话。'
  if (kind==='pk') return role==='狼人'?'再拖成平票就好。':'只剩台下的票了。'
  if (kind==='focus') return role==='狼人'?'让他忙着自证。':'这次听他怎么圆。'
  if (mode==='tear' && id===3) return '药是骗到了。还差她一句话。'
  if (mode==='full' && id===7) return s.day===1?'把五号推上台。':'八号得卖了。'
  if (mode==='clash' && id===7) return s.day===1?'踩掉队友，换他们信我。':'再出一个民就够了。'
  if (mode==='red' && id===1) return s.day===1?'抢在真预言家前面。':'他终于听懂了。'
  if (mode==='draw' && role==='狼人') return ['这轮还敢赌吗？','宁可和，也别让我先走。','偷一轮算一轮。'][(id+s.day)%3]
  if (role==='预言家') {
    const check=s.checks.at(-1)
    return check?.result==='查杀'?'看谁肯捞'+check.target+'号。':'有金水，缺一张查杀。'
  }
  if (role==='守卫') return s.guard?'守过'+s.guard+'号，没法再守了。':'下一晚能守谁？'
  if (role==='女巫') return s.poison?s.heal?'两瓶都在，别急。':'毒还在，不能露底。':s.heal?'还好，解药没动。':'两手空了，只能靠票。'
  const linesByRole=role==='狼人'?['把他的疑心引开。','这票得和队友分开。','等他自己说漏嘴。','他已经开始信我了。']:
    role==='猎人'?['这一枪该留给谁？','别让他们看出我有枪。']:
    ['他在替谁铺路？','这句我得记下来。','有人比我更怕平票。','我也可能站错边了。','先看谁肯第一个投。']
  return linesByRole[(s.day+id)%linesByRole.length]
}

export function annotate(mode,kind,id,s,role) {
  const clip=mode==='classic' && s.day===2 &&
    ((kind==='pk' && id===3) || (kind==='speak' && [4,5].includes(id))) && audio[id]
  const presentation=clip?{audio:'assets/audio/demo-'+clip[0]+'.wav',cues:clip[1],still:kind==='pk'?pk[id]:undefined}:{}
  const quote=thought(mode,kind,id,s,role)
  if (mode==='classic') {
    const links=kind==='pk'?[[id===3?5:3]]:
      kind==='speak' && s.day===2?({1:[[3]],2:[[7,'gold',0,0,2.1],[7,'red',0,2.1]],3:[[5]],4:[[1,'gold',3]],5:[[2,'red',0],[2,'red',1],[2,'red',2]],7:[[3,'gold'],[5]]})[id]:
      kind==='last' && id===6?[[3]]:[]
    presentation.links=links.map(([to,tone='red',cue=0,start,until])=>({from:id,to,tone,cue,start,until}))
    if (kind==='pk' && id===3) presentation.links=[{from:3,to:5,tone:'red',cue:-1},{from:3,to:1,tone:'red',cue:1}]
  }
  return {presentation,observer:{quote}}
}

