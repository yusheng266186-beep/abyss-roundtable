// 图表只消费投影视图。旧录像回溯仅读取当前幕及之前已获授权的导演帧。
import {directStatements} from './cues.js'
import {accordion,roundMenu} from './controls.js'
import {ACTIONS,validate,numbers,cleanNight,describeKnives,substitutions} from './protocol.js'
import {nightRecords,protectedGood,pivotalVote,currentRatings} from './scoring.js'
import {safe,glyph,icon,bottles} from './icons.js'

export const face=(view,id)=>view.identities?.[id] || (view.result && view.roles?.[id])
const guardTarget=night=>night.guard?.target ?? night.guard
const clashed=night=>night.clash===true || !!night.deaths?.some(d=>d.cause==='奶穿死')

// 旧落刀幕首句是全队明细，后面的裁决顺序不计作刀票。
function legacyKnives({detail,pack}) {
  if (!detail) return
  const votes=[]
  for (const part of detail.replace(/^\s*加时重投\s*·\s*/,'').split('。')[0].split(/[，,、·]/)) {
    const vote=part.trim().match(/^(1[0-2]|[1-9])\s*号\s*(?:刀\s*(1[0-2]|[1-9])\s*号|弃票)$/)
    if (!vote || votes.some(v=>v.id===+vote[1])) return
    votes.push({id:+vote[1],target:Number(vote[2] || 0)})
  }
  if (!pack || pack.length===votes.length && pack.every(id=>votes.some(v=>v.id===id))) return votes
}

export function collectDirectorNights(frames,upToIndex=frames.length-1) {
  const nights=new Map()
  let game
  for (let i=0;i<=upToIndex && i<frames.length;i++) {
    const frame=frames[i],{day,phase,observer}=frame
    if (frame.human || frame.seat) return []
    if (game!==frame.game) {
      game=frame.game
      nights.clear()
    }
    const o=frame.identities?frame:observer
    if (phase==='night' && (o?.identities || o?.fx || o?.nights)) {
      const night=nights.get(day) || {day,pending:true,plots:[]}
      nights.set(day,night)
      const actor=o.source || o.speaker
      const target=o.target || 0
      if (o.fx==='plot' && o.dialogue) {
        const round=o.round || (o.title?.endsWith('加时')?3:o.title?.endsWith('之二')?2:night.plots.length+1)
        night.plots.push({round,entries:o.dialogue})
      } else if (o.fx==='knife') {
        night.knife=target
        night.knifeSource=actor
        const votes=legacyKnives(o)
        if (votes) {
          night.knifeVotes=votes
          if (/^\s*加时重投\s*·/.test(o.detail)) night.overtime=true
          const decider=Number(o.detail.match(/。仍平票[，,]\s*队序\s*(1[0-2]|[1-9])\s*号裁决(?:。|$)/)?.[1])
          if (votes.some(v=>v.id===decider && v.target===target && target)) night.knifeDecider=decider
        }
      } else if (o.fx==='guard' || o.fx==='pass' && (o.role || o.identities?.[actor])==='守卫') night.guard=target
      else if (o.fx==='inspect') night.check={actor,target,result:o.inspectResult}
      else if (o.fx==='poison') night.poison=target
      else if (o.fx==='save' || o.fx==='clash') {
        night.save=target
        night.clash=clashed(night) || o.fx==='clash' || o.clash===true
        if (night.clash) night.guard??=target
      }
    } else if (phase==='dawn' && nights.has(day)) {
      const night=nights.get(day)
      night.pending=false
      // 只给黎明公告实际移出的席位标死因。半途接入旧直播时保留未知状态。
      night.deaths=frame.gone.map(id=>night.deaths?.find(d=>d.id===id) || ({id,cause:id===night.poison?'毒死':
        id===night.save && clashed(night)?'奶穿死':id===night.knife?'刀死':'出局'}))
      if (night.save) night.clash=night.deaths.some(d=>d.id===night.save && d.cause==='奶穿死')
    }
    const settled=o?.nights || (phase==='end' && (o?.identities || nights.size) && frame.finale?.nights)
    if (settled) for (const item of settled) {
      const prior=nights.get(item.day)
      const plots=new Map([...(prior?.plots || []),...(item.plots || [])].map(p=>[p.round,p]))
      const night={...prior,...item,pending:item.pending ?? false,plots:[...plots.values()].sort((a,b)=>a.round-b.round)}
      if (phase==='end' && !night.pending) night.knife??=0
      if (prior?.knifeVotes && prior.knife!==night.knife) {
        for (const key of ['knifeVotes','knifeFirstVotes','knifeDecider','overtime']) {
          if (!(key in item)) delete night[key]
        }
      }
      if (night.save) night.clash=night.deaths?.find(d=>d.id===night.save)?.cause==='奶穿死' ||
        ((!night.deaths || night.pending) && (clashed(night) || prior?.clash===true))
      nights.set(item.day,night)
    }
  }
  return [...nights.values()].sort((a,b)=>a.day-b.day).map(cleanNight)
}

