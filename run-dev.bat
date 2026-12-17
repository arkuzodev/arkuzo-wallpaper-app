@echo off
setlocal
cd /d "%~dp0"

echo [Arkuzo Dev] Stopping any running Arkuzo instance...
taskkill /F /IM Arkuzo.exe >nul 2>&1

echo [Arkuzo Dev] Building local Arkuzo.exe...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build.ps1"
if errorlevel 1 (
    echo.
    echo [Arkuzo Dev] Build failed! Fix the errors above and try again.
    pause
    exit /b 1
)

echo [Arkuzo Dev] Launching Arkuzo.exe with --no-update (auto-updater disabled for local dev)...
start "" /D "%~dp0" "%~dp0Arkuzo.exe" --no-update
exit /b 0
