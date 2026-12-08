@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONUTF8=1"
if not exist ".runtime-live\Scripts\python.exe" (
  py -3 -m venv .runtime-live
  if errorlevel 1 goto error
)
.runtime-live\Scripts\python.exe -X utf8 -m pip install --disable-pip-version-check -r requirements-live.txt
if errorlevel 1 goto error
echo 浏览器地址：http://127.0.0.1:8765/studio.html
.runtime-live\Scripts\python.exe -X utf8 live_server.py --port 8765 --open
goto end
:error
echo 启动失败。请先安装 Python 3 并检查网络。
:end
pause
