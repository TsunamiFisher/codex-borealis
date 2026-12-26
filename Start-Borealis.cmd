@echo off
setlocal
set "NODE_BIN="
if defined CODEX_BOREALIS_NODE if exist "%CODEX_BOREALIS_NODE%" set "NODE_BIN=%CODEX_BOREALIS_NODE%"
if not defined NODE_BIN if exist "%~dp0runtime\node.exe" set "NODE_BIN=%~dp0runtime\node.exe"
if not defined NODE_BIN (
  where node >nul 2>nul
  if not errorlevel 1 set "NODE_BIN=node"
)
if not defined NODE_BIN if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_BIN if exist "%LocalAppData%\Programs\nodejs\node.exe" set "NODE_BIN=%LocalAppData%\Programs\nodejs\node.exe"
if not defined NODE_BIN if exist "%~dp0..\Codex-Prism\runtime\node.exe" set "NODE_BIN=%~dp0..\Codex-Prism\runtime\node.exe"
if not defined NODE_BIN (
  echo Node.js 22+ was not found. Please install Node.js or set CODEX_BOREALIS_NODE.
  pause
  exit /b 1
)
"%NODE_BIN%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 && typeof WebSocket === 'function' ? 0 : 1)"
if errorlevel 1 (
  echo Node.js 22 or newer with WebSocket support is required. Check PATH or CODEX_BOREALIS_NODE.
  pause
  exit /b 1
)
"%NODE_BIN%" "%~dp0bin\codex-borealis.mjs" launch
if errorlevel 1 (
  pause
  exit /b 1
)
