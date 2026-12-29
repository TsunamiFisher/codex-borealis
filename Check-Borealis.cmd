@echo off
setlocal DisableDelayedExpansion
if exist "%~dp0Borealis.exe" goto native
echo Borealis connection check
call "%~dp0bin\run.cmd" diagnose
pause
exit /b
:native
"%~dp0Borealis.exe" --diagnose
exit /b %errorlevel%
