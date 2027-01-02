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
$allow = '^(?:index\.html|salt-lake\.css|js/[A-Za-z0-9_-]+\.js|assets/(?:art|audio|fx)/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:webp|json|wav|m4a)|assets/fonts/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:woff2?|ttf|otf)|cloud-config\.json|offline-media/(?:index\.json|(?:series|replays)/[A-Za-z0-9_-]{1,100}\.json|audio/[A-Za-z0-9_-]{1,100}/(?:p-(?:[1-9]|1[0-2])|[1-9][0-9]*-(?:[0-9]|1[0-2]))\.m4a))\z'

function ConvertTo-ByteOffset([string]$Digits) {
  [long]$value = 0
  if ([long]::TryParse($Digits, [ref]$value)) { return $value }
  # 仅传入已校验的数字，超长端点按文件边界截断。
  return [long]::MaxValue
}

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
    $stream = $null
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
      $stream = [System.IO.File]::OpenRead($full)
      $size = $stream.Length
      [long]$start = 0
      [long]$end = $size - 1
      $res.StatusCode = 200
      $res.ContentType = $types[$ext]
      $res.AddHeader('Accept-Ranges', 'bytes')
      $res.AddHeader('Cache-Control', 'no-cache')
      $res.AddHeader('X-Content-Type-Options', 'nosniff')
      $res.AddHeader('Referrer-Policy', 'no-referrer')
      $res.AddHeader('Cross-Origin-Resource-Policy', 'same-origin')
      $res.AddHeader('X-Frame-Options', 'DENY')
      $range = $req.Headers['Range']
      if ($null -ne $range) {
        if ($range -notmatch '^bytes=([0-9]*)-([0-9]*)\z' -or -not ($Matches[1] -or $Matches[2])) {
          $start = $size
        } elseif (-not $Matches[1]) {
          $start = [Math]::Max([long]0, $size - (ConvertTo-ByteOffset $Matches[2]))
        } else {
          $start = ConvertTo-ByteOffset $Matches[1]
          if ($Matches[2]) { $end = [Math]::Min($end, (ConvertTo-ByteOffset $Matches[2])) }
        }
        if ($start -gt $end) {
          $res.StatusCode = 416
          $res.AddHeader('Content-Range', "bytes */$size")
          $res.ContentLength64 = 0
          $res.Close()
          continue
        }
        $res.StatusCode = 206
        $res.AddHeader('Content-Range', "bytes $start-$end/$size")
      }
      $remaining = $end - $start + 1
      $res.ContentLength64 = $remaining
      if ($req.HttpMethod -eq 'GET') {
        $stream.Position = $start
        $buffer = New-Object byte[] 65536
        while ($remaining -gt 0) {
          $count = $stream.Read($buffer, 0, [Math]::Min([long]$buffer.Length, $remaining))
          if ($count -eq 0) { break }
          $res.OutputStream.Write($buffer, 0, $count)
          $remaining -= $count
        }
      }
      $res.Close()
    } catch {
      try { $res.StatusCode = 404; $res.Close() } catch {}
    } finally {
      if ($null -ne $stream) { $stream.Dispose() }
    }
  }
} finally {
  $listener.Stop()
}