export const directorNights=view=>view.identities?(view.nights || view.finale?.nights || []):[]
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
    <text y="-4">存活</text><text y="18">${live}/${n}</text></svg>`
  const warning=`<div class="quiet q${quiet}">${icon('空轮')}空轮 ${quiet}/2</div>`
  const order=`<div class="sequence">第 ${view.day} 轮</div>`
  // 本人的余药只由私屏密录呈现。终局翻牌不等同于导演权限。
  let energy=''
  if (view.identities) {
    const group=role=>role==='狼人'?'狼':role==='平民'?'民':'神'
    energy='<div class="factions">'+['狼','神','民'].map((name,i)=>{
      const count=view.alive.filter(id=>group(view.identities[id])===name).length
      const total=Object.values(view.identities).filter(r=>group(r)===name).length
      return `<span>${name} <b>${count}</b>/${total}</span>`
    }).join('')+'</div>'
    if (view.potions && gods.includes('女巫')) energy+='<div class="vials">'+bottles(view.potions)+'</div>'
  }
  return '<div class="overview">'+dial+warning+order+energy+'</div>'
}

// 同一条发言里，多句录音可能重复点名。保留态度变化，合并重复光弦。
export function mentions(list) {
  const unique=new Map()
  for (const {links,speaker,line} of list) {
    if (!links?.length) continue
    const clauses=directStatements(line).flatMap(s=>s.split(/[，,。！!；;\n]/))
      .filter(s=>!/(?:不(?!信)|没|未|别|不能|不要|并非|无法|否认)(?:有|是|敢|会|再|太|能|要|想|去|去过|打算|应该|可以|觉得|认为)*(?:保|相信|金水|怀疑|质疑|踩|查杀|问|对|不信|归票|投)|(?:不是|并非|没有|不算)/.test(s))
    for (const link of links) {
      if (speaker!==link.from || link.to===link.from) continue
      const num=['','一','二','三','四','五','六','七','八','九','十','十一','十二'][link.to]
      const seat=new RegExp('(?:^|[^0-9十])(?:'+Number(link.to)+'|'+num+')号')
      if (clauses.some(s=>seat.test(s))) unique.set([link.from,link.to,link.tone].join('/'),link)
    }
  }
  return [...unique.values()]
}
const flowNames={elect:'竞选',vote:'放逐',revote:'复票',support:'支持',doubt:'质疑',shot:'枪决'}
const filters=[['vote','放逐','放逐初票与复票'],['elect','竞选','警长竞选票'],['heavy','×1.5','警长加权放逐票'],['changed','改投','复票改投'],
  ['support','支持','发言支持'],['doubt','质疑','发言质疑'],['shot','枪决','开枪']]
const nightFilters=[['knife','落刀','狼队落刀'],['guard','守护','守卫守护'],['inspect','查验','预言家查验'],['medicine','救/毒','女巫救治与毒杀']]
function skillArcs(view,night) {
  const arcs=[]
  const {day,knife,knifeSource,guard,check,save,poison}=night
  const seat=role=>view.config.seats.find(({id})=>view.identities[id]===role &&
    !view.history.some(h=>h.day<day && h.gone?.includes(id)))?.id
  const add=(type,role,from,to,label)=>{
    if (from && to) arcs.push({from,to,type,skill:role+' '+from+'号 → '+to+'号 · '+label})
  }
  add('knife','狼队',knifeSource || night.plots?.[0]?.entries[0]?.id || seat('狼人'),knife,'落刀')
  add('guard','守卫',guard?.actor || seat('守卫'),guardTarget(night),'守护')
  if (check) add('inspect','预言家',check.actor || check.id || seat('预言家'),check.target,'查验（'+check.result+'）')
  if (save) add('medicine','女巫',seat('女巫'),save,clashed(night)?'救治（奶穿）':'救治')
  if (poison) add('medicine','女巫',seat('女巫'),poison,'毒杀')
  return arcs
}
function edge(points,{from,to,type,heavy,changed,skill},offset) {
  const a=points[from],b=points[to]
  if (!a || !b) return ''
  const title=skill || from+'号 → '+to+'号 · '+flowNames[type]+(heavy?' ×1.5':'')+(changed?' · 改投':'')
  const group=`<g class="flow ${type}${heavy?' heavy':''}${changed?' changed':''}${skill?' skill filtered':''}" data-from="${from}" data-to="${to}">
    <title>${safe(title)}</title>`
  // 自守、自救或自刀沿圆印内侧回环。
  if (from===to) {
    if (!skill) return ''
    const r=82+offset*24
    return group+`<g transform="translate(${a.x} ${a.y}) rotate(${round(Math.atan2(a.x,-a.y)*180/Math.PI)})">
      <path d="M-19 23C-76 ${r} 76 ${r} 19 23"/><path class="arrow" transform="translate(19 23) rotate(49)" d="M11 -3 L0 0 L11 3"/></g></g>`
  }
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)
  // 顺着切线在圆印外截断，互投的弧线分别在弦的两侧。
  const bend=type==='shot'?0:Math.min(76,len*.15)+offset*34
  const pull=type==='shot'?1:.58
  const c={x:(a.x+b.x)*pull/2-dy/len*bend,y:(a.y+b.y)*pull/2+dx/len*bend}
  const limit=type==='shot'?1:Math.max(1,Math.hypot(c.x,c.y)/172)
  c.x/=limit
  c.y/=limit
  const angle=p=>Math.atan2(c.y-p.y,c.x-p.x)
  const tip=(p,r)=>[round(p.x+Math.cos(angle(p))*r),round(p.y+Math.sin(angle(p))*r)]
  const path=`M${tip(a,29)}${type==='shot'?'L':'Q'+round(c.x)+','+round(c.y)+' '}${tip(b,40)}`
  return group+`<path d="${path}"/>
    <path class="arrow" transform="translate(${tip(b,29)}) rotate(${round(angle(b)*180/Math.PI)})" d="M11 -3 L0 0 L11 3"/></g>`
}
const MODEL_VENDORS=[
  [/^OpenAI\s+(.+)$/i,m=>['OpenAI',m[1]]],
  [/^(GPT-[\d.]+\s+\S+)$/i,m=>['OpenAI',m[1]]],
  [/^(Gemini\s+\S+)$/i,m=>['Google',m[1]]],
  [/^(Claude\s+\S+)$/i,m=>['Anthropic',m[1]]],
  [/^混元\s+Hy4\.1$/i,()=>['腾讯混元','Hy4.1-Flash']],
  [/^混元\s+(.+)$/,m=>['腾讯混元',m[1]]],
  [/^深度\s+DeepSeek$/i,()=>['深度求索','DeepSeek-V4.1-Flash']],
  [/^深度\s+(.+)$/,m=>['深度求索',m[1]]],
  [/^月之暗面\s+Kimi3\.2$/i,()=>['月之暗面','Kimi-K3.2-Flash']],
  [/^月之暗面\s+(.+)$/,m=>['月之暗面',m[1]]],
  [/^通义\s+Qwen4Max$/i,()=>['阿里通义','Qwen4-Max']],
  [/^通义\s+(.+)$/,m=>['阿里通义',m[1]]],
  [/^稀宇\s+MiniMax$/i,()=>['稀宇','MiniMax-M4']],
  [/^稀宇\s+(.+)$/,m=>['稀宇',m[1]]],
  [/^智谱\s+(.+)$/,m=>['智谱',m[1]]],
  [/^字节(豆包.*)$/,m=>['字节跳动',m[1]]]
]
const COMPACT_VENDOR={'腾讯混元':'腾讯','深度求索':'深度','阿里通义':'通义','字节跳动':'字节'}
export function modelParts(name) {
  const raw=String(name || '').trim()
  for (const [pattern,build] of MODEL_VENDORS) {
    const match=raw.match(pattern)
    if (match) {
      const [vendor,model]=build(match)
      return {vendor,model}
    }
  }
  const parts=raw.split(/\s+/)
  return parts.length>1?{vendor:parts.slice(0,-1).join(' '),model:parts.at(-1)}:{vendor:'',model:raw}
}
// 保留型号原文，优先在系列名和版本之间断行。
export function modelLines(name) {
  return safe(name).replace(/^(DeepSeek-|Kimi-|Gemini |Claude |GPT-[\d.]+ )(?=.{4})/,'$1<wbr>')
}

export function substituteLabel(view,id) {
  const models=[...new Set(substitutions(view,id).map(step=>step.actualModel))]
  return models.length?'替补代打 · '+models.join('、'):''
}

export function modelFull(name) {
  const {vendor,model}=modelParts(name)
  return vendor?vendor+' · '+model:model
}
export function modelShort(name) {
  const {vendor,model}=modelParts(name)
  if (!vendor) return model
  return (COMPACT_VENDOR[vendor] || vendor)+' '+model
}
export function constellationGraph(view,day) {
  const {history,config}=view,goal=validate(config).goal
  const nights=directorNights(view)
  const days=[...new Set([...history.filter(h=>h.shot || h.ballot || h.links?.length),...nights].map(h=>h.day))].sort((a,b)=>a-b)
  day=day || days.at(-1) || view.day
  const night=nights.find(n=>n.day===day)
  const events=history.filter(h=>h.day===day),points={}
  const nodes=config.seats.map(({id,model},i)=>{
    const t=i*Math.PI*2/config.n
    const x=round(Math.sin(t)*216),y=round(-Math.cos(t)*216)
    points[id]={x,y}
    // 顶底居中，左右沿径向向外排字，姓名始终在连线与身份印之外。
    const side=Math.abs(x)>100
    const anchor=side?(x>0?'start':'end'):'middle'
    const mx=side?Math.sign(x)*50:0,my=side?4:y<0?-54:60
    const {vendor,model:modelName}=modelParts(model)
    const full=modelFull(model)
    const role=face(view,id),alive=view.alive.includes(id),badge=view.badge===id,human=view.human===id
    const label=[id+' 号',full,role,alive?'在场':'出局',badge?'警长':'',human?'真人':''].filter(Boolean).join(' · ')
    const nameText=vendor
      ? `<text x="${mx}" y="${my}" text-anchor="${anchor}" class="model"><tspan class="vendor-tspan" x="${mx}" dy="-0.35em">${safe(vendor)}</tspan><tspan x="${mx}" dy="1.18em"${modelName.length>12?' textLength="172" lengthAdjust="spacingAndGlyphs"':''}>${safe(modelName)}</tspan></text>`
      : `<text x="${mx}" y="${my}" text-anchor="${anchor}" class="model"${modelName.length>9?' textLength="132" lengthAdjust="spacingAndGlyphs"':''}>${safe(modelName)}</text>`
    return `<g class="star-seat${alive?'':' departed'}" data-profile="${id}" role="button" tabindex="0"
      aria-label="${safe(label)}" transform="translate(${x} ${y})" style="color:${hues[role] || '#afdfe3'}">
      <title>${safe(label)} · 打开档案</title>${circle(33,'class="hit"')}${circle(26,'class="rim"')}${circle(21,'class="seal-in"')}
      <text y="10">${id}</text>${nameText}
      ${badge?glyph('冠',-29,human?19:-18,25):''}${human?glyph('真人',-30,-18,22):''}
      ${role?`<g transform="translate(27 -17)">${circle(14)}${glyph(role,0,0,21)}</g>`:''}</g>`
  }).join('')
  const arcs=mentions(events).map(l=>({...l,type:l.tone==='gold'?'support':'doubt'}))
  for (const {ballot:b} of events) if (b) for (const v of b.votes) {
    if (v.target) arcs.push({from:v.id,to:v.target,type:b.kind,heavy:v.weight===1.5,changed:b.changes?.some(c=>c.id===v.id)})
  }
  for (const {shot} of events) if (shot) arcs.push({from:shot[0],to:shot[1],type:'shot'})
  if (night) arcs.push(...skillArcs(view,night))
  const lanes=new Map()
  const links=arcs.map(link=>{
    const key=link.from+'/'+link.to,i=lanes.get(key) || 0
    lanes.set(key,i+1)
    return edge(points,link,i)
  }).join('')
  const dial=[62,117,170,207,216,226,260].map(r=>circle(r)).join('')+
    Array.from({length:72},(_,i)=>`<path transform="rotate(${i*5})" d="M0 -260v${i%6?5:15}${i%6?'':'M0 -201V-64'}"/>`).join('')
  const selector=roundMenu(days,day)
  const row=list=>'<div>'+list.map(([key,name,title])=>
    `<button class="${key}" data-filter="${key}" title="${title}" aria-pressed="false">${name}</button>`).join('')+'</div>'
  return `<section class="star-map"><header>${icon('星盘')}关系星盘 <small>点席号看档案 · 图例可多选</small>${selector}</header>
    <svg class="constellation" viewBox="-456 -302 912 606" aria-label="第 ${day} 轮关系星盘">
      <g class="orbit">${dial}</g><g class="axis">${glyph(goal,0,-14,38)}<text y="30">${goal}</text></g>${links}${nodes}</svg>
    <div class="legend">${row(filters)}${night?row(nightFilters):''}</div></section>`
}

function voteReasons(b,view,day) {
  if (!view.identities || !view.thoughts?.length) return ''
  const notes=new Map(view.thoughts.filter(t=>t.day===day && t.kind===b.kind).map(t=>[t.id,t]))
  const body=b.votes.map(v=>{
    const t=notes.get(v.id)
    return t?.quote?decisionItem(view,{...t,...v}):''
  }).join('')
  return body?accordion('投票依据 · 仅导演',body,'vote-reasons',true):''
}

export function voteBars(b,view,day=b.day ?? view.history?.find(h=>h.ballot===b)?.day ?? view.day) {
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
    ${accordion(icon('亮票')+'逐席明细',`<table><thead><tr><th>席位</th><th>去向</th><th>权重</th><th>得票</th></tr></thead><tbody>
    ${view.config.seats.map(({id})=>{
      const v=b.votes.find(x=>x.id===id)
      return `<tr><th>${icon(face(view,id))}${id}</th><td>${v?v.target || '弃票':b.excluded.includes(id)?'无票权':'离场'}</td>
        <td>${v?.weight??'—'}</td><td>${b.totals[id] || 0}</td></tr>`
    }).join('')}</tbody></table>`,'breakdown')}${voteReasons(b,view,day)}</div>`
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

