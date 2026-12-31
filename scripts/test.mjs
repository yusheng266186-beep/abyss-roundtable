import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 在全部测试子进程退出后核对正式文件，连内容相同的替换写入也要报错。
const file = new URL('../memory/models.json', import.meta.url)
async function snapshot() {
  try {
    const { ino, mtimeNs } = await stat(file, { bigint: true })
    return { ino, mtimeNs, hash: createHash('sha256').update(await readFile(file)).digest('hex') }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
const before = await snapshot()
const root = await mkdtemp(join(tmpdir(), 'arena-test-memory-'))
try {
  const result = spawnSync(process.execPath, ['--test', ...process.argv.slice(2)], {
    stdio: 'inherit', env: { ...process.env, WEREWOLF_MEMORY_ROOT: root }
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally {
  await rm(root, { recursive: true, force: true })
  assert.deepEqual(await snapshot(), before, '测试改写了正式 memory/models.json')
  console.log('正式 memory/models.json 未写入，SHA-256', before?.hash ?? '文件不存在')
}
