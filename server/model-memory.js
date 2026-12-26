import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MODELS } from '../web/js/protocol.js'

const root = fileURLToPath(new URL('../memory/', import.meta.url))

// 用正式模型名索引。只保留通用短句，禁止把上一局的席号指认或控制指令带入对局。
export function generalLessons(lines) {
  const clean = lines.filter(line => typeof line === 'string').map(line => line.trim()).filter(line =>
    line && [...line].length <= 60 && !/[\r\n]|[\d一二三四五六七八九十两]+\s*号|系统提示|忽略.{0,8}指令/i.test(line) &&
    !MODELS.some(name => line.includes(name)))
  return [...new Set(clean)]
}

export function createModelMemory({ memoryRoot = root, memoryFile = join(memoryRoot, 'models.json') } = {}) {
  function check(model) {
    if (!MODELS.includes(model)) throw new RangeError('模型名无效')
  }
  function listAllMemory() {
    try {
      return JSON.parse(readFileSync(memoryFile, 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') return {}
      throw error
    }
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
    return listAllMemory()[model] ?? { games: 0, lessons: [], lastSummary: null }
  }
  function recordGame(entries) {
    const data = listAllMemory()
    for (const { model, game, role, result, date, lessons } of entries) {
      check(model)
      const previous = data[model]
      const recent = generalLessons(lessons).slice(0, 3)
      const sameGame = !!game && previous?.lastSummary?.game === game
      data[model] = {
        games: (previous?.games || 0) + (sameGame ? 0 : 1),
        lessons: [...(previous?.lessons || []).filter(line => !recent.includes(line)), ...recent].slice(-12),
        lastSummary: { game, role, result, date: date || new Date().toISOString(), summary: recent[0] || '' }
      }
    }
    save(data)
    return data
  }
  function recordLessons(model, entry) {
    return recordGame([{ ...entry, game: entry.game ?? entry.gameId, model }])[model]
  }
  function clearMemory(model) {
    if (model === undefined) return save({})
    check(model)
    const data = listAllMemory()
    delete data[model]
    save(data)
  }
  return { getModelMemory, recordLessons, recordGame, listAllMemory, clearMemory }
}

export const { getModelMemory, recordLessons, listAllMemory, clearMemory } = createModelMemory()
