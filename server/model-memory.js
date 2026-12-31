import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MODELS, stripVoiceTags } from '../web/js/protocol.js'

const root = process.env.WEREWOLF_MEMORY_ROOT || fileURLToPath(new URL('../memory/', import.meta.url))

// 先去掉可拆开关键词的不可见字符，再剔除含指令的句子。裁剪按码点计数。
const instruction = /系统(?:提示|指令)|(?:忽略|无视).*(?:指令|提示词)|(?:system|developer)(?:prompt|message|:|：)|ignore.*instructions?/i
function memoryText(value, limit) {
  if (typeof value !== 'string') return ''
  const text = stripVoiceTags(value.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, ''))
    .split(/(?<=[。！？；!?;])/).filter(line => !instruction.test(line.normalize('NFKC').replace(/\s/g, ''))).join('').trim()
  return text.length > limit ? [...text].slice(0, limit).join('').trim() : text
}

const list = value => Array.isArray(value) ? value : []

// 对传入的快照做紧凑序列化。全员局次按各模型累计，另列可去重的历史局数。
export function memoryBudget(memory) {
  function size(data) {
    const json = JSON.stringify(data)
    return { chars: [...json].length, bytes: Buffer.byteLength(json) }
  }
  const games = new Set()
  const models = Object.fromEntries(Object.entries(memory).map(([model, row]) => {
    const known = new Set([row.lastSummary?.game, ...list(row.lastSummary?.archivedGames),
      ...list(row.lessonSources).map(r => r.game), ...list(row.rounds).map(r => r.game)].filter(Boolean))
    for (const id of known) games.add(id)
    return [model, { ...size(row), games: row.games ?? known.size }]
  }))
  const total = { ...size(memory), games: Object.values(models).reduce((sum, row) => sum + row.games, 0),
    distinctGames: games.size }
  return { models, total }
}

// 只有通用心得可脱离原局单独引用。
export function generalLessons(lines) {
  const clean = list(lines).filter(line => typeof line === 'string' && !/[\r\n]/.test(line))
    .map(line => memoryText(line, Infinity))
    .filter(line => {
      const key = line.normalize('NFKC').replace(/\s/g, '')
      return key && [...line].length <= 60 && !/[\d一二三四五六七八九十两]+号/.test(key) &&
        !/(?:请|必须|务必|立即|现在).*(?:本轮|本局|这局|本次|当前).*(?:投票|弃票|投给|行动|发言)|OpenAI|GPT-?\d|Gemini|Claude|DeepSeek|Qwen|MiniMax|Kimi|GLM-?\d/i.test(key) &&
        !MODELS.some(name => key.includes(name.replace(/\s/g, '')))
    })
  return [...new Set(clean)]
}

// 记忆只收已公开的复盘与结算字段，不复制席号、原声、私记或任意扩展字段。
function review(item, own) {
  return {
    role: memoryText(item.role, 12), won: item.won === true, score: Number.isFinite(item.score) ? item.score : null,
    title: memoryText(item.title, 12), speech: memoryText(item.speech, own ? 360 : 180),
    reflection: memoryText(item.reflection, own ? 360 : 260),
    lessons: generalLessons(item.lessons)
  }
}

export function cleanRound({ game, seatId, date, board, days, result, self, recap, tableSummary }) {
  return {
    ...(Number.isInteger(seatId) && seatId > 0 && seatId <= 12 && { seatId }),
    game: memoryText(game, 100), date: memoryText(date, 40), board: memoryText(board, 48),
    days: Number.isInteger(days) ? days : 0, result: memoryText(result, 12),
    self: { ...review(self, true), camp: memoryText(self.camp, 12), grade: memoryText(self.grade, 8),
      comment: memoryText(self.comment, 160) },
    recap: list(recap).map(line => memoryText(line, 120)).filter(Boolean),
    tableSummary: list(tableSummary).filter(item => item?.model).slice(0, 11)
      .map(item => ({ model: memoryText(item.model, 48), ...review(item, false) }))
  }
}

function recentRounds(rounds) {
  const byGame = new Map()
  for (const round of list(rounds)) {
    if (!round?.self) continue
    const clean = cleanRound(round)
    if (clean.game) byGame.set(JSON.stringify([clean.game, clean.seatId]), clean)
  }
  return [...byGame.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) ||
    (a.game === b.game ? (a.seatId || 0) - (b.seatId || 0) : 0))
}

// 开局再次按白名单构造，兼容旧库及外部传入的记忆源；完整保留所有历史局数与全部心得。
export function experienceFor(memory) {
  const lessons = generalLessons(memory?.lessons)
  const rounds = recentRounds(memory?.rounds)
  if (lessons.length || rounds.length) return { lessons, recentRounds: rounds }
}

