param(
  [int]$Port = 8787
)

$ErrorActionPreference = 'Stop'

# Garantizar solo loopback local (nunca 0.0.0.0)
if ($Port -lt 1024 -or $Port -gt 65535) {
  throw "Puerto invalido: $Port. Debe estar entre 1024 y 65535."
}

$AllowedPackages = @('com.whatsapp', 'com.whatsapp.w4b')
$MaxBodyBytes = 524288
$MaxTextLength = 4096
$MaxRoundItems = 30
$AdbTimeoutMs = 15000
$RoundInterDeviceDelayMs = 150
$script:RoundRobinCursor = 0
$script:ConfigFilePath = if ($PSScriptRoot) { Join-Path $PSScriptRoot 'celulares.txt' } else { 'celulares.txt' }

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

function Get-ConfiguredDeviceOrder {
  $entries = New-Object System.Collections.ArrayList
  if (-not (Test-Path -LiteralPath $script:ConfigFilePath -PathType Leaf)) {
    return @()
  }

  try {
    $lines = Get-Content -LiteralPath $script:ConfigFilePath -Encoding UTF8 -ErrorAction SilentlyContinue
    foreach ($rawLine in $lines) {
      if ($null -eq $rawLine) { continue }
      $line = $rawLine.Trim()
      if (-not $line -or $line.StartsWith('#')) { continue }

      $serial = $line
      $customLabel = ''
      if ($line.Contains('=')) {
        $parts = $line.Split([char[]]@('='), 2)
        $serial = $parts[0].Trim()
        $customLabel = $parts[1].Trim()
      }

      if ($serial -notmatch '^[A-Za-z0-9._:-]+$') { continue }
      if ($customLabel -and $customLabel -notmatch '^[A-Za-z0-9._-]{1,32}$') {
        $customLabel = ''
      }

      $alreadyAdded = $false
      foreach ($existing in $entries) {
        if ($existing.serial -eq $serial) {
          $alreadyAdded = $true
          break
        }
      }
      if (-not $alreadyAdded) {
        [void]$entries.Add([PSCustomObject]@{
          serial = $serial
          label  = $customLabel
        })
      }
    }
  } catch {
    # Ignorar errores de lectura de archivo opcional
  }

  return $entries.ToArray()
}

function Get-AdbDevices {
  param([Parameter(Mandatory = $true)][string]$AdbPath)

  $res = Invoke-Adb -AdbPath $AdbPath -Arguments 'devices -l' -TimeoutMs $AdbTimeoutMs
  $rawAuthorized = New-Object System.Collections.ArrayList
  $rawOther = New-Object System.Collections.ArrayList

  if ($res.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($res.StdOut)) {
    $lines = $res.StdOut -split "`r?`n"
    foreach ($rawLine in $lines) {
      $line = $rawLine.Trim()
      if (-not $line) { continue }
      if ($line.StartsWith('List of devices')) { continue }
      if ($line.StartsWith('*')) { continue }

      if ($line -match '^([A-Za-z0-9._:-]+)\s+(\S+)(.*)$') {
        $serial = $Matches[1]
        $devState = $Matches[2]
        $rest = $Matches[3]
        $model = ''
        if ($rest -match '\bmodel:([^\s]+)') {
          $model = $Matches[1].Replace('_', ' ')
        }

        $item = [PSCustomObject]@{
          serial     = $serial
          state      = $devState
          authorized = ($devState -eq 'device')
          model      = $model
          label      = ''
        }

        if ($item.authorized) {
          [void]$rawAuthorized.Add($item)
        } else {
          [void]$rawOther.Add($item)
        }
      }
    }
  }

  # Orden deterministico para autorizados:
  # 1) Los configurados en celulares.txt (en ese orden exacto)
  # 2) El resto ordenados alfabeticamente por serial
  $configOrder = @(Get-ConfiguredDeviceOrder)
  $orderedAuthorized = New-Object System.Collections.ArrayList
  $usedSerials = @{}

  foreach ($cfg in $configOrder) {
    foreach ($dev in $rawAuthorized) {
      if ($dev.serial -eq $cfg.serial -and -not $usedSerials.ContainsKey($dev.serial)) {
        if ($cfg.label) {
          $dev.label = $cfg.label
        }
        [void]$orderedAuthorized.Add($dev)
        $usedSerials[$dev.serial] = $true
        break
      }
    }
  }

  $remainingAuth = @($rawAuthorized | Where-Object { -not $usedSerials.ContainsKey($_.serial) } | Sort-Object -Property serial)
  foreach ($dev in $remainingAuth) {
    [void]$orderedAuthorized.Add($dev)
  }

  # Asignar etiquetas CEL_01..CEL_NN a los autorizados sin etiqueta fija
  for ($i = 0; $i -lt $orderedAuthorized.Count; $i++) {
    if ([string]::IsNullOrWhiteSpace($orderedAuthorized[$i].label)) {
      $orderedAuthorized[$i].label = ('CEL_{0:D2}' -f ($i + 1))
    }
  }

  $allDevices = New-Object System.Collections.ArrayList
  foreach ($d in $orderedAuthorized) { [void]$allDevices.Add($d) }
  foreach ($d in ($rawOther | Sort-Object -Property serial)) { [void]$allDevices.Add($d) }

  return [PSCustomObject]@{
    Result            = $res
    Devices           = @($allDevices.ToArray())
    AuthorizedDevices = @($orderedAuthorized.ToArray())
  }
}

