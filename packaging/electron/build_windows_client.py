"""Build a standalone, game-style Windows x64 Electron desktop bundle (旧雨杯S2-客户端/).

Zero .bat, zero Python, zero GitHub/domain dependency, zero self-extracting %LOCALAPPDATA% dropper.
Unzip and double-click `旧雨杯S2.exe` directly.
"""
from __future__ import annotations

import argparse
from datetime import date
import os
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
ELECTRON_SRC = Path(__file__).resolve().parent

if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from delivery.build_handoff import VERSION
from delivery.make_build_info import write_build_info

WEB_FILES = [
    'broadcast.html',
    'broadcast.css',
    'broadcast-runtime.js',
    'broadcast-core.js',
    'broadcast-model.js',
    'broadcast-session.js',
    'broadcast-controls.js',
    'broadcast-receiver.js',
    'broadcast.js',
    'bp-authority.js',
    'bp-crypto.js',
    'bp-rules.js',
    'character-media.js',
    'character-reveal.js',
    'characters.js',
    'control.html',
    'draw.html',
    'draw_obs.html',
    'fast-tick.js',
    'guide.png',
    'index.html',
    'logo-crop.jpg',
    'manifest.webmanifest',
    'mqtt.min.js',
    'obs.html',
    'player.html',
    'start.html',
    'stream.html',
    'studio.html',
    'sync-config.js',
    'transition.html',
    '1.jpg',
    '2.jpg',
    '3.jpg',
    '12.jpg',
    'aw.jpg',
    '鸣潮.gif',
    '转场.html',
    '使用说明.html',
]

WEB_DIRS = [
    'images',
    'media',
    'vendor',
]

ELECTRON_APP_FILES = [
    'package.json',
    'main.js',
    'preload.js',
    'server.js',
    'desktop-home.html',
]

README_TEXT = (
    '旧雨杯 S2 · Windows 独立客户端运行包（零 .bat · 零黑框 · 无需 GitHub / 无需翻墙）\r\n'
    '========================================================================\r\n'
    '1. 请先把整个压缩包【全部解压】到一个普通文件夹（不要在压缩包预览窗口里直接双击）。\r\n'
    '2. 双击本文件夹里的【旧雨杯S2.exe】直接打开客户端窗口：\r\n'
    '   - 导播 / 主办方：直接点「打开导播工作台」「打开 BP 控台」「复制 OBS 播出地址」。\r\n'
    '   - A / B 方选手：把导播微信发来的 JIUYU-A-... / JIUYU-B-... 口令贴进客户端顶部框点「立即进入」即可选角。\r\n'
    '   - 选手头像素材：直接把选手照片（PNG / JPG / WebP）拖进旁边的【选手头像】文件夹即可。\r\n'
    '3. 首次运行提示：因本软件未购买商业签名证书，Windows 首次双击可能弹出蓝色安全提示，\r\n'
    '   点「更多信息」→「仍要运行」放行一次即可，之后每次直接秒开。\r\n'
    '4. 直播期间请保持【旧雨杯S2.exe】主窗口开启（可最小化到任务栏，不要直接退出，以免 OBS 断连）。\r\n'
)

AVATAR_README_TEXT = (
    '直接把选手头像图片（PNG / JPG / WebP）放进这个文件夹，文件名即选手昵称（如：千狐.png、旧雨.jpg）。\r\n'
    '放入后在导播工作台点「刷新文件夹」或重新打开导播台即可一键设为 A / B 方头像。\r\n'
)


def _ignore_junk(_src, names):
    return [n for n in names if n.startswith('.') or n == '__pycache__' or n == '__MACOSX']


def _copy_web_runtime(dest_web: Path):
    dest_web.mkdir(parents=True, exist_ok=True)
    for rel in WEB_FILES:
        src = REPO_ROOT / rel
        if src.is_file():
            shutil.copy2(src, dest_web / rel)
    for rel_dir in WEB_DIRS:
        src_dir = REPO_ROOT / rel_dir
        if src_dir.is_dir():
            shutil.copytree(src_dir, dest_web / rel_dir, ignore=_ignore_junk, dirs_exist_ok=True)
    write_build_info(dest_web, date.today().strftime('%Y%m%d'), VERSION)


def _zip_directory(src_dir: Path, zip_path: Path, root_name: str):
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_zip = zip_path.with_suffix('.zip.tmp')
    if tmp_zip.exists():
        tmp_zip.unlink()
    with ZipFile(tmp_zip, 'w', compression=ZIP_DEFLATED, compresslevel=6) as zf:
        for path in sorted(src_dir.rglob('*')):
            if any(part in ('__MACOSX', '.DS_Store') or part.startswith('._') for part in path.parts):
                continue
            arc = f'{root_name}/{path.relative_to(src_dir).as_posix()}'
            if path.is_dir():
                if not any(path.iterdir()):
                    zf.writestr(arc + '/', b'')
                continue
            zf.write(path, arc)
    with ZipFile(tmp_zip, 'r') as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f'ZIP CRC 校验失败: {bad}')
    tmp_zip.replace(zip_path)


