import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { realpath, readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = await realpath(fileURLToPath(new URL('.', import.meta.url)))
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.webp':'image/webp', '.json':'application/json; charset=utf-8',
  '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf', '.otf':'font/otf',
  '.wav':'audio/wav', '.m4a':'audio/mp4' }

export const webResource = /^(?:index\.html|salt-lake\.css|js\/[A-Za-z0-9_-]+\.js|assets\/(?:art|audio|fx)\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:webp|json|wav)|assets\/fonts\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:woff2?|ttf|otf))$/
const portableResource = /^(?:cloud-config\.json|offline-media\/(?:index\.json|(?:series|replays)\/[A-Za-z0-9_-]{1,100}\.json|audio\/[A-Za-z0-9_-]{1,100}\/(?:p-(?:[1-9]|1[0-2])|[1-9][0-9]*-(?:[0-9]|1[0-2]))\.m4a))$/

export async function serve(req, res) {
  try {
    if (!['GET','HEAD'].includes(req.method) || !/^127\.0\.0\.1:\d+$/.test(req.headers.host) ||
        req.socket && req.headers.host !== '127.0.0.1:' + req.socket.localPort) return res.writeHead(403).end()
    const raw = req.url.split('?')[0]
    if (!raw.startsWith('/')) return res.writeHead(404).end()
    const file = decodeURIComponent(raw.slice(1)) || 'index.html'
    if (!webResource.test(file) && !portableResource.test(file)) return res.writeHead(404).end()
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
