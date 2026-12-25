import {preset,validate,SELF,GODS,ids,numbers,project,isSpeech,label,connect,totals,describeBallot} from './protocol.js'
import {Director,examples,arrange} from './mock-director.js'
import {mountLake,layout,raisedHeight} from './salt-lake-gl.js'

const $=selector=>document.querySelector(selector)
const stage=$('#stage'), sheet=$('#sheet'), voice=$('#voice'), human=$('#human')
const stream=new URLSearchParams(location.search).get('stream')
const lake=await mountLake($('#lake'),$('#mist'))
let director,frame,view,god=true,panel='',pending=false,send,scale=1
let draft,assigned=0,noticeTimer,hideTimer,captionTimer
const safe=text=>String(text).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const shortList=list=>list.join('、')
const prefersBlind=()=>frame?.seat || !god
function fit() {
  scale=Math.min(innerWidth/1920,innerHeight/1080)
  stage.style.transform='scale('+scale+') translate(-50%,-50%)'
}
fit()
addEventListener('resize',fit)
function notice(message) {
  $('#notice').textContent=message
  $('#notice').classList.add('show')
  clearTimeout(noticeTimer)
  noticeTimer=setTimeout(()=>$('#notice').classList.remove('show'),2100)
}

// 在语义停顿处分镜，正文与历史记录不截断。镜头只翻字幕，不推进回合。
export function pages(text) {
  const chars=Array.from(text), parts=[]
  while (chars.length>38) {
    const rest=chars.slice(0,38)
    let cut=rest.findLastIndex((c,i)=>i>=24 && /[。！？；]/.test(c))
    if (cut<0) cut=rest.findLastIndex((c,i)=>i>=24 && /[，、：]/.test(c))
    parts.push(chars.splice(0,cut<0?35:cut+1).join(''))
  }
  if (chars.length) parts.push(chars.join(''))
  return parts
}
const ruler=document.createElement('canvas').getContext('2d')
function caption(box,eyebrow,text,detail='',immediate=false) {
  if (!text) {box.replaceChildren();return}
  const lower=box.id==='below'
  box.classList.toggle('detailed',!!detail)
  const old=box.querySelector('.caption:not(.past)')
  if (old?.dataset.text===text && old.querySelector('h2').textContent===eyebrow && !detail) return
  if (immediate) box.replaceChildren()
  else if (old) {
    old.classList.add('past')
    old.addEventListener('animationend',()=>old.remove(),{once:true})
  }
  const part=document.createElement('div')
  part.className='caption'
  part.dataset.text=text
  const chars=Array.from(text)
  const max=lower?159:152
  let lines=[text]
  if (chars.length>14) {
    const mid=chars.length/2
    let cut=Math.ceil(mid), cost=Infinity
    const words=new Intl.Segmenter('zh-CN',{granularity:'word'}).segment(text)
    for(let i=Math.floor(mid*.6);i<=Math.ceil(mid*1.4);i++) {
      if (/[，。！？、」”]/.test(chars[i])) continue
      const value=Math.abs(i-mid)+(/[，。！？、]/.test(chars[i-1])?0:2.6)+(words.containing(i)?.index===i?0:1.6)
      if (value<cost) {cost=value;cut=i}
    }
    lines=[chars.slice(0,cut).join(''),chars.slice(cut).join('')]
  }
  ruler.font='900 100px '+getComputedStyle(box).fontFamily
  const width=Math.max(...lines.map(x=>ruler.measureText(x).width-x.length*1.5-(/[，。！？]$/.test(x)?44:0)))
  const size=Math.floor(Math.min(max,lines.length===2?(lower?(detail?68:98):73):max,(lower?906:900)*100/width))
  const format=x=>/[，。！？]$/.test(x)?safe(x.slice(0,-1))+'<span style="display:inline-block;width:.46em">'+safe(x.slice(-1))+'</span>':safe(x)
  part.innerHTML='<h2>'+safe(eyebrow)+'</h2><p style="font-size:'+size+'px">'+lines.map(format).join('\n')+'</p>'+
    (detail?'<small>'+safe(detail)+'</small>':'')
  box.append(part)
}
function publicLine(text) {
  const eyebrow=view.phase==='night' && view.speaker?'仅导演':view.result?'胜负':view.speaker?'公开':'公告'
  caption($('#surface'),eyebrow,text,'',!!prefersBlind() && view.phase==='night')
}
function stop() {
  voice.pause()
  clearInterval(captionTimer)
}
function replay() {
  stop()
  if (!view.audio) {
    const parts=pages(view.line)
    let index=0
    publicLine(parts[0])
    if (parts.length>1) captionTimer=setInterval(()=>{
      publicLine(parts[++index])
      if (index===parts.length-1) clearInterval(captionTimer)
    },4700)
    return
  }
  voice.currentTime=0
  voice.play().catch(e=>{if (e.name!=='AbortError') notice('点按台词或按 R 播放语音')})
}
function sync() {
  if (voice.paused || !view.cues) return
  const cue=view.cues.findLast(c=>c[0]<=voice.currentTime)
  if (cue) publicLine(cue[1])
}
voice.addEventListener('timeupdate',sync)
voice.addEventListener('playing',sync)
voice.addEventListener('ended',()=>{if(view.still) publicLine(view.still)})
$('#surface').onclick=()=>{ if (!panel) replay() }

