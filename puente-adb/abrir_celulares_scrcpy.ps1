param(
  [int]$Cols = 5,
  [int]$WindowWidth = 300,
  [int]$WindowHeight = 480,
  [int]$GapX = 12,
  [int]$GapY = 38,
  [int]$StartX = 20,
  [int]$StartY = 20,
  [int]$MaxSize = 720,
  [int]$MaxFps = 15,
  [string]$BitRate = '2M'
)

$ErrorActionPreference = 'Stop'
$ConfigFilePath = if ($PSScriptRoot) { Join-Path $PSScriptRoot 'celulares.txt' } else { 'celulares.txt' }

function Resolve-ToolPath {
  param(
    [Parameter(Mandatory = $true)][string]$ExeName
  )

  $cmd = Get-Command -Name $ExeName -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source -PathType Leaf)) {
    return $cmd.Source
  }

  if ($env:LOCALAPPDATA) {
    $patterns = @(
      (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages\Genymobile.scrcpy*\scrcpy-win64*\$ExeName"),
      (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages\Genymobile.scrcpy*\*\$ExeName"),
      (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\$ExeName")
    )
    if ($ExeName -eq 'adb.exe') {
      $patterns += (Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe')
    }
    foreach ($pattern in $patterns) {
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

function Get-ConfiguredDeviceOrder {
  $entries = New-Object System.Collections.ArrayList
  if (-not (Test-Path -LiteralPath $ConfigFilePath -PathType Leaf)) {
    return @()
  }

  try {
    $lines = Get-Content -LiteralPath $ConfigFilePath -Encoding UTF8 -ErrorAction SilentlyContinue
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
    # Ignorar errores de archivo opcional
  }

  return $entries.ToArray()
}

function Get-OrderedAuthorizedDevices {
  param([Parameter(Mandatory = $true)][string]$AdbPath)

  $output = & $AdbPath devices -l 2>&1
  $rawAuthorized = New-Object System.Collections.ArrayList

  foreach ($rawLine in $output) {
    $line = ([string]$rawLine).Trim()
    if (-not $line) { continue }
    if ($line.StartsWith('List of devices') -or $line.StartsWith('*')) { continue }

    if ($line -match '^([A-Za-z0-9._:-]+)\s+(\S+)(.*)$') {
      $serial = $Matches[1]
      $devState = $Matches[2]
      $rest = $Matches[3]
      if ($devState -ne 'device') { continue }

      $model = ''
      if ($rest -match '\bmodel:([^\s]+)') {
        $model = $Matches[1].Replace('_', ' ')
      }

      [void]$rawAuthorized.Add([PSCustomObject]@{
        serial = $serial
        model  = $model
        label  = ''
      })
    }
  }

  $configOrder = @(Get-ConfiguredDeviceOrder)
  $ordered = New-Object System.Collections.ArrayList
  $used = @{}

  foreach ($cfg in $configOrder) {
    foreach ($dev in $rawAuthorized) {
      if ($dev.serial -eq $cfg.serial -and -not $used.ContainsKey($dev.serial)) {
        if ($cfg.label) { $dev.label = $cfg.label }
        [void]$ordered.Add($dev)
        $used[$dev.serial] = $true
        break
      }
    }
  }

  $remaining = @($rawAuthorized | Where-Object { -not $used.ContainsKey($_.serial) } | Sort-Object -Property serial)
  foreach ($dev in $remaining) {
    [void]$ordered.Add($dev)
  }

  for ($i = 0; $i -lt $ordered.Count; $i++) {
    if ([string]::IsNullOrWhiteSpace($ordered[$i].label)) {
      $ordered[$i].label = ('CEL_{0:D2}' -f ($i + 1))
    }
  }

  return $ordered.ToArray()
}

$adbPath = Resolve-ToolPath -ExeName 'adb.exe'
$scrcpyPath = Resolve-ToolPath -ExeName 'scrcpy.exe'

if (-not $adbPath) {
  Write-Host '[ERROR] No se encontro adb.exe. Instala scrcpy (winget install Genymobile.scrcpy).' -ForegroundColor Red
  exit 1
}

if (-not $scrcpyPath) {
  Write-Host '[ERROR] No se encontro scrcpy.exe. Instala scrcpy (winget install Genymobile.scrcpy).' -ForegroundColor Red
  exit 1
}

$devices = @(Get-OrderedAuthorizedDevices -AdbPath $adbPath)
if ($devices.Count -eq 0) {
  Write-Host '[AVISO] No hay celulares Android autorizados conectados por USB.' -ForegroundColor Yellow
  Write-Host 'Conecta los celulares y acepta Depuracion por USB en cada pantalla.'
  exit 0
}

# Detectar ventanas scrcpy ya abiertas por titulo para no duplicarlas
$openTitles = @{}
try {
  $running = Get-Process -Name 'scrcpy' -ErrorAction SilentlyContinue
  foreach ($p in $running) {
    if ($p.MainWindowTitle) {
      $openTitles[$p.MainWindowTitle.Trim()] = $true
    }
  }
} catch {}

if ($Cols -lt 1) { $Cols = 5 }

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  Asistodo - Lanzador de ventanas scrcpy (CEL_01..CEL_NN)" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  Detectados: $($devices.Count) celular(es) autorizado(s)" -ForegroundColor Cyan
Write-Host ""

$launched = 0
for ($i = 0; $i -lt $devices.Count; $i++) {
  $dev = $devices[$i]
  $title = $dev.label
  $modelText = if ($dev.model) { " [$($dev.model)]" } else { '' }

  if ($openTitles.ContainsKey($title)) {
    Write-Host "  [YA ABIERTO] $title -> $($dev.serial)$modelText" -ForegroundColor Yellow
    continue
  }

  $col = $i % $Cols
  $row = [Math]::Floor($i / $Cols)
  $posX = $StartX + ($col * ($WindowWidth + $GapX))
  $posY = $StartY + ($row * ($WindowHeight + $GapY))

  [string[]]$argsList = @(
    '-s', "$($dev.serial)",
    '--window-title', "$title",
    '--stay-awake',
    '--no-audio',
    '--max-size', "$MaxSize",
    '--max-fps', "$MaxFps",
    '--video-bit-rate', "$BitRate",
    '--window-x', "$posX",
    '--window-y', "$posY",
    '--window-width', "$WindowWidth",
    '--window-height', "$WindowHeight"
  )

  Write-Host "  [ABRIENDO]   $title -> $($dev.serial)$modelText  (pos: ${posX}x${posY})" -ForegroundColor Green
  Start-Process -FilePath $scrcpyPath -ArgumentList $argsList | Out-Null
  $launched += 1
  Start-Sleep -Milliseconds 350
}

Write-Host ""
Write-Host "Listo: $launched ventana(s) nueva(s) iniciada(s). Podes cerrar esta consola." -ForegroundColor Cyan
