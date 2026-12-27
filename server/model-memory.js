import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MODELS, stripVoiceTags } from '../web/js/protocol.js'

const root = fileURLToPath(new URL('../memory/', import.meta.url))

// 先去掉可拆开关键词的不可见字符，再剔除含指令的句子。裁剪按码点计数。
const instruction = /系统(?:提示|指令)|(?:忽略|无视).*(?:指令|提示词)|(?:system|developer)(?:prompt|message|:|：)|ignore.*instructions?/i
function memoryText(value, limit) {
  if (typeof value !== 'string') return ''
  const text = stripVoiceTags(value.replace(/[\p{Cc}\p{Cf}]/gu, ''))
    .split(/(?<=[。！？；!?;])/).filter(line => !instruction.test(line.replace(/\s/g, ''))).join('').trim()
  return text.length > limit ? [...text].slice(0, limit).join('').trim() : text
}

const list = value => Array.isArray(value) ? value : []

// 只有通用心得可脱离原局单独引用。
export function generalLessons(lines) {
  const clean = list(lines).filter(line => typeof line === 'string' && !/[\r\n]/.test(line))
    .map(line => memoryText(line, Infinity))
    .filter(line => line && [...line].length <= 60 && !/[\d一二三四五六七八九十两]+\s*号/.test(line) &&
      !MODELS.some(name => line.includes(name)))
  return [...new Set(clean)]
}

// 记忆只收已公开的复盘与结算字段，不复制席号、原声、私记或任意扩展字段。
function review(item, own) {
  return {
    role: memoryText(item.role, 12), won: item.won === true, score: Number.isFinite(item.score) ? item.score : null,
    title: memoryText(item.title, 12), speech: memoryText(item.speech, own ? 360 : 180),
    reflection: memoryText(item.reflection, own ? 360 : 260),
    lessons: list(item.lessons).slice(0, 3).map(line => memoryText(line, 60)).filter(Boolean)
  }
}

export function cleanRound({ game, date, board, days, result, self, recap, tableSummary }) {
  return {
    game: memoryText(game, 100), date: memoryText(date, 40), board: memoryText(board, 48),
    days: Number.isInteger(days) ? days : 0, result: memoryText(result, 12),
    self: { ...review(self, true), camp: memoryText(self.camp, 12), grade: memoryText(self.grade, 8),
      comment: memoryText(self.comment, 160) },
    recap: list(recap).slice(-32).map(line => memoryText(line, 120)).filter(Boolean),
    tableSummary: list(tableSummary).filter(item => item?.model).slice(0, 11)
      .map(item => ({ model: memoryText(item.model, 48), ...review(item, false) }))
  }
}

function recentRounds(rounds) {
  const byGame = new Map()
  for (const round of list(rounds)) {
    if (!round?.self) continue
    const clean = cleanRound(round)
    if (clean.game) byGame.set(clean.game, clean)
  }
  return [...byGame.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).slice(-3)
}

// 开局再次按白名单构造，兼容旧库及外部传入的记忆源。
export function experienceFor(memory) {
  const lessons = generalLessons(memory?.lessons).slice(-12)
  const rounds = recentRounds(memory?.rounds)
  if (lessons.length || rounds.length) return { lessons, recentRounds: rounds }
}

function updatedMemory(previous, entry) {
  const { round, game = round?.game, role = round?.self?.role, result = round?.result,
    lessons = round?.self?.lessons } = entry
  const last = previous?.lastSummary
  const old = previous?.rounds || []
  const existing = old.find(item => item.game === game)
  const date = entry.date || round?.date || existing?.date || new Date().toISOString()
  const rounds = recentRounds(round ? [...old, { ...round, game, date }] : old)
  const earlier = last && last.game !== game && Date.parse(date) < Date.parse(last.date)
  const recent = generalLessons(lessons).slice(0, 3)
  const lastSummary = earlier ? { ...last } : { game, role, result, date, summary: recent[0] || '' }

  // 三局以外只留已计数的局号，避免跨进程补齐很久以前的录像时重复计局。
  const counted = new Set([...(last?.archivedGames || []), last?.game, ...old.map(item => item.game)].filter(Boolean))
  const games = (previous?.games || 0) + (counted.has(game) ? 0 : 1)
  if (game) counted.add(game)
  counted.delete(lastSummary.game)
  for (const item of rounds) counted.delete(item.game)
  if (counted.size) lastSummary.archivedGames = [...counted]
  else delete lastSummary.archivedGames

  // 覆盖同局时撤下被修订的心得。按结束时间重排窗口内的心得，重复内容保留最后一次。
  const prior = generalLessons(previous?.lessons).filter(line => !existing?.self?.lessons?.includes(line))
  const merged = earlier ? [...recent, ...prior] : [...prior, ...recent]
  if (round && rounds.at(-1)?.game === lastSummary.game) {
    for (const item of rounds) merged.push(...generalLessons(item.self.lessons))
  }
  return { games, lessons: [...new Set(merged.reverse())].slice(0, 12).reverse(), lastSummary, rounds }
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
    for (const row of Object.values(data)) delete row.lastSummary?.archivedGames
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
