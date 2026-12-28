import {GODS,stripVoiceTags} from './protocol.js'

export const RATING_VERSION = 3
export const RATING_V3_SINCE = Date.parse('2026-12-28T13:00:00Z')

// 保留已封存的 v2/v3 归档评分；无版本号且早于 v3 启用前的历史录像按 v2 还原，防止已发布十局合集榜单漂移。
export function currentRatings(view,{createdAt}={}) {
  const ratings=view?.finale?.ratings
  const ver=ratings?.version
  if (Number.isInteger(ver) && ver>=2 && ver<=RATING_VERSION) return ratings
  const stamp=createdAt ?? view?.createdAt
  if (ver==null && typeof stamp==='string' && Date.parse(stamp)<RATING_V3_SINCE) return rateMatch(view,2)
  return rateMatch(view)
}

// 旧快照只认裁判的逐夜记录。各狼的个人刀票不能代替最终刀口，未知结果不推定为平安。
export function nightRecords(view) {
  if (view.finale?.nights) return view.finale.nights
  const nights=[]
  for (const line of view.recap || []) {
    const day=line.match(/(\d+)\s*夜/)
    if (!day) {
      if (/夜|落刀|空刀|守护|查验|用药/.test(line)) nights.push({legacy:line,deaths:[]})
      continue
    }
    const target=re=>Number(line.match(re)?.[1]) || undefined
    const check=line.match(/(?:^|号|\s)验\s*(\d+)\s*号[，,·\s]*(狼人|好人|查杀|金水)/)
    const deaths=Array.from(line.matchAll(/(\d+)\s*号\s*(奶穿死|刀死|毒死)/g),m=>({id:+m[1],cause:m[2]}))
    const knife=target(/刀落\s*(\d+)\s*号/)
    nights.push({day:+day[1],knife,guard:target(/守\s*(\d+)\s*号/),save:target(/救\s*(\d+)\s*号/),
      poison:target(/毒\s*(\d+)\s*号/),deaths,check:check && {target:+check[1],result:/狼人|查杀/.test(check[2])?'查杀':'金水'},
      legacy:(!knife && !line.includes('空刀')) || (!deaths.length && !line.includes('平安夜'))?line:null})
  }
  return nights
}

// 必须有完整结算，且刀口确实活过当夜。自刀、同守同救和中毒均不计救人。
export function protectedGood(n,roles,action) {
  const id=n.knife
  return !!id && n[action]===id && roles[id] && roles[id]!=='狼人' && !n.legacy &&
    n.guard!==n.save && n.poison!==id && n.deaths?.every(d=>d.id!==id)
}

// 狼人自刀且成功骗出女巫解药活过当夜（未奶穿、未中毒、未出局）。
export function trickedHeal(n,roles,id) {
  return !!id && n.knife===id && n.save===id && roles[id]==='狼人' && !n.legacy &&
    n.guard!==n.save && n.poison!==id && n.deaths?.every(d=>d.id!==id)
}

// 去掉警长额外的半票，原先的领先者会改变或从独占变为并列。
export function pivotalVote(b) {
  const v=b?.votes.find(v=>v.weight===1.5)
  if (v && b.leaders?.includes(v.target) && Object.keys(b.totals).some(id=>
    +id!==v.target && b.totals[id]>=b.totals[v.target]-.5)) return v
}

