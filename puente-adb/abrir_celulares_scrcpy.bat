@echo off
chcp 65001 >nul
title Asistodo - Abrir ventanas scrcpy (CEL_01..CEL_NN)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0abrir_celulares_scrcpy.ps1" %*
echo.
pause
