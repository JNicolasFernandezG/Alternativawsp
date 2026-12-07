param(
  [int]$Port = 4173,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Url = "http://127.0.0.1:$Port/"

# Si ya hay una instancia corriendo en este puerto, solo abrimos el navegador
try {
  $tcp = New-Object System.Net.Sockets.TcpClient
  $iar = $tcp.BeginConnect('127.0.0.1', $Port, $null, $null)
  if ($iar.AsyncWaitHandle.WaitOne(250, $false) -and $tcp.Connected) {
    $tcp.Close()
    Write-Host "La app ya estaba abierta en $Url" -ForegroundColor Yellow
    if (-not $NoBrowser) {
  Start-Process $Url
}
    exit 0
  }
  $tcp.Close()
} catch {
  # Puerto libre, continuamos
}

$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.ico'  = 'image/x-icon'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Url)
$listener.Start()

Write-Host ""
Write-Host "==============================================" -ForegroundColor Green
Write-Host "  Asistodo - Generador wa.me (Servidor local)" -ForegroundColor Green
Write-Host "==============================================" -ForegroundColor Green
Write-Host "  URL: $Url"
Write-Host "  Deja esta ventana abierta mientras uses la app."
Write-Host "  Para apagarla, cerra esta ventana o presiona Ctrl+C."
Write-Host ""

if (-not $NoBrowser) {
  Start-Process $Url
}

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $request = $context.Request
    $response = $context.Response

    try {
      $reqPath = [Uri]::UnescapeDataString($request.Url.AbsolutePath)
      if ([string]::IsNullOrWhiteSpace($reqPath) -or $reqPath -eq '/') {
        $reqPath = '/index.html'
      }

      $relativePath = $reqPath.TrimStart('/').Replace('/', '\')
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $RootDir $relativePath))

      if (-not $fullPath.StartsWith($RootDir, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        $response.StatusCode = 404
        $notFound = [System.Text.Encoding]::UTF8.GetBytes('Archivo no encontrado')
        $response.ContentType = 'text/plain; charset=utf-8'
        $response.ContentLength64 = $notFound.Length
        $response.OutputStream.Write($notFound, 0, $notFound.Length)
      } else {
        $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
        $response.ContentType = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
        $response.Headers.Add('Cache-Control', 'no-cache')
        $bytes = [System.IO.File]::ReadAllBytes($fullPath)
        $response.StatusCode = 200
        $response.ContentLength64 = $bytes.Length
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
      }
    } catch {
      $response.StatusCode = 500
    } finally {
      $response.OutputStream.Close()
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
