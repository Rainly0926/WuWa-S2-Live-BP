"""为每个角色包生成“构建标记”：build-info.js（页面右下角显示一行小字）并更新 交付资料/版本.txt。

构建码 = 本包全部程序文件内容的哈希（排除 runtime、交付资料、build-info.js 自身、缓存）。
内容不同的包，构建码一定不同，现场一眼能分清是不是新包。每次打包、生成校验清单之前运行一次：

    python3 delivery/make_build_info.py <交付根目录> [YYYYMMDD]

OBS 输出页（?output=1）和被内嵌的 iframe 不显示标记，不会出现在直播画面里。
"""
import hashlib
import json
import sys
from datetime import date
from pathlib import Path

PACKAGES = [
    ('01-给导播与组织者', '程序文件'),
    ('02-给A方选手', '程序文件'),
    ('03-给B方选手', '程序文件'),
    ('04-可选-OBS单独电脑', '程序文件'),
    ('05-源码与验收_千狐留存', '工程源码'),
]
EXCLUDE_DIRS = {'runtime', '交付资料', '__pycache__', '.runtime-live', '.pytest_cache', '.git', '.impeccable'}
EXCLUDE_FILES = {'build-info.js', '.DS_Store'}

SCRIPT = r'''/* 构建标记：由 delivery/make_build_info.py 在打包时生成，请勿手改。 */
window.JIUYU_BUILD=%(data)s;
(function(){
 try{
  if(window.top!==window)return;                                              // 被内嵌的 iframe 不显示
  if(new URLSearchParams(location.search).get('output')==='1')return;        // OBS 输出页不显示，不进直播画面
  var b=window.JIUYU_BUILD;
  function show(){
   if(document.getElementById('build-mark'))return;
   var s=document.createElement('style');
   s.textContent='#build-mark{position:fixed;right:10px;bottom:6px;z-index:2147483000;padding:1px 7px;font:11px/1.5 ui-monospace,Menlo,Consolas,monospace;color:#9fb6cc;background:rgba(5,11,20,.55);border-radius:3px;opacity:.6;pointer-events:none;user-select:none}';
   document.head.appendChild(s);
   var e=document.createElement('div');e.id='build-mark';e.textContent='构建 '+b.id;
   e.title='构建码由本包全部程序文件计算得出，内容不同的包构建码不同。构建日期 '+b.date+'；版本号 '+b.version+'；'+b.files+' 个程序文件';
   document.body.appendChild(e);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',show);else show();
 }catch(e){}
})();
'''


def code_of(base: Path):
    h = hashlib.sha256()
    n = 0
    for p in sorted(base.rglob('*')):
        if not p.is_file() or p.name in EXCLUDE_FILES or p.name.endswith('.pyc'):
            continue
        rel = p.relative_to(base)
        if set(rel.parts) & EXCLUDE_DIRS:
            continue
        h.update(rel.as_posix().encode('utf-8') + b'\0' + hashlib.sha256(p.read_bytes()).digest())
        n += 1
    return h.hexdigest()[:6].upper(), n


def write_build_info(base: Path, stamp: str, version: str):
    day = f'{stamp[:4]}-{stamp[4:6]}-{stamp[6:]}'
    code, n = code_of(base)
    data = {'id': f'{stamp}-{code}', 'code': code, 'date': day, 'version': version, 'files': n}
    (base / 'build-info.js').write_text(SCRIPT % {'data': json.dumps(data, ensure_ascii=False)}, encoding='utf-8')
    vt = base / '交付资料' / '版本.txt'
    if vt.is_file():
        lines = [line for line in vt.read_text(encoding='utf-8').splitlines() if not line.startswith('构建标记：')]
        lines.append(f'构建标记：{data["id"]}（页面右下角小字显示；内容不同的包构建码不同）')
        vt.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    return data


def main(root: Path, stamp: str):
    info = json.loads((root / '05-源码与验收_千狐留存/交付资料/交付版本.json').read_text(encoding='utf-8'))
    version = info.get('version', '')
    for folder, sub in PACKAGES:
        base = root / folder / sub
        if not base.is_dir():
            print('跳过（不存在）', base)
            continue
        data = write_build_info(base, stamp, version)
        print(f'{folder}: 构建 {data["id"]}（{data["files"]} 个程序文件）')


if __name__ == '__main__':
    root = Path(sys.argv[1]).resolve()
    stamp = sys.argv[2] if len(sys.argv) > 2 else date.today().strftime('%Y%m%d')
    main(root, stamp)
