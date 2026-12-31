'use strict';
const $=id=>document.getElementById(id), canvas=$('plot'), g=canvas.getContext('2d');
let marker=null,pinned=[],specPaused=false,specLast=0,specRows=[],specWidth=240,specHeight=150; const sc=$('spectro'),sg=sc.getContext('2d');
let captureKey=null,calProfiles={},peakUntil=0,scanBins=[],fftBins=[],specBins=[],analysisInterval=80,awakeLock=null,routeSnapshot=null;
let responseRows=[],responseName='Sin compensación',responseSignature='raw',responseLUT=null,sharedProfileData=null;
const genericResponse=[[30,6],[60,0],[16000,0],[20000,6]];
function responseAt(rows,f){if(!rows.length||f<rows[0][0]||f>rows[rows.length-1][0])return 0;let lo=0,hi=rows.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(rows[m][0]<=f)lo=m;else hi=m}const [a,b]=rows[lo],[c,d]=rows[hi];return a===c?b:b+(d-b)*Math.log(f/a)/Math.log(c/a)}
function readResponseProfile(){
 const mode=$('responseProfile').value;responseRows=[];responseName='Sin compensación';responseSignature='raw';
 if(mode==='generic'){responseRows=genericResponse;responseName='iPhone experimental';responseSignature='generic'}
 if(mode==='file'){try{const v=sharedProfileData||JSON.parse(localStorage.getItem('sonr-acoustic-prefs-v1')||'{}');if(Array.isArray(v.fileRows)&&v.fileRows.length>=2&&v.fileRows.every((r,i)=>Array.isArray(r)&&Number.isFinite(r[0])&&r[0]>0&&Number.isFinite(r[1])&&Math.abs(r[1])<=60&&(!i||r[0]>v.fileRows[i-1][0]))){responseRows=v.fileRows;responseName='Archivo: '+(v.fileName||'Micrófono personalizado');let hash=2166136261;for(const c of JSON.stringify(responseRows))hash=Math.imul(hash^c.charCodeAt(0),16777619);responseSignature='file:'+hash}else throw Error()}catch{$('responseProfile').value='raw';$('responseNotice').textContent='Importa primero un archivo de calibración en Acoustic Lab. Se mantiene la respuesta sin compensación.';return}}
 $('responseNotice').textContent=responseName+' · '+(mode==='generic'?'Perfil genérico estimado; no usar para corregir extremos del PA.':mode==='file'?'Verifica el micrófono, orientación y conexión antes de medir.':'Respuesta de la entrada activa.')+' Solo afecta espectros; no RMS/SPL ni acoples.';
}
function displayDb(k){return fftData[k]+(responseLUT?.[k]||0)}
function prepareResponseLUT(){responseLUT=null;if(!ctx||!an||!responseRows.length)return;const hz=ctx.sampleRate/an.fftSize;responseLUT=Float32Array.from({length:an.frequencyBinCount},(_,k)=>responseAt(responseRows,k*hz))}
let ctx,stream,an,src,timeData,fftData,raf,running=false,starting=false,held=false,holdValues=[],curve=[],comparison=null,lastRms=null,lastDraw=0,calSamples=[],offset=null,saves=[];
try{const c=JSON.parse(localStorage.getItem('sonar-cal-profiles-v3')||'{}');if(c&&typeof c==='object'&&!Array.isArray(c))calProfiles=c;saves=JSON.parse(localStorage.getItem('sonar-saves')||'[]');if(!Array.isArray(saves))saves=[];}catch{}
const db=x=>20*Math.log10(Math.max(x,1e-6));const dbp=x=>10*Math.log10(Math.max(x,1e-14));const fstr=f=>f>=1000?(f/1000).toFixed(f>=10000?0:1)+'k':Math.round(f).toString();
function syncCal(){ $('calstate').textContent=offset===null?'Sin calibrar esta entrada':'Calibración local · estimación';if(offset===null||!running||lastRms===null)$('spl').textContent='—';else $('spl').textContent=(lastRms+offset).toFixed(1)+' dB'; }
function persist(key,value){try{localStorage.setItem(key,value);return true}catch{$('status').textContent='No se pudo guardar en el almacenamiento local.';return false}}
function list(){const h=$('history');h.replaceChildren();for(const s of saves){const d=document.createElement('div'), t=document.createElement('span'), b=document.createElement('button'), del=document.createElement('button');t.textContent=new Date(s.date).toLocaleString('es-MX')+' · '+(s.response||'Sin compensación');b.textContent='Comparar';b.onclick=()=>{comparison=s;$('compare').textContent='Comparación: '+new Date(s.date).toLocaleTimeString()+' · '+(s.response||'Sin compensación');window.sonrWorkspace?.show('en-vivo');draw()};del.textContent='×';del.setAttribute('aria-label','Borrar medición');del.onclick=()=>{saves=saves.filter(x=>x.id!==s.id);persist('sonar-saves',JSON.stringify(saves));if(comparison?.id===s.id){comparison=null;$('compare').textContent='';draw()}list()};d.append(t,b,del);h.append(d)}if(!saves.length)h.textContent='Todavía no hay mediciones.'}
function resize(){const r=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);g.setTransform(d,0,0,d,0,0);draw();resizeSpec()}
function draw(){const w=canvas.clientWidth,h=canvas.clientHeight,L=37,R=w-9,T=10,B=h-25;if(R<=L)return;g.clearRect(0,0,w,h);g.fillStyle='#101820';g.fillRect(0,0,w,h);const x=f=>L+(R-L)*Math.log10(f/20)/3,y=v=>B-(B-T)*(Math.max(-110,Math.min(0,v))+110)/110;g.font='10px -apple-system,sans-serif';g.lineWidth=1;for(let d=-100;d<=0;d+=20){g.strokeStyle='#30424d';g.beginPath();g.moveTo(L,y(d));g.lineTo(R,y(d));g.stroke();g.fillStyle='#a6bac6';g.fillText(d+'',3,y(d)+3)}for(const f of [20,50,100,200,500,1000,2000,5000,10000,20000]){g.strokeStyle='#30424d';g.beginPath();g.moveTo(x(f),T);g.lineTo(x(f),B);g.stroke();g.fillStyle='#a6bac6';g.textAlign=f===20000?'right':f===20?'left':'center';g.fillText(fstr(f),x(f),B+15)}g.textAlign='left';function line(a,color){if(!a?.length)return;g.strokeStyle=color;g.lineWidth=1.5;g.beginPath();let begun=false;for(const [f,v] of a){if(!Number.isFinite(v)||f<20||f>20000)continue;if(begun)g.lineTo(x(f),y(v));else{g.moveTo(x(f),y(v));begun=true}}g.stroke()};if(+ $('mode').value && curve.length){g.fillStyle='#62e4cf';const ratio=2**(1/(2*+$('mode').value));for(const [f,v] of curve){const a=Math.max(L,x(f/ratio)),b=Math.min(R,x(f*ratio));g.globalAlpha=.75;g.fillRect(a,y(v),Math.max(1,b-a-1),Math.max(0,B-y(v)))}g.globalAlpha=1}else line(curve,'#62e4cf');if(held)line(holdValues,'#ffd17d');if(comparison)line(comparison.curve,'#a1a8ff');drawMarkers(x,y,T,B,L,R);window.sonrFeedback?.drawRTA(g,x,T,B,L,R);}
function analyze(){an.getFloatTimeDomainData(timeData);an.getFloatFrequencyData(fftData);let sum=0,p=0;for(const s of timeData){sum+=s*s;p=Math.max(p,Math.abs(s))}lastRms=db(Math.sqrt(sum/timeData.length));$('rms').textContent=lastRms.toFixed(1);$('peak').textContent=db(p).toFixed(1);if(p>=.98)peakUntil=performance.now()+3000;const overload=performance.now()<peakUntil;$('clip').classList.toggle('warn',overload);$('clip').textContent=overload?'Posible saturación digital (pico ≥ −0.18 dBFS). Aléjate de la fuente.':'';const hz=ctx.sampleRate/an.fftSize, max=Math.min(20000,ctx.sampleRate/2);let best=-Infinity,bestI=0;for(let i=Math.max(1,Math.ceil(20/hz));i<Math.min(fftData.length,Math.floor(max/hz));i++){if(fftData[i]>best){best=fftData[i];bestI=i}}$('freq').textContent=best>-100?Math.round(bestI*hz):'—';let a=[];if(+$('mode').value){for(const [f,lo,hi] of scanBins){let e=0;for(let k=lo;k<hi;k++)e+=10**(displayDb(k)/10);a.push([f,dbp(e)])}}else{for(const [f,k] of fftBins)a.push([f,Math.max(-140,displayDb(k))])}curve=a;if(held){holdValues=a.map(([f,v],i)=>[f,Math.max(v,holdValues[i]?.[0]===f?holdValues[i][1]:-140)])}calSamples.push({t:performance.now(),p:10**(lastRms/10)});calSamples=calSamples.filter(x=>x.t>performance.now()-3000);syncCal();draw();updateMarker();captureSpec();window.sonrTuningFrame?.()}
function tick(t){if(!running)return;if(t-lastDraw>=analysisInterval){lastDraw=t;const track=stream?.getAudioTracks()[0];if(!track||track.readyState==='ended'){stop('Entrada no disponible.');return}if(routeKey(track)!==routeSnapshot){stop('La configuración de entrada cambió. Reinicia y verifica la calibración.');return}window.sonrFeedback?.setInputAvailable(ctx.state==='running'&&!track.muted&&!window.sonrLab?.isBusy?.());if(ctx.state==='running'&&!track.muted){if(lastRms===null)showCapture(track);analyze()}else{lastRms=null;calSamples=[];for(const id of ['rms','peak','freq','spl'])$(id).textContent='—';$('status').textContent='Captura interrumpida o silenciada por iOS.';}}raf=requestAnimationFrame(tick)}

