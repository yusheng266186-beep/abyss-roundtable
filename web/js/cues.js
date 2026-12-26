// 只控制本地演播，不参与任何玩家回合的裁决。时长用毫秒，镜头和音轨用秒。
export const minimum=Object.freeze({
  knife:4100,inspect:4300,save:4000,poison:4000,guard:3800,clash:4400,shot:4200,
  reveal:4600,badge:3800,transfer:3900,tear:3900,duel:4000,plot:4500,dawn:4000,
  exile:3900,night:3500,waiting:2600
})
export const beat=Object.freeze({
  claw:.65,knife:.68,inspect:1.15,thunder:1.18,guard:.68,save:.76,poison:.73,
  clash:1.05,fracture:1.10,fire:.32,shot:.50,tear:.48,volley:.85,reveal:.95,
  badge:1.18,transfer:1.18,exile:.67,dawn:.51
})
export const clamp=x=>Math.min(1,Math.max(0,x))
export const ease=x=>clamp(x)**2*(3-2*clamp(x))

// 只接受投影后的导演行动。身份倒影开关独立控制水底虚影。
export const canPlayFx=f=>f.phase!=='night' || Boolean(f.observer?.role && f.reflectionSeat && !f.human && !f.seat)

// 只按公开公告选片。整夜折叠后每帧的 fx 都可能是 night，入口由播放器记住。
export function judgeClip(f,nightEntry=false) {
  if (f.audio || f.observer?.fx || f.seat?.turn) return
  let key
  switch (f.fx) {
    case 'night': if (nightEntry) key='night'; break
    case 'dawn': key=f.gone.length?'dawn-loss':'dawn-peace'; break
    case 'badge': if (f.badge) key='badge'; break
    case 'transfer': case 'tear': case 'reveal': case 'shot': key=f.fx; break
    case 'exile': key=f.gone.length?'exile':'peace-day'; break
    case 'finale': key=({'好人胜':'win-good','狼人胜':'win-wolf','和局':'draw'})[f.result]
  }
  if (key) return 'assets/audio/judge-'+key+'.wav'
}

// 读音合成只使用当前字幕。标点延长静默，字形决定相邻音节的重音与长短。
export function cadence(text,seconds) {
  let length=0
  const syllables=Array.from(text,char=>{
    const code=char.codePointAt(0),pause=/[，。、：？！；…\s]/.test(char)
    const start=length
    length+=pause?(/[。！？]/.test(char)?1.8:1.25):.82+code%11*.036
    return {start,end:length,weight:pause?0:.48+code%13*.04}
  })
  return age=>{
    const k=age*length/seconds
    const s=syllables.find(s=>k>=s.start && k<s.end)
    if (!s?.weight) return 0
    const u=(k-s.start)/(s.end-s.start)
    return s.weight*Math.sin(u*Math.PI)**.72*(.8+.2*Math.sin(8*u))
  }
}

const red=[1,.08,.04],gold=[1,.64,.22],blue=[.25,.74,1],jade=[.19,1,.69]
// 色温、边缘压暗量、冲击起点、震幅。只接受 project 后的演出名。
const shots={
  plot:[red,.27],knife:[red,.44,beat.knife,11],inspect:[blue,.36],
  thunder:[red,.4,beat.thunder,8],guard:[blue,.23],save:[jade,.21],
  poison:[[.65,.16,1],.41],clash:[red,.44,beat.fracture,13],shot:[gold,.45,beat.shot,12],
  tear:[gold,.34,beat.tear,7],reveal:[gold,.31,beat.reveal,7],exile:[[.91,.84,.67],.4,beat.exile,5],
  duel:[blue,.28],last:[[1,.87,.66],.37],waiting:[gold,.17]
}
export function feedback(f,age,xs,width) {
  if (!canPlayFx(f)) return {focus:width/2,tint:blue,shade:0,shake:[0,0],flash:0,shock:-1}
  const {fx,phase}=f
  const evil=fx==='inspect' && f.inspectResult==='查杀'
  const key=phase==='pk'?'duel':phase==='last'?'last':evil && age>=beat.inspect?'thunder':fx
  const [color,depth=0,hit=0,amplitude=0]=shots[key] || [blue]
  const leaders=fx==='reveal'?f.ballots.at(-1).leaders:null
  const group=leaders || (key==='duel'?f.pair || f.ballots.at(-1).leaders:null)
  const id=f.shot?.[1] || f.target || f.gone?.[0] || f.source || f.speaker
  const focus=group?.length?group.reduce((sum,id)=>sum+xs[id-1],0)/group.length:xs[id-1] ?? width/2
  const sustained=['last','waiting','duel'].includes(key)
  const power=ease(age/(fx==='shot'?.19:.42))*(sustained?1:1-ease((age-1.35)/2.2))
  const tint=fx==='clash' && age<beat.clash?jade:fx==='inspect' && !evil && age>=beat.inspect?gold:color
  const impact=amplitude && !(fx==='knife' && !f.target || fx==='exile' && !f.gone.length || leaders && !leaders.length)
  const d=age-hit
  const punch=impact && d>=0 && d<.42?amplitude*(1-d/.42)**3:0
  const flash=punch?1-ease(d/(key==='thunder'?.10:.12)):0
  const shake=punch?[punch*Math.cos(d*97),-punch*.69*Math.cos(d*133)]:[0,0]
  return {focus,tint,shade:depth*power,shake,flash,shock:impact && d>=0 && d<2.4?d:-1}
}
