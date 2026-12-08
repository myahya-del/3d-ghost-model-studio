@echo off
setlocal
pushd "%~dp0" || exit /b 1
call npm.cmd run build || exit /b 1
call npm.cmd run workbench
popd
