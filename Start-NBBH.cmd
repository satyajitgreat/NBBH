@echo off
setlocal
cd /d "%~dp0"
title NBBH - Local rehearsal
if defined DOCKER_HOST goto remote
if defined DOCKER_CONTEXT goto remote
docker context inspect --format "{{.Endpoints.docker.Host}}" | findstr /b /i "npipe://" >nul || goto remote
docker info --format "{{.OSType}}" | findstr /x "linux" >nul || goto engine
docker compose version || goto engine
if exist ".local\compose\postgres" goto password
docker volume ls --format "{{.Name}}" >nul || goto fail
docker volume ls --format "{{.Name}}" | findstr /x "nbbh-local_pgdata" >nul && goto existing
:password
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $p='.local/compose/postgres'; [void][IO.Directory]::CreateDirectory('.local/compose'); if(-not [IO.File]::Exists($p)){$b=New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [IO.File]::WriteAllText($p,[BitConverter]::ToString($b).Replace('-','').ToLowerInvariant(),[Text.Encoding]::ASCII)}" || goto fail
docker compose --profile ops config --quiet || goto fail
docker compose --profile ops build || goto fail
docker compose up -d postgres migrate api worker admin customer || goto fail
docker compose run --rm -T --no-deps migrate scripts/desktop-check.mjs || goto fail
docker compose run --rm -T --no-deps report || goto fail
docker compose ps
echo Local rehearsal only. Staff ID is cashier. Run Show-Cashier.cmd privately for the local password.
echo Staff http://127.0.0.1:4101
echo Guest http://127.0.0.1:4102/?event=A
start "" "http://127.0.0.1:4101"
pause
exit /b 0
:existing
echo Existing data volume found. Restore the original .local folder before starting.
goto fail
:remote
echo Select the local Docker Desktop context first. This launcher only accepts a Windows named pipe.
goto fail
:engine
echo Start Docker Desktop with Linux containers and Compose v2.
:fail
echo Startup or checks incomplete. Keep all data. Do not share passwords or secret files.
pause
exit /b 1
