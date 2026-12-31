import {safe} from './icons.js'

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
  if (f.audio || f.observer?.fx || f.seat?.turn || f.voiceMode && f.voiceMode!=='realtime') return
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

export function formatSpeechHtml(text) {
  return safe(text).replace(/(?<!\d)(?:1[0-2]|[1-9])号/g,'<em class="seat-ref">$&</em>')
}

// 去掉引文，条件、转述和问句不作为本人表态。保留同一发言中独立的肯定句。
export function directStatements(text) {
  return text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"]*"|'[^']*'/g,'…').replace(/[ \t　]/g,'')
    .split(/(?<=[。！？!?；;\n])/)
    .filter(s=>!/[?？]|如果|假如|假设|要是|倘若|万一|若是|假使|除非|即使|据说|听说|转述|引用|原话|说过|(?:他|她|你|有人|号)(?:刚才|曾经|刚刚)?(?:说|认为|声称|喊|报|表示|建议|觉得|的意思是)|没说|并非|否认|不是说|并不是|不(?:认为|觉得|相信|赞成|建议)[，,：:]/.test(s))
    .map(s=>s.replace(/(?:^|[，,])若.+/,''))
}

// 整句匹配座号前后的语义，只转换明确的本人表态。
function plainStance(phrase) {
  const match=phrase.match(/^(.*?)(\d{1,2}号|十[一二]号|[一二三四五六七八九十]号)(.*)$/)
  if (!match) return phrase
  const [,before,seat,after]=match
  if (!before || /^(?:我)?(?:昨晚|昨夜|首夜)?(?:查验|查|验)了?$/.test(before)) {
    if (after==='是好人') return '金水'+seat
    if (after==='是狼人') return '查杀'+seat
  }
  if (/^(?:我)?(?:觉得|认为|先看)?$/.test(before)) {
    if (after==='大概率是好人') return '保'+seat
    if (/^(?:是?在?假冒预言家|像狼(?:人)?|像(?:是)?(?:在)?(?:暗中)?帮狼(?:人)?说话)$/.test(after)) return '踩'+seat
  }
  if (!after) {
    if (/^(?:我)?怀疑$/.test(before)) return '踩'+seat
    if (/^(?:我)?(?:相信|信任)$/.test(before)) return '保'+seat
    if (/^(?:我)?(?:建议)?(?:大家)?(?:今天)?(?:优先|先)?(?:投给?|出)$/.test(before)) return '归票'+seat
  }
  return phrase
}

// 仅摘出发言者在原话中直接表态的短语。宁可漏掉含混转述，也不把别人的话记在他名下。
export function extractStance(text,f={}) {
  if (f.phase && !['speak','last','campaign','focus','pk'].includes(f.phase)) return []
  const claims=new Map()
  const digits='零一二三四五六七八九十'
  for (const sentence of directStatements(text)) {
    const direct=sentence.replace(/((?:查验|查|验)了?[\d一二三四五六七八九十]{1,2}号)[，,]?(?:他|她|结果)?(?:为|是)?(金水|查杀|好人|狼人)(?=[，,。！!；;\n]|$)/g,'$1是$2')
    for (const clause of direct.split(/[，,。！!；;\n]/)) {
      const phrase=plainStance(clause.replace(/^(?:所以|但是|但|现在|今天|这轮|昨晚|昨夜|首夜|刚才)/,''))
      const role=phrase.match(/^(?:我(?:才|就)?(?:是|跳|认|来跳)|跳)(预言家|女巫|猎人|守卫|平民|狼人)$/)
      if (role || /^预言家(?:在这里|在这)?$/.test(phrase)) claims.set('跳','跳'+(role?.[1] || '预言家'))
      const hit=phrase.match(/^(?:我)?(?:今天|昨晚|昨夜|首夜|这轮|暂时|先|要|来)?(?:(归票|保|踩|金水|查杀)(?:给|是)?|(?:验了?|查验?了?|给|报)?)(\d{1,2}|十一|十二|[一二三四五六七八九十])号(?:是|发|一张)?(金水|查杀)?$/)
      if (!hit) continue
      const [,prefix,num,result]=hit
      const id=/^\d/.test(num)?Number(num):num.length===2?10+digits.indexOf(num[1]):digits.indexOf(num)
      const key=result || prefix
      if (key && id>0 && id<=(f.config?.n ?? 12)) claims.set(key,key+' '+id+'号')
    }
  }
  const keys=['跳','查杀','金水','保','踩'].filter(k=>claims.has(k))
  const labels=keys.slice(0,claims.has('归票')?2:3).map(k=>claims.get(k))
  if (claims.has('归票')) labels.push(claims.get('归票'))
  return labels
}

export function thoughtTags({tags,quote}) {
  if (tags?.length) return tags.slice(0,2)
  return [['防倒钩',/倒钩|切割/],['藏银水',/银水|解药/],['拟刀口',/刀口|落刀|自刀/],
    ['盘票型',/票|警徽/],['排狼坑',/队友|狼坑|狼队/],['追验人',/验|金水|查杀/]]
    .filter(([,pattern])=>pattern.test(quote)).slice(0,2).map(([tag])=>tag)
}
