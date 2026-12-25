@echo off
setlocal
cd /d "%~dp0"
if defined DOCKER_HOST exit /b 1
if defined DOCKER_CONTEXT exit /b 1
docker context inspect --format "{{.Endpoints.docker.Host}}" | findstr /b /i "npipe://" >nul || exit /b 1
echo Private synthetic cashier password. Do not share or record this window.
docker compose run --rm --no-deps -T --entrypoint node migrate -p "require('./.local/local/users.json').cashier"
pause
cls