function captureOptions(){
  const supported=navigator.mediaDevices.getSupportedConstraints?.()||{};
  const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1}};
  if(supported.sampleRate)audio.sampleRate={ideal:48000};
  if(supported.sampleSize)audio.sampleSize={ideal:24};
  const id=$('micInput').value;if(id)audio.deviceId={exact:id};
  return {audio,video:false};
}
async function refreshMics(){
  if(!navigator.mediaDevices?.enumerateDevices){$('micNotice').textContent='El navegador no permite enumerar entradas.';return}
  try{
    const select=$('micInput'),previous=select.value,devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput'&&d.deviceId);
    const unique=[...new Map(devices.map(d=>[d.deviceId,d])).values()];
    select.replaceChildren(new Option('Automática (iOS / navegador)',''));
    for(const [i,d] of unique.entries())select.add(new Option(d.label||('Entrada '+(i+1)+' · sin nombre'),d.deviceId));
    if(unique.some(d=>d.deviceId===previous))select.value=previous;
    $('micNotice').textContent=unique.length+' entrada(s) identificada(s) por el navegador. No equivale al número de micrófonos físicos.'+(running?' Detén la captura para cambiar.':' Inicia para conceder permiso si faltan nombres.');
  }catch(e){$('micNotice').textContent='No se pudieron enumerar entradas: '+e.message}
}
function routeKey(track){
  const s=track.getSettings();
  return JSON.stringify([s.deviceId||track.label||'no identificado',s.sampleRate??null,s.channelCount??null,s.echoCancellation??null,s.noiseSuppression??null,s.autoGainControl??null,ctx?.sampleRate??null,an?.fftSize??null]);
}
function showCapture(track){
  const s=track.getSettings(),state=k=>s[k]===undefined?'no verificable':s[k]===false?'desactivado':s[k]===true?'activo':String(s[k]);
  const active=['echoCancellation','noiseSuppression','autoGainControl'].filter(k=>s[k]===true);
  $('micDiagnostics').textContent='Entrada activa: '+(track.label||'selección del sistema')+'\nCaptura reportada: '+(s.sampleRate?s.sampleRate+' Hz':'no verificable')+' · canales: '+(s.channelCount??'no verificable')+'\nAnálisis: '+ctx.sampleRate+' Hz · FFT '+an.fftSize+' · '+(ctx.sampleRate/an.fftSize).toFixed(2)+' Hz/bin · ventana '+(1000*an.fftSize/ctx.sampleRate).toFixed(0)+' ms\nCancelación de eco: '+state('echoCancellation')+'\nReducción de ruido: '+state('noiseSuppression')+'\nGanancia automática: '+state('autoGainControl')+(active.length?'\nAtención: hay procesamiento activo; puede alterar la medición.':'\nLos ajustes reportados no garantizan acceso a la señal física sin DSP.');
  $('status').textContent='Micrófono activo · '+(track.label||'entrada del sistema');
}
function setCaptureControls(disabled){$('micInput').disabled=$('captureProfile').disabled=$('responseProfile').disabled=disabled}
async function keepScreen(){
  if(!running||!$('keepAwake').checked||!navigator.wakeLock?.request||document.hidden||awakeLock)return;
  try{const lock=await navigator.wakeLock.request('screen');if(!running||!$('keepAwake').checked){await lock.release();return}awakeLock=lock;lock.addEventListener('release',()=>{if(awakeLock===lock)awakeLock=null})}catch{}
}
function releaseScreen(){if(awakeLock){const l=awakeLock;awakeLock=null;l.release().catch(()=>{})}}
$('keepAwake').onchange=()=>{$('keepAwake').checked?keepScreen():releaseScreen()};
$('refreshMics').onclick=refreshMics;
navigator.mediaDevices?.addEventListener?.('devicechange',()=>{if(starting)return;if(running){stop('Cambio de dispositivos detectado. Reinicia la captura y verifica la calibración.').then(refreshMics)}else refreshMics()});
function prepareBins(){
  const hz=ctx.sampleRate/an.fftSize,max=Math.min(20000,ctx.sampleRate/2),n=+$('mode').value;
  scanBins=[];fftBins=[];specBins=[];
  if(n){const ratio=2**(1/(2*n));for(let k=Math.ceil(n*Math.log2(20/1000));;k++){const f=1000*2**(k/n);if(f>max)break;const lo=Math.max(1,Math.ceil(f/ratio/hz)),hi=Math.min(fftData.length,Math.ceil(f*ratio/hz));if(hi>lo)scanBins.push([f,lo,hi])}}
  else {let prev=-1;for(let k=0;k<650;k++){const f=20*(max/20)**(k/649),i=Math.round(f/hz);if(i!==prev&&i<fftData.length){fftBins.push([i*hz,i]);prev=i}}}
  for(let x=0;x<specWidth;x++){const a=20*10**(3*x/specWidth),b=20*10**(3*(x+1)/specWidth);if(a>=ctx.sampleRate/2){specBins.push([0,0]);continue}let lo=Math.max(1,Math.ceil(a/hz)),hi=Math.min(fftData.length,Math.ceil(b/hz));if(hi<=lo){lo=Math.round(Math.sqrt(a*b)/hz);hi=lo+1}specBins.push(lo>0&&lo<fftData.length?[lo,Math.min(hi,fftData.length)]:[0,0])}
}

