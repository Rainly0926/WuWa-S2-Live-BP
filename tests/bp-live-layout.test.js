const test=require('node:test'),assert=require('node:assert/strict');
const {create,shouldMute}=require('../bp-live-layout.js');
function parent(){return {children:[],appendChild(n){n.parentNode?.removeChild(n);this.children.push(n);n.parentNode=this;},removeChild(n){this.children.splice(this.children.indexOf(n),1);},insertBefore(n,next){n.parentNode?.removeChild(n);this.children.splice(this.children.indexOf(next),0,n);n.parentNode=this;}};}
test('BP leaves the live feed in the match scene and preserves its connection across scene changes',()=>{
 const home=parent(),host=parent(),stack={nextSibling:null},after={};home.appendChild(stack);home.appendChild(after);stack.nextSibling=after;
 const video={stream:'same connection'};stack.video=video;
 const layout=create(stack,host);layout.setScene('bp');assert.equal(stack.parentNode,home);assert.equal(host.hidden,true);
 layout.setScene('ready');assert.equal(stack.parentNode,home);assert.deepEqual(home.children,[stack,after]);assert.equal(host.hidden,true);assert.equal(stack.video,video);
 layout.setScene('versus');assert.equal(host.hidden,true);assert.equal(stack.parentNode,home);assert.equal(stack.video,video);
});
test('live audio is muted in BP and versus, and only enabled for the active feed in match scene',()=>{
 for(const scene of ['bp','versus'])for(const player of [1,2])assert.equal(shouldMute(scene,true,1,player),true);
 assert.equal(shouldMute('ready',true,1,1),false);assert.equal(shouldMute('ready',true,1,2),true);
 assert.equal(shouldMute('ready',false,1,1),true);assert.equal(shouldMute('ready',true,2,2),false);
});
test('纯净输出时 BP 内嵌画面不截获点击，使播出页可启用音频',()=>{
 const {configureOutput}=require('../bp-live-layout.js'),iframe={style:{pointerEvents:''}};
 configureOutput(iframe,true);assert.equal(iframe.style.pointerEvents,'none');
 configureOutput(iframe,false);assert.equal(iframe.style.pointerEvents,'');
});
