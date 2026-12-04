# Neuronas en un servidor Windows, sin la app de Obsidian.
# Descarga Node portable (si falta) y rclone, conecta iCloud y deja la captura de
# conversaciones funcionando. Solo ENVIA las memorias del servidor a
# "09 - Memoria IA/Servidores/<servidor>": nunca descarga la boveda principal.
# Los textos van sin tildes: PowerShell 5.1 lee los .ps1 sin BOM como ANSI.
param([string]$VaultPath, [string]$Nombre)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$base = Join-Path $env:LOCALAPPDATA 'ObsidianNeuronas'
$tools = Join-Path $base 'herramientas'
$state = Join-Path $base 'icloud'
$settingsFile = Join-Path $base 'icloud.json'
$rcloneConf = Join-Path $state 'rclone.conf'
$remoteName = 'neuronas-icloud'
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
New-Item -ItemType Directory -Force $tools, $state | Out-Null

function Write-Utf8([string]$Path, [string]$Text) { [IO.File]::WriteAllText($Path, $Text, [System.Text.UTF8Encoding]::new($false)) }

function Save-Verified([string]$Url, [string]$SumsUrl, [string]$Name, [string]$Destination) {
  $download = Join-Path $env:TEMP ('neuronas-' + [guid]::NewGuid())
  New-Item -ItemType Directory $download | Out-Null
  try {
    $zip = Join-Path $download $Name
    Invoke-WebRequest -UseBasicParsing $Url -OutFile $zip
    $sums = (Invoke-WebRequest -UseBasicParsing $SumsUrl).Content
    if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
    $line = ($sums -split "`n") | Where-Object { $_ -match ('^([0-9a-f]{64})\s+\*?' + [regex]::Escape($Name) + '\s*$') } | Select-Object -First 1
    if (-not ($line -match '^([0-9a-f]{64})')) { throw "No se encontro la suma de verificacion de $Name." }
    $expected = $Matches[1]
    $actual = (Get-FileHash -Algorithm SHA256 $zip).Hash.ToLowerInvariant()
    if ($actual -ne $expected) { throw "La descarga de $Name no coincide con su suma SHA256. No se instalo." }
    Expand-Archive -Force $zip $download
    $folder = Get-ChildItem -Directory $download | Select-Object -First 1
    if (Test-Path -LiteralPath $Destination) { Remove-Item -Recurse -Force -LiteralPath $Destination }
    Move-Item -LiteralPath $folder.FullName $Destination
  } finally { Remove-Item -Recurse -Force -LiteralPath $download -ErrorAction SilentlyContinue }
}

function Get-NodePath {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) {
    $major = & $cmd.Source -p "process.versions.node.split('.')[0]"
    if ($LASTEXITCODE -eq 0 -and [int]$major -ge 22) { return $cmd.Source }
  }
  $portable = Join-Path $tools 'node\node.exe'
  if (Test-Path -LiteralPath $portable) { return $portable }
  Write-Host 'Descargando Node.js portable (sin instalador)...'
  # PowerShell 5.1 entrega el arreglo JSON como un solo objeto: se guarda primero para enumerarlo.
  $index = Invoke-RestMethod -UseBasicParsing 'https://nodejs.org/dist/index.json'
  $release = $index | Where-Object { $_.lts -and ($_.files -contains "win-$arch-zip") } | Select-Object -First 1
  if (-not $release) { throw 'No se encontro una version LTS de Node.js para Windows.' }
  $name = "node-$($release.version)-win-$arch.zip"
  Save-Verified "https://nodejs.org/dist/$($release.version)/$name" "https://nodejs.org/dist/$($release.version)/SHASUMS256.txt" $name (Join-Path $tools 'node')
  return $portable
}

function Get-RclonePath {
  $portable = Join-Path $tools 'rclone\rclone.exe'
  if (Test-Path -LiteralPath $portable) { return $portable }
  $cmd = Get-Command rclone -ErrorAction SilentlyContinue
  if ($cmd -and ((& $cmd.Source version | Select-Object -First 1) -match 'v1\.(\d+)') -and [int]$Matches[1] -ge 69) { return $cmd.Source }
  Write-Host 'Descargando rclone portable (sin instalador)...'
  $version = ((Invoke-WebRequest -UseBasicParsing 'https://downloads.rclone.org/version.txt').Content -replace '^rclone\s+', '').Trim()
  $rarch = if ($arch -eq 'arm64') { 'arm64' } else { 'amd64' }
  $name = "rclone-$version-windows-$rarch.zip"
  Save-Verified "https://downloads.rclone.org/$version/$name" "https://downloads.rclone.org/$version/SHA256SUMS" $name (Join-Path $tools 'rclone')
  return $portable
}

