"""Build loose-file, role-specific client delivery from this source copy."""
from pathlib import Path
import argparse
import hashlib
import html
from io import BytesIO
import json
import re
import secrets
import shutil
import subprocess
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile
from datetime import datetime

if __name__ == '__main__':
    from make_build_info import write_build_info
else:
    from delivery.make_build_info import write_build_info

ROOT = Path(__file__).resolve().parents[1]
DAY = '20261208'
VERSION = '2026.12.08-wuwa63'
RELEASE_DATE = '2026-12-08'
STYLE = '''*{box-sizing:border-box}body{margin:0;background:#f2f4ef;color:#20372e;font:16px/1.8 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}header{padding:22px max(24px,calc((100% - 1000px)/2));background:#152c24;color:#eaf1e4}header small{letter-spacing:2px;color:#adbfac}main{max-width:1000px;margin:auto;padding:36px 30px 70px;background:white;min-height:80vh}h1{font-size:32px;line-height:1.4;margin:0 0 22px}h2{font-size:22px;margin:38px 0 16px;padding-top:18px;border-top:1px solid #dce4d9}h3{font-size:18px;margin-top:28px}p{margin:14px 0}a{color:#235d40;text-underline-offset:4px;overflow-wrap:anywhere}li{margin:9px 0}table{width:100%;border-collapse:collapse;margin:24px 0}td,th{padding:13px;border:1px solid #dce4d9;text-align:left;vertical-align:top;font-size:14px}th{background:#edf2e9}code,pre{font:13px/1.7 ui-monospace,SFMono-Regular,Consolas,monospace;background:#f0f4ed;overflow-wrap:anywhere}code{padding:3px 5px}pre{padding:18px;white-space:pre-wrap}blockquote,.notice{margin:24px 0;padding:14px 20px;background:#edf3e7;border-left:3px solid #8ca778}.actions{display:grid;grid-template-columns:1fr 1fr;gap:15px;margin:28px 0}.actions a{padding:20px;border:1px solid #cfdccd;text-decoration:none}.actions a:hover{background:#eef4e9}.actions strong{display:block;font-size:20px}.actions span{display:block;font-size:14px;color:#647267}.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}footer{font-size:13px;color:#68776b;border-top:1px solid #dce4d9;margin-top:38px;padding-top:18px}.scroll{overflow:auto}button{background:#d9e7ce;color:#20372e;border:0;padding:12px 18px;font:inherit;cursor:pointer;min-height:44px}.status{min-height:1.8em;color:#537149}@media(max-width:650px){main{padding:26px 18px}h1{font-size:26px}.actions{grid-template-columns:1fr}td,th{padding:9px}table{min-width:560px}}@media print{header{background:white;color:#20372e}main{max-width:none;padding:15px}.actions,button{display:none}h2,h3{break-after:avoid}tr{break-inside:avoid}}'''
ROLES = [
    ('01-给导播与组织者', '后台操作员（导播）', '01-导播须知.md', 'director'),
    ('02-给A方选手', 'A 方选手 · P1', '02-A方选手须知.md', 'a'),
    ('03-给B方选手', 'B 方选手 · P2', '03-B方选手须知.md', 'b'),
    ('04-可选-OBS单独电脑', 'OBS 单独电脑（可选）', '04-OBS人员须知.md', 'obs'),
]
OBS = ['broadcast.html','obs.html','transition.html','转场.html','旧雨杯转场使用说明.md','broadcast.css','theme-wuwa-deep.css','obs-clean.css','obs-arena.css','obs-raincourt.css','characters-data.js','fast-tick.js','mqtt.min.js','sync-security.js','bp-authority.js','sync-config.js','bp-live-layout.js','character-media.js','character-reveal.js','broadcast-runtime.js','broadcast-model.js','bp-arena.js','bp-rules.js','broadcast-sfx.js','live_server.py','requirements-live.txt']
PLAYER = ['player.html','stream.html','characters-data.js','bp-rules.js','fast-tick.js','mqtt.min.js','sync-security.js','bp-authority.js','sync-config.js','theme-wuwa-deep.css','stream-signaling.js','live_server.py']
DRAW = ['draw.html','draw_obs.html','draw_A.html','draw_B.html','draw_A_obs.html','draw_B_obs.html','draw-sync.js']
EXCLUDE = {'.runtime-live','__pycache__','.DS_Store','.impeccable','.git','.pytest_cache'}
WINDOWS_RUNTIME_ARCHIVES = (
    (
        'https://www.python.org/ftp/python/3.13.17/python-3.13.17-embed-amd64.zip',
        '9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38',
        '.',
    ),
    (
        'https://files.pythonhosted.org/packages/b7/75/ae700ddc7e0b1095fd06cf7e251627dcf4cafcaff460cce92cdc08023b13/yt_dlp-2026.10.21-py3-none-any.whl',
        '94a3a3e2c423129d0bbd2f1be000c4171fa1226c29e251c84aff868f2851c247',
        'Lib/site-packages',
    ),
)


