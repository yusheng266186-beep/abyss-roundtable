import {mappedAudio} from './replay-director.js'
import {fetchAsset} from './assets.js'
import {project} from './protocol.js'
import {icon,safe} from './icons.js'
import {speeds,toggle} from './controls.js'
import {modelFull} from './charts.js'

const nodes={night:'入夜',dawn:'黎明',reveal:'揭票',shot:'开枪',exile:'放逐',end:'终局'}
const skills={plot:'密谋',knife:'落刀',guard:'守护',inspect:'查验',save:'解药',poison:'毒药',clash:'奶穿'}
const speeches={speak:'发言',focus:'对质',pk:'平票对决',campaign:'竞选发言',last:'遗言'}

// 预取失败只代表缓存缺席。私密路径在读缓存和发请求之前都按当前投影核验。
export async function replayAudio(director,path,frame,observer,signal) {
  const headers={}
  if (path===frame.observer?.audio || /\/d-\d+-0\.wav$/.test(path)) {
    if (!observer || frame.phase!=='night' || path!==frame.observer?.audio || !(director.replayKey || director.audioUrls?.[path]) ||
        !/^\/voice\/[\w-]+\/d-\d+-0\.wav$/.test(path) || path.split('/')[2]!==frame.game) return
    headers['X-Replay-Session']=director.replayKey
  }
  const cached=director.audio.get(path)
  if (cached?.size) return cached
  let blob
  if ((director.audioUrls || director.offlineUrls) && path.startsWith('/voice/')) {
    blob=await mappedAudio(director,path,signal)
  } else {
    const response=await fetchAsset(path,signal,headers)
    if (!response.ok) return
    blob=await response.blob()
  }
  signal.throwIfAborted()
  if (!blob?.size) return
  director.audio.set(path,blob)
  return blob
}
function plainPass(f) {
  return ['speak','focus','pk','campaign'].includes(f.phase) && f.line==='过' &&
    !f.gone?.length && !f.shot && !f.result && !f.target && (!f.fx || ['speech','duel'].includes(f.fx))
}

export function timeline(d,observer,privateSeat=false,options={}) {
  const list=[]
  for (const [index,f] of d.frames.entries()) {
    if (f.seat?.turn && privateSeat) {list.push({index});continue}
    if (f.phase==='turn') continue
    if (index && !f.result && (options.skipWait && ['ready','waiting'].includes(f.phase) ||
        options.skipPass && plainPass(f))) continue
    let mark=nodes[f.phase]
    if (f.phase==='night') {
      const entry=d.frames[index-1]?.phase!=='night'
      const canSee=observer && !f.human && !f.seat
      if (!canSee && !entry) continue
      mark=(canSee && skills[f.observer?.fx]) || (entry?nodes.night:undefined)
    }
    list.push({index,day:f.day,mark})
  }
  return list
}

// 终局判决和稍后送达的复盘共用一次翻牌，直接落在含最新复盘的终局快照。
export function replaySteps(director,observer,options) {
  const list=timeline(director,observer,false,options)
  return list.filter((step,i)=>step.mark!==nodes.end || list[i+1]?.mark!==nodes.end)
}

// 过滤只改变可访问幕次。原始帧序号不变，距离相同时优先下一幕。
export function nearestStep(steps,index) {
  const next=steps.findIndex(step=>step.index>=index)
  if (next<0) return steps.length-1
  if (next>0 && index-steps[next-1].index<steps[next].index-index) return next-1
  return next
}

// 两轨各自编号。先折叠导演轨多出的夜行，按公开幕次核对发言人，再兼容缺帧旧录像。
export function correspondingIndex(source,replay) {
  const current=source.frame
  const shared=timeline(replay,false)
  const matches=step=>{
    const f=replay.frames[step.index]
    return f.day===current.day && f.phase===current.phase && f.speaker===current.speaker && f.kind===current.kind
  }
  const same=shared[source.index]
  if (same && matches(same)) return same.index
  const candidates=shared.filter(matches)
  const distance=({index})=>Math.abs((replay.frames[index].seq ?? index)-(current.seq ?? source.index))
  return (candidates.length?candidates:shared).reduce((best,step)=>distance(step)<distance(best)?step:best).index
}

