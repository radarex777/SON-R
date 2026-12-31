import {GENERIC,BANDS,db,power,clamp,interp,parseCalibration,compensate,normalize,spatial,commonReference,TARGETS,targetValue,suggestEQ,peqDb,deepDips,cancellation,makeSignal,wav,signalDuration,noiseBands,bandBins} from './acoustic-core.mjs';
const $=id=>document.getElementById('lab-'+id)||document.getElementById(id),text=(id,s)=>{const el=$(id);if(el)el.textContent=s};
const shared=window.sonrCapture||null;
const fsLabel=f=>f>=1000?(f/1000).toFixed(f>=10000?0:1)+'k':Math.round(f)+'';
let ctx=null,stream=null,track=null,source=null,an=null,node=null,zero=null,player=null,worker=null,raf=0,lastFrame=0,wake=null;
let busy=false,starting=false,route='',cal=[],fileRows=[],fileName='',readingFile=false,libraryLoadError=false,session=null,sessionName='Sesión sin nombre',archives=[],points=[],job=null,baseline=null,levelPeak=0,peakHold=0,fft=null,time=null,bins=null,live=[],filters=[],lastCaptured=0,token=0;
const key='sonr-acoustic-library-v2',oldKey='sonr-acoustic-lab-v1',settingsKey='sonr-acoustic-prefs-v1';
const cleanPoints=items=>Array.isArray(items)?items.filter(p=>p&&Array.isArray(p.rows)&&p.rows.length===BANDS.length):[];
function loadSessionProfile(){
 if(session){$('method').value=session.method;$('micType').value=session.type;$('profile').value=session.profile;fileRows=session.fileRows||[];fileName=session.fileName||''}
 if($('sessionName'))$('sessionName').value=sessionName;
}
try{
 const old=JSON.parse(localStorage.getItem(key)||localStorage.getItem(oldKey)||'{}');
 points=cleanPoints(old.points);session=points.length?old.session:null;sessionName=String(old.name||'Sesión sin nombre').slice(0,70);
 archives=Array.isArray(old.archives)?old.archives.filter(a=>a&&a.session&&a.id&&cleanPoints(a.points).length).map(a=>({...a,points:cleanPoints(a.points)})):[];
}catch{libraryLoadError=true}
try{const p=JSON.parse(localStorage.getItem(settingsKey)||'{}');if(['raw','generic','file'].includes(p.profile))$('profile').value=p.profile;if(p.type==='external')$('micType').value='external';if(Array.isArray(p.fileRows))fileRows=p.fileRows;fileName=p.fileName||'';}catch{}
loadSessionProfile();
const pCal=()=>$('profile').value==='generic'?GENERIC:$('profile').value==='file'?fileRows:[];
function storageStatus(message){text('storageStatus',message)}
function writeLibrary(nextPoints=points,nextSession=session,nextName=sessionName,nextArchives=archives){
 if(libraryLoadError){storageStatus('No se pudo leer la biblioteca existente. No se sobrescribirá; conserva el almacenamiento y exporta las nuevas mediciones.');return false}
 try{localStorage.setItem(key,JSON.stringify({points:nextPoints,session:nextSession,name:nextName,archives:nextArchives}));try{localStorage.removeItem(oldKey)}catch{}return true}
 catch{storageStatus('No hay espacio suficiente para guardar. Los datos actuales siguen disponibles; exporta CSV antes de cerrar.');return false}
}
function persist(){
 const ok=writeLibrary();
 try{localStorage.setItem(settingsKey,JSON.stringify({profile:$('profile').value,type:$('micType').value,fileRows,fileName}))}catch{storageStatus('No se pudo guardar el perfil localmente.')}
 if(!ok)text('measureStatus','No se pudo guardar localmente. Exporta las mediciones antes de cerrar.');
 return ok;
}
function updateProfile(){
 const ext=$('micType').value==='external';$('profile').options[1].disabled=ext;if(ext&&$('profile').value==='generic')$('profile').value='raw';
 $('filePanel').hidden=$('profile').value!=='file';text('fileName',fileName||'Sin archivo. Formato: frecuencia Hz y corrección dB.');
 text('profileNote',$('profile').value==='generic'?'Compensación experimental: +6 dB a 30 Hz → 0 a 60 Hz; 0 a 16 kHz → +6 a 20 kHz. No es una curva específica del iPhone 14 Pro Max ni del micrófono de cámara.':$('profile').value==='file'?'Se suma la corrección al espectro, sin extrapolar. No calibra SPL absoluto.':'Sin compensación. La respuesta del teléfono no está calibrada.');
 cal=pCal();persist();shared?.setProfile($('profile').value,fileRows,fileName);controls();
}
function controls(){
 const active=!!ctx&&!!track&&!starting,ownerActive=!!shared?.getState(),ownerStarting=!!shared?.isStarting(),locked=!!session||active||ownerActive||ownerStarting||starting||busy;
 for(const id of ['micType','profile','calFile'])$(id).disabled=locked||readingFile;const lock=document.getElementById('sessionProfileLock');if(lock)lock.hidden=!session;if($('sessionName'))$('sessionName').disabled=busy;
 $('device').disabled=active||starting||busy;$('start').disabled=active||starting||busy||readingFile||($('profile').value==='file'&&!fileRows.length);$('stop').disabled=!active&& !starting;
 $('method').disabled=!!session||busy;for(const id of ['source','point','stage','seconds','playback','confirmRoute'])$(id).disabled=busy;
 $('measure').disabled=!active||busy||($('method').value==='noise'&&!baseline)||($('method').value==='sweep'&&$('playback').value==='local'&&!$('confirmRoute').checked)||($('method').value==='sweep'&&!node);
 $('baseline').disabled=!active||busy;$('cancel').disabled=!busy;$('clear').disabled=busy||!points.length;$('exportData').disabled=!points.length;
 $('noisePanel').hidden=$('method').value!=='noise';$('sweepPanel').hidden=$('method').value!=='sweep';$('localConfirm').hidden=$('playback').value!=='local';
 text('sweepHelp',$('playback').value==='local'?'Pulsa medir; el barrido se reproduce automáticamente tras 1 s de silencio. Solo si la salida realmente llega a la PA.':'Pulsa medir y reproduce el WAV completo dentro de 6 s. No muevas el teléfono. Captura total: 17 s.');
}
function captureKey(t){const s=t.getSettings();return JSON.stringify([s.deviceId||t.label||'no identificado',s.sampleRate??null,s.channelCount??null,s.echoCancellation??null,s.autoGainControl??null,s.noiseSuppression??null,ctx.sampleRate])}
async function devices(){try{const d=(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==='audioinput'&&x.deviceId),old=$('device').value;$('device').replaceChildren(new Option('Automática (iOS / navegador)',''));d.forEach((x,i)=>$('device').add(new Option(x.label||'Entrada '+(i+1),x.deviceId)));if(d.some(x=>x.deviceId===old))$('device').value=old}catch{}}
function diagnose(){const s=track.getSettings(),state=k=>s[k]===false?'desactivado':s[k]===true?'ACTIVO':'no verificable';const dsp=['echoCancellation','autoGainControl','noiseSuppression'].some(k=>s[k]===true);text('diagnostics','Entrada: '+(track.label||'sistema')+' · '+ctx.sampleRate+' Hz de análisis\nCancelación de eco: '+state('echoCancellation')+' · Ganancia automática: '+state('autoGainControl')+' · Reducción de ruido: '+state('noiseSuppression')+'\n'+(node?'AudioWorklet preparado para barridos.':'AudioWorklet no disponible: RTA solamente.')+(dsp?'\nAdvertencia: DSP activo, resultados no fiables para EQ.':'\nLa ruta física y el DSP de hardware no se pueden verificar desde Safari.'))}
function hasDSP(){const s=track?.getSettings()||{};return ['echoCancellation','autoGainControl','noiseSuppression'].some(k=>s[k]===true)}
async function start(){
 if(shared){await shared.start();return}if(starting||ctx||busy)return;starting=true;const my=++token;controls();text('inputStatus','Solicitando permiso…');
 try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Abre SON-R desde HTTPS en Safari.');
 const AC=window.AudioContext||window.webkitAudioContext;ctx=new AC({latencyHint:'interactive'});await ctx.resume();if(my!==token)return;
 const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1},sampleRate:{ideal:48000}};if($('device').value)audio.deviceId={exact:$('device').value};
 const newStream=await navigator.mediaDevices.getUserMedia({audio,video:false});if(my!==token){newStream.getTracks().forEach(t=>t.stop());return}stream=newStream;track=stream.getAudioTracks()[0];source=ctx.createMediaStreamSource(stream);an=ctx.createAnalyser();an.fftSize=32768;an.smoothingTimeConstant=0;source.connect(an);fft=new Float32Array(an.frequencyBinCount);time=new Float32Array(an.fftSize);bins=bandBins(ctx.sampleRate,an.fftSize);
 try{await ctx.audioWorklet.addModule('./acoustic-worklet.js');if(my!==token)return;node=new AudioWorkletNode(ctx,'sonr-recorder',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});zero=ctx.createGain();zero.gain.value=0;source.connect(node);node.connect(zero);zero.connect(ctx.destination);node.port.onmessage=workletMessage}catch{node=null}
 if(my!==token)return;if(ctx.state!=='running')await ctx.resume();route=captureKey(track);if(session&&session.route!==route)text('inputStatus','La ruta de captura cambió. Puedes ver resultados; exporta e inicia una sesión nueva para medir.');else text('inputStatus','Entrada activa. Ajusta el volumen sin saturar.');track.onended=()=>stop('iOS cerró la entrada.');track.onmute=()=>{if(busy)cancel('Entrada silenciada durante la medición.');};diagnose();devices();try{const w=await navigator.wakeLock?.request('screen');if(my===token)wake=w;else w?.release()}catch{}if(my!==token)return;lastFrame=0;raf=requestAnimationFrame(frame);
 }catch(e){if(my===token)await stop('No se pudo iniciar: '+e.message)}finally{if(my===token){starting=false;controls()}}
}
async function attachShared(){
 const state=shared?.getState();if(!state||ctx||starting)return;
 starting=true;const my=++token;ctx=state.ctx;stream=state.stream;track=state.track;source=state.source;controls();
 try{
  an=ctx.createAnalyser();an.fftSize=32768;an.smoothingTimeConstant=0;source.connect(an);
  fft=new Float32Array(an.frequencyBinCount);time=new Float32Array(an.fftSize);bins=bandBins(ctx.sampleRate,an.fftSize);
  try{await ctx.audioWorklet.addModule('./acoustic-worklet.js');if(my!==token)return;node=new AudioWorkletNode(ctx,'sonr-recorder',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});zero=ctx.createGain();zero.gain.value=0;source.connect(node);node.connect(zero);zero.connect(ctx.destination);node.port.onmessage=workletMessage}catch{if(my!==token)return;node=null}
  if(my!==token)return;route=captureKey(track);diagnose();
  text('workletStatus',node?'Barrido preparado.':'AudioWorklet no disponible: utiliza ruido rosa.');
  if(session&&session.route!==route)text('measureStatus','Cambió la entrada. Archiva esta sesión para medir con otra ruta.');
  else text('measureStatus','Entrada común activa. Selecciona el método y mide.');
  lastFrame=0;raf=requestAnimationFrame(frame);
 }catch(e){if(my===token)detachShared('No se pudo preparar el laboratorio: '+e.message)}
 finally{if(my===token){starting=false;controls()}}
}
function detachShared(message='Micrófono detenido.'){
 ++token;starting=false;cancel(message);cancelAnimationFrame(raf);
 try{if(source&&an)source.disconnect(an)}catch{}
 try{if(source&&node)source.disconnect(node);if(node){node.port.onmessage=null;node.disconnect()}}catch{}
 try{zero?.disconnect()}catch{}
 // The live engine owns the stream and context. Never stop tracks or close the shared context here.
 ctx=null;stream=null;track=null;source=null;an=null;node=null;zero=null;route='';baseline=null;live=[];lastCaptured=0;peakHold=0;
 text('diagnostics','Sin entrada activa.');text('inputStatus',message);text('workletStatus','Activa el micrófono para preparar el barrido.');for(const id of ['rms','peak','noiseState'])text(id,'—');drawLive();controls();
}
async function stop(message='Micrófono detenido.'){
 if(shared){await shared.stop(message);return}
 ++token;starting=false;cancel(message);cancelAnimationFrame(raf);const old=ctx;ctx=null;if(stream){stream.getTracks().forEach(t=>{t.onended=null;t.onmute=null;t.stop()});stream=null}track=null;node=null;source=null;an=null;zero=null;route='';baseline=null;live=[];if(wake){wake.release().catch(()=>{});wake=null}if(old)try{await old.close()}catch{}text('diagnostics','Sin entrada activa.');text('inputStatus',message);for(const id of ['rms','peak','noiseState'])text(id,'—');drawLive();controls();
}
function checkMeasure(){
 if(!ctx||!track||track.muted||ctx.state!=='running'||performance.now()-lastCaptured>600)throw Error('Activa una entrada estable.');
 if(captureKey(track)!==route)throw Error('La ruta de entrada cambió. Reinicia el micrófono.');
 if(session&&(session.route!==route||session.method!==$('method').value))throw Error('La entrada o método cambió. Exporta y comienza una sesión nueva.');
 if(hasDSP())throw Error('iOS reporta procesamiento de voz activo. Desactívalo antes de medir.');
 if(performance.now()<peakHold)throw Error('Reduce el nivel: posible saturación.');
 if(points.length>=40)throw Error('Máximo 40 puntos por sesión. Exporta y comienza otra.');
}
function frame(t){
 if(!ctx||!track)return;raf=requestAnimationFrame(frame);if(t-lastFrame<160)return;lastFrame=t;
 if(track.readyState==='ended'||captureKey(track)!==route){stop('Cambió la ruta de entrada. Reinicia y verifica.');return}
 if(ctx.state!=='running'||track.muted){if(busy)cancel('Captura interrumpida.');return}
 if(shared&&!busy&&window.sonrWorkspaceView&&window.sonrWorkspaceView!=='ajuste')return;
 an.getFloatTimeDomainData(time);an.getFloatFrequencyData(fft);let s=0,p=0;for(const x of time){s+=x*x;p=Math.max(p,Math.abs(x))}levelPeak=p;lastCaptured=t;text('rms',db(s/time.length).toFixed(1));text('peak',(20*Math.log10(Math.max(1e-8,p))).toFixed(1));if(p>=.98){peakHold=t+2000;text('inputStatus','Posible saturación digital. Reduce el nivel.');if(busy){cancel('Medición descartada por saturación digital.');return}}
 const raw=noiseBands(fft,ctx.sampleRate,an.fftSize,bins);const decorated=raw.map(([f,v],i)=>[f,v,baseline&&Number.isFinite(v)&&Number.isFinite(baseline[i][1])?v-baseline[i][1]:null]);const adjusted=compensate(decorated,cal),ref=commonReference([{rows:adjusted}]);live=normalize(adjusted,ref);text('liveRef',ref?'Referencia relativa: '+refText(ref)+' · no dB SPL.':'Sin banda de referencia válida.');drawLive();
 if(job&&job.kind!=='sweep'){
  if(t-job.last>1000){cancel('Captura interrumpida.');return}job.last=t;
  raw.forEach(([f,v],i)=>{if(Number.isFinite(v)){job.total[i]+=power(v);job.count[i]++}});const dt=(t-job.start)/1000;$('progress').value=clamp(dt/job.seconds,0,1);text('measureStatus',(job.kind==='baseline'?'Capturando ambiente':'Midiendo ruido rosa')+' · '+Math.min(job.seconds,Math.floor(dt))+'/'+job.seconds+' s');
  if(dt>=job.seconds){const j=job,rows=BANDS.map((f,i)=>[f,j.count[i]?db(j.total[i]/j.count[i]):null,null]);if(j.kind==='baseline'){baseline=rows;text('noiseState','Listo');finish('Fondo guardado. Activa el ruido rosa y mide el punto.')}else{const corrected=compensate(rows.map(([f,v],i)=>[f,v,Number.isFinite(v)&&Number.isFinite(baseline[i]?.[1])?clamp(v-baseline[i][1],-60,80):null]),cal);if(!normalize(corrected).length){cancel('Ruido rosa insuficiente sobre el fondo en las bandas de referencia.');return}savePoint(j,{rows:corrected,method:'noise'});finish('Punto guardado. Cambia de posición o verifica el ajuste.')}}}
 if(job?.kind==='sweep'&&!job.processing){const elapsed=(ctx.currentTime-job.started);$('progress').value=clamp(elapsed/job.seconds,0,1);text('measureStatus',elapsed<6&&job.playback==='external'?'Reproduce el WAV ahora · '+elapsed.toFixed(1)+' s':'Capturando el barrido · '+Math.min(job.seconds,elapsed).toFixed(1)+'/'+job.seconds+' s');if(elapsed>=job.seconds&&!job.stopping){job.stopping=true;node.port.postMessage({type:'stop',id:job.id});job.timeout=setTimeout(()=>cancel('No llegó el final de la captura.'),2000)}}
}
function newJob(kind,seconds){return {id:Date.now(),kind,seconds,start:performance.now(),last:performance.now(),total:BANDS.map(()=>0),count:BANDS.map(()=>0),name:$('point').value.trim()||'Centro',source:$('source').value,stage:$('stage').value}}
function startBaseline(){try{checkMeasure();busy=true;job=newJob('baseline',3);baseline=null;text('noiseState','—');controls()}catch(e){text('measureStatus',e.message)}}
function startMeasure(){try{checkMeasure();const kind=$('method').value;if(kind==='noise'&&!baseline)throw Error('Mide primero el fondo.');busy=true;job=newJob(kind,kind==='noise'?+$('seconds').value:($('playback').value==='local'?11:17));controls();if(kind==='sweep'){if(!node)throw Error('AudioWorklet no disponible.');job.chunks=[];job.size=0;job.playback=$('playback').value;job.started=ctx.currentTime;node.port.postMessage({type:'start',id:job.id});if(job.playback==='local'){if(!$('confirmRoute').checked)throw Error('Confirma el destino de audio.');const audio=makeSignal(ctx.sampleRate),buffer=ctx.createBuffer(1,audio.length,ctx.sampleRate);buffer.copyToChannel(audio,0);player=ctx.createBufferSource();player.buffer=buffer;player.connect(ctx.destination);player.start(ctx.currentTime+1)}}}catch(e){cancel(e.message)}}
function workletMessage({data}){
 const j=job;if(!j||j.kind!=='sweep'||j.processing||data.id!==j.id)return;
 if(data.error){cancel(data.error);return}
 if(data.samples){const a=new Float32Array(data.samples);j.chunks.push(a);j.size+=a.length;if(j.size>Math.ceil(ctx.sampleRate*(j.seconds+3)))cancel('Captura excedida.');return}
 if(data.done){clearTimeout(j.timeout);j.processing=true;text('measureStatus','Calculando respuesta, impulso y calidad…');$('progress').value=1;const a=new Float32Array(j.size);let p=0;for(const b of j.chunks){a.set(b,p);p+=b.length}j.chunks=[];try{worker=new Worker('./acoustic-worker.mjs',{type:'module'});worker.onmessage=({data})=>{if(job!==j)return;if(data.error){cancel(data.error);return}savePoint(j,data.result);finish('Barrido guardado. Revisa respuesta, impulso y EQ.');};worker.onerror=()=>{if(job===j)cancel('No se pudo procesar el barrido en este navegador.')};worker.postMessage({samples:a.buffer,fs:ctx.sampleRate,cal},[a.buffer]);j.timeout=setTimeout(()=>{if(job===j)cancel('El procesamiento tardó demasiado. Repite la medición.')},60000)}catch(e){cancel('No se pudo iniciar el análisis: '+e.message)}}}
