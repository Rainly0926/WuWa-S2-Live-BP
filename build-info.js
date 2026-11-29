/* 构建标记：由 delivery/make_build_info.py 在打包时生成，请勿手改。 */
window.JIUYU_BUILD={"id": "20261125-8C34D7", "code": "8C34D7", "date": "2026-11-25", "version": "2026.11.11-fixed5", "files": 1477};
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
