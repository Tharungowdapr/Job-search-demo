# Northstar scan fallback scheduler (Windows Task Scheduler).
# Run from an elevated PowerShell prompt:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-scan.ps1
# Creates a daily 07:30 task that runs `npm run scan` in this folder.
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$node = (Get-Command node).Source
$script = Join-Path $repo "scripts\scan.mjs"
$taskName = "NorthstarDailyScan"
$action = New-ScheduledTaskAction -Execute $node -Argument "`"$script`"" -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At 7:30am
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "Northstar daily job scan (zero LLM tokens)" -Force | Out-Null
Write-Host "Registered scheduled task $taskName (daily 07:30, runs $script)."
