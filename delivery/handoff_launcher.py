"""Launch one loose-file role delivery using its installed Python interpreter."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import ProxyHandler, build_opener
import webbrowser


def load_channel(base):
    path = Path(base) / '比赛频道.txt'
    try:
        channel = path.read_text(encoding='utf-8-sig').strip()
    except (OSError, UnicodeError) as error:
        raise ValueError('无法读取比赛频道.txt，请保留该文件并使用 UTF-8 保存。') from error
    if not re.fullmatch(r'[A-Za-z0-9_-]{3,100}', channel):
        raise ValueError('比赛频道.txt 必须只填写 3–100 个英文字母、数字、下划线或短横线。')
    return channel


def parse_broker_override(text):
    for raw_line in str(text or '').splitlines():
        line = raw_line.strip()
        if not line or line.startswith('#'):
            continue
        if len(line) > 300 or re.search(r'\s', line):
            raise ValueError('同步服务器.txt 必须填写以 wss:// 开头的有效加密同步服务器地址（不可包含空白字符）。')
        parsed = urlsplit(line)
        try:
            _ = parsed.port
        except ValueError as error:
            raise ValueError('同步服务器.txt 中的端口号格式不正确。') from error
        if parsed.scheme != 'wss' or not parsed.hostname or parsed.username is not None or parsed.password is not None:
            raise ValueError('同步服务器.txt 必须填写以 wss:// 开头的有效加密同步服务器地址（不支持 ws:// 或内嵌账号密码）。')
        return line
    return ''


def load_broker(base):
    path = Path(base) / '同步服务器.txt'
    if not path.is_file():
        return ''
    try:
        raw = path.read_text(encoding='utf-8-sig')
    except (OSError, UnicodeError) as error:
        raise ValueError('无法读取同步服务器.txt，请使用 UTF-8 编码保存。') from error
    return parse_broker_override(raw)


def configure_channel(app, channel):
    """Update only the standalone default assignment, keeping query overrides intact."""
    if not re.fullmatch(r'[A-Za-z0-9_-]{3,100}', channel):
        raise ValueError('比赛频道格式不正确。')
    path = Path(app) / 'sync-config.js'
    try:
        source = path.read_text(encoding='utf-8')
    except (OSError, UnicodeError) as error:
        raise ValueError('程序文件/sync-config.js 缺失或无法读取，请重新接收整个角色文件夹。') from error
    assignment = re.compile(r"^([ \t]*window\.SYNC_CHANNEL[ \t]*=[ \t]*)(['\"])[^'\"\r\n]*\2([ \t]*;)", re.MULTILINE)
    if len(assignment.findall(source)) != 1:
        raise ValueError('sync-config.js 的默认比赛频道配置异常，请重新接收整个角色文件夹。')
    configured = assignment.sub(lambda match: match[1] + match[2] + channel + match[2] + match[3], source)
    if configured != source:
        try:
            path.write_text(configured, encoding='utf-8')
        except OSError as error:
            raise ValueError('无法写入比赛频道配置，请将整个角色文件夹放到可写入的位置。') from error


def service_identity(app):
    app = Path(app).resolve()
    return {'project_id': hashlib.sha256(str(app).encode('utf-8')).hexdigest(),
            'server_version': hashlib.sha256((app / 'live_server.py').read_bytes()).hexdigest(),
            'runtime_id': hashlib.sha256(os.path.normcase(os.path.abspath(sys.executable)).encode('utf-8')).hexdigest()}


def same_service(port, identity):
    try:
        # Only this loopback health request bypasses the user's proxy settings.
        with build_opener(ProxyHandler({})).open(f'http://127.0.0.1:{port}/api/health', timeout=.35) as response:
            health = json.load(response)
        return (isinstance(health, dict) and health.get('service') == 'jiuyu-live'
                and all(health.get(key) == value for key, value in identity.items()))
    except (OSError, ValueError, TypeError):
        return False


def choose_port(app, ports):
    ports = list(ports)
    if not ports or any(not isinstance(port, int) or not 1 <= port <= 65535 for port in ports):
        raise ValueError('端口必须在 1–65535 之间。')
    identity = service_identity(app)
    for port in ports:
        if same_service(port, identity):
            return port, True
    for port in ports:
        with socket.socket() as probe:
            try:
                probe.bind(('127.0.0.1', port))
            except OSError:
                continue
            return port, False
    raise RuntimeError('没有可用端口，请关闭旧启动窗口后重试，或使用 --port 指定其他端口。')


def open_page(url):
    candidates = []
    if sys.platform == 'darwin':
        for application in ('Google Chrome', 'Microsoft Edge'):
            if any((directory / (application + '.app')).exists()
                   for directory in (Path('/Applications'), Path.home() / 'Applications')):
                candidates.append(['open', '-a', application, url])
    elif os.name == 'nt':
        for relative in ('Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'):
            for key in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'):
                directory = os.environ.get(key)
                if directory and (Path(directory) / relative).is_file():
                    candidates.append([str(Path(directory) / relative), url])
    else:
        for name in ('google-chrome', 'google-chrome-stable', 'chromium', 'microsoft-edge'):
            executable = shutil.which(name)
            if executable:
                candidates.append([executable, url])
    if os.name == 'nt':
        # Break browser processes out of any parent Job Object (e.g. Windows SFX
        # KILL_ON_JOB_CLOSE) so reusing a server or closing the terminal never kills Chrome.
        breakaway_flags = (
            getattr(subprocess, 'CREATE_BREAKAWAY_FROM_JOB', 0x01000000)
            | getattr(subprocess, 'DETACHED_PROCESS', 0x00000008)
            | getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0x00000200)
        )
        for command in candidates:
            try:
                subprocess.Popen(command, creationflags=breakaway_flags)
                return True
            except OSError:
                # Inside a strict Job without JOB_OBJECT_LIMIT_BREAKAWAY_OK, Windows
                # rejects CREATE_BREAKAWAY_FROM_JOB with ERROR_ACCESS_DENIED.
                continue
        # Hand off to the existing desktop explorer.exe shell (outside the Job Object).
        try:
            subprocess.Popen(['explorer.exe', url])
            return True
        except OSError:
            pass
        if hasattr(os, 'startfile'):
            try:
                os.startfile(url)
                return True
            except OSError:
                pass
        return webbrowser.open(url)
    for command in candidates:
        try:
            if sys.platform == 'darwin':
                if subprocess.run(command, check=False).returncode != 0:
                    continue
            else:
                subprocess.Popen(command)
            return True
        except OSError:
            continue
    return webbrowser.open(url)


def _stop_child(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)


def run(base=None, no_open=False, port=None, ready_timeout=12):
    if base is None:
        folder = Path(__file__).resolve().parent
        base = folder.parent if folder.name == '程序文件' else folder
    base = Path(base).resolve()
    channel = load_channel(base)
    broker = load_broker(base)
    app = base / '程序文件'
    for name in ('live_server.py', '本端入口.html'):
        if not (app / name).is_file():
            raise ValueError('程序文件/' + name + ' 缺失，请重新接收整个角色文件夹。')
    configure_channel(app, channel)
    identity = service_identity(app)
    selected, reused = choose_port(app, [port] if port is not None else range(8765, 8776))
    query = {'channel': channel}
    if broker:
        query['broker'] = broker
    url = f'http://127.0.0.1:{selected}/' + quote('本端入口.html') + '?' + urlencode(query)
    process = None
    try:
        if not reused:
            env = {**os.environ, 'PYTHONUTF8': '1'}
            popen_kwargs = {'cwd': str(app), 'env': env}
            if os.name == 'nt':
                popen_kwargs['creationflags'] = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)
                if sys.stdout is None or sys.stderr is None:
                    popen_kwargs['stdout'] = subprocess.DEVNULL
                    popen_kwargs['stderr'] = subprocess.DEVNULL
            process = subprocess.Popen([sys.executable, '-u', str(app / 'live_server.py'), '--port', str(selected)], **popen_kwargs)
            deadline = time.monotonic() + ready_timeout
            while True:
                if process.poll() is not None:
                    raise RuntimeError('服务启动失败，请查看上方错误后重试。')
                if same_service(selected, identity):
                    break
                if time.monotonic() >= deadline:
                    raise RuntimeError('服务启动超时，未打开页面，请检查上方提示后重试。')
                time.sleep(.08)
        print('比赛频道：' + channel, flush=True)
        if broker:
            print('同步服务器：' + broker, flush=True)
        print('本端入口.html：' + url, flush=True)
        print('浏览器打不开时，可复制上方完整地址到 Google Chrome。', flush=True)
        if not no_open:
            try:
                open_page(url)
            except Exception as error:
                print('无法自动打开浏览器：' + str(error), flush=True)
        if reused:
            print('已复用本文件夹的服务；请保留原来的启动窗口。', flush=True)
            return url
        print('比赛期间请保留此窗口。停止服务请按 Ctrl+C。', flush=True)
        try:
            code = process.wait()
        except KeyboardInterrupt:
            print('\n正在停止本次启动的服务。', flush=True)
            return url
        if code:
            raise RuntimeError('服务已异常退出，请查看上方错误并重新启动。')
        return url
    finally:
        if process is not None:
            _stop_child(process)


def _notify_gui_error(message):
    """When launched silently via pythonw.exe on Windows, surface startup errors clearly."""
    if os.name == 'nt':
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, str(message), '旧雨杯 S2 启动提示', 0x10)
        except Exception:
            pass


def main(argv=None):
    headless_nt = os.name == 'nt' and (sys.stderr is None or getattr(sys.stderr, 'closed', False))
    if sys.stdout is None:
        sys.stdout = open(os.devnull, 'w', encoding='utf-8')
    if sys.stderr is None:
        sys.stderr = open(os.devnull, 'w', encoding='utf-8')
    parser = argparse.ArgumentParser(description='旧雨杯第二季S2角色文件夹启动入口')
    parser.add_argument('--no-open', action='store_true', help='保留服务并只打印入口，不打开浏览器')
    parser.add_argument('--port', type=int, help='指定本机端口（默认自动选择 8765–8775）')
    args = parser.parse_args(argv)
    def _handle_term(signum, frame):
        raise KeyboardInterrupt()
    try:
        signal.signal(signal.SIGTERM, _handle_term)
    except Exception:
        pass
    try:
        run(no_open=args.no_open, port=args.port)
    except KeyboardInterrupt:
        return 0
    except (ValueError, RuntimeError, OSError) as error:
        msg = '启动未完成：' + str(error)
        try:
            print(msg, file=sys.stderr, flush=True)
        except Exception:
            pass
        if headless_nt:
            _notify_gui_error(msg)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
