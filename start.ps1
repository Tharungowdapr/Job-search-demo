$ErrorActionPreference = 'Stop'
$envFile = Join-Path $PSScriptRoot '.env'
if (Test-Path -LiteralPath $envFile) {
  Get-Content -LiteralPath $envFile | ForEach-Object {
    if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$' -and $Matches[1] -notmatch '^(PORT|GMAIL_CLIENT_ID|LLM_VAULT_KEY)$') {
      Write-Warning "Ignoring unsupported setting '$($Matches[1])' in .env."
    } elseif ($_ -match '^\s*(PORT|GMAIL_CLIENT_ID|LLM_VAULT_KEY)\s*=\s*(.*?)\s*$') {
      $name = $Matches[1]
      $value = $Matches[2].Trim('"').Trim("'")
      [Environment]::SetEnvironmentVariable($name, $value, 'Process')
    }
  }
}
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Error 'Node.js 22 or newer is required. Install it from https://nodejs.org/ and run this script again.'
}
$nodeVersion = (& $node.Source --version).Trim().TrimStart('v')
if ([version]$nodeVersion -lt [version]'22.0') {
  Write-Error "Node.js 22 or newer is required. Detected $nodeVersion."
}
Set-Location -LiteralPath $PSScriptRoot
& $node.Source server.mjs
if ($LASTEXITCODE -ne 0) { Write-Error "Northstar server exited with code $LASTEXITCODE." }
