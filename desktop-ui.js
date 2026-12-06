// Layout-scale the UI before painting, rather than enlarging a cached bitmap.
(()=>{
  const style=document.createElement('style');
  style.textContent=`
  html.desktop-ui #hud-primary{zoom:var(--desktop-ui-scale);transform:scale(1.36)!important;left:20px!important;top:17px!important}
  html.desktop-ui #btn-settings{zoom:var(--desktop-ui-scale);transform:scale(1.36)!important;right:20px!important;top:18px!important}
  html.desktop-ui :is(#settings-box,.profile-card,.customization-window,.care-event-window,.level-up-card,.daily-card){zoom:var(--desktop-ui-scale);flex-shrink:0;max-width:none!important;max-height:none!important}
  html.desktop-ui .customization-window{width:700px!important;height:445px!important}
  html.desktop-ui .customization-window::before{height:78px!important}
  html.desktop-ui .customization-title{top:24px!important;font-size:26px!important}
  html.desktop-ui .customization-close{top:15px!important;right:17px!important;width:43px!important;height:43px!important;font-size:23px!important}
  html.desktop-ui .customization-body{left:19px!important;right:19px!important;top:94px!important;bottom:17px!important;grid-template-rows:44px minmax(0,1fr)!important;gap:10px!important}
  html.desktop-ui .customization-catalog{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:10px!important}
  html.desktop-ui .customization-tab{font-size:15px!important}
  html.desktop-ui .customization-item{padding:8px 9px!important;grid-template-rows:minmax(0,1fr) auto auto auto!important}
  html.desktop-ui .customization-item img{max-height:125px!important;transform:none!important}
  html.desktop-ui .customization-item-name{font-size:14px!important;white-space:normal!important}
  html.desktop-ui .customization-item-bonus{font-size:10px!important;min-height:22px!important}
  html.desktop-ui .customization-item-source{font-size:8px!important}
  html.desktop-ui .customization-item-lock{top:11px!important;right:11px!important;width:35px!important;height:35px!important}
  html.desktop-ui .loading-footer{zoom:var(--desktop-ui-scale);width:430px!important}
  html.desktop-ui .loading-label{font-size:22px!important}
  html.desktop-ui :is(#settings-panel,#profile-panel,#customization-panel,#care-event-panel,#level-up-panel,#daily-reward){backdrop-filter:blur(calc(8px * var(--desktop-ui-scale)))!important;-webkit-backdrop-filter:blur(calc(8px * var(--desktop-ui-scale)))!important}
  html.desktop-ui #tutorial-objective{zoom:var(--desktop-ui-scale);width:340px!important;top:10px!important;transform:translate(-50%,-42px) scale(.8)!important}
  html.desktop-ui #tutorial-objective.show{transform:translate(-50%,0) scale(.8)!important}
  html.desktop-ui .zprog{zoom:var(--desktop-ui-scale);scale:none;transform:translate(-50%,-50%);transform-origin:center}
  html.desktop-ui .speech-bubble{zoom:var(--desktop-ui-scale);max-width:230px!important;font-size:12px!important;padding:6px 10px 7px!important}
  html.desktop-ui :is(#coin-case-hint,#coin-case-reward,#bakery-stock-alert,#emergency-deadline,.emergency-destination-marker){zoom:var(--desktop-ui-scale)}
  html.desktop-ui .profile-card{width:510px!important}
  html.desktop-ui .care-event-window{width:720px!important}
  html.desktop-ui .level-up-card{width:650px!important}
  html.desktop-ui .level-up-banner{height:140px!important;margin-bottom:-20px!important}
  html.desktop-ui .level-up-title{font-size:32px!important}
  html.desktop-ui .level-up-subtitle{font-size:13px!important}
  html.desktop-ui .daily-card{width:620px!important}
  html.desktop-ui #settings-box{width:360px!important;min-width:0!important}
  html.desktop-ui .zcard{zoom:var(--purchase-card-zoom);transform:translate(-50%,calc(-100% - 14px))!important;transition:opacity .22s;will-change:auto;background:rgba(222,240,250,.94)}
  `;
  document.head.appendChild(style);
  function resize(){
    const desktop=matchMedia('(pointer:fine)').matches;
    const scale=Math.min(innerWidth/1600,innerHeight/900);
    document.documentElement.classList.toggle('desktop-ui',desktop);
    document.documentElement.style.setProperty('--desktop-ui-scale',scale);
    document.documentElement.style.setProperty('--purchase-card-zoom',scale*.8);
    window.purchaseCardLayoutZoom=desktop?scale*.8:1;
    window.worldIndicatorLayoutZoom=desktop?scale:1;
  }
  addEventListener('resize',resize);resize();
})();
