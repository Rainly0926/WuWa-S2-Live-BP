"""Build a single all-in-one integrated delivery package (Director + Player A/B + OBS)
plus the standalone 16-player draw app ZIP, so organizers only distribute 2 files total."""
from pathlib import Path
import argparse
from datetime import datetime
import hashlib
import html
import json
import re
import secrets
import shutil
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED

if __name__ == '__main__':
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from delivery.build_handoff import (
    ROOT,
    DAY,
    VERSION,
    RELEASE_DATE,
    OBS,
    PLAYER,
    DRAW,
    EXCLUDE,
    copy_file,
    copy_tree,
    configure,
    download_windows_runtime,
    generate_keyset,
    markdown,
    page,
    scripts,
    validate_windows_runtime,
    write,
)
from delivery.make_build_info import write_build_info


def integrated_portal_html(channel: str) -> str:
    """Ice-blue / deep-night unified 4-role launcher portal (opened by 启动本端.py)."""
    safe_ch = html.escape(channel)
    return f'''<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>旧雨杯 S2 · 赛事系统（一键集成版）</title>
<style>
:root {{
  --bg-0: #06101c;
  --bg-1: #0b192b;
  --card: rgba(13, 28, 46, 0.88);
  --line: rgba(125, 211, 252, 0.22);
  --line-strong: rgba(125, 211, 252, 0.45);
  --ice: #7dd3fc;
  --ice-bright: #e0f2fe;
  --text: #f0f9ff;
  --muted: #94b4cc;
  --blue: #38bdf8;
  --red: #fb7185;
  --emerald: #34d399;
  --amber: #fbbf24;
}}
* {{ box-sizing: border-box; }}
html, body {{
  margin: 0;
  min-height: 100vh;
  background:
    radial-gradient(ellipse 900px 520px at 15% -10%, rgba(56, 189, 248, 0.18), transparent 62%),
    radial-gradient(ellipse 760px 480px at 90% 5%, rgba(14, 165, 233, 0.14), transparent 58%),
    linear-gradient(180deg, var(--bg-0), var(--bg-1));
  color: var(--text);
  font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}}
.wrap {{
  max-width: 1120px;
  margin: 0 auto;
  padding: 28px 24px 48px;
}}
.topbar {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 18px 22px;
  border-radius: 16px;
  background: var(--card);
  border: 1px solid var(--line);
  box-shadow: 0 18px 42px rgba(2, 8, 20, 0.42);
}}
.brand {{
  display: flex;
  align-items: center;
  gap: 14px;
}}
.brand img {{
  width: 44px;
  height: 44px;
  object-fit: contain;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.06);
  padding: 5px;
}}
.brand h1 {{
  margin: 0;
  font-size: 22px;
  font-weight: 800;
  letter-spacing: 0.6px;
  color: var(--ice-bright);
}}
.brand p {{
  margin: 2px 0 0;
  font-size: 13px;
  color: var(--muted);
}}
.badges {{
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}}
.pill {{
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--line);
  background: rgba(6, 16, 28, 0.72);
  color: var(--ice-bright);
}}
.pill code {{
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  color: var(--ice);
}}
.dot {{
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--emerald);
  box-shadow: 0 0 8px var(--emerald);
}}
.warn-banner {{
  margin-top: 16px;
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(251, 191, 36, 0.14);
  border: 1px solid rgba(251, 191, 36, 0.5);
  color: #fef3c7;
  font-weight: 600;
}}
.warn-banner[hidden] {{ display: none !important; }}
.lead {{
  margin: 18px 2px 16px;
  color: var(--muted);
  font-size: 14px;
}}
.lead strong {{ color: var(--ice-bright); }}
.grid {{
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}}
@media (max-width: 780px) {{
  .grid {{ grid-template-columns: 1fr; }}
}}
.role-card {{
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px 22px;
  border-radius: 16px;
  background: var(--card);
  border: 1px solid var(--line);
  transition: border-color 0.18s ease, transform 0.18s ease;
}}
.role-card:hover {{
  border-color: var(--line-strong);
  transform: translateY(-1px);
}}
.role-card.director {{ border-top: 3px solid var(--ice); }}
.role-card.obs {{ border-top: 3px solid var(--emerald); }}
.role-card.player-a {{ border-top: 3px solid var(--blue); }}
.role-card.player-b {{ border-top: 3px solid var(--red); }}
.role-head {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}}
.role-head h2 {{
  margin: 0;
  font-size: 19px;
  font-weight: 800;
  color: var(--text);
}}
.role-tag {{
  font-size: 12px;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(125, 211, 252, 0.12);
  color: var(--ice);
  white-space: nowrap;
}}
.role-card.obs .role-tag {{ background: rgba(52, 211, 153, 0.14); color: #6ee7b7; }}
.role-card.player-a .role-tag {{ background: rgba(56, 189, 248, 0.16); color: #7dd3fc; }}
.role-card.player-b .role-tag {{ background: rgba(251, 113, 133, 0.16); color: #fda4af; }}
.role-desc {{
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}}
.btn-row {{
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 4px;
}}
.btn {{
  display: inline-flex;
  flex-direction: column;
  justify-content: center;
  align-items: flex-start;
  gap: 2px;
  padding: 12px 14px;
  border-radius: 12px;
  text-decoration: none;
  border: 1px solid var(--line);
  background: rgba(15, 34, 56, 0.9);
  color: var(--text);
  font: inherit;
  cursor: pointer;
  text-align: left;
  transition: background 0.15s ease, border-color 0.15s ease;
}}
.btn:hover {{
  background: rgba(24, 54, 86, 0.96);
  border-color: var(--ice);
}}
.btn:disabled {{
  opacity: 0.45;
  cursor: not-allowed;
}}
.btn strong {{ font-size: 15px; font-weight: 700; color: var(--ice-bright); }}
.btn span {{ font-size: 12px; color: var(--muted); }}
.btn.primary {{
  background: linear-gradient(135deg, rgba(14, 165, 233, 0.34), rgba(56, 189, 248, 0.2));
  border-color: rgba(125, 211, 252, 0.55);
}}
.role-card.player-b .btn.primary {{
  background: linear-gradient(135deg, rgba(244, 63, 94, 0.32), rgba(251, 113, 133, 0.18));
  border-color: rgba(251, 113, 133, 0.55);
}}
.role-card.obs .btn.primary {{
  background: linear-gradient(135deg, rgba(16, 185, 129, 0.32), rgba(52, 211, 153, 0.16));
  border-color: rgba(52, 211, 153, 0.55);
}}
.url-box {{
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(4, 11, 20, 0.78);
  border: 1px solid rgba(125, 211, 252, 0.18);
  color: var(--ice);
  word-break: break-all;
}}
.copy-status {{
  min-height: 18px;
  font-size: 12px;
  color: var(--emerald);
  margin: 0;
}}
.sublinks {{
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  font-size: 13px;
}}
.sublinks a {{
  color: var(--ice);
  text-decoration: none;
}}
.sublinks a:hover {{ text-decoration: underline; }}
.footer-bar {{
  margin-top: 18px;
  padding: 14px 18px;
  border-radius: 14px;
  background: rgba(8, 20, 34, 0.78);
  border: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--muted);
}}
.footer-links {{
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
}}
.footer-links a {{
  color: var(--ice-bright);
  text-decoration: none;
  font-weight: 600;
}}
.footer-links a:hover {{ color: var(--ice); text-decoration: underline; }}
</style>
</head>
<body>
<div class="wrap">
  <header class="topbar">
    <div class="brand">
      <img src="images/guild-lananhuyu-white.png" alt="蓝桉互娱" onerror="this.style.display='none'">
      <div>
        <h1>旧雨杯 S2 · 赛事系统（一键集成版）</h1>
        <p>导播台 · BP 控台 · A/B 选手选角与投屏 · OBS 播出与转场 全部合一</p>
      </div>
    </div>
    <div class="badges">
      <span class="pill"><span class="dot" id="srv-dot"></span><span id="srv-state">本机服务运行中</span></span>
      <span class="pill">频道：<code id="channel">{safe_ch}</code></span>
    </div>
  </header>

  <div class="warn-banner" id="file-warn" hidden>
    ⚠️ 当前为离线双击网页模式：如需跨电脑联机同步、OBS 播出或解析直播间，请关闭此页并双击外层「双击启动-Windows.bat」（Mac 双击「双击启动-Mac.command」）。
  </div>

  <p class="lead">
    <strong>所有参赛人员都用这同一个文件夹</strong>——打开后按自己的身份点下面对应卡片即可（独立 16 强抽签主持另用 19KB 独立抽签包，也可以在下方直接打开内置抽签）。比赛期间请勿关闭黑色启动窗口。
  </p>

  <main class="grid">
    <section class="role-card director" aria-label="导播与组织者入口">
      <div class="role-head">
        <h2>🎬 我是导播 / 主办方</h2>
        <span class="role-tag">导播主控</span>
      </div>
      <p class="role-desc">一屏切换播出画面、管理选手头像库 / 解说 / 比分 / 手动晋级名单，并主持 4 禁 9 选或决胜局 BP。</p>
      <div class="btn-row">
        <a class="btn primary" data-target="studio.html" href="studio.html" target="_blank" rel="noopener">
          <strong>打开导播工作台</strong>
          <span>切场景 · 头像库 · 直播流 · 比分</span>
        </a>
        <a class="btn" data-target="control.html" href="control.html" target="_blank" rel="noopener">
          <strong>打开 BP 控台</strong>
          <span>4 禁 9 选 · 决胜局 · 超时随机</span>
        </a>
      </div>
      <div class="sublinks">
        <a data-target="draw.html" href="draw.html" target="_blank" rel="noopener">🎲 打开内置 16 强抽签</a>
        <a href="使用说明.html" target="_blank" rel="noopener">📖 导播与头像素材库指南</a>
      </div>
    </section>

    <section class="role-card obs" aria-label="OBS 直播播出源入口">
      <div class="role-head">
        <h2>📺 我是 OBS 推流</h2>
        <span class="role-tag">同机 / 独立电脑通用</span>
      </div>
      <p class="role-desc">在 OBS 添加「浏览器源」（宽 1920 × 高 1080），直接点下方按钮复制完整地址粘贴即可。</p>
      <div class="btn-row">
        <button class="btn primary" id="copy-obs-main" type="button">
          <strong>复制 OBS 播出地址</strong>
          <span>broadcast.html?output=1</span>
        </button>
        <button class="btn" id="copy-obs-stinger" type="button">
          <strong>复制 OBS 转场地址</strong>
          <span>1.0s 旧雨杯 × 蓝桉互娱</span>
        </button>
      </div>
      <div class="url-box" id="output-address">正在生成本机 OBS 地址…</div>
      <p class="copy-status" id="copy-status" role="status"></p>
      <div class="sublinks">
        <a data-target="broadcast.html" href="broadcast.html" target="_blank" rel="noopener">预览播出画面</a>
        <a data-target="转场.html" href="转场.html" target="_blank" rel="noopener">试看 1.0s 转场</a>
        <a data-target="draw_obs.html" href="draw_obs.html" target="_blank" rel="noopener">抽签 OBS 源</a>
      </div>
    </section>

    <section class="role-card player-a" aria-label="A方选手入口">
      <div class="role-head">
        <h2>🔵 我是 A 方选手（P1）</h2>
        <span class="role-tag">左侧 · 先禁</span>
      </div>
      <p class="role-desc">轮到自己时点选角色再点「锁定角色」，超时将由后台自动随机禁/选；需要投屏时点右侧按钮。</p>
      <div class="btn-row">
        <a class="btn primary" data-target="player.html?player=1" href="player.html?player=1" target="_blank" rel="noopener">
          <strong>打开 A 方 BP 选角页</strong>
          <span>已自动锁定 P1 位置</span>
        </a>
        <a class="btn" data-target="stream.html?side=1" href="stream.html?side=1" target="_blank" rel="noopener">
          <strong>打开 A 方游戏投屏</strong>
          <span>仅导播要求投屏时打开</span>
        </a>
      </div>
    </section>

    <section class="role-card player-b" aria-label="B方选手入口">
      <div class="role-head">
        <h2>🔴 我是 B 方选手（P2）</h2>
        <span class="role-tag">右侧 · 后禁</span>
      </div>
      <p class="role-desc">轮到自己时点选角色再点「锁定角色」，超时将由后台自动随机禁/选；需要投屏时点右侧按钮。</p>
      <div class="btn-row">
        <a class="btn primary" data-target="player.html?player=2" href="player.html?player=2" target="_blank" rel="noopener">
          <strong>打开 B 方 BP 选角页</strong>
          <span>已自动锁定 P2 位置</span>
        </a>
        <a class="btn" data-target="stream.html?side=2" href="stream.html?side=2" target="_blank" rel="noopener">
          <strong>打开 B 方游戏投屏</strong>
          <span>仅导播要求投屏时打开</span>
        </a>
      </div>
    </section>
  </main>

  <footer class="footer-bar">
    <span>提示：本包已内置免安装运行环境与安全同步密钥；若需更换比赛房间，修改外层 <code>比赛频道.txt</code> 后重启即可。</span>
    <div class="footer-links">
      <a href="本端说明.html" target="_blank" rel="noopener">完整使用说明</a>
      <a href="本端入口.html?local=1">切换本机彩排（不联网）</a>
    </div>
  </footer>
</div>

<script src="sync-config.js"></script>
<script>
(function() {{
  const q = new URLSearchParams(location.search);
  const local = q.get('local') === '1';
  const channel = window.SYNC_CHANNEL;
  const isFile = location.protocol === 'file:';

  document.getElementById('channel').textContent = local ? '本机彩排（不联网）' : (channel || '未设置');
  const srvState = document.getElementById('srv-state');
  const srvDot = document.getElementById('srv-dot');
  if (isFile) {{
    document.getElementById('file-warn').hidden = false;
    srvState.textContent = '离线文件打开（请用启动脚本）';
    srvDot.style.background = '#fbbf24';
    srvDot.style.boxShadow = '0 0 8px #fbbf24';
  }}

  document.querySelectorAll('[data-target]').forEach(a => {{
    a.href = window.SyncConfig.url(a.dataset.target);
  }});

  const outEl = document.getElementById('output-address');
  const statusEl = document.getElementById('copy-status');
  const btnMain = document.getElementById('copy-obs-main');
  const btnStinger = document.getElementById('copy-obs-stinger');

  if (isFile) {{
    outEl.textContent = '请先双击外层「双击启动-Windows.bat」（Mac 双击「双击启动-Mac.command」），再复制 http://127.0.0.1 地址给 OBS。';
    btnMain.disabled = true;
    btnStinger.disabled = true;
    return;
  }}

  const mainUrl = window.SyncConfig.url('broadcast.html?output=1');
  const stingerUrl = window.SyncConfig.url('transition.html?dynamic=1');
  outEl.textContent = mainUrl;

  async function copyUrl(url, label) {{
    outEl.textContent = url;
    try {{
      await navigator.clipboard.writeText(url);
      statusEl.textContent = '✓ 已复制「' + label + '」，直接粘贴到 OBS 浏览器源即可（宽 1920 × 高 1080）。';
    }} catch (_) {{
      statusEl.textContent = '请手动选中上方地址并按 Ctrl+C 复制。';
    }}
  }}
  btnMain.addEventListener('click', () => copyUrl(mainUrl, 'OBS 播出地址'));
  btnStinger.addEventListener('click', () => copyUrl(stingerUrl, 'OBS 转场地址'));
}})();
</script>
<script src="build-info.js"></script>
</body>
</html>
'''


