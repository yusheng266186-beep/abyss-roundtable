import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { open, realpath } from 'node:fs/promises'
import { buffer } from 'node:stream/consumers'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = await realpath(fileURLToPath(new URL('.', import.meta.url)))
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.webp':'image/webp', '.json':'application/json; charset=utf-8',
  '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf', '.otf':'font/otf',
  '.wav':'audio/wav', '.m4a':'audio/mp4' }

export const webResource = /^(?:index\.html|salt-lake\.css|js\/[A-Za-z0-9_-]+\.js|assets\/(?:art|audio|fx)\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:webp|json|wav|m4a)|assets\/fonts\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:woff2?|ttf|otf))$/
const portableResource = /^(?:cloud-config\.json|offline-media\/(?:index\.json|(?:series|replays)\/[A-Za-z0-9_-]{1,100}\.json|audio\/[A-Za-z0-9_-]{1,100}\/(?:p-(?:[1-9]|1[0-2])|[1-9][0-9]*-(?:[0-9]|1[0-2]))\.m4a))$/

export async function serve(req, res) {
  let handle
  try {
    if (!['GET','HEAD'].includes(req.method) || !/^127\.0\.0\.1:\d+$/.test(req.headers.host) ||
        req.socket && req.headers.host !== '127.0.0.1:' + req.socket.localPort) return res.writeHead(403).end()
    const raw = req.url.split('?')[0]
    if (!raw.startsWith('/')) return res.writeHead(404).end()
    const file = decodeURIComponent(raw.slice(1)) || 'index.html'
    if (!webResource.test(file) && !portableResource.test(file)) return res.writeHead(404).end()
    const path = await realpath(join(directory, file))
    if (path !== directory + sep + file.split('/').join(sep)) return res.writeHead(403).end()
    handle = await open(path, 'r')
    const stat = await handle.stat()
    if (!stat.isFile()) return res.writeHead(404).end()
    const { size } = stat
    const headers = { 'Content-Type':types[extname(path)], 'Accept-Ranges':'bytes',
      'Cache-Control':'no-cache', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
      'Cross-Origin-Resource-Policy':'same-origin', 'X-Frame-Options':'DENY' }
    let start = 0, end = size - 1, status = 200
    if (req.headers.range !== undefined) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(req.headers.range)
      if (!match || !(match[1] || match[2])) start = size
      else if (!match[1]) start = Math.max(0, size - Number(match[2]))
      else {
        start = Number(match[1])
        if (match[2]) end = Math.min(end, Number(match[2]))
      }
      if (start > end) {
        return res.writeHead(416, { ...headers, 'Content-Range':'bytes */' + size, 'Content-Length':0 }).end()
      }
      status = 206
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
    }
    const bytes = req.method === 'HEAD' ? undefined : status === 200 ? await handle.readFile() :
      await buffer(handle.createReadStream({ start, end, autoClose:false }))
    res.writeHead(status, { ...headers, 'Content-Length':end - start + 1 })
    res.end(bytes)
  } catch { res.writeHead(404).end() }
  finally { await handle?.close() }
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
