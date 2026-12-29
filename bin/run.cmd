@echo off
setlocal DisableDelayedExpansion
rem Source checkout fallback only. The Windows release uses the native launcher.
set "ACTION="
if /i "%~1"=="launch" set "ACTION=launch"
if /i "%~1"=="stop" set "ACTION=maintenance-stop"
if /i "%~1"=="verify" set "ACTION=verify"
if /i "%~1"=="diagnose" set "ACTION=diagnose"
if not defined ACTION exit /b 2
set "SELECTED="
set "CANDIDATE=%CODEX_BOREALIS_NODE%"
call :tryNode
if defined SELECTED goto run
for /f "usebackq delims=" %%R in (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -Command "Get-AppxPackage -Name OpenAI.CodexPrimaryRuntime* -ErrorAction SilentlyContinue | Where-Object { $_.PublisherId -eq '3k8sg7r9htsxt' } | Sort-Object Version -Descending | ForEach-Object { $_.InstallLocation }"`) do (
  set "CANDIDATE=%%R\dependencies\node\bin\node.exe"
  call :tryNode
  if defined SELECTED goto run
)
for %%R in ("%~dp0..\runtime\node.exe" "%ProgramFiles%\nodejs\node.exe" "%LocalAppData%\Programs\nodejs\node.exe") do (
  set "CANDIDATE=%%~fR"
  call :tryNode
  if defined SELECTED goto run
)
for /f "usebackq delims=" %%N in (`"%SystemRoot%\System32\where.exe" $PATH:node.exe 2^>nul`) do (
  set "CANDIDATE=%%N"
  call :tryNode
  if defined SELECTED goto run
)
echo Node.js 22+ with WebSocket support is required. Update Codex or install Node.js.
if not "%ACTION%"=="verify" pause
exit /b 1
:tryNode
if not defined CANDIDATE exit /b 0
if not exist "%CANDIDATE%" exit /b 0
"%CANDIDATE%" -e "process.exit(+process.versions.node.split('.')[0]>=22&&typeof WebSocket==='function'&&typeof fetch==='function'?0:1)" >nul 2>nul
if not errorlevel 1 set "SELECTED=%CANDIDATE%"
exit /b 0
:run
"%SELECTED%" "%~dp0codex-borealis.mjs" %ACTION%
if not errorlevel 1 exit /b 0
if not "%ACTION%"=="verify" pause
exit /b 1
