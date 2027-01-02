import {COATS_BY_GENDER,hasLastWords,preset,seatGender} from './protocol.js'
import {minimum} from './cues.js'

// 仅摘录已结清的裁判记录，永远不从发言提取出局、票型或身份。
export function publicTrail(history=[]) {
  const exits=new Map(),facts=[]
  const numbers=ids=>ids.map(id=>id+'号').join('/')
  for (const {day,title,speaker,ballot,gone,shot,line} of history) {
    if (speaker) continue
    if (shot) {
      exits.set(shot[1],day+'天枪决')
      facts.push(day+'天 '+shot[0]+'号枪决'+shot[1]+'号')
    } else if (gone && /黎明$|放逐$/.test(title)) {
      const dawn=title.endsWith('黎明')
      for (const id of gone) exits.set(id,day+(dawn?'夜亡':'天放逐'))
      facts.push(day+(dawn?'夜 ':'天 ')+(gone.length?numbers(gone)+(dawn?'出局':'被放逐'):dawn?'平安夜':'平安日'))
    } else if (ballot?.leaders.length>1) {
      const leaders=ballot.leaders
      const who=leaders.length>3?leaders.length+'席':numbers(leaders)
      facts.push(day+'天 '+who+({elect:'竞选',vote:'',revote:'复票'})[ballot.kind]+'平票')
    } else if (/警长$|警徽$/.test(title)) facts.push(day+'天 '+line.replace(/。$/,''))
  }
  const recent=facts.slice(-3)
  if (recent.join(' · ').length>31) recent.splice(0,recent.length-2)
  return {exits,text:recent.join(' · ')}
}

const words=new Intl.Segmenter('zh-CN',{granularity:'word'})
const trailing=/^[，。！？、；：…,.!?」”）】]$/
// 通用中文词典会把“预言家”切成两词，先锁定席号和本局常用称谓。
export function captionBreaks(text) {
  const chars=Array.from(text),cuts=[]
  const joined=new Set()
  for (const {index,0:term} of text.matchAll(/预言家|女巫|守卫|猎人|平民|狼人|查杀|金水|奶穿|警徽|解药|毒药|[一二三四五六七八九十\d]+号/g)) {
    for (let i=1;i<term.length;i++) joined.add(index+i)
  }
  let end=0
  for (const {segment,index} of words.segment(text)) {
    end+=Array.from(segment).length
    if (trailing.test(chars[end]) || joined.has(index+segment.length)) continue
    cuts.push(end)
  }
  return {chars,cuts}
}

// 可用宽度用 rem，正文在 1rem 下实测。沿用分句的禁断规则，优先在标点后换行。
export function captionLayout(text,available,measure) {
  const width=measure(text)
  const single=Math.min(.86,available/width)
  if (single>=.54) return {lines:[text],size:single}
  const {chars,cuts}=captionBreaks(text)
  const stops=cuts.slice(0,-1).map(i=>({
    i,x:measure(chars.slice(0,i).join('')),penalty:/[，。！？、；：]/.test(chars[i-1])?0:.6
  }))
  if (!stops.length) return {lines:[text],size:single}
  function balance(rows,limit) {
    const lines=[]
    let start=0,x=0,widest=0
    for (let left=rows;left>1;left--) {
      const target=x+(width-x)/left
      const cost=stop=>Math.abs(stop.x-target)+stop.penalty
      const choices=stops.slice(0,stops.length-left+2).filter(stop=>stop.i>start)
      const cut=choices.reduce((a,b)=>cost(a)<=cost(b)?a:b)
      lines.push(chars.slice(start,cut.i).join(''))
      widest=Math.max(widest,cut.x-x)
      start=cut.i
      x=cut.x
    }
    lines.push(chars.slice(start).join(''))
    return {lines,size:Math.min(limit,available/Math.max(widest,width-x))}
  }
  const two=balance(2,.62)
  return two.size<.42 && stops.length>=2?balance(3,.42):two
}

// 优先在句末和逗号后翻页，无标点时按词边界分镜。原文与录音时间轴保持不变。
export function pages(text) {
  const {chars,cuts}=captionBreaks(text),parts=[]
  let start=0,index=0
  while (chars.length-start>28) {
    let sentence,clause,word
    while (index<cuts.length && cuts[index]<=start+28) {
      word=cuts[index++]
      const last=chars[word-1]
      if (/[。！？；.!?」”]/.test(last)) sentence=word
      else if (/[，、：,…]/.test(last)) clause=word
    }
    const cut=sentence>=start+12?sentence:clause || sentence || word || start+28
    parts.push(chars.slice(start,cut).join(''))
    start=cut
  }
  if (start<chars.length) parts.push(chars.slice(start).join(''))
  return parts
}

// 与 DirectorPace 的 displayMs 同步，阅读预算属于整幕，按原文长度分给各页。
export function readingMs(f) {
  const text=f.dialogue?f.dialogue.map(d=>d.text).join(''):f.line
  return Math.max(minimum[f.fx] || 1600,1000*(Math.max(text?.length || 0,f.quote?.length || 0)/6+.6))
}

