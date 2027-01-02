@echo off
chcp 936 >nul
setlocal
cd /d "%~dp0"

rem ============================================================
rem  会计分录生成器 Web 版 · 本地启动脚本
rem  流程：找 Python -> 选端口（已被本程序占用则直接打开浏览器）
rem        -> 后台最小化启动服务 -> 等端口就绪 -> 再打开浏览器
rem ============================================================

set "PY="
set "PYARGS="
if exist "C:\Users\Administrator\.workbuddy\binaries\python\envs\default\Scripts\python.exe" set "PY=C:\Users\Administrator\.workbuddy\binaries\python\envs\default\Scripts\python.exe"
if not defined PY (
  where python >nul 2>nul
  if not errorlevel 1 set "PY=python"
)
if not defined PY (
  where py >nul 2>nul
  if not errorlevel 1 (
    set "PY=py"
    set "PYARGS=-3"
  )
)
if not defined PY (
  echo [错误] 未找到 Python。请安装 Python 3 并勾选 "Add to PATH"，或把本脚本里的 PY 改成 python.exe 的完整路径。
  pause
  exit /b 1
)

set "PORT="
set "REUSE="
for %%P in (8765 8766 8767 8768 8769 8770) do (
  if not defined PORT (
    netstat -ano -p tcp | findstr /R /C:":%%P .*LISTENING" >nul
    if errorlevel 1 (
      set "PORT=%%P"
    ) else (
      curl -s -f -o nul --max-time 2 "http://127.0.0.1:%%P/index.html" >nul 2>nul
      if not errorlevel 1 (
        set "PORT=%%P"
        set "REUSE=1"
      )
    )
  )
)
if not defined PORT (
  echo [错误] 端口 8765 到 8770 均被占用，且不像是本程序的服务。请关闭占用端口的程序后重试。
  pause
  exit /b 1
)
if defined REUSE (
  echo [提示] 本程序已在 http://127.0.0.1:%PORT%/index.html 运行，直接为您打开浏览器。
  start "" "http://127.0.0.1:%PORT%/index.html"
  exit /b 0
)

echo [启动] 正在端口 %PORT% 启动本地服务，仅监听 127.0.0.1，局域网内其他设备无法访问...
start "RjxerpLocalServer" /min "%PY%" %PYARGS% -m http.server %PORT% --bind 127.0.0.1

set "READY="
for /l %%I in (1,1,10) do (
  if not defined READY (
    netstat -ano -p tcp | findstr /R /C:":%PORT% .*LISTENING" >nul
    if errorlevel 1 (
      ping -n 2 127.0.0.1 >nul
    ) else (
      set "READY=1"
    )
  )
)
if not defined READY (
  echo [错误] 服务在 10 秒内没有就绪。请在命令行执行 python --version 检查 Python 是否可用。
  pause
  exit /b 1
)

echo [完成] 服务已就绪，正在打开浏览器：http://127.0.0.1:%PORT%/index.html
start "" "http://127.0.0.1:%PORT%/index.html"
echo.
echo 使用期间请不要关闭任务栏里最小化的 RjxerpLocalServer 窗口；用完后关闭那个窗口即可停止服务。
echo 本窗口现在可以关闭。
pause
