@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js 24 from nodejs.org, then run Start.cmd again.
 pause
 exit /b 1
)
if not exist node_modules\whatsapp-web.js\package.json (
 call npm.cmd ci --ignore-scripts --no-fund --no-audit
 if errorlevel 1 (
  echo Setup failed. Check your internet connection.
  pause
  exit /b 1
 )
)
set PORT=3847
echo Open http://127.0.0.1:3847 and keep this window open.
node src/index.js
if errorlevel 1 pause
