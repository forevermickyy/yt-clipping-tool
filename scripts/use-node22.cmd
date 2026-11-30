@echo off
set "NODE_DIR=%~dp0..\.tools\node-v22.23.5-win-x64"
if not exist "%NODE_DIR%\node.exe" (
  echo Project-local Node.js 22.23.5 was not found.
  exit /b 1
)
set "PATH=%NODE_DIR%;%PATH%"
echo Using project Node.js:
"%NODE_DIR%\node.exe" --version
"%NODE_DIR%\npm.cmd" --version
cmd /k
