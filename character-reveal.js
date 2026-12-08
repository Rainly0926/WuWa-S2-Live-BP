(function(root){
 'use strict';
 const safe=(s,ext)=>typeof s==='string'&&new RegExp('^media/characters/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+\\.(?:'+ext+')$','i').test(s)?s:'';
 function mediaFor(character,registry){const m=registry?.[character?.id]||{};const art=safe(m.art,'png|webp|jpg|jpeg'),voice=safe(m.voice,'mp3|wav|ogg|m4a'),video=safe(m.video,'mp4|webm');return {art,voice,video,voiceText:typeof m.voiceText==='string'?m.voiceText:'',kind:video?'video':art?'artwork-motion':'fallback-motion'};}
 function createLifecycle({schedule=setTimeout,cancel=clearTimeout,onEnd=()=>{}}={}){
  let token=0,timer=null,running=false;
  function stop(){token++;if(timer!==null)cancel(timer);timer=null;running=false;}
  return {start(ms){stop();running=true;const id=token;timer=schedule(()=>{if(id!==token||!running)return;stop();onEnd();},ms);return id;},extend(id,ms){if(id!==token||!running)return;if(timer!==null)cancel(timer);timer=schedule(()=>{if(id!==token||!running)return;stop();onEnd();},ms);},valid:id=>running&&id===token,active:()=>running,stop};
 }
 if(typeof module==='object'&&module.exports){module.exports={mediaFor,createLifecycle};return;}

 const clamp=(v,lo,hi)=>v<lo?lo:v>hi?hi:v;
 const smoothstep=(e0,e1,x)=>{const t=clamp((x-e0)/(e1-e0),0,1);return t*t*(3-2*t);};

 const ELEMENT_THEMES={
  Spectro:{
   cn:'衍射',en:'SPECTRO',
   tint:[1.0,.90,.55],
   core:'rgba(255,232,158,',
   mid:'rgba(255,204,92,',
   ring:'rgba(255,222,130,',
   ray:'rgba(255,238,180,',
   particles:['rgba(255,236,168,','rgba(255,210,105,','rgba(255,248,215,']
  },
  Havoc:{
   cn:'湮灭',en:'HAVOC',
   tint:[.96,.52,.88],
   core:'rgba(244,122,210,',
   mid:'rgba(186,68,228,',
   ring:'rgba(232,110,218,',
   ray:'rgba(220,96,235,',
   particles:['rgba(248,138,212,','rgba(202,102,245,','rgba(255,182,232,']
  },
  Fusion:{
   cn:'热熔',en:'FUSION',
   tint:[1.0,.62,.36],
   core:'rgba(255,148,88,',
   mid:'rgba(255,94,42,',
   ring:'rgba(255,162,96,',
   ray:'rgba(255,132,72,',
   particles:['rgba(255,168,96,','rgba(255,106,56,','rgba(255,216,148,']
  },
  Glacio:{
   cn:'冷凝',en:'GLACIO',
   tint:[.55,.92,1.0],
   core:'rgba(128,236,255,',
   mid:'rgba(48,178,255,',
   ring:'rgba(142,238,255,',
   ray:'rgba(110,224,255,',
   particles:['rgba(156,242,255,','rgba(82,202,255,','rgba(220,250,255,']
  },
  Aero:{
   cn:'气动',en:'AERO',
   tint:[.58,.98,.82],
   core:'rgba(126,246,204,',
   mid:'rgba(46,208,168,',
   ring:'rgba(138,244,208,',
   ray:'rgba(118,238,196,',
   particles:['rgba(148,248,212,','rgba(88,226,186,','rgba(216,252,236,']
  },
  Electro:{
   cn:'导电',en:'ELECTRO',
   tint:[.78,.62,1.0],
   core:'rgba(196,158,255,',
   mid:'rgba(138,88,255,',
   ring:'rgba(188,148,255,',
   ray:'rgba(176,132,255,',
   particles:['rgba(204,168,255,','rgba(154,112,255,','rgba(232,214,255,']
  }
 };

 function resolveCharacterMeta(character){
  const fromId=character?.id&&root.CHAR_BY_ID?.[character.id];
  const fromName=character?.name&&root.CHAR_BY_NAME?.[character.name];
  const ref=fromId||fromName||{};
  const elKey=character?.el||ref.el||'Aero';
  const theme=ELEMENT_THEMES[elKey]?elKey:'Aero';
  const star=Number(character?.star||ref.star)||5;
  const facePos=character?.facePos||ref.facePos||'center 24%';
  return {el:theme,theme:ELEMENT_THEMES[theme],star,facePos};
 }

 // Separable box blur on float array for fast 2.5D depth/sway/torso map generation (~1ms)
 function blurField(src,w,h,radius,passes=2){
  let a=src,b=new Float32Array(w*h);
  const inv=1/(radius*2+1);
  for(let p=0;p<passes;p++){
   for(let y=0;y<h;y++){
    const row=y*w;let acc=0;
    for(let dx=-radius;dx<=radius;dx++)acc+=a[row+clamp(dx,0,w-1)];
    for(let x=0;x<w;x++){
     b[row+x]=acc*inv;
     acc+=a[row+clamp(x+radius+1,0,w-1)]-a[row+clamp(x-radius,0,w-1)];
    }
   }
   for(let x=0;x<w;x++){
    let acc=0;
    for(let dy=-radius;dy<=radius;dy++)acc+=b[clamp(dy,0,h-1)*w+x];
    for(let y=0;y<h;y++){
     a[y*w+x]=acc*inv;
     acc+=b[clamp(y+radius+1,0,h-1)*w+x]-b[clamp(y-radius,0,h-1)*w+x];
    }
   }
  }
  return a;
 }

 const VERT_SRC=`
  attribute vec2 aPos;
  attribute vec2 aUv;
  varying vec2 vTexCoord;
  void main(){
   vTexCoord=aUv;
   gl_Position=vec4(aPos,0.0,1.0);
  }
 `;

 const FRAG_SRC=`
  precision mediump float;
  varying vec2 vTexCoord;
  uniform sampler2D uImage;
  uniform sampler2D uMap;
  uniform float uTime;
  uniform vec2 uAnchor;
  uniform vec2 uFace;
  uniform vec2 uOrbit;
  uniform float uBreath;
  uniform float uIntensity;
  uniform float uLockBoost;
  uniform vec3 uTint;

  void main(){
   vec2 baseUv=vTexCoord;
   vec4 mapSample=texture2D(uMap,clamp(baseUv,0.002,0.998));
   float depth=mapSample.r;
   float sway=mapSample.g;
   float torso=mapSample.a;

   // Face-protection rig: keeps facial features razor-sharp while allowing gentle head/neck poise
   vec2 faceDelta=(baseUv-uFace)*vec2(1.25,1.05);
   float faceShield=exp(-dot(faceDelta,faceDelta)*28.0);
   float rigFreedom=1.0-faceShield*0.86;

   // 1. Multi-plane 3D camera parallax (foreground subject separates from background dragon/scenery)
   vec2 parallax=uOrbit*(0.56-depth)*(1.25*uIntensity)*(0.35+0.65*rigFreedom);

   // 2. Live2D torso breathing expansion + shoulder lift + subtle head counter-poise
   vec2 rel=baseUv-uAnchor;
   vec2 breathPull=-rel*vec2(0.0095,0.0135)*(uBreath*torso*rigFreedom*uIntensity);
   float shoulderLift=-uBreath*0.0042*torso*uIntensity;
   float headPoise=-sin(uTime*1.45-0.35)*0.0014*faceShield*uIntensity;
   float buoyancy=-sin(uTime*1.45)*0.0028*(0.28+0.72*depth)*uIntensity;

   // 3. Multi-octave Live2D hair, ribbon, cape & foliage flow
   float phase1=baseUv.y*6.6-uTime*2.15+baseUv.x*3.2;
   float phase2=baseUv.y*11.2-uTime*3.20-baseUv.x*2.4;
   float phase3=baseUv.x*5.8-uTime*1.65+baseUv.y*2.7;
   float flutter=sin(baseUv.y*16.0-uTime*4.2+baseUv.x*5.0)*0.30;
   vec2 breeze=vec2(
    sin(phase1)*0.0036+cos(phase2)*0.0014+flutter*0.0009,
    sin(phase3)*0.0022+cos(uTime*1.50+baseUv.x*8.2)*0.0010
   )*sway*rigFreedom*uIntensity*(1.0+uLockBoost*0.45);

   // 4. Lock-in resonance shockwave ripple radiating from chest anchor
   float distAnchor=length(rel*vec2(1.15,1.0));
   float shockRing=exp(-pow(distAnchor-(1.0-uLockBoost)*0.85,2.0)*70.0)*uLockBoost;
   vec2 shockPush= normalize(rel+vec2(0.0001))*shockRing*0.0042*rigFreedom;

   vec2 uv=baseUv+parallax+breathPull+vec2(0.0,shoulderLift+headPoise+buoyancy)+breeze+shockPush;

   // Seamless anti-smear border feathering
   float edgeMask=smoothstep(0.0,0.006,uv.x)
                 *smoothstep(1.0,0.994,uv.x)
                 *smoothstep(0.0,0.006,uv.y)
                 *smoothstep(1.0,0.994,uv.y);
   vec2 safeUv=clamp(uv,0.001,0.999);

   vec4 tex=texture2D(uImage,safeUv);
   vec4 localMap=texture2D(uMap,safeUv);
   float alpha=tex.a*edgeMask;

   // Elemental resonance shimmer, rim glow & diagonal light sweep (premultiplied-alpha safe)
   float pulse=0.5+0.5*sin(uTime*2.10);
   float sweepPos=mod(uTime*0.28,2.5)-0.55;
   float sweep=exp(-pow((uv.x*0.72+uv.y*0.52)-sweepPos,2.0)*13.0);
   float rim=clamp(localMap.g*(1.0-localMap.r*0.55),0.0,1.0);
   float glowWeight=localMap.b*(0.065+0.115*pulse)+localMap.b*sweep*0.22+shockRing*0.42;
   vec3 rgb=tex.rgb*edgeMask;
   vec3 elementalRim=uTint*alpha*(rim*(0.055+0.055*pulse)+sweep*0.065+shockRing*0.28);
   rgb+=tex.rgb*edgeMask*glowWeight+elementalRim;

   gl_FragColor=vec4(rgb,alpha);
  }
 `;

 function parseObjectPos(str,defX=.6,defY=.5){
  if(!str||typeof str!=='string')return [defX,defY];
  const tokens=str.trim().split(/\s+/);
  const toFrac=(tok,def)=>{
   if(!tok)return def;
   if(tok==='left'||tok==='top')return 0;
   if(tok==='right'||tok==='bottom')return 1;
   if(tok==='center')return .5;
   if(tok.endsWith('%'))return clamp(parseFloat(tok)/100,0,1);
   return def;
  };
  return [toFrac(tokens[0],defX),toFrac(tokens[1],defY)];
 }

 function createLiveEngine(element,art){
  const motionReduced=()=>!!root.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const syncLiveDataset=kind=>{if(element?.dataset)element.dataset.live=(kind==='ban'||motionReduced())?'static':'active';};
  const noop={setSrc(_src,kind){syncLiveDataset(kind);},setState(kind){syncLiveDataset(kind);},triggerLock(){},stop(){}};
  if(!art||typeof root.document==='undefined'||typeof root.requestAnimationFrame!=='function')return noop;
  const doc=root.document;
  const visual=element.querySelector('.reveal-visual')||art.parentElement;
  let stage=element.querySelector('.reveal-live-stage');
  if(!stage&&visual&&typeof doc.createElement==='function'){
   stage=doc.createElement('div');
   stage.className='reveal-live-stage';
   if(art.parentElement===visual)visual.insertBefore(stage,art);
   else visual.appendChild(stage);
   stage.appendChild(art);
  }
  if(!stage)stage=visual;

  let rigBacklight=stage?.querySelector?.('.reveal-rig-backlight');
  if(!rigBacklight&&stage&&typeof doc.createElement==='function'){
   rigBacklight=doc.createElement('img');
   rigBacklight.className='reveal-rig-layer reveal-rig-backlight';
   rigBacklight.alt='';
   rigBacklight.setAttribute('aria-hidden','true');
   if(art.parentElement===stage)stage.insertBefore(rigBacklight,art);
   else stage.appendChild(rigBacklight);
  }
  let rigChest=stage?.querySelector?.('.reveal-rig-chest');
  if(!rigChest&&stage&&typeof doc.createElement==='function'){
   rigChest=doc.createElement('img');
   rigChest.className='reveal-rig-layer reveal-rig-chest';
   rigChest.alt='';
   rigChest.setAttribute('aria-hidden','true');
   stage.appendChild(rigChest);
  }
  let rigSway=stage?.querySelector?.('.reveal-rig-sway');
  if(!rigSway&&stage&&typeof doc.createElement==='function'){
   rigSway=doc.createElement('img');
   rigSway.className='reveal-rig-layer reveal-rig-sway';
   rigSway.alt='';
   rigSway.setAttribute('aria-hidden','true');
   stage.appendChild(rigSway);
  }
  let rigSheen=stage?.querySelector?.('.reveal-rig-sheen');
  if(!rigSheen&&stage&&typeof doc.createElement==='function'){
   rigSheen=doc.createElement('div');
   rigSheen.className='reveal-rig-sheen';
   rigSheen.setAttribute('aria-hidden','true');
   stage.appendChild(rigSheen);
  }

  let canvas=element.querySelector('.reveal-live-canvas');
  if(!canvas&&stage&&typeof doc.createElement==='function'){
   canvas=doc.createElement('canvas');
   canvas.className='reveal-live-canvas';
   canvas.setAttribute('aria-hidden','true');
   stage.appendChild(canvas);
  }
  let particlesCanvas=element.querySelector('.reveal-particles');
  if(!particlesCanvas&&typeof doc.createElement==='function'){
   particlesCanvas=doc.createElement('canvas');
   particlesCanvas.className='reveal-particles';
   particlesCanvas.setAttribute('aria-hidden','true');
   element.insertBefore(particlesCanvas,element.querySelector('.reveal-info')||null);
  }

  let gl=null,prog=null,posBuf=null,uvBuf=null,imgTex=null,mapTex=null,uniforms=null;
  let glDisabled=false,rafId=null,startAt=null,lockStartAt=null,currentSrc='',loadedSrc='',pendingToken=0;
  let mode='pick-p1',intensity=1,posX=.6,posY=.5,imgW=1300,imgH=1080,anchor=[.5,.46],faceCenter=[.5,.24];
  let currentMeta=resolveCharacterMeta(null);
  const mapCache=new Map();

  const pCtx=particlesCanvas?.getContext?.('2d')||null;
  const particles=Array.from({length:42},(_,i)=>({
   x:((i*67+13)%100)/100,
   y:((i*43+29)%100)/100,
   r:i%5===0?3.8:1.5+(i%4)*.65,
   vy:.022+(i%6)*.0085,
   vx:((i%5)-2)*.0055,
   phase:i*1.17,
   twinkle:1.6+(i%5)*.52,
   layer:i%3 // 0: far bokeh, 1: mid mote, 2: foreground spark
  }));
  const burstSparks=Array.from({length:24},(_,i)=>{
   const ang=(i/24)*Math.PI*2+(i%3)*.12;
   const spd=.18+(i%5)*.065;
   return {cos:Math.cos(ang),sin:Math.sin(ang),spd,r:2.0+(i%3)*.9};
  });

  let heroStageX=.70,heroStageY=.42;
  function clearLiveReady(){
   art.classList?.remove('is-live-ready');
   canvas?.classList?.remove('is-live-ready');
   stage?.classList?.remove('is-webgl-active');
  }
  function setLiveReady(){
   art.classList?.add('is-live-ready');
   canvas?.classList?.add('is-live-ready');
   stage?.classList?.add('is-webgl-active');
  }
  function syncRigSources(src,meta){
   const [fx,fy]=parseObjectPos(meta?.facePos,.52,.25);
   const cxRaw=clamp(fx,.36,.68),cyRaw=clamp(fy+.18,.34,.58);
   let sfx=fx,sfy=fy,scx=cxRaw,scy=cyRaw;
   const sw=stage?.clientWidth||visual?.clientWidth||0,sh=stage?.clientHeight||visual?.clientHeight||0;
   const nw=art?.naturalWidth||0,nh=art?.naturalHeight||0;
   if(sw>0&&sh>0&&nw>0&&nh>0){
    const [opx,opy]=parseObjectPos(root.getComputedStyle?.(art)?.objectPosition,.6,.5);
    const scale=Math.min(sw/nw,sh/nh),rw=nw*scale,rh=nh*scale;
    const rx=(sw-rw)*opx,ry=(sh-rh)*opy;
    sfx=clamp((rx+fx*rw)/sw,.08,.94);
    sfy=clamp((ry+fy*rh)/sh,.08,.90);
    scx=clamp((rx+cxRaw*rw)/sw,.10,.92);
    scy=clamp((ry+cyRaw*rh)/sh,.12,.88);
   }else{
    const [opx,opy]=parseObjectPos(root.getComputedStyle?.(art)?.objectPosition,.6,.5);
    sfx=clamp(opx*.32+fx*.68,.12,.92);
    scx=clamp(opx*.32+cxRaw*.68,.14,.90);
    sfy=clamp(opy*.10+fy*.90,.12,.86);
    scy=clamp(opy*.10+cyRaw*.90,.16,.84);
   }
   heroStageX=scx;heroStageY=scy;
   if(stage?.style){
    stage.style.setProperty?.('--face-x',(sfx*100).toFixed(1)+'%');
    stage.style.setProperty?.('--face-y',(sfy*100).toFixed(1)+'%');
    stage.style.setProperty?.('--chest-x',(scx*100).toFixed(1)+'%');
    stage.style.setProperty?.('--chest-y',(scy*100).toFixed(1)+'%');
    stage.style.transformOrigin=`${(scx*100).toFixed(1)}% ${(scy*100).toFixed(1)}%`;
   }
   for(const layer of [rigBacklight,rigChest,rigSway]){
    if(!layer)continue;
    const cur=typeof layer.getAttribute==='function'?layer.getAttribute('src'):layer.src;
    if(src){if(cur!==src)layer.src=src;layer.hidden=false;}
    else{layer.removeAttribute?.('src');layer.hidden=true;}
   }
  }

  function compileShader(g,type,src){
   const s=g.createShader(type);
   g.shaderSource(s,src);
   g.compileShader(s);
   if(!g.getShaderParameter(s,g.COMPILE_STATUS)){g.deleteShader(s);return null;}
   return s;
  }

  function makeTex(g){
   const t=g.createTexture();
   g.bindTexture(g.TEXTURE_2D,t);
   g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);
   g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);
   g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);
   g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);
   return t;
  }

  function initGL(){
   if(glDisabled||!canvas||typeof canvas.getContext!=='function')return false;
   if(gl&&!gl.isContextLost())return true;
   try{
    gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true,powerPreference:'default'})
     ||canvas.getContext('experimental-webgl',{alpha:true,premultipliedAlpha:true,antialias:true});
    if(!gl){glDisabled=true;return false;}
    if(typeof gl.isContextLost==='function'&&gl.isContextLost()){gl=null;return false;}
    const vs=compileShader(gl,gl.VERTEX_SHADER,VERT_SRC);
    const fs=compileShader(gl,gl.FRAGMENT_SHADER,FRAG_SRC);
    if(!vs||!fs){glDisabled=true;gl=null;return false;}
    prog=gl.createProgram();
    gl.attachShader(prog,vs);
    gl.attachShader(prog,fs);
    gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS)){glDisabled=true;gl=null;return false;}
    posBuf=gl.createBuffer();
    uvBuf=gl.createBuffer();
    imgTex=makeTex(gl);
    mapTex=makeTex(gl);
    uniforms={
     aPos:gl.getAttribLocation(prog,'aPos'),
     aUv:gl.getAttribLocation(prog,'aUv'),
     uImage:gl.getUniformLocation(prog,'uImage'),
     uMap:gl.getUniformLocation(prog,'uMap'),
     uTime:gl.getUniformLocation(prog,'uTime'),
     uAnchor:gl.getUniformLocation(prog,'uAnchor'),
     uFace:gl.getUniformLocation(prog,'uFace'),
     uOrbit:gl.getUniformLocation(prog,'uOrbit'),
     uBreath:gl.getUniformLocation(prog,'uBreath'),
     uIntensity:gl.getUniformLocation(prog,'uIntensity'),
     uLockBoost:gl.getUniformLocation(prog,'uLockBoost'),
     uTint:gl.getUniformLocation(prog,'uTint')
    };
    return true;
   }catch(_){
    glDisabled=true;gl=null;return false;
   }
  }

  canvas?.addEventListener?.('webglcontextlost',e=>{
   e.preventDefault();gl=null;loadedSrc='';clearLiveReady();
  });
  canvas?.addEventListener?.('webglcontextrestored',()=>{
   gl=null;loadedSrc='';if(!element.hidden&&mode!=='ban')ensureLoop();
  });

  function buildMotionMap(img,srcKey,meta){
   const cacheKey=srcKey+'|'+(meta?.facePos||'');
   if(mapCache.has(cacheKey))return mapCache.get(cacheKey);
   const N=160,total=N*N;
   const prep=doc.createElement('canvas');prep.width=N;prep.height=N;
   const ctx=prep.getContext('2d');
   ctx.clearRect(0,0,N,N);
   ctx.drawImage(img,0,0,N,N);
   const data=ctx.getImageData(0,0,N,N).data;

   const alpha=new Float32Array(total),lum=new Float32Array(total),sat=new Float32Array(total);
   let sumX=0,sumY=0,sumW=0,topX=0,topW=0;
   for(let y=0;y<N;y++){
    const yn=y/N;
    for(let x=0;x<N;x++){
     const xn=x/N,i=y*N+x,o=i*4;
     const a=data[o+3]/255,r=data[o]/255,g=data[o+1]/255,b=data[o+2]/255;
     alpha[i]=a;
     lum[i]=0.299*r+0.587*g+0.114*b;
     sat[i]=Math.max(r,g,b)-Math.min(r,g,b);
     if(a>.5){
      const w=a*(1-0.25*Math.abs(yn-.45));
      sumX+=xn*w;sumY+=yn*w;sumW+=w;
      if(yn>.10&&yn<.42){
       const tw=a*Math.exp(-Math.pow((yn-.24)/.12,2));
       topX+=xn*tw;topW+=tw;
      }
     }
    }
   }
   const cx=sumW>1?clamp(sumX/sumW,.28,.72):.5;
   const cy=sumW>1?clamp(sumY/sumW,.30,.68):.46;
   const [,parsedFaceY]=parseObjectPos(meta?.facePos,.5,.24);
   const faceX=topW>.5?clamp(topX/topW,.30,.70):cx;
   const faceY=clamp(parsedFaceY,.15,.40);
   const chestAnchor=[cx,clamp(Math.max(cy,faceY+.16),.34,.64)];

   const solid=blurField(new Float32Array(alpha),N,N,7,2);
   const depthRaw=new Float32Array(total),swayRaw=new Float32Array(total),glowRaw=new Float32Array(total),torsoRaw=new Float32Array(total);
   for(let y=0;y<N;y++){
    const yn=y/N;
    for(let x=0;x<N;x++){
     const xn=x/N,i=y*N+x,a=alpha[i];
     const dx=(xn-cx)*1.12,dy=yn-cy;
     const dist=Math.hypot(dx,dy);
     const dome=Math.exp(-dist*dist*2.2);
     const aerial=(1-smoothstep(.64,.96,lum[i]))*(.32+.68*yn)+sat[i]*.28;
     depthRaw[i]=clamp(solid[i]*.48+aerial*.28+dome*.36,0,1);

     const fdx=(xn-faceX)*1.3,fdy=(yn-faceY)*1.1;
     const faceKeep=Math.exp(-(fdx*fdx+fdy*fdy)*24);

     const radialEdge=smoothstep(.12,.46,dist);
     const fringe=(a>.02&&a<.96)?.75:0;
     const lowerFlow=smoothstep(.36,.88,yn)*.45;
     swayRaw[i]=a>.015?clamp((.14+.86*Math.max(radialEdge,Math.max(fringe*.88,lowerFlow)))*(1-faceKeep*.82),0,1):.40;

     const tdx=(xn-chestAnchor[0])*1.25,tdy=(yn-chestAnchor[1])*1.15;
     const bottomDamp=smoothstep(.98,.84,yn);
     torsoRaw[i]=clamp(Math.exp(-(tdx*tdx+tdy*tdy)*4.2)*solid[i]*bottomDamp,0,1);

     glowRaw[i]=(lum[i]>.60&&a>.15)?((lum[i]-.60)/.40)*a*(.65+.35*sat[i]):0;
    }
   }
   const depth=blurField(depthRaw,N,N,8,2);
   const sway=blurField(swayRaw,N,N,6,2);
   const glow=blurField(glowRaw,N,N,3,1);
   const torso=blurField(torsoRaw,N,N,6,2);
   const bytes=new Uint8Array(total*4);
   for(let i=0;i<total;i++){
    const o=i*4;
    bytes[o]=Math.round(clamp(depth[i],0,1)*255);
    bytes[o+1]=Math.round(clamp(sway[i],0,1)*255);
    bytes[o+2]=Math.round(clamp(glow[i],0,1)*255);
    bytes[o+3]=Math.round(clamp(torso[i],0,1)*255);
   }
   const result={N,bytes,anchor:chestAnchor,face:[faceX,faceY]};
   if(mapCache.size>=24)mapCache.delete(mapCache.keys().next().value);
   mapCache.set(cacheKey,result);
   return result;
  }

  function uploadCurrentImage(src){
   const token=++pendingToken;
   if(!art.complete||!art.naturalWidth)return;
   try{
    if(!initGL())return;
    const stylePos=root.getComputedStyle?.(art)?.objectPosition;
    [posX,posY]=parseObjectPos(stylePos,.6,.5);
    imgW=art.naturalWidth;imgH=art.naturalHeight;
    const map=buildMotionMap(art,src,currentMeta);
    if(token!==pendingToken||!gl||gl.isContextLost())return;
    anchor=map.anchor;
    faceCenter=map.face;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,imgTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,art);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,mapTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,map.N,map.N,0,gl.RGBA,gl.UNSIGNED_BYTE,map.bytes);

    loadedSrc=src;
    setLiveReady();
   }catch(_){
    glDisabled=true;
    clearLiveReady();
   }
  }

  function updateQuad(cw,ch){
   const scale=Math.min(cw/imgW,ch/imgH)*.968;
   const dw=imgW*scale,dh=imgH*scale;
   const ox=(cw-dw)*posX,oy=(ch-dh)*posY;
   const pad=.036;
   const x0=(ox-dw*pad)/cw*2-1,x1=(ox+dw*(1+pad))/cw*2-1;
   const y0=1-(oy+dh*(1+pad))/ch*2,y1=1-(oy-dh*pad)/ch*2;

   gl.bindBuffer(gl.ARRAY_BUFFER,posBuf);
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([x0,y0,x1,y0,x0,y1,x1,y1]),gl.STREAM_DRAW);
   gl.enableVertexAttribArray(uniforms.aPos);
   gl.vertexAttribPointer(uniforms.aPos,2,gl.FLOAT,false,0,0);

   gl.bindBuffer(gl.ARRAY_BUFFER,uvBuf);
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-pad,1+pad,1+pad,1+pad,-pad,-pad,1+pad,-pad]),gl.STREAM_DRAW);
   gl.enableVertexAttribArray(uniforms.aUv);
   gl.vertexAttribPointer(uniforms.aUv,2,gl.FLOAT,false,0,0);
  }

  function renderAtmosphereAndParticles(t,dt,ban,lockBoost){
   if(!pCtx||!particlesCanvas)return;
   if(ban||motionReduced()||element.hidden){
    if(particlesCanvas.width&&particlesCanvas.height)pCtx.clearRect(0,0,particlesCanvas.width,particlesCanvas.height);
    return;
   }
   const dpr=Math.min(root.devicePixelRatio||1,1.5);
   const cw=Math.max(1,Math.round(element.clientWidth||1280));
   const ch=Math.max(1,Math.round(element.clientHeight||720));
   const pw=Math.round(cw*dpr),ph=Math.round(ch*dpr);
   if(particlesCanvas.width!==pw||particlesCanvas.height!==ph){particlesCanvas.width=pw;particlesCanvas.height=ph;}
   pCtx.setTransform(dpr,0,0,dpr,0,0);
   pCtx.clearRect(0,0,cw,ch);

   const th=currentMeta.theme||ELEMENT_THEMES.Aero;
   const visRatioX=visual&&element&&element.clientWidth?((visual.offsetLeft||0)+visual.clientWidth*heroStageX)/element.clientWidth:.68;
   const visRatioY=visual&&element&&element.clientHeight?((visual.offsetTop||0)+visual.clientHeight*heroStageY)/element.clientHeight:.46;
   const cx=cw*clamp(visRatioX,.45,.86)+Math.sin(t*.72)*14;
   const cy=ch*clamp(visRatioY,.24,.72)+Math.cos(t*.54)*10;
   const baseR=Math.min(cw,ch)*(.44+Math.sin(t*1.65)*.025+lockBoost*.08);

   pCtx.save();
   pCtx.globalCompositeOperation='screen';

   // 1. Volumetric elemental backlight halo behind character
   const halo=pCtx.createRadialGradient(cx,cy,baseR*.05,cx,cy,baseR*1.18);
   const haloAlpha=.26+Math.sin(t*1.8)*.055+lockBoost*.28;
   halo.addColorStop(0,th.core+(haloAlpha*1.25).toFixed(3)+')');
   halo.addColorStop(.45,th.mid+(haloAlpha*.68).toFixed(3)+')');
   halo.addColorStop(1,th.mid+'0)');
   pCtx.fillStyle=halo;
   pCtx.fillRect(0,0,cw,ch);

   // 2. Rotating Wuthering Waves resonance astrolabe / tacet ring behind silhouette
   pCtx.save();
   pCtx.translate(cx,cy);
   pCtx.rotate(t*.22);
   const ringR=Math.min(cw,ch)*(.34+lockBoost*.04);
   pCtx.strokeStyle=th.ring+(.28+lockBoost*.28).toFixed(3)+')';
   pCtx.lineWidth=1.85;
   pCtx.setLineDash([22,12,5,12]);
   pCtx.beginPath();pCtx.arc(0,0,ringR,0,Math.PI*2);pCtx.stroke();

   pCtx.rotate(-t*.38);
   pCtx.strokeStyle=th.core+(.20+lockBoost*.24).toFixed(3)+')';
   pCtx.lineWidth=1.35;
   pCtx.setLineDash([8,18]);
   pCtx.beginPath();pCtx.arc(0,0,ringR*1.15,0,Math.PI*2);pCtx.stroke();
   pCtx.restore();

   // 3. Lock-in expanding shockwave ring + radial burst sparks
   if(lockBoost>.01){
    const progLock=1-lockBoost;
    const waveR=Math.min(cw,ch)*(.14+progLock*.68);
    pCtx.save();
    pCtx.strokeStyle=th.core+(lockBoost*.75).toFixed(3)+')';
    pCtx.lineWidth=3+lockBoost*4.5;
    pCtx.beginPath();pCtx.arc(cx,cy,waveR,0,Math.PI*2);pCtx.stroke();

    for(let i=0;i<burstSparks.length;i++){
     const sp=burstSparks[i];
     const dist=progLock*Math.min(cw,ch)*sp.spd*2.2;
     const sx=cx+sp.cos*dist,sy=cy+sp.sin*dist;
     const sr=sp.r*(.7+lockBoost*1.5);
     const sg=pCtx.createRadialGradient(sx,sy,0,sx,sy,sr*3.4);
     sg.addColorStop(0,'rgba(255,255,255,'+(lockBoost*.95).toFixed(3)+')');
     sg.addColorStop(.4,th.core+(lockBoost*.72).toFixed(3)+')');
     sg.addColorStop(1,th.core+'0)');
     pCtx.fillStyle=sg;
     pCtx.beginPath();pCtx.arc(sx,sy,sr*3.4,0,Math.PI*2);pCtx.fill();
    }
    pCtx.restore();
   }

   // 4. Multi-depth elemental resonance particles
   const palette=th.particles;
   const speedMul=1+lockBoost*2.6;
   for(let i=0;i<particles.length;i++){
    const pt=particles[i];
    pt.y-=pt.vy*dt*speedMul;
    pt.x+=pt.vx*dt*speedMul+Math.sin(t*.95+pt.phase)*.0048*dt;
    if(pt.y<-.06){pt.y=1.06;pt.x=((i*61+Math.floor(t*19))%100)/100;}
    if(pt.x<-.04)pt.x=1.04;if(pt.x>1.04)pt.x=-.04;
    const x=pt.x*cw,y=pt.y*ch;
    const tw=.38+.62*(.5+.5*Math.sin(t*pt.twinkle+pt.phase));
    const fadeEdge=smoothstep(0,.10,pt.y)*smoothstep(1,.84,pt.y);
    const layerAlpha=pt.layer===0?.38:pt.layer===1?.64:.85;
    const alpha=clamp((layerAlpha+lockBoost*.25)*tw*fadeEdge,0,.92);
    const col=palette[i%palette.length];
    const rad=pt.r*(pt.layer===0?4.8:3.6);
    const grad=pCtx.createRadialGradient(x,y,0,x,y,rad);
    grad.addColorStop(0,pt.layer===2?'rgba(255,255,255,'+(alpha*.98).toFixed(3)+')':col+Math.min(1,alpha*1.2).toFixed(3)+')');
    grad.addColorStop(.45,col+(alpha*.68).toFixed(3)+')');
    grad.addColorStop(1,col+'0)');
    pCtx.fillStyle=grad;
    pCtx.beginPath();pCtx.arc(x,y,rad,0,Math.PI*2);pCtx.fill();
   }
   pCtx.restore();
  }

  let lastTs=0;
  function tick(ts){
   rafId=null;
   if(element.hidden||doc.hidden||motionReduced()){lastTs=0;return;}
   if(startAt===null)startAt=ts;
   const dt=lastTs?Math.min(.08,(ts-lastTs)/1000):.016;
   lastTs=ts;
   const t=(ts-startAt)/1000;
   const ban=mode==='ban';
   const lockElapsed=lockStartAt!==null?(ts-lockStartAt)/1000:99;
   const lockBoost=(!ban&&lockElapsed>=0&&lockElapsed<1.15)?Math.pow(1-lockElapsed/1.15,1.8):0;

   if(!ban&&currentSrc&&loadedSrc!==currentSrc&&art.complete&&art.naturalWidth&&!glDisabled){
    uploadCurrentImage(currentSrc);
   }

   // Stream-visible figure-8 3D camera orbit & Live2D multi-layer rig
   const ox=ban?0:Math.sin(t*1.05)*.0075+Math.sin(t*.48)*.0025;
   const oy=ban?0:Math.cos(t*.82)*.0050+Math.sin(t*1.42)*.0018;
   const breath=ban?0:.5-.5*Math.cos(t*2.05);
   const webglReady=!ban&&gl&&!gl.isContextLost()&&loadedSrc===currentSrc;

   if(stage&&stage!==visual){
    if(ban){
     stage.classList?.remove('is-js-live');
     stage.style.transform='';
     if(art)art.style.transform='';
     if(rigBacklight)rigBacklight.style.transform='';
     if(rigChest)rigChest.style.transform='';
     if(rigSway)rigSway.style.transform='';
    }else{
     stage.classList?.add('is-js-live');
     const k=intensity+lockBoost*.45;
     const motionScale=webglReady?1:1.18;
     const ry=(ox*75*k*motionScale).toFixed(2);
     const rx=(-oy*60*k*motionScale+(breath-.5)*.75).toFixed(2);
     const rz=(Math.sin(t*.76)*.38*k*motionScale).toFixed(2);
     const tx=(ox*220*k*motionScale).toFixed(2);
     const ty=(oy*140*k*motionScale+Math.sin(t*2.05)*-2.4*k).toFixed(2);
     const sc=(1.008+breath*.0075*k*motionScale+lockBoost*.016).toFixed(4);
     stage.style.transform=`perspective(920px) rotateY(${ry}deg) rotateX(${rx}deg) rotateZ(${rz}deg) translate3d(${tx}px,${ty}px,0) scale(${sc})`;
     if(rigBacklight){
      const bx=(-ox*260*k*motionScale).toFixed(2);
      const by=(-oy*160*k*motionScale-2).toFixed(2);
      const bsc=(1.018+breath*.012+lockBoost*.024).toFixed(4);
      rigBacklight.style.transform=`translate3d(${bx}px,${by}px,-26px) scale(${bsc})`;
     }
     if(!webglReady){
      if(art){
       const arx=(-oy*28*k).toFixed(2);
       const ary=(ox*35*k).toFixed(2);
       const atx=(ox*90*k).toFixed(2);
       const aty=(Math.sin(t*2.05)*-1.8*k).toFixed(2);
       art.style.transform=`translate3d(${atx}px,${aty}px,0) rotateX(${arx}deg) rotateY(${ary}deg)`;
      }
      if(rigChest){
       const cy=(-breath*3.8*k).toFixed(2);
       const cscX=(1+breath*.018*k).toFixed(4);
       const cscY=(1+breath*.026*k).toFixed(4);
       rigChest.style.transform=`translate3d(0,${cy}px,10px) scale(${cscX},${cscY})`;
      }
      if(rigSway){
       const swRot=((Math.sin(t*2.05-.45)*.85+Math.cos(t*1.28)*.42)*k).toFixed(2);
       const swSkX=(Math.sin(t*1.85+.35)*1.10*k).toFixed(2);
       const swSkY=(Math.cos(t*1.52)*.52*k).toFixed(2);
       const swTx=(Math.sin(t*2.05)*3.8*k).toFixed(2);
       const swTy=(Math.cos(t*1.72)*2.0*k).toFixed(2);
       rigSway.style.transform=`translate3d(${swTx}px,${swTy}px,18px) rotateZ(${swRot}deg) skew(${swSkX}deg,${swSkY}deg) scale(1.006)`;
      }
     }else if(art){
      art.style.transform='';
     }
    }
   }

   if(webglReady&&visual){
    const dpr=Math.min(root.devicePixelRatio||1,2);
    const cw=Math.max(1,Math.round(visual.clientWidth||925));
    const ch=Math.max(1,Math.round(visual.clientHeight||700));
    const bw=Math.round(cw*dpr),bh=Math.round(ch*dpr);
    if(canvas.width!==bw||canvas.height!==bh){canvas.width=bw;canvas.height=bh;}
    gl.viewport(0,0,bw,bh);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    updateQuad(cw,ch);

    const tint=currentMeta.theme?.tint||[.70,.95,.86];
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,imgTex);gl.uniform1i(uniforms.uImage,0);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,mapTex);gl.uniform1i(uniforms.uMap,1);
    gl.uniform1f(uniforms.uTime,t);
    gl.uniform2f(uniforms.uAnchor,anchor[0],anchor[1]);
    gl.uniform2f(uniforms.uFace,faceCenter[0],faceCenter[1]);
    gl.uniform2f(uniforms.uOrbit,ox,oy);
    gl.uniform1f(uniforms.uBreath,breath);
    gl.uniform1f(uniforms.uIntensity,intensity);
    gl.uniform1f(uniforms.uLockBoost,lockBoost);
    gl.uniform3f(uniforms.uTint,tint[0],tint[1],tint[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
   }

   renderAtmosphereAndParticles(t,dt,ban,lockBoost);
   rafId=root.requestAnimationFrame(tick);
  }

  function ensureLoop(){
   if(element.hidden||doc.hidden||motionReduced()){stop();return;}
   if(rafId===null)rafId=root.requestAnimationFrame(tick);
  }

  function triggerLock(){
   if(mode==='ban'||motionReduced())return;
   lockStartAt=root.performance?.now?root.performance.now():Date.now();
   ensureLoop();
  }

  function stop(){
   if(rafId!==null){root.cancelAnimationFrame?.(rafId);rafId=null;}
   lastTs=0;lockStartAt=null;
   if(stage&&stage!==visual){stage.classList?.remove('is-js-live');stage.style.transform='';}
   if(art)art.style.transform='';
   if(rigBacklight)rigBacklight.style.transform='';
   if(rigChest)rigChest.style.transform='';
   if(rigSway)rigSway.style.transform='';
   if(pCtx&&particlesCanvas&&particlesCanvas.width&&particlesCanvas.height){
    pCtx.clearRect(0,0,particlesCanvas.width,particlesCanvas.height);
   }
  }

  art.addEventListener?.('load',()=>{
   if(!currentSrc||art.hidden||mode==='ban')return;
   syncRigSources(currentSrc,currentMeta);
   uploadCurrentImage(currentSrc);
   ensureLoop();
  });
  root.addEventListener?.('resize',()=>{
   if(currentSrc&&!art.hidden&&mode!=='ban')syncRigSources(currentSrc,currentMeta);
  });

  doc.addEventListener?.('visibilitychange',()=>{
   if(doc.hidden)stop();
   else if(!element.hidden)ensureLoop();
  });

  function setSrc(src,newMode,character){
   mode=newMode||'pick-p1';
   currentMeta=resolveCharacterMeta(character);
   const ban=mode==='ban';
   syncLiveDataset(mode);
   syncRigSources(ban?'':src,currentMeta);
   if(ban){
    currentSrc=src||'';loadedSrc='';clearLiveReady();stop();
    return;
   }
   if(src!==currentSrc){
    currentSrc=src||'';loadedSrc='';clearLiveReady();
    if(currentSrc&&art.complete&&art.naturalWidth&&!glDisabled)uploadCurrentImage(currentSrc);
   }else if(loadedSrc===currentSrc&&!glDisabled){
    setLiveReady();
   }
   ensureLoop();
  }

  function setState(newMode,character){
   mode=newMode||'pick-p1';
   if(character)currentMeta=resolveCharacterMeta(character);
   const ban=mode==='ban';
   syncLiveDataset(mode);
   syncRigSources(ban?'':currentSrc,currentMeta);
   if(ban){loadedSrc='';clearLiveReady();stop();}
   else{
    if(currentSrc&&loadedSrc!==currentSrc&&art.complete&&art.naturalWidth&&!glDisabled)uploadCurrentImage(currentSrc);
    else if(loadedSrc===currentSrc)setLiveReady();
    ensureLoop();
   }
  }

  return {setSrc,setState,triggerLock,stop};
 }

 function mount(element,{onVoice=()=>{},onVoiceEnd=()=>{},volume=()=>.4}={}){
  let context=null,voiceSource=null,voiceGain=null,voiceAudio=null,voiceTimer=null,voiceGeneration=0,lastPick=null,previewing=false,pendingVoice=null;const buffers=new Map(),art=element.querySelector('.reveal-art'),movie=element.querySelector('video');
  const live=createLiveEngine(element,art);
  const sameVisual=(character,kind)=>!element.hidden&&element.dataset.kind===kind&&element.dataset.charKey===(character?.id||character?.name||'');
  const life=createLifecycle({onEnd:()=>{if(previewing)return;if(lastPick){if(!sameVisual(lastPick.character,lastPick.kind))paint(lastPick.character,lastPick.kind,lastPick.registry,false);else{element.classList.remove('is-entering');}}else hideVisual();}});
  function markAudioUnlocked(){try{root.localStorage?.setItem?.('jiuyu_broadcast_audio_unlocked','1');}catch(_){}}
  function notifyVoiceBlocked(){try{if(typeof root.CustomEvent==='function')root.dispatchEvent?.(new root.CustomEvent('jiuyu-voice-blocked'));}catch(_){}}
  function stopVoice(){voiceGeneration++;pendingVoice=null;if(voiceTimer)clearTimeout(voiceTimer);voiceTimer=null;if(voiceSource){try{voiceSource.stop();}catch(e){}voiceSource=null;}if(voiceAudio){try{voiceAudio.pause();voiceAudio.removeAttribute('src');}catch(e){}voiceAudio=null;}voiceGain=null;onVoiceEnd();element.dataset.voice='stopped';}
  function syncVolume(){const value=volume(),clamped=Number.isFinite(value)?Math.max(0,Math.min(.7,value)):0;if(voiceGain)voiceGain.gain.value=clamped;if(voiceAudio)voiceAudio.volume=clamped;}
  function hideVisual(){element.hidden=true;delete element.dataset.charKey;delete element.dataset.live;delete element.dataset.element;delete element.dataset.meta;live.stop();movie.pause();movie.removeAttribute('src');movie.load();}
  function clear(){hideVisual();stopVoice();}
  function getAudioContext(){
   if(!context){
    const Ctx=root.AudioContext||root.webkitAudioContext;
    if(Ctx){try{context=new Ctx();}catch(e){}}
   }
   return context;
  }
  async function unlock(){
   const ctx=getAudioContext();
   if(ctx&&ctx.state==='suspended'){try{await ctx.resume();}catch(e){}}
   const running=ctx?.state==='running';
   if(running)markAudioUnlocked();
   if(pendingVoice&&!element.hidden&&element.dataset.kind!=='ban'&&element.dataset.voice!=='playing'){
    const pv=pendingVoice;pendingVoice=null;playVoice(pv.media,pv.token);
   }
   return running;
  }
  function playHtmlAudioFallback(media,token,generation){
   if(typeof root.Audio!=='function')return false;
   try{
    const audio=new root.Audio(media.voice);
    const val=volume();audio.volume=Number.isFinite(val)?Math.max(0,Math.min(.7,val)):.4;
    voiceAudio=audio;
    audio.onloadedmetadata=()=>{
     if(!life.valid(token)||generation!==voiceGeneration)return;
     const dur=Number.isFinite(audio.duration)&&audio.duration>0?Math.min(audio.duration,25):6;
     if(!previewing)life.extend(token,Math.max(4500,dur*1000+100));
    };
    audio.onended=()=>{if(voiceAudio!==audio)return;voiceAudio=null;onVoiceEnd();element.dataset.voice='ended';};
    audio.onerror=()=>{if(voiceAudio!==audio)return;voiceAudio=null;onVoiceEnd();if(life.valid(token))element.dataset.voice='unavailable';};
    const p=audio.play();
    if(p&&typeof p.then==='function'){
     p.then(()=>{if(!life.valid(token)||generation!==voiceGeneration){audio.pause();return;}pendingVoice=null;markAudioUnlocked();onVoice();element.dataset.voice='playing';}).catch(()=>{if(voiceAudio===audio)voiceAudio=null;if(life.valid(token)){element.dataset.voice='blocked';notifyVoiceBlocked();}});
    }else{pendingVoice=null;markAudioUnlocked();onVoice();element.dataset.voice='playing';}
    return true;
   }catch(_){return false;}
  }
  async function playVoice(media,token){
   if(!media.voice)return;
   pendingVoice={media,token};
   const generation=++voiceGeneration;
   if(root.location?.protocol==='file:'&&playHtmlAudioFallback(media,token,generation))return;
   try{
    const ctx=getAudioContext();
    if(!ctx){if(!playHtmlAudioFallback(media,token,generation))element.dataset.voice='unavailable';return;}
    if(ctx.state==='suspended'){try{await ctx.resume();}catch(e){}}
    if(ctx.state!=='running'){if(!playHtmlAudioFallback(media,token,generation)){element.dataset.voice='blocked';notifyVoiceBlocked();}return;}
    if(!buffers.has(media.voice))buffers.set(media.voice,fetch(media.voice).then(r=>{if(!r.ok)throw Error('语音加载失败');return r.arrayBuffer();}).then(b=>ctx.decodeAudioData(b)));
    let buffer;try{buffer=await buffers.get(media.voice);}catch(e){buffers.delete(media.voice);if(playHtmlAudioFallback(media,token,generation))return;throw e;}
    if(!life.valid(token)||generation!==voiceGeneration)return;
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;source.connect(gain);gain.connect(ctx.destination);voiceSource=source;voiceGain=gain;syncVolume();
    const duration=Math.min(buffer.duration,25);source.onended=()=>{if(voiceSource!==source)return;voiceSource=null;voiceGain=null;onVoiceEnd();element.dataset.voice='ended';};
    source.start();source.stop(ctx.currentTime+duration);if(!previewing)life.extend(token,Math.max(4500,duration*1000+100));pendingVoice=null;markAudioUnlocked();onVoice();element.dataset.voice='playing';
   }catch(e){if(life.valid(token))element.dataset.voice='unavailable';}
  }
  function fade(){element.classList.remove('is-fading');void element.offsetWidth;element.classList.add('is-fading');}
  function pulseLock(){element.classList.remove('is-locking');void element.offsetWidth;element.classList.add('is-locking');live.triggerLock();}
  function applyElementDataset(character,ban){
   const meta=resolveCharacterMeta(character);
   element.dataset.element=ban?'ban':meta.el;
   const stars=meta.star===4?'★★★★':'★★★★★';
   element.dataset.meta=ban?'BANNED · 本场禁用':`${stars} · ${meta.theme.cn} ${meta.theme.en}`;
  }
  function paint(character,kind,registry,animate){
   const media=mediaFor(character,registry),ban=kind==='ban';
   const targetSrc=media.art||character.img||'';
   if(!animate){movie.pause();movie.removeAttribute('src');movie.load();}
   element.dataset.kind=kind;element.dataset.media=media.kind;element.dataset.voice='idle';element.dataset.charKey=character.id||character.name||'';
   applyElementDataset(character,ban);
   element.querySelector('.reveal-name').textContent=character.name;element.querySelector('.reveal-en').textContent=character.en||'';
   element.querySelector('.reveal-quote').textContent=ban?'本场禁用':media.voiceText;
   element.querySelector('.reveal-badge').textContent=ban?'角色禁用':kind==='pick-p1'?'A 方锁定':'B 方锁定';
   const curSrc=typeof art.getAttribute==='function'?art.getAttribute('src'):art.src;
   if(curSrc!==targetSrc)art.src=targetSrc;
   art.alt=character.name;art.hidden=false;movie.hidden=true;element.hidden=false;
   element.classList.remove('is-entering','is-locking');if(animate){void element.offsetWidth;element.classList.add('is-entering');}
   live.setSrc(targetSrc,kind,character);
   if(animate&&!ban)live.triggerLock();
   return media;
  }
  // 预览：选手/导播点选角色但尚未锁定时先显示该角色（含语音与 2.5D 动态立绘）；锁定或取消时原地切换。
  function preview(character,kind,registry){
   if(!character||!['pick-p1','pick-p2','ban-p1','ban-p2'].includes(kind))return;
   if(previewing&&element.dataset.previewName===character.name&&element.dataset.kind===kind)return;
   life.stop();clear();previewing=true;
   const isBan=kind.startsWith('ban-');
   const token=life.start(120000),media=paint(character,isBan?'ban':kind,registry,false);
   fade();
   element.dataset.kind=kind;
   element.dataset.previewName=character.name;
   const side=kind.endsWith('-p1')?'A 方':'B 方';
   element.querySelector('.reveal-badge').textContent=side+(isBan?' 禁用中':' 选择中');
   if(isBan){element.dataset.meta='PENDING BAN · 准备禁用';element.querySelector('.reveal-quote').textContent='准备禁用 · 等待确认';}
   else playVoice(media,token);
  }
  function clearPreview(){
   if(!previewing)return;
   previewing=false;delete element.dataset.previewName;life.stop();stopVoice();
   if(lastPick)paint(lastPick.character,lastPick.kind,lastPick.registry,false);else hideVisual();
  }
  function show(character,kind,registry){
   if(!character||!['ban','pick-p1','pick-p2'].includes(kind))return;
   if(!previewing&&life.active()&&sameVisual(character,kind))return;
   // 与点选预览是同一个角色：画面原地不动（动态立绘连续呼吸不断帧），只把“选择中”改成“已锁定／角色禁用”，并触发共鸣锁定脉冲。
   const inPlace=previewing&&!element.hidden&&element.dataset.previewName===character.name;
   previewing=false;delete element.dataset.previewName;
   if(inPlace){
    const ban=kind==='ban';life.stop();if(!ban)lastPick={character,kind,registry};
    const token=life.start(ban?2000:4500);
    const media=mediaFor(character,registry);
    element.dataset.kind=kind;
    applyElementDataset(character,ban);
    element.querySelector('.reveal-badge').textContent=ban?'角色禁用':kind==='pick-p1'?'A 方锁定':'B 方锁定';
    element.querySelector('.reveal-quote').textContent=ban?'本场禁用':media.voiceText;
    live.setState(kind,character);
    if(ban)stopVoice();
    else{
     pulseLock();
     // 预览语音尚在解码/加载中或曾被自动播放拦截：用新 token 接续播放，防止快速锁定静音。
     if(media.voice&&element.dataset.voice!=='playing'&&element.dataset.voice!=='ended')playVoice(media,token);
    }
    return;
   }
   life.stop();clear();const ban=kind==='ban';if(!ban)lastPick={character,kind,registry};
   const token=life.start(ban?2000:4500),media=paint(character,kind,registry,true);
   if(media.video&&!ban){live.stop();movie.src=media.video;movie.hidden=false;movie.muted=true;movie.onplaying=()=>{art.hidden=true;};movie.onerror=()=>{movie.hidden=true;art.hidden=false;};movie.play().catch(()=>{movie.hidden=true;});}
   if(!ban)playVoice(media,token);
  }
  function restore(character,kind,registry){
   if(previewing)return;
   if(!character){const hadPick=!!lastPick||(!element.hidden&&element.dataset.kind!=='ban');lastPick=null;if(hadPick){life.stop();clear();}return;}
   if(!['pick-p1','pick-p2'].includes(kind))return;
   const changed=!lastPick||lastPick.character.name!==character.name||lastPick.kind!==kind;
   lastPick={character,kind,registry};if(!life.active()&&(changed||element.hidden))paint(character,kind,registry,false);
  }
  return {show,restore,preview,clearPreview,unlock,syncVolume,stop(){previewing=false;lastPick=null;pendingVoice=null;delete element.dataset.previewName;life.stop();clear();},active:()=>life.active()};
 }
 root.JiuyuCharacterReveal={mediaFor,createLifecycle,mount};
})(typeof window!=='undefined'?window:globalThis);
