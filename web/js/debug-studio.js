// 演练台只索引裁判快照。公开时间轴合并整夜，自定义盲猜局只回看已到达的幕。
import {validate,GODS,project} from './protocol.js'
import {examples,simulations} from './sim-scenarios.js'
import {scenes,Director} from './mock-director.js'
import {icon} from './icons.js'
import {heading,safe} from './panels.js'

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
      !['source','target','pack','speaker','pair','inspectResult','clash','audio','links','cues'].some(k=>k in view))]
  ]
  return {goal,tests,valid:!errors.length,isolated:tests.every(([,ok])=>ok)}
}

const actions=[
  ['夜行',[0,1,2,3,4,5,6,7,8]],
  ['白昼',[9,10,11,12,13,14,15]],
  ['票决',[16,17,18,19,20,21,22]],
  ['终局',[24,25,26]]
]
const roles=['狼人',...GODS,'平民']
const outcomes=new Map()

export function studio() {
  const matches=simulations.map(([mode,title])=>{
    if (!outcomes.has(mode)) outcomes.set(mode,new Director(mode).frames.at(-1).result)
    const end={'好人胜':'破晓','狼人胜':'血月','和局':'和局'}[outcomes.get(mode)]
    const goal=validate(examples[mode]).goal
    return '<button data-sim="'+mode+'"><em class="coin">'+examples[mode].n+'</em>'+title+
      '<small>'+icon(goal)+goal+'<b data-end="'+end+'">'+end+'</b></small></button>'
  }).join('')
  const reflection=roles.map(role=>'<button data-role="'+role+'">'+icon(role)+role+'</button>').join('')
  return heading('debug','调试演练','离线模拟 · 选局从首夜演播，试映将离开本局')+
    '<div class="simulations">'+matches+'</div>'+transport()+
    '<div class="rehearse"><strong>倒影</strong>'+reflection+'<button data-do="reflection" class="mirror-state"></button></div>'+
    actions.map(([name,indices])=>'<div class="rehearse"><strong>'+name+'</strong>'+indices.map(i=>
      '<button data-scene="'+i+'">'+scenes[i][0].replace('平票对决 · 3 号与 5 号','平票对决').replace('真人点选纠错 · 私屏','私屏纠错')+'</button>').join('')+'</div>').join('')+
    '<section id="audit"><details><summary>'+icon('审计')+'共屏投影审计　<span></span></summary><div></div></details><div class="lamps"></div></section>'
}

export function transport() {
  return '<div class="transport"><button data-do="playStudio" aria-label="演播或暂停"></button>'+
    '<output></output><div class="track"><input type="range" min="1" step="1" aria-label="演播时间轴"><div class="marks"></div></div>'+
    [0.5,1,2].map(v=>'<button data-speed="'+v+'">'+v+'×</button>').join('')+
    '<button data-do="pin" title="固定或收起时间条">'+icon('pin')+'<span></span></button></div>'
}

export function updateStudio(root,{frame,view,observer,enabled,current,steps,pinned,speed,auto,mode}) {
  const bar=root.querySelector('.transport')
  const input=bar.querySelector('input')
  input.max=steps.length
  input.value=current
  input.disabled=steps.length===1
  const title=steps[current-1]?.mark
  bar.querySelector('output').textContent=current+' / '+steps.length+' 幕'
  input.setAttribute('aria-valuetext','第 '+current+' 幕 · '+(title || view.title))
  const play=bar.querySelector('[data-do=playStudio]')
  play.innerHTML=icon(auto?'pause':'auto')
  play.disabled=!!(frame.seat?.turn || view.result)
  const pin=bar.querySelector('[data-do=pin]')
  pin.setAttribute('aria-pressed',pinned)
  pin.querySelector('span').textContent=pinned?'收起时间条':'固定时间条'
  for (const b of bar.querySelectorAll('[data-speed]')) b.setAttribute('aria-pressed',+b.dataset.speed===speed)
  const marks=bar.querySelector('.marks')
  const key=[frame.game,observer,steps.length].join('/')
  if (key!==marks.dataset.key) {
    marks.dataset.key=key
    marks.innerHTML=steps.map(({mark,day},i)=>mark?'<button data-mark="'+(i+1)+'" data-event="'+mark+
      '" style="left:'+i*100/Math.max(1,steps.length-1)+'%" title="第 '+day+' 轮 · '+mark+' · 第 '+(i+1)+' 幕" aria-label="第 '+day+' 轮'+mark+'"></button>':'').join('')
  }
  const details=root.querySelector('#audit')
  if (!details) return
  for (const b of root.querySelectorAll('[data-sim]')) b.setAttribute('aria-pressed',b.dataset.sim===mode)
  for (const b of root.querySelectorAll('[data-role]')) {
    b.disabled=!observer
    b.setAttribute('aria-pressed',enabled && view.reflectionRole===b.dataset.role)
  }
  const mirror=root.querySelector('.mirror-state')
  mirror.disabled=!observer
  mirror.textContent=observer?'身份倒影 · '+(enabled?'已开启':'已关闭'):'仅上帝透视可试映'
  const shared=!observer && !view.seat
  const {goal,tests,valid,isolated}=audit(frame,shared?view:project(frame,false))
  const label=observer?'上帝透视':view.seat?'本席私屏':frame.seat?'真人共屏':'学生盲猜'
  const summary=details.querySelector('summary span')
  summary.textContent=label+'　·　'+(shared?(isolated?'绝对隔离通过':'隔离异常'):valid?'板子合法':'板子异常')
  summary.className=isolated && valid?'pass':'fail'
  const fields={seq:shared?current:frame.seq,day:frame.day,phase:view.phase,fx:view.fx,
    reflectionRole:view.reflectionRole,reflectionSeat:view.reflectionSeat}
  details.querySelector('div').innerHTML='<div>在场 '+view.alive.length+' / '+frame.config.n+' 席　'+goal+'　'+
    Object.entries(fields).map(([k,v])=>k+' <b>'+safe(v??'null')+'</b>').join('　')+'</div>'
  details.querySelector('.lamps').innerHTML=tests.map(([name,ok])=>
    '<span class="'+(ok?'pass':'fail')+'"><i></i>'+name+icon(ok?'审计':'离场')+'</span>').join('')
}
