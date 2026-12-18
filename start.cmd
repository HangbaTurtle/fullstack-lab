@echo off
setlocal
pushd "%~dp0" || exit /b 1
where.exe node.exe >nul 2>&1
if errorlevel 1 (
    echo Please install Node.js 22.17 or later from https://nodejs.org/ and try again.
    pause
    popd
    exit /b 1
)
node.exe launch.mjs --open
set "result=%errorlevel%"
if not "%result%"=="0" pause
popd
exit /b %result%
