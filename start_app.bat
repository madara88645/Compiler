@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || goto :missing_node
where npm >nul 2>&1 || goto :missing_node
where python >nul 2>&1 || goto :missing_python

if not exist ".venv\Scripts\python.exe" (
    echo Creating the project environment...
    python -m venv .venv || goto :failed
)
call ".venv\Scripts\activate.bat" || goto :failed
python -c "import importlib.metadata as m; m.version('prcompiler'); import uvicorn" >nul 2>&1
if errorlevel 1 (
    echo Installing Python dependencies in .venv...
    python -m pip install -e ".[dev,docs]" || goto :failed
)

pushd web || goto :failed
if not exist "node_modules\.bin\next.cmd" (
    echo Installing web dependencies from package-lock.json...
    call npm ci || goto :failed
)
popd

set "ENV=development"
start "Compiler API" cmd /k "python -m uvicorn api.main:app --reload --port 8080"
start "Compiler Web" /D "%CD%\web" cmd /k "npm run dev"
echo Open http://localhost:3000/lab once both terminals are ready.
exit /b 0

:missing_node
echo Install a current LTS version of Node.js with npm.
goto :failed
:missing_python
echo Install Python 3.10 or newer and add it to PATH.
:failed
echo Compiler could not start. See the error above.
pause
exit /b 1
