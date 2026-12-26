import {icon,safe,corners} from './icons.js'

const prefsKey='arena.prefs.v1'
const defaults={
  voiceMuted:false,effectsMuted:false,voiceVolume:1,effectsVolume:.68,
  showReflections:true,showThoughts:true,brightBoard:false,
  speechMode:'card',speechScale:'normal',pinTransport:true,skipWait:true,skipPass:false
}
const choices={speechMode:['card','roll'],speechScale:['normal','large','board']}
function preferences(data,base=defaults) {
  const prefs={...base}
  for (const [key,value] of Object.entries(defaults)) {
    const next=data?.[key]
    if (typeof next!==typeof value) continue
    if (typeof value==='number') {
      if (Number.isFinite(next)) prefs[key]=Math.min(1,Math.max(0,next))
    } else if (!choices[key] || choices[key].includes(next)) prefs[key]=next
  }
  return prefs
}
export function loadPrefs() {
  try { return preferences(JSON.parse(localStorage.getItem(prefsKey))) }
  catch { return {...defaults} }
}
export function savePrefs(patch) {
  const prefs=preferences(patch,loadPrefs())
  try { localStorage.setItem(prefsKey,JSON.stringify(prefs)) } catch { /* 本页仍可调整 */ }
  return prefs
}

const sessionKey='arena.admin.session'
export function clearAdmin() {
  try { sessionStorage.removeItem(sessionKey) } catch { /* 浏览器已禁用存储 */ }
}

// 只在导演页本身刷新时恢复。新导航、观演入口和从其他窗口复制来的存储均不沿用。
export async function entryMode(query) {
  if (!query.size && !globalThis.opener && performance.getEntriesByType('navigation')[0]?.type==='reload') {
    try {
      const csrfToken=sessionStorage.getItem(sessionKey)
      if (csrfToken) return {admin:true,csrfToken}
    } catch { /* 禁用存储时仍可使用一次性入口 */ }
  }
  clearAdmin()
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
        if (csrfToken) {
          try { sessionStorage.setItem(sessionKey,csrfToken) } catch { /* 当前页仍可用 */ }
          return {admin:true,csrfToken}
        }
      }
    } catch { /* 未授权时不请求管理接口 */ }
  }
  return {}
}

export const liveAddress=({links,blindStart,human})=>blindStart || human?links.public:links.director
export const shareAddress=(origin,links,key)=>origin+'/?stream='+encodeURIComponent(key==='seat'?links.seat:links.public)

const shortcuts={voice:'V',effects:'M',reflection:'I',thoughts:'T',bright:'B'}
export function toggle(name,label,on=false,rule=false) {
  return `<button class="toggle" role="switch" aria-checked="${on}" ${rule?'data-key':'data-do'}="${name}">
    ${icon(({memory:'密录',thoughts:'密录',skipWait:'next',skipPass:'对话'})[name] || name)}${label}${shortcuts[name]?'<kbd>'+shortcuts[name]+'</kbd>':''}<i class="pill"></i></button>`
}

export function speeds() {
  return '<div class="segments" role="group" aria-label="演播倍速">'+[0.5,1,2].map(v=>
    `<button data-speed="${v}" aria-pressed="${v===1}">${v}×</button>`).join('')+'</div>'
}

export function accordion(label,content,style='',open=false) {
  return `<details class="${style}" ${open?'open':''}><summary>${label}${icon('fold')}</summary>
    <div class="fold-body">${content}</div></details>`
}

export function settings(stream,isLive=false) {
  const keys=[
    ...(stream?[]:[['空格 / ← →','播放或暂停 / 步进'],['S','自由组局'],['H','接管或切换私屏']]),
    ['G / L','切换视角 / 战局卷宗'],['V / M','人声 / 环境音效'],['I / T','身份倒影 / 导演心声'],
    ['B / E','白板增强 / 提词卷展开全文'],['R / F','重播 / 全屏'],['Esc','收起浮层']
  ]
  const guide=keys.map(([key,label])=>`<div><kbd>${key}</kbd>${label}</div>`).join('')
  const track=(label,items)=>`<section><h3>${label}</h3>${items}</section>`
  const volume=(name,label)=>`<div class="volume">${toggle(name,label)}
    <input type="range" data-vol="${name}" aria-label="${label}音量" min="0" max="100" value="${defaults[name+'Volume']*100}"><output></output></div>`
  const segments=(key,label,names)=>`<div class="speed">${label}<div class="segments" role="group" aria-label="${label}">`+
    Object.entries(names).map(([value,text])=>`<button data-speech-${key}="${value}">${text}</button>`).join('')+'</div></div>'
  const replay=stream || isLive?'':toggle('pin','固定演播时间条')+toggle('skipWait','跳过等待空幕')+
    toggle('skipPass','跳过纯“过”发言')+'<div class="tools"><button data-do="jumpEnd" disabled>直达真相复盘馆</button></div>'
  return corners+track('声音轨',volume('voice','人声语音')+volume('effects','环境音效'))+
    track('画面与阅读',toggle('reflection','身份倒影')+toggle('thoughts','导演心声')+toggle('bright','强光白板增强')+
      segments('mode','发言显示模式',{card:'沉浸全文卡',roll:'三行提词卷'})+
      segments('scale','发言字号',{normal:'标准',large:'舒适',board:'白板大字'}))+
    track('演播与回放',(stream?'':'<div class="speed">倍速'+speeds()+'</div>')+replay+
      '<div class="tools"><button data-do="replay" title="重播本幕（R）">'+icon('replay')+'重播本幕</button>'+
      '<button data-do="full" title="全屏（F）">'+icon('full')+'全屏</button></div>')+
    accordion('快捷键速览',guide,'shortcuts')+
    '<div class="tools"><button data-do="idle">返回待机</button><button data-do="reconnect">重新连接</button>'+
    '<button data-do="logout" hidden>退出导演台</button></div>'
}

export function locks(frame,god,stream=false) {
  const human=frame.human || frame.seat
  const view=frame.seat?'':human?'真人对局仅允许共屏，无法切换上帝透视':
    stream || !frame.observer?'当前为公开观战流，未获上帝透视权限':''
  const reflection=human?'真人对局为保公平已锁定隐藏身份倒影':
    view?'当前为公开观战流，未获身份倒影权限':
    !god?'当前为学生盲猜，切回上帝透视（G）即可开启身份倒影':''
  const thoughts=human?'真人对局为保公平已锁定导演心声':
    view?'当前为公开观战流，未获导演心声权限':
    !god?'当前为学生盲猜，切回上帝透视（G）即可开启导演心声':''
  return {view,reflection,thoughts}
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
