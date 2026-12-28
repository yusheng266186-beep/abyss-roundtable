import {singleHtml} from './assets.js'

// 白板只携带老师会话。对象直链、本地素材和中继分别发起请求，互不转发凭据。
const pause=(ms,signal)=>new Promise((resolve,reject)=>{
  signal.throwIfAborted()
  const cancel=()=>{clearTimeout(timer);reject(signal.reason)}
  const timer=setTimeout(()=>{
    signal.removeEventListener('abort',cancel)
    resolve()
  },ms)
  signal.addEventListener('abort',cancel,{once:true})
})
const local=async(path,signal)=>{
  const res=await fetch(path,{signal,mode:'same-origin',credentials:'omit',redirect:'error',cache:'no-store'})
  if (res.ok) return res.json()
}
export async function detectCloud(query) {
  const spectator=query.has('stream') || query.has('s')
  if (spectator && !singleHtml()) return
  let config=query.has('cloud')?{gatewayUrl:query.get('cloud')}:null
  let offline
  if (singleHtml()) config??=globalThis.__ARENA_SINGLE_HTML__
  else {
    if (!config && query.has('boot')) return
    config??=await local('./cloud-config.json').catch(()=>null)
    if (config && typeof config.gatewayUrl!=='string') return
    offline=await local('./offline-media/index.json').catch(()=>null)
    if (!config && !offline) return
  }
  try {return createCloudTransport(config?.gatewayUrl,offline,spectator)}
  catch {return createCloudTransport('',offline)}
}

