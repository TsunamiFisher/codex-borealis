@echo off
setlocal DisableDelayedExpansion
if exist "%~dp0Borealis.exe" goto native
"%~dp0bin\run.cmd" stop
:native
"%~dp0Borealis.exe" --stop
exit /b %errorlevel%
