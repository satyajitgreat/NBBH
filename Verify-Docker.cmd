@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -File ".\scripts\docker-drill.ps1"
if errorlevel 1 goto failed
echo Passed. See NBBH-Docker-result.txt in this folder.
pause
exit /b 0
:failed
echo Docker rehearsal incomplete. Check the error above. Keep your existing volumes.
pause
exit /b 1