def download_windows_runtime(runtime):
    for url, expected_sha256, target in WINDOWS_RUNTIME_ARCHIVES:
        with urlopen(url, timeout=60) as response:
            archive = response.read(20 * 1024 * 1024)
        if hashlib.sha256(archive).hexdigest() != expected_sha256:
            raise ValueError('Windows 运行组件 SHA-256 不匹配：' + url.rsplit('/', 1)[-1])
        with ZipFile(BytesIO(archive)) as bundle:
            bundle.extractall(runtime / target)


def validate_windows_runtime(runtime):
    required = ('python.exe', 'python313.zip', 'Lib/site-packages/yt_dlp/__main__.py')
    for relative in required:
        if not (runtime / relative).is_file():
            raise FileNotFoundError('Windows 运行库缺少文件：' + str(runtime / relative))

def inline(text):
    text=html.escape(text)
    text=re.sub(r'`([^`]+)`',r'<code>\1</code>',text)
    text=re.sub(r'\*\*([^*]+)\*\*',r'<strong>\1</strong>',text)
    return re.sub(r'\[([^\]]+)\]\(([^)]+)\)', lambda m:'<a href="'+html.escape(html.unescape(m[2]),quote=True)+'">'+m[1]+'</a>',text)

def markdown(text):
    lines=text.splitlines();out=[];i=0;kind=None
    def close():
        nonlocal kind
        if kind:out.append('</'+kind+'>');kind=None
    while i<len(lines):
        line=lines[i].strip()
        if line.startswith('```'):
            close();i+=1;code=[]
            while i<len(lines) and not lines[i].strip().startswith('```'):code.append(lines[i]);i+=1
            out.append('<pre>'+html.escape('\n'.join(code))+'</pre>')
        elif line.startswith('|') and i+1<len(lines) and re.match(r'^\s*\|[\s:|\-]+\|\s*$',lines[i+1]):
            close();headers=line.strip('|').split('|');out.append('<div class="scroll"><table><thead><tr>'+''.join('<th>'+inline(v.strip())+'</th>' for v in headers)+'</tr></thead><tbody>');i+=2
            while i<len(lines) and lines[i].strip().startswith('|'):
                out.append('<tr>'+''.join('<td>'+inline(v.strip())+'</td>' for v in lines[i].strip().strip('|').split('|'))+'</tr>');i+=1
            out.append('</tbody></table></div>');continue
        elif re.match(r'^#{1,4}\s',line):
            close();level=len(line)-len(line.lstrip('#'));out.append(f'<h{level}>'+inline(line[level:].strip())+f'</h{level}>')
        elif re.match(r'^(?:[-*]\s|\d+\.\s)',line):
            new='ol' if re.match(r'^\d+\.',line) else 'ul'
            if new!=kind:close();kind=new;out.append('<'+new+'>')
            out.append('<li>'+inline(re.sub(r'^(?:[-*]\s|\d+\.\s)','',line))+'</li>')
        elif line.startswith('> '):close();out.append('<blockquote>'+inline(line[2:])+'</blockquote>')
        elif line:close();out.append('<p>'+inline(line)+'</p>')
        else:close()
        i+=1
    close();return '\n'.join(out)

