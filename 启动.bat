@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "node_modules" (
    echo 第一次运行，正在安装依赖，请稍候...
    call npm install
    if errorlevel 1 (
        echo 安装失败，请检查是否已安装 Node.js。按任意键退出。
        pause >nul
        exit /b 1
    )
)
npm start
if errorlevel 1 pause
