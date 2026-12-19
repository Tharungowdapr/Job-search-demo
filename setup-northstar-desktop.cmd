@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\open-desktop.ps1" -InstallShortcut
if errorlevel 1 goto :failed
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\open-desktop.ps1" -StartAtSignIn
if errorlevel 1 goto :failed
echo Northstar was added to your desktop and Windows sign-in startup.
pause
exit /b 0
:failed
echo Northstar setup could not finish. See the error above.
pause
exit /b 1