def page(title,body,script=''):
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+html.escape(title)+' · 旧雨杯第二季S2</title><style>'+STYLE+'</style><header><small>JIUYU CUP · '+VERSION+'</small><div>旧雨杯第二季S2 · 分角色交接</div></header><main>'+body+'<footer>请完整保留本目录。分发版本：'+VERSION+' · '+RELEASE_DATE+'</footer></main>'+script+'</html>'

def write(path,content):
    path.parent.mkdir(parents=True,exist_ok=True);path.write_text(content,encoding='utf-8')

def copy_file(src,dest):
    dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(src,dest)

def copy_tree(src,dest):
    shutil.copytree(src,dest,ignore=shutil.ignore_patterns(*EXCLUDE),dirs_exist_ok=True)

def configure(app,channel,role,keyset):
    if role not in ('director','a','b','obs'):raise ValueError('Unknown role')
    path=app/'sync-config.js';text=path.read_text(encoding="utf-8")
    text,n=re.subn(r"(?m)^window\.SYNC_CHANNEL\s*=\s*['\"][^'\"]*['\"];",'window.SYNC_CHANNEL = '+json.dumps(channel)+';',text)
    if n!=1:raise ValueError('Expected one channel configuration')
    text=re.sub(r'\n// BEGIN ROLE AUTH[\s\S]*?// END ROLE AUTH\n?', '\n', text)
    auth={'version':1,'role':role,'readKey':keyset['readKey'],
          'publicKeys':{name:item['publicKey'] for name,item in keyset['roles'].items()},
          'privateKey':keyset['roles'][role]['privateKey']}
    text+='\n// BEGIN ROLE AUTH\nwindow.SYNC_AUTH = '+json.dumps(auth,ensure_ascii=False,separators=(',',':'))+';\n// END ROLE AUTH\n'
    path.write_text(text,encoding="utf-8")


def generate_keyset():
    node=shutil.which('node')
    if not node:raise RuntimeError('开发打包需要 Node.js 20+；Windows 角色运行无需 Node。')
    result=subprocess.run([node,str(ROOT/'delivery/generate_sync_keys.cjs')],check=True,capture_output=True,text=True)
    keys=json.loads(result.stdout)
    if keys.get('version')!=1 or not keys.get('readKey') or set(keys.get('roles',{}))!={'director','a','b','obs'}:
        raise ValueError('Invalid signing keyset')
    return keys

