[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$Command = "install",
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ExtraArgs
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppCtlLocal = Join-Path $ScriptDir "ytmctl.mjs"
$InstallDir = Join-Path $env:LOCALAPPDATA "YTMPlayer"
$AppCtlInstalled = Join-Path $InstallDir "app\ytmctl.mjs"

function Find-NodeExe {
    $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) { return $cmd.Source }

    foreach ($p in @("$env:ProgramFiles\nodejs\node.exe", "$env:LOCALAPPDATA\Programs\nodejs\node.exe")) {
        if (Test-Path $p) { return $p }
    }
    return $null
}

function Refresh-SessionPath {
    $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = @($machinePath, $userPath) -join ";"
}

function Ensure-Node {
    $nodeExe = Find-NodeExe
    if ($nodeExe) {
        $ver = (& $nodeExe -p "process.versions.node.split('.')[0]" 2>$null)
        if ($LASTEXITCODE -eq 0 -and [int]$ver -ge 18) { return $nodeExe }
    }

    Write-Host "[YTM Player] Node.js 18+ not found. Auto-installing Node.js LTS..." -ForegroundColor Cyan
    $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
    if ($winget) {
        & winget.exe install -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements 2>&1 | Out-Host
        Refresh-SessionPath
        $nodeExe = Find-NodeExe
        if ($nodeExe) { return $nodeExe }
    }

    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
    $msiUrl = "https://nodejs.org/dist/v22.14.0/node-v22.14.0-$arch.msi"
    $msiPath = Join-Path $env:TEMP "ytm_node_installer.msi"
    Invoke-WebRequest -Uri $msiUrl -OutFile $msiPath -UseBasicParsing | Out-Null
    $proc = Start-Process -FilePath "msiexec.exe" -ArgumentList "/i `"$msiPath`" /qn /norestart" -Wait -PassThru
    Remove-Item $msiPath -Force -ErrorAction SilentlyContinue
    if ($proc.ExitCode -ne 0) {
        throw "Node.js MSI installer exited with code $($proc.ExitCode)."
    }
    Refresh-SessionPath
    $nodeExe = Find-NodeExe
    if (-not $nodeExe) {
        throw "Node.js installation completed but node.exe could not be located."
    }
    return $nodeExe
}

function Ensure-Ffmpeg {
    if (Get-Command ffmpeg.exe -ErrorAction SilentlyContinue) { return }
    $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
    if ($winget) {
        Write-Host "[YTM Player] Checking ffmpeg (optional)..." -ForegroundColor DarkCyan
        try {
            & winget.exe install -e --id Gyan.FFmpeg.Essentials --scope user --silent --accept-package-agreements --accept-source-agreements 2>&1 | Out-Null
            Refresh-SessionPath
        } catch {
            # non-fatal
        }
    }
}

$ctlPath = if (Test-Path $AppCtlLocal) { $AppCtlLocal } elseif (Test-Path $AppCtlInstalled) { $AppCtlInstalled } else { $null }

if ($Command -eq "install") {
    if (-not $ctlPath) {
        throw "ytmctl.mjs not found next to ytm-player.ps1."
    }
    $nodeExe = Ensure-Node
    Ensure-Ffmpeg
    & $nodeExe $ctlPath "install" @ExtraArgs
    exit $LASTEXITCODE
}

$nodeExe = Find-NodeExe
if ($nodeExe -and $ctlPath) {
    & $nodeExe $ctlPath $Command @ExtraArgs
    exit $LASTEXITCODE
}

if ($Command -eq "uninstall") {
    Unregister-ScheduledTask -TaskName "YTMPlayerBackgroundService" -Confirm:$false -ErrorAction SilentlyContinue
    if (Test-Path $InstallDir) {
        Remove-Item -Path $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    Write-Host "[YTM Player] Uninstalled."
    exit 0
}

throw "YTM Player or Node.js is not installed. Run '.\ytm-player.ps1 install' first."
