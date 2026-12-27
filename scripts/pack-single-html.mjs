import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, parseEnv } from 'node:util'
import { Script } from 'node:vm'
import { envFile, gatewayAddress, root } from './cloud-env.mjs'

const web = join(root, 'web')
const inline = text => text.replace(/<\/(?=script|style)/gi, '<\\/')
const read = name => readFile(join(web, name), 'utf8')

// 只处理生产入口使用的具名导入、具名声明和导出列表，其他模块语法在打包时拒绝。
function names(list) {
  const fields = list.split(',').map(item => item.trim()).filter(Boolean)
  if (fields.some(name => !/^[a-zA-Z_$][\w$]*$/.test(name))) throw Error('不支持的模块绑定')
  return fields
}

async function bundle() {
  const visiting = new Set(), modules = new Map()
  async function visit(id) {
    if (modules.has(id)) return
    if (visiting.has(id)) throw Error('模块循环依赖：' + [...visiting, id].join(' → '))
    visiting.add(id)
    const imports = [], exports = []
    const source = await read(join('js', id))
    const body = source
      .replace(/^import\s*\{([^}]+)\}\s*from\s*['"]\.\/([\w-]+\.js)['"][ \t]*;?[ \t]*$/gm, (_, list, file) => {
        imports.push({ file, fields: names(list) })
        return ''
      })
      .replace(/^export\s*\{([^}]+)\}[ \t]*;?[ \t]*$/gm, (_, list) => {
        exports.push(...names(list))
        return ''
      })
      .replace(/^export\s+((?:async\s+)?function|class|const)\s+([\w$]+)/gm, (_, kind, name) => {
        exports.push(name)
        return kind + ' ' + name
      })
    if (/\bimport\s*\(/.test(body) || new Set(exports).size !== exports.length) throw Error('模块语法不受支持：' + id)
    const bindings = [], dependencies = []
    for (const { file, fields } of imports) {
      await visit(file)
      for (const name of fields) {
        if (!modules.get(file).exports.includes(name)) throw Error(file + ' 未导出 ' + name)
      }
      bindings.push('{' + fields.join(',') + '}')
      dependencies.push('modules[' + JSON.stringify(file) + ']')
    }
    // 依赖已按拓扑序就绪。每个模块独享函数作用域，入口也能使用顶层 await。
    const code = 'modules[' + JSON.stringify(id) + '] = await (async (' + bindings.join(',') + ') => {\n' +
      body + '\nreturn {' + exports.join(',') + '}\n})(' + dependencies.join(',') + ')\n'
    modules.set(id, { code, exports })
    visiting.delete(id)
  }
  await visit('main.js')
  return '(async () => {\n"use strict"\nconst modules = Object.create(null)\n' +
    [...modules.values()].map(item => item.code).join('\n') + '})()'
}

export async function packSingleHtml({ gatewayUrl, destination = join(root, 'dist/深渊圆桌-教室白板.html') }) {
  const config = { gatewayUrl: gatewayAddress(gatewayUrl) }
  const [template, css, js] = await Promise.all([read('index.html'), read('salt-lake.css'), bundle()])
  const boot = 'window.__ARENA_SINGLE_HTML__ = ' + JSON.stringify(config) + ';'
  // 签名尚未到达时也不能触发相对本地文件请求。
  const html = template
    .replace('<link rel="stylesheet" href="salt-lake.css">', () => '<style>\n:root{--lake-bg:none}\n' + inline(css) + '\n</style>')
    .replace('<script type="module" src="js/main.js"></script>', () =>
      '<script>' + inline(boot) + '</script>\n<script>\n' + inline(js) + '\n</script>')
  const bytes = Buffer.byteLength(html)
  if (bytes >= 1_000_000) throw Error('单文件白板体积超限')
  if (/<link\b[^>]*\brel\s*=\s*["']?stylesheet|<script\b[^>]*\bsrc\s*=/i.test(html)) throw Error('仍有外部脚本或样式')
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)]
  if (scripts.length !== 2 || !html.includes('<style>')) throw Error('白板入口模板不匹配')
  for (const [, source] of scripts) new Script(source)

  await mkdir(dirname(destination), { recursive: true })
  const temp = destination + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temp, html, { flag: 'wx' })
    await rename(temp, destination)
  } finally { await rm(temp, { force: true }) }
  return { destination, bytes }
}

async function configuredGateway() {
  if (process.env.GATEWAY_URL) return process.env.GATEWAY_URL
  const file = await open(envFile)
  try {
    for await (const line of file.readLines()) {
      if (/^\s*(?:export\s+)?GATEWAY_URL\s*=/.test(line)) return parseEnv(line).GATEWAY_URL
    }
  } finally { await file.close() }
}

if (import.meta.main ?? (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try {
    const { values } = parseArgs({ options: { gateway: { type: 'string' }, out: { type: 'string' } } })
    const { destination, bytes } = await packSingleHtml({
      gatewayUrl: values.gateway ?? await configuredGateway(), destination: values.out })
    console.log('已生成 %s（%d 字节）', destination, bytes)
  } catch {
    console.error('单文件白板打包失败，请检查网关地址、入口模块和输出路径。')
    process.exitCode = 1
  }
}
