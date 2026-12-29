@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "COMPOSE_DISABLE_ENV_FILE=1"
set "COMPOSE_ENV_FILES="
if defined DOCKER_HOST exit /b 1
if defined DOCKER_CONTEXT exit /b 1
docker context inspect --format "{{.Endpoints.docker.Host}}" | findstr /b /l /i "npipe:////./pipe/" >nul || exit /b 1
echo Private synthetic cashier password. Do not share or record this window.
if not exist ".local\compose\postgres" exit /b 1
docker compose -p nbbh-local -f compose.yaml run --rm --no-deps -T --entrypoint node migrate -p "require('./.local/local/users.json').cashier"
set "status=%errorlevel%"
pause
cls
exit /b %status%