INTEGRATED_GUIDE_MD = '''# 旧雨杯 S2 · 赛事系统（一键集成版）使用说明

## 总共只有 2 个文件，绝不发混

| 文件 | 发给谁 | 怎么用 |
| --- | --- | --- |
| **旧雨杯S2-赛事系统（一键集成版）.zip**（约 96 MB） | **所有人通用**（导播 / A 方选手 / B 方选手 / OBS 电脑） | 右键完整解压 → 双击 `双击启动-Windows.bat`（Mac 双击 `双击启动-Mac.command`）→ 在自动弹出的页面里点自己身份的卡片 |
| **旧雨杯S2-独立抽签应用.zip**（19 KB） | **抽签主持人**（如周语） | 解压后直接双击 `双击打开-抽签控制台.html`，无需安装任何环境；OBS 加 `抽签OBS播出页.html`（1920×1080）即可 |

> ⚠️ 务必先把 `.zip` **右键全部解压到文件夹**后再双击启动，不要在压缩包预览窗口里直接双击！比赛期间保持弹出的黑色窗口开启。

---

## 各角色点哪里（打开后 1 秒上手）

1. **导播 / 主办方**
   - 点「打开导播工作台」：切换场景、管理选手头像库（把图片放进 `程序文件/images/players/` 点刷新，或直接点「批量导入素材」多选，再点 `设A / 设B`）、设置 3 位解说、录入直播间链接与比分、逐行手动编辑晋级名单。
   - 点「打开 BP 控台」：首次联机点击顶部 **「成为 / 接管主导播」**；支持「常规 BP · 4 禁 9 选（26 步）」与「决胜局 · 左侧先选（允许镜像）」，禁/选倒计时归零自动随机执行。
2. **OBS 直播推流（导播同机或单独一台电脑都能用）**
   - 在启动首页直接点 **「复制 OBS 播出地址」**，粘贴到 OBS 浏览器源（宽 `1920` × 高 `1080`）。
   - 如需 OBS 场景切换独立转场，点 **「复制 OBS 转场地址」**（1.0 秒极简「旧雨杯 × 蓝桉互娱」，切点 500ms）。
3. **A 方选手（P1） / B 方选手（P2）**
   - A 方点「打开 A 方 BP 选角页」，B 方点「打开 B 方 BP 选角页」。
   - 轮到自己回合点选角色并点击「锁定角色」即可；需要投屏时点对应「游戏投屏」按钮。

## 更换比赛频道

如需开独立测试房间，用记事本打开外层 `比赛频道.txt` 改为任意 3–100 位英文/数字/下划线（全员保持一致），重新双击启动即可。
'''


