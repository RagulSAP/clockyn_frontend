@echo off
rem One command to get the npm packages ready for an EAS build.
rem   update-packages.bat            then run build-app.bat
rem   update-packages.bat --reset    delete node_modules and package-lock.json first, then rebuild both
rem Fixes "package-lock.json is not compatible with npm 10.8.2" (EAS installs with npm 10.8.2, a newer npm on this computer
rem writes a lockfile that it rejects), Expo package versions, and a broken node_modules.
rem See scripts\update-packages.js for the steps.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on PATH. Install Node.js 20 or newer, then open a new terminal.
  exit /b 1
)
node scripts\update-packages.js %*
exit /b %errorlevel%
