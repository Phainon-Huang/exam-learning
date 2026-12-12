@echo off
chcp 65001 >nul
cd /d "%~dp0"
title REVIEW LAB

set NODE=node
where node >nul 2>nul
if errorlevel 1 (
  set NODE=C:\Users\mengnan\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe
  if not exist "%NODE%" (
    echo 没有找到 Node.js。
    echo 请安装 Node.js，或修改本文件里的 NODE 路径。
    pause
    exit /b 1
  )
)

set HOST=0.0.0.0
set PORT=5180

echo.
echo   REVIEW LAB 正在启动...
echo   本机打开：  http://127.0.0.1:5180/
echo   局域网：    看下面的 LAN 地址（手机连同一个 WiFi）
echo   关闭本窗口即停止服务。
echo.

start "" http://127.0.0.1:5180/
"%NODE%" server.mjs
pause