def build_integrated(output_dir: Path, channel: str, overwrite: bool = False, windows_runtime: Path | None = None):
    output_dir = output_dir.expanduser().resolve()
    if output_dir.is_relative_to(ROOT.resolve()):
        raise ValueError('输出目录必须在工程源码之外')
    if output_dir.exists() and not overwrite:
        raise FileExistsError('输出目录已存在：' + str(output_dir))

    runtime = ROOT / 'delivery/windows-runtime' if windows_runtime is None else windows_runtime.expanduser().resolve()
    if windows_runtime is not None or runtime.exists():
        validate_windows_runtime(runtime)
        return _build_integrated_with_runtime(output_dir, channel, overwrite, runtime)

    with TemporaryDirectory(prefix='jiuyu-integrated-rt-') as temp:
        rt = Path(temp)
        download_windows_runtime(rt)
        validate_windows_runtime(rt)
        return _build_integrated_with_runtime(output_dir, channel, overwrite, rt)


def _build_integrated_with_runtime(output_dir: Path, channel: str, overwrite: bool, runtime: Path):
    keyset = generate_keyset()
    if overwrite and output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    app = output_dir / '程序文件'
    app.mkdir(parents=True, exist_ok=True)

    root_images = [p.name for p in ROOT.iterdir() if p.suffix.lower() in ('.jpg', '.jpeg', '.png', '.gif', '.webp')]
    names = OBS + PLAYER + DRAW + [
        '玩家一启动.html', '玩家二启动.html',
        'studio.html', 'control.html',
        'console.css', 'console-ui.js',
        '使用说明.html', 'LICENSE',
    ]
    for name in set(names + root_images):
        copy_file(ROOT / name, app / name)

    copy_tree(ROOT / 'images', app / 'images')
    copy_tree(ROOT / 'media', app / 'media')
    copy_tree(ROOT / 'vendor', app / 'vendor')
    copy_tree(ROOT / 'docs/比赛使用指南', app / 'docs/比赛使用指南')
    copy_tree(runtime, app / 'runtime')
    write(app / 'runtime/python313._pth', 'python313.zip\n.\nLib/site-packages\n..\n../..\n')

    # Unified integrated package uses the full-capability 'director' keyset so
    # director, OBS, Player A (?player=1), and Player B (?player=2) all work from 1 package.
    configure(app, channel, 'director', keyset)

    portal = integrated_portal_html(channel)
    write(app / '本端入口.html', portal)

    guide_html = page('旧雨杯 S2 · 一键集成版使用说明', markdown(INTEGRATED_GUIDE_MD))
    write(output_dir / '使用说明.html', guide_html)
    write(app / '本端说明.html', guide_html)
    write(output_dir / '比赛频道.txt', channel + '\n')
    write(app / '交付资料/版本.txt', f'{VERSION}\n形态：一键集成版（导播 + A/B 选手 + OBS 合一）\n比赛频道：{channel}\n')

    copy_file(ROOT / 'delivery/handoff_launcher.py', app / '启动本端.py')
    mac, bat = scripts(True)
    write(output_dir / '双击启动-Mac.command', mac)
    (output_dir / '双击启动-Mac.command').chmod(0o755)
    (output_dir / '双击启动-Windows.bat').write_bytes(bat.encode('utf-8'))

    write_build_info(app, datetime.now().strftime('%Y%m%d'), VERSION)

    files = {
        str(p.relative_to(output_dir)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(output_dir.rglob('*'))
        if p.is_file() and p.name != '文件校验.json' and not set(p.relative_to(output_dir).parts) & EXCLUDE
    }
    write(
        app / '交付资料/文件校验.json',
        json.dumps({'version': VERSION, 'edition': 'integrated', 'channel': channel, 'files': files}, ensure_ascii=False, indent=2) + '\n',
    )
    total_bytes = sum((output_dir / rel).stat().st_size for rel in files)
    return {'folder': output_dir.name, 'files': len(files), 'bytes': total_bytes, 'channel': channel}


def build_standalone_draw_folder(dest: Path):
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True, exist_ok=True)
    copy_file(ROOT / 'draw.html', dest / '双击打开-抽签控制台.html')
    copy_file(ROOT / 'draw_obs.html', dest / '抽签OBS播出页.html')
    copy_file(ROOT / 'draw-sync.js', dest / 'draw-sync.js')
    # Ensure draw.html's link to draw_obs.html points to 抽签OBS播出页.html in standalone mode
    ctrl = (dest / '双击打开-抽签控制台.html').read_text(encoding='utf-8')
    ctrl = ctrl.replace("'draw_obs.html'", "'抽签OBS播出页.html'").replace('"draw_obs.html"', '"抽签OBS播出页.html"')
    (dest / '双击打开-抽签控制台.html').write_text(ctrl, encoding='utf-8')
    write(
        dest / '使用说明.txt',
        '旧雨杯 S2 · 独立 16 强抽签应用（免安装，双击即用）\n'
        '==================================================\n'
        '1. 双击「双击打开-抽签控制台.html」打开抽签界面（左侧抽签池 + 右侧 8 组对阵）。\n'
        '2. 点击右上角「打开 OBS 播出页」，或直接在 OBS 添加浏览器源指向「抽签OBS播出页.html」（1920×1080）。\n'
        '3. 操作说明：支持随机抽签、双击/拖拽落位、拖拽互换、点选两格互换、↑/↓ 上下顺延、× 退回抽签池，不做程序回避限制。\n',
    )