export function transport() {
  return '<div class="quick-nav"><div class="rounds" role="group" aria-label="轮次快跳"></div>'+
    toggle('skipWait','跳过等待')+'<button data-do="jumpEnd" hidden>'+icon('卷宗')+'直达复盘馆</button></div>'+
    '<div class="transport"><button data-do="playReplay" aria-label="演播或暂停"></button>'+
    '<output></output><div class="track"><input type="range" min="1" step="1" aria-label="演播时间轴">'+
    '<span class="preview" aria-hidden="true"></span><div class="marks"></div></div>'+speeds()+toggle('pin','固定时间条')+'</div>'
}

function stepLabel(steps,position,observer,director,privateSeat) {
  const step=steps[position-1]
  const f=project(director.frames[step.index],observer,privateSeat)
  const when='第 '+f.day+(f.phase==='night'?' 夜':' 天')
  const who=f.speaker || f.source
  const seat=who?who+'号 ':''
  const mark=f.phase==='night' && f.fx==='night'?nodes.night:step.mark
  const title=speeches[f.phase] && f.speaker?seat+modelFull(f.config.seats[f.speaker-1].model)+' '+speeches[f.phase]:
    seat+(mark || f.title.replace(/^第 \d+ [夜天] · /,''))
  return '第 '+position+' 幕 · '+when+' · '+title
}

export function previewStep(track,steps,position,observer,director,privateSeat) {
  const bubble=track.querySelector('.preview')
  bubble.textContent=stepLabel(steps,position,observer,director,privateSeat)
  bubble.style.left=(position-1)*100/Math.max(1,steps.length-1)+'%'
  return bubble.textContent
}

export function roundButtons(steps) {
  const days=new Map()
  steps.forEach(({day},i)=>{if (day>0 && !days.has(day)) days.set(day,i+1)})
  return [...days].map(([day,position])=>
    '<button data-round-jump="'+safe(day)+'" data-mark="'+position+'">第 '+safe(day)+' 轮</button>').join('')
}

export function updateReplayTransport(root,{director,observer,current,steps,auto,privateSeat}) {
  const {frame}=director
  const bar=root.querySelector('.transport')
  const input=bar.querySelector('input')
  input.max=steps.length
  input.value=current
  input.disabled=steps.length===1
  input.style.setProperty('--progress',(current-1)*100/Math.max(1,steps.length-1)+'%')
  bar.querySelector('output').textContent=current+' / '+steps.length+' 幕'
  input.setAttribute('aria-valuetext',stepLabel(steps,current,observer,director,privateSeat))
  const play=bar.querySelector('[data-do=playReplay]')
  play.innerHTML=icon(auto?'pause':'auto')
  play.disabled=!!(frame.seat?.turn || frame.result)
  const marks=bar.querySelector('.marks')
  const key=[frame.game,observer,steps.map(s=>s.index).join(',')].join('/')
  if (key!==marks.dataset.key) {
    input.parentElement.classList.remove('previewing')
    bar.querySelector('.preview').textContent=''
    marks.dataset.key=key
    marks.style.setProperty('--intervals',Math.max(1,steps.length-1))
    root.querySelector('.rounds').innerHTML=roundButtons(steps)
    root.querySelector('[data-do=jumpEnd]').hidden=!steps.some(step=>step.mark===nodes.end)
    marks.innerHTML=steps.map(({mark,day},i)=>mark?'<button data-mark="'+(i+1)+'" data-event="'+mark+
      '" style="left:'+i*100/Math.max(1,steps.length-1)+'%" aria-label="第 '+safe(day)+' 轮 · '+mark+' · 第 '+(i+1)+' 幕"></button>':'').join('')
  }
  for (const button of root.querySelectorAll('[data-round-jump]')) {
    const active=+button.dataset.roundJump===frame.day
    if (active && button.getAttribute('aria-current')!=='true') button.scrollIntoView({block:'nearest',inline:'nearest'})
    button.setAttribute('aria-current',active)
  }
}
