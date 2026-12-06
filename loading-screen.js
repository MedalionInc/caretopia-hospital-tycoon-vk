(function(){
  const screen=document.getElementById('loading-screen');
  const fill=screen?.querySelector('.loading-fill');
  if(!screen||!fill)return;

  const started=performance.now();
  const MIN_VISIBLE_MS=2200;
  let progress=4;
  let finished=false;
  let preloadFinished=false;
  const draw=value=>{
    progress=Math.max(progress,Math.min(100,value));
    fill.style.width=`${progress}%`;
    screen.setAttribute('aria-valuenow',String(Math.round(progress)));
  };
  const finish=()=>{
    if(finished)return;
    finished=true;
    draw(100);
    const minimumDelay=Math.max(0,MIN_VISIBLE_MS-(performance.now()-started));
    setTimeout(()=>{
      screen.classList.add('is-complete');
      setTimeout(()=>{
        window.hospitalLoadingComplete=true;
        window.dispatchEvent(new Event('hospital-loading-complete'));
        screen.remove();
      },560);
    },minimumDelay+180);
  };

  const preloadPackagedAssets=async()=>{
    let assets=[];
    try{
      const response=await fetch('asset-manifest.json',{cache:'default'});
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const manifest=await response.json();
      assets=Array.isArray(manifest)?manifest:(manifest.assets||[]);
    }catch(error){
      // Local prototype runs without a generated manifest. Platform builds
      // generate it and therefore warm every packaged model/image/sound here.
      console.info('[Loading] Asset manifest is unavailable; using runtime loading.',error?.message||error);
      draw(88);
      preloadFinished=true;
      return;
    }
    if(!assets.length){draw(88);preloadFinished=true;return;}
    let cursor=0;
    let completed=0;
    const worker=async()=>{
      while(cursor<assets.length){
        const url=assets[cursor++];
        try{
          const response=await fetch(url,{cache:'default'});
          if(!response.ok)throw new Error(`HTTP ${response.status}`);
          await response.arrayBuffer();
        }catch(error){
          console.warn('[Loading] Failed to preload asset:',url,error);
        }finally{
          completed++;
          draw(6+(completed/assets.length)*82);
        }
      }
    };
    await Promise.all(Array.from({length:Math.min(8,assets.length)},worker));
    preloadFinished=true;
    draw(88);
    console.info(`[Loading] Preloaded ${completed} packaged assets.`);
  };

  window.hospitalPreloadPromise=preloadPackagedAssets();

  const timer=setInterval(()=>{
    if(preloadFinished&&window.hospitalGameReady){clearInterval(timer);finish();return;}
    if(preloadFinished)draw(Math.min(98,progress+.25));
  },100);

  window.addEventListener('load',()=>draw(Math.max(progress,6)),{once:true});
  window.addEventListener('hospital-language-changed',()=>{
    const label=screen.querySelector('[data-i18n="loading"]');
    if(label)label.textContent=window.t?.('loading','Loading')||'Loading';
  });
})();