function savePoint(j,result){
 if(!session)session={route,method:j.kind,type:$('micType').value,profile:$('profile').value,fileRows,fileName,created:Date.now()};
 points.push({...result,id:j.id,name:j.name,source:j.source,stage:j.stage});$('group').value=j.source;persist();renderPoints();renderResult();
}
function finish(message){cleanup();busy=false;job=null;$('progress').value=1;text('measureStatus',message);controls()}
function cleanup(){if(job?.timeout)clearTimeout(job.timeout);if(player){try{player.stop()}catch{}player.disconnect();player=null}if(worker){worker.terminate();worker=null}}
function cancel(message='Medición cancelada.'){const old=job;job=null;busy=false;cleanup();if(old?.timeout)clearTimeout(old.timeout);if(old?.kind==='sweep')node?.port.postMessage({type:'stop',id:old.id});$('progress').value=0;text('measureStatus',message);controls()}
function plot(id,series,{min=-30,max=18,linear=false,xmin=20,xmax=20000,label='dB rel.',shade=false}={}){
 const c=$(id),w=c.clientWidth,h=c.clientHeight;if(w<50||h<50)return;const pr=Math.min(devicePixelRatio||1,2);if(c.width!==Math.round(w*pr)||c.height!==Math.round(h*pr)){c.width=Math.round(w*pr);c.height=Math.round(h*pr)}const g=c.getContext('2d');g.setTransform(pr,0,0,pr,0,0);g.fillStyle='#101820';g.fillRect(0,0,w,h);const L=38,R=w-12,T=16,B=h-28,x=f=>L+(R-L)*(linear?(f-xmin)/(xmax-xmin):Math.log(f/xmin)/Math.log(xmax/xmin)),y=v=>T+(B-T)*(max-v)/(max-min);g.font='10px sans-serif';g.fillStyle='#a6bac6';
 if(shade){g.fillStyle='#a6bac610';g.fillRect(L,T,Math.max(0,x(100)-L),B-T);g.fillRect(x(8000),T,R-x(8000),B-T);g.fillStyle='#a6bac6'}
 for(let n=0;n<=6;n++){const v=min+(max-min)*n/6;g.strokeStyle='#30424d';g.beginPath();g.moveTo(L,y(v));g.lineTo(R,y(v));g.stroke();g.fillText(Math.abs(v)<.01?'0':Number(v.toFixed(1))+'',2,y(v)+3)}
 const ticks=linear?[xmin,0,50,100,200,350].filter(v=>v>=xmin&&v<=xmax):[20,50,100,200,500,1000,2000,5000,10000,20000];for(const f of ticks){g.strokeStyle='#30424d';g.beginPath();g.moveTo(x(f),T);g.lineTo(x(f),B);g.stroke();g.textAlign=f===xmin?'left':f===xmax?'right':'center';g.fillText(linear?f+'':fsLabel(f),x(f),B+14)}g.textAlign='left';g.fillText(label,L,T-4);
 g.save();g.beginPath();g.rect(L,T,R-L,B-T);g.clip();for(const s of series){g.strokeStyle=s.color;g.lineWidth=1.8;g.setLineDash(s.dash||[]);g.beginPath();let prev=null;for(const [f,v,q] of s.rows||[]){if(!Number.isFinite(v)||(q!=null&&q<12)||f<xmin||f>xmax){prev=null;continue}if(prev===null||s.wrap&&Math.abs(v-prev)>180)g.moveTo(x(f),y(v));else g.lineTo(x(f),y(v));prev=v}g.stroke()}g.restore();g.setLineDash([]);
}
function drawLive(){plot('live',[{rows:live,color:'#62e4cf'}],{shade:$('micType').value==='internal'})}
function selection(stage){return points.filter(p=>p.stage===stage&&p.source===$('group').value)}
function refText(r){return r==='mid'?'500 Hz–2 kHz':r==='low'?'50–125 Hz':r==='high'?'2–8 kHz':'sin referencia común'}
function opts(){return {bass:clamp(+$('bass').value||0,-6,6),tilt:clamp(+$('tilt').value||0,-6,6)}}
function renderResult(){
 const bp=selection('before'),ap=selection('after'),ref=commonReference([...bp,...ap]),before=spatial(bp,ref),after=spatial(ap,ref),kind=$('target').value,o=opts(),internal=(session?.type||$('micType').value)==='internal',active=$('eqStage').value==='before'?before:after,chosen=selection($('eqStage').value);
 const coverage=f=>internal?(f>=100&&f<=8000):(session?.profile==='file'&&fileRows.length?f>=fileRows[0][0]&&f<=fileRows.at(-1)[0]:f>=80&&f<=10000);
 const lo=Math.max(internal?100:45,+$('eqMin').value||100),hi=Math.min(internal?8000:16000,+$('eqMax').value||8000);
 const filtered=active.map(([f,v,q])=>[f,coverage(f)?v:null,q]);
 filters=lo<hi&&ref==='mid'&&$('group').value!=='sub'?suggestEQ(filtered,kind,{...o,min:lo,max:hi,points:chosen,allowBoost:$('boost').value==='both'}):[];
 const target=BANDS.map(f=>[f,targetValue(kind,f,o.bass,o.tilt)]),prediction=filters.length?active.map(([f,v,q])=>[f,Number.isFinite(v)?v+filters.reduce((s,p)=>s+peqDb(f,p),0):null,q]):[];
 plot('response',[{rows:ref==='mid'||!points.length?target:[],color:'#ffd17d',dash:[5,4]},{rows:before,color:'#b4a4ff'},{rows:after,color:'#62e4cf'},{rows:prediction,color:'#78baff',dash:[3,3]}],{shade:internal});
 const quality=active.filter(([f,v,q])=>f>=lo&&f<=hi&&coverage(f)&&Number.isFinite(v)&&q>=12);const avg=rows=>{const a=rows.filter(([f,v,q])=>f>=250&&f<=4000&&Number.isFinite(v)&&q>=12);return a.length?(a.reduce((s,[f,v])=>s+Math.abs(v-targetValue(kind,f,o.bass,o.tilt)),0)/a.length).toFixed(1)+' dB':'—'};
 const beforeN=selection('before').length,afterN=selection('after').length;text('responseStatus',points.length?'Puntos: '+beforeN+' antes / '+afterN+' después · referencia: '+refText(ref)+(ref==='mid'?' · desviación media 250 Hz–4 kHz: '+avg(before)+' → '+avg(after)+'.':' · para vías aisladas, compara la forma y la suma; sin objetivo PA.'):'Guarda puntos para comparar.');
 const dips=deepDips(active).filter(f=>coverage(f));text('dips',dips.length?'Valles estrechos a investigar (no prueban cancelación de fase): '+dips.map(f=>Math.round(f)+' Hz').join(', '):'Sin valles estrechos válidos detectados. No prueba ausencia de cancelaciones.');
 const tbl=$('bandTable');tbl.replaceChildren();if(active.length){const t=document.createElement('table');t.innerHTML='<thead><tr><th>Hz</th><th>Rel.</th><th>Δ objetivo</th><th>Calidad*</th></tr></thead>';const body=document.createElement('tbody');active.forEach(([f,v,q],i)=>{if(i%4)return;const tr=document.createElement('tr');[Math.round(f),Number.isFinite(v)?v.toFixed(1)+' dB':'—',Number.isFinite(v)&&ref==='mid'?(v-targetValue(kind,f,o.bass,o.tilt)).toFixed(1)+' dB':'—',!coverage(f)?'Fuera EQ':q>=12?Math.round(q)+' dB':'Insuf.'].forEach(a=>{const td=document.createElement('td');td.textContent=a;tr.append(td)});body.append(tr)});t.append(body);tbl.append(t);const p=document.createElement('small');p.textContent='* Margen estimado sobre fondo, no exactitud absoluta.';tbl.append(p)}
 const out=$('filters');out.replaceChildren();if(filters.length){const table=document.createElement('table');table.innerHTML='<thead><tr><th>Tipo</th><th>Hz</th><th>dB</th><th>Q</th></tr></thead>';const body=document.createElement('tbody');for(const p of filters){const tr=document.createElement('tr');for(const value of ['PEQ',p.freq,(p.gain>0?'+':'')+p.gain.toFixed(1),p.q.toFixed(1)]){const td=document.createElement('td');td.textContent=value;tr.append(td)}body.append(tr)}table.append(body);out.append(table)}else out.textContent='Sin filtros recomendados.';
 $('exportEQ').disabled=!filters.length;text('eqStatus',ref!=='mid'&&chosen.length?'No hay referencia válida de medios para recomendar EQ de PA. Usa la vista de suma o mide el sistema completo.':quality.length<12?'Datos insuficientes en el rango de EQ.':chosen.length<3?'Propuesta de un punto (o pocos puntos). Mide al menos tres posiciones antes de aplicar al PA.':'Propuesta conservadora: aplica de uno en uno y vuelve a medir. Si tu procesador tiene menos bandas, prioriza los primeros filtros.');
 renderTiming();
}
const sourceLabels={full:'Sistema completo',A:'A · izquierda / top',B:'B · derecha / sub',AB:'A + B',sub:'Subwoofer',other:'Otra vía'};
function renderPoints(){
 const el=$('points'),pick=$('sweepPick'),old=pick.value;el.replaceChildren();pick.replaceChildren(new Option('Selecciona un barrido',''));
 for(const p of points){const d=document.createElement('div'),s=document.createElement('span');s.textContent=p.name+' · '+(sourceLabels[p.source]||p.source)+' · '+(p.stage==='before'?'Antes':'Después')+' · '+(p.method==='sweep'?'Barrido':'RTA');const b=document.createElement('button');b.textContent='Quitar';b.onclick=()=>{if(busy||!confirm('¿Quitar este punto de la sesión?'))return;const next=points.filter(x=>x!==p),nextSession=next.length?session:null;if(!writeLibrary(next,nextSession))return;points=next;session=nextSession;renderPoints();renderResult();controls()};d.append(s,b);el.append(d);if(p.method==='sweep')pick.add(new Option(p.name+' · '+(sourceLabels[p.source]||p.source)+' · '+p.stage,String(p.id)))}
 if(!points.length)el.textContent='Sin mediciones guardadas.';if([...pick.options].some(o=>o.value===old))pick.value=old;else if(pick.options.length>1)pick.selectedIndex=pick.options.length-1;
 const before=points.filter(p=>p.stage==='before').length,after=points.length-before;
 text('sessionBadge',points.length?sessionName+' · '+points.length+' puntos':'Sin puntos');
 text('sessionSummary',points.length?before+' antes · '+after+' después · '+(session?.method==='sweep'?'Barrido':'Ruido rosa'):'Lista para una nueva medición.');
 const workflow=document.getElementById('workflowPointCount');if(workflow)workflow.textContent=points.length+' puntos';
 renderArchives();controls();
}
function snapshot(){return {id:String(session?.created||Date.now()),name:sessionName||'Sesión sin nombre',session,points,savedAt:Date.now()}}
function archiveWith(list,item){return [item,...list.filter(a=>a.id!==item.id)]}
function archiveCurrent(){
 if(busy||!points.length||!session)return;
 const next=archiveWith(archives,snapshot());
 if(!writeLibrary([],null,'Sesión sin nombre',next))return;
 archives=next;points=[];session=null;sessionName='Sesión sin nombre';baseline=null;text('noiseState','—');loadSessionProfile();renderPoints();renderResult();storageStatus('Sesión archivada. Puedes comenzar otra sin perder la anterior.');
}
function openArchive(id){
 if(busy||ctx||starting||shared?.getState()||shared?.isStarting()){storageStatus('Detén el micrófono antes de abrir otra sesión.');return}
 const item=archives.find(a=>a.id===id);if(!item)return;
 if(points.length&&!confirm('Se archivará automáticamente la sesión activa. ¿Abrir '+item.name+'?'))return;
 let next=archives.filter(a=>a.id!==id);if(points.length&&session)next=archiveWith(next,snapshot());
 if(!writeLibrary(item.points,item.session,item.name,next))return;
 archives=next;points=item.points;session=item.session;sessionName=item.name;baseline=null;text('noiseState','—');loadSessionProfile();updateProfile();renderPoints();renderResult();storageStatus('Sesión abierta: '+sessionName+'.');
}
function renderArchives(){
 const el=$('archives');if(!el)return;el.replaceChildren();
 if(!archives.length){el.textContent='Todavía no hay sesiones archivadas.';return}
 for(const a of archives){const row=document.createElement('div'),name=document.createElement('div'),small=document.createElement('small'),actions=document.createElement('div');name.className='archive-name';name.textContent=a.name;small.textContent=a.points.length+' puntos · '+new Date(a.savedAt).toLocaleDateString('es-MX');name.append(small);actions.className='archive-actions';
 for(const [label,fn] of [['Abrir',()=>openArchive(a.id)],['CSV',()=>exportPointSet(a.points,a.name,a.session?.profile)],['Borrar',()=>{if(busy||!confirm('¿Eliminar definitivamente la sesión archivada '+a.name+'?'))return;const next=archives.filter(x=>x.id!==a.id);if(writeLibrary(points,session,sessionName,next)){archives=next;renderArchives();storageStatus('Sesión archivada eliminada.')}}]]){const b=document.createElement('button');b.textContent=label;b.onclick=fn;actions.append(b)}
 row.append(name,actions);el.append(row)}
}
function renderTiming(){
 const p=points.find(x=>String(x.id)===$('sweepPick').value);text('rt',p?.rt?p.rt.seconds.toFixed(2)+' s':'—');text('sync',p?.markerScore?Math.round(p.markerScore*100)+'%':'—');
 plot('impulse',[{rows:p?.impulse||[],color:'#62e4cf'}],{linear:true,xmin:-10,xmax:350,min:-1,max:1,label:'Amplitud rel. / ms'});plot('phase',[{rows:p?.phase||[],color:'#78baff',wrap:true}],{min:-180,max:180,label:'Grados rel.'});
 if(!$('sumConfirm').checked){text('sumResult','Confirma las condiciones para comparar.');return}
 if(!p){text('sumResult','Selecciona un barrido del punto y etapa a comparar.');return}
 const same=points.filter(x=>x.method==='sweep'&&x.name===p.name&&x.stage===p.stage),a=same.filter(x=>x.source==='A').at(-1),b=same.filter(x=>x.source==='B').at(-1),sum=same.filter(x=>x.source==='AB').at(-1);if(!a||!b||!sum){text('sumResult','Faltan barridos A, B o A+B con el mismo nombre de punto y etapa.');return}
 const both=sum.rows.filter(([f,v,q],i)=>Number.isFinite(v)&&Number.isFinite(a.rows[i][1])&&Number.isFinite(b.rows[i][1])&&Math.min(q??0,a.rows[i][2]??0,b.rows[i][2]??0)>=12);const hits=cancellation(a,b,sum);text('sumResult',!both.length?'No hay bandas con margen de señal suficiente.':hits.length?'Suma inferior a la vía más fuerte (>3 dB): '+hits.map(f=>Math.round(f)+' Hz').join(', ')+'. Posible interferencia; prueba cambios de polaridad/delay y verifica.':'No apareció una suma inferior >3 dB en las bandas válidas; no confirma alineación perfecta.');
}
function download(name,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)}
function csvCell(v){let s=String(v??'');if(/^[=+@-]/.test(s)&&typeof v==='string')s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
function csv(name,rows){download(name,new Blob([rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))}
function exportPointSet(items,name,profile){const safe=String(name||'sesion').replace(/[^a-zA-Z0-9áéíóúñÁÉÍÓÚÑ_-]+/g,'-').slice(0,60);csv('SON-R-'+safe+'.csv',[['Sesión','Punto','Grupo','Etapa','Método','Perfil','Hz','Nivel relativo entrada dB','Margen sobre fondo dB'],...items.flatMap(p=>p.rows.map(([f,v,q])=>[name,p.name,p.source,p.stage,p.method,profile,f,v,q]))])}
$('start').onclick=start;$('stop').onclick=()=>stop();$('baseline').onclick=startBaseline;$('measure').onclick=startMeasure;$('cancel').onclick=()=>cancel();
$('micType').onchange=$('profile').onchange=()=>{updateProfile();renderResult()};
$('calFile').onchange=async()=>{const f=$('calFile').files[0];if(!f)return;readingFile=true;controls();try{if(f.size>1000000)throw Error('Archivo demasiado grande.');fileRows=parseCalibration(await f.text());fileName=f.name;updateProfile()}catch(e){text('fileName','Archivo no válido: '+e.message)}finally{readingFile=false;controls();$('calFile').value=''}};
$('method').onchange=()=>{controls();renderResult()};$('playback').onchange=$('confirmRoute').onchange=controls;
for(const id of ['group','target','bass','tilt','eqStage','boost','eqMin','eqMax'])$(id).onchange=renderResult;
$('sweepPick').onchange=$('sumConfirm').onchange=renderTiming;$('phase').parentElement.addEventListener('toggle',renderTiming);
$('downloadSweep').onclick=()=>download('SON-R-barrido-35Hz-18kHz.wav',new Blob([wav(makeSignal(48000),48000)],{type:'audio/wav'}));
$('exportEQ').onclick=()=>csv('SON-R-PEQ.csv',[['Tipo','Frecuencia Hz','Ganancia dB','Q'],...filters.map(p=>['PEQ',p.freq,p.gain,p.q])]);
$('exportData').onclick=()=>exportPointSet(points,sessionName,session?.profile);
$('clear').onclick=archiveCurrent;
if($('sessionName'))$('sessionName').onchange=()=>{sessionName=($('sessionName').value.trim()||'Sesión sin nombre').slice(0,70);$('sessionName').value=sessionName;persist();renderPoints()};
if(shared){
 window.addEventListener('sonr-capture-starting',controls);window.addEventListener('sonr-capture-settled',controls);
 window.addEventListener('sonr-capture-started',attachShared);
 window.addEventListener('sonr-capture-stopped',e=>detachShared(e.detail||'Micrófono detenido.'));
 if(shared.getState())attachShared();
}else{
 navigator.mediaDevices?.addEventListener?.('devicechange',()=>{if(starting)return;if(ctx)stop('Cambio de dispositivo. Reinicia la captura.').then(devices);else devices()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&(ctx||starting))stop('Captura detenida al salir de SON-R.')});window.addEventListener('pagehide',()=>{if(ctx||starting)stop()});
}
window.addEventListener('resize',()=>{drawLive();renderResult()});
window.sonrLab={
 isBusy:()=>busy,
 startProblem:()=>readingFile?'Espera a que termine la importación.':$('profile').value==='file'&&!fileRows.length?'Importa el archivo de calibración o selecciona sin compensación.':null,
 refresh(){drawLive();renderResult();renderPoints()},
 prepareAfter(){if(busy)return false;$('stage').value='after';$('source').value=$('group').value;return true},
 prepareSweep(){if(busy)return 'Termina la medición actual.';if(session&&session.method!=='sweep')return 'Archiva la sesión de ruido rosa en Sesiones antes de iniciar una de barridos.';$('method').value='sweep';controls();return ''},
 count:()=>points.length
};
updateProfile();renderPoints();renderResult();drawLive();if(!shared)devices();controls();
if(!shared&&'serviceWorker'in navigator&&!window.sonrNative)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>{r.update().catch(()=>{});return navigator.serviceWorker.ready}).then(()=>text('offline','Offline listo')).catch(()=>text('offline','Offline no disponible'));