const revealed=view=>view.phase==='end' && view.result && view.roles
const causeMarks={刀死:'狼人',毒死:'毒药',奶穿死:'奶穿',放逐:'放逐',枪决:'枪决',幸存:'选中',出局:'离场'}
const camp=role=>role==='狼人'?'wolf':role==='平民'?'folk':'god'
function seal(view,id) {
  const role=face(view,id)
  return `<span class="seal ${camp(role)}" title="${id} 号 · ${safe(role)}"><b class="coin">${id}</b>${icon(role)}</span>`
}

export function mindBadges({action,tags,round,weight}) {
  const ballot=round===2?'加时重投 · ':round===1?'初票 · ':''
  const badge=action?'<span class="mind-action">'+ballot+safe(action)+(weight===1.5?' ×1.5':'')+'</span>':''
  return badge+(tags || []).map(tag=>'<span class="mind-tag">'+safe(tag)+'</span>').join('')
}

// 票型、逐夜与舞台共用座号和行动摘要。身份只认导演投影，终局亮牌不授予读取权。
export function decisionItem(view,note) {
  const {id,quote}=note
  const role=view.identities?.[id],seat=view.config.seats[id-1]
  if (!role || !seat || !quote) return ''
  return `<article class="decision-item"><div class="mind-heading">
    <span class="mind-seat">${seal(view,id)}${safe(role)}</span>
    <span class="mind-model" title="${safe(modelFull(seat.model))}">${safe(seat.model)}</span>
    ${mindBadges(note)}</div><p>${safe(quote)}</p></article>`
}

