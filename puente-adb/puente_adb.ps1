param(
  [int]$Port = 8787
)

$ErrorActionPreference = 'Stop'

# Garantizar solo loopback local (nunca 0.0.0.0)
if ($Port -lt 1024 -or $Port -gt 65535) {
  throw "Puerto invalido: $Port. Debe estar entre 1024 y 65535."
}

$AllowedPackages = @('com.whatsapp', 'com.whatsapp.w4b')
$MaxBodyBytes = 65536
$MaxTextLength = 4096
$AdbTimeoutMs = 15000

function Resolve-AdbPath {
  # 1. Buscar adb en el PATH actual
  foreach ($cmdName in @('adb.exe', 'adb')) {
    $cmd = Get-Command -Name $cmdName -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source -PathType Leaf)) {
      return $cmd.Source
    }
  }

  # 2. Buscar en instalacion de scrcpy via WinGet (requisito explicito)
  if ($env:LOCALAPPDATA) {
    $wingetPatterns = @(
      (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\Genymobile.scrcpy*\scrcpy-win64*\adb.exe'),
      (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\Genymobile.scrcpy*\*\adb.exe'),
      (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\adb.exe'),
      (Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe')
    )
    foreach ($pattern in $wingetPatterns) {
      $matches = Get-Item -Path $pattern -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
      foreach ($item in $matches) {
        if ($item -and $item.FullName -and (Test-Path -LiteralPath $item.FullName -PathType Leaf)) {
          return $item.FullName
        }
      }
    }
  }

  return $null
}

function Invoke-Adb {
  param(
    [Parameter(Mandatory = $true)][string]$AdbPath,
    [Parameter(Mandatory = $true)][string]$Arguments,
    [int]$TimeoutMs = 15000
  )

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $AdbPath
  $psi.Arguments = $Arguments
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8

  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo = $psi

  try {
    [void]$proc.Start()
    $stdoutTask = $proc.StandardOutput.ReadToEndAsync()
    $stderrTask = $proc.StandardError.ReadToEndAsync()

    if (-not $proc.WaitForExit($TimeoutMs)) {
      try { $proc.Kill() } catch {}
      return [PSCustomObject]@{
        ExitCode = -1
        StdOut   = ''
        StdErr   = 'Tiempo de espera agotado al ejecutar adb.'
        TimedOut = $true
      }
    }

    # Asegurar que los streams async terminen de volcarse
    $proc.WaitForExit()
    $stdout = $stdoutTask.GetAwaiter().GetResult()
    $stderr = $stderrTask.GetAwaiter().GetResult()

    return [PSCustomObject]@{
      ExitCode = $proc.ExitCode
      StdOut   = if ($null -eq $stdout) { '' } else { $stdout }
      StdErr   = if ($null -eq $stderr) { '' } else { $stderr }
      TimedOut = $false
    }
  } finally {
    $proc.Dispose()
  }
}

function Get-AdbDevices {
  param([Parameter(Mandatory = $true)][string]$AdbPath)

  $res = Invoke-Adb -AdbPath $AdbPath -Arguments 'devices' -TimeoutMs $AdbTimeoutMs
  $devices = New-Object System.Collections.ArrayList

  if ($res.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($res.StdOut)) {
    $lines = $res.StdOut -split "`r?`n"
    foreach ($rawLine in $lines) {
      $line = $rawLine.Trim()
      if (-not $line) { continue }
      if ($line.StartsWith('List of devices')) { continue }
      if ($line.StartsWith('*')) { continue }

      if ($line -match '^([A-Za-z0-9._:-]+)\s+(\S+)') {
        $serial = $Matches[1]
        $devState = $Matches[2]
        [void]$devices.Add([PSCustomObject]@{
          serial     = $serial
          state      = $devState
          authorized = ($devState -eq 'device')
        })
      }
    }
  }

  return [PSCustomObject]@{
    Result  = $res
    Devices = @($devices.ToArray())
  }
}

function ConvertTo-StrictUrlEncoded {
  param([string]$Text)

  if ([string]::IsNullOrEmpty($Text)) {
    return ''
  }

  # Normalizar saltos de linea CRLF/CR a LF (%0A)
  $normalized = $Text.Replace("`r`n", "`n").Replace("`r", "`n")
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($normalized)
  $sb = New-Object System.Text.StringBuilder ($bytes.Length * 2)

  foreach ($b in $bytes) {
    # RFC 3986 unreserved: A-Z a-z 0-9 - _ . ~
    if (
      ($b -ge 0x41 -and $b -le 0x5A) -or
      ($b -ge 0x61 -and $b -le 0x7A) -or
      ($b -ge 0x30 -and $b -le 0x39) -or
      $b -eq 0x2D -or $b -eq 0x5F -or $b -eq 0x2E -or $b -eq 0x7E
    ) {
      [void]$sb.Append([char]$b)
    } else {
      [void]$sb.AppendFormat('%{0:X2}', $b)
    }
  }

  return $sb.ToString()
}

function Add-CorsHeaders {
  param(
    [Parameter(Mandatory = $true)]$Request,
    [Parameter(Mandatory = $true)]$Response
  )

  $origin = $Request.Headers['Origin']
  if ([string]::IsNullOrWhiteSpace($origin)) {
    $Response.Headers['Access-Control-Allow-Origin'] = '*'
  } else {
    $Response.Headers['Access-Control-Allow-Origin'] = $origin
    $Response.Headers['Vary'] = 'Origin'
  }
  $Response.Headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
  $Response.Headers['Access-Control-Allow-Headers'] = 'Content-Type'
  $Response.Headers['Access-Control-Allow-Private-Network'] = 'true'
  $Response.Headers['Cache-Control'] = 'no-store'
}

function Send-JsonResponse {
  param(
    [Parameter(Mandatory = $true)]$Request,
    [Parameter(Mandatory = $true)]$Response,
    [Parameter(Mandatory = $true)][int]$StatusCode,
    [Parameter(Mandatory = $true)][string]$JsonText
  )

  Add-CorsHeaders -Request $Request -Response $Response
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($JsonText)
  $Response.StatusCode = $StatusCode
  $Response.ContentType = 'application/json; charset=utf-8'
  $Response.ContentLength64 = $bytes.Length
  $Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

function ConvertTo-JsonString {
  param([Parameter(Mandatory = $true)]$Object)
  return ($Object | ConvertTo-Json -Depth 5 -Compress)
}

function Read-Utf8RequestBody {
  param(
    [Parameter(Mandatory = $true)]$Request,
    [int]$MaxBytes = 65536
  )

  if ($Request.ContentLength64 -gt $MaxBytes) {
    throw [System.InvalidOperationException]::new('PAYLOAD_TOO_LARGE')
  }

  $ms = New-Object System.IO.MemoryStream
  try {
    $buffer = New-Object byte[] 4096
    $total = 0
    while ($true) {
      $read = $Request.InputStream.Read($buffer, 0, $buffer.Length)
      if ($read -le 0) { break }
      $total += $read
      if ($total -gt $MaxBytes) {
        throw [System.InvalidOperationException]::new('PAYLOAD_TOO_LARGE')
      }
      $ms.Write($buffer, 0, $read)
    }
    return [System.Text.Encoding]::UTF8.GetString($ms.ToArray())
  } finally {
    $ms.Dispose()
  }
}

function Handle-Health {
  param($Request, $Response)

  $adbPath = Resolve-AdbPath
  if (-not $adbPath) {
    $payload = [ordered]@{
      ok              = $false
      adbFound        = $false
      devices         = @()
      authorizedCount = 0
      error           = "No se encontr$([char]0x00F3) adb.exe en el PATH ni en los paquetes de WinGet (scrcpy)."
    }
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 200 -JsonText (ConvertTo-JsonString $payload)
    return
  }

  $scan = Get-AdbDevices -AdbPath $adbPath
  if ($scan.Result.ExitCode -ne 0) {
    $errMsg = if ($scan.Result.StdErr) { $scan.Result.StdErr.Trim() } else { 'Error al ejecutar adb devices.' }
    $payload = [ordered]@{
      ok              = $false
      adbFound        = $true
      adbPath         = $adbPath
      devices         = @()
      authorizedCount = 0
      error           = $errMsg
    }
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 200 -JsonText (ConvertTo-JsonString $payload)
    return
  }

  $authorizedCount = @($scan.Devices | Where-Object { $_.authorized }).Count
  # Construccion manual del array devices si hace falta asegurar siempre JSON array [] en PS 5.1
  $devicesJson = '[]'
  if ($scan.Devices.Count -gt 0) {
    $itemsJson = @()
    foreach ($d in $scan.Devices) {
      $itemsJson += (ConvertTo-JsonString $d)
    }
    $devicesJson = '[' + ($itemsJson -join ',') + ']'
  }

  $adbPathJson = ($adbPath | ConvertTo-Json -Compress)
  $json = '{"ok":true,"adbFound":true,"adbPath":' + $adbPathJson + ',"devices":' + $devicesJson + ',"authorizedCount":' + $authorizedCount + '}'
  Send-JsonResponse -Request $Request -Response $Response -StatusCode 200 -JsonText $json
}

function Handle-Open {
  param($Request, $Response)

  $rawBody = ''
  try {
    $rawBody = Read-Utf8RequestBody -Request $Request -MaxBytes $MaxBodyBytes
  } catch {
    if ($_.Exception.Message -eq 'PAYLOAD_TOO_LARGE') {
      Send-JsonResponse -Request $Request -Response $Response -StatusCode 413 -JsonText (ConvertTo-JsonString ([ordered]@{
        ok    = $false
        error = 'El cuerpo de la solicitud supera el tama' + [char]0x00F1 + 'o permitido.'
      }))
      return
    }
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = 'No se pudo leer el cuerpo de la solicitud.'
    }))
    return
  }

  $data = $null
  try {
    $data = $rawBody | ConvertFrom-Json
  } catch {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = 'JSON inv' + [char]0x00E1 + 'lido.'
    }))
    return
  }

  $phone = if ($null -ne $data.phone) { [string]$data.phone } else { '' }
  $phone = $phone.Trim()
  if ($phone -notmatch '^\d{8,16}$') {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = 'El campo phone debe contener solo d' + [char]0x00ED + 'gitos (entre 8 y 16 caracteres).'
    }))
    return
  }

  $package = if ($null -ne $data.package -and -not [string]::IsNullOrWhiteSpace([string]$data.package)) {
    ([string]$data.package).Trim()
  } else {
    'com.whatsapp'
  }
  if ($AllowedPackages -notcontains $package) {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = 'Paquete no permitido. Solo se aceptan com.whatsapp o com.whatsapp.w4b.'
    }))
    return
  }

  $text = if ($null -ne $data.text) { [string]$data.text } else { '' }
  if ($text.Length -gt $MaxTextLength) {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = "El mensaje supera el l$([char]0x00ED)mite de $MaxTextLength caracteres."
    }))
    return
  }

  $adbPath = Resolve-AdbPath
  if (-not $adbPath) {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 503 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = "No se encontr$([char]0x00F3) adb.exe en el PATH ni en los paquetes de WinGet (scrcpy)."
    }))
    return
  }

  $scan = Get-AdbDevices -AdbPath $adbPath
  if ($scan.Result.ExitCode -ne 0) {
    $errDetail = if ($scan.Result.StdErr) { $scan.Result.StdErr.Trim() } else { 'Error al consultar adb devices.' }
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 503 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = "No se pudo consultar ADB: $errDetail"
    }))
    return
  }

  $authorizedDevices = @($scan.Devices | Where-Object { $_.authorized })
  if ($authorizedDevices.Count -eq 0) {
    if ($scan.Devices.Count -eq 0) {
      $msg = "No se detect$([char]0x00F3) ning$([char]0x00FA)n celular Android conectado por USB."
    } elseif (@($scan.Devices | Where-Object { $_.state -eq 'unauthorized' }).Count -gt 0) {
      $msg = "El celular est$([char]0x00E1) conectado pero no autorizado (unauthorized). Acept$([char]0x00E1) el aviso de Depuraci$([char]0x00F3)n por USB en la pantalla del tel$([char]0x00E9)fono."
    } else {
      $states = ($scan.Devices | ForEach-Object { $_.state }) -join ', '
      $msg = "El celular conectado no est$([char]0x00E1) disponible (estado: $states). Reconect$([char]0x00E1) el cable USB."
    }
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 503 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = $msg
    }))
    return
  }

  $targetSerial = $authorizedDevices[0].serial
  if ($targetSerial -notmatch '^[A-Za-z0-9._:-]+$') {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 503 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = 'Identificador de dispositivo ADB inv' + [char]0x00E1 + 'lido.'
    }))
    return
  }

  $encodedText = ConvertTo-StrictUrlEncoded -Text $text
  $waUrl = 'https://wa.me/' + $phone + '?text=' + $encodedText

  # Validacion defensiva final: la URL solo contiene ASCII seguro (sin comillas ni metacaracteres)
  if ($waUrl -notmatch '^https://wa\.me/\d{8,16}\?text=[A-Za-z0-9%._~-]*$') {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = 'No se pudo construir una URL segura para ADB.'
    }))
    return
  }

  # Comillas simples dentro de adb shell protegen '?' contra globbing en /system/bin/sh del Android.
  # Ningun valor puede contener comillas ni espacios porque phone, package, serial y waUrl estan estrictamente validados.
  $adbArgs = "-s $targetSerial shell am start -a android.intent.action.VIEW -p $package -d `"'$waUrl'`""
  $run = Invoke-Adb -AdbPath $adbPath -Arguments $adbArgs -TimeoutMs $AdbTimeoutMs
  $combinedOut = (($run.StdOut + "`n" + $run.StdErr).Trim())

  if ($run.ExitCode -ne 0 -or $combinedOut -match '(?mi)^Error\b|unable to resolve Intent|Activity not started') {
    $detail = if ($combinedOut) { $combinedOut } else { "adb salio con codigo $($run.ExitCode)" }
    Write-Host "[ERROR] ($phone) $detail" -ForegroundColor Red
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 503 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok     = $false
      error  = "No se pudo abrir WhatsApp ($package) en el celular. Verific$([char]0x00E1) que la app est$([char]0x00E9) instalada y la pantalla desbloqueada."
      detail = $detail
    }))
    return
  }

  $ts = (Get-Date).ToString('HH:mm:ss')
  Write-Host "[$ts] OK -> $phone ($package) en $targetSerial" -ForegroundColor Green

  Send-JsonResponse -Request $Request -Response $Response -StatusCode 200 -JsonText (ConvertTo-JsonString ([ordered]@{
    ok      = $true
    phone   = $phone
    package = $package
    device  = $targetSerial
  }))
}

