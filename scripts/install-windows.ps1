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
    # SQLite ships a Windows binary. Skip npm's implicit binding.gyp build.
    & npm.cmd ci --omit=dev --ignore-scripts
    if ($LASTEXITCODE) { throw 'Dependency setup failed. Run npm ci --omit=dev --ignore-scripts in the Northstar folder to retry.' }
    & $node -e "const Database = require('better-sqlite3'); const db = new Database(':memory:'); db.prepare('SELECT 1').get(); db.close();"
    if ($LASTEXITCODE) { throw 'The bundled SQLite binary could not load for this Node.js installation.' }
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
