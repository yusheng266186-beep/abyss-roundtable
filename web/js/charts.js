// 图表只接收 project 的结果。身份、私屏密录和公开点名分轨，发言永不充当选票。
import {validate,numbers} from './protocol.js'
import {safe,glyph,icon,bottles} from './icons.js'

export const face=(view,id)=>view.identities?.[id] || (view.result && view.roles?.[id])
const hues={狼人:'#ff826b',预言家:'#a5caff',女巫:'#d6afff',守卫:'#6fe0e2',猎人:'#ffb469',平民:'#f7dfac'}
const round=n=>Math.round(n*10)/10
const circle=(r,attr='')=>`<circle r="${r}" ${attr}/>`
function arc(r,value) {
  return circle(r,`pathLength="100" stroke-dasharray="${100*value} 100" transform="rotate(-90)"`)
}
export function factionRings(view) {
  const {n,gods}=view.config,live=view.alive.length,quiet=view.quiet || 0
  const dial=`<svg class="dial-life" viewBox="-52 -52 104 104" aria-label="存活 ${live}/${n}">
    ${circle(47,'pathLength="120" stroke-dasharray="1 2"')}${circle(39)}${arc(39,live/n)}${arc(33,live/n)}
    <text y="-4">存活</text><text y="20">${live}/${n}</text></svg>`
  const warning=`<div class="quiet q${quiet}">${icon('空轮')}空轮 ${quiet}/2
    <svg viewBox="0 0 112 10" aria-hidden="true">${[0,1].map(i=>
      `<path d="M${i*58} 5h54" stroke="${i<quiet?'currentColor':'#68828c66'}" stroke-width="9" stroke-dasharray="5 2"/>`).join('')}</svg></div>`
  const order=`<div class="sequence"><small>第 ${view.day} 轮 · ${view.order.length?(view.direction===1?'顺行':'逆行'):'轮序待公布'}</small>
    <div>${view.order.map(id=>`<span>${id}</span>`).join('') || (view.badge?icon('警徽')+view.badge+' 号持徽':'—')}</div></div>`
  // 本人的余药只由私屏密录呈现。终局翻牌不等同于导演权限。
  let energy=''
  if (view.identities) {
    const group=role=>role==='狼人'?'狼':role==='平民'?'民':'神'
    energy='<div class="factions">'+['狼','神','民'].map((name,i)=>{
      const count=view.alive.filter(id=>group(view.identities[id])===name).length
      const total=Object.values(view.identities).filter(r=>group(r)===name).length
      return `<svg viewBox="-35 -36 70 74" style="color:${['#ff907c','#f6d398','#93deda'][i]}">
        <path d="M-24 12A27 27 0 1 1 24 12"/><path d="M-24 12A27 27 0 1 1 24 12" pathLength="100"
        stroke-dasharray="${100*count/total} 100"/><text y="0">${name}</text><text y="23">${count}/${total}</text></svg>`
    }).join('')+'</div>'
    if (view.potions && gods.includes('女巫')) energy+='<div class="vials">'+bottles(view.potions)+'</div>'
  }
  return '<div class="overview">'+dial+warning+order+energy+'</div>'
}