function standings(f) {
  const results=f.ballots || []
  let html=''
  for (const b of results) {
    const compact=results.length>1 || Object.keys(b.totals).length>2
    const prefix=results.length>1?(b.kind==='vote'?'初票　':'复票　'):''
    html+='<p class="'+(compact?'compact':'')+'">'+prefix+safe(totals(b))+'</p>'
  }
  if (results.length===2) {
    const edits=results[1].votes.filter(v=>results[0].votes.find(a=>a.id===v.id)?.target!==v.target)
    if (edits.length) html+='<p class="changes">'+edits.map(v=>v.id+'号改'+(v.target?'投'+v.target+'号':'弃票')).join('　')+'</p>'
  }
  $('#scores').innerHTML=html
  for (const line of $('#scores').children) {
    if (line.scrollWidth>920) line.style.fontSize=parseFloat(getComputedStyle(line).fontSize)*910/line.scrollWidth+'px'
  }
  $('#order').textContent=f.phase==='speak'?(f.direction===1?'顺行':'逆行')+'　'+f.order.join(' → '):''
}
function seats(f) {
  const xs=layout(f.config.n)
  const holder=$('#seats')
  if (holder.childElementCount!==xs.length) holder.replaceChildren(...xs.map(()=>document.createElement('div')))
  xs.forEach((x,i)=>{
    const id=i+1,node=holder.children[i],alive=f.alive.includes(id),speaking=id===f.speaker
    const role=f.roles?.[id]
    const y=(speaking || f.pair?.includes(id))?552-raisedHeight(xs.length)-76:302+Math.max(0,xs.length-9)*6
    node.className='seat'+(alive?'':' gone')+(speaking?' speaking':'')
    node.style.left=Math.min(1785,Math.max(135,x))+'px'
    if (!speaking) node.style.left=x+'px'
    node.style.top=y+'px'
    node.style.fontSize=speaking && xs.length>=10?'51px':''
    const mark=speaking?id+'号'+(f.phase==='last'?'遗言':f.phase==='night'?'行动':'发言'):id
    let status=''
    if (f.phase==='waiting' && f.voters.includes(id) && f.locked) status=f.locked.includes(id)?'已锁定':'思考中'
    if (f.phase==='reveal') {
      const vote=f.ballots.at(-1).votes.find(v=>v.id===id)
      status=vote?(vote.target?'投 '+vote.target+'号'+(vote.weight===1.5?' · 1.5票':''):'弃票'):alive?'无票权':''
    }
    node.innerHTML='<b>'+mark+'</b>'+(f.badge===id?'<span class="badge">警长</span>':'')+
      (role || status?'<span style="top:'+(720-y)+'px;animation-delay:'+(role?i*.035:0)+'s" class="'+(role?'role':'state')+
        (role==='狼人'?' wolf':'')+'">'+safe(role || status)+'</span>':'')
  })
}
function visual(f) {
  stage.classList.toggle('night',f.phase==='night')
  if ($('h1').textContent!==f.title) {
    $('h1').textContent=f.title
    $('h1').animate([{opacity:.25,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:360,easing:'ease-out'})
  }
  standings(f)
  seats(f)
  lake(f)
}
function render(next,autoplay=false,keepVoice=false) {
  if (!keepVoice) {
    stop()
    clearTimeout(noticeTimer)
    $('#notice').classList.remove('show')
    $('#notice').textContent=''
  }
  frame=next
  if (director && god && next.observer) director.exposed=true
  view=project(next,god)
  const f=view
  visual(f)
  $('#below').classList.toggle('left',!!(f.speaker && layout(f.config.n)[f.speaker-1]>970))
  caption($('#below'),'心声',f.quote,f.detail,!f.quote)
  $('#surface').classList.toggle('audio',!!f.audio)
  if (!keepVoice) {
    publicLine(f.still || pages(f.line)[0])
    if (f.audio) {
      voice.src=f.audio
      if (autoplay) replay()
    } else if (f.line.length>38) replay()
  } else if (!f.audio) publicLine(pages(f.line)[0])
  $('#report').innerHTML=f.result?'<b>湖下真相</b><p>'+f.recap.map(safe).join('</p><p>')+'</p>':
    f.phase==='reveal'?'<p>'+safe(describeBallot(f.ballots.at(-1)))+'</p>':''
  $('[data-do="view"]').innerHTML=(prefersBlind()?'上帝透视':'学生盲猜')+' <kbd>G</kbd>'
  $('[data-do="view"]').disabled=!!f.seat
  $('[data-do="next"]').disabled=!!stream || !!f.seat?.turn || !!f.result
  $('[data-do="back"]').disabled=!!stream || director.index===0
  $('[data-do="replay"]').disabled=!f.audio && f.line.length<=38
  if (!keepVoice) renderHuman()
}
function advance(by) {
  if (stream || panel) return
  if (frame.seat?.turn && by>0) {human.hidden=false;notice('请先完成本席选择');return}
  const list=director.frames
  let index=director.index+by
  // 公开视角将整夜合并为一幕，不泄露私下有几次动作。
  if (prefersBlind() && frame.phase==='night' && !frame.seat?.turn) {
    while (list[index]?.phase==='night' && !list[index].seat?.turn) index+=by
  }
  if (prefersBlind() && by<0 && list[index]?.phase==='night') {
    while (list[index-1]?.phase==='night') index--
  }
  const next=director.seek(index)
  if (next!==frame) render(next,by>0 && !!next.audio && !next.still)
}

const scenes=[
  ['开局','classic',f=>f.day===1],
  ['白天发言','classic',f=>f.day===2 && f.speaker===4],
  ['平票对决','classic',f=>f.phase==='pk'],
  ['暗投','classic',f=>f.day===2 && f.phase==='waiting'],
  ['揭票','classic',f=>f.day===2 && f.phase==='reveal'],
  ['双狼密谋','classic',f=>f.observer?.pair],
  ['猎人开枪','extra',f=>f.phase==='shot'],
  ['警长竞选','extra',f=>f.phase==='run'],
  ['焦点对质','extra',f=>f.phase==='focus'],
  ['真人纠错','guard',f=>f.seat?.turn,8],
  ['终局','classic',f=>f.result],
  ['和局','draw',f=>f.result],
  ['十二席','full',f=>f.phase==='ready']
]
$('#scenes').innerHTML=scenes.map(([name],i)=>'<button data-scene="'+i+'">'+name+'</button>').join('')
function jump(index,autoplay=true) {
  if (stream) return
  closeSheet()
  bars()
  const [,mode,match,id]=scenes[index]
  director=new Director(mode,examples[mode],id)
  const chosen=director.seek(director.frames.findIndex(match))
  for(const button of $('#scenes').children) button.classList.toggle('current',+button.dataset.scene===index)
  render(chosen,autoplay && !chosen.still)
}
function bars(which) {
  clearTimeout(hideTimer)
  for(const name of ['scenes','bar']) $('#'+name).classList.toggle('visible',name===which)
  if (which) hideTimer=setTimeout(()=>bars(),4100)
}
function closeSheet() {
  sheet.hidden=true
  stage.classList.remove('setup')
  if (panel==='setup') visual(view)
  panel=''
}
const closeButton='<button class="close" data-do="close">收起　×</button>'
function log() {
  const {config:c,history,seat,recap}=view
  const intro=c.n+' 席 · '+c.wolves+' 狼 · '+shortList(c.gods)+' · '+c.villagers+' 民 · '+validate(c).goal+
    '　自救 '+c.self+'　警长'+(c.sheriff?'开':'关')+'　对质'+(c.focus?'开':'关')
  sheet.innerHTML=closeButton+'<h2>公开记录</h2><p>'+safe(intro)+'</p>'+
    history.map(h=>'<small>'+safe(h.title)+(h.speaker?'　'+h.speaker+' 号':'')+'</small><p>'+safe(h.line)+'</p>').join('')+
    (recap?'<h2>终局复盘</h2><p>'+recap.map(safe).join('<br>')+'</p>':'')+
    (seat?'<h2>仅本席可见 · '+seat.id+'号 '+safe(seat.role)+'</h2><p>'+safe(seat.rights || '')+'<br>'+seat.records.map(safe).join('<br>')+'</p>':'')
  sheet.scrollTop=sheet.scrollHeight
}
function setup() {
  stage.classList.add('setup')
  visual({title:'组局 · '+draft.n+' 人',config:draft,phase:'setup',alive:ids(draft.n)})
  const {errors,goal}=validate(draft)
  const opt=(key,v,selected,text=v)=>'<button class="'+(selected?'selected':'')+'" data-key="'+key+'" data-value="'+v+'">'+text+'</button>'
  sheet.innerHTML=closeButton+'<h2>盐湖之下</h2>　重新发牌 · 本机仅接管一席'+
    '<div class="row"><strong>预设人数</strong>'+ids(8).map(i=>opt('n',i+4,draft.n===i+4)).join('')+
    '<strong class="split">狼人</strong><input aria-label="狼人" type="number" data-count="wolves" min="1" max="4" value="'+draft.wolves+'">'+
    '<strong>平民</strong><input aria-label="平民" type="number" data-count="villagers" min="1" max="6" value="'+draft.villagers+'">'+
    '<strong class="split">神职</strong>'+GODS.map(x=>opt('gods',x,draft.gods.includes(x))).join('')+'</div>'+
    '<div class="row"><strong>女巫自救</strong>'+SELF.map(x=>opt('self',x,draft.self===x)).join('')+
    '<strong class="split">可选规则</strong>'+opt('focus',1,draft.focus,'焦点对质')+opt('sheriff',1,draft.sheriff,'警长')+'</div>'+
    '<div id="cast-list">'+draft.seats.map(({id,model,voice})=>opt('seat',id,assigned===id,
      '<span>'+id+'</span>'+(assigned===id?'真人接管':safe(model))+'<small>'+safe(voice)+'</small>')).join('')+'</div>'+
    '<div class="row"><span id="valid">'+(errors.length?errors.join('，'):goal+'　'+draft.wolves+' 狼 · '+draft.gods.length+' 神 · '+draft.villagers+' 民')+
    '</span><button class="submit" data-do="start" '+(errors.length?'disabled':'')+'>开启新局 →</button></div>'
}
function open(name) {
  if (panel===name) return closeSheet()
  closeSheet()
  bars()
  sheet.className=panel=name
  sheet.hidden=false
  if (name==='log') log()
  else if (name==='join') {
    sheet.innerHTML=closeButton+'<h2>真人接管</h2>　继承本席记录与已定选择，本局只可接管一席。<div class="row">'+
      view.alive.map(id=>'<button data-join="'+id+'">'+id+'号 · '+safe(view.config.seats[id-1].model)+'</button>').join('')+'</div>'
  }
  else {
    draft=arrange(structuredClone(frame.config))
    assigned=frame.seat?.id || 0
    setup()
  }
}
sheet.oninput=e=>{
  if (e.target.dataset.count) {
    draft[e.target.dataset.count]=Number(e.target.value)
    const {errors,goal}=validate(draft)
    $('#valid').textContent=errors.join('，') || goal+'　'+draft.wolves+' 狼 · '+draft.gods.length+' 神 · '+draft.villagers+' 民'
    $('[data-do="start"]').disabled=!!errors.length
  }
}
sheet.onclick=e=>{
  if (e.target.dataset.join) {
    const next=director.takeOver(Number(e.target.dataset.join))
    closeSheet()
    render(next)
    notice('已接管 '+next.seat.id+' 号 · '+next.seat.role+'　按 L 查看本席记录')
    return
  }
  const el=e.target.closest('[data-key]')
  if (!el) return
  const {key,value}=el.dataset
  if (key==='n') {
    draft={...arrange(preset(+value)),self:draft.self,sheriff:draft.sheriff,focus:draft.focus}
    if (assigned>draft.n) assigned=0
  } else if (key==='seat') assigned=assigned===+value?0:+value
  else if (key==='gods') {
    draft.gods=draft.gods.includes(value)?draft.gods.filter(g=>g!==value):[...draft.gods,value]
  } else if (key==='self') draft.self=value
  else draft[key]=!draft[key]
  setup()
}

let selected
function renderHuman() {
  const seat=view.seat,turn=seat?.turn
  human.hidden=!turn
  selected=null
  pending=false
  if (!turn) {human.replaceChildren();return}
  const speech=isSpeech(turn.kind)
  human.innerHTML='<h2>'+seat.id+'号 · '+safe(seat.role)+' · '+safe(turn.label)+'</h2><small>'+safe(turn.audience)+
    '　按 L 查阅本席记录</small><p>'+safe(seat.records.at(-1) || '仅本席可见')+'</p>'+
    (speech?'<textarea placeholder="输入本次正文，或选择过"></textarea>':'')+
    '<div class="choices">'+turn.choices.map((c,i)=>'<button data-option="'+i+'">'+safe(label(c))+'</button>').join('')+'</div>'+
    '<p id="error">'+safe(turn.error || turn.reason || '')+'</p><div class="row"><input id="note" placeholder="本席私记（可选）">'+
    (!stream?'<button class="test" data-do="illegal">模拟非法提交</button>':'')+
    '<button class="submit" data-do="send">确认定案 →</button></div>'
  if (speech) {
    const text=human.querySelector('textarea')
    text.oninput=()=>human.querySelector('[data-option="1"]').click()
  }
}
human.onclick=e=>{
  const i=e.target.dataset.option
  if (i===undefined) return
  selected=view.seat.turn.choices[i]
  for (const b of human.querySelectorAll('[data-option]')) b.classList.toggle('selected',b===e.target)
}
async function decide(illegal) {
  if (pending || !view.seat?.turn) return
  const choice=illegal?{action:'越权'}:{...selected}
  if (choice.action==='发言') choice.text=human.querySelector('textarea').value
  const note=$('#note').value
  if (stream) {
    pending=true
    try {await send(choice,note)} catch (err) {pending=false;notice(err.message)}
    return
  }
  const res=director.decide(choice,note)
  if (res.error) {
    $('#error').textContent='第 '+res.attempts+' 次退回 · '+res.error+'　还可提交 '+(3-res.attempts)+' 次'
  } else {
    render(director.frame)
    notice(res.fallback?'第三次非法，按规则定案为「'+label(res.choice)+'」':'本席已定案')
  }
}
const actions={
  back:()=>advance(-1),next:()=>advance(1),replay,
  mute:()=>{voice.muted=!voice.muted;$('[data-do="mute"]').innerHTML=(voice.muted?'开声':'静音')+' <kbd>M</kbd>';notice(voice.muted?'已静音':'已开声')},
  full:()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>notice('当前浏览器未开放全屏')),
  view:()=>{
    if (view.seat || panel==='setup') return
    god=!god
    render(frame,false,true)
    notice(god?'上帝透视':'学生盲猜')
  },
  setup:()=>{if (!stream) open('setup')},log:()=>open('log'),close:closeSheet,
  start:()=>{
    if (stream || validate(draft).errors.length) return
    closeSheet()
    director=new Director('custom',draft,assigned)
    render(director.frame)
    if (assigned) notice('你是 '+assigned+' 号 · '+view.seat.role+'　按 L 查看本席记录')
  },
  human:()=>{
    if (frame.seat) {
      if (frame.seat.turn) human.hidden=!human.hidden
      else open('log')
    } else if (!stream && director.mode==='custom') {
      if (director.canJoin) open('join')
      else notice(director.exposed?'本局已查看隔离信息，不能接管':'请在最新一幕的行动结清后接管')
    } else if (!stream) jump(9)
  },
  scenes:()=>{if(!stream) bars($('#scenes').classList.contains('visible')?null:'scenes')},
  illegal:()=>decide(true),send:()=>decide(false)
}
const keys={ArrowLeft:'back',ArrowRight:'next',' ':'next',r:'replay',m:'mute',s:'setup',l:'log',h:'human',g:'view',f:'full',Tab:'scenes'}
document.addEventListener('keydown',e=>{
  if (e.key==='Escape') {closeSheet();bars();document.activeElement.blur();return}
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || /INPUT|TEXTAREA/.test(e.target.tagName)) return
  if ($('#scenes').classList.contains('visible') && ['ArrowRight','ArrowLeft','Enter'].includes(e.key)) {
    e.preventDefault()
    const buttons=[...$('#scenes').children]
    const index=buttons.indexOf($('#scenes .current'))
    if (e.key==='Enter') jump(Math.max(0,index))
    else {
      const next=(index+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length
      buttons.forEach((b,i)=>b.classList.toggle('current',i===next))
      bars('scenes')
    }
    return
  }
  const action=keys[e.key.length===1?e.key.toLowerCase():e.key]
  if (action && frame) {
    e.preventDefault()
    if (!e.repeat) actions[action]()
  }
})
stage.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if (b?.dataset.do && frame) actions[b.dataset.do]()
  if (b?.dataset.scene) jump(+b.dataset.scene)
})
stage.addEventListener('pointermove',e=>{
  const y=(e.clientY-stage.getBoundingClientRect().top)/scale
  if (y>1050 || e.target.closest('#bar')) bars('bar')
  else if (!stream && !panel && (y<26 || e.target.closest('#scenes'))) bars('scenes')
  else if (y>115 && y<960) bars()
})
stage.addEventListener('pointerleave',()=>bars())
stage.addEventListener('pointerdown',e=>{
  if (e.pointerType==='touch' && !e.target.closest('button,aside')) bars('bar')
})
if (stream) {
  for(const action of ['setup','scenes']) $('[data-do="'+action+'"]').hidden=true
  send=connect(stream,f=>{render(f,true);if (panel==='log') log()},notice)
} else jump(2,false)
