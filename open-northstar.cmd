@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or is not on PATH. Install Node.js 20.19 or newer, then try again.
  pause
  exit /b 1
)
set "NORTHSTAR_URL=http://localhost:8765/"
start "Northstar server - keep this window open" powershell.exe -NoExit -ExecutionPolicy Bypass -File "%~dp0start.ps1"
set "NORTHSTAR_READY="
for /L %%I in (1,1,30) do (
  powershell.exe -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing 'http://localhost:8765/api/health' -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 set "NORTHSTAR_READY=1"
  if defined NORTHSTAR_READY goto :open
  timeout /t 1 /nobreak >nul
)
echo Northstar did not respond at http://localhost:8765. Check the server window for its startup error.
pause
exit /b 1
:open
start "" "http://localhost:8765/"
endlocal
