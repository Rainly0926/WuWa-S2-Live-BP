const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');
const html=fs.readFileSync(require.resolve('../control.html'),'utf8');
const code=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const SEQ_BAN_PICK'));
function boot(){
 const data=new Map(),events={},els=new Map();const el=id=>{if(!els.has(id))els.set(id,{value:'',textContent:'',style:{},classList:{toggle(){},add(){},remove(){}},dataset:{}});return els.get(id);};
 const document={getElementById:el,querySelectorAll:()=>[],addEventListener:(n,fn)=>events[n]=fn};
 const context={window:{SYNC_CHANNEL:'',BP_STATE_KEY:'test_bp_state',getCharInfo:name=>({name})},document,localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},setTimeout(){},setInterval(){},Date,JSON,Math,console};context.window.addEventListener=(n,fn)=>events[n]=fn;context.addEventListener=context.window.addEventListener;
 context.window.JiuyuBPRules = require('../bp-rules.js');
 context.window.getBPPortrait = query => query ? 'images/test.jpg' : '';
 vm.createContext(context);vm.runInContext(code,context);return {context,data,events,el};
}
test('本机选手端提交后控制台接收 storage 更新，防止下一次操作覆盖选手进度',()=>{
 const b=boot();b.data.set('test_bp_state',JSON.stringify({step:1,p1bans:[{name:'今汐'}]}));
 b.events.storage?.({key:'test_bp_state'});assert.equal(vm.runInContext('S.step',b.context),1);
});
test('在链接/姓名等输入框内按回车不会误锁定待选的 BP 角色',()=>{
 const b=boot();vm.runInContext("S.selected={name:'今汐'}",b.context);
 b.events.keydown({key:'Enter',target:{closest:()=>true}});assert.equal(vm.runInContext('S.step',b.context),0);
});

test('setFilter 与 setGenFilter 在无全局 event 时可安全调用且不抛错',()=>{
 const b=boot();
 assert.doesNotThrow(()=>vm.runInContext("setFilter('Fusion'); setGenFilter(2); setFilter('all');", b.context));
});

test('renderHoloInputs 对怪物名称进行 HTML 转义防止 XSS 注入',()=>{
 const b=boot();
 vm.runInContext('S.holoEnemies=["Boss \\"<script>alert(1)</script>"]; renderHoloInputs();', b.context);
 const html=b.el('holo-inputs').innerHTML;
 assert.ok(!html.includes('<script>'), '不得包含未转义 script 标签');
 assert.ok(html.includes('&quot;') || html.includes('&lt;script&gt;'), '必须转义双引号和标签');
});

test('resetBP 在比赛进行中（step > 0）取消确认不会清空状态，确认后才重置',()=>{
 const b=boot();
 vm.runInContext('S.step = 3; S.p1bans = [{name:"今汐"}]; confirm = () => false;', b.context);
 vm.runInContext('resetBP();', b.context);
 assert.equal(vm.runInContext('S.step', b.context), 3, '取消确认时必须保持原有步数');
 assert.equal(vm.runInContext('S.p1bans.length', b.context), 1, '取消确认时必须保留原有禁用');

 vm.runInContext('confirm = () => true;', b.context);
 vm.runInContext('resetBP();', b.context);
 assert.equal(vm.runInContext('S.step', b.context), 0, '确认后必须清空步数');
 assert.equal(vm.runInContext('S.p1bans.length', b.context), 0, '确认后必须清空禁用');
});
