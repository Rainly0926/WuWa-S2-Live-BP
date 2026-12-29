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

README_4END_HEADER = """旧雨杯 S2 Windows 四端客户端使用说明（01–04 单文件 EXE）
================================================================
版本：{version}（实装 62 名角色）
默认比赛频道：{channel}

一、独立可执行文件（按角色分别发送，双击即用，无需安装环境，全端已自动绑定同一比赛频道）
0. 00-导播工作台上手图解.html -> 导播开播前图文上手指南（直接双击用浏览器打开，对照查看 01 工作台与 05 播出窗配合流程）
1. 01-导播与组织者-旧雨杯.exe  -> 发给导播 / 组织者（含 BP 控台、导播工作台、赛前双败候场、抽签、同机 OBS 与快速转场）
2. 02-A方选手-旧雨杯.exe       -> 发给 A 方选手（锁定 P1 选角与 P1 投屏，双击即连，无需任何配置）
3. 03-B方选手-旧雨杯.exe       -> 发给 B 方选手（锁定 P2 选角与 P2 投屏，双击即连，无需任何配置）
4. 04-OBS单独电脑-旧雨杯.exe   -> 仅当 OBS 在单独电脑使用浏览器源时使用（含纯净播出、抽签播出与动态转场）"""

README_BODY_SUFFIX = """

二、选手头像素材使用方法（已直接支持 EXE 同目录文件夹）
1. 将选手头像图片（PNG / JPG / WebP）直接放进与 EXE 同级的「选手头像」文件夹中（文件名即显示名，如 千狐.png、旧雨.png）。
2. 启动「01-导播与组织者-旧雨杯.exe」进入导播工作台，系统会自动扫描「选手头像」文件夹（新增图片随时点「刷新文件夹」即可加载），点击「设A / 设B」自动压缩并同步到 BP 画面、实况画面与远端 OBS。
3. 也可以不挪动文件，直接在导播工作台点击「批量导入素材」从桌面多选图片一键导入。

三、使用方法
1. 先将本压缩包整体解压（文件夹内含 {bundle_desc}、「选手头像」文件夹与本说明），再按角色分别发送（切勿在压缩包内直接双击）。
2. 启动新版前，请先关闭旧版 EXE 弹出的黑色服务窗口。
3. 直接双击对应角色的 .exe 即可自动启动本机服务并优先使用 Chrome / Edge 打开本端入口页。
4. 首次运行会自动释放文件到 %LOCALAPPDATA%\\JiuyuCup\\<角色目录>\\v-<程序指纹>（01–04 与 05 播出窗完全隔离，同机演练互不干扰；几秒完成），之后再次双击直接秒开。
5. 比赛期间请保持黑色命令行窗口不要关闭（关闭即停止本机服务）；浏览器已与服务窗口隔离，关闭服务窗口不会误关你的 Chrome/Edge。
6. 如需临时更换比赛频道或备用同步服务器：在 .exe 同级目录（五端根目录同时对 01 与 05 生效）新建 UTF-8 编码的「比赛频道.txt」（写入新频道名）或「同步服务器.txt」（写入 wss:// 开头的加密 MQTT 地址，如备用公共/私有节点）并重新启动；删掉后自动恢复内置默认配置。

四、本版 6 项核心升级
1. 倒计时全面优化：禁角与选角超时均自动随机禁/选；新增公网延迟防抖校准 + 回合内单调不回跳锁，彻底修复选完角色跳回 62s 问题；BP 主导播后台保活不休眠。
2. 选手头像素材库：支持 EXE 同级「选手头像/」文件夹自动扫描与「批量导入素材」，一键设 A/B 并同步全场景与远端 OBS。
3. 赛制精简与改正：仅保留「常规 BP（4禁9选）」与「决胜局（无禁9选·左先允许镜像）」两种模式：
   - 常规 BP（4禁9选，共 26 步）：
     第 1 轮禁 A1→B1→A1→B1，选 A1→B2→A2→B2→A2→B1；
     第 2 轮禁 B1→A2→B1，选 B1→A2→B2→A2→B1。
   - 决胜局：无禁用，左方先选，3-3-3 交替各选 9 人（允许双方镜像选角，同一方不可重复选同一角色）。
4. 16 强抽签系统：已同步内置于 01 导播端与 04 OBS 端（零联网也能与 OBS 浏览器源实时同步，默认开启可一键开关的无死锁「首轮同组回避」，并支持拖拽/点选互换/上下顺延自由调位）。
5. 导播工作台优化：清爽双栏 + 手动晋级名单可视化编辑 + 0.85s/1.0s 快节奏品牌转场 +「0 · 赛前候场」16 强双败淘汰赛对阵大屏。
6. 直播视觉布局调整：选手大比分与头像居中上置（BP 页 + 实况页），本期解说居中下置；商业赞助仅保留螃蟹账号（保留蓝桉互娱主办标识）。
"""

