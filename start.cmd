@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.15 or later first.
  pause
  exit /b 1
)
node --input-type=module -e "import 'tsx'; import 'sharp'; import 'markdown-it'; import '@js-temporal/polyfill'" >nul 2>&1
if errorlevel 1 (
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node scripts/start.mjs
if errorlevel 1 pause