function skillPoints(id,role,{roles,history=[],alive=[]},nights,note,version=RATING_VERSION) {
  let points=0
  const wolf=target=>roles[target]==='狼人'
  const v3=version>=3
  if (role==='猎人') {
    const target=history.find(h=>h.shot?.[0]===id)?.shot[1]
    if (!roles[target]) return 0
    note(wolf(target)?'一枪带狼':'误射好人','开枪带走了'+target+'号'+roles[target])
    return wolf(target)?13:-10
  }
  if (role==='预言家') {
    // 同一席重复查验没有增加新信息。
    const out=new Set(),wolves=new Set(),good=new Set()
    for (const {check} of nights) {
      if (!check || check.id && check.id!==id || !roles[check.target]) continue
      const target=check.target
      if (!wolf(target)) good.add(target)
      else if (alive.includes(target)) wolves.add(target)
      else out.add(target)
    }
    const describe=(group,camp)=>group.size===1?'查出'+[...group][0]+'号是'+camp:'查出'+group.size+'名'+camp
    if (out.size) note('查杀出局',describe(out,'狼人')+'且已出局')
    if (wolves.size) note('查出狼人',describe(wolves,'狼人'))
    if (good.size) note('验明好人',describe(good,'好人'))
    return 10*out.size+7*wolves.size+3*good.size
  }
  for (const n of nights) {
    const {save,poison,guard}=n
    if (v3 && role==='狼人' && trickedHeal(n,roles,id)) {
      points+=8
      note('自刀骗药','自刀骗出女巫解药并安然活过当夜')
    }
    if (role==='女巫') {
      if (n.day>=1 && protectedGood(n,roles,'save')) {
        const isGod=GODS.includes(roles[save])
        points+=v3?(n.day===1?(isGod?6:2):12):(n.day===1?6:10)
        note(n.day===1?(v3 && isGod?'首夜救神':'首夜救人'):'妙手回春',
          '用解药救下了'+(save===id?'自己':save+'号'+roles[save]))
      }
      if (roles[poison] && n.deaths?.some(d=>d.id===poison && d.cause==='毒死')) {
        points+=wolf(poison)?12:-10
        note(wolf(poison)?'毒中狼人':'误毒好人','用毒药带走了'+poison+'号'+roles[poison])
      }
    }
    if (role==='守卫' && protectedGood(n,roles,'guard')) {
      points+=v3 && n.day===1?16:12
      note(v3 && n.day===1?'首夜神守':'守护成功','挡下了狼队对'+(guard===id?'自己':guard+'号')+'的袭击')
    }
  }
  return points
}

function votePoints(id,role,{roles,history=[]},nights,exiles,note,version=RATING_VERSION) {
  const wolf=role==='狼人',v3=version>=3
  let points=0,hits=0,misses=0,avoided=0,passes=0,highlight=false
  // 黎明出局和放逐后的枪决都不能算作潜伏过了这一天。复票不另算一天。
  const exit=wolf && (history.find(h=>h.gone?.includes(id) || h.shot?.[1]===id)?.day ??
    nights.find(n=>n.deaths?.some(d=>d.id===id))?.day ?? Infinity)
  let escaped=0,hidden=0
  for (const {ballot:b,day,title,speaker,line} of history) {
    if (!speaker) {
      if ((v3 || wolf || role==='预言家') && +line?.match(/^(\d+)\s*号当选/)?.[1]===id) {
        points+=wolf?6:3
        note(wolf?'悍跳夺徽':role==='预言家'?'警长带队':'带队夺徽','在竞选中当选警长')
      }
      const transfer=line?.match(/^(\d+)\s*号交徽给(\d+)\s*号[。.]?$/)
      if (transfer && +transfer[1]===id && roles[transfer[2]]) {
        const target=+transfer[2],same=(roles[target]==='狼人')===wolf
        points+=same?(role==='预言家'?5:4):-2
        note(same?'交徽同阵营':'交徽敌方','把警徽交给了'+target+'号'+roles[target])
      }
    }
    if (wolf && speaker===id && /对质/.test(title) && exiles.get(day)!==id) escaped++
    if (wolf && b?.kind==='vote' && day<exit) hidden++
    if (b?.kind!=='vote' && b?.kind!=='revote') continue
    const v=b.votes.find(v=>v.id===id)
    if (!v) continue
    const {target}=v
    if (wolf && b.votes.some(v=>v.target) && !b.votes.some(v=>v.target===id)) avoided++
    if (!target) { passes++; continue }
    if (!roles[target]) continue
    if ((roles[target]==='狼人')===wolf) {
      misses++
      if (!wolf) points-=GODS.includes(roles[target])?3:2
      continue
    }
    hits++
    points+=wolf?3:5
    if (!wolf && b.kind==='revote' && b.changes?.some(c=>c.id===id)) {
      points+=3
      highlight=true
      note('复票改投','复票改投了'+target+'号狼人')
    }
    if (!wolf && pivotalVote(b)===v) {
      points+=4
      highlight=true
      note('关键半票','多出的半票让'+target+'号'+roles[target]+'领先')
    }
    if (wolf && exiles.get(day)===target) {
      const god=GODS.includes(roles[target])
      points+=god?6:4
      highlight=true
      note(god?'抗推神职':'放逐好人','投给了随后被放逐的'+target+'号'+roles[target])
    }
  }
  if (escaped) note('对质脱身','参与对质后有'+escaped+'轮未被放逐')
  if (hidden) note('潜伏隐匿','在'+hidden+'轮放逐结束后仍在场')
  points+=Math.min(6,escaped*3)+Math.min(v3?4:6,hidden*2)
  const accurate=role==='平民' && hits>0 && !misses && !passes
  const steady=accurate && hits>=2
  if (accurate) points+=steady?5:2
  if (hits && (!highlight || hits>1)) {
    const count=misses || passes?hits+misses+passes+'次投票中有'+hits+'次':hits>1?hits+'次都':''
    note(wolf?'投向好人':steady?'连续投狼':'投中狼人','放逐时'+count+'投给了'+(wolf?'好人':'狼人'))
  } else if (!hits && misses) note(wolf?'投向狼队':'投向好人','放逐时有'+misses+'次投给了'+(wolf?'狼人':'好人'))
  if (avoided) note('避开选票','有'+avoided+'次放逐投票未收到选票')
  else if (!hits && !misses && passes) note('放逐弃票','放逐时弃票'+passes+'次')
  return points+Math.min(v3?3:4,avoided*2)
}

