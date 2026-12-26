import {project} from './protocol.js'
import {icon} from './icons.js'
import {speeds,toggle} from './controls.js'

const nodes={night:'入夜',dawn:'黎明',reveal:'揭票',shot:'开枪',end:'终局'}
export function timeline(d,observer,privateSeat=false) {
  const list=[]
  for (const [index,f] of d.frames.entries()) {
    const entry=f.phase==='night' && d.frames[index-1]?.phase!=='night'
    if (f.seat?.turn && privateSeat) list.push({index})
    else if (f.phase!=='turn' && (observer || f.phase!=='night' || entry)) {
      list.push({index,day:f.day,mark:f.phase==='night'&&!entry?undefined:nodes[f.phase]})
    }
  }
  return list
}

export function transport() {
  return '<div class="transport"><button data-do="playReplay" aria-label="演播或暂停"></button>'+
    '<output></output><div class="track"><input type="range" min="1" step="1" aria-label="演播时间轴">'+
    '<span class="preview"></span><div class="marks"></div></div>'+speeds()+toggle('pin','固定时间条')+'</div>'
}

export function previewStep(track,steps,position,observer,director,privateSeat) {
  const step=steps[position-1]
  const title=step.mark || project(director.frames[step.index],observer,privateSeat).title
  const bubble=track.querySelector('.preview')
  bubble.textContent='第 '+position+' 幕 · '+title
  bubble.style.left=(position-1)*100/Math.max(1,steps.length-1)+'%'
  return bubble.textContent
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
  input.setAttribute('aria-valuetext',previewStep(input.parentElement,steps,current,observer,director,privateSeat))
  const play=bar.querySelector('[data-do=playReplay]')
  play.innerHTML=icon(auto?'pause':'auto')
  play.disabled=!!(frame.seat?.turn || frame.result)
  const marks=bar.querySelector('.marks')
  const key=[frame.game,observer,steps.length].join('/')
  if (key!==marks.dataset.key) {
    marks.dataset.key=key
    marks.innerHTML=steps.map(({mark,day},i)=>mark?'<button data-mark="'+(i+1)+'" data-event="'+mark+
      '" style="left:'+i*100/Math.max(1,steps.length-1)+'%" title="第 '+day+' 轮 · '+mark+' · 第 '+(i+1)+' 幕" aria-label="第 '+day+' 轮'+mark+'"></button>':'').join('')
  }
}
