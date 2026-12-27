import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { realpath, readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = await realpath(fileURLToPath(new URL('.', import.meta.url)))
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.webp':'image/webp', '.json':'application/json',
  '.wav':'audio/wav', '.m4a':'audio/mp4' }

export async function serve(req, res) {
  try {
    if (!['GET','HEAD'].includes(req.method) || !/^127\.0\.0\.1:\d+$/.test(req.headers.host)) return res.writeHead(403).end()
    let file = decodeURIComponent(req.url.split('?')[0]).slice(1) || 'index.html'
    if (!/^(?:index\.html|salt-lake\.css|cloud-config\.json|js\/[\w-]+\.js|assets\/(?:art|audio|fx)\/[\w.-]+\.(?:webp|json|wav)|offline-media\/(?:[\w-]+\/)*[\w-]+\.(?:m4a|json))$/.test(file)) {
      return res.writeHead(404).end()
    }
    const path = await realpath(join(directory, file))
    if (path !== directory + sep + file.split('/').join(sep)) return res.writeHead(403).end()
    const bytes = await readFile(path)
    res.writeHead(200, { 'Content-Type':types[extname(path)], 'Content-Length':bytes.length,
      'Cache-Control':'no-cache', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
      'Cross-Origin-Resource-Policy':'same-origin', 'X-Frame-Options':'DENY' })
    res.end(req.method === 'GET' ? bytes : undefined)
  } catch { res.writeHead(404).end() }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer(serve)
  server.listen(0, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + server.address().port
    console.log('教室白板已就绪，请保持窗口开启。', url)
    const [cmd,...args] = process.platform === 'win32' ? ['cmd.exe','/c','start','',url] : ['open',url]
    spawn(cmd,args,{ stdio:'ignore' }).on('error', () => console.log('请在浏览器中打开上方地址。'))
  })
}
