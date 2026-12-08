@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "GHOST_NODE=node.exe"
if exist "%ProgramFiles%\nodejs\node.exe" set "GHOST_NODE=%ProgramFiles%\nodejs\node.exe"
"%GHOST_NODE%" scripts\start-workbench.mjs %*
set "GHOST_RESULT=%ERRORLEVEL%"
popd
if not "%GHOST_RESULT%"=="0" pause
exit /b %GHOST_RESULT%