function losses(view,nights) {
  const lost=new Map()
  for (const {day,deaths} of nights) {
    for (const {id,cause} of deaths || []) lost.set(id,{day,cause})
  }
  for (const {shot,title,gone,day} of view.history) {
    if (shot) lost.set(shot[1],{day,cause:'枪决'})
    else if (title.includes('放逐')) for (const id of gone || []) lost.set(id,{day,cause:'放逐'})
    else if (title.includes('黎明')) for (const id of gone || []) {
      if (!lost.has(id)) lost.set(id,{day,cause:'出局'})
    }
  }
  return lost
}

export function directorRoster(view) {
  if (!view.identities) return ''
  const lost=losses(view,directorNights(view))
  const cards=view.config.seats.map(({id,model})=>{
    const role=view.identities[id],badge=view.badge===id,alive=view.alive.includes(id)
    const {day,cause}=lost.get(id) || {}
    const fate=alive?'存活':day?day+'轮 · '+cause.replace('奶穿死','奶穿'):'出局'
    const {vendor,model:modelName}=modelParts(model)
    const replacement=substituteLabel(view,id)
    const hint=[id+'号',role,modelFull(model),replacement,badge?'警长':'',fate,'打开角色档案'].filter(Boolean).join(' · ')
    return `<button data-profile="${id}" data-cause="${safe(alive?'存活':cause || '出局')}" title="${safe(hint)}">
      <strong style="color:${hues[role]}">${seal(view,id)}${safe(role)}</strong>
      ${vendor?`<em class="card-vendor">${safe(vendor)}</em>`:''}
      <small>${modelLines(modelName)}</small><span>${safe(fate)}</span>
      ${replacement?`<em class="substitute">${safe(replacement)}</em>`:''}
      ${badge?icon('警徽'):''}</button>`
  })
  return '<div class="seat-strip" aria-label="全席身份与存活状态">'+cards.join('')+'</div>'
}

