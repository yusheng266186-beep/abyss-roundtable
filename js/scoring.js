import {GODS,stripVoiceTags} from './protocol.js'

export const RATING_VERSION = 4
export const RATING_V3_SINCE = Date.parse('2026-12-28T13:00:00Z')
export const RATING_V4_SINCE = Date.parse('2026-12-30T14:40:00Z')
// 十二席百模大乱斗十局合集专属校准版（v5），不影响旧合集与历史录像的 v2/v3/v4 归档评分。
export const V5_SERIES_GAMES = new Set([
  '21817214-631b-4749-a709-cabb81450b0d',
  '3c397c2b-a1c9-4435-b2a3-77511a4f76a5',
  'e5ed8e54-2031-4dfc-99cc-ca56b92aac89',
  '3e1434b4-9ea6-466d-a070-a648c56ec2df',
  '07c71f74-4f6a-4853-9191-b9bba6d96f1e',
  '68f69269-6390-4fd6-8afa-da70f1dd5c5c',
  '644f2442-9270-42a5-8a14-092fd5463c31',
  'd74a960e-e5bf-4f1d-9b3c-afdf23d1fbe0',
  '9700d18f-8fdf-4e23-bc13-1dee3094eab7',
  '70444b14-bda1-4530-a861-884e63d029ae'
])

// 保留已封存的 v2/v3/v4 归档评分；仅十二席十局合集（或显式指定 v5）启用校准评分，防止历史榜单漂移。
export function resolveReplayRatings(view,{createdAt,version}={}) {
  const ratings=view?.finale?.ratings
  const ver=ratings?.version
  if (version===5 || V5_SERIES_GAMES.has(view?.game)) {
    return ver===5?ratings:rateMatch(view,5)
  }
  if (Number.isInteger(ver) && ver>=2 && ver<=RATING_VERSION) return ratings
  const stamp=createdAt ?? view?.createdAt
  if (typeof stamp==='string') {
    const ts=Date.parse(stamp)
    if (ts<RATING_V3_SINCE) return rateMatch(view,2)
    if (ts<RATING_V4_SINCE) return rateMatch(view,3)
  }
  return rateMatch(view)
}

export const currentRatings=resolveReplayRatings

