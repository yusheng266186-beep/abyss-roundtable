#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-8125}"

echo "正在启动《深渊圆桌 · 盐湖之下》前端预览服务..."
python3 -u -c "
import http.server, socketserver, os, webbrowser, threading, time
os.chdir('$DIR/web')
class ReuseTCPServer(socketserver.TCPServer):
    allow_reuse_address = True
httpd = ReuseTCPServer(('127.0.0.1', 0), http.server.SimpleHTTPRequestHandler)
port = httpd.server_address[1]
url = f'http://127.0.0.1:{port}/'
print(f'已启动本地预览：{url}', flush=True)
print('快捷键：Space 下一幕 | R 播放Ming-3.0语音 | G 上帝/盲猜 | Tab 切13个场景 | S 组局(5~12人) | H 真人纠错 | F 全屏', flush=True)
threading.Timer(0.4, lambda: webbrowser.open(url)).start()
httpd.serve_forever()
"