function wolfPlots(view,plots) {
  if (!plots?.length) return ''
  const body=plots.map(({round,entries})=>`<section><h4>第 ${safe(round)} 轮${round===3?' · 密谋加时':''}</h4>`+
    entries.map(({id,text})=>`<div><strong>${seal(view,id)}${safe(modelFull(view.config.seats[id-1].model))}</strong>
      <p>${safe(text)}</p></div>`).join('')+'</section>').join('')
  const title=plots.length===1 && plots[0].entries.length===1?'孤狼密谋':'狼队密谋'
  return accordion(icon('狼人')+title+'（'+plots.length+' 轮）',body,'wolf-plots')
}

function knifeNotes({knifeVotes:votes,knifeFirstVotes:first,knifeDecider:judge,knife,overtime}) {
  if (!first && !votes) return ''
  const line=(title,list)=>'<div><b>'+title+'</b>'+safe(describeKnives(list,' · '))+'</div>'
  let body=first?line('初票分歧',first):''
  if (votes) {
    let title='刀票'
    if (first || overtime) {
      const outcome=judge?'仍平票 · 队序'+safe(judge)+'号裁决':!knife?'全弃':votes.every(v=>v.target===knife)?'统一':'最高票落刀'
      title='加时重投'+outcome
    }
    body+=line(title,votes)
  }
  return '<div class="knife-notes">'+body+'</div>'
}

function nightReasons(view,{day,reasons}) {
  const items=[]
  for (const kind of ['knife','guard','check','medicine']) {
    const notes=reasons?.[kind]
    if (notes) items.push(...(kind==='knife'?notes:[notes]))
    else if (view.thoughts) items.push(...view.thoughts.filter(t=>t.day===day && t.kind===kind))
  }
  const body=items.map(note=>decisionItem(view,note)).join('')
  return body?'<section class="night-reasons"><h4>夜间决策依据 · 仅导演</h4>'+body+'</section>':''
}

export function nightCard(view,night,summary=false) {
  if (!view.identities) return ''
  const {day,knife,check,save,poison,pending,deaths,plots}=night
  const guard=guardTarget(night)
  const result=pending?'<span class="pending">进行中</span>':!deaths?'':deaths.length?
    deaths.map(({id,cause})=>`<span class="loss">${icon(causeMarks[cause])}${id}号 ${safe(cause)}</span>`).join(''):
    '<span class="peace">'+icon('金水')+'平安夜</span>'
  const actions=[]
  const add=(mark,verb,id,prefix='',extra='')=>actions.push(`<span class="act" data-action="${mark}">${icon(mark)}${verb}${id?' → '+prefix+seal(view,id):''}${extra}</span>`)
  if (knife!=null) add('狼人',knife?'狼人落刀':'狼队空刀',knife)
  if (guard!=null) add('守卫',guard?'守卫守护':'空守',guard)
  if (check) add('预言家','预言家查验',check.target,'',`<b class="${check.result==='查杀'?'hit':'clear'}">${icon(check.result)}${safe(check.result)}</b>`)
  if (save) add('解药','女巫解药',save,'救')
  if (poison) add('毒药','女巫毒药',poison,'毒')
  if (clashed(night)) add('奶穿','同守同救 · 奶穿')
  if (summary) for (const h of view.history) {
    if (h.day!==day) continue
    if (h.shot) add('枪决','猎人开枪',h.shot[1])
    else if (h.title.includes('放逐')) for (const id of h.gone || []) add('放逐','白天放逐',id)
  }
  const dialogue=wolfPlots(view,plots)
  const chips=(actions.length?'<div class="actions">'+actions.join('')+'</div>':'')+knifeNotes(night)
  const reasons=nightReasons(view,night)
  return `<article class="night-card" data-night="${day}"><header><strong>${icon('轮次')}第 ${day} 夜</strong>${result}</header>
    ${summary?chips+reasons+dialogue:dialogue+reasons+chips}</article>`
}

