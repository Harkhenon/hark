@echo off
cd /d "%~dp0"
set DENO_NO_UPDATE_CHECK=1
if exist "%~dp0..\runtime\deno.exe" (
  set "DENO_DIR=%~dp0..\runtime\deno-cache"
  "%~dp0..\runtime\deno.exe" run --no-prompt --no-remote -A server.js
) else (
  deno run --no-prompt --no-remote -A server.js
)
pause