def build_windows_bundle(
    electron_zip: Path,
    output_zip: Path,
    exe_name: str = '旧雨杯S2.exe',
    folder_name: str = '旧雨杯S2-客户端',
    resedit_path: str | None = None,
    keep_dir: Path | None = None,
) -> dict:
    if not electron_zip.is_file():
        raise FileNotFoundError(f'找不到 Electron Windows 运行时压缩包: {electron_zip}')

    with TemporaryDirectory(prefix='jiuyu-electron-build-') as tmp:
        stage_root = Path(tmp) / folder_name
        stage_root.mkdir(parents=True, exist_ok=True)

        # 1. Extract official Electron Win64 runtime cleanly
        with ZipFile(electron_zip, 'r') as zf:
            zf.extractall(stage_root)

        # Remove Electron's default app placeholder so our app is always loaded
        default_asar = stage_root / 'resources' / 'default_app.asar'
        if default_asar.exists():
            default_asar.unlink()

        # 2. Rename electron.exe -> 旧雨杯S2.exe and patch icon + Windows version metadata
        raw_exe = stage_root / 'electron.exe'
        if not raw_exe.is_file():
            raise RuntimeError('Electron 压缩包中未找到 electron.exe')
        target_exe = stage_root / exe_name
        raw_exe.rename(target_exe)

        ico_path = ELECTRON_SRC / 'assets' / 'icon.ico'
        patch_script = ELECTRON_SRC / 'patch_exe_meta.js'
        if ico_path.is_file() and patch_script.is_file():
            env = os.environ.copy()
            if resedit_path:
                env['RESEDIT_PATH'] = resedit_path
            proc = subprocess.run(
                ['node', str(patch_script), str(target_exe), str(ico_path)],
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0:
                raise RuntimeError(f'写入 EXE 图标/元信息失败: {proc.stderr or proc.stdout}')

        # Verify PE header magic ('MZ' ... 'PE\0\0')
        with target_exe.open('rb') as f:
            head = f.read(4096)
        if head[:2] != b'MZ':
            raise RuntimeError('目标 EXE 缺少 MZ 头')
        pe_off = int.from_bytes(head[0x3C:0x40], 'little')
        if head[pe_off:pe_off + 4] != b'PE\x00\x00':
            raise RuntimeError('目标 EXE 缺少 PE 签名')

        # 3. Copy Electron main app code & assets
        app_dir = stage_root / 'resources' / 'app'
        app_dir.mkdir(parents=True, exist_ok=True)
        for name in ELECTRON_APP_FILES:
            shutil.copy2(ELECTRON_SRC / name, app_dir / name)
        assets_src = ELECTRON_SRC / 'assets'
        if assets_src.is_dir():
            shutil.copytree(assets_src, app_dir / 'assets', ignore=_ignore_junk, dirs_exist_ok=True)

        # 4. Copy clean web runtime files into resources/app/web/
        _copy_web_runtime(app_dir / 'web')

        # 5. Create visible top-level 选手头像/ folder & concise README
        avatar_dir = stage_root / '选手头像'
        avatar_dir.mkdir(parents=True, exist_ok=True)
        (avatar_dir / '把选手头像图片放这里即可.txt').write_text(AVATAR_README_TEXT, encoding='utf-8')
        (stage_root / '使用说明-点旧雨杯S2.exe即可.txt').write_text(README_TEXT, encoding='utf-8')

        # Optionally copy unpacked folder for inspection
        if keep_dir is not None:
            if keep_dir.exists():
                shutil.rmtree(keep_dir)
            shutil.copytree(stage_root, keep_dir)

        # 6. Zip into clean deliverable archive
        _zip_directory(stage_root, output_zip, folder_name)

        return {
            'output_zip': str(output_zip),
            'zip_size_bytes': output_zip.stat().st_size,
            'exe_size_bytes': target_exe.stat().st_size,
            'web_files_count': sum(1 for p in (app_dir / 'web').rglob('*') if p.is_file()),
        }


def main():
    parser = argparse.ArgumentParser(description='构建旧雨杯 S2 Windows 独立客户端运行包')
    parser.add_argument('--electron-zip', required=True, help='electron-v*-win32-x64.zip 路径')
    parser.add_argument('--output', required=True, help='输出的 .zip 路径')
    parser.add_argument('--resedit-path', default='', help='可选 resedit 模块路径')
    parser.add_argument('--keep-dir', default='', help='可选保留解压后的预览目录')
    args = parser.parse_args()

    result = build_windows_bundle(
        electron_zip=Path(args.electron_zip).resolve(),
        output_zip=Path(args.output).resolve(),
        resedit_path=args.resedit_path or None,
        keep_dir=Path(args.keep_dir).resolve() if args.keep_dir else None,
    )
    print('BUILD_DESKTOP_OK', result)


if __name__ == '__main__':
    main()
