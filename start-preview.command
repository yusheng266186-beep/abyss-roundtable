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
print('快捷键：空格 演播或暂停 | R 重播 | G 切换视角 | Tab 高光场景 | S 组局选座 | L 战局与票型 | F 全屏', flush=True)
threading.Timer(0.4, lambda: webbrowser.open(url)).start()
httpd.serve_forever()
"