function Get-NextRoundRobinDevice {
  param([array]$AuthorizedDevices)

  if (-not $AuthorizedDevices -or $AuthorizedDevices.Count -eq 0) {
    return $null
  }
  $idx = $script:RoundRobinCursor % $AuthorizedDevices.Count
  if ($idx -lt 0) { $idx = 0 }
  return $AuthorizedDevices[$idx]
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

function ConvertTo-JsonArrayString {
  param([array]$Items)
  if (-not $Items -or $Items.Count -eq 0) {
    return '[]'
  }
  $parts = @()
  foreach ($item in $Items) {
    $parts += (ConvertTo-JsonString $item)
  }
  return ('[' + ($parts -join ',') + ']')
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

function Open-WaChatOnDevice {
  param(
    [Parameter(Mandatory = $true)][string]$AdbPath,
    [Parameter(Mandatory = $true)][string]$TargetSerial,
    [Parameter(Mandatory = $true)][string]$TargetLabel,
    [Parameter(Mandatory = $true)][string]$Phone,
    [Parameter(Mandatory = $true)][string]$Package,
    [AllowEmptyString()][string]$Text
  )

  if ($Phone -notmatch '^\d{8,16}$') {
    return [PSCustomObject]@{
      ok         = $false
      statusCode = 400
      error      = 'El campo phone debe contener solo d' + [char]0x00ED + 'gitos (entre 8 y 16 caracteres).'
      detail     = ''
    }
  }

  if ($Text.Length -gt $MaxTextLength) {
    return [PSCustomObject]@{
      ok         = $false
      statusCode = 400
      error      = "El mensaje supera el l$([char]0x00ED)mite de $MaxTextLength caracteres."
      detail     = ''
    }
  }

  if ($TargetSerial -notmatch '^[A-Za-z0-9._:-]+$') {
    return [PSCustomObject]@{
      ok         = $false
      statusCode = 503
      error      = 'Identificador de dispositivo ADB inv' + [char]0x00E1 + 'lido.'
      detail     = ''
    }
  }

  $encodedText = ConvertTo-StrictUrlEncoded -Text $Text
  $waUrl = 'https://wa.me/' + $Phone + '?text=' + $encodedText

  # Validacion defensiva final: la URL solo contiene ASCII seguro (sin comillas ni metacaracteres)
  if ($waUrl -notmatch '^https://wa\.me/\d{8,16}\?text=[A-Za-z0-9%._~-]*$') {
    return [PSCustomObject]@{
      ok         = $false
      statusCode = 400
      error      = 'No se pudo construir una URL segura para ADB.'
      detail     = ''
    }
  }

  # Comillas simples dentro de adb shell protegen '?' contra globbing en /system/bin/sh del Android.
  # Ningun valor puede contener comillas ni espacios porque phone, package, serial y waUrl estan estrictamente validados.
  $adbArgs = "-s $TargetSerial shell am start -a android.intent.action.VIEW -p $Package -d `"'$waUrl'`""
  $run = Invoke-Adb -AdbPath $AdbPath -Arguments $adbArgs -TimeoutMs $AdbTimeoutMs
  $combinedOut = (($run.StdOut + "`n" + $run.StdErr).Trim())

  if ($run.ExitCode -ne 0 -or $combinedOut -match '(?mi)^Error\b|unable to resolve Intent|Activity not started') {
    $detail = if ($combinedOut) { $combinedOut } else { "adb salio con codigo $($run.ExitCode)" }
    Write-Host "[ERROR] ($TargetLabel / $TargetSerial -> $Phone) $detail" -ForegroundColor Red
    return [PSCustomObject]@{
      ok         = $false
      statusCode = 503
      error      = "No se pudo abrir WhatsApp ($Package) en $TargetLabel. Verific$([char]0x00E1) que la app est$([char]0x00E9) instalada y la pantalla desbloqueada."
      detail     = $detail
    }
  }

  $ts = (Get-Date).ToString('HH:mm:ss')
  Write-Host "[$ts] OK -> $TargetLabel ($TargetSerial) :: $Phone ($Package)" -ForegroundColor Green

  return [PSCustomObject]@{
    ok         = $true
    statusCode = 200
    error      = ''
    detail     = ''
  }
}

function Get-NoDeviceErrorMessage {
  param([array]$AllDevices)

  if (-not $AllDevices -or $AllDevices.Count -eq 0) {
    return "No se detect$([char]0x00F3) ning$([char]0x00FA)n celular Android conectado por USB."
  }
  if (@($AllDevices | Where-Object { $_.state -eq 'unauthorized' }).Count -gt 0) {
    return "Hay celular(es) conectados pero sin autorizar (unauthorized). Acept$([char]0x00E1) el aviso de Depuraci$([char]0x00F3)n por USB en la pantalla del tel$([char]0x00E9)fono."
  }
  $states = ($AllDevices | ForEach-Object { $_.state }) -join ', '
  return "Los celulares conectados no est$([char]0x00E1)n disponibles (estado: $states). Reconect$([char]0x00E1) el cable USB."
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
      nextSerial      = ''
      nextLabel       = ''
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
      nextSerial      = ''
      nextLabel       = ''
      error           = $errMsg
    }
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 200 -JsonText (ConvertTo-JsonString $payload)
    return
  }

  $authorizedDevices = @($scan.AuthorizedDevices)
  $authorizedCount = $authorizedDevices.Count
  $nextDev = Get-NextRoundRobinDevice -AuthorizedDevices $authorizedDevices
  $nextSerial = if ($nextDev) { $nextDev.serial } else { '' }
  $nextLabel = if ($nextDev) { $nextDev.label } else { '' }

  $devicesJson = ConvertTo-JsonArrayString -Items $scan.Devices
  $adbPathJson = ($adbPath | ConvertTo-Json -Compress)
  $nextSerialJson = ($nextSerial | ConvertTo-Json -Compress)
  $nextLabelJson = ($nextLabel | ConvertTo-Json -Compress)

  $json = '{"ok":true,"adbFound":true,"adbPath":' + $adbPathJson +
    ',"devices":' + $devicesJson +
    ',"authorizedCount":' + $authorizedCount +
    ',"nextSerial":' + $nextSerialJson +
    ',"nextLabel":' + $nextLabelJson + '}'
  Send-JsonResponse -Request $Request -Response $Response -StatusCode 200 -JsonText $json
}

