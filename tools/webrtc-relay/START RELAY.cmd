@echo off
cd /d "%~dp0"
if not exist "%~dp0venv\Scripts\python.exe" (
    echo This is the extracted package. Run INSTALL.cmd for a new installation or UPDATE RELAY.cmd to update.
    pause
    exit /b 1
)
"%~dp0venv\Scripts\python.exe" "%~dp0relay.py"
pause
