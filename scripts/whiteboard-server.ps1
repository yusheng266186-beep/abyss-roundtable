param([int]$Port = 0)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $PSScriptRoot).Path.TrimEnd('\', '/')
$types = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.webp' = 'image/webp'
  '.json' = 'application/json; charset=utf-8'
  '.wav'  = 'audio/wav'
  '.m4a'  = 'audio/mp4'
}
$allow = '^(?:index\.html|salt-lake\.css|cloud-config\.json|js/[\w-]+\.js|assets/(?:art|audio|fx)/[\w.-]+\.(?:webp|json|wav)|offline-media/(?:[\w-]+/)*[\w-]+\.(?:m4a|json))$'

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
      if ($req.HttpMethod -notin @('GET', 'HEAD')) { $res.StatusCode = 403; $res.Close(); continue }
      $raw = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath).TrimStart('/')
      if ([string]::IsNullOrEmpty($raw)) { $raw = 'index.html' }
      if ($raw -notmatch $allow) { $res.StatusCode = 404; $res.Close(); continue }
      $full = [System.IO.Path]::GetFullPath((Join-Path $root ($raw -replace '/', '\')))
      if (-not $full.StartsWith($root + '\', [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
        $res.StatusCode = 404; $res.Close(); continue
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
