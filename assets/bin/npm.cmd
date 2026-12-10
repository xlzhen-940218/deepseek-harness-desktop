@echo off
setlocal
set "APP_DIR=%~dp0..\.."
set "NPM_CLI=%APP_DIR%\node_modules\npm\bin\npm-cli.js"
if not exist "%NPM_CLI%" (
  echo deepseek-harness-desktop: bundled npm CLI not found at %NPM_CLI%. 1>&2
  exit /b 127
)
set "NODE_EXE=%HARNESS_DESKTOP_NODE_EXECUTABLE%"
if not exist "%NODE_EXE%" set "NODE_EXE=%~dp0dsh-node.exe"
if not exist "%NODE_EXE%" (
  echo deepseek-harness-desktop: Node.js runtime not found; cannot launch npm. 1>&2
  exit /b 127
)
set "PATH=%~dp0;%PATH%"
"%NODE_EXE%" "%NPM_CLI%" %*
