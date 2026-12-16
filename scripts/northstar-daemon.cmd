@echo off
setlocal
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required.
  exit /b 1
)
if not exist data mkdir data
node agent\daemon.mjs >> data\daemon.log 2>&1
