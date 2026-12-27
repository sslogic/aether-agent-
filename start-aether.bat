@echo off
cd /d "%~dp0"
echo ============================================================
echo   Aether Agentic Studio - Launcher
echo ============================================================
echo.
if exist "Aether Studio.exe" (
  start "" "Aether Studio.exe"
) else (
  start "" ".\node_modules\electron\dist\electron.exe" .
)
