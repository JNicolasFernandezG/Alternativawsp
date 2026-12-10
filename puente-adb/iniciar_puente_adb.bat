@echo off
chcp 65001 >nul
title Asistodo - Puente ADB (Celular USB)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0puente_adb.ps1" %*
if errorlevel 1 (
  echo.
  echo Ocurrio un error al iniciar el puente ADB local.
  pause
)
