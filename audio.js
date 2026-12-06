/* Sample-based hospital audio with floor-aware spatial attenuation. */
(()=>{
  const FILES={
    coin:'Sounds/Money_drop_collect.mp3',upgrade:'Sounds/Unlock_Upgrade_building.mp3',ui:'Sounds/UI.mp3',
    scroll:'Sounds/ScrollBarComplete.mp3',treatment:'Sounds/ScrollBarComplete.mp3',reception:'Sounds/ScrollBarComplete.mp3',
    transfer:'Sounds/ScrollBarComplete.mp3',coffee:'Sounds/ScrollBarComplete.mp3',supply:'Sounds/ScrollBarComplete.mp3',
    pickup:'Sounds/UI.mp3',cough:'Sounds/Coughing.mp3',box:'Sounds/take_openBox.mp3',eat:'Sounds/Eat.mp3',missedStretcher:'Sounds/NeYspelKatalka.mp3',
  };
  const COOLDOWNS={step:400,coin:120,ui:90,upgrade:700,scroll:500,treatment:500,reception:500,transfer:500,coffee:500,supply:500,pickup:350,cough:1800,box:260,eat:300,missedStretcher:1200};
  const BASE_VOLUME={step:.16,coin:.60,ui:.48,upgrade:.56,scroll:.42,treatment:.42,reception:.42,transfer:.42,coffee:.38,supply:.42,pickup:.40,cough:.72,box:.46,eat:.40,missedStretcher:.50};
  const MUSIC_URL='Sounds/Background Music.ogg';
  let ctx=null,master=null,musicGain=null,musicBuffer=null,musicSource=null,musicOffset=0,musicStartedAt=0,unlocked=false,loading=null;
  let listenerX=0,listenerZ=0,listenerFloor=1;
  const buffers=new Map(),lastPlayed=new Map(),activeSpatial=new Set();
  let queuedCoins=0,coinQueueTimer=null;
  let movementSoundStartedAt=null;
  let pausedForAd=false,musicWasPlaying=false,platformAudioRevision=0;
  const movementKeys=new Set();
  const movementCodes=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight']);
  const sfxVolume=()=>Math.max(0,Math.min(1,window._volSfx??.45));
  const musicVolume=()=>Math.max(0,Math.min(1,window._volMusic??.25));
  const platformAudioAllowed=()=>window.hospitalPlatformAudioEnabled!==false;

  function init(){
    if(ctx)return;
    ctx=new (window.AudioContext||window.webkitAudioContext)();master=ctx.createGain();
    const compressor=ctx.createDynamicsCompressor();compressor.threshold.value=-18;compressor.knee.value=12;compressor.ratio.value=4;compressor.attack.value=.006;compressor.release.value=.22;
    master.connect(compressor);compressor.connect(ctx.destination);
    musicGain=ctx.createGain();musicGain.connect(master);
  }
  async function loadBuffers(){
    if(loading)return loading;
    loading=Promise.all([...new Set([...Object.values(FILES),MUSIC_URL])].map(async url=>{
      try{const response=await fetch(url);if(!response.ok)throw new Error(`${response.status} ${url}`);buffers.set(url,await ctx.decodeAudioData(await response.arrayBuffer()));}
      catch(error){console.warn('Hospital audio failed to load',url,error);}
    })).then(()=>{musicBuffer=buffers.get(MUSIC_URL)||null;});return loading;
  }
  function attenuation(item){
    if(item.floor!==listenerFloor)return 0;
    const distance=Math.hypot(item.x-listenerX,item.z-listenerZ);if(distance>=item.maxDistance)return 0;
    const normalized=1-distance/item.maxDistance;return normalized*normalized;
  }
  function updateSpatialItem(item,immediate=false){
    const amount=attenuation(item)*item.baseVolume;
    if(immediate)item.gain.gain.setValueAtTime(amount,ctx.currentTime);else item.gain.gain.setTargetAtTime(amount,ctx.currentTime,.055);
    if(item.pan){const pan=Math.max(-.72,Math.min(.72,(item.x-listenerX)/Math.max(2,item.maxDistance*.65)));item.pan.pan.setTargetAtTime(pan,ctx.currentTime,.06);}
  }
  function canPlay(name){
    if(!unlocked||!ctx||document.hidden||!platformAudioAllowed()||sfxVolume()<=0)return false;
    const now=performance.now(),gap=COOLDOWNS[name]??180;if(now-(lastPlayed.get(name)??-Infinity)<gap)return false;
    lastPlayed.set(name,now);return true;
  }
  function startSource(name,spatial=null,bypassCooldown=false){
    if(!bypassCooldown&&!canPlay(name))return null;
    if(bypassCooldown&&(!unlocked||!ctx||document.hidden||!platformAudioAllowed()||sfxVolume()<=0))return null;
    const buffer=buffers.get(FILES[name]);if(!buffer)return null;
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;source.playbackRate.value=name==='step'?.96+Math.random()*.08:1;source.connect(gain);
    if(spatial){
      const pan=ctx.createStereoPanner?ctx.createStereoPanner():null;if(pan){gain.connect(pan);pan.connect(master);}else gain.connect(master);
      const item={source,gain,pan,x:spatial.x,z:spatial.z,floor:spatial.floor??1,maxDistance:spatial.maxDistance??6,baseVolume:(BASE_VOLUME[name]??.5)*(spatial.volume??1)};
      activeSpatial.add(item);updateSpatialItem(item,true);source.onended=()=>{activeSpatial.delete(item);source.disconnect();gain.disconnect();pan?.disconnect();};
    }else{gain.gain.value=BASE_VOLUME[name]??.5;gain.connect(master);source.onended=()=>{source.disconnect();gain.disconnect();};}
    source.start();return source;
  }
  // Footsteps are intentionally silent on every platform.
  window.playSound=name=>name==='step'?null:startSource(name);
  // The cafe game uses a short synthesized fanfare instead of a sampled file.
  // Keep the same gentle note sequence here so level-ups sound consistent.
  window.playLevelUpSound=()=>{
    if(!unlocked||!ctx||document.hidden||!platformAudioAllowed()||sfxVolume()<=0)return;
    const now=ctx.currentTime;
    const playTone=(frequency,delay,duration,volume,type='triangle')=>{
      const oscillator=ctx.createOscillator(),gain=ctx.createGain();
      oscillator.type=type;oscillator.frequency.value=frequency;
      gain.gain.setValueAtTime(.0001,now+delay);
      gain.gain.exponentialRampToValueAtTime(volume,now+delay+.012);
      gain.gain.exponentialRampToValueAtTime(.0001,now+delay+duration);
      oscillator.connect(gain);gain.connect(master);oscillator.start(now+delay);oscillator.stop(now+delay+duration+.02);
    };
    [523,659,784,1046,1318].forEach((frequency,index)=>playTone(frequency,index*.08,.25,.20));
    playTone(1568,.44,.55,.18,'sine');
  };
  window.playSoundAt=(name,x,z,floor=1,options={})=>name==='step'?null:startSource(name,{x,z,floor,maxDistance:options.maxDistance??6,volume:options.volume??1});
  function drainCoinQueue(){
    coinQueueTimer=null;if(queuedCoins<=0)return;
    queuedCoins--;startSource('coin',null,true);
    if(queuedCoins>0)coinQueueTimer=setTimeout(drainCoinQueue,145);
  }
  window.queueCoinSound=(count=1)=>{
    queuedCoins=Math.min(24,queuedCoins+Math.max(1,Math.floor(count)));
    if(!coinQueueTimer)drainCoinQueue();
  };
  window.startMusic=()=>{if(!unlocked||!ctx||!musicBuffer||musicSource||pausedForAd||document.hidden||!platformAudioAllowed())return;musicGain.gain.setValueAtTime(musicVolume()*.36,ctx.currentTime);const source=ctx.createBufferSource();source.buffer=musicBuffer;source.loop=true;source.connect(musicGain);musicStartedAt=ctx.currentTime;source.start(0,musicOffset%musicBuffer.duration);musicSource=source;};
  window.stopMusic=(reset=false)=>{if(musicSource){musicOffset=(musicOffset+Math.max(0,ctx.currentTime-musicStartedAt))%(musicBuffer?.duration||1);const source=musicSource;musicSource=null;try{source.stop();}catch(_){}try{source.disconnect();}catch(_){}}if(reset)musicOffset=0;};
  window.setHospitalPlatformAudioEnabled=enabled=>{
    const revision=++platformAudioRevision;
    if(!enabled){
      musicWasPlaying=!!musicSource;window.stopMusic();
      if(master&&ctx)master.gain.setValueAtTime(0,ctx.currentTime);
      return;
    }
    if(master&&ctx)master.gain.setValueAtTime(sfxVolume(),ctx.currentTime);
    if(unlocked&&!pausedForAd&&!document.hidden){
      Promise.resolve(loadBuffers())
        .then(()=>ctx?.resume())
        .then(()=>{
          if(revision!==platformAudioRevision||pausedForAd||document.hidden||!platformAudioAllowed())return;
          if(master&&ctx)master.gain.setValueAtTime(sfxVolume(),ctx.currentTime);
          // A system unmute is authoritative: recreate the looping source even
          // if a previous suspend/resume sequence left stale playback state.
          window.stopMusic();
          window.startMusic();
          musicWasPlaying=false;
        })
        .catch(error=>console.warn('Hospital audio restore failed',error));
    }
  };
  window.pauseHospitalAudioForAd=()=>{
    if(pausedForAd)return;
    pausedForAd=true;movementKeys.clear();movementSoundStartedAt=null;
    musicWasPlaying=!!musicSource;window.stopMusic();
    if(ctx?.state==='running')ctx.suspend().catch(()=>{});
  };
  window.resumeHospitalAudioAfterAd=()=>{
    if(!pausedForAd)return;pausedForAd=false;
    if(unlocked&&platformAudioAllowed())ctx?.resume().then(()=>{if(musicWasPlaying||musicVolume()>0)window.startMusic();musicWasPlaying=false;}).catch(()=>{});
  };
  window.updateHospitalAudio=(moving,floor,carry,ambulance,x=listenerX,z=listenerZ,inputActive=moving)=>{
    if(pausedForAd||!platformAudioAllowed())return;listenerX=x;listenerZ=z;listenerFloor=floor??1;if(master)master.gain.setTargetAtTime(sfxVolume(),ctx.currentTime,.05);if(musicGain)musicGain.gain.setTargetAtTime(musicVolume()*.36,ctx.currentTime,.05);
    for(const item of activeSpatial)updateSpatialItem(item);
    movementSoundStartedAt=null;
  };
  document.addEventListener('keydown',event=>{
    if(!movementCodes.has(event.code))return;
    if(!movementKeys.size)movementSoundStartedAt=null;
    movementKeys.add(event.code);
  });
  document.addEventListener('keyup',event=>{
    if(!movementCodes.has(event.code))return;
    movementKeys.delete(event.code);
    if(!movementKeys.size)movementSoundStartedAt=null;
  });
  async function unlock(){try{init();unlocked=true;if(window.hospitalPlatformAudioEnabled!==false)await ctx.resume();await loadBuffers();if(!pausedForAd&&!document.hidden&&window.hospitalPlatformAudioEnabled!==false)window.startMusic();}catch(error){console.warn('Hospital audio unlock failed',error);}}
  // Mobile browsers may create a fresh suspended AudioContext after a reload.
  // Retry on every real user gesture; calling resume on a running context is
  // harmless and avoids a permanently silent second launch.
  window.ensureHospitalAudio=unlock;
  document.addEventListener('pointerdown',unlock,{capture:true,passive:true});
  document.addEventListener('touchstart',unlock,{capture:true,passive:true});
  document.addEventListener('keydown',unlock);
  document.addEventListener('visibilitychange',()=>{if(!ctx)return;if(document.hidden){movementKeys.clear();movementSoundStartedAt=null;window.stopMusic();ctx.suspend();}else if(unlocked&&!pausedForAd&&window.hospitalPlatformAudioEnabled!==false){ctx.resume().then(()=>window.startMusic()).catch(()=>{});}});
  window.addEventListener('pageshow',()=>{if(unlocked&&!pausedForAd&&platformAudioAllowed())ctx?.resume().then(()=>window.startMusic()).catch(()=>{});});
  window.addEventListener('focus',()=>{if(unlocked&&!pausedForAd&&platformAudioAllowed())ctx?.resume().then(()=>window.startMusic()).catch(()=>{});});
  window.addEventListener('blur',()=>{movementKeys.clear();movementSoundStartedAt=null;});
  document.addEventListener('click',event=>{if(event.target.closest('button'))window.playSound('ui');});
})();