export function createCloudTransport(address,offline,spectator=false) {
  let gateway=''
  if (address) {
    const url=new URL(address)
    if (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)) ||
        url.username || url.password || url.search || url.hash || url.pathname!=='/') throw Error('网关地址无效')
    gateway=url.origin
  }
  const key='arena.teacher.'+gateway
  const demo=!gateway && offline?.demo===true
  let session,expiry,generation=0,onLock,lastState
  let commands=new AbortController()
  const locked=()=>!session || session.expiresAt<=Date.now()
  function lock() {
    clearTimeout(expiry)
    generation++
    commands.abort(Error('已退出遥控'))
    commands=new AbortController()
    session=lastState=null
    try {sessionStorage.removeItem(key)} catch { /* 存储不可用 */ }
    onLock?.()
  }
  function save(value) {
    session=value
    try {sessionStorage.setItem(key,JSON.stringify(session))} catch { /* 仅当前页面生效 */ }
    clearTimeout(expiry)
    expiry=setTimeout(lock,Math.max(0,value.expiresAt-Date.now()))
  }
  async function request(path,data,signal,ticket=session) {
    const auth=path.startsWith('/teacher/') && path!=='/teacher/unlock'
    if (auth && !(ticket?.expiresAt>Date.now())) throw Error('请先解锁老师遥控')
    if (!gateway) throw Error('未配置中继网关')
    const version=generation
    const timeout=AbortSignal.timeout(15000)
    const res=await fetch(gateway+path,{method:data?'POST':'GET',mode:'cors',credentials:'omit',redirect:'error',
      referrerPolicy:'no-referrer',signal:signal?AbortSignal.any([timeout,signal]):timeout,
      headers:{...(auth && {Authorization:'Bearer '+ticket.token}),...(data && {'Content-Type':'application/json'})},
      body:data && JSON.stringify(data)}).catch(()=>{signal?.throwIfAborted();throw Error('暂时无法连接云中继')})
    if (auth && res.status===403 && version===generation) lock()
    const value=await res.json()
    if (version!==generation) throw Error('已退出遥控')
    if (!res.ok) throw Error(value.error || '中继请求失败')
    return value
  }
  async function restore(callback) {
    if (spectator) return false
    onLock=callback
    try {
      const value=JSON.parse(sessionStorage.getItem(key))
      if (globalThis.opener || !value?.token || value.expiresAt<=Date.now()) {
        sessionStorage.removeItem(key)
        return false
      }
      const {expiresAt}=await request('/teacher/session',undefined,undefined,value)
      save({token:value.token,expiresAt})
      return true
    } catch {session=null;return false}
  }
  const loadAssets=signal=>request('/public/assets',undefined,signal)
  async function unlock(code) {
    if (spectator) throw Error('独立观战链接仅开放公开视角')
    code=code.replace(/[\s-]/g,'')
    if (!/^\d{6}$/.test(code)) throw Error('请输入验证器 6 位动态码')
    const value=await request('/teacher/unlock',{code})
    save(value)
  }
  function decorate(state) {
    const links={public:'public'}
    if (!locked() && !state.human) links.director='director'
    lastState={...state,links}
    return lastState
  }
  const scope=()=>locked()?'/public/':'/teacher/'
  async function current(signal) {
    if (!gateway) return decorate({status:'idle',online:false})
    return decorate(await request(scope()+'state',undefined,signal))
  }
  async function command(type,data,signal) {
    if (locked()) throw Error('请先解锁老师遥控')
    signal=signal?AbortSignal.any([commands.signal,signal]):commands.signal
    signal.throwIfAborted()
    if (!(await current(signal)).online) throw Error('家里主机当前离线')
    const {cmdId}=await request('/teacher/command',{...data,type},signal)
    let ack,attempt=0
    do {
      await pause(attempt++<5?750:3000,signal)
      ack=await request('/teacher/command/'+cmdId,undefined,signal)
    } while (ack.status==='pending')
    signal.throwIfAborted()
    if (ack.status!=='ok') throw Error(ack.error || '遥控未执行')
    if (['sync','backfill','deleteReplay','clearMemory'].includes(type)) return ack.result
    const state=await current(signal)
    return type==='probe'?state.health:state
  }
  async function api(path,{data,method=data?'POST':'GET',signal}={}) {
    if (path==='state') return current(signal)
    if (path==='games') return command('start',data,signal)
    if (path==='director/control') return command('control',data,signal)
    if (path==='health/probe') return command('probe',{},signal)
    if (path==='sync') return command('sync',{},signal)
    const memory=/^memory(?:\?model=[^&]*)?$/.test(path)
    if (memory && method==='GET') return request('/teacher/memory',undefined,signal)
    if (memory && method==='DELETE') {
      const model=new URLSearchParams(path.split('?')[1]).get('model')
      return command('clearMemory',model?{model}:{},signal)
    }
    const remove=method==='DELETE' && path.match(/^replays\/([\w-]+)$/)
    if (remove) return command('deleteReplay',{game:remove[1]},signal)
    const backfill=method==='POST' && path.match(/^replays\/([\w-]+)\/postgame$/)
    if (backfill) return command('backfill',{game:backfill[1]},signal)
    if (method!=='GET') throw Error('白板不支持此操作')
    if (['series','replays'].includes(path)) {
      const items=offline?.[path] || []
      if (!gateway) return items
      try {
        const remote=await request('/public/'+path,undefined,signal)
        const key=path==='series'?'id':'game'
        return [...remote,...items.filter(item=>!remote.some(row=>row[key]===item[key]))]
      } catch (error) {if (!items.length) throw error;return items}
    }
    const id=path.match(/^series\/([\w-]+)$/)?.[1]
    if (id) {
      if (!locked()) return request('/teacher/'+path,undefined,signal)
      if (offline?.series?.some(item=>item.id===id)) {
        const detail=await local('./offline-media/series/'+id+'.json',signal).catch(()=>null)
        if (detail) return detail
        if (!gateway) throw Error('离线合集不完整')
      }
      return request('/public/'+path,undefined,signal)
    }
    const replay=path.match(/^replays\/([\w-]+)\?view=(public|director)$/)
    if (!replay) throw Error('白板不支持此操作')
    const [,game,track]=replay
    if (track==='director' && locked() && !demo) throw Error('请先解锁老师遥控')
    if (track==='director' && demo) {
      const stored=offline?.directorGames?.includes(game) &&
        await local('./offline-media/replays/'+game+'-director.json',signal).catch(()=>null)
      if (!stored || stored.meta?.game!==game || !stored.frames?.length ||
          stored.frames.some(f=>f.game!==game || f.seat)) throw Error('演示全知录像不可用')
      return {meta:stored.meta,frames:stored.frames,offlineUrls:stored.offlineUrls || {}}
    }
    let stored=offline?.replays?.some(item=>item.game===game) &&
      await local('./offline-media/replays/'+game+'.json',signal).catch(()=>null)
    if (stored && (stored.meta?.game!==game || !stored.frames?.length ||
        stored.frames.some(f=>f.game!==game || f.seat || f.observer))) stored=null
    if (track==='public' && stored) {
      // 便携包完整时无需取签名，缺少本地文件才统一请求一次音频映射。
      let links
      const fallbackUrls=gateway?()=>links??=request('/public/'+path,undefined,signal).then(value=>value.audioUrls):undefined
      return {meta:stored.meta,frames:stored.frames,offlineUrls:stored.offlineUrls || {},fallbackUrls}
    }
    const version=generation
    const {meta,trackUrl,audioUrls}=await request((track==='public'?'/public/':'/teacher/')+path,undefined,signal)
    const response=await fetch(trackUrl,{signal,mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
    if (!response.ok) throw Error('录像直链已失效，请重新载入')
    const frames=await response.json()
    if (track==='director' && (version!==generation || locked())) throw Error('已退出遥控')
    if (frames.some(f=>f.game!==game || f.seat || track==='public' && f.observer)) throw Error('录像轨道无效')
    return {meta,frames,audioUrls:audioUrls || {},offlineUrls:stored?.offlineUrls}
  }

  function connect(view,onFrame,onStatus,onPace,state=lastState,onState) {
    if (!state?.game || !state.links[view] || view==='director' && locked()) throw Error('请先接入获准的直播轨道')
    const controller=new AbortController()
    const {signal}=controller
    const {game}=state
    let timer,after=Math.max(0,(state[view+'Seq'] || 0)-1)
    const path=scope()+'live/poll?game='+game+'&view='+view+'&after='
    async function poll() {
      try {
        const batch=await request(path+after,undefined,signal)
        if (signal.aborted) return
        const next=decorate(batch.state)
        onState?.(next)
        if (signal.aborted || next.game!==game) return
        onStatus(next.online?'connected':'reconnecting')
        if (next.pace) onPace?.(next.pace)
        for (const frame of batch.frames) {
          if (signal.aborted) return
          if ((frame.v??frame.version)!==2 || frame.game!==game || frame.seq!==after+1 ||
              frame.seat || view==='public' && frame.observer) throw Error('直播轨道无效')
          after=frame.seq
          frame.audioUrls=batch.audioUrls || {}
          frame.audioUrl=frame.audioUrls[frame.audio || frame.observer?.audio]
          // 长时间暂停或阅读后，仍只从原局原轨取本幕的新签名。
          frame.refreshUrls=async()=> (await request(path+(frame.seq-1),undefined,signal)).audioUrls
          onFrame(frame)
        }
        if (next.status==='ended' && after>=next[view+'Seq']) return
      } catch {if (!signal.aborted) onStatus('reconnecting')}
      if (!signal.aborted) timer=setTimeout(poll,document.hidden?10000:1500)
    }
    onStatus('connecting')
    poll()
    const send=async()=>{throw Error('白板不支持真人接管')}
    send.close=()=>{clearTimeout(timer);controller.abort()}
    return send
  }
  return {api,connect,restore,unlock,lock,loadAssets,get unlocked(){return !locked()},gateway,offline,spectator,demo}
}
