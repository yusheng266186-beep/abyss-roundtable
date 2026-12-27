param([int]$Port = 0)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $PSScriptRoot).Path.TrimEnd('\', '/')
$types = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.webp' = 'image/webp'
  '.json' = 'application/json; charset=utf-8'
  '.woff2' = 'font/woff2'
  '.woff' = 'font/woff'
  '.ttf'  = 'font/ttf'
  '.otf'  = 'font/otf'
  '.wav'  = 'audio/wav'
  '.m4a'  = 'audio/mp4'
}
$allow = '^(?:index\.html|salt-lake\.css|js/[A-Za-z0-9_-]+\.js|assets/(?:art|audio|fx)/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:webp|json|wav)|assets/fonts/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:woff2?|ttf|otf)|cloud-config\.json|offline-media/(?:index\.json|(?:series|replays)/[A-Za-z0-9_-]{1,100}\.json|audio/[A-Za-z0-9_-]{1,100}/(?:p-(?:[1-9]|1[0-2])|[1-9][0-9]*-(?:[0-9]|1[0-2]))\.m4a))\z'

if ($Port -le 0) {
  $tcp = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
  $tcp.Start()
  $Port = $tcp.LocalEndpoint.Port
  $tcp.Stop()
}

$url = "http://127.0.0.1:$Port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
$listener.Start()
Write-Host "教室白板已就绪（Windows 原生免安装模式），请保持窗口开启：$url"
Start-Process $url

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    try {
      if ($req.HttpMethod -cnotin @('GET', 'HEAD') -or $req.Headers['Host'] -cne "127.0.0.1:$Port") {
        $res.StatusCode = 403; $res.Close(); continue
      }
      # 在 URI 规范化之前检验原始路径，只解码一次。
      $path = $req.RawUrl.Split('?')[0]
      if (-not $path.StartsWith('/')) { $res.StatusCode = 404; $res.Close(); continue }
      $raw = [System.Uri]::UnescapeDataString($path.Substring(1))
      if ([string]::IsNullOrEmpty($raw)) { $raw = 'index.html' }
      if ($raw -cnotmatch $allow) { $res.StatusCode = 404; $res.Close(); continue }
      $full = $root
      foreach ($part in $raw.Split('/')) {
        $full = [System.IO.Path]::Combine($full, $part)
        $link = [System.IO.File]::GetAttributes($full) -band [System.IO.FileAttributes]::ReparsePoint
        if ($link) { break }
      }
      if ($link) {
        $res.StatusCode = 403; $res.Close(); continue
      }
      $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
      $bytes = [System.IO.File]::ReadAllBytes($full)
      $res.StatusCode = 200
      $res.ContentType = $types[$ext]
      $res.ContentLength64 = $bytes.Length
      $res.AddHeader('Cache-Control', 'no-cache')
      $res.AddHeader('X-Content-Type-Options', 'nosniff')
      $res.AddHeader('Referrer-Policy', 'no-referrer')
      $res.AddHeader('Cross-Origin-Resource-Policy', 'same-origin')
      $res.AddHeader('X-Frame-Options', 'DENY')
      if ($req.HttpMethod -eq 'GET') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
      $res.Close()
    } catch {
      try { $res.StatusCode = 404; $res.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
}
