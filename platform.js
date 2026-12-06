(function(){
  const requested=(window.HOSPITAL_PLATFORM||new URLSearchParams(location.search).get('platform')||'').toLowerCase();
  const host=location.hostname.toLowerCase();
  const kind=requested||((window.AndroidBridge)?'android':(window.vkBridge?'vk':((host.includes('crazygames.com')||window.CrazyGames?.SDK)?'crazygames':((host.includes('playgama')||window.bridge)?'playgama':(host.includes('y8.com')||window.y8?'y8':(window.ytgame?.IN_PLAYABLES_ENV?'youtube':(window.YaGames?'yandex':'local')))))));
  document.body.classList.add(`platform-${kind}`);
  let adActive=false,ready=false,storageReady=!['playgama','y8','crazygames','youtube','vk'].includes(kind),rewardRequest=null,initializing=null,gameReadySent=false,gameReadySending=false,gameReadyRequested=false,gameplayActive=false;
  let crazySdk=null,platformAudioEnabled=true,uiBreakActive=false;
  let y8Sdk=null,y8Authenticated=false,y8AdsReady=false,y8SaveTimer=null,y8LastSaveAt=0,y8SaveChain=Promise.resolve();
  let androidRewardRequest=null,androidInterstitialRequest=null;
  let youtubeLoadComplete=false,youtubeSaveTimer=null,youtubeSaveChain=Promise.resolve(),youtubeSaveQueued=false,youtubeHostPaused=false,youtubeLanguage='en';
  let vkBridge=null,vkSaveChain=Promise.resolve();
  const storageQueue=new Map();
  const storageCache=new Map();
  let storageWriteChain=Promise.resolve();
  const CLOUD_KEYS=['hospital3d-save-v3','hospital-profile-v3','hospital-daily-rewards-v2','hospitalSettings','hospital-language','hospital-crazygames-language-initialized-v1','hospital-y8-language-initialized-v1'];
  const SUPPORTED_LANGUAGES=new Set(['en','ru','es','pt','de','fr']);
  const normalizeLanguage=value=>{
    const code=String(value||'').trim().toLowerCase().split(/[-_]/)[0];
    return SUPPORTED_LANGUAGES.has(code)?code:'en';
  };
  const sendPlaygamaMessage=(message,data)=>{
    if(kind!=='playgama'||!ready||!window.bridge?.platform?.sendMessage)return false;
    try{const result=data===undefined?bridge.platform.sendMessage(message):bridge.platform.sendMessage(message,data);result?.catch?.(()=>{});return true;}catch(_){return false;}
  };
  const telemetryQueue=[];
  const sanitizeTelemetry=data=>Object.fromEntries(Object.entries(data||{}).filter(([,value])=>['string','number','boolean'].includes(typeof value)).slice(0,16));
  const sendTelemetry=entry=>{try{
    const result=bridge.analytics?.send?.(entry.name,entry.data);result?.catch?.(()=>{});
    const taskLevel=String(entry.data?.task_key||entry.data?.current_task||'').slice(0,64);
    const lifecycle=entry.name==='task_started'?'level_started':entry.name==='task_completed'?'level_completed':entry.name==='task_session_exit'?'level_failed':null;
    if(lifecycle&&taskLevel&&taskLevel!=='none')sendPlaygamaMessage(lifecycle,{world:'hospital_tasks',level:taskLevel});
  }catch(_){}};
  const sendY8Telemetry=entry=>{try{
    if(!y8Sdk?.trackCustomEvent)return;
    const numeric=['sequence','level','duration_seconds','coins','floor'].map(key=>entry.data?.[key]).find(Number.isFinite);
    y8Sdk.trackCustomEvent(entry.name,numeric??undefined);
  }catch(_){}};
  const flushTelemetry=()=>{if(kind!=='playgama'||!ready||!bridge.analytics?.send)return;while(telemetryQueue.length)sendTelemetry(telemetryQueue.shift());};
  const track=(name,data={})=>{
    const entry={name:String(name||'hospital_event').slice(0,64),data:sanitizeTelemetry(data)};
    if(kind==='playgama'&&ready&&bridge.analytics?.send)sendTelemetry(entry);
    else if(kind==='y8'&&ready)sendY8Telemetry(entry);
    else if(kind==='android'){try{window.AndroidBridge?.reportEvent?.(entry.name,JSON.stringify(entry.data));}catch(error){console.warn('[Android] AppMetrica event failed',error);}}
    else if(kind==='playgama'){telemetryQueue.push(entry);if(telemetryQueue.length>80)telemetryQueue.shift();}
  };
  const flushStorage=async()=>{
    if(kind!=='playgama'||!ready||!storageReady||!bridge.storage?.set||!storageQueue.size)return true;
    const entries=[...storageQueue.entries()];storageQueue.clear();
    storageWriteChain=storageWriteChain.catch(()=>{}).then(async()=>{await bridge.storage.set(entries.map(([key])=>key),entries.map(([,value])=>value));await bridge.storage.flush?.();});
    try{await storageWriteChain;return true;}catch(error){entries.forEach(([key,value])=>storageQueue.set(key,value));console.error('Playgama save failed',error);return false;}
  };
  const saveStorage=(key,value)=>{
    if(kind==='vk'){
      const normalized=String(value);storageCache.set(String(key),normalized);
      if(!ready||!vkBridge)return Promise.resolve(false);
      const base=`hospital_${String(key).replace(/[^a-zA-Z0-9_-]/g,'_')}`;
      const parts=normalized.match(/[\s\S]{1,3500}/g)||[''];
      vkSaveChain=vkSaveChain.catch(()=>{}).then(async()=>{
        for(let index=0;index<parts.length;index++)await vkBridge.send('VKWebAppStorageSet',{key:`${base}_${index}`,value:parts[index]});
        await vkBridge.send('VKWebAppStorageSet',{key:`${base}_parts`,value:String(parts.length)});
      });
      return vkSaveChain.then(()=>true).catch(error=>{console.warn('[VK Games] Cloud save failed',error);return false;});
    }
    if(kind==='youtube'){
      if(String(key)==='hospital-language')return Promise.resolve(true);
      storageCache.set(String(key),String(value));
      if(youtubeLoadComplete)return flushYouTubeStorage();
      return Promise.resolve(false);
    }
    if(kind==='android'){
      storageCache.set(String(key),String(value));
      try{window.AndroidBridge?.setData?.(String(key),String(value));return Promise.resolve(true);}catch(error){console.warn('[Android] Native save failed',error);return Promise.resolve(false);}
    }
    if(kind==='y8'){
      storageCache.set(String(key),String(value));
      if(y8Authenticated&&ready){clearTimeout(y8SaveTimer);const delay=Math.max(250,5200-(Date.now()-y8LastSaveAt));y8SaveTimer=setTimeout(()=>void flushY8Storage(),delay);}
      return Promise.resolve(true);
    }
    if(kind==='crazygames'){
      const normalized=String(value);
      storageCache.set(String(key),normalized);
      try{crazySdk?.data?.setItem?.(String(key),normalized);return Promise.resolve(true);}catch(error){console.warn('[CrazyGames] Data save failed',error);return Promise.resolve(false);}
    }
    if(kind!=='playgama')return Promise.resolve(true);
    storageCache.set(String(key),String(value));storageQueue.set(String(key),String(value));
    if(ready&&storageReady&&bridge.storage?.set)flushStorage();
    return Promise.resolve(ready&&storageReady);
  };
  const flushYouTubeStorage=async()=>{
    if(kind!=='youtube'||!youtubeLoadComplete||!window.ytgame?.game?.saveData)return false;
    clearTimeout(youtubeSaveTimer);youtubeSaveTimer=null;
    const snapshot=JSON.stringify(Object.fromEntries(CLOUD_KEYS.filter(key=>key!=='hospital-language').map(key=>[key,storageCache.get(key)??null])));
    console.info('[YouTube] saveData requested',{bytes:snapshot.length});
    // Invoke the SDK synchronously at the material-progress call site. The
    // certification test observes this signal; deferring it behind our own
    // promise chain could leave the test waiting even though the cache changed.
    let saveRequest;
    try{saveRequest=ytgame.game.saveData(snapshot);}catch(error){console.warn('[YouTube] saveData failed',error);return false;}
    youtubeSaveChain=youtubeSaveChain.catch(()=>{}).then(()=>saveRequest);
    try{await youtubeSaveChain;console.info('[YouTube] saveData completed');return true;}catch(error){console.warn('[YouTube] saveData failed',error);try{ytgame.health?.logWarning?.('Hospital save failed: '+error);}catch(_){}return false;}
  };
  async function restoreYouTubeStorage(){
    try{
      const raw=await ytgame.game.loadData();
      console.info('[YouTube] loadData completed',{hasData:!!raw});
      const cloud=raw?JSON.parse(raw):null;
      if(cloud&&typeof cloud==='object')CLOUD_KEYS.forEach(key=>{if(key==='hospital-language')return;const value=cloud[key];if(value==null)return;const normalized=typeof value==='string'?value:JSON.stringify(value);storageCache.set(key,normalized);});
    }catch(error){try{ytgame.health?.logWarning?.('Hospital load failed: '+error);}catch(_){} }
    youtubeLoadComplete=true;storageReady=true;return true;
  }
  const flushY8Storage=async()=>{
    if(kind!=='y8'||!ready||!y8Authenticated||!y8Sdk?.saveData)return true;
    clearTimeout(y8SaveTimer);y8SaveTimer=null;
    const snapshot=JSON.stringify(Object.fromEntries(CLOUD_KEYS.map(key=>[key,storageCache.get(key)??null])));
    y8SaveChain=y8SaveChain.catch(()=>{}).then(()=>y8Sdk.saveData({key:'hospital-cloud-v1',value:snapshot,retries:true}));
    try{await y8SaveChain;y8LastSaveAt=Date.now();return true;}catch(error){console.warn('Y8 cloud save failed',error);return false;}
  };
  async function restoreY8Storage(){
    CLOUD_KEYS.forEach(key=>{try{const value=localStorage.getItem(key);if(value!=null)storageCache.set(key,value);}catch(_){}});
    if(!y8Authenticated||!y8Sdk?.loadData){storageReady=true;return true;}
    try{
      const raw=await y8Sdk.loadData({key:'hospital-cloud-v1'});
      const cloud=raw?(typeof raw==='string'?JSON.parse(raw):raw):null;
      if(cloud&&typeof cloud==='object')CLOUD_KEYS.forEach(key=>{const value=cloud[key];if(value==null)return;const normalized=typeof value==='string'?value:JSON.stringify(value);storageCache.set(key,normalized);try{localStorage.setItem(key,normalized);}catch(_){}});
    }catch(error){console.warn('Y8 cloud load failed; local progress remains available.',error);}
    storageReady=true;return true;
  }
  async function restoreCloudStorage(){
    if(kind!=='playgama'||!bridge.storage?.get){storageReady=true;return true;}
    try{
      // The QA Reset Progress action reloads the iframe while the remote key
      // deletion is still settling. A short wait prevents restoring the old
      // snapshot during that narrow window (the reason a second reset worked).
      await new Promise(resolve=>setTimeout(resolve,600));
      const values=await bridge.storage.get(CLOUD_KEYS);
      const list=Array.isArray(values)?values:CLOUD_KEYS.map(key=>values&&values[key]);
      CLOUD_KEYS.forEach((key,index)=>{const value=list[index];if(value===null||value===undefined){storageCache.delete(key);try{localStorage.removeItem(key);}catch(_){}return;}const normalized=typeof value==='string'?value:JSON.stringify(value);storageCache.set(key,normalized);try{localStorage.setItem(key,normalized);}catch(_){}});
      window.__HOSPITAL_CLOUD_KEYS_LOADED__=storageCache.size;
    }catch(error){console.warn('Playgama cloud load failed; local progress remains available.',error);}
    storageReady=true;void flushStorage();return true;
  }
  async function restoreCrazyGamesStorage(){
    for(const key of CLOUD_KEYS){
      try{
        const value=crazySdk?.data?.getItem?.(key);
        // CrazyGames' Reset Progress clears the Data Module, but browser
        // localStorage survives the reload. Remove the fallback too, otherwise
        // it immediately resurrects the deleted cloud save.
        if(value===null||value===undefined){storageCache.delete(key);try{localStorage.removeItem(key);}catch(_){}continue;}
        const normalized=String(value);storageCache.set(key,normalized);localStorage.setItem(key,normalized);
      }catch(error){
        const local=localStorage.getItem(key);if(local!==null)storageCache.set(key,local);
        console.warn('[CrazyGames] Data load failed for',key,error);
      }
    }
    storageReady=true;return true;
  }
  async function restoreVkStorage(){
    const bases=CLOUD_KEYS.map(key=>`hospital_${key.replace(/[^a-zA-Z0-9_-]/g,'_')}`);
    try{
      const meta=await vkBridge.send('VKWebAppStorageGet',{keys:bases.map(base=>`${base}_parts`)});
      const counts=new Map((meta?.keys||[]).map(item=>[item.key,Math.max(0,Number(item.value)||0)]));
      const partKeys=[];
      bases.forEach(base=>{const count=counts.get(`${base}_parts`)||0;for(let index=0;index<count;index++)partKeys.push(`${base}_${index}`);});
      const chunks=partKeys.length?await vkBridge.send('VKWebAppStorageGet',{keys:partKeys}):{keys:[]};
      const values=new Map((chunks?.keys||[]).map(item=>[item.key,item.value||'']));
      CLOUD_KEYS.forEach((key,keyIndex)=>{
        const base=bases[keyIndex],count=counts.get(`${base}_parts`)||0;
        if(!count)return;
        const value=Array.from({length:count},(_,index)=>values.get(`${base}_${index}`)||'').join('');
        storageCache.set(key,value);
      });
      console.info('[VK Games] Cloud data loaded',{keys:storageCache.size});
    }catch(error){console.warn('[VK Games] Cloud load failed',error);}
    storageReady=true;return true;
  }
  const gameplayStart=()=>{if(!ready||gameplayActive||uiBreakActive||document.hidden||window.hospitalPlatformPaused||adActive)return;gameplayActive=true;if(kind==='crazygames'){try{crazySdk?.game?.gameplayStart?.();}catch(error){console.warn('[CrazyGames] gameplayStart failed',error);}}else sendPlaygamaMessage('gameplay_started');track('gameplay_resumed',{});};
  const gameplayStop=()=>{if(!gameplayActive)return;gameplayActive=false;if(kind==='crazygames'){try{crazySdk?.game?.gameplayStop?.();}catch(error){console.warn('[CrazyGames] gameplayStop failed',error);}}else sendPlaygamaMessage('gameplay_stopped');track('gameplay_paused',{ad:adActive});};
  const reportGameReady=async()=>{
    gameReadyRequested=true;
    if(gameReadySent||!ready)return gameReadySent;
    if(kind==='youtube'){
      try{ytgame.game.gameReady();gameReadySent=true;window.__HOSPITAL_GAME_READY_SENT__=true;return true;}catch(error){try{ytgame.health?.logWarning?.('gameReady failed: '+error);}catch(_){}return false;}
    }
    if(kind==='crazygames'){
      try{crazySdk?.game?.loadingStop?.();gameReadySent=true;window.__HOSPITAL_GAME_READY_SENT__=true;console.info('[CrazyGames] loadingStop acknowledged');gameplayStart();return true;}
      catch(error){console.warn('[CrazyGames] loadingStop failed',error);return false;}
    }
    if(kind!=='playgama')return false;
    if(gameReadySending)return false;
    if(!window.bridge?.platform?.sendMessage)return false;
    gameReadySending=true;
    try{
      await bridge.platform.sendMessage('game_ready');
      gameReadySent=true;window.__HOSPITAL_GAME_READY_SENT__=true;console.info('[Playgama] game_ready acknowledged');gameplayStart();return true;
    }catch(error){
      console.warn('[Playgama] game_ready was not accepted; retrying.',error);
      setTimeout(()=>void reportGameReady(),750);return false;
    }finally{gameReadySending=false;}
  };
  const setPlatformAudioEnabled=enabled=>{
    platformAudioEnabled=enabled!==false;window.hospitalPlatformAudioEnabled=platformAudioEnabled;
    if(window.setHospitalPlatformAudioEnabled)window.setHospitalPlatformAudioEnabled(platformAudioEnabled);
    else if(!platformAudioEnabled)window.pauseHospitalAudioForAd?.();
    else if(!window.hospitalPlatformPaused&&!adActive)window.resumeHospitalAudioAfterAd?.();
  };
  const setPaused=(paused,reportGameplay=true)=>{
    window.hospitalPlatformPaused=!!paused;
    document.body.classList.toggle('platform-ad-open',!!paused);
    if(paused){if(reportGameplay)gameplayStop();window.pauseHospitalAudioForAd?.();}else{if(platformAudioEnabled&&!adActive)window.resumeHospitalAudioAfterAd?.();if(reportGameplay)gameplayStart();}
    window.dispatchEvent(new CustomEvent(paused?'hospital-platform-pause':'hospital-platform-resume'));
  };
  // Some mobile host overlays (like/rating sheet) emit PAUSE=true but do not
  // reliably emit the matching false event. Once the page is visible and
  // focused again, clear that stale pause unless an advertisement is active.
  const recoverFromHostOverlay=()=>{
    if(document.hidden||adActive)return;
    setTimeout(()=>{if(!document.hidden&&!adActive&&window.hospitalPlatformPaused)setPaused(false);},120);
  };
  const finishReward=(granted=false)=>{
    const request=rewardRequest;rewardRequest=null;adActive=false;setPaused(false);
    if(granted)try{request?.resolve?.(true);}catch(_){ }
    else try{request?.resolve?.(false);}catch(_){ }
  };
  async function initPlaygama(){
    if(initializing)return initializing;
    if(ready&&storageReady)return true;
    if(!window.bridge)return false;
    initializing=(async()=>{try{
      await bridge.initialize();
      await restoreCloudStorage();
      // Keep an explicit saved choice. On a first launch use the host locale,
      // and fall back to English for every locale the game does not support.
      const savedLanguage=storageCache.get('hospital-language');
      const launchLanguage=savedLanguage?normalizeLanguage(savedLanguage):normalizeLanguage(bridge.platform?.language);
      storageCache.set('hospital-language',launchLanguage);
      storageQueue.set('hospital-language',launchLanguage);
      try{localStorage.setItem('hospital-language',launchLanguage);}catch(_){}
      window.applyLanguage?.(launchLanguage);
      ready=true;void flushStorage();
      flushTelemetry();track('session_start',{platform:kind});
      bridge.platform?.on?.(bridge.EVENT_NAME.AUDIO_STATE_CHANGED,enabled=>{if(enabled===false)window.pauseHospitalAudioForAd?.();else if(!adActive)window.resumeHospitalAudioAfterAd?.();});
      bridge.platform?.on?.(bridge.EVENT_NAME.PAUSE_STATE_CHANGED,paused=>setPaused(!!paused||adActive));
      bridge.advertisement?.on?.(bridge.EVENT_NAME.REWARDED_STATE_CHANGED,state=>{
        if(state==='rewarded'&&rewardRequest&&!rewardRequest.granted){rewardRequest.granted=true;}
        if(state==='closed'||state==='failed')finishReward(!!rewardRequest?.granted);
      });
      if(gameReadyRequested||window.hospitalGameReady)void reportGameReady();
      const readyWatch=setInterval(()=>{if(gameReadySent){clearInterval(readyWatch);return;}if(window.hospitalGameReady)void reportGameReady();},250);
      return true;
    }catch(error){console.warn('Playgama Bridge init failed; standalone mode remains available.',error);return false;}finally{initializing=null;}})();
    return initializing;
  }
  async function initCrazyGames(){
    if(initializing)return initializing;
    if(ready&&storageReady)return true;
    crazySdk=window.CrazyGames?.SDK;
    if(!crazySdk){storageReady=true;console.warn('[CrazyGames] SDK is unavailable');return false;}
    initializing=(async()=>{try{
      await crazySdk.init();
      await restoreCrazyGamesStorage();
      const systemInfo=crazySdk.user?.systemInfo||{};
      window.HOSPITAL_DEVICE_TYPE=String(systemInfo.device?.type||'').toLowerCase();
      // CrazyGames requires English on the very first launch. Once that launch
      // has been recorded, keep respecting the language explicitly chosen by
      // the player in the settings menu.
      const languageInitialized=storageCache.get('hospital-crazygames-language-initialized-v1')==='1';
      const savedLanguage=storageCache.get('hospital-language');
      const launchLanguage=languageInitialized&&savedLanguage?normalizeLanguage(savedLanguage):'en';
      storageCache.set('hospital-language',launchLanguage);
      storageCache.set('hospital-crazygames-language-initialized-v1','1');
      try{
        localStorage.setItem('hospital-language',launchLanguage);
        localStorage.setItem('hospital-crazygames-language-initialized-v1','1');
        crazySdk.data?.setItem?.('hospital-language',launchLanguage);
        crazySdk.data?.setItem?.('hospital-crazygames-language-initialized-v1','1');
      }catch(_){}
      window.applyLanguage?.(launchLanguage);
      ready=true;
      const applySettings=settings=>{
        const enabled=!(settings&&settings.muteAudio);
        console.info('[CrazyGames] Audio setting changed',{enabled});
        setPlatformAudioEnabled(enabled);
      };
      applySettings(crazySdk.game?.settings);
      crazySdk.game?.addSettingsChangeListener?.(applySettings);
      crazySdk.game?.loadingStart?.();
      console.info('[CrazyGames] SDK initialized',{environment:crazySdk.environment,locale:systemInfo.locale||'en',device:window.HOSPITAL_DEVICE_TYPE||'unknown'});
      if(gameReadyRequested||window.hospitalGameReady)void reportGameReady();
      return true;
    }catch(error){storageReady=true;console.warn('[CrazyGames] SDK initialization failed',error);return false;}finally{initializing=null;}})();
    return initializing;
  }
  async function initYouTube(){
    if(initializing)return initializing;
    if(ready&&storageReady){window.applyLanguage?.(youtubeLanguage);return true;}
    if(!window.ytgame){storageReady=true;console.warn('[YouTube] Playables SDK is unavailable');return false;}
    initializing=(async()=>{try{
      try{ytgame.game.firstFrameReady();}catch(error){console.warn('[YouTube] firstFrameReady failed',error);}
      try{youtubeLanguage=normalizeLanguage(await ytgame.system.getLanguage());}catch(_){youtubeLanguage='en';}
      window.HOSPITAL_LAUNCH_LANGUAGE=youtubeLanguage;
      await restoreYouTubeStorage();
      window.applyLanguage?.(youtubeLanguage);
      setPlatformAudioEnabled(ytgame.system.isAudioEnabled());
      ytgame.system.onAudioEnabledChange(enabled=>setPlatformAudioEnabled(enabled));
      ytgame.system.onPause(()=>{youtubeHostPaused=true;void flushYouTubeStorage();setPaused(true,false);});
      ytgame.system.onResume(()=>{youtubeHostPaused=false;setPaused(document.hidden,false);});
      ready=true;
      if(gameReadyRequested||window.hospitalGameReady)void reportGameReady();
      console.info('[YouTube] Playables SDK initialized',{language:youtubeLanguage,inPlayables:!!ytgame.IN_PLAYABLES_ENV});
      return true;
    }catch(error){storageReady=true;console.warn('[YouTube] SDK initialization failed',error);return false;}finally{initializing=null;}})();
    return initializing;
  }
  async function initY8(){
    if(initializing)return initializing;
    if(ready&&storageReady)return true;
    initializing=(async()=>{try{
      const config=window.__Y8_CONFIG__||{};
      console.info('[Y8] SDK initialization requested',{appId:config.appId||'(missing)',gameId:config.gameId||'(missing)'});
      if(!config.appId){console.error('[Y8] App ID is missing in y8-config.js');storageReady=true;return false;}
      await new Promise(resolve=>{
        let started=false;
        const start=async()=>{if(started)return;started=true;try{
          y8Sdk=window.y8?.sdk?.();if(!y8Sdk){console.error('[Y8] SDK object is unavailable');resolve();return;}
          let settleAuth;const authWait=new Promise(done=>{settleAuth=done;setTimeout(done,3500);});
          const initPromise=y8Sdk.init({appId:String(config.appId),autoLogin:true},config.gameId?{gameId:String(config.gameId),preloadAdBreaks:'on',sound:'on',onReady:()=>{y8AdsReady=true;console.info('[Y8 Ads] Ready. Ad requests can now be served.');}}:undefined);
          y8Sdk.onAuth?.((user,error)=>{y8Authenticated=!!user&&!error;if(error)console.warn('[Y8] Authentication failed',error);else console.info('[Y8] Authentication state:',y8Authenticated?'signed in':'guest');settleAuth?.();});
          await initPromise;ready=true;console.info('[Y8] SDK initialized successfully');await authWait;
          await restoreY8Storage();
          // Y8 moderation requires English on the first launch. Once that
          // baseline has been recorded, keep respecting the language selected
          // by the player in the in-game settings.
          const languageInitialized=storageCache.get('hospital-y8-language-initialized-v1')==='1';
          const savedLanguage=storageCache.get('hospital-language');
          const launchLanguage=languageInitialized&&savedLanguage?normalizeLanguage(savedLanguage):'en';
          storageCache.set('hospital-language',launchLanguage);
          storageCache.set('hospital-y8-language-initialized-v1','1');
          try{localStorage.setItem('hospital-language',launchLanguage);localStorage.setItem('hospital-y8-language-initialized-v1','1');}catch(_){}
          window.applyLanguage?.(launchLanguage);
          saveStorage('hospital-language',launchLanguage);
          saveStorage('hospital-y8-language-initialized-v1','1');
          track('session_start',{platform:'y8'});
        }catch(error){console.warn('Y8 SDK init failed; local mode remains available.',error);storageReady=true;}resolve();};
        window.addEventListener('y8sdk.ready',start,{once:true});
        try{window.y8?.emitReadyEvent?.();}catch(_){}
        setTimeout(start,8000);
      });
      return ready;
    }finally{initializing=null;}})();
    return initializing;
  }
  async function initVk(){
    if(initializing)return initializing;
    if(ready&&storageReady)return true;
    vkBridge=window.vkBridge;
    if(!vkBridge){storageReady=true;console.warn('[VK Games] VK Bridge is unavailable');return false;}
    initializing=(async()=>{try{
      const withTimeout=(promise,label,timeout=5000)=>Promise.race([
        Promise.resolve(promise),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error(`${label} timed out`)),timeout))
      ]);
      await withTimeout(vkBridge.send('VKWebAppInit'),'VKWebAppInit');
      ready=true;
      await withTimeout(restoreVkStorage(),'VK storage restore',7000);
      const params=new URLSearchParams(location.search);
      const savedLanguage=storageCache.get('hospital-language');
      const launchLanguage=savedLanguage?normalizeLanguage(savedLanguage):normalizeLanguage(params.get('vk_language')||'ru');
      window.applyLanguage?.(launchLanguage);
      vkBridge.subscribe(event=>{
        const type=event?.detail?.type;
        if(type==='VKWebAppViewHide')setPaused(true,false);
        else if(type==='VKWebAppViewRestore')setPaused(false,false);
      });
      console.info('[VK Games] VK Bridge initialized',{language:launchLanguage});
      return true;
    }catch(error){storageReady=true;console.warn('[VK Games] Initialization failed',error);return false;}finally{initializing=null;}})();
    return initializing;
  }
  async function init(){
    if(kind==='vk')return initVk();
    if(kind==='youtube')return initYouTube();
    if(kind==='crazygames')return initCrazyGames();
    if(kind==='playgama')return initPlaygama();
    if(kind==='y8')return initY8();
    if(kind==='android'){
      CLOUD_KEYS.forEach(key=>{try{const value=window.AndroidBridge?.getData?.(key);if(value!=null&&value!==''){storageCache.set(key,String(value));localStorage.setItem(key,String(value));}}catch(error){console.warn('[Android] Native load failed for',key,error);}});
      ready=true;storageReady=true;console.info('[Android] Native bridge initialized');return true;
    }
    ready=kind==='yandex'?!!window.ysdk:true;return ready;
  }
  async function rewarded(placement='hospital_reward'){
    if(adActive)return false;
    if(kind==='vk'){
      if(!ready)await initVk();
      if(!ready||!vkBridge)return false;
      adActive=true;setPaused(true);
      console.info('[VK Games Ads] Rewarded requested:',placement);
      try{
        const result=await vkBridge.send('VKWebAppShowNativeAds',{ad_format:'reward'});
        return result?.result===true;
      }catch(error){console.warn('[VK Games Ads] Rewarded unavailable',error);return false;}
      finally{adActive=false;setPaused(false);}
    }
    if(kind==='crazygames'){
      if(!ready)await initCrazyGames();
      if(!ready||!crazySdk?.ad?.requestAd||adActive)return false;
      console.info('[CrazyGames Ads] Rewarded requested:',placement);
      return new Promise(resolve=>{let finished=false;const finish=(granted,reason)=>{if(finished)return;finished=true;adActive=false;setPaused(false);track('ad_completed',{format:'rewarded',placement,granted,reason});resolve(granted);};try{crazySdk.ad.requestAd('rewarded',{adStarted:()=>{adActive=true;setPaused(true);console.info('[CrazyGames Ads] Rewarded started');track('ad_started',{format:'rewarded',placement});},adFinished:()=>finish(true,'finished'),adError:(error,errorData)=>{console.warn('[CrazyGames Ads] Rewarded error',error,errorData);finish(false,errorData?.reason||'error');}});}catch(error){console.error('[CrazyGames Ads] Rewarded request failed',error);finish(false,'request-error');}});
    }
    if(kind==='youtube'){
      if(!ready)await initYouTube();
      if(!ready||!ytgame?.ads?.requestRewardedAd)return false;
      try{return !!(await ytgame.ads.requestRewardedAd(String(placement).slice(0,64)));}catch(error){try{ytgame.health?.logWarning?.('Rewarded ad failed: '+error);}catch(_){}return false;}
    }
    if(kind==='android'){
      if(!ready)await init();
      if(!window.AndroidBridge?.showRewarded||androidRewardRequest)return false;
      console.info('[Android Ads] Rewarded requested:',placement);
      return new Promise(resolve=>{androidRewardRequest={resolve,paused:false};try{window.AndroidBridge.showRewarded(String(placement));}catch(error){console.error('[Android Ads] Request failed',error);androidRewardRequest=null;resolve(false);}});
    }
    if(kind==='playgama'){
      if(!ready)await initPlaygama();
      if(!ready||!bridge?.advertisement?.isRewardedSupported)return false;
      window.dispatchEvent(new Event('hospital-before-platform-ad'));
      await Promise.resolve();
      await flushStorage();
      adActive=true;setPaused(true);
      return new Promise(resolve=>{
        rewardRequest={resolve,granted:false};
        try{bridge.advertisement.showRewarded(placement);}catch(error){console.warn('Playgama rewarded ad failed',error);finishReward(false);}
      });
    }
    if(kind==='y8'){
      if(!ready)await initY8();
      console.info('[Y8 Ads] Rewarded ad requested:',placement);
      if(!ready||!y8AdsReady||!y8Sdk?.showAd){console.warn('[Y8 Ads] Rewarded ad cannot start yet',{sdkReady:ready,adsReady:y8AdsReady,showAdAvailable:!!y8Sdk?.showAd});return false;}
      return new Promise(resolve=>{
        let finished=false,granted=false,paused=false;
        const finish=info=>{if(finished)return;finished=true;adActive=false;if(paused){paused=false;setPaused(false);}console.info('[Y8 Ads] Rewarded break finished:',info?.breakStatus||'unknown','reward:',granted);resolve(granted);};
        console.info('[Y8 Ads] Sending rewarded request to Y8; waiting for availability...');
        y8Sdk.showAd({type:'reward',name:String(placement).slice(0,64),beforeAd:()=>{console.info('[Y8 Ads] Rewarded ad started');adActive=true;paused=true;setPaused(true);},afterAd:()=>{console.info('[Y8 Ads] Rewarded ad closed; resuming game');adActive=false;if(paused){paused=false;setPaused(false);}},beforeReward:showAdFn=>{console.info('[Y8 Ads] Rewarded creative is available; displaying it now');showAdFn();},adViewed:()=>{granted=true;console.info('[Y8 Ads] Rewarded ad fully viewed; reward approved');},adDismissed:()=>{console.info('[Y8 Ads] Rewarded ad dismissed; no reward');},adBreakDone:finish}).catch(error=>{console.error('[Y8 Ads] Rewarded request failed',error);finish({breakStatus:'request-error'});});
      });
    }
    const sdk=window.ysdk||window.YaGamesSDK;
    if(kind==='yandex'&&sdk?.adv?.showRewardedVideo){
      adActive=true;setPaused(true);
      return new Promise(resolve=>{let granted=false;sdk.adv.showRewardedVideo({callbacks:{onRewarded:()=>{granted=true;},onClose:()=>{adActive=false;setPaused(false);resolve(granted);},onError:()=>{adActive=false;setPaused(false);resolve(false);}}});});
    }
    // Standalone development: keep both reward flows testable without an SDK.
    return kind==='local';
  }
  async function interstitial(placement='hospital_level_continue'){
    if(kind==='crazygames'){
      if(!ready)await initCrazyGames();
      if(!ready||!crazySdk?.ad?.requestAd||adActive)return false;
      console.info('[CrazyGames Ads] Midgame requested:',placement);
      return new Promise(resolve=>{let finished=false;const finish=(shown,reason)=>{if(finished)return;finished=true;adActive=false;setPaused(false);track('ad_completed',{format:'midgame',placement,shown,reason});resolve(shown);};try{crazySdk.ad.requestAd('midgame',{adStarted:()=>{adActive=true;setPaused(true);console.info('[CrazyGames Ads] Midgame started');track('ad_started',{format:'midgame',placement});},adFinished:()=>finish(true,'finished'),adError:(error,errorData)=>{console.warn('[CrazyGames Ads] Midgame error',error,errorData);finish(false,errorData?.reason||'error');}});}catch(error){console.error('[CrazyGames Ads] Midgame request failed',error);finish(false,'request-error');}});
    }
    if(kind==='youtube'){
      if(!ready)await initYouTube();
      if(!ready||!ytgame?.ads?.requestInterstitialAd)return false;
      try{await ytgame.ads.requestInterstitialAd();return true;}catch(error){try{ytgame.health?.logWarning?.('Interstitial ad failed: '+error);}catch(_){}return false;}
    }
    if(kind==='android'){
      if(!ready)await init();
      if(!window.AndroidBridge?.showInterstitial||androidInterstitialRequest)return false;
      console.info('[Android Ads] Interstitial requested:',placement);
      return new Promise(resolve=>{androidInterstitialRequest={resolve,paused:false};try{window.AndroidBridge.showInterstitial(String(placement));}catch(error){console.error('[Android Ads] Request failed',error);androidInterstitialRequest=null;resolve(false);}});
    }
    if(kind!=='y8')return false;
    if(!ready)await initY8();
    console.info('[Y8 Ads] Interstitial requested:',placement);
    if(!ready||!y8AdsReady||!y8Sdk?.showAd){console.warn('[Y8 Ads] Interstitial cannot start yet',{sdkReady:ready,adsReady:y8AdsReady,showAdAvailable:!!y8Sdk?.showAd});return false;}
    return new Promise(resolve=>{let finished=false,paused=false;const finish=info=>{if(finished)return;finished=true;adActive=false;if(paused){paused=false;setPaused(false);}console.info('[Y8 Ads] Interstitial break finished:',info?.breakStatus||'unknown');resolve(info?.breakStatus==='viewed');};console.info('[Y8 Ads] Sending interstitial request to Y8; waiting...');y8Sdk.showAd({type:'next',name:String(placement).slice(0,64),beforeAd:()=>{console.info('[Y8 Ads] Interstitial started');adActive=true;paused=true;setPaused(true);},afterAd:()=>{console.info('[Y8 Ads] Interstitial closed; resuming game');adActive=false;if(paused){paused=false;setPaused(false);}},adBreakDone:finish}).catch(error=>{console.error('[Y8 Ads] Interstitial request failed',error);finish({breakStatus:'request-error'});});});
  }
  window.HospitalPlatform={kind,init,rewarded,interstitial,track,saveStorage,getStorage:key=>storageCache.get(String(key))??null,gameReady:reportGameReady,adsEnabled:true,get ready(){return ready;},get storageReady(){return storageReady;},get adActive(){return adActive;}};
  window.trackHospitalEvent=track;
  window.showHospitalRewardedAd=(grant,placement='hospital_level_upgrade')=>rewarded(placement).then(granted=>{if(granted)grant?.();return granted;});
  window.showHospitalInterstitial=(done,placement='hospital_level_continue')=>interstitial(placement).finally(()=>done?.());
  window.__hospitalAndroidAdStarted=()=>{
    const request=androidRewardRequest||androidInterstitialRequest;if(!request)return;
    request.paused=true;adActive=true;setPaused(true);console.info('[Android Ads] Ad started');
  };
  window.__hospitalAndroidRewardResult=granted=>{
    const request=androidRewardRequest;androidRewardRequest=null;adActive=false;
    if(request?.paused)setPaused(false);console.info('[Android Ads] Rewarded finished. Reward:',!!granted);request?.resolve?.(!!granted);
  };
  window.__hospitalAndroidInterstitialResult=()=>{
    const request=androidInterstitialRequest;androidInterstitialRequest=null;adActive=false;
    if(request?.paused)setPaused(false);console.info('[Android Ads] Interstitial finished');request?.resolve?.(true);
  };
  window.__hospitalAndroidPause=()=>{if(!adActive)setPaused(true);};
  window.__hospitalAndroidResume=()=>{if(!adActive)setPaused(false);};
  // Start the platform handshake as soon as the adapter is evaluated. Waiting for
  // window.load is too late for Playgama's readiness audit.
  init();
  const refreshUiBreak=()=>{
    const blocked=!!document.querySelector('#settings-panel.open,#profile-panel.open,#customization-panel.open,#care-event-panel.open,#level-up-panel.show,#daily-reward.show');
    if(blocked===uiBreakActive)return;uiBreakActive=blocked;if(blocked)gameplayStop();else gameplayStart();
  };
  new MutationObserver(refreshUiBreak).observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['class','aria-hidden']});
  document.addEventListener('visibilitychange',()=>{
    if(kind==='youtube'){setPaused(document.hidden||youtubeHostPaused,false);return;}
    if(kind==='crazygames'){setPaused(document.hidden||adActive,false);return;}
    if(document.hidden)gameplayStop();else{recoverFromHostOverlay();gameplayStart();}
  });
  window.addEventListener('blur',()=>{if(kind==='youtube')return;if(kind==='crazygames')setPaused(true,false);else gameplayStop();});
  window.addEventListener('focus',()=>{if(kind==='youtube')return;if(kind==='crazygames'){setPaused(adActive,false);if(!adActive)gameplayStart();}else{recoverFromHostOverlay();gameplayStart();}});
  window.addEventListener('pageshow',recoverFromHostOverlay);
  document.addEventListener('pointerdown',recoverFromHostOverlay,{passive:true});
  window.addEventListener('pagehide',()=>{
    const context=window.getHospitalAnalyticsContext?.()||{};
    if(context.current_task&&context.current_task!=='none')track('task_session_exit',context);
    track('session_end',{reason:'pagehide',...context});
  });
})();
