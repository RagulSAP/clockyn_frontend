@echo off
rem One command for an EAS build.
rem   build-app.bat <android|ios> <development|preview|production> [--simulator] [--clear-cache] [--dry-run]
rem Examples:
rem   build-app.bat android preview
rem   build-app.bat ios production
rem See scripts\eas-build.js for what it checks before and after the build.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on PATH. Install Node.js 20 or newer, then open a new terminal.
  exit /b 1
)
node scripts\eas-build.js %*
exit /b %errorlevel%
