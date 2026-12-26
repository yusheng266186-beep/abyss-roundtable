import {icon,safe,corners} from './icons.js'

// 引导码只兑换一次，管理头仅保存在当前导演页的内存里。
export async function entryMode(query) {
  if (query.has('stream')) return {stream:query.get('stream') || '/game/events?s='}
  if (query.has('s')) return {stream:'/game/events?s='+encodeURIComponent(query.get('s'))}
  if (query.size===1 && query.has('boot')) {
    const bootstrapToken=query.get('boot')
    history.replaceState(null,'',location.pathname)
    query.delete('boot')
    try {
      const response=await fetch('/api/auth/bootstrap',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({bootstrapToken})})
      if (response.ok) {
        const {csrfToken}=await response.json()
        if (csrfToken) return {admin:true,csrfToken}
      }
    } catch { /* 未授权时不请求管理接口 */ }
  }
  return {}
}

// 全知回放单独授权，只将密谋与夜行原声交给本页的回放播放器。
export async function preloadRecording(replay,signal,replayKey) {
  let missing=await replay.preload(signal)
  if (!replayKey) return missing
  const paths=new Set(replay.frames.map(f=>f.observer?.audio).filter(Boolean)).values()
  const load=async()=>{
    for (const path of paths) {
      signal.throwIfAborted()
      if (!/^\/voice\/[\w-]+\/d-\d+-0\.wav$/.test(path)) continue
      const response=await fetch(path,{signal,headers:{'X-Replay-Session':replayKey}}).catch(()=>null)
      const blob=response?.ok?await response.blob().catch(()=>null):null
      if (!blob) missing++
      replay.audio.set(path,blob)
    }
  }
  await Promise.all(Array.from({length:4},load))
  signal.throwIfAborted()
  return missing
}

export const liveAddress=({links,blindStart,human})=>blindStart || human?links.public:links.director
export const shareAddress=(origin,links,key)=>origin+'/?stream='+encodeURIComponent(key==='seat'?links.seat:links.public)

const shortcuts={voice:'V',effects:'M',reflection:'I',bright:'B'}
export function toggle(name,label,on=false,rule=false) {
  return `<button class="toggle" role="switch" aria-checked="${on}" ${rule?'data-key':'data-do'}="${name}">
    ${icon(name)}${label}${shortcuts[name]?'<kbd>'+shortcuts[name]+'</kbd>':''}<i class="pill"></i></button>`
}

export function speeds() {
  return '<div class="segments" role="group" aria-label="演播倍速">'+[0.5,1,2].map(v=>
    `<button data-speed="${v}" aria-pressed="${v===1}">${v}×</button>`).join('')+'</div>'
}

export function accordion(label,content,style='',open=false) {
  return `<details class="${style}" ${open?'open':''}><summary>${label}${icon('fold')}</summary>
    <div class="fold-body">${content}</div></details>`
}

export function settings(stream) {
  const keys=[
    ...(stream?[]:[['空格 / ← →','播放或暂停 / 步进'],['S / D / Tab','组局 / 模拟 / 高光'],['H','接管或切换私屏']]),
    ['G / L','切换视角 / 战局卷宗'],['V / M','人声 / 环境音效'],['I / B','倒影 / 白板增强'],
    ['R / F','重播 / 全屏'],['Esc','收起浮层']
  ]
  const guide=keys.map(([key,label])=>`<div><kbd>${key}</kbd>${label}</div>`).join('')
  const track=(label,items)=>`<section><h3>${label}</h3>${items}</section>`
  return corners+track('声音轨',toggle('voice','人声语音')+toggle('effects','环境音效'))+
    track('画面轨',toggle('reflection','身份倒影')+toggle('bright','强光白板增强'))+
    track('演播控制',(stream?'':'<div class="speed">倍速'+speeds()+'</div>'+toggle('pin','固定演播时间条'))+
      '<div class="tools"><button data-do="replay" title="重播本幕（R）">'+icon('replay')+'重播本幕</button>'+
      '<button data-do="full" title="全屏（F）">'+icon('full')+'全屏</button></div>')+
    accordion('快捷键速览',guide,'shortcuts')
}

export function locks(frame,god) {
  const human=frame.human || frame.seat
  const view=frame.seat?'':human?'真人对局仅允许共屏，无法切换上帝透视':
    !frame.observer?'当前为公开观战流，未获上帝透视权限':''
  const reflection=human?'真人对局为保公平已锁定隐藏身份倒影':
    view?'当前为公开观战流，未获身份倒影权限':
    !god?'当前为学生盲猜，切回上帝透视（G）即可开启身份倒影':''
  return {view,reflection}
}

export function lock(button,reason,title) {
  button.setAttribute('aria-disabled',!!reason)
  button.title=reason || title
}

export function roundMenu(days,day) {
  const label=d=>'第 '+safe(d)+' 轮'
  if (days.length<2) return label(day)
  return `<div class="round-menu"><button data-round aria-haspopup="listbox" aria-expanded="false" aria-controls="rounds"
    aria-label="关系轮次，${label(day)}">${label(day)}${icon('fold')}</button>
    <div id="rounds" role="listbox" aria-label="关系轮次" hidden>${days.map(d=>
      `<button role="option" tabindex="-1" aria-selected="${d===day}" data-day="${d}">${label(d)}${icon('选中')}</button>`
    ).join('')}</div></div>`
}

// 菜单焦点与已选轮次分离，确认后才重新绘图。
export function bindRounds(sheet,choose) {
  const trigger=()=>sheet.querySelector('[data-round]')
  const menu=()=>sheet.querySelector('#rounds')
  const close=(restore=false)=>{
    if (!menu() || menu().hidden) return false
    menu().hidden=true
    trigger().setAttribute('aria-expanded',false)
    if (restore) trigger().focus({preventScroll:true})
    return true
  }
  function open() {
    menu().hidden=false
    trigger().setAttribute('aria-expanded',true)
    menu().querySelector('[aria-selected=true]').focus()
  }
  document.addEventListener('pointerdown',e=>{if (!e.target.closest('.round-menu')) close()})
  sheet.addEventListener('focusout',e=>{
    if (e.target.closest('.round-menu') && !e.relatedTarget?.closest('.round-menu')) close()
  })
  sheet.addEventListener('click',e=>{
    if (e.target.closest('[data-round]')) return menu().hidden?open():close(true)
    const option=e.target.closest('[data-day]')
    if (option) {
      choose(+option.dataset.day)
      trigger().focus({preventScroll:true})
    }
  })
  sheet.addEventListener('keydown',e=>{
    if (!e.target.closest('.round-menu')) return
    if (e.key==='Escape' && close(true)) e.stopPropagation()
    if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (menu().hidden) open()
    const items=[...menu().children],last=items.length-1
    const next=items.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)
    items[e.key==='Home'?0:e.key==='End'?last:Math.max(0,Math.min(last,next))].focus()
  })
}
