#!/usr/bin/env python3
"""Cross-compile 4 per-role Windows x64 Go SFX stubs and package the 4 EXEs + outer ZIP."""
import argparse
import hashlib
import json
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
from delivery.make_build_info import write_build_info

VERSION = bh.VERSION
DAY = bh.DAY

ROLE_SPECS = [
    ('01-给导播与组织者', '后台操作员（导播）', 'director', 'director', '旧雨杯 · 导播与组织者端', '01-导播与组织者-旧雨杯.exe'),
    ('02-给A方选手', 'A 方选手 · P1', 'a', 'player-a', '旧雨杯 · A 方选手端', '02-A方选手-旧雨杯.exe'),
    ('03-给B方选手', 'B 方选手 · P2', 'b', 'player-b', '旧雨杯 · B 方选手端', '03-B方选手-旧雨杯.exe'),
    ('04-可选-OBS单独电脑', 'OBS 单独电脑（可选）', 'obs', 'obs', '旧雨杯 · OBS 单独电脑端', '04-OBS单独电脑-旧雨杯.exe'),
]

EXCLUDE_NAMES = {'.DS_Store', '__MACOSX', '.git', '.pytest_cache', '__pycache__', '.runtime-live'}

README_TEMPLATE = """旧雨杯 S2 Windows 单文件 EXE 版使用说明
======================================
版本：{version}
默认比赛频道：{channel}

一、4 个独立可执行文件（按角色分别发送，直接双击运行，无需安装环境）
1. 01-导播与组织者-旧雨杯.exe  -> 发给导播 / 组织者（含控制台、导播台、抽签、同机 OBS 与动态转场）
2. 02-A方选手-旧雨杯.exe       -> 发给 A 方选手（锁定 P1 选角与 P1 投屏）
3. 03-B方选手-旧雨杯.exe       -> 发给 B 方选手（锁定 P2 选角与 P2 投屏）
4. 04-OBS单独电脑-旧雨杯.exe   -> 仅当 OBS 在单独电脑运行时使用（含纯净播出、抽签播出与动态转场）

二、使用方法
1. 先将本压缩包整体解压（文件夹内共 4 个 EXE 与本说明），再按角色分别发送。
2. 启动新版前，先关闭旧版 EXE 弹出的黑色服务窗口。
3. 直接双击对应角色的 .exe 即可自动启动本地服务并优先使用 Chrome / Edge 打开本端入口页。
4. 首次运行会自动释放文件到 %LOCALAPPDATA%\\JiuyuCup\\<角色目录>\\v-<程序指纹>（四端完全隔离，同机演练互不干扰；几秒完成），之后再次双击直接秒开。
5. 比赛期间请保持黑色命令行窗口不要关闭；关闭窗口即停止本地服务（浏览器已通过 Job Breakaway 与服务窗口隔离，不会误关你的 Chrome/Edge）。
6. 如需临时更换比赛频道：在 .exe 同级目录新建「比赛频道.txt」（UTF-8 编码，写入新频道名）并重新双击启动；删掉同级目录的「比赛频道.txt」后再次启动会自动恢复内置默认比赛频道。

三、本版核心内容
1. 全 63 名共鸣者完整收录（新增 4.0 实机角色「安娜」「露希尔」+ 3.8「莉莉」）：
   - 全角色 BP / VS 候场 / 比赛实况 / 赛果公布 / 选手选角均统一采用 768×768 高清头肩像（零海报混排）。
   - 选手端与导播端均新增「4代C」快捷筛选按钮，同时支持属性与中英文名称搜索。
   - 导播与 OBS 端已为 63 名角色全配官方立绘出场动效与官方台词字幕（其中 61 名含官方中文语音，4.0 安娜/露希尔待版本实装中文语音前静默展示立绘与字幕，不报错不卡顿）。
2. 比赛实况全新广播级 UI：黑蓝深空配色，左右两栏同步显示双方 4 禁 + 9 选角色（决胜局仅选模式自动隐藏禁用栏），保留纯净游戏画面框与后续广告位空间（默认零占位广告框）。
3. 完整赛制规则：
   - 16强淘汰赛（BAN/PICK）：第 1 轮禁 A1→B2→A1、选 A1→B2→A2→B2→A1；第 2 轮禁 A1→B2→A1、选 A1→B2→A2→B2→A2→B1（每人合计 4 禁 9 选）。
   - 决胜局模式：无禁用，双方 3-3-3 交替各选 9 名角色（允许重复选择）。
"""