// 同一条发言里，多句录音可能重复点名。保留态度变化，合并重复光弦。
export function mentions(list) {
  const unique=new Map()
  for (const h of list) for (const link of h.links || []) {
    if (h.speaker===link.from && link.to!==link.from)
      unique.set([link.from,link.to,link.tone].join('/'),link)
  }
  return [...unique.values()]
}
const flowNames={elect:'竞选',vote:'放逐',revote:'复票',support:'支持',doubt:'质疑',shot:'枪决'}
function edge(points,{from,to,type,heavy,changed},offset) {
  const a=points[from],b=points[to]
  if (!a || !b || from===to) return ''
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)
  // 顺着切线在圆印外截断，互投的弧线分别在弦的两侧。
  const bend=type==='shot'?0:Math.min(76,len*.15)+offset*34
  const pull=type==='shot'?1:.58
  const c={x:(a.x+b.x)*pull/2-dy/len*bend,y:(a.y+b.y)*pull/2+dx/len*bend}
  const angle=p=>Math.atan2(c.y-p.y,c.x-p.x)
  const tip=(p,r)=>[round(p.x+Math.cos(angle(p))*r),round(p.y+Math.sin(angle(p))*r)]
  const path=`M${tip(a,29)}Q${round(c.x)},${round(c.y)} ${tip(b,40)}`
  const title=from+'号 → '+to+'号 · '+flowNames[type]+(heavy?' ×1.5':'')+(changed?' · 改投':'')
  return `<g class="flow ${type}${heavy?' heavy':''}${changed?' changed':''}" data-from="${from}" data-to="${to}">
    <title>${title}</title><path d="${path}"/>${changed || type==='shot'?`<path d="${path}"/>`:''}
    <path class="arrow" transform="translate(${tip(b,29)}) rotate(${round(angle(b)*180/Math.PI)})" d="M0 0 15 6 12 0 15 -6Z"/></g>`
}
const modelShort=name=>name.split(' ').at(-1).slice(0,8)
export function constellationGraph(view,day) {
  const {history,config}=view,goal=validate(config).goal
  const days=[...new Set(history.filter(h=>h.shot || h.ballot || h.links?.length).map(h=>h.day))]
  day=day || days.at(-1) || view.day
  const events=history.filter(h=>h.day===day),points={}
  const nodes=config.seats.map(({id,model},i)=>{
    const t=i*Math.PI*2/config.n
    const x=round(Math.sin(t)*216),y=round(-Math.cos(t)*216)
    points[id]={x,y}
    const role=face(view,id),alive=view.alive.includes(id),badge=view.badge===id,human=view.human===id
    const label=[id+' 号',model,role,alive?'在场':'出局',badge?'警长':'',human?'真人':''].filter(Boolean).join(' · ')
    return `<g class="star-seat${alive?'':' departed'}" data-profile="${id}" role="button" tabindex="0"
      aria-label="${safe(label)}" transform="translate(${x} ${y})" style="color:${hues[role] || '#afdfe3'}">
      <title>${safe(label)} · 打开档案</title>${circle(33,'class="hit"')}${circle(26,'class="rim"')}${circle(21,'class="seal-in"')}
      <text y="10">${id}</text><text y="${y<-65?-40:54}" class="model">${safe(modelShort(model))}</text>
      ${badge?glyph('冠',-29,human?19:-18,25):''}${human?glyph('真人',-30,-18,22):''}
      ${role?`<g transform="translate(27 -17)">${circle(14)}${glyph(role,0,0,21)}</g>`:''}</g>`
  }).join('')
  const arcs=mentions(events).map(l=>({...l,type:l.tone==='gold'?'support':'doubt'}))
  for (const {ballot:b} of events) if (b) for (const v of b.votes) {
    if (v.target) arcs.push({from:v.id,to:v.target,type:b.kind,heavy:v.weight===1.5,changed:b.changes?.some(c=>c.id===v.id)})
  }
  for (const {shot} of events) if (shot) arcs.push({from:shot[0],to:shot[1],type:'shot'})
  const lanes=new Map()
  const links=arcs.map(link=>{
    const key=link.from+'/'+link.to,i=lanes.get(key) || 0
    lanes.set(key,i+1)
    return edge(points,link,i)
  }).join('')
  const dial=[62,117,170,207,216,226,260].map(r=>circle(r)).join('')+
    Array.from({length:72},(_,i)=>`<path transform="rotate(${i*5})" d="M0 -260v${i%6?5:15}${i%6?'':'M0 -201V-64'}"/>`).join('')
  const selector=days.length>1?`<select aria-label="关系轮次" data-round>${days.map(d=>
    `<option value="${d}" ${day===d?'selected':''}>第 ${d} 轮</option>`).join('')}</select>`:'第 '+day+' 轮'
  return `<section class="star-map"><header>${icon('星盘')}关系星盘 <small>点席号看档案 · 点图例筛选</small>${selector}</header>
    <svg class="constellation" viewBox="-292 -280 584 566" aria-label="第 ${day} 轮关系星盘">
      <g class="orbit">${dial}</g><g class="axis">${glyph(goal,0,-14,38)}<text y="30">${goal}</text></g>${links}${nodes}</svg>
    <div class="legend">${[['vote','放逐 / 竞选'],['heavy','警长 ×1.5'],['changed','复票改投'],['support','发言支持'],['doubt','发言质疑'],['shot','枪决']].map(([key,name])=>
      `<button class="${key}" data-filter="${key}" aria-pressed="false">${name}</button>`).join('')}</div></section>`
}

