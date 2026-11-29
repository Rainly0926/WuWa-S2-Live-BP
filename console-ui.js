(function(root){
  'use strict';
  function consoleLink(file,current){
    const target=new URL(file,current),params=new URL(current).searchParams;
    for(const key of ['local','channel','broker'])if(params.has(key))target.searchParams.set(key,params.get(key));
    return target.href;
  }
  if(typeof module==='object'&&module.exports){module.exports={consoleLink};return;}
  root.document.querySelectorAll('[data-console-link]').forEach(link=>{
    link.href=consoleLink(link.dataset.consoleLink,root.location.href);
  });
  const local=new URL(root.location.href).searchParams.get('local')==='1';
  root.document.querySelectorAll('.mode-scope').forEach(el=>el.textContent=local?'本机彩排':'赛事操作台');
  root.document.querySelectorAll('.remote-scope').forEach(el=>{
    el.textContent=local?'仅同浏览器同步':root.SYNC_CHANNEL?'频道：'+root.SYNC_CHANNEL:'尚未配置远程频道';
    el.title=el.textContent;
  });
})(typeof window!=='undefined'?window:globalThis);
