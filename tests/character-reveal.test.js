const test=require('node:test'),assert=require('node:assert/strict');
const {mediaFor,createLifecycle}=require('../character-reveal.js');
test('角色素材只匹配真实ID，不把立绘标成官方视频',()=>{
 const r={jx:{art:'media/characters/jx/art.png',voice:'media/characters/jx/voice.mp3'}};
 assert.equal(mediaFor({id:'jx'},r).kind,'artwork-motion');
 assert.equal(mediaFor({id:'none'},r).kind,'fallback-motion');
 assert.equal(mediaFor({id:'jx'},{jx:{video:'media/characters/jx/intro.mp4'}}).kind,'video');
});
test('新角色替换旧角色，旧定时器和异步声音不能干扰新展示',()=>{
 const callbacks=[],cancelled=[],events=[];
 const c=createLifecycle({schedule:fn=>{callbacks.push(fn);return callbacks.length;},cancel:id=>cancelled.push(id),onEnd:()=>events.push('end')});
 const one=c.start(3000);assert.equal(c.valid(one),true);
 const two=c.start(4000);assert.equal(c.valid(one),false);assert.equal(c.valid(two),true);assert.deepEqual(cancelled,[1]);
 callbacks[0]();assert.deepEqual(events,[]);callbacks[1]();assert.deepEqual(events,['end']);assert.equal(c.valid(two),false);
 c.start(3000);c.stop();assert.equal(c.active(),false);
});
test('63个选角项均动态解析本地官网素材，并且文件与来源哈希一致',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
 const ctx={window:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../characters-data.js'),'utf8'),ctx);const registry=require('../character-media.js');
 assert.equal(ctx.window.ALL_CHARACTERS.length,63);
 const silentPending=new Set(['anna','lucielle']);
 for(const character of ctx.window.ALL_CHARACTERS){const m=mediaFor(character,registry);assert.equal(m.kind,'artwork-motion',character.name);
  const artBytes=fs.readFileSync(path.join(__dirname,'..',m.art));assert.equal(crypto.createHash('sha256').update(artBytes).digest('hex'),registry[character.id].artSha256,character.name+' art hash');
  if(!silentPending.has(character.id)){assert.ok(m.voice,character.name);const voiceBytes=fs.readFileSync(path.join(__dirname,'..',m.voice));assert.equal(crypto.createHash('sha256').update(voiceBytes).digest('hex'),registry[character.id].voiceSha256,character.name+' voice hash');}
 }
});

