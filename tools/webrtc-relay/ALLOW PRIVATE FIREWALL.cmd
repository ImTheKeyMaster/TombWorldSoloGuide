@echo off
powershell.exe -NoLogo -NoProfile -Command "Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File ""%~dp0Firewall.ps1""'"
pause
