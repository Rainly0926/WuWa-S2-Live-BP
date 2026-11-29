(function(){
  let ctx;
  function get(){if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();return ctx;}
  function volume(){try{const s=JSON.parse(localStorage.getItem((window.BROADCAST_STATE_KEY||'jiuyu_broadcast_v2')));return Number.isFinite(s?.volume)?Math.max(0,Math.min(.7,s.volume)):.3;}catch(e){return .3;}}
  async function unlock(){await get().resume();}
  async function play(kind){
    try{
      const c=get();await c.resume();if(c.state!=='running')return;
      const t=c.currentTime,v=volume(), bus=c.createGain(), compressor=c.createDynamicsCompressor();
      bus.gain.value=v;bus.connect(compressor);compressor.connect(c.destination);
      function tone(freq,end,start,duration,gain,type){
        const o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.setValueAtTime(freq,start);o.frequency.exponentialRampToValueAtTime(end,start+duration);
        g.gain.setValueAtTime(.0001,start);g.gain.exponentialRampToValueAtTime(gain,start+.004);g.gain.exponentialRampToValueAtTime(.0001,start+duration);
        o.connect(g);g.connect(bus);o.start(start);o.stop(start+duration+.01);
      }
      tone(1700,430,t,.055,.23,'triangle');
      if(kind==='ban'){tone(340,130,t+.03,.16,.3,'triangle');tone(110,55,t,.13,.35,'sine');}
      else if(kind==='transition'){tone(380,750,t,.18,.18,'sine');}
      else{tone(620,620,t+.035,.15,.26,'sine');tone(930,930,t+.08,.18,.16,'sine');tone(120,58,t,.12,.3,'sine');}
      setTimeout(()=>{bus.disconnect();compressor.disconnect();},600);
    }catch(e){console.warn('音效不可用',e.message);}
  }
  window.JiuyuSFX={unlock,play};
})();