def entry(role,label):
    if role=='director':
        links=[('control.html','1. 选手与 BP 控台（独立窗口）','点此打开 BP 主控页并点击「成为主导播」，保持开启即可后台秒级确认','jiuyu-bp'),('studio.html','2. 导播工作台（独立窗口）','点此在另一标签页切画面、头像、解说与比分，随时操作不中断 BP','jiuyu-studio'),('draw.html','16 强正赛抽签控制','左侧抽签池 + 右侧 8 组对阵，支持拖拽/点选互换/上下顺延','jiuyu-draw'),('draw_obs.html','16 强抽签 OBS 播出页','1920×1080 抽签实时播出画面','jiuyu-draw-obs'),('transition.html?dynamic=1','OBS 动态选角转场','1920×1080 透明转场源，自动读取双方前 3 名已选角色','jiuyu-transition'),('转场.html','转场动画预览与检查','浏览器内试看 1.0 秒快节奏品牌转场动效与中点切屏时机','jiuyu-transition-preview')]
        note='BP 控台与导播工作台现已自动分窗口打开，后台已解除浏览器限速（切去导播台切画面/比分时 BP 照常秒级确认，不会中断）。'
    elif role in ('a','b'):
        is_a=role=='a';identity='玩家一启动.html' if is_a else '玩家二启动.html'
        links=[(identity,'打开我的 BP 选角页','已安排为 '+('A 方 / P1' if is_a else 'B 方 / P2'),'_blank'),('stream.html','提供游戏画面','已锁定为 '+('P1' if is_a else 'P2')+' 身份；仅在导播要求投屏时打开','_blank')]
        note='先与导播核对姓名、对手和回合。轮到自己时点击角色，禁用回合点红按钮「禁用」、选角回合点蓝按钮「确认」。投屏页已随角色包自动锁定身份。'
    else:
        links=[('broadcast.html?output=1','预览纯净播出','OBS 接收投屏时，请关闭 Chrome 中的节目预览','jiuyu-output'),('broadcast.html','普通大屏预览','显示全屏放大按钮；仍然是一个投屏接收页','jiuyu-output'),('draw_obs.html','16 强抽签 OBS 播出页','独立 1920×1080 抽签浏览器源，实时同步调位结果','jiuyu-draw-obs'),('draw_A_obs.html','旧版 8 强抽签播出','兼容历史 8 强抽签源',''),('transition.html?dynamic=1','OBS 动态选角转场','1920×1080 透明转场源，自动读取双方前 3 名已选角色','jiuyu-transition'),('转场.html','转场动画预览与检查','浏览器内试看 1.0 秒快节奏品牌转场动效与中点切屏时机','jiuyu-transition-preview')]
        note='正式 OBS 浏览器源使用下方完整地址，宽 1920、高 1080。投屏模式只留一个接收页；用 OBS 接收时关闭其他节目预览。'
    cards='<div class="actions">'+''.join('<a data-target="'+html.escape(target,quote=True)+'" href="'+html.escape(target,quote=True)+'"'+(f' target="{win_target}" rel="noopener"' if win_target else '')+'><strong>'+title+'</strong><span>'+desc+'</span></a>' for target,title,desc,win_target in links)+'</div>'
    output='<h2>复制给 OBS 的播出地址</h2><pre id="output-address"></pre><button id="copy-output" type="button">复制播出地址</button><p class="status" id="copy-status" role="status"></p><p class="notice" style="margin-top:12px">★ <strong>OBS 音频设置要点</strong>：分辨率设为 <strong>1920×1080</strong>；按现场混音方案选择【<strong>通过 OBS 控制音频</strong>】，核对推流音轨；需要本机监听时再启用监听，并录制回放检查声音和回声。</p>' if role in ('obs','director') else ''
    script='''<script src="sync-config.js"></script><script>
(function(){const q=new URLSearchParams(location.search),local=q.get('local')==='1',channel=window.SYNC_CHANNEL,isFile=location.protocol==='file:';document.getElementById('channel').textContent=local?'本机彩排（不连接远程）':channel||'未设置';document.querySelectorAll('[data-target]').forEach(a=>{a.href=window.SyncConfig.url(a.dataset.target)});const out=document.getElementById('output-address');if(out){const u=new URL(window.SyncConfig.url('broadcast.html'));u.searchParams.set('output','1');if(isFile){out.textContent='请先双击对应角色的「.exe」或「启动-Windows.bat」/「启动-Mac.command」启动本机服务后，再复制 http://127.0.0.1 地址给 OBS（切勿粘贴 file:// 地址）。';const btn=document.getElementById('copy-output');if(btn)btn.disabled=true;return;}out.textContent=u.href;document.getElementById('copy-output').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(u.href);document.getElementById('copy-status').textContent='已复制，可粘贴到 OBS 浏览器源。'}catch(e){document.getElementById('copy-status').textContent='请手动选中上方完整地址并复制。'}})}})();</script><script src="build-info.js"></script>'''
    return page(label,'<h1>'+label+'</h1><p>比赛频道：<strong class="mono" id="channel">正在读取</strong></p>'+cards+'<p class="notice">'+note+'</p>'+output+'<h2>本端使用说明</h2><p><a href="本端说明.html">查看操作步骤与常见问题</a></p><p>比赛期间保持启动终端运行。地址中的 127.0.0.1 指向当前电脑，其他人请启动自己收到的目录。</p>',script)