def _nfc(text: str) -> str:
    return unicodedata.normalize('NFC', text)


def _dos_time(path: Path):
    try:
        t = time.localtime(path.stat().st_mtime)
        return (max(1980, t.tm_year), t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec)
    except OSError:
        return (2026, 12, 9, 19, 0, 0)


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _iter_role_files(role_dir: Path):
    for p in sorted(role_dir.rglob('*')):
        if not p.is_file():
            continue
        if p.name in EXCLUDE_NAMES or p.name.startswith('._') or p.name.endswith('.pyc'):
            continue
        if set(p.relative_to(role_dir).parts) & EXCLUDE_NAMES:
            continue
        yield p


def compile_go_stub(launcher_src: Path, out_path: Path, app_title: str, role_key: str, version: str):
    go_bin = shutil.which('go')
    if not go_bin:
        raise RuntimeError('未找到 go 编译器，无法编译 Windows 自解压壳体')
    ldflags = (
        f"-s -w "
        f"-X 'main.appTitle={app_title}' "
        f"-X 'main.roleKey={role_key}' "
        f"-X 'main.appVersion={version}'"
    )
    env = {**os.environ, 'GOOS': 'windows', 'GOARCH': 'amd64', 'CGO_ENABLED': '0'}
    subprocess.run(
        [go_bin, 'build', '-trimpath', f'-ldflags={ldflags}', '-o', str(out_path), '.'],
        cwd=str(launcher_src),
        env=env,
        check=True,
    )
    stub = out_path.read_bytes()
    assert stub[:2] == b'MZ', f'Invalid PE stub compiled for {role_key}'
    return stub


