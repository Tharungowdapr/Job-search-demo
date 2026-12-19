$ErrorActionPreference = 'Stop'
try {
    $node = (Get-Command node.exe).Source
    $major = & $node -p 'process.versions.node.split(".")[0]'
    if ($LASTEXITCODE -or [int]$major -lt 22) { throw 'Install Node.js 22 or later first.' }
    $source = Join-Path $PSScriptRoot 'Northstar'
    if (-not (Test-Path -LiteralPath (Join-Path $source 'server.mjs'))) {
        throw 'Extract the whole Northstar setup archive before running the installer.'
    }
    $target = Join-Path $env:LOCALAPPDATA 'Northstar'
    if (Test-Path -LiteralPath $target) {
        throw "Northstar already exists at $target. Keep that installation and its data in place."
    }
    Copy-Item -LiteralPath $source -Destination $target -Recurse
    Set-Location -LiteralPath $target
    & npm.cmd ci --omit=dev
    if ($LASTEXITCODE) { throw 'Dependency setup failed. Run npm ci --omit=dev in the Northstar folder to retry.' }
    & npm.cmd exec -- playwright install chromium
    if ($LASTEXITCODE) { throw 'Chromium setup failed.' }
    & .\scripts\open-desktop.ps1 -InstallShortcut
    & .\scripts\open-desktop.ps1 -StartAtSignIn
    Write-Host 'Open Northstar using the new desktop shortcut.'
} catch {
    Write-Host $_.Exception.Message
    exit 1
} finally {
    Read-Host 'Press Enter to close' | Out-Null
}
