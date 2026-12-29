@echo off
setlocal DisableDelayedExpansion
if exist "%~dp0Borealis.exe" goto native
"%~dp0bin\run.cmd" launch
:native
"%~dp0Borealis.exe" --launch
exit /b %errorlevel%