function Handle-ResetTurn {
  param($Request, $Response)

  $script:RoundRobinCursor = 0
  $nextSerial = ''
  $nextLabel = ''
  $adbPath = Resolve-AdbPath
  if ($adbPath) {
    $scan = Get-AdbDevices -AdbPath $adbPath
    if ($scan.Result.ExitCode -eq 0 -and $scan.AuthorizedDevices.Count -gt 0) {
      $nextSerial = $scan.AuthorizedDevices[0].serial
      $nextLabel = $scan.AuthorizedDevices[0].label
    }
  }

  Send-JsonResponse -Request $Request -Response $Response -StatusCode 200 -JsonText (ConvertTo-JsonString ([ordered]@{
    ok         = $true
    nextSerial = $nextSerial
    nextLabel  = $nextLabel
  }))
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

  $phone = if ($null -ne $data.phone) { ([string]$data.phone).Trim() } else { '' }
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
  $requestedSerial = if ($null -ne $data.serial) { ([string]$data.serial).Trim() } else { '' }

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

  $authorizedDevices = @($scan.AuthorizedDevices)
  if ($authorizedDevices.Count -eq 0) {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 503 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = (Get-NoDeviceErrorMessage -AllDevices $scan.Devices)
    }))
    return
  }

  $targetDevice = $null
  $usedRoundRobin = $false

  if ($requestedSerial -and $requestedSerial -ne 'auto' -and $requestedSerial -ne 'round-robin') {
    if ($requestedSerial -notmatch '^[A-Za-z0-9._:-]+$') {
      Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
        ok    = $false
        error = 'El serial de dispositivo indicado es inv' + [char]0x00E1 + 'lido.'
      }))
      return
    }
    foreach ($d in $authorizedDevices) {
      if ($d.serial -eq $requestedSerial) {
        $targetDevice = $d
        break
      }
    }
    if (-not $targetDevice) {
      Send-JsonResponse -Request $Request -Response $Response -StatusCode 503 -JsonText (ConvertTo-JsonString ([ordered]@{
        ok    = $false
        error = "El celular seleccionado ($requestedSerial) no est$([char]0x00E1) conectado o autorizado."
      }))
      return
    }
  } else {
    $usedRoundRobin = $true
    $rrIndex = $script:RoundRobinCursor % $authorizedDevices.Count
    if ($rrIndex -lt 0) { $rrIndex = 0 }
    $targetDevice = $authorizedDevices[$rrIndex]
  }

  $openRes = Open-WaChatOnDevice -AdbPath $adbPath -TargetSerial $targetDevice.serial -TargetLabel $targetDevice.label -Phone $phone -Package $package -Text $text
  if (-not $openRes.ok) {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode $openRes.statusCode -JsonText (ConvertTo-JsonString ([ordered]@{
      ok     = $false
      error  = $openRes.error
      detail = $openRes.detail
      device = $targetDevice.serial
      label  = $targetDevice.label
    }))
    return
  }

  if ($usedRoundRobin) {
    $script:RoundRobinCursor = ($script:RoundRobinCursor + 1) % $authorizedDevices.Count
  }
  $nextDev = Get-NextRoundRobinDevice -AuthorizedDevices $authorizedDevices

  Send-JsonResponse -Request $Request -Response $Response -StatusCode 200 -JsonText (ConvertTo-JsonString ([ordered]@{
    ok         = $true
    phone      = $phone
    package    = $package
    device     = $targetDevice.serial
    label      = $targetDevice.label
    model      = $targetDevice.model
    nextSerial = if ($nextDev) { $nextDev.serial } else { '' }
    nextLabel  = if ($nextDev) { $nextDev.label } else { '' }
  }))
}

