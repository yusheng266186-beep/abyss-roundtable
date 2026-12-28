// 环境声、瞬态与泛音均实时合成。每幕独立总线，换视角时立即切断上一幕。
import {beat,clamp} from './cues.js'
import {layout} from './stage.js'

export const seatPan=(n,id)=>id?(layout(n)[id-1]/1920*2-1)*.72:0
export const flipTime=i=>1.05+i*.34
export const finaleTime=(n,result)=>flipTime(n-1)+(result==='狼人胜'?2.85:.84)

export function soundStage(voice) {
  let ctx,main,speech,bus,noise,analyser,signal,muted=false
  let night=false,dayBed,nightBed
  let voiceVolume=1,effectsVolume=.68
  // 两层非音乐性风噪只建立一次，慢速调制滤波和增益，不经过人声总线。
  function bed(hz,volume,rate,depth) {
    const air=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain()
    air.buffer=noise
    air.loop=true
    air.playbackRate.value=hz>400?.81:.57
    filter.type='bandpass'
    filter.frequency.value=hz
    filter.Q.value=1.12
    gain.gain.value=volume
    const lfo=ctx.createOscillator(),range=ctx.createGain()
    lfo.frequency.value=rate
    range.gain.value=volume*depth
    lfo.connect(range).connect(gain.gain)
    air.connect(filter).connect(gain)
    const mix=ctx.createGain()
    mix.gain.value=0
    gain.connect(mix).connect(main)
    air.start()
    lfo.start()
    return mix
  }
  function ambience(dark) {
    night=dark
    if (!ctx) return
    dayBed.gain.setTargetAtTime(dark?0:1,ctx.currentTime,.85)
    nightBed.gain.setTargetAtTime(dark?1:0,ctx.currentTime,1.1)
  }
  function unlock() {
    if (!window.AudioContext) return
    if (!ctx) {
      ctx=new AudioContext()
      main=ctx.createGain()
      main.gain.value=muted?0:effectsVolume
      const output=ctx.createDynamicsCompressor()
      output.connect(ctx.destination)
      main.connect(output)
      speech=ctx.createGain()
      speech.gain.value=voice.muted?0:voiceVolume
      voice.volume=1
      speech.connect(output)
      analyser=ctx.createAnalyser()
      analyser.fftSize=256
      signal=new Uint8Array(analyser.frequencyBinCount)
      ctx.createMediaElementSource(voice).connect(analyser).connect(speech)
      noise=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate)
      const data=noise.getChannelData(0)
      for (let i=0;i<data.length;i++) data[i]=Math.random()*2-1
      dayBed=bed(610,.067,.083,.33)
      nightBed=bed(136,.148,.48,.25)
      ambience(night)
    }
    if (ctx.state==='suspended') ctx.resume()
  }
  function level() {
    if (!analyser || voice.paused || voice.muted) return null
    analyser.getByteFrequencyData(signal)
    let sum=0
    for(let i=1;i<20;i++) sum+=signal[i]
    return sum/3200
  }
  function muteVoice(value) {
    voice.muted=value
    if (speech) speech.gain.setTargetAtTime(value?0:voiceVolume,ctx.currentTime,.018)
  }
  function muteEffects(value) {
    muted=value
    if (value) stop()
    if (main) main.gain.setTargetAtTime(value?0:effectsVolume,ctx.currentTime,.018)
  }
  function setVoiceVolume(value) {
    if (!Number.isFinite(value)) return
    voiceVolume=clamp(value)
    if (!speech) voice.volume=voiceVolume
    else if (!voice.muted) speech.gain.setTargetAtTime(voiceVolume,ctx.currentTime,.018)
  }
  function setEffectsVolume(value) {
    if (!Number.isFinite(value)) return
    effectsVolume=clamp(value)
    if (main && !muted) main.gain.setTargetAtTime(effectsVolume,ctx.currentTime,.018)
  }
  // 微声直接走环境轨，不打断本幕动作。
  function touch(error=false) {
    if (!ctx || muted) return
    const t=ctx.currentTime, osc=ctx.createOscillator(), gain=ctx.createGain()
    osc.frequency.setValueAtTime(error?185:610,t)
    osc.frequency.exponentialRampToValueAtTime(error?87:825,t+.12)
    gain.gain.setValueAtTime(0,t)
    gain.gain.linearRampToValueAtTime(error?.108:.039,t+.014)
    gain.gain.exponentialRampToValueAtTime(.0001,t+(error?.52:.24))
    osc.connect(gain).connect(main)
    osc.start(t)
    osc.stop(t+.54)
  }
  function stop() {
    if (bus) bus.disconnect()
    bus=null
  }
  function play(f,speed=1,offset=0) {
    stop()
    if (!ctx || muted) return
    bus=ctx.createGain()
    bus.connect(main)
    const t=ctx.currentTime
    // 按席位复用声像节点。箭矢、刀与枪的发声和命中分居两端。
    const channels=new Map()
    let channel
    function locate(id=0) {
      if (!channels.has(id)) {
        const pan=ctx.createStereoPanner()
        pan.pan.value=seatPan(f.config.n,id)
        pan.connect(bus)
        channels.set(id,pan)
      }
      channel=channels.get(id)
    }
    locate(f.shot?.[0] || f.source || f.speaker || f.target)
    // 调速时按剩余包络重排。已过的瞬态不会重击，持续音从原音高与响度接续。
    function envelope(node,delay,duration,volume,attack) {
      const g=ctx.createGain(),elapsed=Math.max(0,offset-delay)
      const at=t+Math.max(0,delay-offset)/speed,end=t+(delay+duration-offset)/speed
      const peak=at+Math.max(0,attack-elapsed)/speed
      const gain=elapsed<=attack?volume*elapsed/attack:volume*(.0001/volume)**((elapsed-attack)/(duration-attack))
      g.gain.setValueAtTime(gain,at)
      if (peak>at) g.gain.linearRampToValueAtTime(volume,peak)
      g.gain.exponentialRampToValueAtTime(.0001,end)
      node.connect(g).connect(channel)
      return {at,end,k:elapsed/duration}
    }
    function tone(hz,volume,duration,delay=0,to=hz,attack=.012) {
      if (delay+duration<=offset) return
      const osc=ctx.createOscillator()
      const {at,end,k}=envelope(osc,delay,duration,volume,attack)
      osc.frequency.setValueAtTime(hz*(to/hz)**k,at)
      osc.frequency.exponentialRampToValueAtTime(to,end)
      osc.start(at)
      osc.stop(end)
    }
    function wind(hz,volume,duration,delay=0,attack=.055,to=hz*.33) {
      if (delay+duration<=offset) return
      const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
      const {at,end,k}=envelope(filter,delay,duration,volume,attack)
      src.buffer=noise
      src.loop=true
      filter.type='bandpass'
      filter.frequency.setValueAtTime(hz*(to/hz)**k,at)
      filter.frequency.exponentialRampToValueAtTime(to,end)
      src.connect(filter)
      src.start(at,k*duration)
      src.stop(end)
    }
    const thud=(d=0,v=.42)=>tone(108,v,1.08,d,26)
    function chime(hz,d=0,v=.135) {
      for (const [i,k] of [1,2.01,2.74,4.11].entries()) tone(hz*k,v/(1+i),3.9-i*.6,d)
    }
    function shatter(d,hz) {
      wind(6400,.64,1.45,d,.004,380)
      for (let i=0;i<13;i++) {
        const h=hz*(1+(i*7%13)*.23)
        tone(h,.048,.42+(i%5)*.14,d+i*i*.0023,h*.83,.004)
      }
    }
    switch (f.phase==='pk'?'duel':f.fx) {
      case 'night': chime(62); wind(410,.32,7,0,1.3); break
      case 'plot':
        for (const id of f.pack) {
          locate(id)
          wind(260,.36/f.pack.length,4,.1,.7)
          tone(82+id,.19/f.pack.length,3.7,0,46,.48)
        }
        thud(.32,.24); thud(.66,.16)
        break
      case 'knife':
        wind(123,.53,1.12,0,.47,550)
        tone(52,.25,.91,0,99,.53)
        if (!f.target) break
        wind(360,.59,.64,.23,.31,5400)
        locate(f.target)
        wind(5700,.89,.91,beat.claw,.006,170)
        tone(1180,.09,.47,beat.claw,105)
        thud(beat.claw,.63); thud(beat.claw+.17,.41)
        wind(160,.51,2.4,beat.knife,.06,59)
        break
      case 'guard':
        wind(350,.36,1.5,0,.38,3200); locate(f.target)
        chime(277,beat.guard); chime(832,beat.guard+.1,.068)
        break
      case 'inspect':
        for (const h of [315,474,633]) tone(h,.078,1.27,0,h*2.4,.95)
        wind(760,.3,1.3,0,.95,4900)
        locate(f.target)
        if (f.inspectResult==='查杀') {
          wind(3800,1.07,.78,beat.inspect,.003,75)
          thud(beat.inspect,.64); thud(beat.inspect+.21,.28)
          wind(215,.67,2.9,beat.thunder,.15,43)
        } else {
          chime(523,beat.inspect,.21); chime(784,beat.inspect+.08)
        }
        break
      case 'clash':
        tone(230,.17,1.17,0,330,.92)
        locate(f.guardian)
        tone(430,.17,1.17,0,339,.92)
        locate(f.target)
        shatter(beat.clash,1344)
        thud(beat.clash,.68); wind(420,.67,2.7,beat.fracture,.06,55)
        break
      case 'save':
        wind(560,.33,1.89,0,.63,3800)
        locate(f.target)
        for (const h of [330,495,660]) tone(h,.11,2.9,beat.save,h*1.02)
        chime(990,beat.save,.075)
        break
      case 'poison':
        wind(2400,.38,3,0,.57,240); tone(126,.22,2.8,.3,49,.5)
        locate(f.target)
        tone(613,.092,2.94,.4,172,.56)
        for (let i=0;i<19;i++) {
          const hz=110+i*41%193
          tone(hz,.073,.18,beat.poison+i*.108,hz*3.6,.026)
        }
        break
      case 'duel': tone(185,.09,1.45,0,159); wind(600,.12,1.6); break
      case 'speech':
        if (f.phase==='last') chime(148,0,.06)
        wind(620,.12,.92); break
      case 'waiting': tone(69,.12,2.42,0,94,.88); break
      case 'reveal': {
        const {votes,leaders}=f.ballots.at(-1)
        for (const [i,{id,target,weight}] of votes.entries()) {
          const d=.05+i*.019
          locate(id)
          if (!target) {wind(1840,.1,.61,d);continue}
          wind(330,.72/votes.length,.8-d,d,.29,3500)
          tone(480+i*63,.14*weight/votes.length,.78-d,d,2300+i*81,.34)
          locate(target)
          wind(1900,.66/votes.length,.67,beat.volley,.01)
        }
        if (leaders.length) {
          locate(leaders.length===1?leaders[0]:0)
          chime(267,beat.volley); thud(beat.volley,.55); thud(beat.reveal,.3)
        }
        break
      }
      case 'dawn': case 'exile':
        if (f.fx==='dawn') {
          wind(1280,.2,4,0,.65)
          if (!f.gone.length) for (const h of [220,330,554]) chime(h,.39,.078)
        }
        for (const id of f.gone) {
          locate(id)
          chime(84,beat[f.fx]); wind(670,.42/f.gone.length,2.5,beat[f.fx])
          if (f.fx==='exile') thud(beat.exile)
        }
        break
      case 'shot':
        tone(1420,.081,.12,.035); tone(1980,.095,.15,.17)
        for (const [i,d] of [beat.fire,beat.shot,.81,1.21].entries()) {
          locate(f.shot[i%2])
          wind(4300,1.65/(1+i*3),.74,d,.003,80)
          tone(173,.69/(1+i),.95,d,24,.004)
        }
        break
      case 'run': case 'stay':
        for (const [i,id] of (f.candidates || []).entries()) {
          locate(id)
          const out=f.fx==='stay' && !f.stage.includes(id)
          tone(530,.062,.77,.12+i*.094,out?174:804)
        }
        break
      case 'badge': case 'transfer':
        if (f.target) {
          wind(440,.31,1.35,0,.91,2800)
          locate(f.target)
          chime(413,beat[f.fx]); chime(620,beat[f.fx]+.05)
        }
        break
      case 'tear':
        tone(670,.09,.53,0,1210,.4); shatter(beat.tear,737); thud(beat.tear)
        break
      case 'finale':
        if (f.result==='好人胜') {
          for (const h of [196,247,294,587]) chime(h,.07,.112)
          wind(490,.32,5,0,1.42,2600)
        } else if (f.result==='狼人胜') {
          thud(.09,.53)
          for (const h of [49,73.5,103]) tone(h,.16,5,0,h*.82,.65)
          wind(239,.69,6,0,.69,51)
        } else {
          wind(2180,.34,6,0,1.7,810)
          for (const h of [294,440,885]) tone(h,.063,5,0,h*.99,.84)
        }
        f.finale.order.forEach((id,i)=>{
          locate(id)
          wind(1700,.19,.26,flipTime(i),.012)
          tone(f.roles[id]==='狼人'?145:720,.056,.56,flipTime(i))
        })
        locate(0)
        chime(f.result==='狼人胜'?55:220,finaleTime(f.config.n,f.result))
    }
  }
  return {unlock,ambience,level,play,stop,touch,muteVoice,muteEffects,setVoiceVolume,setEffectsVolume,
    get effectsMuted(){return muted},get voiceVolume(){return voiceVolume},get effectsVolume(){return effectsVolume}}
}