def quick_start(label, role):
    leads = {
        'director': '后台导播与组织者入口：包含「选手与 BP」「导播工作台」「抽签控制」及同机 OBS 播出地址。',
        'a': 'A 方选手（P1）入口：用于打开 BP 选角页和投屏页。',
        'b': 'B 方选手（P2）入口：用于打开 BP 选角页和投屏页。',
        'obs': 'OBS 单独电脑入口：用于预览播出画面、复制 OBS 浏览器源地址与抽签播出源。',
    }
    body = (
        f'<h1>旧雨杯 · {html.escape(label)}</h1>'
        f'<p>{html.escape(leads.get(role, ""))}</p>'
        '<div class="actions">'
        '<a href="程序文件/本端入口.html?local=1"><strong>离线预览 / 本机测试</strong>'
        '<span>仅在本机离线看界面与彩排（已自动加 ?local=1，不会连入正式赛频道）</span></a>'
        '<a href="先看这里.html"><strong>查看「先看这里」说明</strong>'
        '<span>第一次使用必读：包含启动步骤、跨电脑同步说明与比赛常见故障处理</span></a>'
        '</div>'
        '<p class="notice"><strong>正式比赛说明：</strong>如需联机同步、OBS 播出或解析直播间画面，Windows 请直接双击本角色的独立 <code>.exe</code>（或文件夹版 <code>启动-Windows.bat</code>），Mac 请双击 <code>启动-Mac.command</code>，并保持弹出的服务窗口开启。</p>'
    )
    return page(f'{label} · 快速开始', body)

def scripts(needs_media):
    mac='''#!/bin/zsh
cd "${0:A:h}" || exit 1
RUNPY=''
for candidate in python3 python3.13 python3.12 python3.11 python3.10 \\
  /opt/homebrew/bin/python3 /opt/homebrew/bin/python3.13 /opt/homebrew/bin/python3.12 /opt/homebrew/bin/python3.11 /opt/homebrew/bin/python3.10 \\
  /usr/local/bin/python3 /usr/local/bin/python3.13 /usr/local/bin/python3.12 /usr/local/bin/python3.11 /usr/local/bin/python3.10; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)' >/dev/null 2>&1; then
    RUNPY="$candidate"
    break
  fi
done
if [[ -z "$RUNPY" ]]; then
  print '请先安装 Python 3.10 或以上版本，再重新双击本文件。'
  read '?按回车退出'; exit 1
fi
'''
    bat = """@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONUTF8=1"
if not exist "%~dp0程序文件\\runtime\\python.exe" goto missing
"%~dp0程序文件\\runtime\\python.exe" -X utf8 "%~dp0程序文件\\启动本端.py"
if errorlevel 1 goto launch_error
exit /b 0
:missing
echo 缺少运行组件，请完整复制整个角色文件夹，勿单独发送网页或启动文件。
echo 【提示】请勿在压缩包(.zip)内直接双击！请先将压缩包完整【解压】到文件夹后再双击启动。
pause
exit /b 1
:launch_error
echo 启动未完成，请保留上方提示并联系组织者。
pause
exit /b 1
"""
    if needs_media:
        mac+='''if [[ ! -x .runtime-live/bin/python3 ]]; then
  "$RUNPY" -m venv .runtime-live || { print '创建运行环境失败。'; read '?按回车退出'; exit 1; }
fi
RUNPY=.runtime-live/bin/python3
if ! "$RUNPY" -c 'import importlib.metadata as m; assert m.version("yt-dlp")=="2026.10.21"' >/dev/null 2>&1; then
  print '首次启动安装直播解析依赖，请保持联网。'
  "$RUNPY" -m pip install --disable-pip-version-check -r 程序文件/requirements-live.txt || { print '依赖安装失败，请检查网络后重新启动。'; read '?按回车退出'; exit 1; }
fi
'''
    mac+='''"$RUNPY" 程序文件/启动本端.py
result=$?
if (( result != 0 )); then print '启动未完成，请保留上方错误信息交给组织者。'; read '?按回车退出'; fi
exit $result
'''
    return mac,bat.replace('\n','\r\n')

def manifest(folder):
    files={str(p.relative_to(folder)):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(folder.rglob('*')) if p.is_file() and p.name not in ('文件校验.json','整体校验.json') and not set(p.relative_to(folder).parts)&EXCLUDE}
    if (folder/'程序文件').is_dir(): target=folder/'程序文件/交付资料/文件校验.json'
    elif (folder/'工程源码').is_dir(): target=folder/'交付资料/文件校验.json'
    else: target=folder/'05-源码与验收_千狐留存/交付资料/整体校验.json'
    write(target,json.dumps({'version':VERSION,'files':files},ensure_ascii=False,indent=2)+'\n')
    return len(files),sum((folder/name).stat().st_size for name in files)