export function voteBars(b,view) {
  const rows=Object.entries(b.totals).sort((a,b)=>b[1]-a[1])
  const unit=268/(rows[0]?.[1] || 1)
  const bars=rows.map(([id,total],i)=>{
    let x=54
    const segments=b.votes.filter(v=>v.target===+id).map(v=>{
      const width=unit*v.weight
      const segment=`<rect class="${v.weight===1.5?'weighted':'normal'}" x="${round(x)}" y="-8" width="${round(width-2)}" height="16" rx="3">
        <title>${v.id}号 → ${id}号 · ${v.weight} 票</title></rect>`
      x+=width
      return segment
    }).join('')
    return `<g transform="translate(0 ${i*45+23})" class="${b.leaders.includes(+id)?'leader':''}">
      <circle cx="20" r="17"/><text x="20" y="7">${id}</text><path d="M54 0H322"/>${segments}
      <text x="395" text-anchor="end" y="7">${total} 票</text></g>`
  }).join('')
  const stamp=(type,ids)=>ids.length?`<span>${icon(type)}${type} · ${numbers(ids)}</span>`:''
  const changes=(b.changes || []).map(v=>`<span class="change">${icon('改票')}${v.id}号 → ${v.target?v.target+'号':'弃票'}</span>`).join('')
  return `<div class="vote-bars">${bars?`<svg viewBox="0 0 400 ${rows.length*45}" aria-label="得票分布">${bars}</svg>`:
    '<p>'+icon('弃票')+(b.votes.length?'全员弃票':'无人有票权')+'</p>'}
    <div class="chips">${stamp('弃票',b.votes.filter(v=>!v.target).map(v=>v.id))}${stamp('无票权',b.excluded)}${changes}
    ${b.votes.filter(v=>v.weight===1.5).map(v=>`<span>${icon('警徽')}${v.id}号 ×1.5</span>`).join('')}</div>
    <details><summary>${icon('亮票')}逐席明细</summary><table><thead><tr><th>席位</th><th>去向</th><th>权重</th><th>得票</th></tr></thead><tbody>
    ${view.config.seats.map(({id})=>{
      const v=b.votes.find(x=>x.id===id)
      return `<tr><th>${icon(face(view,id))}${id}</th><td>${v?v.target || '弃票':b.excluded.includes(id)?'无票权':'离场'}</td>
        <td>${v?.weight??'—'}</td><td>${b.totals[id] || 0}</td></tr>`
    }).join('')}</tbody></table></details></div>`
}

export function seatRadar(view,id) {
  const speeches=view.history.filter(h=>h.speaker===id)
  const ballots=view.history.filter(h=>h.ballot).map(h=>h.ballot)
  const votes=ballots.flatMap(b=>b.votes)
  const own=votes.filter(v=>v.id===id)
  const incoming=votes.filter(v=>v.target===id),outgoing=own.filter(v=>v.target)
  const changes=ballots.filter(b=>b.changes?.some(v=>v.id===id)).length
  const mentionsBy=tone=>mentions(speeches).filter(l=>l.tone===tone).map(l=>l.to)
  const metrics=[
    ['voice','公开发言',speeches.length,new Set(speeches.map(h=>h.day)).size+' 轮'],
    ['亮票','投出正票',outgoing.length,'弃票 '+(own.length-outgoing.length)+' · 改票 '+changes],
    ['目标','收到选票',incoming.length,'加权 '+incoming.reduce((a,v)=>a+v.weight,0)+' 票']
  ]
  function arrows(list,inward) {
    const groups=new Map()
    for (const v of list) {
      const key=inward?v.id:v.target
      groups.set(key,(groups.get(key) || 0)+1)
    }
    const max=Math.max(...groups.values())
    return `<div><header>${icon(inward?'目标':'亮票')}${inward?'谁投了他':'他投了谁'}</header>`+
      (groups.size?`<svg viewBox="0 0 332 ${groups.size*49}">`+[...groups].map(([other,count],i)=>
        `<g transform="translate(0 ${25+i*49})"><circle cx="25" r="19"/><text x="25" y="7">${inward?other:id}</text>
          <path d="M58 0H219" class="rail"/><path d="M58 0h${round(161*count/max)}" class="weight"/>
          <path d="M212 -6 222 0 212 6"/><circle cx="256" r="19"/><text x="256" y="7">${inward?id:other}</text>
          <text x="308" y="7">×${count}</text></g>`).join('')+'</svg>':'<small>尚无正票</small>')+'</div>'
  }
  return `<section class="radar"><div class="metrics">${metrics.map(([mark,name,count,detail])=>
    `<div>${icon(mark)}${name}<strong>${count}</strong><small>${detail}</small></div>`).join('')}</div>
    <div class="directions">${arrows(incoming,true)}${arrows(outgoing,false)}</div>
    <div class="chips"><span class="support">${icon('支持')}支持 · ${numbers(mentionsBy('gold'))}</span>
      <span class="doubt">${icon('质疑')}质疑 · ${numbers(mentionsBy('red'))}</span></div></section>`
}