async function start(){if(running||starting)return;const problem=window.sonrLab?.startProblem?.();if(problem){$('status').textContent=problem;return}starting=true;window.dispatchEvent(new Event('sonr-capture-starting'));readResponseProfile();setCaptureControls(true);$('start').disabled=true;$('status').textContent='Solicitando micrófono…';try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Abre la app desde HTTPS en Safari.');const AC=window.AudioContext||window.webkitAudioContext;try{ctx=new AC({latencyHint:'interactive'})}catch{ctx=new AC()};await ctx.resume();stream=await navigator.mediaDevices.getUserMedia(captureOptions());if(ctx.state!=='running')await ctx.resume();src=ctx.createMediaStreamSource(stream);an=ctx.createAnalyser();an.fftSize=Number($('captureProfile').value);an.smoothingTimeConstant=.65;analysisInterval=an.fftSize===8192?60:an.fftSize===16384?70:80;src.connect(an);timeData=new Float32Array(an.fftSize);fftData=new Float32Array(an.frequencyBinCount);prepareResponseLUT();running=true;curve=[];holdValues=[];peakUntil=0;lastDraw=0;specRows=[];specLast=0;prepareBins();drawSpec();const track=stream.getAudioTracks()[0];track.onended=()=>stop('El sistema cerró el micrófono.');window.sonrFeedback?.start(ctx,src,track);routeSnapshot=routeKey(track);captureKey=routeSnapshot;offset=Number.isFinite(calProfiles[captureKey])?calProfiles[captureKey]:null;showCapture(track);syncCal();refreshMics();keepScreen();$('info').textContent=ctx.sampleRate+' Hz · FFT '+an.fftSize+' · '+(ctx.sampleRate/an.fftSize).toFixed(2)+' Hz/bin';$('stop').disabled=$('save').disabled=$('cal').disabled=false;if($('quickSave'))$('quickSave').disabled=false;window.dispatchEvent(new Event('sonr-capture-started'));raf=requestAnimationFrame(tick)}catch(e){await stop('No se pudo iniciar: '+e.message)}finally{starting=false;if(!running){$('start').disabled=false;setCaptureControls(false)}window.dispatchEvent(new Event('sonr-capture-settled'))}}
async function stop(message='Micrófono detenido.'){running=false;window.dispatchEvent(new CustomEvent('sonr-capture-stopped',{detail:message}));window.sonrFeedback?.stop();draw();releaseScreen();cancelAnimationFrame(raf);if(stream){stream.getTracks().forEach(t=>{t.onended=null;t.stop()});stream=null}if(ctx){try{await ctx.close()}catch{}ctx=null}lastRms=null;calSamples=[];captureKey=null;routeSnapshot=null;offset=null;setCaptureControls(false);$('micDiagnostics').textContent='Sin captura activa.';updateMarker();$('start').disabled=false;$('stop').disabled=$('save').disabled=$('cal').disabled=true;if($('quickSave'))$('quickSave').disabled=true;$('status').textContent=message;for(const id of ['rms','peak','freq','spl'])$(id).textContent='—';$('clip').textContent='';$('info').textContent='Sin captura activa';syncCal()}

const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
function nearestMarker(f){
  if(!running||lastRms===null||!ctx||!fftData||!curve.length)return null;
  if(+$('mode').value===0){const hz=ctx.sampleRate/an.fftSize,k=Math.round(f/hz);if(k<1||k>=fftData.length)return null;return [k*hz,displayDb(k)]}
  let nearest=null,dist=Infinity;for(const a of curve){const d=Math.abs(Math.log(a[0]/f));if(d<dist){dist=d;nearest=a}}
  const n=+$('mode').value;return dist<=Math.log(2)/(2*n)+1e-9?nearest:null;
}
function updateMarker(){
  if(marker===null){$('markerRead').textContent='Toca o desliza sobre el RTA para seleccionar una frecuencia.';return}
  const v=nearestMarker(marker), label=+$('mode').value?'Banda':'Bin FFT';
  $('markerRead').textContent='Cursor: '+marker.toFixed(marker<100?1:0)+' Hz'+(v?' · '+label+' '+v[0].toFixed(1)+' Hz · '+v[1].toFixed(1)+' dB relativos':' · sin dato activo');
}
function drawMarkers(x,y,T,B,L,R){
  for(const f of pinned){g.strokeStyle='#a1a8ff';g.setLineDash([3,3]);g.beginPath();g.moveTo(x(f),T);g.lineTo(x(f),B);g.stroke()}
  if(marker!==null){g.strokeStyle='#ffd17d';g.setLineDash([4,3]);g.beginPath();g.moveTo(x(marker),T);g.lineTo(x(marker),B);g.stroke();g.setLineDash([]);const v=nearestMarker(marker);if(v){g.fillStyle='#ffd17d';g.beginPath();g.arc(clamp(x(v[0]),L,R),y(v[1]),4,0,Math.PI*2);g.fill()}}
  g.setLineDash([]);
}
function setMarker(f){if(!Number.isFinite(f)||f<20||f>20000)return;marker=f;$('markerHz').value=f.toFixed(f<100?1:0);updateMarker();draw()}
function markerPointer(e){const r=canvas.getBoundingClientRect(),ratio=clamp((e.clientX-r.left-37)/(r.width-46),0,1);setMarker(20*10**(ratio*3))}
canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);markerPointer(e)});
canvas.addEventListener('pointermove',e=>{if(canvas.hasPointerCapture(e.pointerId))markerPointer(e)});
$('markerSet').onclick=()=>{const f=$('markerHz').valueAsNumber;if(!Number.isFinite(f)||f<20||f>20000){$('markerRead').textContent='Introduce una frecuencia entre 20 y 20000 Hz.';return}setMarker(f)};
function renderPins(){const el=$('markerList');el.replaceChildren();for(const f of pinned){const b=document.createElement('button');b.textContent=f.toFixed(f<100?1:0)+' Hz ×';b.setAttribute('aria-label','Quitar marcador '+f+' Hz');b.onclick=()=>{pinned=pinned.filter(x=>x!==f);renderPins();draw()};el.append(b)}}
$('markerPin').onclick=()=>{if(marker===null){$('markerSet').click();if(marker===null)return}if(pinned.length>=6){$('markerRead').textContent='Máximo 6 marcadores. Quita uno para agregar otro.';return}if(!pinned.some(f=>Math.abs(Math.log(f/marker))<.002)){pinned.push(marker);renderPins();draw()}};
$('markerClear').onclick=()=>{marker=null;pinned=[];renderPins();updateMarker();draw()};
const palette=[[16,23,45],[32,41,80],[41,79,131],[28,145,160],[58,198,139],[197,221,83],[255,189,70],[243,108,56]];
const specBuffer=document.createElement('canvas');specBuffer.width=specWidth;specBuffer.height=specHeight;const bg=specBuffer.getContext('2d'), pixels=bg.createImageData(specWidth,specHeight);
function resizeSpec(){const r=sc.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);sc.width=Math.max(1,Math.round(r.width*d));sc.height=Math.max(1,Math.round(r.height*d));sg.setTransform(d,0,0,d,0,0);drawSpec()}
function drawSpec(){
  const w=sc.clientWidth,h=sc.clientHeight,L=37,R=w-9,T=7,B=h-25;if(R<=L||B<=T)return;
  sg.fillStyle='#101820';sg.fillRect(0,0,w,h);
  const start=specHeight-specRows.length;
  for(let y=0;y<specHeight;y++){const row=specRows[y-start];for(let x=0;x<specWidth;x++){const p=(y*specWidth+x)*4;const v=row?row[x]:-Infinity;const t=Number.isFinite(v)?clamp((v+100)/65,0,1)*(palette.length-1):0;const i=Math.floor(t),j=Math.min(i+1,palette.length-1),k=t-i;for(let c=0;c<3;c++)pixels.data[p+c]=Math.round(palette[i][c]*(1-k)+palette[j][c]*k);pixels.data[p+3]=255}}
  bg.putImageData(pixels,0,0);sg.imageSmoothingEnabled=false;sg.drawImage(specBuffer,L,T,R-L,B-T);window.sonrFeedback?.drawHistory(sg,specRows,start,specHeight,L,R,T,B);
  sg.font='10px -apple-system,sans-serif';sg.fillStyle='#a6bac6';sg.strokeStyle='rgba(166,186,198,.25)';
  for(const f of [20,100,500,1000,5000,20000]){const x=L+(R-L)*Math.log10(f/20)/3;sg.beginPath();sg.moveTo(x,T);sg.lineTo(x,B);sg.stroke();sg.textAlign=f===20?'left':f===20000?'right':'center';sg.fillText(fstr(f),x,B+15)}
  sg.textAlign='right';for(const t of [30,20,10,0]){const y=T+(B-T)*(30-t)/30;sg.fillText(t===0?'0s':'−'+t+'s',L-4,clamp(y+3,T+8,B))}
  if(!specRows.length){sg.textAlign='center';sg.fillText('Inicia el micrófono', (L+R)/2,(T+B)/2)}
}
function captureSpec(){
  if(specPaused||!ctx||!fftData)return;const now=performance.now();if(specLast&&now-specLast<200)return;
  if(specLast){const gaps=Math.min(specHeight,Math.max(0,Math.floor((now-specLast)/200)-1));for(let i=0;i<gaps;i++)specRows.push(null)}
  specLast=specLast?specLast+Math.max(1,Math.floor((now-specLast)/200))*200:now;const row=new Float32Array(specWidth);row.fill(-Infinity);
  for(let x=0;x<specWidth;x++){const [lo,hi]=specBins[x]||[0,0];for(let k=lo;k<hi;k++)row[x]=Math.max(row[x],displayDb(k))}
  row.feedback=window.sonrFeedback?.getMarkers().map(({freq,severity})=>({freq,severity}))||[];specRows.push(row);if(specRows.length>specHeight)specRows=specRows.slice(-specHeight);drawSpec();
}
$('specPause').onclick=()=>{specPaused=!specPaused;$('specPause').textContent=specPaused?'Reanudar':'Pausar';if(!specPaused){specRows=[];specLast=0;drawSpec()}};
$('specClear').onclick=()=>{specRows=[];specLast=0;drawSpec()};
const delayIds=['distMain','distFill','tempC','extraDelay','latMain','latFill'];
function calcDelay(){
  const inputs=delayIds.map(id=>$(id));if(inputs.some(el=>!Number.isFinite(el.valueAsNumber)||!el.validity.valid)){$('delayMs').textContent='—';$('delayTarget').textContent='Revisa los valores y sus rangos.';$('delayDetail').textContent='';return}
  const [main,fill,temp,extra,lm,lf]=inputs.map(el=>el.valueAsNumber), c=331.3+.606*temp, geom=1000*(main-fill)/c, d=geom+lm-lf+extra;
  $('delayMs').textContent=Math.abs(d).toFixed(2)+' ms';
  $('delayTarget').textContent=Math.abs(d)<.005?'Sin retardo adicional calculado.':d>0?'Aplicar al refuerzo.':'El principal requiere retardo respecto al refuerzo; revisa la geometría y latencias.';
  $('delayDetail').textContent='Velocidad: '+c.toFixed(2)+' m/s · Diferencia de recorrido: '+(main-fill).toFixed(2)+' m · Retardo geométrico: '+geom.toFixed(2)+' ms';
}
for(const id of delayIds)$(id).addEventListener('input',calcDelay);
// The native shell supplies real ARKit measurements, never simulated values.
const lidarButton=$('lidarMeasure'),lidarStatus=$('lidarStatus');
const nativeLidar=window.sonrNative?.lidar===true && !!window.webkit?.messageHandlers?.sonrLidar;
if(nativeLidar){lidarButton.disabled=false;lidarStatus.textContent='Mide el principal y el refuerzo desde el mismo punto de escucha. Rango operativo orientativo: 0.25–5 m.';}
else if(window.sonrNative){lidarStatus.textContent='Este dispositivo no admite LiDAR de escena. Introduce las distancias manualmente.';}
function validLidarDistance(n){return typeof n==='number' && Number.isFinite(n) && n>=0.25 && n<=5;}
window.sonrNativeLidarResult=function(result){
  lidarButton.disabled=!nativeLidar;
  if(!nativeLidar || !result || !validLidarDistance(result.main) || !validLidarDistance(result.fill)){
    lidarStatus.textContent='Medición no aplicada. Se conservan los valores anteriores.';return;
  }
  $('distMain').value=result.main.toFixed(2); $('distFill').value=result.fill.toFixed(2);
  calcDelay();lidarStatus.textContent='Distancias LiDAR aplicadas. Retardo geométrico estimado; verifica fase y latencia con una medición acústica.';
};
window.sonrNativeLidarStatus=function(message){
  lidarButton.disabled=!nativeLidar;lidarStatus.textContent=String(message);
};
lidarButton.addEventListener('click',async()=>{
  if(!nativeLidar || starting)return;
  lidarButton.disabled=true;lidarStatus.textContent='Abriendo cámara LiDAR…';
  try{
    if(running)await stop('Micrófono detenido para usar LiDAR.');
    window.webkit.messageHandlers.sonrLidar.postMessage('measure');
  }catch(e){window.sonrNativeLidarStatus('No fue posible abrir LiDAR. Introduce las distancias manualmente.');}
});

