#!/usr/bin/env python3
"""Cross-compile the pure-Go standalone Windows x64 draw EXE (zero Python, zero extraction) and package ZIP."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
import zipfile

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
import delivery.build_handoff as bh

VERSION = bh.VERSION

README_TEXT = """旧雨杯 S2 · 独立 16 强抽签应用（Windows 单文件 EXE 版）
==========================================================
版本：{version}

一、为什么做成独立单文件 EXE？
1. 纯独立程序，不依赖 Python、不联网也能用、不污染系统目录，双击即开。
2. 内置本机同步服务：你在浏览器里抽签、拖拽调位，OBS 浏览器源实时同步（1920×1080），彻底避免普通本地 HTML 文件与 OBS 无法互通的问题。

二、使用方法（3 步上手）
1. 先将本压缩包解压到文件夹，再双击「旧雨杯S2-独立抽签应用.exe」。
2. 程序会自动用 Chrome / Edge 打开抽签控制台（左侧抽签池 + 右侧 8 组对阵）。
3. 点击右上角「🔗 复制 OBS 抽签地址」，在 OBS Studio 添加【浏览器源】（宽 1920、高 1080）直接粘贴即可实时直播抽签画面；抽签期间请保留黑色服务窗口不要关闭。

三、功能说明
- 支持：随机抽取下一位（或按空格键）、一键抽完、撤回上一签、自由拖拽换位、点选两格互换、↑ / ↓ 上下顺延、× 退回抽签池。
- 支持可开关的「首轮同组回避」（默认开启无死锁同组回避，取消勾选即纯随机），直邀 / 分组标签同时作视觉高亮提醒，主持人可随时自由调整位置。
"""


def _nfc(text: str) -> str:
    return unicodedata.normalize('NFC', text)


def _dos_time(path: Path):
    try:
        t = time.localtime(path.stat().st_mtime)
        return (max(1980, t.tm_year), t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec)
    except OSError:
        return (2026, 12, 10, 21, 0, 0)


def build_standalone_draw(output_zip: Path, resedit_path: Path = None):
    go_bin = shutil.which('go')
    if not go_bin:
        raise RuntimeError('未找到 go 编译器，无法编译独立抽签 Windows EXE')

    src_dir = REPO / 'packaging' / 'jiuyu-draw-standalone'
    ico_path = REPO / 'packaging' / 'electron' / 'assets' / 'icon.ico'
    patch_js = REPO / 'packaging' / 'electron' / 'patch_exe_meta.js'

    with tempfile.TemporaryDirectory(prefix='jiuyu_draw_build_') as td:
        td_path = Path(td)
        build_dir = td_path / 'src'
        shutil.copytree(src_dir, build_dir)
        web_dir = build_dir / 'web'
        web_dir.mkdir(parents=True, exist_ok=True)
        for name in ('draw.html', 'draw_obs.html', 'draw-sync.js', 'guide.png'):
            shutil.copy2(REPO / name, web_dir / name)
        (web_dir / 'images').mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO / 'images' / 'crab-icon.webp', web_dir / 'images' / 'crab-icon.webp')

        exe_name = '旧雨杯S2-独立抽签应用.exe'
        exe_path = td_path / exe_name
        ldflags = f"-s -w -X 'main.appVersion={VERSION}'"
        env = {**os.environ, 'GOOS': 'windows', 'GOARCH': 'amd64', 'CGO_ENABLED': '0'}
        subprocess.run(
            [go_bin, 'build', '-trimpath', f'-ldflags={ldflags}', '-o', str(exe_path), '.'],
            cwd=str(build_dir),
            env=env,
            check=True,
        )
        assert exe_path.read_bytes()[:2] == b'MZ', 'Invalid PE output for standalone draw EXE'

        if resedit_path is not None and resedit_path.exists():
            node_bin = shutil.which('node')
            if node_bin and patch_js.is_file() and ico_path.is_file():
                patch_env = {**os.environ, 'RESEDIT_PATH': str(resedit_path)}
                subprocess.run(
                    [
                        node_bin,
                        str(patch_js),
                        str(exe_path),
                        str(ico_path),
                        '旧雨杯 S2 · 独立抽签应用',
                        '旧雨杯 S2 · 16强正赛独立抽签应用（含OBS实时同步）',
                    ],
                    env=patch_env,
                    check=True,
                )

        readme_path = td_path / '使用说明.txt'
        readme_path.write_bytes(README_TEXT.format(version=VERSION).replace('\n', '\r\n').encode('utf-8-sig'))

        root_folder = _nfc(output_zip.stem)
        tmp_zip = output_zip.with_suffix('.zip.tmp')
        try:
            with zipfile.ZipFile(tmp_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
                dir_info = zipfile.ZipInfo(root_folder + '/', date_time=_dos_time(td_path))
                dir_info.create_system = 0
                dir_info.external_attr = 0x10
                dir_info.compress_type = zipfile.ZIP_STORED
                dir_info.flag_bits |= 0x800
                zf.writestr(dir_info, b'')

                for fname, src_file in [(exe_name, exe_path), ('使用说明.txt', readme_path)]:
                    zi = zipfile.ZipInfo(_nfc(f'{root_folder}/{fname}'), date_time=_dos_time(src_file))
                    zi.create_system = 0
                    zi.external_attr = 0x20
                    zi.compress_type = zipfile.ZIP_DEFLATED
                    zi.flag_bits |= 0x800
                    zf.writestr(zi, src_file.read_bytes())
            os.chmod(tmp_zip, 0o644)
            os.replace(tmp_zip, output_zip)
        finally:
            tmp_zip.unlink(missing_ok=True)

        print(f'[OK] Standalone Draw EXE: {exe_path.stat().st_size:,} B -> ZIP {output_zip} ({output_zip.stat().st_size:,} B)')
        return {'exe_size': exe_path.stat().st_size, 'zip_size': output_zip.stat().st_size}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output-zip', type=Path, default=Path('/Users/macbook/Desktop/旧雨杯S2-独立抽签应用-Windows版.zip'))
    parser.add_argument('--resedit-path', type=Path, default=None)
    args = parser.parse_args()
    build_standalone_draw(args.output_zip, resedit_path=args.resedit_path)
