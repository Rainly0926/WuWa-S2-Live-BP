"""从审核后的项目生成 Windows x64 便携包；不会覆盖源项目。"""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import zipfile

ROOT=Path(__file__).resolve().parents[1]


def build(downloads,staging,output):
    sources=json.loads((downloads/'sources.json').read_text(encoding='utf-8'))
    runtime_zip=downloads/'python-3.13.17-embed-amd64.zip'
    wheel=downloads/sources['yt_dlp']['filename']
    for archive,entry in [(runtime_zip,sources['python']),(wheel,sources['yt_dlp'])]:
        if hashlib.sha256(archive.read_bytes()).hexdigest()!=entry['sha256']:raise ValueError('下载校验失败：'+archive.name)
    dest=staging/'旧雨杯第二季S2便携版'
    if dest.exists():raise FileExistsError('构建目录已存在，请使用新的 staging 目录')
    internals=dest/'程序文件';app=internals/'app';runtime=internals/'runtime'
    app.mkdir(parents=True);runtime.mkdir()
    for p in ROOT.iterdir():
        if p.is_file() and (p.suffix in ('.html','.css','.js','.jpg','.gif','.png','.webp') and p.name!='test_faces.html' or p.name in ('live_server.py','requirements-live.txt')):
            shutil.copy2(p,app/p.name)
    # Generate a standalone director SYNC_AUTH so encrypted MQTT works if user sets a channel.
    if shutil.which('node') and (ROOT/'delivery/generate_sync_keys.cjs').is_file():
        import subprocess as _sp
        _res=_sp.run([shutil.which('node'),str(ROOT/'delivery/generate_sync_keys.cjs')],check=True,capture_output=True,text=True)
        _keys=json.loads(_res.stdout)
        _auth={'version':1,'role':'director','readKey':_keys['readKey'],
               'publicKeys':{n:item['publicKey'] for n,item in _keys['roles'].items()},
               'privateKey':_keys['roles']['director']['privateKey']}
        _cfg_path=app/'sync-config.js'
        _cfg_text=_cfg_path.read_text(encoding='utf-8')
        _cfg_text+='\n// BEGIN ROLE AUTH\nwindow.SYNC_AUTH = '+json.dumps(_auth,ensure_ascii=False,separators=(',',':'))+';\n// END ROLE AUTH\n'
        _cfg_path.write_text(_cfg_text,encoding='utf-8')
    for name in ('images','vendor','media'):
        if (ROOT/name).is_dir():shutil.copytree(ROOT/name,app/name)
    role_guides=ROOT/'docs'/'比赛使用指南'
    if role_guides.is_dir():
        shutil.copytree(role_guides,app/'docs'/'比赛使用指南')
        guides=dest/'分角色使用说明';guides.mkdir()
        for page in role_guides.glob('*.html'):shutil.copy2(page,guides/page.name)
    with zipfile.ZipFile(runtime_zip) as z:z.extractall(runtime)
    site=runtime/'Lib/site-packages';site.mkdir(parents=True)
    with zipfile.ZipFile(wheel) as z:z.extractall(site)
    # Embedded Python ignores PYTHONPATH; add bundled modules explicitly.
    (runtime/'python313._pth').write_text('python313.zip\n.\nLib/site-packages\n../app\n..\n',encoding='ascii')
    shutil.copy2(ROOT/'packaging/portable_launcher.py',internals/'portable_launcher.py')
    manifest={str(p.relative_to(app)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(app.rglob('*')) if p.is_file()}
    build_id=hashlib.sha256(json.dumps(manifest,sort_keys=True).encode()).hexdigest()[:20]
    (app/'build-info.json').write_text(json.dumps({'build_id':build_id,'package':'旧雨杯第二季S2 Windows x64 便携版','files':manifest},ensure_ascii=False,indent=2),encoding='utf-8')
    (internals/'来源与版本.json').write_text(json.dumps(sources,ensure_ascii=False,indent=2),encoding='utf-8')
    cmd='''@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONUTF8=1"
if not exist "%~dp0程序文件\\runtime\\python.exe" goto missing
if not exist "%~dp0程序文件\\app\\live_server.py" goto missing
start "旧雨杯第二季S2后台 - 关闭此窗口结束播出" /min "%~dp0程序文件\\runtime\\python.exe" -X utf8 "%~dp0程序文件\\portable_launcher.py"
exit /b
:missing
echo 请先把整个 ZIP 全部解压，再双击启动。不要只拖出启动文件。
pause
'''
    (dest/'双击启动.cmd').write_bytes(cmd.replace('\n','\r\n').encode('utf-8'))
    guide='''旧雨杯第二季S2 · Windows 便携版（2026.12.08-wuwa63）

本包含最新控制台、平行四边形阵容、角色立绘动效与中文语音，以及分角色使用说明。
「分角色使用说明」内的HTML可直接双击阅读，也可分别发送给选手、导播和OBS操作员。
选手姓名在「选手与BP」填写；「导播工作台」负责播出、来源、比分和候场。
先按00-开赛前演练彩排；本包尚未Windows实机、真实参赛来源与跨网OBS现场验收。

从旧版更新：先退出旧版后台，再启动新版，尽量保持相同浏览器和端口。
所有操作台、播出页和OBS浏览器源都要刷新，不要新旧版本混用。
同浏览器、同地址首次启动会迁移旧设置；换端口或浏览器时本地数据不共享。

只需三步：
1. 右键 ZIP → 全部解压，把整个「旧雨杯第二季S2便携版」文件夹放在桌面。
2. 双击「双击启动.cmd」。不需要安装 Python，不需要输入命令，也不需要管理员身份。
3. 自动打开操作台后，先到「选手与 BP」填写双方姓名，再回「导播工作台」配置直播来源，点「打开播出画面」。右上角黄色按钮可全屏。

「程序文件」里是必需组件，不用打开，也不要拆散或删除。
后台自动在任务栏最小化；使用期间保持运行。结束时关闭名为「旧雨杯第二季S2后台」的窗口。
重复双击会打开已在运行的同版本操作台，不会重复启动相同版本服务。
本机服务探测直接连接，不受系统代理影响；外网视频仍按原代理配置访问。
优先打开已安装的 Chrome，其次 Edge。若都没有，使用系统默认浏览器。

填直播链接：
展开「配置直播链接」→ 来源选「B站直播间链接」→ 粘贴完整直播间地址 → 应用。
只支持已经接入的 B站直播间，其他平台请用视频直链或投屏。真实选手房间仍需现场验证。
操作台与播出画面分开；导播在操作台切 BP／选手对阵／比赛实况，以及 A／B 画面。

三队比分与计次：
A、B各有第1/2/3队按钮；双方队伍独立，切队不会自动切直播。
计次区写明当前选手和队伍：每队重开5次、计分2次，消耗到0后停用。
「重置本队」只恢复该队对应次数，不清空比分；这些按钮不会操作游戏。
双方共6个比分框，输入合法分数即自动保存和同步，不用点保存；清空显示 —。
支持0或正数及小数；输入错误会提示，原比分保持不变。存储失败时请排除问题后重新输入。
不同队的修改分别合并，重复消息不会重复扣次；两人同时改同一个比分仍只有一个最终值，建议一人负责该队。
远程同步请等状态栏显示「远程同步已连接」，连接准备中不代表对方画面已更新。
切场景、来源和计次不改变已录入分数；实况页显示当前队比分和双方三队比分概览。

OBS：
同一台电脑通常使用 http://127.0.0.1:8765/broadcast.html?output=1，1920×1080。
如果8765端口被旧版占用，本程序会自动选择其他端口，以实际打开的地址为准。
操作台和OBS请使用同一频道。local=1只供同一浏览器标签页测试，不用于Chrome跨OBS同步。
需要联网的功能：直播间解析、在线视频、远程同步与投屏信令。无需联网下载安装运行组件。

遇到问题：
无法启动时先确认「全部解压」，且整包文件未被杀毒软件隔离；不要只复制启动文件。
启动失败会提示原因。把「程序文件/logs/server.log」及提示截图交给开发者。
当前包面向 Windows 10/11 x64；尚未 Windows 实机验收，不适用于 Windows 7 或32位系统。
本包已做完整性、依赖和启动流程检查，Mac端后台/网页已回归；不代表Windows/OBS现场已验证。
'''
    (dest/'先看这里.txt').write_bytes(guide.replace('\n','\r\n').encode('utf-8-sig'))
    # An exact content manifest covers runtime and launcher as well as web assets.
    all_files={str(p.relative_to(dest)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(dest.rglob('*')) if p.is_file()}
    (internals/'文件校验.json').write_text(json.dumps(all_files,ensure_ascii=False,indent=2),encoding='utf-8')
    output.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for p in sorted(dest.rglob('*')):
            if not p.is_file():continue
            info=zipfile.ZipInfo('旧雨杯第二季S2便携版/'+str(p.relative_to(dest)).replace('\\','/'))
            info.create_system=0;info.external_attr=0x20;info.compress_type=zipfile.ZIP_DEFLATED
            z.writestr(info,p.read_bytes())
    return dest,build_id


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--downloads',type=Path,required=True);parser.add_argument('--staging',type=Path,required=True);parser.add_argument('--output',type=Path,required=True);args=parser.parse_args()
    dest,build_id=build(args.downloads,args.staging,args.output)
    print(json.dumps({'folder':str(dest),'zip':str(args.output),'build_id':build_id,'bytes':args.output.stat().st_size},ensure_ascii=False))