// 每次同批结算只落一个点。枪下离场单独计入，不重复扣减。
export function finaleTimeline(view) {
  if (!view.result) return ''
  const n=view.config.n,seen=new Set()
  const steps=[{label:'开局',count:n,loss:0}]
  for (const h of view.history) {
    if (!h.gone && !h.shot) continue
    const before=seen.size
    for (const id of h.gone || [h.shot[1]]) seen.add(id)
    steps.push({label:h.day+(h.shot?'开枪':h.title.includes('黎明')?'黎明':'放逐'),count:n-seen.size,loss:seen.size-before})
  }
  const width=Math.max(720,steps.length*85)
  const coords=steps.map(({count},i)=>[round(44+i*(width-88)/Math.max(1,steps.length-1)),round(105-count/n*70)])
  const line='M'+coords.join(' L')
  return `<div class="trend"><svg viewBox="0 0 ${width} 150" style="width:max(100%,${width/100}rem)" aria-label="逐轮存活与减员">
    <defs><linearGradient id="survival" x2="0" y2="1"><stop stop-color="#81e2d3" stop-opacity=".34"/><stop offset="1" stop-color="#81e2d3" stop-opacity=".02"/></linearGradient></defs>
    <path fill="url(#survival)" d="${line}V109H44Z"/><path d="${line}" stroke="#9be3d8" fill="none" stroke-width="3"/>
    ${steps.map(({count,loss,label},i)=>{
      const [x,y]=coords[i]
      return `<g transform="translate(${x} 0)"><path d="M0 ${y}V112" stroke="#ffffff44" stroke-dasharray="2 3"/>
        <circle cy="${y}" r="5" fill="${loss?'#ff8e77':'#a1e3df'}"/><text y="${y-12}">${count}${loss?`<tspan fill="#ff937a"> −${loss}</tspan>`:''}</text><text y="135">${label}</text></g>`
    }).join('')}</svg></div>`
}

export function finaleAwards(view) {
  if (!view.result) return ''
  const {history,roles,alive,quiet,result}=view,nights=view.finale?.nights || []
  const awards=[]
  const add=(mark,title,fact)=>awards.push(`<article class="medal"><i>${icon(mark)}</i><div><strong>${title}</strong><small>${safe(fact)}</small></div></article>`)
  const shot=history.find(h=>h.shot)?.shot
  if (shot) add('枪决','一枪定音',shot[0]+' 号击中 '+shot[1]+' 号')
  const saved=nights.find(n=>n.save && n.save===n.knife && !n.deaths.some(d=>d.id===n.save))
  const poison=nights.find(n=>n.poison && n.deaths.some(d=>d.id===n.poison && d.cause==='毒死'))
  const check=nights.find(n=>n.check?.result==='查杀')?.check
  const guard=nights.find(n=>n.guard && n.guard===n.knife && !n.deaths.some(d=>d.id===n.guard))
  if (saved) add('解药','妙手回春','第 '+saved.day+' 夜救下 '+saved.save+' 号')
  if (poison) add('毒药','绝命毒剂','第 '+poison.day+' 夜毒杀 '+poison.poison+' 号')
  // 仅当多出的半票改变领先格局时颁发警徽勋章。
  const pivotal=history.find(({ballot:b})=>{
    const vote=b?.votes.find(v=>v.weight===1.5)
    if (!vote || !b.leaders.includes(vote.target)) return false
    return Object.keys(b.totals).some(id=>+id!==vote.target && b.totals[id]>=b.totals[vote.target]-.5)
  })
  if (pivotal) add('警徽','铁血警徽','第 '+pivotal.day+' 轮半票影响领先')
  if (check) add('预言家','星瞳破局',check.id+' 号查出 '+check.target+' 号')
  if (guard) add('守卫','长夜守望','第 '+guard.day+' 夜守住 '+guard.guard+' 号')
  if (result==='狼人胜') add('狼人','暗夜潜行',alive.filter(id=>roles[id]==='狼人').length+' 名狼人存活获胜')
  if (result==='和局' && quiet===2) add('空轮','静水深流','连续两轮无减员')
  if (awards.length<2) {
    const changed=history.flatMap(h=>h.ballot?.changes || []).length
    const speeches=history.filter(h=>h.speaker).length
    if (changed) add('改票','风向逆转','复票共改投 '+changed+' 次')
    if (speeches) add('对话','众声回响','全场公开发言 '+speeches+' 次')
    if (awards.length<2 && view.config.n>alive.length) add('遗言','湖畔留痕','全局 '+(view.config.n-alive.length)+' 席离场')
    if (awards.length<2 && result==='好人胜') add('bright','破晓时分','第 '+view.day+' 轮清狼获胜')
    if (awards.length<2 && result==='和局' && !alive.length) add('轮次','同归寂静','终局无人幸存')
  }
  return '<div class="awards">'+awards.slice(0,4).join('')+'</div>'
}
