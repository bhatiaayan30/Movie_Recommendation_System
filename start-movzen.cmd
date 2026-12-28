@echo off
setlocal
set "PROJECT_ROOT=%~dp0"
set "VENV_PYTHON=%PROJECT_ROOT%Backend\.venv\Scripts\python.exe"
set "PYTHON_LAUNCHER=py.exe"
set "BACKEND_PYTHON="

if exist "%VENV_PYTHON%" (
  set "BACKEND_PYTHON="%VENV_PYTHON%""
) else (
  where %PYTHON_LAUNCHER% >nul 2>nul
  if errorlevel 1 (
    echo Neither Backend\.venv\Scripts\python.exe nor the Python Launcher was found.
    echo Install standalone Python 3.12 and run: Backend\.venv\Scripts\python.exe -m pip install -r Backend\requirements.txt
    pause
    exit /b 1
  )
  %PYTHON_LAUNCHER% -3.12 -c "import sys" >nul 2>nul
  if errorlevel 1 (
    echo Backend\.venv is missing and Python 3.12 is not registered with py.exe.
    echo Install Python 3.12 with the Python Launcher or create Backend\.venv with Python 3.12, then try again.
    pause
    exit /b 1
  )
  set "BACKEND_PYTHON=%PYTHON_LAUNCHER% -3.12"
)
if not exist "%PROJECT_ROOT%Frontend\node_modules\vite\bin\vite.js" (
  echo Frontend packages are missing.
  echo Open a terminal in Frontend and run: npm install
  pause
  exit /b 1
)

pushd "%PROJECT_ROOT%Backend"
%BACKEND_PYTHON% manage.py migrate --noinput
if errorlevel 1 (
  echo Django database migrations failed. Fix the error above before starting Movzen.
  popd
  pause
  exit /b 1
)
popd

start "Movzen API" /D "%PROJECT_ROOT%Backend" %BACKEND_PYTHON% manage.py runserver 127.0.0.1:8000
start "Movzen Website" /D "%PROJECT_ROOT%Frontend" cmd.exe /k "node node_modules\vite\bin\vite.js --host 127.0.0.1 --port 5173 --strictPort"
echo Movzen is starting. Use the Local URL printed in the Movzen Website window.
endlocal