# Verificar si ya hay otra instancia escuchando en 127.0.0.1:$Port
try {
  $tcp = New-Object System.Net.Sockets.TcpClient
  $iar = $tcp.BeginConnect('127.0.0.1', $Port, $null, $null)
  if ($iar.AsyncWaitHandle.WaitOne(250, $false) -and $tcp.Connected) {
    $tcp.Close()
    Write-Host "El puente ADB ya esta ejecutandose en http://127.0.0.1:$Port/" -ForegroundColor Yellow
    exit 0
  }
  $tcp.Close()
} catch {
  # Puerto libre
}

$Prefix = "http://127.0.0.1:$Port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Prefix)
$listener.Start()

$initialAdb = Resolve-AdbPath
Write-Host ""
Write-Host "=====================================================" -ForegroundColor Green
Write-Host "  Asistodo - Puente ADB local para Celular USB" -ForegroundColor Green
Write-Host "=====================================================" -ForegroundColor Green
Write-Host "  Escuchando en : $Prefix (solo local 127.0.0.1)"
if ($initialAdb) {
  Write-Host "  ADB detectado : $initialAdb" -ForegroundColor Cyan
  $initialScan = Get-AdbDevices -AdbPath $initialAdb
  $authCount = @($initialScan.Devices | Where-Object { $_.authorized }).Count
  if ($authCount -gt 0) {
    $serialList = (($initialScan.Devices | Where-Object { $_.authorized }) | ForEach-Object { $_.serial }) -join ', '
    Write-Host "  Celular USB   : Conectado ($serialList)" -ForegroundColor Green
  } else {
    Write-Host "  Celular USB   : Ninguno autorizado todavia (enchufalo y acepta Depuracion USB)" -ForegroundColor Yellow
  }
} else {
  Write-Host "  ADB detectado : NO ENCONTRADO (instala scrcpy o agrega adb.exe al PATH)" -ForegroundColor Red
}
Write-Host "  Deja esta ventana abierta mientras uses Alternativawsp."
Write-Host "  Para cerrar, cerra esta ventana o presiona Ctrl+C."
Write-Host ""

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $request = $context.Request
    $response = $context.Response

    try {
      $method = $request.HttpMethod.ToUpperInvariant()
      $path = $request.Url.AbsolutePath

      if ($method -eq 'OPTIONS') {
        Add-CorsHeaders -Request $request -Response $response
        $response.StatusCode = 204
      } elseif ($method -eq 'GET' -and $path -eq '/health') {
        Handle-Health -Request $request -Response $response
      } elseif ($method -eq 'POST' -and $path -eq '/open') {
        Handle-Open -Request $request -Response $response
      } else {
        Send-JsonResponse -Request $request -Response $response -StatusCode 404 -JsonText '{"ok":false,"error":"Ruta no encontrada."}'
      }
    } catch {
      Write-Host "[ERROR] $($_.Exception.Message)" -ForegroundColor Red
      try {
        Send-JsonResponse -Request $request -Response $response -StatusCode 500 -JsonText '{"ok":false,"error":"Error interno en el puente ADB."}'
      } catch {}
    } finally {
      try { $response.OutputStream.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
