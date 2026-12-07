@echo off
chcp 65001 >nul
title Asistodo - Generador wa.me
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\server.ps1"
if errorlevel 1 (
  echo.
  echo Ocurrio un error al iniciar el servidor local.
  pause
)