export const matchRatings=view=>revealed(view)?currentRatings(view):null
const awardAttr=r=>r.title?' data-award="'+safe(r.title.toLowerCase())+'"':''
const scoreMark=r=>`<span class="rating-score">${safe(r.score)} · ${safe(r.grade)}</span>`
const honorMark=r=>r.title?`<span class="honor-mark">${icon(r.title==='MVP'?'冠':'勋章')}${safe(r.title)}</span>`:''
const ratingTags=r=>`<span class="chips">${r.tags.map(t=>'<span>'+safe(t)+'</span>').join('')}</span>`

export function finaleMvp(view,ratings=matchRatings(view)) {
  if (!revealed(view) || !ratings) return ''
  const honors=[ratings.mvp,ratings.svp].filter(Boolean).map(id=>{
    const r=ratings.seats[id],replacement=substituteLabel(view,id)
    return `<button class="honor" data-profile="${safe(id)}"${awardAttr(r)} title="打开 ${safe(id)} 号角色档案">
      ${honorMark(r)}
      <span class="rating-line"><b class="coin">${safe(id)}</b><strong>${safe(modelFull(r.model))}</strong>${safe(r.role)}
        ${ratingTags(r)}${scoreMark(r)}</span>
      <span class="rating-comment">${replacement?`<b class="substitute">${safe(replacement)}</b> · `:''}${safe(r.comment)}</span></button>`
  })
  return '<div class="honors" aria-label="本局 MVP 荣誉榜">'+honors.join('')+'</div>'
}

export function profileRating(view,id) {
  const r=matchRatings(view)?.seats[id]
  if (!r) return ''
  return `<section class="profile-rating"${awardAttr(r)}>
    <div class="rating-line">本局评分 ${scoreMark(r)}${honorMark(r)}${ratingTags(r)}</div>
    <p class="rating-comment">${safe(r.comment)}</p>
    ${substituteLabel(view,id)?`<p class="substitute">${safe(substituteLabel(view,id))}</p>`:''}
    ${view.finale?.executions?.[id]?.length?accordion('本席实际执行通道',
      view.finale.executions[id].map(step=>`<p>第 ${step.day} 轮 · ${safe(ACTIONS[step.kind]?.[0] || step.kind)}${step.polish?'润色':''} · ${safe(step.actualProvider)} / ${safe(step.actualModel)} · ${safe(step.effectiveEffort)}${step.crossModelSubstituted?' · 替补代打':step.fallbackUsed?' · 同型号备援':''}</p>`).join(''),'execution-log'):''}</section>`
}

export function finaleRoster(view,ratings=matchRatings(view)) {
  if (!revealed(view)) return ''
  const lost=losses(view,nightRecords(view))
  const cards=view.config.seats.map(({id,model})=>{
    const role=view.roles[id],alive=view.alive.includes(id)
    const r=ratings.seats[id]
    const {cause,day}=alive?{cause:'幸存'}:lost.get(id) || {cause:'出局'}
    const fate=cause==='枪决'?'猎人枪决':cause==='放逐'?day+'天放逐':day?day+'夜'+cause.replace('奶穿死','奶穿'):cause
    const {vendor,model:modelName}=modelParts(model)
    const hint=[id+' 号',modelFull(model),role,r.title,r.score+' 分',r.grade,r.comment,'打开角色档案'].filter(Boolean).join(' · ')
    return `<button class="fate-card ${camp(role)}" data-profile="${id}" data-cause="${safe(cause)}"${awardAttr(r)}
      title="${safe(hint)}">
      <span class="insignia"><b class="coin">${id}</b>${icon(role)}</span>
      <strong>${safe(role)}</strong>
      ${vendor?`<em class="card-vendor">${safe(vendor)}</em>`:''}
      <small>${modelLines(modelName)}</small>
      ${scoreMark(r)}
      ${substituteLabel(view,id)?`<span class="substitute">${safe(substituteLabel(view,id))}</span>`:''}
      <span class="fate">${icon(causeMarks[cause])}${safe(fate)}</span></button>`
  })
  return `<div class="roster" aria-label="全席身份与命运" style="--count:${cards.length}">${cards.join('')}</div>`
}

function legacyNight(view,line) {
  const marks={守:'守卫',验:'预言家',救:'解药',毒:'毒药',刀:'狼人',...causeMarks}
  return line.split(/[　；]+/).map(text=>{
    const mark=text.match(/刀死|毒死|奶穿死|守|验|救|毒|刀/)?.[0]
    const body=text.split(/(\d+\s*号)/).map(part=>{
      const id=Number(part.match(/^(\d+)\s*号$/)?.[1])
      return view.roles[id]?seal(view,id):safe(part)
    }).join('')
    return '<span class="legacy">'+icon(marks[mark] || '轮次')+body+'</span>'
  }).join('')
}

