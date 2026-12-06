@echo off
setlocal
cd /d "%~dp0" || exit /b 1

where node.exe >nul 2>&1
if errorlevel 1 (
    echo Node.js is required. Install Node.js 22 or later and run this file again.
    pause
    exit /b 1
)

if not exist "node_modules\@supabase\supabase-js\dist\umd\supabase.js" (
    call npm ci
    if errorlevel 1 (
        pause
        exit /b 1
    )
)

echo Keep this window open while using Group Project Museum.
node serve.mjs --open
if errorlevel 1 pause