def build(dest,channel,overwrite=False,windows_runtime=None):
    dest=dest.expanduser().resolve()
    if dest.is_relative_to(ROOT.resolve()):raise ValueError('输出目录必须在工程源码之外，避免递归复制')
    if dest.exists() and not overwrite:raise FileExistsError('输出目录已存在；请指定新目录，避免覆盖已分发文件：'+str(dest))
    handbook=ROOT/'delivery/handbook'
    required=['00-甲方交付与分发说明.md','05-上线前确认.md']+[r[2] for r in ROLES]
    for name in required:
        if not (handbook/name).is_file():raise FileNotFoundError(handbook/name)
    if not (ROOT/'delivery/handoff_launcher.py').is_file():raise FileNotFoundError('缺少分角色启动器')
    runtime = ROOT/'delivery/windows-runtime' if windows_runtime is None else windows_runtime.expanduser().resolve()
    if windows_runtime is not None or runtime.exists():
        validate_windows_runtime(runtime)
        return build_with_runtime(dest,channel,overwrite,handbook,runtime)
    with TemporaryDirectory(prefix='jiuyu-windows-runtime-') as temp:
        runtime = Path(temp)
        download_windows_runtime(runtime)
        validate_windows_runtime(runtime)
        return build_with_runtime(dest,channel,overwrite,handbook,runtime)


