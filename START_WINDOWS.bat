@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel% equ 0 (
  set "PY=py -3"
) else (
  set "PY=python"
)
%PY% --version
if errorlevel 1 (
  echo Python 3 is required. Install it from python.org and try again.
  pause
  exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
  %PY% -m venv .venv
  if errorlevel 1 goto :failed
)
".venv\Scripts\python.exe" -c "import flask" >nul 2>&1
if errorlevel 1 (
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 goto :failed
)
echo.
echo Open http://127.0.0.1:5000 in Chrome or Edge.
echo The browser and local database need no internet after setup.
echo Press Ctrl+C to stop.
start "" "http://127.0.0.1:5000"
".venv\Scripts\python.exe" app.py
pause
exit /b
:failed
echo Setup failed. Check Python and Internet access, then retry.
pause