function Read-YesNo([string]$Question) { return (Read-Host ($Question + ' [S/n]')).Trim() -notmatch '^(n|no)$' }

function Invoke-Rclone { & $script:rclone @args; if ($LASTEXITCODE -ne 0) { throw "rclone $($args[0]) fallo (codigo $LASTEXITCODE)." } }

function New-ICloudConfig {
  Write-Host ''
  Write-Host 'Escribe tus datos de Apple SOLO aqui. No se guardan en notas, historial ni Git.'
  $appleId = (Read-Host 'Correo de tu cuenta Apple').Trim()
  if (-not $appleId) { throw 'Falta el correo de Apple.' }
  $secure = Read-Host 'Contrasena de Apple (la normal, no una de aplicacion)' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $obscured = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) | & $script:rclone obscure - }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  if ($LASTEXITCODE -ne 0 -or -not $obscured) { throw 'No se pudo preparar la contrasena.' }
  Remove-Item -LiteralPath $rcloneConf -Force -ErrorAction SilentlyContinue
  Write-Utf8 $rcloneConf "[$remoteName]`ntype = iclouddrive`nservice = drive`napple_id = $appleId`npassword = $obscured`n"
  # Cifra el archivo enseguida: la clave la entrega rclone-clave.ps1 con DPAPI.
  Invoke-Rclone config encryption set
}

function Connect-ICloud([bool]$Fresh) {
  for ($try = 1; $try -le 2; $try++) {
    if ($Fresh -or -not (Test-Path -LiteralPath $rcloneConf)) { New-ICloudConfig }
    Write-Host ''
    Write-Host 'Apple puede pedir un codigo en tu iPhone o iPad. Escribelo aqui cuando lo pida.'
    & $script:rclone config reconnect "${remoteName}:"
    if ($LASTEXITCODE -eq 0) { return }
    if ($try -eq 2 -or -not (Read-YesNo 'No se pudo conectar. Volver a escribir correo y contrasena?')) { throw 'No se completo la conexion con iCloud.' }
    $Fresh = $true
  }
}

function Find-RemoteVault {
  $default = "${remoteName}:iCloud~md~obsidian/Obsidian"
  & $script:rclone lsjson "$default/.obsidian/app.json" --stat --log-level ERROR *> $null
  if ($LASTEXITCODE -eq 0) { return $default }
  Write-Host 'Buscando tu boveda en iCloud...'
  $folders = (& $script:rclone lsjson "${remoteName}:" --dirs-only --recursive --max-depth 3) -join "`n" | ConvertFrom-Json
  $found = @()
  foreach ($entry in $folders) {
    if ($entry.Path -notmatch 'obsidian') { continue }
    & $script:rclone lsjson "${remoteName}:$($entry.Path)/.obsidian/app.json" --stat --log-level ERROR *> $null
    if ($LASTEXITCODE -eq 0) { $found += "${remoteName}:$($entry.Path)" }
  }
  if ($found.Count -eq 1) { return $found[0] }
  $folders | ForEach-Object { Write-Host ('  ' + $_.Path) }
  $path = (Read-Host 'Ruta exacta de tu boveda dentro de iCloud (sin .obsidian)').Trim().Trim('/')
  if (-not $path) { throw 'No se eligio una boveda.' }
  Invoke-Rclone lsjson "${remoteName}:$path/.obsidian/app.json" --stat
  return "${remoteName}:$path"
}

function Register-HiddenTask([string]$Name, [string]$Vbs, [int]$Minutes, [int]$LimitMinutes) {
  $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument ('"' + $Vbs + '"')
  $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
  $triggers = @(
    (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $Minutes)),
    (New-ScheduledTaskTrigger -AtLogOn -User $user)
  )
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes $LimitMinutes)
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $triggers -Principal $principal -Settings $settings -Force | Out-Null
}

Write-Host 'Neuronas para servidor: captura y envia sus memorias a iCloud, sin Obsidian. No descarga tu boveda.'
if (-not (Test-Path -LiteralPath (Join-Path $repo 'dist\main.js'))) { throw 'Falta dist\main.js. Usa el ZIP Neuronas-<version>-Windows.zip, no una copia del codigo fuente.' }

$node = Get-NodePath
$script:rclone = Get-RclonePath
Write-Host ('Node:   ' + $node)
Write-Host ('rclone: ' + $script:rclone)

