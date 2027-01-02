import { EFFORTS, normalizeConfig, resolveVoiceMode, project, JUDGE_VOICE, VOICES_BY_GENDER } from '../../web/js/protocol.js'

export const validId = id => typeof id === 'string' && /^[\w-]{1,100}$/.test(id)
export const origins = extra => ['http://127.0.0.1:*', 'http://localhost:*', ...extra]
export const pick = (data, keys) => Object.fromEntries(keys.filter(key => data?.[key] !== undefined).map(key => [key, data[key]]))

// 同步和签名共用同一条路径规则。桶内键必须与公开索引里的逻辑路径逐字对应。
export function staticAssetKey(path) {
  if (typeof path === 'string' && /^assets\/(?:art|fx|audio)\/[\w.-]+\.(?:json|webp|wav|m4a)$/.test(path)) {
    return 'static-' + path
  }
}

export function audioKey(game, path, director = false) {
  if (!validId(game) || typeof path !== 'string' || !path.startsWith('/voice/' + game + '/')) return
  const file = path.slice(('/voice/' + game + '/').length)
  const privateTrack = /^d-[1-9]\d*-0\.wav$/.test(file)
  if (!(director && privateTrack) && !/^(?:p-(?:[1-9]|1[0-2])|[1-9]\d*-(?:[0-9]|1[0-2]))\.wav$/.test(file)) return
  return (privateTrack ? 'audio-director/' : 'audio/') + game + '/' + file.slice(0, -4) + '.m4a'
}

export function audioPaths(frame, director) {
  const paths = [frame.audio, ...(frame.phase === 'end' ? (frame.postgame || []).map(item => item.audio) : [])]
    .filter(path => audioKey(frame.game, path))
  if (director && audioKey(frame.game, frame.observer?.audio, true)) paths.push(frame.observer.audio)
  return paths
}

const configKeys = ['n','wolves','gods','villagers','self','sheriff','focus','judgeVoice','seats']
const seatKeys = ['id','model','voice','gender','coat']
function board(config) {
  if (!config) return
  const fields = pick(config, configKeys)
  if (fields.seats) fields.seats = fields.seats.map(seat => pick(seat, seatKeys))
  return fields
}

export function publicMeta(meta) {
  const row = pick(meta, ['game','status','classification','result','createdAt','updatedAt','endedAt','audioCount',
    'directorAudioCount','postgameCount','human','hasHuman','memory','effectiveEffort','persistentSession','strictModelOnly','strictFog'])
  // 只公开模型名或仓库标识，不带出本机绝对路径、地址参数或嵌套配置。
  if (typeof meta.voiceModel === 'string' && /^[\p{L}\d_][\p{L}\d_.-]*(?:\/[\p{L}\d_][\p{L}\d_.-]*)?$/u.test(meta.voiceModel)) {
    row.voiceModel = meta.voiceModel
  }
  if (meta.status !== 'ended') delete row.result
  if (meta.status === 'running') delete row.directorAudioCount
  row.frames = pick(meta.frames, ['public'])
  row.config = board(meta.config)
  return row
}

// 榜单的最新心得可能来自合集之外的对局，仅老师可以读取。
export function publicSeries(detail) {
  return { ...detail, leaderboard: detail.leaderboard.map(row => ({ ...row, lesson: '' })) }
}

// 在写入可直链访问的公开轨和读取直播时都执行投影，只有终局公告可以翻牌。
export function publicFrame(frame) {
  const { observer, reflectionRole, reflectionSeat, ...fields } = project(frame)
  fields.config = board(fields.config)
  if (!audioKey(frame.game, fields.audio)) {
    delete fields.audio
    delete fields.cues
  }
  if (fields.postgame) fields.postgame = fields.postgame.map(item => {
    const entry = pick(item, ['id','model','role','speech','reflection','lessons','execution'])
    if (item.audio === '/voice/' + frame.game + '/p-' + item.id + '.wav' && audioKey(frame.game, item.audio)) {
      Object.assign(entry, pick(item, ['audio','cues']))
    }
    return entry
  })
  return fields
}

function requireFields(data, keys) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      !Object.keys(data).every(key => keys.includes(key))) throw RangeError('指令字段无效')
}

export function commandData(data) {
  const { type, action, speed, config, expectedGame } = data
  const common = ['type', 'expectedGame']
  if (expectedGame != null && !validId(expectedGame)) throw RangeError('局号无效')
  if (speed !== undefined && ![0.5, 1, 2].includes(speed)) throw RangeError('倍速无效')
  if (type === 'start') {
    const flags = ['voice','memory','blindStart','postgame','persistentSession','strictModelOnly','strictFog']
    requireFields(data, [...common,'config','human','pace','speed','effort','voiceMode', ...flags])
    resolveVoiceMode(data)
    if (data.effort !== undefined && !EFFORTS.includes(data.effort)) throw RangeError('思考档位无效')
    if (flags.some(key => data[key] !== undefined && typeof data[key] !== 'boolean') ||
        data.pace !== undefined && !['auto','manual'].includes(data.pace)) throw RangeError('开局选项无效')
    if (config !== undefined) {
      requireFields(config, configKeys)
      const normalized = normalizeConfig(config)
      if (normalized.judgeVoice !== JUDGE_VOICE) throw RangeError('法官声线无效')
      for (const seat of config.seats || []) {
        requireFields(seat, seatKeys)
        if (seat.voice && !Object.values(VOICES_BY_GENDER).flat().includes(seat.voice)) throw RangeError('声线无效')
      }
    }
    return { ...data, human: 0 }
  }
  if (type === 'control') {
    requireFields(data, [...common,'action','speed'])
    if (!['pause','resume','step','auto','manual','speed','retry','stop'].includes(action) ||
        action === 'speed' && speed === undefined) throw RangeError('遥控动作无效')
  } else if (type === 'clearMemory') {
    requireFields(data, ['type','model'])
    if ('model' in data && (typeof data.model !== 'string' || data.model !== '' && !data.model.trim())) {
      throw RangeError('模型名无效')
    }
  } else if (type === 'deleteReplay' || type === 'backfill') {
    requireFields(data, ['type','game'])
    if (!validId(data.game)) throw RangeError('局号无效')
  } else if (type === 'probe' || type === 'sync') requireFields(data, ['type'])
  else throw RangeError('指令类型无效')
  return data
}