function Handle-OpenRound {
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

  $items = @()
  if ($null -ne $data.items) {
    $items = @($data.items)
  }
  if ($items.Count -eq 0) {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = 'La ronda no contiene contactos para abrir.'
    }))
    return
  }
  if ($items.Count -gt $MaxRoundItems) {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 400 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = "La ronda supera el m$([char]0x00E1)ximo permitido de $MaxRoundItems contactos."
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

  $authorizedDevices = @($scan.AuthorizedDevices)
  if ($authorizedDevices.Count -eq 0) {
    Send-JsonResponse -Request $Request -Response $Response -StatusCode 503 -JsonText (ConvertTo-JsonString ([ordered]@{
      ok    = $false
      error = (Get-NoDeviceErrorMessage -AllDevices $scan.Devices)
    }))
    return
  }

  $tsStart = (Get-Date).ToString('HH:mm:ss')
  Write-Host "[$tsStart] --- Iniciando ronda: $($items.Count) contacto(s) en $($authorizedDevices.Count) celular(es) ---" -ForegroundColor Cyan

  $results = New-Object System.Collections.ArrayList
  $openedCount = 0
  $failedCount = 0
  $usedSerialsInRound = @{}

  for ($i = 0; $i -lt $items.Count; $i++) {
    $entry = $items[$i]
    $itemId = if ($null -ne $entry.id) { [string]$entry.id } else { '' }
    $phone = if ($null -ne $entry.phone) { ([string]$entry.phone).Trim() } else { '' }
    $text = if ($null -ne $entry.text) { [string]$entry.text } else { '' }
    $explicitSerial = if ($null -ne $entry.serial) { ([string]$entry.serial).Trim() } else { '' }

    $targetDevice = $null
    if ($explicitSerial) {
      foreach ($d in $authorizedDevices) {
        if ($d.serial -eq $explicitSerial -and -not $usedSerialsInRound.ContainsKey($d.serial)) {
          $targetDevice = $d
          break
        }
      }
      if (-not $targetDevice) {
        $failedCount += 1
        [void]$results.Add([ordered]@{
          id     = $itemId
          phone  = $phone
          serial = $explicitSerial
          label  = ''
          ok     = $false
          error  = "El celular $explicitSerial no est$([char]0x00E1) disponible para esta ronda."
        })
        continue
      }
    } else {
      foreach ($d in $authorizedDevices) {
        if (-not $usedSerialsInRound.ContainsKey($d.serial)) {
          $targetDevice = $d
          break
        }
      }
      if (-not $targetDevice) {
        $failedCount += 1
        [void]$results.Add([ordered]@{
          id     = $itemId
          phone  = $phone
          serial = ''
          label  = ''
          ok     = $false
          error  = 'No hay celulares libres adicionales para este contacto.'
        })
        continue
      }
    }

    $usedSerialsInRound[$targetDevice.serial] = $true

    $openRes = Open-WaChatOnDevice -AdbPath $adbPath -TargetSerial $targetDevice.serial -TargetLabel $targetDevice.label -Phone $phone -Package $package -Text $text
    if ($openRes.ok) {
      $openedCount += 1
      [void]$results.Add([ordered]@{
        id     = $itemId
        phone  = $phone
        serial = $targetDevice.serial
        label  = $targetDevice.label
        model  = $targetDevice.model
        ok     = $true
      })
    } else {
      $failedCount += 1
      [void]$results.Add([ordered]@{
        id     = $itemId
        phone  = $phone
        serial = $targetDevice.serial
        label  = $targetDevice.label
        model  = $targetDevice.model
        ok     = $false
        error  = $openRes.error
      })
    }

    if ($i -lt ($items.Count - 1) -and $RoundInterDeviceDelayMs -gt 0) {
      Start-Sleep -Milliseconds $RoundInterDeviceDelayMs
    }
  }

  # Reiniciar turno 1-a-1 al inicio tras una ronda completa
  $script:RoundRobinCursor = 0

  $tsEnd = (Get-Date).ToString('HH:mm:ss')
  Write-Host "[$tsEnd] --- Ronda finalizada: $openedCount OK, $failedCount error(es) ---" -ForegroundColor Cyan

  $resultsJson = ConvertTo-JsonArrayString -Items @($results.ToArray())
  $okFlag = if ($openedCount -gt 0) { 'true' } else { 'false' }
  $statusCode = if ($openedCount -gt 0) { 200 } else { 503 }

  $json = '{"ok":' + $okFlag +
    ',"openedCount":' + $openedCount +
    ',"failedCount":' + $failedCount +
    ',"deviceCount":' + $authorizedDevices.Count +
    ',"results":' + $resultsJson + '}'
  Send-JsonResponse -Request $Request -Response $Response -StatusCode $statusCode -JsonText $json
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
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  Asistodo - Puente ADB local Multi-Celular (USB)" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  Escuchando en : $Prefix (solo local 127.0.0.1)"
if ($initialAdb) {
  Write-Host "  ADB detectado : $initialAdb" -ForegroundColor Cyan
  $initialScan = Get-AdbDevices -AdbPath $initialAdb
  $authList = @($initialScan.AuthorizedDevices)
  if ($authList.Count -gt 0) {
    Write-Host "  Celulares USB : $($authList.Count) conectado(s) en orden fijo:" -ForegroundColor Green
    foreach ($d in $authList) {
      $modelText = if ($d.model) { " [$($d.model)]" } else { '' }
      Write-Host "    - $($d.label) -> $($d.serial)$modelText" -ForegroundColor Green
    }
  } else {
    Write-Host "  Celulares USB : Ninguno autorizado todavia (enchufalos y acepta Depuracion USB)" -ForegroundColor Yellow
  }
} else {
  Write-Host "  ADB detectado : NO ENCONTRADO (instala scrcpy o agrega adb.exe al PATH)" -ForegroundColor Red
}
Write-Host "  Tip           : Usa abrir_celulares_scrcpy.bat para abrir las ventanas CEL_01..CEL_NN"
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
      } elseif ($method -eq 'POST' -and $path -eq '/open-round') {
        Handle-OpenRound -Request $request -Response $response
      } elseif ($method -eq 'POST' -and $path -eq '/reset-turn') {
        Handle-ResetTurn -Request $request -Response $response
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
