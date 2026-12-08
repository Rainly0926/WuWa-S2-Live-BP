"""Check all delivered file hashes, relative resources and service identities."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit,unquote,quote
from urllib.request import build_opener,ProxyHandler
import argparse
import base64
import hashlib
import json
import re
import subprocess
import shutil

def css_refs(content):
    # JavaScript methods such as SyncConfig.url(...) are not CSS resources.
    return re.findall(r"(?<![\w.])url\(\s*['\"]?([^\)'\"\s]+)", content)

class References(HTMLParser):
    def __init__(self):super().__init__();self.refs=[]
    def handle_starttag(self,tag,attrs):
        for name,value in attrs:
            if name in ('href','src','poster','data-target') and value:self.refs.append(value)


def role_auth(app,expected_role):
    source=(app/'sync-config.js').read_text(encoding='utf-8')
    matches=re.findall(r'(?m)^window\.SYNC_AUTH\s*=\s*(\{[^\n]+\});\s*$',source)
    if len(matches)!=1:raise ValueError('角色签名配置缺失或重复')
    auth=json.loads(matches[0]);public=auth.get('publicKeys',{});private=auth.get('privateKey',{})
    if auth.get('version')!=1 or auth.get('role')!=expected_role or set(public)!={'director','a','b','obs'}:
        raise ValueError('角色签名身份不一致')
    if not private.get('d') or any('d' in key for key in public.values()):
        raise ValueError('角色密钥不符合最小分发范围')
    if any(private.get(key)!=public[expected_role].get(key) for key in ('kty','crv','x','y')):
        raise ValueError('角色私钥与公钥不匹配')
    try:read_key=base64.b64decode(auth.get('readKey',''),validate=True)
    except Exception as error:raise ValueError('消息读取密钥格式错误') from error
    if len(read_key)!=32:raise ValueError('消息读取密钥长度错误')
    return auth


EXCLUDE = {'.runtime-live', '__pycache__', '.DS_Store', '.impeccable', '.git', '.pytest_cache'}

def unlisted_files(base, entries):
    actual = {str(p.relative_to(base)) for p in base.rglob('*') if p.is_file()
              and p.name not in ('文件校验.json', '整体校验.json')
              and not (set(p.relative_to(base).parts) & EXCLUDE)}
    return sorted(actual - set(entries))


def required_manifests(root, folders):
    paths = [root / folder / '程序文件/交付资料/文件校验.json' for folder in folders]
    paths += [root / '05-源码与验收_千狐留存/交付资料/文件校验.json',
              root / '05-源码与验收_千狐留存/交付资料/整体校验.json']
    missing = [str(p) for p in paths if not p.is_file()]
    if missing:
        raise ValueError('校验清单缺失：' + ', '.join(missing))
    return paths


def check(root,ports=None):
    root=root.resolve();report={'hashes':0,'local_references':0,'roles':[]};errors=[]
    infofile=root/'05-源码与验收_千狐留存/交付资料/交付版本.json'
    info=json.loads(infofile.read_text(encoding='utf-8'))
    folders=['01-给导播与组织者','02-给A方选手','03-给B方选手','04-可选-OBS单独电脑']
    if [item.get('folder') for item in info.get('roles', [])] != folders:
        raise ValueError('交付角色配置缺失或顺序错误')
    manifests=required_manifests(root, folders)
    for m in manifests:
        if m.name=='整体校验.json':base=root
        elif m.parent.name=='交付资料' and m.parent.parent.name=='程序文件':base=m.parent.parent.parent
        elif m.parent.name=='交付资料':base=m.parent.parent
        else:base=m.parent
        entries=json.loads(m.read_text(encoding='utf-8'))['files']
        for unlisted in unlisted_files(base,entries):errors.append('清单未列文件 '+str(base/unlisted))
        for rel,expected in entries.items():
            p=base/rel
            if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=expected:errors.append('文件校验失败 '+str(p))
            report['hashes']+=1
    channel=info['channel']
    opener=build_opener(ProxyHandler({}))
    auths=[]
    for index,role in enumerate(info['roles']):
        base=root/role['folder'];app=base/'程序文件';checked=set()
        try:auths.append(role_auth(app,('director','a','b','obs')[index]))
        except (ValueError,KeyError,TypeError) as error:errors.append('签名配置错误 '+str(base)+'：'+str(error))
        if (base/'比赛频道.txt').read_text(encoding='utf-8-sig').strip()!=channel:errors.append('频道不一致 '+str(base))
        for p in app.rglob('*'):
            if 'runtime' in p.relative_to(app).parts:continue
            if not p.is_file() or p.suffix not in ('.html','.css','.js'):continue
            content=p.read_text(encoding='utf-8');refs=[]
            if p.suffix=='.html':
                parser=References();parser.feed(content);refs.extend(parser.refs)
            refs.extend(css_refs(content))
            if p.name in ('characters-data.js','character-media.js'):
                refs.extend(re.findall(r'''['"]((?:\./)?(?:images|media)/[^'"\n]+)['"]''',content))
            if p.name == 'characters-data.js' and 'getBPPortrait' in content:
                ids = re.findall(r"\bid:\s*'([\w-]+)'", content)
                refs.extend(f'images/bp-portraits/{character_id}.webp' for character_id in ids)
            for ref in refs:
                u=urlsplit(ref)
                if u.scheme or u.netloc or not u.path or '${' in ref:continue
                target=(p.parent/unquote(u.path)).resolve()
                # Dynamic directory prefixes like './images/bp-portraits/' are expanded separately.
                if u.path.endswith('/') and target.is_dir():
                    continue
                # Skip protocol fragments, inline SVG and the CSS font definition syntax.
                if not target.is_file():errors.append('缺少依赖 '+str(p.relative_to(base))+' → '+ref)
                else:checked.add(str(target))
        zsh=shutil.which('zsh')
        if zsh:subprocess.run([zsh,'-n',str(base/'启动-Mac.command')],check=True)
        item={'folder':role['folder'],'resources':len(checked),'channel':channel,'mac_script_syntax':'passed' if zsh else 'not checked: zsh unavailable'}
        report['local_references']+=len(checked)
        if ports:
            port=ports[index]
            with opener.open(f'http://127.0.0.1:{port}/api/health',timeout=3) as r:health=json.load(r)
            expected_id=hashlib.sha256(str(app.resolve()).encode()).hexdigest()
            expected_version=hashlib.sha256((app/'live_server.py').read_bytes()).hexdigest()
            assert health['project_id']==expected_id and health['server_version']==expected_version and health['service']=='jiuyu-live'
            for route in ['本端入口.html','本端说明.html']:
                with opener.open(f'http://127.0.0.1:{port}/'+quote(route),timeout=3) as r:assert r.status==200
            item['actual_service_port']=port;item['service_identity']='matched'
        report['roles'].append(item)
    if len(auths)==4:
        if len({a['privateKey']['d'] for a in auths})!=4:errors.append('角色私钥重复')
        if len({json.dumps(a['publicKeys'],sort_keys=True) for a in auths})!=1:errors.append('角色公钥配置不一致')
        if len({a['readKey'] for a in auths})!=1:errors.append('角色消息读取密钥不一致')
        report['sync_security']='verified role-local signing keys and shared encrypted-message read key'
    report['errors']=errors
    if errors:raise RuntimeError('\n'.join(errors))
    return report

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('directory',type=Path);parser.add_argument('--ports',nargs=4,type=int);parser.add_argument('--report',type=Path);args=parser.parse_args()
    data=json.dumps(check(args.directory,args.ports),ensure_ascii=False,indent=2)
    if args.report:args.report.write_text(data+'\n',encoding='utf-8')
    print(data)
