import {GODS,stripVoiceTags} from './protocol.js'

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

// 去掉警长额外的半票，原先的领先者会改变或从独占变为并列。
export function pivotalVote(b) {
  const v=b?.votes.find(v=>v.weight===1.5)
  if (v && b.leaders?.includes(v.target) && Object.keys(b.totals).some(id=>
    +id!==v.target && b.totals[id]>=b.totals[v.target]-.5)) return v
}

function skillPoints(id,role,{roles,history=[],alive=[]},nights,note) {
  let points=0
  const wolf=target=>roles[target]==='狼人'
  if (role==='猎人') {
    const target=history.find(h=>h.shot?.[0]===id)?.shot[1]
    if (!roles[target]) return 0
    note(wolf(target)?'一枪带狼':'误射好人','开枪带走了'+target+'号'+roles[target])
    return wolf(target)?17:-10
  }
  if (role==='预言家') {
    // 同一席重复查验没有增加新信息。
    const wolves=new Set(),good=new Set()
    for (const {check} of nights) {
      if (!check || check.id && check.id!==id || !roles[check.target]) continue
      const group=wolf(check.target)?wolves:good
      group.add(check.target)
    }
    const describe=(group,camp)=>group.size===1?'查出'+[...group][0]+'号是'+camp:'查出'+group.size+'名'+camp
    if (wolves.size) note('查出狼人',describe(wolves,'狼人'))
    if (good.size) note('验明好人',describe(good,'好人'))
    return 9*wolves.size+3*good.size
  }
  if (role==='狼人') {
    // 只计算仍在场时的狼队战果。终局没有个人刀票，不能把集体决定归给某一席。
    const exit=history.find(h=>h.gone?.includes(id) || h.shot?.[1]===id)?.day ??
      nights.find(n=>n.deaths?.some(d=>d.id===id))?.day
    let survived=0
    for (const n of nights) {
      if (!n.day || n.legacy || !(alive.includes(id) || n.day<=exit)) continue
      if (n.deaths?.every(d=>d.id!==id)) survived++
      if (GODS.includes(roles[n.knife]) && n.deaths?.some(d=>d.id===n.knife && d.cause==='刀死')) {
        points+=5
        note('狼队击杀神职','第'+n.day+'夜狼队击杀了'+n.knife+'号'+roles[n.knife])
      }
    }
    return points+Math.min(3,survived)
  }
  for (const n of nights) {
    const {save,poison,guard}=n
    if (role==='女巫') {
      if (protectedGood(n,roles,'save')) {
        points+=11
        note('妙手回春','用解药救下了'+(save===id?'自己':save+'号'+roles[save]))
      }
      if (roles[poison] && n.deaths?.some(d=>d.id===poison && d.cause==='毒死')) {
        points+=wolf(poison)?15:-10
        note(wolf(poison)?'毒中狼人':'误毒好人','用毒药带走了'+poison+'号'+roles[poison])
      }
    }
    if (role==='守卫' && protectedGood(n,roles,'guard')) {
      points+=13
      note('守护成功','挡下了狼队对'+(guard===id?'自己':guard+'号')+'的袭击')
    }
  }
  return points
}

function votePoints(id,role,{roles,history=[]},note) {
  const wolf=role==='狼人'
  let points=0,hits=0,misses=0,avoided=0,passes=0,highlight=false
  for (const {ballot:b,day,title,speaker,line} of history) {
    if (!speaker && /警徽|警长/.test(title)) {
      const transfer=line?.match(/^(\d+)\s*号交徽给(\d+)\s*号[。.]?$/)
      if (transfer && +transfer[1]===id) {
        const target=+transfer[2]
        if (roles[target] && (roles[target]==='狼人')===wolf) {
          points+=4
          note('交徽同阵营','把警徽交给了同阵营的'+target+'号')
        }
      }
    }
    if (b?.kind!=='vote' && b?.kind!=='revote') continue
    const v=b.votes.find(v=>v.id===id)
    if (!v) continue
    const {target}=v
    if (wolf && b.votes.some(v=>v.target) && !b.votes.some(v=>v.target===id)) avoided++
    if (!target) { passes++; continue }
    if (!roles[target]) continue
    if ((roles[target]==='狼人')===wolf) {
      misses++
      points-=wolf?1:GODS.includes(roles[target])?3:2
      continue
    }
    hits++
    points+=wolf?2:5
    if (!wolf && b.kind==='revote' && b.changes?.some(c=>c.id===id)) {
      points+=3
      highlight=true
      note('复票改投','复票改投了'+target+'号狼人')
    }
    if (pivotalVote(b)===v) {
      points+=4
      highlight=true
      note('关键半票','多出的半票让'+target+'号'+roles[target]+'领先')
    }
    if (wolf && b.leaders?.length===1 && b.leaders[0]===target &&
        history.some(h=>h.day===day && /放逐/.test(h.title) && h.gone?.includes(target))) {
      points+=4
      highlight=true
      note('放逐好人','投给了随后被放逐的'+target+'号'+roles[target])
    }
  }
  const steady=role==='平民' && hits>=2 && !misses && !passes
  if (steady) points+=3
  if (hits && (!highlight || hits>1)) {
    const count=misses || passes?hits+misses+passes+'次投票中有'+hits+'次':hits>1?hits+'次都':''
    note(wolf?'投向好人':steady?'连续投狼':'投中狼人','放逐时'+count+'投给了'+(wolf?'好人':'狼人'))
  } else if (!hits && misses) note(wolf?'投向狼队':'投向好人','放逐时有'+misses+'次投给了'+(wolf?'狼人':'好人'))
  if (avoided) note('避开选票','有'+avoided+'次放逐投票未收到选票')
  else if (!hits && !misses && passes) note('放逐弃票','放逐时弃票'+passes+'次')
  return points+Math.min(4,avoided*2)
}

export const grade=score=>score>=90?'S':score>=82?'A+':score>=74?'A':score>=65?'B':'C'

export function rateMatch(view) {
  if (!view?.result || !view.roles || !view.config?.seats?.length) return null
  const {result,roles,alive=[],history=[],badge}=view
  const nights=nightRecords(view),draw=result==='和局',seats={}
  for (const {id,model} of view.config.seats) {
    const role=roles[id],camp=role==='狼人'?'狼人':'好人'
    const won=result===camp+'胜',live=alive.includes(id)
    const facts=new Map()
    const note=(tag,text)=>{ if (facts.size<2 && !facts.has(tag)) facts.set(tag,text) }
    let points=60+(won?9:draw?4:0)+(live?4:0)
    points+=skillPoints(id,role,view,nights,note)
    points+=votePoints(id,role,view,note)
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
    // 多轮高光仍能拉开分差，90 分以上每多 3 分折算为 1 分。
    const score=Math.max(50,Math.min(99,points<=90?points:90+Math.round((points-90)/3)))
    seats[id]={id,model,role,camp,won,score,grade:grade(score),title:'',
      tags:[...facts.keys()],comment:[...facts.values()].join('，')+'。'}
  }
  const ranking=Object.values(seats).sort((a,b)=>b.score-a.score || b.won-a.won ||
    alive.includes(b.id)-alive.includes(a.id) || a.id-b.id).map(s=>s.id)
  const mvp=ranking.find(id=>seats[id].won) ?? ranking[0]
  const svp=draw?0:ranking.find(id=>!seats[id].won) || 0
  seats[mvp].title='MVP'
  if (svp) seats[svp].title='SVP'
  return {mvp,svp,ranking,seats}
}
