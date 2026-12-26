import {judgeClip} from './cues.js'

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
    this.index=0
    this.audio=new Map()
    this.replayKey=recording.replayKey
  }
  get frame() {return this.frames[this.index]}
  seek(index) {
    this.index=Math.max(0,Math.min(index,this.frames.length-1))
    return this.frame
  }
  async preload(signal) {
    const paths=new Map()
    for (const f of this.frames) {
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
        let blob=null
        // 全知授权只发往本机的导演录音路由。
        if (!privateAudio || this.replayKey && /^\/voice\/[\w-]+\/d-\d+-0\.wav$/.test(path)) {
          const headers=privateAudio?{'X-Replay-Session':this.replayKey}:{}
          const response=await fetch(path,{signal,headers,redirect:'error'}).catch(()=>null)
          if (response?.ok) blob=await response.blob().catch(()=>null)
        }
        signal.throwIfAborted()
        this.audio.set(path,blob?.size?blob:null)
      }
    }
    await Promise.all(Array.from({length:4},load))
    signal.throwIfAborted()
    return [...this.audio.values()].filter(blob=>!blob).length
  }
}
