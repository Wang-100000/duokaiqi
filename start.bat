@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "node_modules" (
    echo Installing dependencies, please wait...
    call npm install
    if errorlevel 1 (
        echo Install failed. Press any key.
        pause >nul
        exit /b 1
    )
)
npm start
if errorlevel 1 pause