README_TEMPLATE = """旧雨杯 S2 Windows 五端客户端使用说明（01–04 单文件 EXE + 05 原画网页播出窗）
================================================================
版本：{version}（实装 62 名角色）
默认比赛频道：{channel}

一、独立可执行文件（按角色分别发送，双击即用，无需安装环境，全端已自动绑定同一比赛频道）
0. 00-导播工作台上手图解.html -> 导播开播前图文上手指南（直接双击用浏览器打开，对照查看 01 工作台与 05 播出窗配合流程）
1. 01-导播与组织者-旧雨杯.exe  -> 发给导播 / 组织者（含 BP 控台、导播工作台、赛前双败候场、抽签、同机 OBS 与快速转场）
2. 02-A方选手-旧雨杯.exe       -> 发给 A 方选手（锁定 P1 选角与 P1 投屏，双击即连，无需任何配置）
3. 03-B方选手-旧雨杯.exe       -> 发给 B 方选手（锁定 P2 选角与 P2 投屏，双击即连，无需任何配置）
4. 04-OBS单独电脑-旧雨杯.exe   -> 仅当 OBS 在单独电脑使用浏览器源时使用（含纯净播出、抽签播出与动态转场）
5. 05-导播原画网页播出窗\\旧雨杯S2-原画网页播出窗.exe -> 导播专用原生播出窗（双击直接弹出 16:9 主播出大屏，自动连同一比赛频道）：
   - A/B 画面框内直接嵌入完整抖音 / 快手 / B站 / 虎牙 / 斗鱼真实直播网页（虎牙/斗鱼请粘贴完整直播间 URL），鼠标移进画面可直接操作平台自带的原画/蓝光、音量、关弹幕、网页全屏与扫码登录（登录态自动保存在本地 客户端数据\\ 目录；若目录只读则回退至 %APPDATA%）；
   - 右键画面或按 F11 可切全屏 / 1920×1080 / 1600×900 / 1280×720 窗口尺寸，OBS 或抖音直播伴侣直接对该窗口做「窗口采集」即可推流。
   - 若 Windows SmartScreen 或杀毒软件提示「未知发布者」（本包未购买代码签名），请点「更多信息 → 仍要运行」并放行该目录。""" + README_BODY_SUFFIX

