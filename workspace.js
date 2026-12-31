(function(){
'use strict';
const views=['en-vivo','ajuste','alinear','sesiones'],steps=['medir','resultados'];
const $=id=>document.getElementById(id);
let view='en-vivo',step='medir',lastAdjustStep='medir',initialized=false,messageTimer=0;
function message(s){$('workspaceMessage').textContent=s;clearTimeout(messageTimer);if(s)messageTimer=setTimeout(()=>$('workspaceMessage').textContent='',6000)}
function parseHash(){const h=location.hash.slice(1);if(h==='ajuste-resultados')return ['ajuste','resultados'];if(views.includes(h))return [h,'medir'];return ['en-vivo','medir']}
function hashFor(v,s){return '#'+(v==='ajuste'&&s==='resultados'?'ajuste-resultados':v)}
function blocked(v,s){return initialized&&(view!==v||view==='ajuste'&&step!==s)&&(window.sonrLab?.isBusy?.()||window.sonrTuningBusy?.())}
function show(v,s='medir',{historyMode='push',scroll=true}={}){
 if(!views.includes(v))v='en-vivo';if(!steps.includes(s))s='medir';
 if(blocked(v,s)){message('Termina o cancela la medición activa antes de cambiar de área.');if(historyMode==='external')history.replaceState(null,'',hashFor(view,step));return false}
 const changed=!initialized||v!==view||v==='ajuste'&&s!==step;view=v;step=s;if(v==='ajuste')lastAdjustStep=s;initialized=true;window.sonrWorkspaceView=v;
 for(const x of views)$('view-'+x).hidden=x!==v;
 for(const x of steps)$('adjust-'+x).hidden=x!==s;
 document.querySelectorAll('.bottomnav [data-view]').forEach(b=>b.setAttribute('aria-current',b.dataset.view===v?'page':'false'));
 document.querySelectorAll('[data-adjust]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.adjust===s)));
 if(historyMode==='push'&&location.hash!==hashFor(v,s))history.pushState(null,'',hashFor(v,s));
 if(historyMode==='replace')history.replaceState(null,'',hashFor(v,s));
 if(changed){message('');if(scroll)window.scrollTo({top:0,behavior:'auto'});requestAnimationFrame(()=>{window.dispatchEvent(new Event('resize'));window.sonrLab?.refresh?.()})}
 return true;
}
document.querySelectorAll('.bottomnav [data-view]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.view,b.dataset.view==='ajuste'?lastAdjustStep:'medir')));
document.querySelectorAll('[data-adjust]').forEach(b=>b.addEventListener('click',()=>show('ajuste',b.dataset.adjust)));
$('goResults').addEventListener('click',()=>show('ajuste','resultados'));
$('goVerify').addEventListener('click',()=>{if(window.sonrLab?.prepareAfter?.())show('ajuste','medir');else message('Termina la medición actual.')});
$('goSweep').addEventListener('click',()=>{if(!window.sonrLab){message('El laboratorio todavía se está preparando.');return}const error=window.sonrLab.prepareSweep();if(error){show('sesiones');message(error)}else show('ajuste','medir')});
function onHistory(){const [v,s]=parseHash();show(v,s,{historyMode:'external'})}
window.addEventListener('hashchange',onHistory);window.addEventListener('popstate',onHistory);
document.querySelectorAll('details').forEach(d=>d.addEventListener('toggle',()=>{if(d.open)requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')))}));
window.sonrWorkspace={show,message,getView:()=>({view,step})};
const [v,s]=parseHash();show(v,s,{historyMode:'replace',scroll:false});
})();