// 分句只提供时间锚点。按顺序在原文中定位朗读文字，保留换行、标签与未朗读的标点。
export function speechScript(f) {
  const line=f.line || (f.thinking?'等待定案。':'')
  // 十二席名单与结论同屏，席位之间只折行，不拆成提词页。
  if (line && (f.phase==='run' || f.phase==='stay')) return [{text:line,cue:0}]
  const split=text=>Array.from(text).length>36 || /[\r\n]/.test(text)?pages(text):[text]
  if (!f.audio || !f.cues?.length) return split(line).map(text=>({text}))
  const anchors=[0]
  let cursor=0
  for (const [,caption] of f.cues.slice(0,-1)) {
    for (const char of caption) {
      if (/\s/.test(char)) continue
      const next=line.indexOf(char,cursor)
      if (next<0) continue
      cursor=next+char.length
    }
    if (cursor<=anchors.at(-1) || cursor>=line.length) break
    anchors.push(cursor)
  }
  // 票型播报等旁白可能长于屏幕原文，此时依原文分页并按比例映射媒体时间。
  if (anchors.length!==f.cues.length) {
    const pieces=split(line)
    return pieces.map((text,i)=>{
      const position=i*f.cues.length/pieces.length
      return {text,cue:Math.floor(position),fraction:position%1}
    })
  }
  return anchors.flatMap((start,cue)=>{
    const source=line.slice(start,anchors[cue+1])
    let offset=0
    return split(source).map(text=>{
      const fraction=offset/Math.max(1,source.length)
      offset+=text.length
      return {text,cue,fraction}
    })
  })
}

// 舞台坐标以较短的适配轴为准，宽屏向两侧延展，窄屏向上下延展。
export function viewport(width,height,dpr=1) {
  const unit=Math.min(width/1920,height/1080)
  return {unit,w:width/unit,h:height/unit,y:height/unit*552/1080,
    pixels:[Math.min(Math.round(width*dpr),3840),Math.min(Math.round(height*dpr),2160)]}
}

export function layout(n,width=1920) {
  if (n===7) return [146,369,664,944,1201,1482,1764].map(x=>x*width/1920)
  const inset=n>9?128:145
  return Array.from({length:n},(_,i)=>(inset+i*(1920-inset*2)/(n-1))*width/1920)
}

export const baseHeight=(n,i)=>Math.min(168,2160/n-28)-[0,8,2,3,7,0,3,6,1,4,6,3][i]
export const raisedHeight=n=>Math.min(220,2120/n)
const defaultCoats=preset(12).seats.map(seat=>'coat-'+seat.coat)
const nightPoses={plot:'wolf',knife:'wolf',inspect:'seer',save:'witch',clash:'witch',poison:'witch',guard:'guard'}

export function seatCoat(f,id) {
  if (!f) return defaultCoats[id-1]
  const seats=f.config?.seats ?? []
  const seat=seats[id-1],gender=seatGender(seat),coats=COATS_BY_GENDER[gender]
  if (coats.includes(seat?.coat)) return 'coat-'+seat.coat
  // 老录像只记录了声线。按同一性别的出场次序轮选，离场或跳幕不改变背影。
  let index=0
  for (let i=0;i<id-1;i++) if (seatGender(seats[i])===gender) index++
  return 'coat-'+coats[index%coats.length]
}

export const idlePose=(id,f)=>({asset:seatCoat(f,id),mirror:0,active:false})

// 已公告离场的席位先等候应有的遗言，避免空衣在下一幕重新站起。
function awaitingLast(f,id) {
  if (hasLastWords(f.phase,f.day)) return f.gone?.includes(id)
  if (!['last','turn','ready'].includes(f.phase)) return false
  const batch=f.history.findLastIndex(h=>h.gone)
  if (!f.history[batch]?.gone.includes(id)) return false
  const death=f.history[batch]
  const phase=death.title.endsWith('放逐')?'exile':'dawn'
  return death.day===f.day && !death.shot && hasLastWords(phase,death.day) &&
    !f.history.slice(batch+1).some(h=>h.speaker===id)
}

// 只消费 project 的快照。平票取已揭晓的并列席，绝不从暗票或身份表猜测。
export function poseFor(f,id,cue=0) {
  const rest=(f.alive.includes(id) || awaitingLast(f,id))?idlePose(id,f):{asset:'empty',mirror:0,active:false}
  const pose=(name,to)=>{
    const female=seatGender(f.config?.seats?.[id-1])==='female'
    const suffix=name==='witch'?(female?'':'-m'):(female?'-f':'')
    return {asset:'pose-'+name+suffix,active:true,mirror:Number(to && to!==id?to<id:id>(f.config.n+1)/2)}
  }
  if (f.phase==='night') {
    if (!f.observer?.role || f.human || f.seat || !f.reflectionSeat) return rest
    const name=nightPoses[f.fx]
    if (name && (id===f.reflectionSeat || (name==='wolf' && f.pack?.includes(id)))) return pose(name,f.target)
    return rest
  }
  if (f.phase==='shot' && f.shot?.[0]===id) return pose('hunter',f.shot[1])
  const target=f.links?.find(l=>l.from===id && (l.cue===undefined || l.cue===cue))?.to
  if (f.phase==='last' && f.speaker===id) return pose('last',target)
  if (f.phase==='focus' || f.phase==='pk') {
    const group=f.pair || f.ballots.at(-1)?.leaders
    if (group?.includes(id)) {
      const opponent=id===f.speaker?group.find(other=>other!==id):f.speaker
      return pose('duel',opponent)
    }
  }
  if (['speak','campaign','pk'].includes(f.phase) && id===f.speaker)
    return pose(id===3 || id===f.badge?'speak-scarlet':'speak-noir',target)
  return rest
}

export function cameraGoal(f,xs,width) {
  const focus=xs.filter((_,i)=>poseFor(f,i+1).active)
  if (!focus.length) return {zoom:1,pan:0}
  const center=focus.reduce((a,x)=>a+x,0)/focus.length
  const amount=xs.length>=10 ? .032 : focus.length>1 ? .041 : f.shot ? .056 : .048
  return {zoom:1+amount,pan:(width/2-center)*amount*.44}
}

export function spriteBounds({width,height,anchorX},x,h,mirror) {
  const w=h*width/height
  return {x:x-w*(mirror?1-anchorX:anchorX),w,h}
}