def build_with_runtime(dest,channel,overwrite,handbook,runtime):
    keyset=generate_keyset()  # Once per release; keep private keys only in their own role configs.
    dest.mkdir(parents=True,exist_ok=True)
    summary=[]
    root_images=[p.name for p in ROOT.iterdir() if p.suffix.lower() in ('.jpg','.jpeg','.png','.gif','.webp')]
    for dirname,label,doc,role in ROLES:
        base=dest/dirname
        if overwrite and base.exists():
            shutil.rmtree(base)
        app=base/'程序文件';app.mkdir(parents=True,exist_ok=True)
        if role=='director':
            names=OBS+PLAYER+DRAW+['玩家一启动.html','玩家二启动.html','studio.html','control.html','console.css','console-ui.js','使用说明.html','LICENSE']
        elif role=='obs':names=OBS+[f for f in DRAW if '_obs' in f or f=='draw-sync.js']+['LICENSE']
        else:names=PLAYER+['玩家一启动.html' if role=='a' else '玩家二启动.html','LICENSE']
        for name in set(names+root_images):copy_file(ROOT/name,app/name)
        copy_tree(ROOT/'images',app/'images')
        copy_tree(runtime,app/'runtime')
        write(app/'runtime/python313._pth','python313.zip\n.\nLib/site-packages\n..\n../..\n')
        if role in ('director','obs'):
            copy_tree(ROOT/'media',app/'media');copy_tree(ROOT/'vendor',app/'vendor')
        if role=='director':copy_tree(ROOT/'docs/比赛使用指南',app/'docs/比赛使用指南')
        configure(app,channel,role,keyset)
        write(app/'本端入口.html',entry(role,label))
        write(base/'双击打开-开始.html',quick_start(label,role))
        guide=page(label+'使用说明',markdown((handbook/doc).read_text(encoding="utf-8")))
        write(base/'先看这里.html',guide);write(app/'本端说明.html',guide)
        write(base/'比赛频道.txt',channel+'\n')
        write(app/'交付资料/版本.txt',VERSION+'\n角色：'+label+'\n比赛频道：'+channel+'\n')
        copy_file(ROOT/'delivery/handoff_launcher.py',app/'启动本端.py')
        mac,bat=scripts(role in ('director','obs'))
        write(base/'启动-Mac.command',mac);(base/'启动-Mac.command').chmod(0o755)
        (base/'启动-Windows.bat').write_bytes(bat.encode('utf-8'))
        write(app/'交付资料/不要拆散文件.txt','把本文件夹整份发给对应人员。先读“先看这里.html”，再双击自己系统的启动文件。\n不要单独发送程序文件里的网页或脚本。比赛期间保持启动窗口运行。\n')
        write_build_info(app, datetime.now().strftime('%Y%m%d'), VERSION)
        count,size=manifest(base);summary.append({'folder':dirname,'files':count,'bytes':size})
    retained=dest/'05-源码与验收_千狐留存';source=retained/'工程源码'
    if ROOT.resolve()!=source.resolve():copy_tree(ROOT,source)
    write_build_info(source, datetime.now().strftime('%Y%m%d'), VERSION)
    # Historical optional ProRes stinger is not part of the current browser workflow.
    old=source/'旧雨杯第二季S2转场-ProRes4444.mov'
    if old.exists():old.unlink()
    write(retained/'交付资料/维护人员先看.txt','本目录由原设计副本整理。工程源码保留相对路径，供维护人员使用。\n正式分发请用01—04目录。delivery/build_handoff.py可重建同结构交付。\n未包含本机Python虚拟环境、缓存、旧便携包和173MB历史可选ProRes固定转场视频；原设计副本仍保留这些内容。\n正式BP由确认角色实时驱动，当前使用立绘动效与语音。\n')
    write(retained/'上线前确认.html',page('上线前确认',markdown((handbook/'05-上线前确认.md').read_text(encoding='utf-8'))))
    copy_file(handbook/'05-上线前确认.md',retained/'交付资料/上线前确认.md')
    copy_file(ROOT/'docs/比赛使用指南/主办方Windows使用指南.md',retained/'交付资料/主办方Windows使用指南.md')
    copy_file(ROOT/'docs/比赛使用指南/主办方Windows使用指南.html',retained/'主办方Windows使用指南.html')
    root_body='<h1>千狐 · 项目交接与分发</h1><p class="notice">一位后台操作员即可。发 01 给后台、02 和 03 给两位选手；04 只在 OBS 使用独立电脑时需要。</p><div class="actions">'+''.join('<a href="'+name+'/先看这里.html"><strong>'+label+'</strong><span>'+name+' · 查看使用说明</span></a>' for name,label,_,_ in ROLES)+'</div><p>本次频道：<strong class="mono">'+channel+'</strong></p>'+markdown((handbook/'00-甲方交付与分发说明.md').read_text(encoding='utf-8').split('\n',1)[1])+'<p><a href="05-源码与验收_千狐留存/上线前确认.html">打开全员上线前确认表</a></p>'
    write(dest/'00-千狐先看.html',page('千狐 · 项目交接与分发',root_body))
    write(retained/'交付资料/先看这里.txt','先双击“00-千狐先看.html”。\n01整个文件夹→后台操作员\n02整个文件夹→A方选手\n03整个文件夹→B方选手\n04→仅 OBS 单独电脑时使用\n05→千狐/后续维护人员留存\n普通观众只发正式赛事直播间链接。\nWindows 双击启动文件，无需安装 Python；Mac 需要 Python 3.10 以上。\n')
    write(retained/'交付资料/交付版本.json',json.dumps({'version':VERSION,'date':RELEASE_DATE,'channel':channel,'source':str(ROOT),'roles':summary,'delivery':'Windows x64 bundled runtime; Mac requires Python 3.10+','sync_security':'AES-GCM encrypted; ECDSA P-256 signed role messages; role-local private key'},ensure_ascii=False,indent=2)+'\n')
    manifest(retained);manifest(dest)
    return summary

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,default=Path.home()/'Desktop'/('旧雨杯第二季S2-千狐交付-'+DAY));parser.add_argument('--channel',default='jiuyu_'+DAY+'_'+secrets.token_hex(6));parser.add_argument('--overwrite',action='store_true',help='覆盖已存在的输出目录')
    parser.add_argument('--windows-runtime',type=Path,help='使用已准备好的 Windows x64 运行库目录，不联网下载')
    args=parser.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9_-]{3,100}',args.channel):parser.error('频道仅能使用3至100位英文、数字、下划线、连字符')
    print(json.dumps(build(args.output,args.channel,overwrite=args.overwrite,windows_runtime=args.windows_runtime),ensure_ascii=False,indent=2))