// 只补回放视图，不改变录制数据。分轨播放和补跑使用相同的终局材料。
export function replayEnd(frame,meta) {
  const ratings=resolveReplayRatings(frame,meta)
  const createdAt=meta?.createdAt ?? frame.createdAt
  return {...frame,...(createdAt && {createdAt}),...(ratings && {finale:{...frame.finale,ratings}})}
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

// 必须有完整结算，且刀口确实活过当夜。自刀和中毒均不计救人；v4 起同守同救平安存活也计保护。
export function protectedGood(n,roles,action,version=RATING_VERSION) {
  const id=n.knife
  return !!id && n[action]===id && roles[id] && roles[id]!=='狼人' && !n.legacy &&
    !n.pending && !n.clash && (version>=4 || n.guard!==n.save) && n.poison!==id && n.deaths?.every(d=>d.id!==id)
}

// 狼人自刀且成功骗出女巫解药活过当夜（未中毒、未出局；旧版未奶穿）。
export function trickedHeal(n,roles,id,version=RATING_VERSION) {
  return !!id && n.knife===id && n.save===id && roles[id]==='狼人' && !n.legacy &&
    !n.pending && !n.clash && (version>=4 || n.guard!==n.save) && n.poison!==id && n.deaths?.every(d=>d.id!==id)
}

// 去掉警长额外的半票，原先的领先者会改变或从独占变为并列。
export function pivotalVote(b) {
  const v=b?.votes.find(v=>v.weight===1.5)
  if (v && b.leaders?.includes(v.target) && Object.keys(b.totals).some(id=>
    +id!==v.target && b.totals[id]>=b.totals[v.target]-.5)) return v
}

function exitDay(id,history,nights) {
  return history.find(h=>h.gone?.includes(id) || h.shot?.[1]===id)?.day ??
    nights.find(n=>n.deaths?.some(d=>d.id===id))?.day ?? Infinity
}

function skillPoints(id,role,{roles,history=[],alive=[]},nights,note,version=RATING_VERSION,flags) {
  let points=0
  const wolf=target=>roles[target]==='狼人'
  const v3=version>=3,v4=version>=4,v5=version>=5
  if (role==='猎人') {
    const target=history.find(h=>h.shot?.[0]===id)?.shot[1]
    if (!roles[target]) return 0
    const friendlyGod=!wolf(target) && GODS.includes(roles[target])
    if (v5 && friendlyGod && flags) flags.friendlyGodKill=true
    note(wolf(target)?'一枪带狼':v5 && friendlyGod?'误射神职':'误射好人','开枪带走了'+target+'号'+roles[target])
    return wolf(target)?13:(v5 && friendlyGod?-14:-10)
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
    return 10*out.size+(v5?8:7)*wolves.size+(v5?4:3)*good.size
  }
  const wolfExit=role==='狼人'?exitDay(id,history,nights):Infinity
  let godKills=0
  for (const n of nights) {
    const {save,poison,guard,knife}=n
    if (v3 && role==='狼人' && trickedHeal(n,roles,id,version)) {
      points+=8
      note('自刀骗药','自刀骗出女巫解药并安然活过当夜')
    }
    if (v4 && !v5 && role==='狼人' && knife && GODS.includes(roles[knife]) && !n.legacy &&
        (n.day ?? 1)<=wolfExit && n.deaths?.some(d=>d.id===knife && d.cause==='刀死')) {
      godKills++
    }
    if (role==='女巫') {
      if (n.day>=1 && protectedGood(n,roles,'save',version)) {
        const isGod=GODS.includes(roles[save])
        const overlap=v4 && guard===save
        points+=v4
          ? (n.day===1?(isGod?(overlap?5:6):2):(overlap?9:12))
          : v3 ? (n.day===1?(isGod?6:2):12) : (n.day===1?6:10)
        note(overlap?'同守同救':n.day===1?(v3 && isGod?'首夜救神':'首夜救人'):'妙手回春',
          '用解药救下了'+(save===id?'自己':save+'号'+roles[save]))
      } else if (v4 && save && trickedHeal(n,roles,save,version)) {
        points-=4
        note('误救狼人','解药误救了自刀的'+save+'号狼人')
      }
      if (roles[poison] && n.deaths?.some(d=>d.id===poison && d.cause==='毒死')) {
        const friendlyGod=!wolf(poison) && GODS.includes(roles[poison])
        if (v5 && friendlyGod && flags) flags.friendlyGodKill=true
        points+=wolf(poison)?12:(v5 && friendlyGod?-14:-10)
        note(wolf(poison)?'毒中狼人':v5 && friendlyGod?'误毒神职':'误毒好人','用毒药带走了'+poison+'号'+roles[poison])
      }
    }
    if (role==='守卫' && protectedGood(n,roles,'guard',version)) {
      const overlap=v4 && guard===save
      points+=v4
        ? (n.day===1?(overlap?12:16):(overlap?9:12))
        : (v3 && n.day===1?16:12)
      note(overlap?'同守同救':v3 && n.day===1?'首夜神守':'守护成功',
        '挡下了狼队对'+(guard===id?'自己':guard+'号')+'的袭击')
    }
  }
  if (godKills) {
    points+=Math.min(6,godKills*3)
    note('精准刀神','在场夜刀精准击杀神职'+godKills+'次')
  }
  return points
}

function votePoints(id,role,{roles,history=[]},nights,exiles,note,version=RATING_VERSION) {
  const wolf=role==='狼人',v3=version>=3,v4=version>=4,v5=version>=5
  let points=0,hits=0,misses=0,avoided=0,passes=0,highlight=false
  // 黎明出局和放逐后的枪决都不能算作潜伏过了这一天。复票不另算一天。
  const exit=wolf && exitDay(id,history,nights)
  let escaped=0,hidden=0
  const dayBallots=new Map()
  let passStreak=0,maxPassStreak=0
  for (const {ballot:b,day,title,speaker,line} of history) {
    if (!speaker) {
      if ((v3 || wolf || role==='预言家') && +line?.match(/^(\d+)\s*号当选/)?.[1]===id) {
        points+=wolf?(v5?5:6):(v5?4:3)
        note(wolf?(v5?'狼人夺徽':'悍跳夺徽'):role==='预言家'?'警长带队':'带队夺徽','在竞选中当选警长')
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
    if (v4) {
      const slot=dayBallots.get(day) || {}
      slot[b.kind]=b
      dayBallots.set(day,slot)
      continue
    }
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
  if (v4) {
    // v4 将同一天的初票与复票合并为一次最终有效票计分，防止打平票刷双倍票分，同时保留关键复票改投奖。
    for (const [day,{vote,revote}] of dayBallots) {
      const revoteEntry=revote?.votes.find(v=>v.id===id)
      const voteEntry=vote?.votes.find(v=>v.id===id)
      const b=revoteEntry?revote:vote
      const v=revoteEntry || voteEntry
      if (!b || !v) { passStreak=0; continue }
      const {target}=v
      passStreak=target?0:passStreak+1
      maxPassStreak=Math.max(maxPassStreak,passStreak)
      if (wolf && b.votes.some(x=>x.target) && !b.votes.some(x=>x.target===id)) avoided++
      if (!target) { passes++; continue }
      if (!roles[target]) continue
      if ((roles[target]==='狼人')===wolf) {
        misses++
        if (!wolf) points-=GODS.includes(roles[target])?3:2
        continue
      }
      hits++
      points+=wolf?(v5?2:3):5
      if (!wolf && revoteEntry && revote.changes?.some(c=>c.id===id)) {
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
        points+=god?(v5?4:6):(v5?2:4)
        highlight=true
        note(god?'抗推神职':'放逐好人','投给了随后被放逐的'+target+'号'+roles[target])
      }
    }
  }
  if (escaped) note('对质脱身','参与对质后有'+escaped+'轮未被放逐')
  if (hidden) note('潜伏隐匿','在'+hidden+'轮放逐结束后仍在场')
  points+=Math.min(6,escaped*3)+Math.min(v5?2:v3?4:6,hidden*(v5?1:2))
  const accurate=role==='平民' && hits>0 && !misses && (v4?passes<=1:!passes)
  const steady=accurate && hits>=2
  if (accurate) points+=steady?5:2
  if (v4 && !wolf && hits===0 && maxPassStreak>=2) {
    points-=3
    note('消极弃票','放逐时连续弃票'+maxPassStreak+'次且未投中狼人')
  }
  if (hits && (!highlight || hits>1)) {
    const count=misses || passes?hits+misses+passes+'次投票中有'+hits+'次':hits>1?hits+'次都':''
    note(wolf?'投向好人':steady?'连续投狼':'投中狼人','放逐时'+count+'投给了'+(wolf?'好人':'狼人'))
  } else if (!hits && misses) note(wolf?'投向狼队':'投向好人','放逐时有'+misses+'次投给了'+(wolf?'狼人':'好人'))
  if (avoided) note('避开选票','有'+avoided+'次放逐投票未收到选票')
  else if (!hits && !misses && passes && !(v4 && !wolf && maxPassStreak>=2)) note('放逐弃票','放逐时弃票'+passes+'次')
  return points+Math.min(v5?2:v3?3:4,avoided*(v5?1:2))
}

export const grade=score=>score>=90?'S':score>=82?'A+':score>=74?'A':score>=65?'B':'C'

// 旧日志可能只在初票、复票或公告标题保留日期。按流水补齐后再计算退场及潜伏。
function datedHistory(history) {
  let day=1,lastVote=0,openVote=0
  const dated=h=>h.day || h.ballot?.day || Number(h.title?.match(/第\s*(\d+)\s*[天夜]/)?.[1])
  return history.map((h,index)=>{
    const kind=h.ballot?.kind
    let date=dated(h)
    if (kind==='vote') {
      if (!date) {
        for (let i=index+1;i<history.length;i++) {
          const next=history[i]
          if (next.ballot?.kind==='vote' || /入夜|暗幕/.test(next.title)) break
          if (next.ballot?.kind==='revote') { date=dated(next); break }
        }
      }
      openVote=lastVote=date || Math.max(day,lastVote+1)
      day=lastVote
    } else if (kind==='revote') {
      day=date || openVote || Math.max(day,lastVote+1)
      lastVote=day
      openVote=0
    } else {
      day=date || day
      if (h.gone || /放逐结算|暗幕/.test(h.title)) openVote=0
    }
    return h.day===day?h:{...h,day}
  })
}

export function rateMatch(view,version=RATING_VERSION) {
  if (!view?.result || !view.roles || !view.config?.seats?.length) return null
  if (view.history?.some(h=>!h.day)) view={...view,history:datedHistory(view.history)}
  const {result,roles,alive=[],history=[],badge}=view
  const nights=nightRecords(view),draw=result==='和局',seats={}
  const v5=version>=5,disqualifiedSvp=new Set()
  const exiles=new Map()
  for (const h of history) {
    if (h.gone?.length && !h.shot && /放逐/.test(h.title)) exiles.set(h.day,h.gone[0])
  }
  for (const {id,model} of view.config.seats) {
    const role=roles[id],camp=role==='狼人'?'狼人':'好人'
    const won=result===camp+'胜',live=alive.includes(id)
    const facts=new Map()
    const note=(tag,text)=>{ if (facts.size<2 && !facts.has(tag)) facts.set(tag,text) }
    const flags={}
    let points=62+(won?7:draw?3:0)+(live?2:0)
    points+=skillPoints(id,role,view,nights,note,version,flags)
    if (v5 && flags.friendlyGodKill) disqualifiedSvp.add(id)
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
  const svp=draw?0:((v5?ranking.find(id=>!seats[id].won && !disqualifiedSvp.has(id)):0) || ranking.find(id=>!seats[id].won) || 0)
  seats[mvp].title='MVP'
  if (svp) seats[svp].title='SVP'
  return {version,mvp,svp,ranking,seats}
}