export function finaleNights(view) {
  if (!revealed(view)) return ''
  const action=(mark,verb,id,extra='')=>`<span class="act" data-action="${mark}">${icon(mark)}${verb}${id?' → '+seal(view,id):''}${extra}</span>`
  return nightRecords(view).map(({day,knife,guard,check,save,poison,deaths,legacy,clash})=>{
    const result=!deaths?'':deaths.length?deaths.map(({id,cause})=>
      `<span class="loss">${seal(view,id)}${icon(causeMarks[cause])}${safe(cause)}</span>`).join(''):
      '<span class="peace">'+icon('金水')+'平安夜</span>'
    const actions=legacy?legacyNight(view,legacy):[
      action('狼人',knife?'刀':'空刀',knife),
      guard && action('守卫','守',guard),
      check && action('预言家','验',check.target,`<b class="${check.result==='查杀'?'hit':'clear'}">${icon(check.result)}${safe(check.result)}</b>`),
      save && action('解药','救',save),
      clashed({clash,deaths}) && action('奶穿','同守同救奶穿'),
      poison && action('毒药','毒',poison)
    ].filter(Boolean).join('')
    return `<article class="night-card" data-night="${day || ''}"><header><strong>${icon('轮次')}${day?'第 '+day+' 夜':'夜间记录'}</strong>${legacy?'':result}</header>
      <div class="actions">${actions}</div></article>`
  }).join('')
}

