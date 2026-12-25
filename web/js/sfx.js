// 环境声、瞬态与泛音均实时合成。每幕独立总线，换视角时立即切断上一幕。
export const flipTime=i=>1.05+i*.34
export const finaleTime=n=>flipTime(n-1)+.84

export function soundStage(voice) {
  let ctx,main,speech,bus,noise,analyser,signal,muted=false
  function unlock() {
    if (!window.AudioContext) return
    if (!ctx) {
      ctx=new AudioContext()
      main=ctx.createGain()
      main.gain.value=muted?0:.68
      const output=ctx.createDynamicsCompressor()
      output.connect(ctx.destination)
      main.connect(output)
      speech=ctx.createGain()
      speech.gain.value=voice.muted?0:.68
      speech.connect(output)
      analyser=ctx.createAnalyser()
      analyser.fftSize=256
      signal=new Uint8Array(analyser.frequencyBinCount)
      ctx.createMediaElementSource(voice).connect(analyser).connect(speech)
      noise=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate)
      const data=noise.getChannelData(0)
      for (let i=0;i<data.length;i++) data[i]=Math.random()*2-1
    }
    if (ctx.state==='suspended') ctx.resume()
  }
  function level() {
    if (!analyser || voice.paused || voice.muted) return 0
    analyser.getByteFrequencyData(signal)
    let sum=0
    for(let i=1;i<20;i++) sum+=signal[i]
    return sum/3200
  }
  function muteVoice(value) {
    voice.muted=value
    if (speech) speech.gain.value=value?0:.68
  }
  function muteEffects(value) {
    muted=value
    if (value) stop()
    if (main) main.gain.value=value?0:.68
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
  function play(f) {
    stop()
    if (!ctx || muted) return
    bus=ctx.createGain()
    bus.connect(main)
    const t=ctx.currentTime
    function envelope(node,delay,duration,volume,attack=.012) {
      const g=ctx.createGain(),at=t+delay
      g.gain.setValueAtTime(0,at)
      g.gain.linearRampToValueAtTime(volume,at+attack)
      g.gain.exponentialRampToValueAtTime(.0001,at+duration)
      node.connect(g).connect(bus)
    }
    function tone(hz,volume,duration,delay=0,end=hz) {
      const osc=ctx.createOscillator()
      osc.frequency.setValueAtTime(hz,t+delay)
      osc.frequency.exponentialRampToValueAtTime(end,t+delay+duration)
      envelope(osc,delay,duration,volume)
      osc.start(t+delay)
      osc.stop(t+delay+duration)
    }
    function wind(hz,volume,duration,delay=0,attack=.055,end=hz*.33) {
      const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
      src.buffer=noise
      src.loop=true
      filter.type='bandpass'
      filter.frequency.setValueAtTime(hz,t+delay)
      filter.frequency.exponentialRampToValueAtTime(end,t+delay+duration)
      src.connect(filter)
      envelope(filter,delay,duration,volume,attack)
      src.start(t+delay)
      src.stop(t+delay+duration)
    }
    const thud=(d=0)=>tone(98,.42,.87,d,27)
    function chime(hz,d=0) {
      for (const [i,k] of [1,2.01,2.74,4.11].entries()) tone(hz*k,.145/(1+i),3.9-i*.6,d)
    }
    switch (f.fx) {
      case 'night': chime(62); wind(410,.32,7,0,1.3); break
      case 'plot': wind(260,.25,4,.1,.7); thud(.32); break
      case 'knife':
        if (f.target) {wind(390,.48,.74,0,.45,3500); wind(1900,.59,.72,.52); thud(.54); thud(.87)}
        break
      case 'guard': wind(350,.3,1.4,0,.27,2300); chime(277,.35); break
      case 'inspect': tone(420,.09,1.62,0,1200); chime(880,1.14); break
      case 'clash': chime(296); wind(5600,.6,1.65,1.06,.008); thud(1.05); break
      case 'save': for(const h of [330,495,660]) tone(h,.109,2.9,.18,h*1.02)
        wind(560,.23,2,0,.6,3800); break
      case 'poison': wind(2400,.29,3,0,.57,240); tone(126,.11,2.4,.3,49); break
      case 'duel': tone(185,.09,1.45,0,159); wind(600,.12,1.6); break
      case 'speech': wind(620,.12,.92); break
      case 'waiting': tone(69,.12,1.6); break
      case 'reveal': wind(330,.44,1.22,0,.55,3200); chime(345,.75); thud(.77); break
      case 'dawn': case 'exile':
        if (f.fx==='dawn') wind(1280,.17,4,0,.65)
        if (f.gone?.length) {chime(84,.25); wind(670,.32,2.5,.38)}
        break
      case 'shot':
        for (const [i,d] of [.29,.52,.85].entries()) {
          wind(3500,1.6/(1+i*4),.68,d,.003,80)
          tone(165,.64/(1+i),.82,d,24)
        }
        break
      case 'badge': case 'transfer': if (f.target) chime(470,.68); break
      case 'tear': wind(4200,.35,1.25); break
      case 'finale':
        chime(f.result==='狼人胜'?54:138)
        wind(370,.45,6,0,1.4)
        f.finale.order.forEach((id,i)=>{
          wind(1700,.19,.26,flipTime(i),.012)
          tone(f.roles[id]==='狼人'?145:720,.056,.56,flipTime(i))
        })
        chime(220,finaleTime(f.config.n))
    }
  }
  return {unlock,level,play,stop,touch,muteVoice,muteEffects,get effectsMuted(){return muted}}
}
