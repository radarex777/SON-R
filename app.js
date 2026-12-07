'use strict';
const $=id=>document.getElementById(id), canvas=$('plot'), g=canvas.getContext('2d');
let marker=null,pinned=[],specPaused=false,specLast=0,specRows=[],specWidth=240,specHeight=150; const sc=$('spectro'),sg=sc.getContext('2d');
let captureKey=null,calProfiles={},peakUntil=0,scanBins=[],fftBins=[],specBins=[],analysisInterval=80,awakeLock=null,routeSnapshot=null;
let ctx,stream,an,src,timeData,fftData,raf,running=false,starting=false,held=false,holdValues=[],curve=[],comparison=null,lastRms=null,lastDraw=0,calSamples=[],offset=null,saves=[];
try{const c=JSON.parse(localStorage.getItem('sonar-cal-profiles-v3')||'{}');if(c&&typeof c==='object'&&!Array.isArray(c))calProfiles=c;saves=JSON.parse(localStorage.getItem('sonar-saves')||'[]');if(!Array.isArray(saves))saves=[];}catch{}
const db=x=>20*Math.log10(Math.max(x,1e-6));const dbp=x=>10*Math.log10(Math.max(x,1e-14));const fstr=f=>f>=1000?(f/1000).toFixed(f>=10000?0:1)+'k':Math.round(f).toString();
function syncCal(){ $('calstate').textContent=offset===null?'Sin calibrar esta entrada':'Calibración local · estimación';if(offset===null||!running||lastRms===null)$('spl').textContent='—';else $('spl').textContent=(lastRms+offset).toFixed(1)+' dB'; }
function persist(key,value){try{localStorage.setItem(key,value)}catch{$('status').textContent='No se pudo guardar en el almacenamiento local.'}}
function list(){const h=$('history');h.replaceChildren();for(const s of saves){const d=document.createElement('div'), t=document.createElement('span'), b=document.createElement('button'), del=document.createElement('button');t.textContent=new Date(s.date).toLocaleString('es-MX');b.textContent='Comparar';b.onclick=()=>{comparison=s;$('compare').textContent='Comparación: '+new Date(s.date).toLocaleTimeString();draw()};del.textContent='×';del.setAttribute('aria-label','Borrar medición');del.onclick=()=>{saves=saves.filter(x=>x.id!==s.id);persist('sonar-saves',JSON.stringify(saves));if(comparison?.id===s.id){comparison=null;$('compare').textContent='';draw()}list()};d.append(t,b,del);h.append(d)}if(!saves.length)h.textContent='Todavía no hay mediciones.'}
function resize(){const r=canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);g.setTransform(d,0,0,d,0,0);draw();resizeSpec()}
function draw(){const w=canvas.clientWidth,h=canvas.clientHeight,L=37,R=w-9,T=10,B=h-25;if(R<=L)return;g.clearRect(0,0,w,h);g.fillStyle='#101820';g.fillRect(0,0,w,h);const x=f=>L+(R-L)*Math.log10(f/20)/3,y=v=>B-(B-T)*(Math.max(-110,Math.min(0,v))+110)/110;g.font='10px -apple-system,sans-serif';g.lineWidth=1;for(let d=-100;d<=0;d+=20){g.strokeStyle='#30424d';g.beginPath();g.moveTo(L,y(d));g.lineTo(R,y(d));g.stroke();g.fillStyle='#a6bac6';g.fillText(d+'',3,y(d)+3)}for(const f of [20,50,100,200,500,1000,2000,5000,10000,20000]){g.strokeStyle='#30424d';g.beginPath();g.moveTo(x(f),T);g.lineTo(x(f),B);g.stroke();g.fillStyle='#a6bac6';g.textAlign=f===20000?'right':f===20?'left':'center';g.fillText(fstr(f),x(f),B+15)}g.textAlign='left';function line(a,color){if(!a?.length)return;g.strokeStyle=color;g.lineWidth=1.5;g.beginPath();let begun=false;for(const [f,v] of a){if(!Number.isFinite(v)||f<20||f>20000)continue;if(begun)g.lineTo(x(f),y(v));else{g.moveTo(x(f),y(v));begun=true}}g.stroke()};if(+ $('mode').value && curve.length){g.fillStyle='#62e4cf';const ratio=2**(1/(2*+$('mode').value));for(const [f,v] of curve){const a=Math.max(L,x(f/ratio)),b=Math.min(R,x(f*ratio));g.globalAlpha=.75;g.fillRect(a,y(v),Math.max(1,b-a-1),Math.max(0,B-y(v)))}g.globalAlpha=1}else line(curve,'#62e4cf');if(held)line(holdValues,'#ffd17d');if(comparison)line(comparison.curve,'#a1a8ff');drawMarkers(x,y,T,B,L,R);}
function analyze(){an.getFloatTimeDomainData(timeData);an.getFloatFrequencyData(fftData);let sum=0,p=0;for(const s of timeData){sum+=s*s;p=Math.max(p,Math.abs(s))}lastRms=db(Math.sqrt(sum/timeData.length));$('rms').textContent=lastRms.toFixed(1);$('peak').textContent=db(p).toFixed(1);if(p>=.98)peakUntil=performance.now()+3000;const overload=performance.now()<peakUntil;$('clip').classList.toggle('warn',overload);$('clip').textContent=overload?'Posible saturación digital (pico ≥ −0.18 dBFS). Aléjate de la fuente.':'';const hz=ctx.sampleRate/an.fftSize, max=Math.min(20000,ctx.sampleRate/2);let best=-Infinity,bestI=0;for(let i=Math.max(1,Math.ceil(20/hz));i<Math.min(fftData.length,Math.floor(max/hz));i++){if(fftData[i]>best){best=fftData[i];bestI=i}}$('freq').textContent=best>-100?Math.round(bestI*hz):'—';let a=[];if(+$('mode').value){for(const [f,lo,hi] of scanBins){let e=0;for(let k=lo;k<hi;k++)e+=10**(fftData[k]/10);a.push([f,dbp(e)])}}else{for(const [f,k] of fftBins)a.push([f,Math.max(-140,fftData[k])])}curve=a;if(held){holdValues=a.map(([f,v],i)=>[f,Math.max(v,holdValues[i]?.[0]===f?holdValues[i][1]:-140)])}calSamples.push({t:performance.now(),p:10**(lastRms/10)});calSamples=calSamples.filter(x=>x.t>performance.now()-3000);syncCal();draw();updateMarker();captureSpec()}
function tick(t){if(!running)return;if(t-lastDraw>=analysisInterval){lastDraw=t;const track=stream?.getAudioTracks()[0];if(!track||track.readyState==='ended'){stop('Entrada no disponible.');return}if(routeKey(track)!==routeSnapshot){stop('La configuración de entrada cambió. Reinicia y verifica la calibración.');return}if(ctx.state==='running'&&!track.muted){if(lastRms===null)showCapture(track);analyze()}else{lastRms=null;calSamples=[];for(const id of ['rms','peak','freq','spl'])$(id).textContent='—';$('status').textContent='Captura interrumpida o silenciada por iOS.';}}raf=requestAnimationFrame(tick)}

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
function setCaptureControls(disabled){$('micInput').disabled=$('captureProfile').disabled=disabled}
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