calcDelay();

$('start').onclick=start;$('responseProfile').onchange=()=>{readResponseProfile();responseLUT=null;holdValues=[];curve=[];specRows=[];specLast=0;comparison=null;$('compare').textContent='';draw();drawSpec();updateMarker();window.sonrTuningProfileChanged?.()};readResponseProfile();$('stop').onclick=()=>stop();$('mode').onchange=()=>{holdValues=[];curve=[];if(running)prepareBins();draw();updateMarker()};$('hold').onclick=()=>{held=!held;holdValues=[];$('hold').textContent='Picos: '+(held?'sí':'no');draw()};$('cal').onclick=()=>{const ref=+$('reference').value;if(!running||!captureKey||!Number.isFinite(ref)||ref<40||ref>120||calSamples.length<15||performance.now()-calSamples[0].t<2500||performance.now()-calSamples[calSamples.length-1].t>250||performance.now()<peakUntil){$('status').textContent='Mantén una referencia estable unos 3 segundos, sin saturación, y escribe entre 40 y 120 dB.';return}const level=dbp(calSamples.reduce((a,b)=>a+b.p,0)/calSamples.length);offset=ref-level;calProfiles[captureKey]=offset;persist('sonar-cal-profiles-v3',JSON.stringify(calProfiles));syncCal();$('status').textContent='Calibración aplicada a nivel estimado.'};$('resetcal').onclick=()=>{offset=null;if(captureKey){delete calProfiles[captureKey];persist('sonar-cal-profiles-v3',JSON.stringify(calProfiles))}else{$('status').textContent='Inicia una entrada para borrar su calibración.'}syncCal()};$('save').onclick=()=>{if(!curve.length)return;saves.unshift({id:Date.now(),date:Date.now(),curve:curve.map(x=>x.slice()),mode:+$('mode').value,response:responseName});saves=saves.slice(0,30);if(persist('sonar-saves',JSON.stringify(saves)))$('status').textContent='RTA guardado en Sesiones.';list()};$('clearcompare').onclick=()=>{comparison=null;$('compare').textContent='';draw()};window.addEventListener('resize',resize);document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)stop('Captura detenida al salir de la app.')});window.addEventListener('pagehide',()=>{if(running)stop()});syncCal();list();resize();refreshMics();if(window.sonrNative){$('offline').textContent='Offline · recursos locales'}else if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{reg.update().catch(()=>{});return navigator.serviceWorker.ready}).then(()=>{$('offline').textContent='Caché offline lista'}).catch(()=>{$('offline').textContent='Offline no disponible'})}else $('offline').textContent='Offline no disponible';

