$ErrorActionPreference = 'Stop'
$taskName = 'NorthstarAgent'
try {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Host "Removed scheduled task '$taskName'."
} catch {
  Write-Host "Scheduled task '$taskName' was not installed."
}
