// 走正式裁判的四天受控对局，只替换模型答卷，禁用语音、复盘和经验库。
import { GameEngine } from '../../server/game-engine.js'
import { DirectorPace } from '../../server/director-pace.js'
import { ACTIONS, isSpeech } from '../../web/js/protocol.js'

export async function decisionMatch() {
  const tracks = { director: [], public: [] }
  const engine = new GameEngine({ game: 'decision-test', seed: '盐湖决策', config: { n: 12, focus: true },
    voice: false, memory: false, postgame: false, persistentSession: false,
    pace: new DirectorPace({ mode: 'auto', measure: () => 0 }),
    onFrame: (track, frame) => tracks[track].push(frame),
    invoke: async id => {
      const { day, phase: kind, round } = engine.s
      const choice = select(kind, id, day, round)
      const ballot = kind === 'knife' ? (round === 3 ? '重投' : '初票') : ''
      const monologue = '[Sigh] 私措' + day + '-' + kind + ballot + '-' + id + '。我得先核对昨天的投票，看看谁在临时跟票，再权衡误伤的风险。'
      return { data: { choice, monologue, tags: ['[Uhm]核对', '隐秘取舍'], voice_emotion: '中性' } }
    } })
  const seats = role => engine.s.alive.filter(id => engine.s.roles[id] === role)
  const [seer] = seats('预言家'), [guard] = seats('守卫'), [witch] = seats('女巫'), [hunter] = seats('猎人')
  const [a,b,c,d] = seats('平民'), [w,x,y,z] = engine.s.queue
  const choose = (kind, target) => target ? { action: ACTIONS[kind][2], target } : { action: ACTIONS[kind][1] }
  function select(kind, id, day, round) {
    if (kind === 'knife') {
      if (day === 1) return choose(kind, round === 3 || [w,x].includes(id) ? a : b)
      return choose(kind, day === 3 ? b : 0)
    }
    if (kind === 'guard') return choose(kind, day === 1 ? witch : 0)
    if (kind === 'check') return choose(kind, day === 1 ? w : day === 2 ? b : 0)
    if (kind === 'medicine') return day === 1 ? { action: '救', target: a } :
      day === 3 ? { action: '毒', target: x } : choose(kind)
    if (kind === 'run') return { action: [hunter,a,b].includes(id) ? '参选' : '不参选' }
    if (kind === 'stay') return { action: id === b ? '退水' : '留选' }
    if (kind === 'elect' || kind === 'revote') return choose(kind, hunter)
    if (kind === 'invite') return choose(kind, id === guard ? seer : id === seer ? guard : 0)
    if (kind === 'vote') {
      if (day === 1) return choose(kind, [a,b].includes(id) ? hunter : [c,d].includes(id) ? w : 0)
      const target = day === 2 ? a : day === 3 ? y : z
      return choose(kind, id === target ? (day === 2 ? y : 0) : target)
    }
    if (kind === 'shot') return choose(kind, w)
    if (kind === 'transfer') return choose(kind, id === hunter ? a : 0)
    if (isSpeech(kind) && id !== z) return { action: '发言', text: '我想听听前一位为什么临时改变了主意。' }
    return choose(kind)
  }
  await engine.run()
  return { ...tracks, engine, seer, guard, witch, hunter, a, b, w, x, y, z }
}
