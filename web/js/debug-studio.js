// 演练台只索引裁判快照。公开时间轴合并整夜，自定义盲猜局只回看已到达的幕。
import {validate,GODS,project} from './protocol.js'
import {examples,simulations} from './sim-scenarios.js'
import {Director} from './mock-director.js'
import {icon} from './icons.js'
import {highlights} from './panels.js'
import {accordion,lock,locks,speeds,toggle} from './controls.js'

const nodes={night:'入夜',dawn:'黎明',reveal:'揭票',shot:'开枪',end:'终局'}
export function timeline(d,observer,privateSeat=false) {
  const list=[]
  for (const [index,f] of d.frames.entries()) {
    if (!observer && d.mode==='custom' && index>d.furthest) break
    const entry=f.phase==='night' && d.frames[index-1]?.phase!=='night'
    if (f.seat?.turn && privateSeat) list.push({index})
    else if (f.phase!=='turn' && (observer || f.phase!=='night' || entry)) {
      list.push({index,day:f.day,mark:f.phase==='night'&&!entry?undefined:nodes[f.phase]})
    }
  }
  return list
}

export function audit(frame,view) {
  const {goal,errors}=validate(frame.config)
  const tests=[
    ['身份倒影',view.reflectionRole===null && view.reflectionSeat===null && view.observer.role===null],
    ['身份表',!view.identities && (!view.roles || view.phase==='end')],
    ['药瓶',!view.potions],['心声',!view.thoughts && !view.quote && !view.detail],
    ['私屏',!view.seat],
    ['暗投',view.phase!=='waiting' || (!view.ballots.some(b=>b.kind===view.kind) && !view.locked && !view.target)],
    ['夜行',frame.phase!=='night' || (view.fx==='night' && view.line==='天黑了。' &&
      !['source','target','pack','dialogue','speaker','pair','inspectResult','clash','audio','links','cues','thinking'].some(k=>k in view))]
  ]
  return {goal,tests,valid:!errors.length,isolated:tests.every(([,ok])=>ok)}
}

const roles=['狼人',...GODS,'平民']
const outcomes=new Map()

export function studio() {
  const finales=[
    ['classic','破晓','好人胜','薄雾破晓'],
    ['red','血月','狼人胜','血月噬湖'],
    ['draw','冰封','连续空轮','静湖和局']
  ].map(([mode,mark,result,title])=>
    `<button data-finale="${mode}"><i>${icon(mark)}</i><span>${result} · ${title}</span>
      <small>${examples[mode].n} 人局　${icon('auto')}播放终局</small></button>`).join('')
  const matches=simulations.map(([mode,title])=>{
    if (!outcomes.has(mode)) outcomes.set(mode,new Director(mode).frames.at(-1).result)
    const end={'好人胜':'破晓','狼人胜':'血月','和局':'和局'}[outcomes.get(mode)]
    const goal=validate(examples[mode]).goal
    return '<button data-sim="'+mode+'"><em class="coin">'+examples[mode].n+'</em>'+title+
      '<small>'+icon(goal)+goal+'<b data-end="'+end+'">'+end+'</b></small></button>'
  }).join('')
  return '<h3>'+icon('勋章')+'三大终局大戏 · 一键直达演示</h3><div class="finales">'+finales+'</div>'+
    '<p class="hint">选择终局或完整剧本将离开本局。下列 5–12 人剧本从首夜自动演播。</p>'+
    '<div class="simulations">'+matches+'</div>'+transport()
}

export function screening(current) {
  const reflection=roles.map(role=>'<button data-role="'+role+'">'+icon(role)+role+'</button>').join('')
  return '<div class="rehearse"><strong>倒影试映</strong>'+reflection+
    '<small>试映或切换分镜将离开本局</small></div>'+highlights(current)+
    accordion(icon('审计')+'共屏投影与规则审计<span></span>',
      '<p></p><div class="lamps"></div>','audit')
}

export function transport() {
  return '<div class="transport"><button data-do="playStudio" aria-label="演播或暂停"></button>'+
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

export function updateStudio(root,{director,observer,current,steps,auto,privateSeat}) {
  const {frame,mode}=director
  for (const b of root.querySelectorAll('[data-sim]')) b.setAttribute('aria-pressed',b.dataset.sim===mode)
  const bar=root.querySelector('.transport')
  const input=bar.querySelector('input')
  input.max=steps.length
  input.value=current
  input.disabled=steps.length===1
  input.style.setProperty('--progress',(current-1)*100/Math.max(1,steps.length-1)+'%')
  bar.querySelector('output').textContent=current+' / '+steps.length+' 幕'
  input.setAttribute('aria-valuetext',previewStep(input.parentElement,steps,current,observer,director,privateSeat))
  const play=bar.querySelector('[data-do=playStudio]')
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

export function updateAudit(root,{frame,view,observer,enabled,current}) {
  const details=root.querySelector('.audit')
  const reason=locks(frame,observer).reflection
  for (const b of root.querySelectorAll('[data-role]')) {
    lock(b,reason,'试映'+b.dataset.role+'倒影')
    b.setAttribute('aria-pressed',enabled && view.reflectionRole===b.dataset.role)
  }
  const shared=!observer && !view.seat
  const {goal,tests,valid,isolated}=audit(frame,shared?view:project(frame,false))
  const label=observer?'上帝透视':view.seat?'本席私屏':frame.seat?'真人共屏':'学生盲猜'
  const summary=details.querySelector('summary span')
  summary.textContent=label+'　·　'+(shared?(isolated?'绝对隔离通过':'隔离异常'):valid?'板子合法':'板子异常')
  summary.className=isolated && valid?'pass':'fail'
  details.querySelector('p').textContent='第 '+current+' 幕　'+view.title+'　·　在场 '+view.alive.length+' / '+frame.config.n+' 席　·　'+
    goal+'　·　'+(valid?'板子合法':'板子异常')+'　·　倒影 '+(view.reflectionRole?view.reflectionSeat+' 号 '+view.reflectionRole:'无')
  details.querySelector('.lamps').innerHTML=tests.map(([name,ok])=>
    '<span class="'+(ok?'pass':'fail')+'"><i></i>'+name+icon(ok?'审计':'离场')+'</span>').join('')
}