def zip_folder(src_folder: Path, zip_path: Path, arc_prefix: str):
    tmp = zip_path.with_suffix(zip_path.suffix + '.tmp')
    with ZipFile(tmp, 'w', compression=ZIP_DEFLATED, compresslevel=6) as zf:
        for p in sorted(src_folder.rglob('*')):
            if not p.is_file():
                continue
            if p.name in ('.DS_Store', 'Thumbs.db') or '__pycache__' in p.parts:
                continue
            rel = p.relative_to(src_folder)
            zf.write(p, Path(arc_prefix) / rel if arc_prefix else rel)
    tmp.replace(zip_path)
    with ZipFile(zip_path) as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f'ZIP CRC failed at {bad}')
    return zip_path.stat().st_size


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='构建旧雨杯 S2 一键集成版 + 独立抽签应用（共 2 个直发包）')
    parser.add_argument('--output-dir', type=Path, required=True, help='输出目录（将生成 2 个 ZIP 与简明说明）')
    parser.add_argument('--channel', default='jiuyu_' + DAY + '_' + secrets.token_hex(6))
    parser.add_argument('--windows-runtime', type=Path, help='复用本地已准备的 Windows x64 运行库目录')
    args = parser.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9_-]{3,100}', args.channel):
        parser.error('频道仅能使用 3 至 100 位英文、数字、下划线或短横线')

    out_dir = args.output_dir.expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='jiuyu-integrated-stage-') as stage_str:
        stage = Path(stage_str)
        main_folder = stage / '旧雨杯S2-赛事系统'
        summary = build_integrated(main_folder, args.channel, overwrite=True, windows_runtime=args.windows_runtime)
        main_zip = out_dir / '旧雨杯S2-赛事系统（一键集成版）.zip'
        main_zip_bytes = zip_folder(main_folder, main_zip, '旧雨杯S2-赛事系统')

        draw_folder = stage / '旧雨杯S2-独立抽签应用'
        build_standalone_draw_folder(draw_folder)
        draw_zip = out_dir / '旧雨杯S2-独立抽签应用.zip'
        draw_zip_bytes = zip_folder(draw_folder, draw_zip, '旧雨杯S2-独立抽签应用')

    write(
        out_dir / '使用说明-就这2个包.txt',
        '旧雨杯 S2 最终直发（总共就 2 个包，不拆分、不发混）\n'
        '====================================================\n'
        f'默认联机频道：{args.channel}\n\n'
        '1. 旧雨杯S2-赛事系统（一键集成版）.zip（约 96 MB）\n'
        '   -> 所有人通用（导播、A 方选手、B 方选手、OBS 电脑都用这同一个包！）\n'
        '   -> 右键完整解压后，Windows 双击「双击启动-Windows.bat」（Mac 双击「双击启动-Mac.command」）。\n'
        '   -> 浏览器自动打开首页，直接按身份点对应大按钮：导播工作台 / BP 控台 / OBS 一键复制地址 / A 方选手 / B 方选手。\n\n'
        '2. 旧雨杯S2-独立抽签应用.zip（约 19 KB）\n'
        '   -> 单独给抽签主持人（如周语），解压直接双击「双击打开-抽签控制台.html」就能抽签和自由上下调位。\n',
    )
    print(json.dumps({
        'channel': args.channel,
        'main_summary': summary,
        'main_zip': {'path': str(main_zip), 'bytes': main_zip_bytes},
        'draw_zip': {'path': str(draw_zip), 'bytes': draw_zip_bytes},
    }, ensure_ascii=False, indent=2))