def build_all(roles_root: Path, exe_root: Path, final_zip: Path):
    launcher_src = REPO / 'packaging' / 'jiuyu-launcher'
    exe_root.mkdir(parents=True, exist_ok=True)
    default_channel = (roles_root / ROLE_SPECS[0][0] / '比赛频道.txt').read_text(encoding='utf-8-sig').strip()

    stub_report = {}
    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        for folder, label, auth_role, cache_role, win_title, exe_name in ROLE_SPECS:
            role_dir = roles_root / folder
            app_dir = role_dir / '程序文件'
            assert app_dir.is_dir(), f'Missing role app dir: {app_dir}'

            # 1. Sync updated live_server.py + portal 本端入口.html
            shutil.copy2(REPO / 'live_server.py', app_dir / 'live_server.py')
            (app_dir / '本端入口.html').write_text(bh.entry(auth_role, label), encoding='utf-8')

            # 2. Recompute build-info.js & 版本.txt
            binfo = write_build_info(app_dir, DAY, VERSION)

            # 3. Recompute manifest 文件校验.json
            manifest_rel = '程序文件/交付资料/文件校验.json'
            files_map = {}
            for p in _iter_role_files(role_dir):
                rel = _nfc(p.relative_to(role_dir).as_posix())
                if rel == manifest_rel:
                    continue
                files_map[rel] = _sha256_bytes(p.read_bytes())
            (role_dir / manifest_rel).write_text(
                json.dumps({'version': VERSION, 'files': files_map}, ensure_ascii=False, indent=2) + '\n',
                encoding='utf-8',
            )

            # 4. Cross-compile per-role Go SFX PE stub
            stub_file = td_path / f'stub_{cache_role}.exe'
            stub = compile_go_stub(launcher_src, stub_file, win_title, cache_role, VERSION)

            # 5. Assemble SFX EXE atomically
            exe_path = exe_root / exe_name
            tmp_exe = exe_path.with_suffix('.exe.tmp')
            try:
                with open(tmp_exe, 'wb') as fp:
                    fp.write(stub)
                    with zipfile.ZipFile(fp, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
                        for p in _iter_role_files(role_dir):
                            rel = _nfc(p.relative_to(role_dir).as_posix())
                            zi = zipfile.ZipInfo(rel, date_time=_dos_time(p))
                            zi.create_system = 0
                            zi.external_attr = 0x20
                            zi.compress_type = zipfile.ZIP_DEFLATED
                            zi.flag_bits |= 0x800
                            zf.writestr(zi, p.read_bytes())
                os.replace(tmp_exe, exe_path)
            finally:
                tmp_exe.unlink(missing_ok=True)

            stub_report[exe_name] = {
                'build_id': binfo['id'],
                'manifest_files': len(files_map),
                'stub_len': len(stub),
                'stub_sha256': _sha256_bytes(stub),
                'exe_size': exe_path.stat().st_size,
                'role_key': cache_role,
                'win_title': win_title,
            }
            print(f'[OK] {exe_name}: build={binfo["id"]}, files={len(files_map)}, stub={len(stub)}B ({_sha256_bytes(stub)[:12]}), total={exe_path.stat().st_size:,}B')

    # 6. Write updated Windows EXE README (CRLF + UTF-8 BOM for Windows Notepad)
    readme_path = exe_root / '使用说明-Windows-EXE版.txt'
    readme_text = README_TEMPLATE.format(version=VERSION, channel=default_channel)
    readme_path.write_bytes(readme_text.replace('\n', '\r\n').encode('utf-8-sig'))

    # 7. Build standard Windows-compatible outer ZIP with root folder wrapper
    root_folder = _nfc(final_zip.stem)
    tmp_zip = final_zip.with_suffix('.zip.tmp')
    try:
        with zipfile.ZipFile(tmp_zip, 'w', compression=zipfile.ZIP_STORED) as zf:
            dir_info = zipfile.ZipInfo(root_folder + '/', date_time=_dos_time(exe_root))
            dir_info.create_system = 0
            dir_info.external_attr = 0x10
            dir_info.compress_type = zipfile.ZIP_STORED
            dir_info.flag_bits |= 0x800
            zf.writestr(dir_info, b'')

            ordered_files = [spec[5] for spec in ROLE_SPECS] + ['使用说明-Windows-EXE版.txt']
            for fname in ordered_files:
                src = exe_root / fname
                arc = _nfc(f'{root_folder}/{fname}')
                zi = zipfile.ZipInfo(arc, date_time=_dos_time(src))
                zi.create_system = 0
                zi.external_attr = 0x20
                zi.flag_bits |= 0x800
                # EXEs already contain DEFLATE-compressed payloads; store them uncompressed for fast Windows extraction.
                zi.compress_type = zipfile.ZIP_STORED if fname.endswith('.exe') else zipfile.ZIP_DEFLATED
                zf.writestr(zi, src.read_bytes())
        os.chmod(tmp_zip, 0o644)
        os.replace(tmp_zip, final_zip)
    finally:
        tmp_zip.unlink(missing_ok=True)

    print(f'[OK] Outer ZIP: {final_zip} ({final_zip.stat().st_size:,} bytes)')
    return stub_report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--roles-root', type=Path, default=Path('/Users/macbook/Desktop/旧雨杯S2-最新正式版/01-项目程序-通用格式四端'))
    parser.add_argument('--exe-root', type=Path, default=Path('/Users/macbook/Desktop/旧雨杯S2-最新正式版/03-Windows四端单文件EXE'))
    parser.add_argument('--output-zip', type=Path, default=Path('/Users/macbook/Desktop/旧雨杯S2-Windows四端EXE-正式版.zip'))
    args = parser.parse_args()
    build_all(args.roles_root, args.exe_root, args.output_zip)
