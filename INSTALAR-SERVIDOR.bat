@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
echo Neuronas para servidor - memorias compartidas con iCloud, sin Obsidian
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\servidor.ps1" %*
if errorlevel 1 (
  echo.
  echo No se completo. Revisa el mensaje anterior; tus memorias locales se conservan.
  pause
  exit /b 1
)
pause