// 只读取已结算的票箱、开枪与放逐记录。警徽公告没有独立的来源字段，限定公告类型后再解析。
export function finaleTurns(view) {
  if (!revealed(view)) return ''
  const seat=id=>seal(view,id)
  const turns=[]
  for (const {day,title,line,shot,ballot:b,speaker,gone} of view.history) {
    const row=(mark,label,body)=>turns.push(`<article class="turn"><header><small>第 ${day} 天</small>${icon(mark)}${label}</header>
      <div class="actions">${body}</div></article>`)
    if (b) {
      const scores=Object.entries(b.totals).sort((a,b)=>b[1]-a[1]).map(([id,total])=>
        `<span class="act">${seat(id)} ${total} 票</span>`).join('')
      row('亮票',{elect:'竞选票',vote:'放逐初票',revote:'复票'}[b.kind],scores || (b.votes.length?'全员弃票':'无人有票权'))
      if (b.changes?.length) row('改票','复票改投',b.changes.map(({id,target})=>
        `<span class="act">${seat(id)} → ${target?seat(target):icon('弃票')+'弃票'}</span>`).join(''))
    } else if (shot) row('枪决','猎人开枪',seat(shot[0])+' → '+seat(shot[1]))
    else if (gone && title.includes('放逐')) row('放逐',gone.length?'放逐':'平安日',gone.map(seat).join(''))
    else if (speaker && /对质|对决/.test(title)) {
      row('对质',title.includes('对质')?'焦点对质':'平票对决',seat(speaker)+'<span class="statement">'+safe(line)+'</span>')
    } else if (!speaker && /警徽|警长/.test(title)) {
      const ids=Array.from(line.matchAll(/(\d+)\s*号/g),m=>+m[1])
      if (line.includes('交徽') && ids.length===2) row('警徽','交徽',ids.map(seat).join(' → '))
      else if (line.includes('撕徽') && ids.length===1) row('撕徽','撕徽',seat(ids[0]))
      else if (line.includes('当选') && ids.length===1) row('冠','警长加冕',seat(ids[0]))
      else row('警徽','警徽',safe(line))
    }
  }
  return turns.join('')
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
  const {history,roles,alive,quiet,result}=view,nights=nightRecords(view)
  const awards=[]
  const add=(mark,title,fact)=>awards.push(`<article class="medal"><i>${icon(mark)}</i><div><strong>${title}</strong><small>${safe(fact)}</small></div></article>`)
  const shot=history.find(h=>h.shot)?.shot
  if (shot) add('枪决','一枪定音',shot[0]+' 号击中 '+shot[1]+' 号')
  const version=matchRatings(view)?.version
  const saved=nights.find(n=>protectedGood(n,roles,'save',version))
  const poison=nights.find(n=>n.poison && n.deaths?.some(d=>d.id===n.poison && d.cause==='毒死'))
  const check=nights.find(n=>n.check?.result==='查杀')?.check
  const seer=check?.id ?? view.config.seats.find(s=>roles[s.id]==='预言家')?.id
  const guard=nights.find(n=>protectedGood(n,roles,'guard',version))
  if (saved) add('解药','妙手回春','第 '+saved.day+' 夜救下 '+saved.save+' 号')
  if (poison) add('毒药','绝命毒剂','第 '+poison.day+' 夜毒杀 '+poison.poison+' 号')
  const pivotal=history.find(({ballot})=>pivotalVote(ballot))
  if (pivotal) add('警徽','铁血警徽','第 '+pivotal.day+' 轮半票影响领先')
  if (check && seer) add('预言家','星瞳破局',seer+' 号查出 '+check.target+' 号')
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

// 合集只接收导演接口发布的聚合结果。节点颜色表示胜方，纵向位置只表示本局 MVP 的得分。
export function seriesTrend(matches) {
  const n=matches.length,split=Math.floor(n/2),width=Math.max(1120,n*98)
  const scores=matches.map(m=>m.mvp.score)
  const low=Math.min(...scores),span=Math.max(1,Math.max(...scores)-low)
  const x=i=>round(width*(i+.5)/n)
  const points=scores.map((score,i)=>[x(i),round(151-81*(score-low)/span)])
  const cut=round(split*width/n)
  const line='M'+points.join(' L')
  return `<div class="series-plot"><svg class="series-trend" viewBox="0 0 ${width} 232"
    style="min-width:${n*.95}rem" role="img" aria-label="逐局胜方、轮数与 MVP 得分走势">
    <defs><linearGradient id="series-mist" x2="0" y2="1"><stop stop-color="#96dcca" stop-opacity=".18"/>
      <stop offset="1" stop-color="#96dcca" stop-opacity="0"/></linearGradient></defs>
    ${split?`<g class="series-split"><path d="M${cut} 10V223" stroke="currentColor" stroke-dasharray="4 7"/>
      <text x="${cut-16}" y="24" text-anchor="end">前半程</text><text x="${cut+16}" y="24" text-anchor="start">后半程</text></g>`:''}
    <path d="${line}V171H${x(0)}Z" fill="url(#series-mist)"/>
    <path d="${line}" fill="none" stroke="#d9e8db" stroke-width="2" stroke-linejoin="round"/>
    ${matches.map(({matchNo,result,days,mvp},i)=>{
      const [cx,cy]=points[i]
      return `<g transform="translate(${cx} 0)" data-result="${safe(result)}">
        <title>第 ${matchNo} 局 · ${safe(result)} · ${days} 轮 · ${safe(modelFull(mvp.model))} ${mvp.score} 分</title>
        <path d="M0 ${cy}V167" stroke="currentColor" stroke-opacity=".5" stroke-dasharray="3 5"/>
        <circle cy="${cy}" r="12" fill="currentColor" opacity=".18"/><circle cy="${cy}" r="6" fill="currentColor"/>
        <text y="${cy-17}">${mvp.score}</text><text y="193">第 ${matchNo} 局</text><text y="222">${days} 轮</text></g>`
    }).join('')}</svg></div>`
}

export const percent=value=>value==null?'—':round(value*100)+'%'
const modelLabel=row=>`<strong>${safe(modelFull(row.model))}</strong>${row.effort?` <small>${safe(row.effort)}</small>`:''}`

export function seriesPodium(board) {
  return '<div class="series-podium">'+board.slice(0,3).map(row=>`<article data-rank="${row.rank}">
    <header><span>${icon(row.rank===1?'冠':'勋章')}${['冠军','亚军','季军'][row.rank-1]}</span>
      <small>MVP ${row.mvp}　SVP ${row.svp}</small></header>
    <div class="podium-model">${modelLabel(row)}</div>
    <div class="podium-stats">综合 <b>${row.powerScore.toFixed(1)}</b> ${safe(row.grade)} <small>原始均分 ${row.rawAvgScore.toFixed(1)}</small>
      <span>胜率 ${percent(row.winRate)}</span></div>
    ${row.lesson?`<p>「${safe(row.lesson)}」</p>`:''}</article>`).join('')+'</div>'
}

export function seriesLeaderboard(board) {
  const camp=(name,rate,wins,games,avg)=>games?
    `<td title="${name}均分 ${avg.toFixed(1)}">${percent(rate)} <small class="camp-count">${wins}/${games}</small><small class="camp-avg">均 ${avg.toFixed(1)}</small></td>`:'<td>—</td>'
  const breakdown=row=>{
    const parts=[`均衡 ${row.balancedScore.toFixed(1)}`,`荣誉 +${row.honorBonus.toFixed(2)}`]
    if (Number.isFinite(row.stabilityBonus)) {
      parts.push(`稳定 ${row.stabilityBonus>0?'+':''}${row.stabilityBonus.toFixed(1)}`)
    }
    return parts.join(' · ')
  }
  return `<div class="series-board-wrap"><table class="series-board" aria-label="综合实力排行榜"><thead><tr>
    <th>名次</th><th>模型与档位</th><th>综合实力分</th><th>总胜率</th><th>好人胜率</th><th>狼人胜率</th>
    <th>MVP / SVP</th><th>最高 / 最低</th><th>高频标签</th></tr></thead>
    <tbody>${board.map(row=>`<tr data-rank="${row.rank}">
      <td>${row.rank}</td><th scope="row">${modelLabel(row)}${row.matchesPlayed<row.games?`<small> ${row.matchesPlayed} 局 · ${row.games} 席次</small>`:''}</th>
      <td title="${safe(breakdown(row))}"><div class="series-score"><i style="--score:${row.powerScore}%"></i>${row.powerScore.toFixed(1)}<b>${safe(row.grade)}</b>
        <small>原始 ${row.rawAvgScore.toFixed(1)}</small></div></td>
      <td>${percent(row.winRate)}</td>${camp('好人',row.goodRate,row.goodWins,row.goodGames,row.goodAvg)}
      ${camp('狼人',row.wolfRate,row.wolfWins,row.wolfGames,row.wolfAvg)}
      <td><span class="series-mvp">${row.mvp}</span> / <span class="series-svp">${row.svp}</span></td>
      <td>${row.maxScore} / ${row.minScore}</td>
      <td>${row.topTags.slice(0,2).map(tag=>`<span>${safe(tag)}</span>`).join('')}</td></tr>`).join('')}</tbody></table></div>`
}