AVATARS_PLACEHOLDER_TEXT = """把选手头像图片（PNG / JPG / WebP）直接放进本文件夹即可。

使用方式：
1. 图片文件名会直接作为头像库里的选手名（例如：千狐.png、旧雨.jpg）。
2. 双击上一级目录的「01-导播与组织者-旧雨杯.exe」，进入「导播工作台」。
3. 在左侧「选手头像素材库」中会自动显示这里的所有图片（运行期间新增图片点「刷新文件夹」即可），点击「设A / 设B」一键同步到所有直播画面与远端 OBS。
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


def patch_stub_icon(stub_path: Path, ico_path: Path, resedit_path: Path, product_name: str, file_desc: str, original_filename: str = ''):
    node_bin = shutil.which('node')
    patch_js = REPO / 'packaging' / 'electron' / 'patch_exe_meta.js'
    if not node_bin or not patch_js.is_file() or not ico_path.is_file():
        return False
    env = {**os.environ, 'RESEDIT_PATH': str(resedit_path)}
    cmd = [node_bin, str(patch_js), str(stub_path), str(ico_path), product_name, file_desc]
    if original_filename:
        cmd.append(original_filename)
    subprocess.run(
        cmd,
        env=env,
        check=True,
    )
    return True


def build_native_broadcast_window(obs_role_dir: Path, out_dir: Path, electron_zip: Path = None, resedit_path: Path = None, electron_dir: Path = None):
    """Build standalone 05-导播原画网页播出窗/ bound to the exact same channel & OBS keys."""
    electron_src = REPO / 'packaging' / 'electron'
    ico_path = electron_src / 'assets' / 'icon.ico'
    exe_name = '旧雨杯S2-原画网页播出窗.exe'
    temp_electron_copy = None
    if electron_dir is not None and electron_dir.is_dir() and electron_dir.resolve() == out_dir.resolve():
        temp_electron_copy = Path(tempfile.mkdtemp(prefix='jiuyu_electron_reuse_'))
        shutil.copytree(electron_dir, temp_electron_copy, ignore=shutil.ignore_patterns('app', '.DS_Store', '__MACOSX', '._*'), dirs_exist_ok=True)
        electron_dir = temp_electron_copy
    try:
        if out_dir.exists():
            shutil.rmtree(out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)

        if electron_dir is not None and electron_dir.is_dir():
            shutil.copytree(electron_dir, out_dir, ignore=shutil.ignore_patterns('app', '.DS_Store', '__MACOSX', '._*'), dirs_exist_ok=True)
        else:
            with zipfile.ZipFile(electron_zip, 'r') as zf:
                zf.extractall(out_dir)
    finally:
        if temp_electron_copy is not None:
            shutil.rmtree(temp_electron_copy, ignore_errors=True)

    default_asar = out_dir / 'resources' / 'default_app.asar'
    if default_asar.exists():
        default_asar.unlink()

    # Keep Chinese & English Chromium locales only (~25 MB smaller, zero functional loss)
    locales_dir = out_dir / 'locales'
    if locales_dir.is_dir():
        keep_locales = {'zh-CN.pak', 'zh-TW.pak', 'en-US.pak'}
        for p in locales_dir.iterdir():
            if p.is_file() and p.name not in keep_locales:
                p.unlink()

    target_exe = out_dir / exe_name
    raw_exe = out_dir / 'electron.exe'
    need_icon_patch = False
    if raw_exe.is_file():
        raw_exe.rename(target_exe)
        need_icon_patch = True
    assert target_exe.is_file(), f'electron exe missing inside {electron_dir or electron_zip}'

    if need_icon_patch and resedit_path is not None and resedit_path.exists():
        patch_stub_icon(
            target_exe,
            ico_path,
            resedit_path,
            '旧雨杯 · 原画网页播出窗',
            '旧雨杯 S2 导播专用原画网页播出窗（支持抖音/快手/B站原网页直接内嵌操作）',
        )
    head = target_exe.read_bytes()[:4096]
    assert head[:2] == b'MZ', 'Invalid PE header in broadcast window exe'

    app_dir = out_dir / 'resources' / 'app'
    app_dir.mkdir(parents=True, exist_ok=True)
    for fname in ('package.json', 'main.js', 'preload.js', 'live-preload.js', 'live-view-manager.js', 'live-resolver.js', 'server.js'):
        shutil.copy2(electron_src / fname, app_dir / fname)
    assets_src = electron_src / 'assets'
    if assets_src.is_dir():
        shutil.copytree(assets_src, app_dir / 'assets', ignore=shutil.ignore_patterns('.DS_Store', '__MACOSX', '._*'), dirs_exist_ok=True)
    (app_dir / 'app-mode.json').write_text(json.dumps({'mode': 'broadcast'}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    # Copy exact OBS web runtime (including freshly generated sync-config.js with shared channel + obs keys)
    obs_app = obs_role_dir / '程序文件'
    web_dest = app_dir / 'web'
    web_dest.mkdir(parents=True, exist_ok=True)
    skip_dirs = {'runtime', '交付资料', '__pycache__', '.runtime-live', '.git'}
    skip_files = {'live_server.py', '启动本端.py', 'requirements-live.txt', '本端入口.html', '本端说明.html', '.DS_Store'}
    for item in obs_app.iterdir():
        if item.name.startswith('._') or item.name in skip_dirs or item.name in skip_files:
            continue
        if item.is_dir():
            shutil.copytree(item, web_dest / item.name, ignore=shutil.ignore_patterns('.DS_Store', '__MACOSX', '._*', '*.pyc'), dirs_exist_ok=True)
        elif item.is_file():
            shutil.copy2(item, web_dest / item.name)
    assert (web_dest / 'broadcast.html').is_file(), 'Missing broadcast.html in native broadcast window'
    assert (web_dest / 'sync-config.js').is_file(), 'Missing sync-config.js in native broadcast window'
    file_cnt = sum(1 for p in out_dir.rglob('*') if p.is_file())
    print(f'[OK] 05-导播原画网页播出窗/{exe_name}: files={file_cnt}, exe={target_exe.stat().st_size:,}B')
    return {
        'exe': exe_name,
        'files': file_cnt,
        'exe_size': target_exe.stat().st_size,
    }


def sync_role_runtime_from_repo(role_dir: Path, auth_role: str, label: str):
    """Sync latest repo web/launcher/handbook assets into an extracted role dir while preserving its sync-config.js & channel."""
    app_dir = role_dir / '程序文件'
    if auth_role == 'director':
        names = bh.OBS + bh.PLAYER + bh.DRAW + ['玩家一启动.html', '玩家二启动.html', 'studio.html', 'control.html', 'console.css', 'console-ui.js', '使用说明.html', 'LICENSE']
    elif auth_role == 'obs':
        names = bh.OBS + [f for f in bh.DRAW if '_obs' in f or f == 'draw-sync.js'] + ['LICENSE']
    else:
        names = bh.PLAYER + ['玩家一启动.html' if auth_role == 'a' else '玩家二启动.html', 'LICENSE']
    root_images = [p.name for p in REPO.iterdir() if p.is_file() and p.suffix.lower() in ('.jpg', '.jpeg', '.png', '.gif', '.webp')]
    for name in set(names + root_images):
        if name == 'sync-config.js':
            continue
        src = REPO / name
        if src.is_file():
            (app_dir / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, app_dir / name)
    if auth_role == 'director' and (REPO / 'docs' / '比赛使用指南').is_dir():
        bh.copy_tree(REPO / 'docs' / '比赛使用指南', app_dir / 'docs' / '比赛使用指南')
    shutil.copy2(REPO / 'delivery' / 'handoff_launcher.py', app_dir / '启动本端.py')
    (app_dir / '本端入口.html').write_text(bh.entry(auth_role, label), encoding='utf-8')
    (role_dir / '双击打开-开始.html').write_text(bh.quick_start(label, auth_role), encoding='utf-8')
    doc_map = {r[3]: r[2] for r in bh.ROLES}
    doc_name = doc_map.get(auth_role)
    if doc_name and (REPO / 'delivery' / 'handbook' / doc_name).is_file():
        guide_html = bh.page(label + '使用说明', bh.markdown((REPO / 'delivery' / 'handbook' / doc_name).read_text(encoding='utf-8')))
        (role_dir / '先看这里.html').write_text(guide_html, encoding='utf-8')
        (app_dir / '本端说明.html').write_text(guide_html, encoding='utf-8')


def build_all(roles_root: Path, exe_root: Path, final_zip: Path, resedit_path: Path = None, electron_zip: Path = None, electron_dir: Path = None):
    launcher_src = REPO / 'packaging' / 'jiuyu-launcher'
    ico_path = REPO / 'packaging' / 'electron' / 'assets' / 'icon.ico'
    exe_root.mkdir(parents=True, exist_ok=True)
    default_channel = (roles_root / ROLE_SPECS[0][0] / '比赛频道.txt').read_text(encoding='utf-8-sig').strip()

    stub_report = {}
    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        for folder, label, auth_role, cache_role, win_title, exe_name in ROLE_SPECS:
            role_dir = roles_root / folder
            app_dir = role_dir / '程序文件'
            assert app_dir.is_dir(), f'Missing role app dir: {app_dir}'

            # 1. Sync updated repo runtime, launcher, handbooks & portal 本端入口.html (preserving role sync-config.js)
            sync_role_runtime_from_repo(role_dir, auth_role, label)

            # 2. Recompute build-info.js & 版本.txt
            binfo = write_build_info(app_dir, time.strftime('%Y%m%d'), VERSION)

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

            # 4. Cross-compile per-role Go SFX PE stub (+ optional icon & VersionInfo patch BEFORE appending ZIP)
            stub_file = td_path / f'stub_{cache_role}.exe'
            stub = compile_go_stub(launcher_src, stub_file, win_title, cache_role, VERSION)
            if resedit_path is not None and resedit_path.exists():
                patch_stub_icon(stub_file, ico_path, resedit_path, win_title, f'{win_title}（旧雨杯 S2 赛事正式版）', exe_name)
                stub = stub_file.read_bytes()
                assert stub[:2] == b'MZ', f'Invalid PE stub after icon patch for {cache_role}'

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

            # Verify PE64 stub integrity & exact ZIP overlay boundary
            import struct
            exe_bytes = exe_path.read_bytes()
            e_lfanew = struct.unpack_from('<I', exe_bytes, 0x3C)[0]
            assert exe_bytes[e_lfanew:e_lfanew + 4] == b'PE\x00\x00', f'Missing PE signature in {exe_name}'
            nsec = struct.unpack_from('<H', exe_bytes, e_lfanew + 6)[0]
            optsz = struct.unpack_from('<H', exe_bytes, e_lfanew + 20)[0]
            sec_off = e_lfanew + 24 + optsz
            pe_end = max(
                struct.unpack_from('<II', exe_bytes, sec_off + i * 40 + 16)[0]
                + struct.unpack_from('<II', exe_bytes, sec_off + i * 40 + 16)[1]
                for i in range(nsec)
            )
            assert pe_end == len(stub), f'PE section end ({pe_end}) != stub length ({len(stub)}) in {exe_name}'
            assert exe_bytes[pe_end:pe_end + 4] == b'PK\x03\x04', f'ZIP overlay missing at {pe_end} in {exe_name}'
            assert b'kernel32.dll' in exe_bytes[:pe_end].lower(), f'Missing KERNEL32.dll import table in {exe_name}'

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

    # 5b. Optionally build 05-导播原画网页播出窗/ bound to exact same channel & OBS keys
    native_dir_name = '05-导播原画网页播出窗'
    native_dir = exe_root / native_dir_name
    if (electron_dir is not None and electron_dir.is_dir()) or (electron_zip is not None and electron_zip.is_file()):
        obs_role_dir = roles_root / ROLE_SPECS[3][0]
        stub_report[native_dir_name] = build_native_broadcast_window(
            obs_role_dir, native_dir, electron_zip=electron_zip, resedit_path=resedit_path, electron_dir=electron_dir
        )
    elif native_dir.exists():
        shutil.rmtree(native_dir)

    # 6. Write updated Windows EXE README & top-level 选手头像 folder (CRLF + UTF-8 BOM for Windows Notepad)
    guide_file = exe_root / '00-导播工作台上手图解.html'
    has_guide = guide_file.is_file()
    if has_guide and '01-导播与组织者-旧雨杯.exe' in stub_report:
        import re as _re
        new_bid = stub_report['01-导播与组织者-旧雨杯.exe']['build_id']
        g_txt = guide_file.read_text(encoding='utf-8')
        g_next = _re.sub(r'构建\s+2026\d{4}-[0-9A-F]{6}', f'构建 {new_bid}', g_txt)
        if g_next != g_txt:
            guide_file.write_text(g_next, encoding='utf-8')
    readme_path = exe_root / '使用说明-Windows-EXE版.txt'
    has_native = native_dir.is_dir()
    tmpl = README_TEMPLATE if has_native else (README_4END_HEADER + README_BODY_SUFFIX)
    guide_prefix = '00 上手图解、' if has_guide else ''
    bundle_desc = f'{guide_prefix}01–04 四个 EXE、「05-导播原画网页播出窗」目录' if has_native else f'{guide_prefix}01–04 四个 EXE'
    readme_text = tmpl.format(version=VERSION, channel=default_channel, bundle_desc=bundle_desc)
    readme_path.write_bytes(readme_text.replace('\n', '\r\n').encode('utf-8-sig'))
    avatars_dir = exe_root / '选手头像'
    avatars_dir.mkdir(parents=True, exist_ok=True)
    avatars_tip = avatars_dir / '把选手头像图片放这里.txt'
    avatars_tip.write_bytes(AVATARS_PLACEHOLDER_TEXT.replace('\n', '\r\n').encode('utf-8-sig'))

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

            ordered_files = (['00-导播工作台上手图解.html'] if has_guide else []) + [spec[5] for spec in ROLE_SPECS] + ['使用说明-Windows-EXE版.txt']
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

            av_dir_info = zipfile.ZipInfo(_nfc(f'{root_folder}/选手头像/'), date_time=_dos_time(avatars_dir))
            av_dir_info.create_system = 0
            av_dir_info.external_attr = 0x10
            av_dir_info.compress_type = zipfile.ZIP_STORED
            av_dir_info.flag_bits |= 0x800
            zf.writestr(av_dir_info, b'')

            av_tip_info = zipfile.ZipInfo(_nfc(f'{root_folder}/选手头像/把选手头像图片放这里.txt'), date_time=_dos_time(avatars_tip))
            av_tip_info.create_system = 0
            av_tip_info.external_attr = 0x20
            av_tip_info.compress_type = zipfile.ZIP_DEFLATED
            av_tip_info.flag_bits |= 0x800
            zf.writestr(av_tip_info, avatars_tip.read_bytes())

            if native_dir.is_dir():
                nd_root = zipfile.ZipInfo(_nfc(f'{root_folder}/{native_dir_name}/'), date_time=_dos_time(native_dir))
                nd_root.create_system = 0
                nd_root.external_attr = 0x10
                nd_root.compress_type = zipfile.ZIP_STORED
                nd_root.flag_bits |= 0x800
                zf.writestr(nd_root, b'')
                for p in sorted(native_dir.rglob('*')):
                    if any(part in EXCLUDE_NAMES or part.startswith('._') for part in p.parts):
                        continue
                    rel_p = _nfc(f'{root_folder}/{native_dir_name}/{p.relative_to(native_dir).as_posix()}')
                    if p.is_dir():
                        di = zipfile.ZipInfo(rel_p + '/', date_time=_dos_time(p))
                        di.create_system = 0
                        di.external_attr = 0x10
                        di.compress_type = zipfile.ZIP_STORED
                        di.flag_bits |= 0x800
                        zf.writestr(di, b'')
                    elif p.is_file():
                        fi = zipfile.ZipInfo(rel_p, date_time=_dos_time(p))
                        fi.create_system = 0
                        fi.external_attr = 0x20
                        fi.compress_type = zipfile.ZIP_DEFLATED
                        fi.flag_bits |= 0x800
                        zf.writestr(fi, p.read_bytes())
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
    parser.add_argument('--resedit-path', type=Path, default=None, help='可选：resedit 模块目录，用于写入自定义图标与版本信息')
    parser.add_argument('--electron-zip', type=Path, default=None, help='可选：electron-v*-win32-x64.zip 路径，构建 05-导播原画网页播出窗')
    parser.add_argument('--electron-dir', type=Path, default=None, help='可选：已解压的 Electron Win64 运行目录，快速复用构建 05-导播原画网页播出窗')
    args = parser.parse_args()
    build_all(args.roles_root, args.exe_root, args.output_zip, resedit_path=args.resedit_path, electron_zip=args.electron_zip, electron_dir=args.electron_dir)
