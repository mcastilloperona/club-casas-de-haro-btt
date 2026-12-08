(function(){
 'use strict';
 const api='https://tjdtbsroqpbpkyysqjuv.supabase.co/functions/v1/news-push';
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const installed=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 function init(){
  if(document.getElementById('avisos-news'))return;
  const main=document.querySelector('main');if(!main)return;
  const panel=document.createElement('section');panel.id='avisos-news';panel.className='news-push-panel';panel.setAttribute('aria-label','Avisos públicos de BTT News');
  panel.innerHTML='<div><strong>🔔 Avisos de BTT News</strong><p>Recibe las nuevas noticias del club en tu móvil, sin cuenta ni registro. Al tocar el aviso se abre News.</p></div><div class="news-push-actions"><button type="button" class="news-push-enable">Activar avisos de News</button><button type="button" class="news-push-test" hidden>Enviar aviso de prueba</button><button type="button" class="news-push-disable" hidden>Desactivar avisos de News</button></div><p class="news-push-status" role="status" aria-live="polite"></p>';
  const anchor=main.querySelector('.kit-stripes');if(anchor)anchor.after(panel);else main.prepend(panel);
  const style=document.createElement('style');style.textContent='.news-push-panel{display:flex;flex-wrap:wrap;align-items:center;gap:14px 28px;width:min(1120px,92%);margin:24px auto;padding:20px 24px;border:1px solid #b9dce8;border-radius:18px;background:#fff;color:#06264b;scroll-margin-top:90px}.news-push-panel>div:first-child{flex:1 1 320px}.news-push-panel strong{font-size:18px}.news-push-panel p{margin:6px 0 0;font-size:14px;line-height:1.5}.news-push-actions{display:flex;flex-wrap:wrap;gap:8px}.news-push-actions button{border:0;border-radius:999px;padding:12px 16px;font:inherit;font-size:14px;font-weight:800;cursor:pointer;background:#06264b;color:#fff}.news-push-actions button:disabled{opacity:.55;cursor:default}.news-push-actions .news-push-disable{background:#edf4f7;color:#06264b}.news-push-panel [hidden]{display:none!important}.news-push-status{flex-basis:100%;color:#526779}.news-push-status:empty{display:none}@media(max-width:767px){.news-push-panel{padding:18px}.news-push-actions{width:100%}.news-push-enable{width:100%}}';document.head.appendChild(style);
  const enable=panel.querySelector('.news-push-enable'),disable=panel.querySelector('.news-push-disable'),test=panel.querySelector('.news-push-test'),status=panel.querySelector('.news-push-status');
  let key='',subscription=null,active=false,busy=false;
  function controls(){enable.hidden=active;disable.hidden=!active;test.hidden=!active;[enable,disable,test].forEach(b=>b.disabled=busy);}
  if(ios&&!installed){enable.hidden=true;status.textContent='En iPhone o iPad, añade la web a la pantalla de inicio y ábrela desde su icono para permitir los avisos.';return;}
  if(!window.isSecureContext||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){enable.hidden=true;status.textContent='Este navegador no permite avisos push. Usa la web instalada en un navegador compatible.';return;}
  const request=async(action,sub)=>{
   const response=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,subscription:sub.toJSON()}),signal:AbortSignal.timeout(12000)});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'No se pudo conectar con los avisos.');return data.active===true;
  };
  const registration=async()=>{
   const reg=await navigator.serviceWorker.register('/sw.js',{scope:'/'});
   if(reg.active)return reg;
   return Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('No se pudo preparar el dispositivo. Vuelve a intentarlo.')),12000))]);
  };
  async function load(){
   if(busy)return;busy=true;controls();
   try{
    const response=await fetch(api,{signal:AbortSignal.timeout(12000)});if(!response.ok)throw new Error('No se pudo conectar con los avisos. Pulsa para reintentar.');
    key=(await response.json()).publicKey;
    const reg=await registration();subscription=await reg.pushManager.getSubscription();
    active=Notification.permission==='granted'&&!!subscription&&await request('status',subscription);
    status.textContent=active?'Avisos de News activados en este dispositivo. No dependen de Socios.':Notification.permission==='denied'?'Los avisos están bloqueados. Permite las notificaciones de esta web en los ajustes del navegador.':'Permite las notificaciones una vez para recibir las próximas noticias, también con la app cerrada.';
   }catch(error){active=false;status.textContent=error.message;}finally{busy=false;controls();}
  }
  enable.addEventListener('click',async()=>{
   if(busy)return;
   if(!key){await load();return;}
   busy=true;controls();
   try{
    // Keep the native permission request directly inside the user's tap.
    const permission=await Notification.requestPermission();
    if(permission!=='granted')throw new Error('No se han permitido los avisos. Puedes activarlos desde los ajustes de este sitio.');
    const reg=await registration();subscription=await reg.pushManager.getSubscription();
    if(!subscription){const raw=atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4));subscription=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(raw,c=>c.charCodeAt(0))});}
    active=await request('subscribe',subscription);
    status.textContent='Avisos de News activados. Recibirás un aviso de confirmación en el próximo minuto.';
   }catch(error){status.textContent=error.message;}finally{busy=false;controls();}
  });
  disable.addEventListener('click',async()=>{
   if(busy||!subscription)return;busy=true;controls();
   try{active=await request('unsubscribe',subscription);status.textContent='Avisos de News desactivados en este dispositivo.';}
   catch(error){status.textContent=error.message;}finally{busy=false;controls();}
   // Do not unsubscribe the shared browser endpoint: member chats may still use it.
  });
  test.addEventListener('click',async()=>{
   if(busy||!subscription)return;busy=true;controls();
   try{active=await request('test',subscription);status.textContent=active?'Prueba solicitada. El aviso abrirá BTT News y se procesa en el próximo minuto.':'Activa primero los avisos de News.';}
   catch(error){status.textContent=error.message;}finally{busy=false;controls();}
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
  load();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
