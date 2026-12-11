@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Запуск Радар шопсов на http://localhost:3000 ...
start "" "http://localhost:3000/app/"
node dev-server.js
pause
