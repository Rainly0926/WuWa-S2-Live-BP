#!/bin/zsh
cd "${0:A:h}"
if [[ ! -x .runtime-live/bin/python3 ]]; then
  python3 -m venv .runtime-live || exit 1
fi
.runtime-live/bin/python3 -m pip install --disable-pip-version-check -r requirements-live.txt || exit 1
printf '\n旧雨杯播出已启动，请保持此窗口打开。\n浏览器地址：http://127.0.0.1:8765/studio.html\n\n'
.runtime-live/bin/python3 live_server.py --port 8765 --open
