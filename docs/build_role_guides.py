"""Render the role handbooks as self-contained, shareable HTML without dependencies."""
from pathlib import Path
import argparse,html,re,zipfile,shutil,sys
ROOT=Path(__file__).resolve().parents[1]
GUIDES=ROOT/'docs/比赛使用指南'
VERSION='2026.12.08-wuwa63'
CSS='''*{box-sizing:border-box}body{margin:0;background:#f3f5f0;color:#1a2924;font:16px/1.85 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}header{background:#132820;color:#eef3e8;padding:24px max(24px,calc((100% - 920px)/2));display:flex;justify-content:space-between;align-items:center;gap:16px}header a{color:#e0ecd6;text-decoration:none}header small{font-size:12px;color:#b8c9bc}main{max-width:920px;padding:30px 28px 70px;margin:auto;background:#fff;min-height:calc(100vh - 84px)}h1{font-size:30px;line-height:1.4;margin:0 0 26px}h2{font-size:21px;margin:38px 0 14px;padding-top:20px;border-top:1px solid #dbe3d8}h3{font-size:18px;margin:26px 0 12px}p{margin:14px 0}a{color:#206242;text-underline-offset:3px;overflow-wrap:anywhere}strong{font-weight:650}li{margin:9px 0;padding-left:4px}ol,ul{padding-left:26px}table{width:100%;border-collapse:collapse;margin:20px 0;font-size:14px}th{text-align:left;background:#eaf0e6}td,th{padding:12px 14px;border:1px solid #dbe3d8;vertical-align:top}pre{padding:16px;background:#eff3ed;border:1px solid #dbe3d8;border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.7 ui-monospace,SFMono-Regular,Consolas,monospace}code{font:13px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;background:#eff3ed;padding:2px 5px;border-radius:3px}pre code{padding:0;background:none}blockquote{margin:20px 0;border-left:3px solid #759b65;padding:8px 20px;background:#f0f5eb}button{font:inherit;font-size:13px;color:#172c21;background:#d7e5c8;border:0;padding:9px 16px;border-radius:5px;cursor:pointer;min-height:44px}.role-links{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:26px 0}.role-links a{display:block;padding:20px;border:1px solid #dbe3d8;text-decoration:none;border-radius:6px}.role-links a:hover{background:#f0f5eb}.role-links b{display:block;font-size:18px;color:#1a3928}.role-links span{display:block;color:#526457;font-size:14px;margin-top:5px}.notice{padding:16px 20px;background:#edf3e7;border-left:3px solid #759b65;font-size:14px}footer{border-top:1px solid #dbe3d8;margin-top:38px;padding-top:18px;font-size:13px;color:#526457}.table-wrap{overflow-x:auto}@media(max-width:600px){header{padding:18px;align-items:flex-start}main{padding:25px 18px 50px}h1{font-size:25px}.role-links{grid-template-columns:1fr}table{min-width:480px}}@media print{body,main{background:white}header{background:white;color:#14251b;padding:0 0 16px}header a,header small{color:#14251b}button,.role-links{display:none}main{max-width:none;padding:20px 0}a{color:#14251b}h2,h3{break-after:avoid}tr,li{break-inside:avoid}pre{font-size:10px}}'''
def inline(s):
 s=html.escape(s)
 s=re.sub(r'`([^`]+)`',r'<code>\1</code>',s)
 s=re.sub(r'\*\*([^*]+)\*\*',r'<strong>\1</strong>',s)
 def link(m):
  target=html.unescape(m.group(2))
  if target.endswith('.md'):target=target[:-3]+'.html'
  if target.lower().startswith(('javascript:','data:')):return m.group(1)
  return '<a href="'+html.escape(target,quote=True)+'">'+m.group(1)+'</a>'
 return re.sub(r'\[([^\]]+)\]\(([^)]+)\)',link,s)
def render(text):
 lines=text.splitlines();out=[];i=0;list_type=None
 def close_list():
  nonlocal list_type
  if list_type:out.append('</'+list_type+'>');list_type=None
 while i<len(lines):
  line=lines[i];clean=line.strip()
  if clean.startswith('```'):
   close_list();i+=1;code=[]
   while i<len(lines) and not lines[i].strip().startswith('```'):code.append(lines[i]);i+=1
   out.append('<pre><code>'+html.escape('\n'.join(code))+'</code></pre>')
  elif clean.startswith('|') and i+1<len(lines) and re.match(r'^\s*\|[\s:|\-]+\|\s*$',lines[i+1]):
   close_list();headers=[v.strip() for v in clean.strip('|').split('|')];out.append('<div class="table-wrap"><table><thead><tr>'+''.join('<th>'+inline(v)+'</th>' for v in headers)+'</tr></thead><tbody>');i+=2
   while i<len(lines) and lines[i].strip().startswith('|'):
    cells=[v.strip() for v in lines[i].strip().strip('|').split('|')];out.append('<tr>'+''.join('<td>'+inline(v)+'</td>' for v in cells)+'</tr>');i+=1
   out.append('</tbody></table></div>');continue
  elif re.match(r'^#{1,4}\s',clean):
   close_list();level=len(clean)-len(clean.lstrip('#'));out.append(f'<h{level}>'+inline(clean[level:].strip())+f'</h{level}>')
  elif re.match(r'^(?:[-*]\s|\d+\.\s)',clean):
   kind='ol' if re.match(r'^\d+\.',clean) else 'ul'
   if kind!=list_type:close_list();out.append('<'+kind+'>');list_type=kind
   out.append('<li>'+inline(re.sub(r'^(?:[-*]\s|\d+\.\s)','',clean))+'</li>')
  elif clean.startswith('> '):close_list();out.append('<blockquote>'+inline(clean[2:])+'</blockquote>')
  elif clean:close_list();out.append('<p>'+inline(clean)+'</p>')
  else:close_list()
  i+=1
 close_list();return '\n'.join(out)
def page(title,body,home='README.html'):
 return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+html.escape(title)+' · 旧雨杯第二季S2</title><style>'+CSS+'</style></head><body><header><a href="'+home+'"><strong>旧雨杯第二季S2 · 比赛使用指南</strong><br><small>'+VERSION+' · 正式版</small></a><button type="button" onclick="window.print()">打印 / 保存 PDF</button></header><main>'+body+'<footer>开赛前请用本场真实设备与来源彩排。此文件可单独发送给对应人员；Windows 实机与跨网 OBS 成功状态以实际验收为准。</footer></main></body></html>'

def main():
 parser=argparse.ArgumentParser()
 parser.add_argument('--output',type=Path,default=None,help='可选：额外导出一份独立 HTML 目录')
 parser.add_argument('--zip',action='store_true',help='可选：打包独立 HTML 压缩包（需配合 --output）')
 args=parser.parse_args()
 if args.output:args.output.mkdir(parents=True,exist_ok=True)
 count=0
 for md in sorted(GUIDES.glob('*.md')):
  content=page(md.read_text(encoding='utf-8').splitlines()[0].lstrip('# '),render(md.read_text(encoding='utf-8')))
  dest=md.with_suffix('.html');dest.write_text(content,encoding='utf-8')
  if args.output:shutil.copyfile(dest,args.output/dest.name)
  count+=1
 if args.zip and args.output:
  with zipfile.ZipFile(args.output.parent/'旧雨杯第二季S2-分角色使用说明.zip','w',zipfile.ZIP_DEFLATED) as z:
   for p in sorted(args.output.glob('*.html')):z.write(p,'旧雨杯第二季S2使用说明/'+p.name)
 print(f'已更新 {count} 份指南 HTML：{GUIDES}')

if __name__=='__main__':
 main()