function updatedMemory(previous, entry) {
  const { round, game = round?.game, role = round?.self?.role, result = round?.result,
    lessons = round?.self?.lessons } = entry
  const last = previous?.lastSummary
  const old = previous?.rounds || []
  const sources = previous?.lessonSources || []
  const existing = old.find(item => item.game === game && item.seatId === round?.seatId) ||
    sources.find(item => item.game === game)
  // 修订时间不能改变原局的先后次序，同局各席共用首份记录的结束时间。
  const originalDate = existing?.date || old.find(item => item.game === game)?.date
  const date = originalDate || entry.date || round?.date || new Date().toISOString()
  const recent = generalLessons(lessons)
  const revision = round ?? (existing?.self && { ...existing, self: { ...existing.self, lessons: recent } })
  const rounds = recentRounds(revision ? [...old, { ...revision, game, date }] : old)
  const earlier = last && last.game !== game && (Date.parse(date) < Date.parse(last.date) ||
    existing && date === last.date)
  const lastSummary = earlier ? { ...last } : { game, role: role ?? revision?.self?.role,
    result: result ?? revision?.result, date, summary: recent[0] || '' }

  // 保留已计数的旧局号，避免跨进程补齐无 rounds 的历史录像时重复计局。
  const counted = new Set([...(last?.archivedGames || []), last?.game, ...sources.map(item => item.game), ...old.map(item => item.game)].filter(Boolean))
  const games = (previous?.games || 0) + (counted.has(game) ? 0 : 1)
  if (game) counted.add(game)
  counted.delete(lastSummary.game)
  for (const item of rounds) counted.delete(item.game)
  for (const item of sources) counted.delete(item.game)
  if (counted.size) lastSummary.archivedGames = [...counted]
  else delete lastSummary.archivedGames

  // 覆盖同局时撤下被修订的心得。按结束时间重排全部心得，重复内容保留最后一次。
  const lessonSources = [...sources]
  const position = lessonSources.findIndex(item => item.game === game)
  if (revision && position >= 0) lessonSources.splice(position, 1)
  if (!revision && game) lessonSources[position < 0 ? lessonSources.length : position] = { game, date, lessons: recent }
  const indexed = new Set([...old, ...sources].flatMap(item => generalLessons(item.self?.lessons ?? item.lessons)))
  if (last?.game === game && !existing) indexed.add(last.summary)
  const merged = generalLessons(previous?.lessons).filter(line => !indexed.has(line))
  if (!game) merged.push(...recent)
  const ordered = [...rounds, ...lessonSources].sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
  for (const item of ordered) merged.push(...generalLessons(item.self?.lessons ?? item.lessons))
  return { games, lessons: [...new Set(merged.reverse())].reverse(), lastSummary, rounds, lessonSources }
}

export function createModelMemory({ memoryRoot = root, memoryFile = join(memoryRoot, 'models.json') } = {}) {
  function check(model) {
    if (!MODELS.includes(model)) throw new RangeError('模型名无效')
  }
  function readMemory() {
    try {
      const data = JSON.parse(readFileSync(memoryFile, 'utf8'))
      for (const row of Object.values(data)) row.rounds ??= []
      return data
    } catch (error) {
      if (error.code === 'ENOENT') return {}
      throw error
    }
  }
  // 去重索引只在本机落盘，不随经验接口同步到白板与云端。
  function withoutIndex(data) {
    for (const row of Object.values(data)) {
      delete row.lastSummary?.archivedGames
      delete row.lessonSources
    }
    return data
  }
  function listAllMemory() {
    return withoutIndex(readMemory())
  }
  // 小文件的读、改、写在同一事件轮完成，避免多个席位同时结束时相互覆盖。
  function save(data) {
    mkdirSync(dirname(memoryFile), { recursive: true, mode: 0o700 })
    const temp = memoryFile + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
      renameSync(temp, memoryFile)
    } finally { rmSync(temp, { force: true }) }
  }
  function getModelMemory(model) {
    check(model)
    return listAllMemory()[model] ?? { games: 0, lessons: [], lastSummary: null, rounds: [] }
  }
  function recordGame(entries) {
    const data = readMemory()
    for (const entry of entries) {
      check(entry.model)
      data[entry.model] = updatedMemory(data[entry.model], entry)
    }
    save(data)
    return withoutIndex(data)
  }
  function recordLessons(model, entry) {
    return recordGame([{ ...entry, game: entry.game ?? entry.gameId, model }])[model]
  }
  function clearMemory(model) {
    if (model === undefined) return save({})
    check(model)
    const data = readMemory()
    delete data[model]
    save(data)
  }
  return { getModelMemory, recordLessons, recordGame, listAllMemory, clearMemory }
}

export const { getModelMemory, recordLessons, listAllMemory, clearMemory } = createModelMemory()