export const grade=score=>score>=90?'S':score>=82?'A+':score>=74?'A':score>=65?'B':'C'

export function rateMatch(view,version=RATING_VERSION) {
  if (!view?.result || !view.roles || !view.config?.seats?.length) return null
  const {result,roles,alive=[],history=[],badge}=view
  const nights=nightRecords(view),draw=result==='和局',seats={}
  const exiles=new Map()
  for (const h of history) {
    if (h.gone?.length && !h.shot && /放逐/.test(h.title)) exiles.set(h.day,h.gone[0])
  }
  for (const {id,model} of view.config.seats) {
    const role=roles[id],camp=role==='狼人'?'狼人':'好人'
    const won=result===camp+'胜',live=alive.includes(id)
    const facts=new Map()
    const note=(tag,text)=>{ if (facts.size<2 && !facts.has(tag)) facts.set(tag,text) }
    let points=62+(won?7:draw?3:0)+(live?2:0)
    points+=skillPoints(id,role,view,nights,note,version)
    points+=votePoints(id,role,view,nights,exiles,note,version)
    const turns=history.filter(h=>h.speaker===id).map(h=>stripVoiceTags(h.line || '').replace(/[\p{P}\s]/gu,'')).filter(Boolean)
    const speeches=turns.filter(line=>!/^过+$/.test(line)).length
    if (speeches) {
      points+=Math.min(5,2+speeches)+(role==='平民'?1:0)
      note('公开发言','公开发言'+speeches+'次')
    } else if (turns.length) {
      points-=6
      note('发言全过','公开发言时都选择了过')
    }
    if (live && badge===id) note('持徽到终局','终局时仍持有警徽')
    else if (view.alive) note(live?'终局存活':'已出局',live?'存活到终局':'终局前已出局')
    if (!facts.size) note(draw?'和局':won?'阵营获胜':'阵营落败','本局'+result)
    const score=Math.max(50,Math.min(99,points<=88?points:88+Math.round((points-88)/2.5)))
    seats[id]={id,model,role,camp,won,score,grade:grade(score),title:'',
      tags:[...facts.keys()],comment:[...facts.values()].join('，')+'。'}
  }
  const ranking=Object.values(seats).sort((a,b)=>b.score-a.score || b.won-a.won ||
    alive.includes(b.id)-alive.includes(a.id) || a.id-b.id).map(s=>s.id)
  const mvp=ranking.find(id=>seats[id].won) ?? ranking[0]
  const svp=draw?0:ranking.find(id=>!seats[id].won) || 0
  seats[mvp].title='MVP'
  if (svp) seats[svp].title='SVP'
  return {version,mvp,svp,ranking,seats}
}
