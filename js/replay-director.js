import {replayEnd} from './scoring.js'
import {judgeClip} from './cues.js'
import {fetchAsset} from './assets.js'

export async function mappedAudio(recording,path,signal) {
  const direct=path===(recording.audio || recording.observer?.audio) && recording.audioUrl
  const load=url=>fetch(url,{signal,mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'}).catch(()=>null)
  for (const source of ['offline','remote']) {
    signal.throwIfAborted()
    let url=source==='offline'?recording.offlineUrls?.[path]:recording.audioUrls?.[path] || direct
    if (!url && source==='remote' && recording.fallbackUrls) {
      const links=await recording.fallbackUrls().catch(()=>null)
      url=links?.[path]
    }
    if (!url) continue
    signal.throwIfAborted()
    let response=await load(url)
    if (response?.status===403 && recording.refreshUrls && !signal.aborted) {
      const urls=await recording.refreshUrls()
      signal.throwIfAborted()
      if (urls?.[path]) {
        recording.audioUrls=urls
        response=await load(urls[path])
      }
    }
    if (!response?.ok) continue
    const blob=await response.blob().catch(()=>null)
    if (blob?.size) return blob
  }
}

// 每次只装入获准的一轨，原声留在本页，切幕与拖动不再访问网络。
export class ReplayDirector {
  constructor(recording) {
    this.mode='replay'
    this.frames=Array.isArray(recording)?recording:recording.frames
    if (!this.frames.length) throw Error('这场录像还没有可播放的幕')
    // 直播的两次终局公告在录像时间轴合成同一幕，避免重复翻牌和播报胜负。
    const end=this.frames.at(-1)
    if (end.phase==='end' && end.postgame && this.frames.at(-2)?.phase==='end') {
      this.frames=[...this.frames.slice(0,-2),end]
    }
    this.frames=this.frames.map(f=>f.phase==='end'?replayEnd(f,recording.meta):f)
    this.index=0
    this.audio=new Map()
    this.replayKey=recording.replayKey
    this.audioUrls=recording.audioUrls
    this.offlineUrls=recording.offlineUrls
    this.fallbackUrls=recording.fallbackUrls
  }
  get frame() {return this.frames[this.index]}
  seek(index) {
    this.index=Math.max(0,Math.min(index,this.frames.length-1))
    return this.frame
  }
  async preload(signal) {
    // 当前幕及后六幕先入队，其余按时间轴顺序补齐。相同原声只请求一次。
    const first=this.frames.slice(this.index,this.index+7)
    return this.loadAudio([...first,...this.frames],signal,true)
  }
  async preloadWindow(centerIndex,radius,signal) {
    const center=Math.max(0,Math.min(Math.trunc(centerIndex),this.frames.length-1))
    const span=Math.max(0,Math.trunc(radius))
    return this.loadAudio([...this.frames.slice(center,center+span+1),
      ...this.frames.slice(Math.max(0,center-span),center)],signal)
  }
  async loadAudio(frames,signal,all=false) {
    const paths=new Map()
    for (const f of frames) {
      const path=f.audio || judgeClip(f,true)
      if (path) paths.set(path,false)
      if (f.phase==='end') for (const item of f.postgame || []) {
        if (item.audio && item.audio==='/voice/'+f.game+'/p-'+item.id+'.wav') paths.set(item.audio,false)
      }
      if (f.observer?.audio) paths.set(f.observer.audio,true)
    }
    const files=paths.entries()
    const load=async()=>{
      for (const [path,privateAudio] of files) {
        signal.throwIfAborted()
        if (this.audio.get(path)?.size) continue
        let blob=null
        // 全知授权只发往本机的导演录音路由。
        if ((this.audioUrls || this.offlineUrls) && path.startsWith('/voice/')) {
          blob=await mappedAudio(this,path,signal)
        } else if (!privateAudio || this.replayKey && /^\/voice\/[\w-]+\/d-\d+-0\.wav$/.test(path)) {
          const headers=privateAudio?{'X-Replay-Session':this.replayKey}:{}
          const response=await fetchAsset(path,signal,headers).catch(()=>null)
          if (response?.ok) blob=await response.blob().catch(()=>null)
        }
        signal.throwIfAborted()
        this.audio.set(path,blob?.size?blob:null)
      }
    }
    await Promise.all(Array.from({length:4},load))
    signal.throwIfAborted()
    const loaded=all?[...this.audio.values()]:[...paths.keys()].map(path=>this.audio.get(path))
    return loaded.filter(blob=>!blob).length
  }
}