# Clave aleatoria del rclone.conf, protegida con DPAPI para este usuario y este equipo.
$keyFile = Join-Path $state 'rclone.clave'
if (-not (Test-Path -LiteralPath $keyFile)) {
  Add-Type -AssemblyName System.Security
  $random = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($random)
  $plain = [Text.Encoding]::UTF8.GetBytes([Convert]::ToBase64String($random))
  [IO.File]::WriteAllBytes($keyFile, [Security.Cryptography.ProtectedData]::Protect($plain, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser))
  Remove-Item -LiteralPath $rcloneConf -Force -ErrorAction SilentlyContinue
}
$passwordScript = Join-Path $state 'rclone-clave.ps1'
Copy-Item -Force (Join-Path $PSScriptRoot 'rclone-clave.ps1') $passwordScript
$env:RCLONE_CONFIG = $rcloneConf
$env:RCLONE_PASSWORD_COMMAND = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$passwordScript`""

$settings = $null
if (Test-Path -LiteralPath $settingsFile) { $settings = Get-Content -LiteralPath $settingsFile -Raw -Encoding UTF8 | ConvertFrom-Json }
$sync = Join-Path $PSScriptRoot 'icloud-sync.js'

if ($settings) {
  Write-Host ''
  Write-Host ('Este servidor ya envia sus memorias como: ' + $settings.server)
  if (Read-YesNo 'Renovar la sesion de iCloud (vence cada 30 dias)?') {
    Connect-ICloud $false
    & $node $sync
    if ($LASTEXITCODE -ne 0) { throw 'El envio fallo despues de renovar. Revisa el registro en ' + (Join-Path $state 'sync.log') }
  }
  Write-Host 'Listo.'
  return
}

if (-not $VaultPath) { $VaultPath = Join-Path $env:USERPROFILE 'Neuronas' }
Write-Host ''
Write-Host ('Carpeta local de las memorias de este servidor: ' + $VaultPath)
$answer = (Read-Host 'Pulsa Enter para usarla, o pega otra ruta').Trim().Trim('"')
if ($answer) { $VaultPath = $answer }
$VaultPath = [IO.Path]::GetFullPath($VaultPath)

if (-not $Nombre) { $Nombre = $env:COMPUTERNAME }
Write-Host ('Nombre con el que veras este servidor en tu boveda: ' + $Nombre)
$answer = (Read-Host 'Pulsa Enter para usarlo, o escribe otro').Trim()
if ($answer) { $Nombre = $answer }
$server = & $node -e "process.stdout.write(require(process.argv[1]).serverFolder(process.argv[2]))" $sync $Nombre
if ($LASTEXITCODE -ne 0 -or -not $server) { throw 'Nombre de servidor no valido.' }

Connect-ICloud (-not (Test-Path -LiteralPath $rcloneConf))
$remote = Find-RemoteVault
Write-Host ('Boveda encontrada en iCloud: ' + $remote)
Write-Host ('Las memorias de este servidor se enviaran a: 09 - Memoria IA/Servidores/' + $server)
Write-Host 'Este servidor NO descarga nada de tu boveda.'

$filters = Join-Path $state 'icloud-filtros.txt'
Copy-Item -Force (Join-Path $PSScriptRoot 'icloud-filtros.txt') $filters

$settingsJson = [ordered]@{
  vault = $VaultPath; remote = $remote; server = $server; state = $state
  rclone = $script:rclone; rcloneConfig = $rcloneConf; passwordScript = $passwordScript
  filters = $filters
} | ConvertTo-Json
Write-Utf8 $settingsFile ($settingsJson + "`n")

# Conectores de Claude, Codex y Gemini, y captura de conversaciones cada minuto.
& (Join-Path $repo 'scripts\install.ps1') -VaultPath $VaultPath -Activate -NodePath $node -SinObsidian

& $node $sync
if ($LASTEXITCODE -ne 0) { throw 'El primer envio fallo. Revisa ' + (Join-Path $state 'sync.log') }

$vbs = Join-Path $state 'icloud-hidden.vbs'
$command = '"' + $node + '" "' + $sync + '" --quiet'
Write-Utf8 $vbs ("Set shell = CreateObject(""WScript.Shell"")`r`nshell.Run ""$($command.Replace('"', '""'))"", 0, True`r`n")
Register-HiddenTask 'ObsidianNeuronas-iCloud' $vbs 3 30
Write-Host ''
Write-Host 'Listo. Las memorias de este servidor se envian a iCloud cada 3 minutos mientras tu sesion de Windows este abierta (tambien desconectada).'
Write-Host 'Cuando Apple venza la sesion (unos 30 dias), vuelve a ejecutar INSTALAR-SERVIDOR.bat y elige renovar.'
Write-Host ('Registro: ' + (Join-Path $state 'sync.log'))