// Shared capture owner for the unified audio workspace.
window.sonrCapture={
 getState:()=>running&&ctx&&stream?{ctx,stream,track:stream.getAudioTracks()[0],source:src}:null,
 isStarting:()=>starting,
 start,stop,
 setProfile(mode,rows,name){if(running||starting)return;sharedProfileData={fileRows:rows,fileName:name};$('responseProfile').value=mode;$('responseProfile').onchange?.()}
};
if($('quickSave'))$('quickSave').onclick=()=>{if(!running||!curve.length)return;$('save').click()};
/* SON-R v0.4 — System Tuning. Independent 1/3-octave analyzer. */
(function(){
const section=document.createElement('section');section.id='tuning';
section.innerHTML='<h2>System Tuning · ajuste acústico</h2><p class="muted">Ruido rosa externo (X32), a volumen moderado. Curvas relativas de 1/3 octava; no son límites de potencia ni ajustes directos de EQ.</p><div class="row"><label>Curva objetivo <select id="tTarget"><option value="worship">Worship PA</option><option value="flat">Flat</option><option value="live">Live PA</option><option value="room">Reflective Room</option></select></label><label>Promedio <select id="tSeconds"><option>15</option><option>30</option><option>10</option></select> s</label></div><div class="row"><label>Vista <select id="tView"><option value="live">En vivo</option><option value="before">Antes (promedio)</option><option value="after">Después (promedio)</option><option value="both">Antes + después</option></select></label><label>Etapa <select id="tStage"><option value="before">Antes</option><option value="after">Después</option></select></label></div><canvas id="tPlot" aria-label="Respuesta acústica relativa y curva objetivo"></canvas><p class="muted">Turquesa: medición actual · Amarillo: objetivo · Violeta: antes · Azul: después. Referencia: promedio energético 500 Hz–2 kHz. Banda gris: ±3 dB del objetivo.</p><div class="row"><input id="tName" maxlength="60" placeholder="Punto: centro, fila 1…" style="flex:1;min-width:140px"><button id="tTake" class="primary">Medir punto</button><button id="tCancel" disabled>Cancelar</button></div><p id="tStatus" role="status" class="muted">Inicia el micrófono y reproduce ruido rosa estable. Usa el sistema completo para comparar con la curva; mide bocinas individuales en el RTA original.</p><progress id="tProgress" max="1" value="0" style="width:100%"></progress><p id="tDelta" class="muted"></p><details><summary>Desviación por frecuencia</summary><div id="tTable" style="max-height:260px;overflow:auto"></div></details><h2 style="margin-top:14px">Puntos de medición</h2><div id="tList"></div><details style="margin-top:12px"><summary>Calibración de respuesta del micrófono</summary><p class="muted">Solo archivos específicos de tu micrófono con dos columnas Hz y corrección dB (se suma al espectro). Usa orientación indicada por el fabricante. No se extrapola fuera de la tabla. El archivo propio de System Tuning sustituye (no acumula) el perfil de la entrada. No calibra SPL absoluto. Al cambiar archivo, inicia un conjunto nuevo.</p><input id="tFile" type="file" accept=".txt,.cal,.csv" style="width:100%"><div class="row"><button id="tRemove">Quitar archivo</button><small id="tCal"></small></div></details><p class="muted">Promedio espacial: cada punto tiene igual peso tras normalizar en medios; compara tonalidad, no cobertura SPL. No amplifiques cancelaciones ni extremos para perseguir la curva. El perfil genérico es experimental; el micrófono interno no tiene una calibración individual.</p>';
if($('legacyTuning'))$('legacyTuning').append(section);else sc.closest('section').after(section);
document.querySelector('.version').textContent='v0.7';
const tc=$('tPlot'),tg=tc.getContext('2d'), bands=Array.from({length:29},(_,i)=>1000*2**((i-16)/3));
const anchors={
worship:[[25,-10],[31.5,-5],[40,0],[50,3],[63,4],[80,4],[100,3],[125,2],[160,1],[250,0],[2000,0],[4000,-1],[8000,-3],[16000,-5],[20000,-7]],
flat:[[20,0],[20000,0]],
live:[[25,-10],[40,1],[63,6],[100,5],[160,2],[250,0],[2000,0],[8000,-2],[20000,-4]],
room:[[25,-10],[40,0],[63,3],[100,2],[250,0],[2000,0],[4000,-2],[8000,-4],[16000,-6],[20000,-7]]
};
function interp(a,f,outside=0){if(!a.length||f<a[0][0]||f>a[a.length-1][0])return outside;let i=1;while(i<a.length&&a[i][0]<f)i++;if(i===a.length)return a[i-1][1];const [x,y]=a[i-1],[z,w]=a[i];return y+(w-y)*Math.log(f/x)/Math.log(z/x)}
function normalize(a){const mid=a.filter(([f,v])=>f>=500&&f<=2000&&Number.isFinite(v));if(mid.length<3)return [];const ref=dbp(mid.reduce((s,[,v])=>s+10**(v/10),0)/mid.length);return a.map(([f,v])=>[f,Number.isFinite(v)?v-ref:null])}
function spatial(points){if(!points.length)return [];return bands.map(f=>{const v=points.map(p=>p.data.find(x=>x[0]===f)?.[1]).filter(Number.isFinite);return [f,v.length===points.length?dbp(v.reduce((s,x)=>s+10**(x/10),0)/v.length):null]})}
let points=[],cal=[],calName='',session=null,live=[],job=null,last=0,lastValid=0,bins=[],binKey='';
try{const v=JSON.parse(localStorage.getItem('sonr-tuning-v4')||'{}');if(Array.isArray(v.points))points=v.points.filter(p=>p&&Array.isArray(p.data)&&['before','after'].includes(p.stage));if(Array.isArray(v.cal))cal=v.cal;calName=v.calName||'';session=v.session||null}catch{}
function store(){try{localStorage.setItem('sonr-tuning-v4',JSON.stringify({points,cal,calName,session}))}catch{$('tStatus').textContent='No se pudo guardar localmente; los puntos siguen en memoria.'}}
function target(){const a=anchors[$('tTarget').value];return bands.map(f=>[f,interp(a,f,a[0][1])])}
function status(s){$('tStatus').textContent=s}
function listPoints(){const el=$('tList');el.replaceChildren();for(const p of points){const row=document.createElement('div');row.className='row';row.style.marginTop='6px';const t=document.createElement('small');t.textContent=(p.stage==='before'?'Antes':'Después')+' · '+p.name+' · '+p.seconds+' s';const b=document.createElement('button');b.textContent='Quitar';b.onclick=()=>{if(job)return;points=points.filter(x=>x!==p);if(!points.length)session=null;store();listPoints();render()};row.append(t,b);el.append(row)}if(!points.length)el.textContent='Sin puntos guardados.';$('tCal').textContent=calName||('Entrada: '+responseName)}
function meanStage(s){return spatial(points.filter(p=>p.stage===s))}
function render(){
 const w=tc.clientWidth,h=tc.clientHeight;if(w<80||h<80)return;const d=Math.min(devicePixelRatio||1,2);if(tc.width!==Math.round(w*d)||tc.height!==Math.round(h*d)){tc.width=Math.round(w*d);tc.height=Math.round(h*d)}tg.setTransform(d,0,0,d,0,0);
 const L=36,R=w-12,T=12,B=h-27,x=f=>L+(R-L)*Math.log10(f/20)/3,y=v=>T+(B-T)*(18-v)/54;
 tg.fillStyle='#101820';tg.fillRect(0,0,w,h);tg.font='10px sans-serif';tg.fillStyle='#a6bac6';
 for(let v=-36;v<=18;v+=6){tg.strokeStyle='#30424d';tg.beginPath();tg.moveTo(L,y(v));tg.lineTo(R,y(v));tg.stroke();tg.fillText(v+'',3,y(v)+3)}
 for(const f of [20,50,100,200,500,1000,2000,5000,10000,20000]){tg.strokeStyle='#30424d';tg.beginPath();tg.moveTo(x(f),T);tg.lineTo(x(f),B);tg.stroke();tg.textAlign=f===20?'left':f===20000?'right':'center';tg.fillText(fstr(f),x(f),B+15)}tg.textAlign='left';
 const tar=target(),before=meanStage('before'),after=meanStage('after'),view=$('tView').value;
 tg.save();tg.beginPath();tg.rect(L,T,R-L,B-T);tg.clip();
 tg.fillStyle='rgba(180,190,200,.14)';tg.beginPath();tar.forEach(([f,v],i)=>i?tg.lineTo(x(f),y(v+3)):tg.moveTo(x(f),y(v+3)));tar.slice().reverse().forEach(([f,v])=>tg.lineTo(x(f),y(v-3)));tg.closePath();tg.fill();
 function line(a,c,dash=[]){tg.strokeStyle=c;tg.lineWidth=2;tg.setLineDash(dash);tg.beginPath();let b=false;for(const [f,v] of a){if(!Number.isFinite(v)){b=false;continue}if(b)tg.lineTo(x(f),y(v));else tg.moveTo(x(f),y(v));b=true}tg.stroke();tg.setLineDash([])}
 line(tar,'#ffd17d',[5,3]);if(view==='live')line(live,'#62e4cf');if(view==='before'||view==='both')line(before,'#b4a4ff');if(view==='after'||view==='both')line(after,'#78baff');tg.restore();
 const a=view==='live'?live:view==='before'?before:after;const dif=a.filter(([f,v])=>f>=250&&f<=4000&&Number.isFinite(v)).map(([f,v])=>v-interp(anchors[$('tTarget').value],f));
 $('tDelta').textContent=(view==='both'?'Desviación después · ': '')+(dif.length?'250 Hz–4 kHz: desviación media absoluta '+(dif.reduce((s,v)=>s+Math.abs(v),0)/dif.length).toFixed(1)+' dB · '+dif.filter(v=>Math.abs(v)<=3).length+'/'+dif.length+' bandas dentro de ±3 dB':'Sin medición válida para comparar.');
 if($('tTable').parentElement.open){const lines=a.map(([f,v])=>{if(!Number.isFinite(v))return '';const t=interp(anchors[$('tTarget').value],f,anchors[$('tTarget').value][0][1]);return '<div class="row"><small>'+Math.round(f)+' Hz</small><small>'+v.toFixed(1)+' dB · Δ '+(v-t>=0?'+':'')+(v-t).toFixed(1)+' dB</small></div>'}).join('');$('tTable').innerHTML=lines||'Sin datos.'}
}
function cancel(s){job=null;$('tCancel').disabled=true;$('tTake').disabled=false;$('tStage').disabled=$('tSeconds').disabled=$('tName').disabled=$('tFile').disabled=$('tRemove').disabled=false;$('tProgress').value=0;status(s)}
function tuningKey(){return cal.length||responseSignature==='raw'?captureKey:captureKey+'|'+responseSignature}
function frame(){
 if(!job&&$('legacyTuning')&&(!$('legacyTuning').open||!section.getBoundingClientRect().width))return;
 const now=performance.now();if(!running||!ctx||!fftData)return;
 if(now<peakUntil){live=[];if(job)cancel('Medición descartada: saturación digital. Reduce el nivel.');render();return}
 if(now-last<200)return;last=now;
 const key=ctx.sampleRate+'/'+an.fftSize;if(binKey!==key){binKey=key;const hz=ctx.sampleRate/an.fftSize,r=2**(1/6);bins=bands.map(f=>[f,Math.max(1,Math.ceil(f/r/hz)),Math.min(fftData.length,Math.ceil(f*r/hz)),f*r<=ctx.sampleRate/2])}
 const power=bins.map(([f,lo,hi,valid])=>{if(!valid||hi<=lo)return null;let e=0;for(let k=lo;k<hi;k++)e+=10**((cal.length?fftData[k]:displayDb(k))/10);return e>0?e*10**(interp(cal,f)/10):null});
 const raw=power.map((v,i)=>[bands[i],v===null?null:dbp(v)]);live=normalize(raw);lastValid=now;
 if(job){
  if(now-job.last>1200||tuningKey()!==job.key){cancel('Captura interrumpida. Repite el punto.')}
  else {job.last=now;power.forEach((v,i)=>{if(Number.isFinite(v)){job.sum[i]+=v;job.n[i]++}});const elapsed=(now-job.start)/1000;$('tProgress').value=Math.min(1,elapsed/job.seconds);status('Midiendo '+job.name+' · '+Math.min(job.seconds,Math.floor(elapsed))+'/'+job.seconds+' s');
   if(elapsed>=job.seconds){const j=job,data=normalize(j.sum.map((v,i)=>[bands[i],j.n[i]?dbp(v/j.n[i]):null]));if(!data.length||!j.n.some(n=>n>=j.seconds*3)){cancel('Datos insuficientes. Repite con ruido rosa estable.')}else{session=j.key;points.push({name:j.name,stage:j.stage,seconds:j.seconds,data});store();cancel('Punto guardado: '+j.name);$('tView').value=j.stage;listPoints()}}
  }
 }
 render();
}
$('tTake').onclick=()=>{if(!running||performance.now()-lastValid>750||performance.now()<peakUntil){status('Inicia el micrófono y espera una señal estable sin saturación.');return}if(points.length>=40){status('Máximo 40 puntos. Quita alguno.');return}if(session&&session!==tuningKey()){status('Cambió la entrada o perfil. Quita los puntos anteriores para comenzar otro conjunto.');return}const seconds=+$('tSeconds').value;job={name:$('tName').value.trim()||'Punto '+(points.length+1),stage:$('tStage').value,seconds,start:performance.now(),last:performance.now(),key:tuningKey(),sum:bands.map(()=>0),n:bands.map(()=>0)};$('tTake').disabled=true;$('tCancel').disabled=false;$('tStage').disabled=$('tSeconds').disabled=$('tName').disabled=$('tFile').disabled=$('tRemove').disabled=true;status('Midiendo… mantén posición y volumen.')};
$('tCancel').onclick=()=>cancel('Medición cancelada.');
$('tTarget').onchange=$('tView').onchange=render;$('tTable').parentElement.addEventListener('toggle',render);
$('tFile').onchange=async()=>{if(points.length||job){status('Quita los puntos guardados antes de cambiar la calibración.');$('tFile').value='';return}const file=$('tFile').files[0];if(!file)return;if(file.size>1000000){status('Archivo demasiado grande.');return}try{const rows=(await file.text()).split(/\r?\n/).map(l=>l.trim().split(/[\s,;]+/)).filter(r=>r.length>=2&&r[0]!==''&&r[1]!=='').map(r=>[Number(r[0]),Number(r[1])]).filter(([f,v])=>Number.isFinite(f)&&f>0&&Number.isFinite(v)&&Math.abs(v)<=60).sort((a,b)=>a[0]-b[0]);if(rows.length<2||rows.some((r,i)=>i&&r[0]===rows[i-1][0]))throw Error('Se requieren frecuencias únicas y correcciones válidas.');if(points.length||job)throw Error('La medición comenzó mientras se leía el archivo.');cal=rows;calName=file.name;store();listPoints();status('Archivo aplicado a System Tuning. Verifica signo y orientación.')}catch(e){status('Archivo no válido: '+e.message)}finally{$('tFile').value=''}};
$('tRemove').onclick=()=>{if(points.length||job){status('Quita los puntos antes de cambiar calibración.');return}cal=[];calName='';store();listPoints();status('Calibración de respuesta retirada.')};
window.addEventListener('resize',render);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&job)cancel('Medición interrumpida al salir de la app.')});
window.setInterval(()=>{if(!running||performance.now()-lastValid>1500){if(job)cancel('Captura interrumpida. Repite el punto.');if(live.length){live=[];render()}}},500);
window.sonrTuningBusy=()=>!!job;window.sonrTuningFrame=frame;window.sonrTuningProfileChanged=()=>{live=[];listPoints();render()};listPoints();render();
})();

