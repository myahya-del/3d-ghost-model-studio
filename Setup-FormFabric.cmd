@echo off
setlocal
pushd "%~dp0" || exit /b 1
py -3.14 -m venv vendor\formfabric\.venv || exit /b 1
vendor\formfabric\.venv\Scripts\python.exe -m pip install -r vendor\formfabric\backend\requirements.txt || exit /b 1
call npm.cmd install --no-audit --no-fund || exit /b 1
popd