function mountedReveal({duration=10,failStart=false}={}){
 const fs=require('node:fs'),vm=require('node:vm'),sources=[],gains=[];
 const timers=new Map();let timerId=0;
 let volume=.5;
 const parts=new Map(),element={hidden:true,dataset:{},classList:{remove(){},add(){}},querySelector(selector){
  if(!parts.has(selector))parts.set(selector,{hidden:false,pause(){},removeAttribute(){},load(){},play:()=>Promise.resolve()});return parts.get(selector);
 }};
 class AudioContext{
  constructor(){this.state='running';this.currentTime=0;this.destination={};}
  resume(){return Promise.resolve();}decodeAudioData(){return Promise.resolve({duration});}
  createBufferSource(){const source={connect(){},start(){if(failStart)throw Error('play failed');},stop(){this.stopped=true;}};sources.push(source);return source;}
  createGain(){const gain={gain:{value:1},connect(){},disconnect(){}};gains.push(gain);return gain;}
 }
 const window={AudioContext};vm.runInNewContext(fs.readFileSync(require.resolve('../character-reveal.js'),'utf8'),{window,setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),fetch:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(0)})});
 const reveal=window.JiuyuCharacterReveal.mount(element,{volume:()=>volume});
 return {reveal,element,sources,gains,timers,volume(value){volume=value;}};
}
test('长语音播放期间保留角色画面，下一角色立即取消旧画面与声音',async()=>{
 const b=mountedReveal({duration:10});await b.reveal.unlock();
 b.reveal.show({id:'jx',name:'今汐'},'pick-p1',{jx:{voice:'media/characters/jx/voice.mp3'}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(b.element.dataset.voice,'playing');assert.equal(b.element.hidden,false);
 assert.equal(b.timers.size,1);assert.ok([...b.timers.values()][0].ms>=10000);
 b.reveal.show({id:'other',name:'另一角色'},'ban',{});
 assert.equal(b.sources[0].stopped,true);assert.equal(b.element.dataset.kind,'ban');assert.equal([...b.timers.values()][0].ms,2000);
 b.reveal.stop();assert.equal(b.element.hidden,true);assert.equal(b.timers.size,0);
});
test('语音失败时仍按默认时间结束角色展示',async()=>{
 const b=mountedReveal({duration:10,failStart:true});await b.reveal.unlock();
 b.reveal.show({id:'jx',name:'今汐'},'pick-p1',{jx:{voice:'media/characters/jx/voice.mp3'}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(b.element.dataset.voice,'unavailable');assert.equal([...b.timers.values()][0].ms,4500);
});
test('语音超长按 25 秒上限展示，无语音则使用默认时间',async()=>{
 const b=mountedReveal({duration:100});await b.reveal.unlock();
 b.reveal.show({id:'jx',name:'今汐'},'pick-p1',{jx:{voice:'media/characters/jx/voice.mp3'}});
 await new Promise(resolve=>setImmediate(resolve));assert.equal([...b.timers.values()][0].ms,25100);
 b.reveal.show({id:'other',name:'另一角色'},'pick-p2',{});assert.equal([...b.timers.values()][0].ms,4500);
});
test('正在播放的角色语音随当前音量变化立即静音或恢复，不重启声音',async()=>{
 const b=mountedReveal();await b.reveal.unlock();
 b.reveal.show({id:'jx',name:'今汐'},'pick-p1',{jx:{voice:'media/characters/jx/voice.mp3'}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(b.element.dataset.voice,'playing');assert.equal(b.gains[0].gain.value,.5);
 b.volume(0);b.reveal.syncVolume();assert.equal(b.gains[0].gain.value,0);
 b.volume(.25);b.reveal.syncVolume();assert.equal(b.gains[0].gain.value,.25);assert.equal(b.sources.length,1);
 b.reveal.stop();b.volume(.7);b.reveal.syncVolume();assert.equal(b.element.dataset.voice,'stopped');
});
test('角色锁定结束后继续展示角色，禁用动画结束恢复上一个角色',async()=>{
 const b=mountedReveal();await b.reveal.unlock();
 b.reveal.show({id:'jx',name:'今汐'},'pick-p1',{jx:{voice:'media/characters/jx/voice.mp3'}});
 await new Promise(resolve=>setImmediate(resolve));
 [...b.timers.values()][0].fn();
 assert.equal(b.element.hidden,false);assert.equal(b.element.querySelector('.reveal-name').textContent,'今汐');
 b.reveal.show({id:'other',name:'禁用角色'},'ban',{});assert.equal(b.element.querySelector('.reveal-name').textContent,'禁用角色');
 [...b.timers.values()].at(-1).fn();assert.equal(b.element.hidden,false);assert.equal(b.element.querySelector('.reveal-name').textContent,'今汐');
 b.reveal.stop();assert.equal(b.element.hidden,true);
});
test('页面重载可静默恢复最近锁定角色，不重复播放语音；阵容重置后清空',async()=>{
 const b=mountedReveal();await b.reveal.unlock();
 b.reveal.restore({id:'jx',name:'今汐'},'pick-p1',{jx:{voice:'media/characters/jx/voice.mp3'}});
 assert.equal(b.element.hidden,false);assert.equal(b.element.querySelector('.reveal-name').textContent,'今汐');assert.equal(b.sources.length,0);assert.equal(b.timers.size,0);
 b.reveal.restore(null);assert.equal(b.element.hidden,true);
});

test('点选预览后锁定同一角色：画面原地更新，不重播入场动画和语音',async()=>{
 const b=mountedReveal({duration:10});await b.reveal.unlock();
 const added=[];b.element.classList.add=c=>added.push(c);
 const hero={id:'jx',name:'今汐',en:'Jinhsi'},media={jx:{voice:'media/characters/jx/voice.mp3',voiceText:'台词'}};
 b.reveal.preview(hero,'pick-p1',media);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(b.element.hidden,false);assert.equal(b.element.dataset.voice,'playing');
 assert.ok(!added.includes('is-entering'),'点选预览不做入场动画');assert.equal(b.sources.length,1);
 b.reveal.show(hero,'pick-p1',media);
 assert.ok(!added.includes('is-entering'),'锁定同一角色不重播入场动画');
 assert.equal(b.sources.length,1,'不重播语音');assert.equal(b.element.dataset.voice,'playing');
 assert.equal(b.element.querySelector('.reveal-badge').textContent,'A 方锁定');assert.equal(b.element.hidden,false);
 // 不是当前预览的角色（例如超时自动禁用）仍走完整入场展示
 b.reveal.show({id:'other',name:'另一角色'},'ban',{});assert.ok(added.includes('is-entering'));
});
test('预览中的角色被禁用：原地变为“角色禁用”并停止语音，画面不重播入场',async()=>{
 const b=mountedReveal({duration:10});await b.reveal.unlock();
 const added=[];b.element.classList.add=c=>added.push(c);
 const hero={id:'jx',name:'今汐'},media={jx:{voice:'media/characters/jx/voice.mp3'}};
 b.reveal.preview(hero,'pick-p2',media);await new Promise(resolve=>setImmediate(resolve));
 b.reveal.show(hero,'ban',media);
 assert.equal(b.element.dataset.kind,'ban');assert.equal(b.element.querySelector('.reveal-badge').textContent,'角色禁用');
 assert.equal(b.sources[0].stopped,true);assert.ok(!added.includes('is-entering'));assert.equal([...b.timers.values()][0].ms,2000);
});
test('2.5D 动态待机状态：预览/锁定/长驻留/恢复均激活 live 与属性配色，禁用冻结为 static，停止时清理',async()=>{
 const b=mountedReveal({duration:10});await b.reveal.unlock();
 const hero={id:'fb',name:'菲比',en:'Phoebe',el:'Spectro',star:5},media={fb:{art:'media/characters/fb/art.png',voice:'media/characters/fb/voice.mp3'}};
 b.reveal.preview(hero,'pick-p1',media);
 assert.equal(b.element.dataset.live,'active');
 assert.equal(b.element.dataset.element,'Spectro');
 assert.equal(b.element.dataset.meta,'★★★★★ · 衍射 SPECTRO');
 b.reveal.show(hero,'pick-p1',media);
 assert.equal(b.element.dataset.live,'active');
 assert.equal(b.element.dataset.element,'Spectro');
 assert.ok([...b.timers.values()].length>0);
 [...b.timers.values()][0].fn();
 assert.equal(b.element.hidden,false);
 assert.equal(b.element.dataset.live,'active');
 b.reveal.show({id:'c',name:'椿',el:'Havoc'},'ban',{c:{art:'media/characters/c/art.png'}});
 assert.equal(b.element.dataset.live,'static');
 assert.equal(b.element.dataset.element,'ban');
 [...b.timers.values()].at(-1).fn();
 assert.equal(b.element.dataset.live,'active');
 assert.equal(b.element.dataset.element,'Spectro');
 b.reveal.restore({id:'klt',name:'珂莱塔',el:'Glacio',star:5},'pick-p2',{klt:{art:'media/characters/klt/art.png'}});
 assert.equal(b.element.dataset.live,'active');
 assert.equal(b.element.dataset.element,'Glacio');
 assert.equal(b.element.dataset.meta,'★★★★★ · 冷凝 GLACIO');
 b.reveal.stop();
 assert.equal(b.element.dataset.live,undefined);
 assert.equal(b.element.dataset.element,undefined);
 assert.equal(b.element.dataset.meta,undefined);
 assert.equal(b.element.hidden,true);
});

test('Ban 预览进入静态灰阶且不播语音；确认禁用时原地切换为“角色禁用”并可被重置清理',async()=>{
 const b=mountedReveal({duration:10});await b.reveal.unlock();
 const added=[];b.element.classList.add=c=>added.push(c);
 const hero={id:'car',name:'珂莱塔',el:'Glacio',star:5},media={car:{art:'media/characters/car/art.png',voice:'media/characters/car/voice.wav',voiceText:'台词'}};
 b.reveal.preview(hero,'ban-p1',media);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(b.element.hidden,false);
 assert.equal(b.element.dataset.kind,'ban-p1');
 assert.equal(b.element.dataset.live,'static');
 assert.equal(b.element.dataset.meta,'PENDING BAN · 准备禁用');
 assert.equal(b.element.querySelector('.reveal-badge').textContent,'A 方 禁用中');
 assert.equal(b.element.querySelector('.reveal-quote').textContent,'准备禁用 · 等待确认');
 assert.equal(b.sources.length,0);
 added.length=0;
 b.reveal.show(hero,'ban',media);
 assert.equal(b.element.dataset.kind,'ban');
 assert.equal(b.element.dataset.live,'static');
 assert.equal(b.element.dataset.meta,'BANNED · 本场禁用');
 assert.equal(b.element.querySelector('.reveal-badge').textContent,'角色禁用');
 assert.equal(b.element.querySelector('.reveal-quote').textContent,'本场禁用');
 assert.equal(added.includes('is-entering'),false);
 b.reveal.stop();
 assert.equal(b.element.hidden,true);
 assert.equal(b.element.dataset.meta,undefined);
});

test('file:// 无 WebGL 时按 object-position 对齐多层 2.5D 骨骼，且在重置与重载后持续驱动动效',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 let rafCb=null,nextId=1,now=100;
 function mkEl(tag,cls=''){
  const listeners=new Map(),styles=new Map(),classes=new Set(cls?cls.split(/\s+/).filter(Boolean):[]);
  return {
   tagName:tag.toUpperCase(),className:cls,hidden:false,dataset:{},children:[],listeners,complete:true,naturalWidth:0,naturalHeight:0,
   clientWidth:tag==='div'?1000:0,clientHeight:tag==='div'?600:0,offsetLeft:260,offsetTop:10,
   style:{setProperty(k,v){styles.set(k,v);},getPropertyValue(k){return styles.get(k)||'';},transform:'',transformOrigin:''},
   classList:{add(c){classes.add(c);},remove(c){classes.delete(c);},contains(c){return classes.has(c);}},
   setAttribute(){},getAttribute(k){return this[k]??null;},removeAttribute(k){delete this[k];},
   addEventListener(n,f){if(!listeners.has(n))listeners.set(n,[]);listeners.get(n).push(f);},
   emit(n){for(const f of (listeners.get(n)||[]))f();},
   appendChild(c){c.parentElement=this;this.children.push(c);return c;},
   insertBefore(c,ref){c.parentElement=this;const i=this.children.indexOf(ref);if(i>=0)this.children.splice(i,0,c);else this.children.push(c);return c;},
   querySelector(sel){return this._map?.get(sel)||this.children.find(c=>('.'+c.className.split(/\s+/).join('.')).includes(sel))||null;}
  };
 }
 const element=mkEl('div',''),visual=mkEl('div','reveal-visual'),art=mkEl('img','reveal-art'),movie=Object.assign(mkEl('video',''),{pause(){},load(){},play:()=>Promise.resolve()}),badge=mkEl('div','reveal-badge'),nameEl=mkEl('div','reveal-name'),enEl=mkEl('div','reveal-en'),quoteEl=mkEl('div','reveal-quote');
 element.clientWidth=1300;element.clientHeight=700;visual.clientWidth=980;visual.clientHeight=600;
 art.parentElement=visual;visual.children.push(art);
 element._map=new Map([['.reveal-art',art],['video',movie],['.reveal-visual',visual],['.reveal-badge',badge],['.reveal-name',nameEl],['.reveal-en',enEl],['.reveal-quote',quoteEl]]);
 const document={createElement:t=>mkEl(t),hidden:false,addEventListener(){}};
 const window={document,performance:{now:()=>now},requestAnimationFrame:fn=>{rafCb=fn;return nextId++;},cancelAnimationFrame:()=>{rafCb=null;},getComputedStyle:el=>el===art?{objectPosition:'right center'}:{},addEventListener(){},matchMedia:()=>({matches:false})};
 vm.runInNewContext(fs.readFileSync(require.resolve('../character-reveal.js'),'utf8'),{window,setTimeout:()=>1,clearTimeout(){}});
 const reveal=window.JiuyuCharacterReveal.mount(element);
 const hero={id:'car',name:'珂莱塔',en:'Carlotta',el:'Glacio',star:5,facePos:'50% 22%'};
 reveal.preview(hero,'pick-p1',{car:{art:'media/characters/car/art.png'}});
 art.naturalWidth=1000;art.naturalHeight=1000;art.emit('load');
 const stage=visual.querySelector('.reveal-live-stage');
 const chestX=parseFloat(stage.style.getPropertyValue('--chest-x'));
 assert.ok(chestX>60,'object-position right center 下 square 立绘中心应在右侧 >60%，实际: '+chestX);
 now=160;rafCb(160);now=950;rafCb(950);
 assert.equal(stage.classList.contains('is-js-live'),true);
 assert.ok(stage.style.transform.includes('perspective('));
 assert.ok(stage.querySelector('.reveal-rig-chest').style.transform.includes('scale('));
 assert.ok(stage.querySelector('.reveal-rig-sway').style.transform.includes('skew('));
 reveal.stop();
 assert.equal(stage.classList.contains('is-js-live'),false);
 assert.equal(stage.style.transform,'');
 reveal.restore(hero,'pick-p1',{car:{art:'media/characters/car/art.png'}});
 assert.equal(element.dataset.live,'active');
 assert.ok(rafCb,'重置后恢复选角必须重新启动 RAF 动效循环');
 now=1500;rafCb(1500);
 assert.equal(stage.classList.contains('is-js-live'),true);
});

test('WebGL 上下文临时丢失（后台标签页回收）不会永久禁用 Live2D，恢复上下文后可重新就绪',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 let rafCb=null,lost=false;
 function mkEl(tag,cls=''){
  const listeners=new Map(),classes=new Set(cls?cls.split(/\s+/).filter(Boolean):[]);
  const obj={
   tagName:tag.toUpperCase(),className:cls,hidden:false,dataset:{},children:[],listeners,complete:true,naturalWidth:512,naturalHeight:512,
   clientWidth:980,clientHeight:600,offsetLeft:0,offsetTop:0,width:980,height:600,
   style:{setProperty(){},getPropertyValue(){return '';},transform:'',transformOrigin:''},
   classList:{add(c){classes.add(c);},remove(c){classes.delete(c);},contains(c){return classes.has(c);}},
   setAttribute(){},getAttribute(k){return this[k]??null;},removeAttribute(k){delete this[k];},
   addEventListener(n,f){if(!listeners.has(n))listeners.set(n,[]);listeners.get(n).push(f);},
   emit(n,ev={}){for(const f of (listeners.get(n)||[]))f(ev);},
   appendChild(c){c.parentElement=this;this.children.push(c);return c;},
   insertBefore(c){c.parentElement=this;this.children.push(c);return c;},
   querySelector(sel){return this._map?.get(sel)||this.children.find(c=>('.'+c.className.split(/\s+/).join('.')).includes(sel))||null;}
  };
  if(tag==='canvas'){
   obj.getContext=(kind)=>{
    if(kind==='2d')return {clearRect(){},drawImage(){},getImageData:()=>({data:new Uint8ClampedArray(160*160*4).fill(200)}),setTransform(){},save(){},restore(){},createRadialGradient:()=>({addColorStop(){}}),fillRect(){},translate(){},rotate(){},setLineDash(){},beginPath(){},arc(){},stroke(){},fill(){}};
    return {
     isContextLost:()=>lost,VERTEX_SHADER:1,FRAGMENT_SHADER:2,COMPILE_STATUS:3,LINK_STATUS:4,TEXTURE_2D:5,TEXTURE_WRAP_S:6,TEXTURE_WRAP_T:7,CLAMP_TO_EDGE:8,TEXTURE_MIN_FILTER:9,TEXTURE_MAG_FILTER:10,LINEAR:11,TEXTURE0:12,TEXTURE1:13,UNPACK_PREMULTIPLY_ALPHA_WEBGL:14,RGBA:15,UNSIGNED_BYTE:16,ARRAY_BUFFER:17,STREAM_DRAW:18,FLOAT:19,COLOR_BUFFER_BIT:20,BLEND:21,ONE:22,ONE_MINUS_SRC_ALPHA:23,TRIANGLE_STRIP:24,
     createShader:()=>({}),shaderSource(){},compileShader(){},getShaderParameter:()=>!lost,deleteShader(){},
     createProgram:()=>({}),attachShader(){},linkProgram(){},getProgramParameter:()=>!lost,
     createBuffer:()=>({}),createTexture:()=>({}),bindTexture(){},texParameteri(){},
     getAttribLocation:()=>0,getUniformLocation:()=>({}),activeTexture(){},pixelStorei(){},texImage2D(){},
     viewport(){},clearColor(){},clear(){},useProgram(){},enable(){},blendFunc(){},bindBuffer(){},bufferData(){},enableVertexAttribArray(){},vertexAttribPointer(){},uniform1i(){},uniform1f(){},uniform2f(){},uniform3f(){},drawArrays(){}
    };
   };
  }
  return obj;
 }
 const element=mkEl('div',''),visual=mkEl('div','reveal-visual'),art=mkEl('img','reveal-art'),movie=Object.assign(mkEl('video',''),{pause(){},load(){},play:()=>Promise.resolve()}),badge=mkEl('div','reveal-badge'),nameEl=mkEl('div','reveal-name'),enEl=mkEl('div','reveal-en'),quoteEl=mkEl('div','reveal-quote');
 art.parentElement=visual;visual.children.push(art);
 element._map=new Map([['.reveal-art',art],['video',movie],['.reveal-visual',visual],['.reveal-badge',badge],['.reveal-name',nameEl],['.reveal-en',enEl],['.reveal-quote',quoteEl]]);
 const document={createElement:t=>mkEl(t),hidden:false,addEventListener(){}};
 const window={document,performance:{now:()=>100},requestAnimationFrame:fn=>{rafCb=fn;return 1;},cancelAnimationFrame(){},getComputedStyle:()=>({objectPosition:'right center'}),addEventListener(){},matchMedia:()=>({matches:false})};
 vm.runInNewContext(fs.readFileSync(require.resolve('../character-reveal.js'),'utf8'),{window,setTimeout:()=>1,clearTimeout(){}});
 const reveal=window.JiuyuCharacterReveal.mount(element);
 const stage=visual.querySelector('.reveal-live-stage'),cv=stage.querySelector('.reveal-live-canvas');
 const hero1={id:'jx',name:'今汐',el:'Spectro',star:5},hero2={id:'cl',name:'长离',el:'Fusion',star:5};
 reveal.preview(hero1,'pick-p1',{jx:{art:'media/characters/jx/art.png'}});
 assert.equal(cv.classList.contains('is-live-ready'),true);
 // 模拟后台标签页丢失 WebGL 上下文，且在恢复前收到新角色
 lost=true;let prevented=false;cv.emit('webglcontextlost',{preventDefault(){prevented=true;}});
 assert.equal(prevented,true);assert.equal(cv.classList.contains('is-live-ready'),false);
 reveal.preview(hero2,'pick-p2',{cl:{art:'media/characters/cl/art.png'}});
 assert.equal(cv.classList.contains('is-live-ready'),false);
 // 模拟恢复前台后 WebGL 上下文恢复，下一帧自动重传纹理并恢复 is-live-ready
 lost=false;cv.emit('webglcontextrestored');
 assert.ok(rafCb);rafCb(200);
 assert.equal(cv.classList.contains('is-live-ready'),true);
});
