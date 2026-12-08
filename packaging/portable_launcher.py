"""Windows 便携版入口：内置解释器启动本机服务，再打开浏览器。"""
from pathlib import Path
from urllib.request import ProxyHandler, build_opener
import json
import os
import shutil
import socket
import subprocess
import sys
import time
import webbrowser

BASE=Path(__file__).resolve().parent
APP=BASE/'app'


def current_build():
    return json.loads((APP/'build-info.json').read_text(encoding='utf-8'))['build_id']


def same_service(port,build_id):
    try:
        # These identity checks always target our loopback service, never a proxy.
        opener=build_opener(ProxyHandler({}))
        with opener.open(f'http://127.0.0.1:{port}/api/health',timeout=.5) as r:
            if json.load(r).get('service')!='jiuyu-live':return False
        with opener.open(f'http://127.0.0.1:{port}/build-info.json',timeout=.5) as r:
            return json.load(r).get('build_id')==build_id
    except Exception:return False


def choose_port(build_id,ports=range(8765,8776)):
    # A different copy may be running; never accidentally open its old assets.
    for port in ports:
        if same_service(port,build_id):return port,True
    for port in ports:
        with socket.socket() as s:
            try:s.bind(('127.0.0.1',port))
            except OSError:continue
            return port,False
    raise RuntimeError('没有可用的本机端口，请关闭旧版播出程序后重试。')


def open_page(url):
    if sys.platform=='win32':
        breakaway=(
            getattr(subprocess,'CREATE_BREAKAWAY_FROM_JOB',0x01000000)
            | getattr(subprocess,'DETACHED_PROCESS',0x00000008)
            | getattr(subprocess,'CREATE_NEW_PROCESS_GROUP',0x00000200)
        )
        roots=[os.environ.get(k,'') for k in ('PROGRAMFILES','PROGRAMFILES(X86)','LOCALAPPDATA')]
        for relative in ('Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'):
            for root in roots:
                candidate=Path(root)/relative
                if root and candidate.is_file():
                    try:
                        subprocess.Popen([str(candidate),url],creationflags=breakaway);return
                    except OSError:
                        continue
        try:
            subprocess.Popen(['explorer.exe',url]);return
        except OSError:
            pass
    if not webbrowser.open(url):raise RuntimeError('浏览器未能自动打开，请在 Chrome 地址栏输入：'+url)


def main():
    build_id=current_build()
    port,reuse=choose_port(build_id)
    address=f'http://127.0.0.1:{port}/studio.html'
    if reuse:open_page(address);return
    (BASE/'logs').mkdir(exist_ok=True)
    with (BASE/'logs'/'server.log').open('a',encoding='utf-8') as log:
        env={**os.environ,'PYTHONUTF8':'1'}
        server=subprocess.Popen([sys.executable,'-X','utf8',str(APP/'live_server.py'),'--port',str(port)],cwd=str(APP),stdout=log,stderr=log,env=env)
        try:
            for _ in range(120):
                if same_service(port,build_id):break
                if server.poll() is not None:raise RuntimeError('服务启动失败，请把“程序文件/logs/server.log”发给开发者。')
                time.sleep(.1)
            else:raise RuntimeError('服务启动超时，请把“程序文件/logs/server.log”发给开发者。')
            print('旧雨杯第二季S2已启动。请保持这个最小化窗口运行。',flush=True)
            print('操作台：'+address,flush=True)
            print('关闭这个窗口将结束本次后台；关闭网页不会结束后台。',flush=True)
            open_page(address)
            server.wait()
        finally:
            if server.poll() is None:server.terminate()


if __name__=='__main__':
    try:main()
    except Exception as error:
        text='旧雨杯第二季S2启动失败：'+str(error)
        print(text,flush=True)
        if sys.platform=='win32':
            import ctypes
            ctypes.windll.user32.MessageBoxW(None,text,'旧雨杯第二季S2',0x10)
        raise SystemExit(1)
