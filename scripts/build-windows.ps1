$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$stage = Join-Path $dist ([Guid]::NewGuid().ToString())
$app = Join-Path $stage 'Northstar'
New-Item -ItemType Directory -Path $app -Force | Out-Null
try {
    # Tracked and unignored source only. Runtime data and credentials stay local.
    $files = git -c core.quotepath=false ls-files --cached --others --exclude-standard
    if ($LASTEXITCODE) { throw 'Could not list project source files.' }
    foreach ($file in $files | Sort-Object -Unique) {
        if ($file -match '^(data|tests|desktop|dist|node_modules)/|^\.env$|\.tmp$') { continue }
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { continue }
        $target = Join-Path $app $file
        New-Item -ItemType Directory -Path (Split-Path -Parent $target) -Force | Out-Null
        Copy-Item -LiteralPath $file -Destination $target
    }
    Copy-Item -LiteralPath scripts/install-windows.ps1 -Destination $stage
    Set-Content -LiteralPath (Join-Path $stage 'Install Northstar.cmd') -Value '@powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-windows.ps1"'
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath (Join-Path $dist 'Northstar-Windows-Setup.zip') -Force
} finally {
    # The staging path is a new GUID directory directly under dist.
    if ((Split-Path -Parent (Resolve-Path -LiteralPath $stage).Path) -eq $dist) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