async function start(){if(running||starting)return;starting=true;setCaptureControls(true);$('start').disabled=true;$('status').textContent='Solicitando micrófono…';try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Abre la app desde HTTPS en Safari.');const AC=window.AudioContext||window.webkitAudioContext;try{ctx=new AC({latencyHint:'interactive'})}catch{ctx=new AC()};await ctx.resume();stream=await navigator.mediaDevices.getUserMedia(captureOptions());if(ctx.state!=='running')await ctx.resume();src=ctx.createMediaStreamSource(stream);an=ctx.createAnalyser();an.fftSize=Number($('captureProfile').value);an.smoothingTimeConstant=.65;analysisInterval=an.fftSize===8192?60:an.fftSize===16384?70:80;src.connect(an);timeData=new Float32Array(an.fftSize);fftData=new Float32Array(an.frequencyBinCount);running=true;curve=[];holdValues=[];peakUntil=0;lastDraw=0;specRows=[];specLast=0;prepareBins();drawSpec();const track=stream.getAudioTracks()[0];track.onended=()=>stop('El sistema cerró el micrófono.');routeSnapshot=routeKey(track);captureKey=routeSnapshot;offset=Number.isFinite(calProfiles[captureKey])?calProfiles[captureKey]:null;showCapture(track);syncCal();refreshMics();keepScreen();$('info').textContent=ctx.sampleRate+' Hz · FFT '+an.fftSize+' · '+(ctx.sampleRate/an.fftSize).toFixed(2)+' Hz/bin';$('stop').disabled=$('save').disabled=$('cal').disabled=false;raf=requestAnimationFrame(tick)}catch(e){await stop('No se pudo iniciar: '+e.message)}finally{starting=false;if(!running){$('start').disabled=false;setCaptureControls(false)}}}
async function stop(message='Micrófono detenido.'){running=false;releaseScreen();cancelAnimationFrame(raf);if(stream){stream.getTracks().forEach(t=>{t.onended=null;t.stop()});stream=null}if(ctx){try{await ctx.close()}catch{}ctx=null}lastRms=null;calSamples=[];captureKey=null;routeSnapshot=null;offset=null;setCaptureControls(false);$('micDiagnostics').textContent='Sin captura activa.';updateMarker();$('start').disabled=false;$('stop').disabled=$('save').disabled=$('cal').disabled=true;$('status').textContent=message;for(const id of ['rms','peak','freq','spl'])$(id).textContent='—';$('clip').textContent='';$('info').textContent='Sin captura activa';syncCal()}

const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
function nearestMarker(f){
  if(!running||lastRms===null||!ctx||!fftData||!curve.length)return null;
  if(+$('mode').value===0){const hz=ctx.sampleRate/an.fftSize,k=Math.round(f/hz);if(k<1||k>=fftData.length)return null;return [k*hz,fftData[k]]}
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
  bg.putImageData(pixels,0,0);sg.imageSmoothingEnabled=false;sg.drawImage(specBuffer,L,T,R-L,B-T);
  sg.font='10px -apple-system,sans-serif';sg.fillStyle='#a6bac6';sg.strokeStyle='rgba(166,186,198,.25)';
  for(const f of [20,100,500,1000,5000,20000]){const x=L+(R-L)*Math.log10(f/20)/3;sg.beginPath();sg.moveTo(x,T);sg.lineTo(x,B);sg.stroke();sg.textAlign=f===20?'left':f===20000?'right':'center';sg.fillText(fstr(f),x,B+15)}
  sg.textAlign='right';for(const t of [30,20,10,0]){const y=T+(B-T)*(30-t)/30;sg.fillText(t===0?'0s':'−'+t+'s',L-4,clamp(y+3,T+8,B))}
  if(!specRows.length){sg.textAlign='center';sg.fillText('Inicia el micrófono', (L+R)/2,(T+B)/2)}
}
function captureSpec(){
  if(specPaused||!ctx||!fftData)return;const now=performance.now();if(specLast&&now-specLast<200)return;
  if(specLast){const gaps=Math.min(specHeight,Math.max(0,Math.floor((now-specLast)/200)-1));for(let i=0;i<gaps;i++)specRows.push(null)}
  specLast=specLast?specLast+Math.max(1,Math.floor((now-specLast)/200))*200:now;const row=new Float32Array(specWidth);row.fill(-Infinity);
  for(let x=0;x<specWidth;x++){const [lo,hi]=specBins[x]||[0,0];for(let k=lo;k<hi;k++)row[x]=Math.max(row[x],fftData[k])}
  specRows.push(row);if(specRows.length>specHeight)specRows=specRows.slice(-specHeight);drawSpec();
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
calcDelay();

$('start').onclick=start;$('stop').onclick=()=>stop();$('mode').onchange=()=>{holdValues=[];curve=[];if(running)prepareBins();draw();updateMarker()};$('hold').onclick=()=>{held=!held;holdValues=[];$('hold').textContent='Picos: '+(held?'sí':'no');draw()};$('cal').onclick=()=>{const ref=+$('reference').value;if(!running||!captureKey||!Number.isFinite(ref)||ref<40||ref>120||calSamples.length<15||performance.now()-calSamples[0].t<2500||performance.now()-calSamples[calSamples.length-1].t>250||performance.now()<peakUntil){$('status').textContent='Mantén una referencia estable unos 3 segundos, sin saturación, y escribe entre 40 y 120 dB.';return}const level=dbp(calSamples.reduce((a,b)=>a+b.p,0)/calSamples.length);offset=ref-level;calProfiles[captureKey]=offset;persist('sonar-cal-profiles-v3',JSON.stringify(calProfiles));syncCal();$('status').textContent='Calibración aplicada a nivel estimado.'};$('resetcal').onclick=()=>{offset=null;if(captureKey){delete calProfiles[captureKey];persist('sonar-cal-profiles-v3',JSON.stringify(calProfiles))}else{$('status').textContent='Inicia una entrada para borrar su calibración.'}syncCal()};$('save').onclick=()=>{if(!curve.length)return;saves.unshift({id:Date.now(),date:Date.now(),curve:curve.map(x=>x.slice()),mode:+$('mode').value});saves=saves.slice(0,30);persist('sonar-saves',JSON.stringify(saves));list()};$('clearcompare').onclick=()=>{comparison=null;$('compare').textContent='';draw()};window.addEventListener('resize',resize);document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)stop('Captura detenida al salir de la app.')});window.addEventListener('pagehide',()=>{if(running)stop()});syncCal();list();resize();refreshMics();if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{reg.update().catch(()=>{});return navigator.serviceWorker.ready}).then(()=>{$('offline').textContent='Caché offline lista'}).catch(()=>{$('offline').textContent='Offline no disponible'})}else $('offline').textContent='Offline no disponible';
