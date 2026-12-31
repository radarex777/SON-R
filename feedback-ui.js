/* SON-R: real-time feedback view. The AudioWorklet receives the same mic stream
   as the RTA; the output graph is silent and never routes mic audio to speakers. */
(function(){
'use strict';
const get=id=>document.getElementById(id);
const control=get('feedbackEnabled'),profile=get('feedbackProfile'),status=get('feedbackStatus'),meta=get('feedbackMeta'),list=get('feedbackCandidates'),hint=get('feedbackHint');
if(!control||!profile||!status||!meta||!list||!hint)return;
const palette={1:'#ffd17d',2:'#ffac65',3:'#ff667d'};
const labels={1:'Vigilar',2:'Posible acople',3:'Pico en crecimiento'};
let context=null,source=null,track=null,node=null,mute=null,epoch=0,session=0,mode='idle',available=false,frame=null,received=-Infinity;
const cards=Array.from({length:4},()=>{
  const button=document.createElement('button');
  button.type='button';button.className='feedback-card';button.hidden=true;
  const title=document.createElement('strong'),details=document.createElement('small'),level=document.createElement('span');
  level.className='feedback-level';button.append(title,level,details);list.append(button);
  button.addEventListener('click',()=>{
    const f=Number(button.dataset.frequency);
    if(Number.isFinite(f)&&getMarkers().some(c=>Math.abs(c.freq-f)<.5)){
      if(typeof setMarker==='function')setMarker(f);
    }
  });
  return {button,title,level,details};
});
function text(el,s){if(el.textContent!==s)el.textContent=s}
function getMarkers(){
  if(!control.checked||mode!=='active'||!available||!frame||frame.clipping||performance.now()-received>650)return [];
  return frame.candidates;
}
function render(){
  const marks=getMarkers();
  const fresh=frame&&performance.now()-received<=650;
  let description='',sub='El detector no reproduce audio ni aplica ecualización.';
  if(!control.checked)description='Monitor desactivado';
  else if(mode==='idle')description='Inicia el micrófono para ver acoples potenciales en vivo.';
  else if(mode==='loading')description='Iniciando AudioWorklet…';
  else if(mode==='unsupported')description='AudioWorklet no disponible. El RTA sigue funcionando.';
  else if(mode==='failed')description='No se pudo iniciar el detector. Detén y vuelve a iniciar el micrófono.';
  else if(!available)description='Entrada interrumpida · monitor en pausa';
  else if(!fresh)description='Esperando audio del micrófono…';
  else if(frame.clipping)description='Entrada saturada: reduce el nivel. Detección en pausa.';
  else if(frame.rms<-77)description='En vivo · sin señal suficiente';
  else if(marks.length)description='En vivo · '+marks.length+' '+(marks.length===1?'pico':'picos')+' bajo vigilancia';
  else description='En vivo · sin picos persistentes detectados';
  text(status,description);
  status.classList.toggle('feedback-live',mode==='active'&&available&&control.checked&&!!fresh);
  status.classList.toggle('warn',!!(fresh&&frame.clipping&&available));
  if(context&&mode==='active'){
    const rate=context.sampleRate;
    sub='AudioWorklet · FFT 8192 · '+(rate/8192).toFixed(1)+' Hz/bin · ventana '+Math.round(8192000/rate)+' ms · actualización ≈ '+Math.round(4096000/rate)+' ms';
  }
  text(meta,sub);
  text(hint,marks.length?'Toca una frecuencia para poner el cursor del RTA ahí. Un pico musical sostenido también puede generar una alerta.':'Amarillo: vigilar · naranja: posible acople · rojo: crecimiento rápido. No confirma por sí solo la retroalimentación.');
  cards.forEach(({button,title,level,details},i)=>{
    const c=marks[i];button.hidden=!c;
    if(!c){delete button.dataset.frequency;return}
    button.dataset.frequency=String(c.freq);
    button.dataset.severity=String(c.severity);
    text(title,Math.round(c.freq)+' Hz');
    text(level,labels[c.severity]);
    text(details,'+'+c.prominence.toFixed(0)+' dB sobre entorno · '+c.seconds.toFixed(1)+' s'+(c.harmonic?' · tono armónico':c.growth>=3?' · sube '+c.growth.toFixed(0)+' dB':''));
    button.setAttribute('aria-label',Math.round(c.freq)+' Hz, '+labels[c.severity]+'. Localizar en el RTA.');
  });
}
function clearFrame(){frame=null;received=-Infinity;render()}
function configure(){
  epoch++;clearFrame();
  if(node)node.port.postMessage({type:'config',profile:profile.value,enabled:control.checked&&available,epoch});
}
function setInputAvailable(value){
  value=!!value;
  if(value===available)return;
  available=value;configure();safeDraw();
}
function cleanNodes(){
  if(node){node.port.onmessage=null;node.onprocessorerror=null;try{source?.disconnect(node)}catch{}try{node.disconnect()}catch{}try{node.port.close()}catch{}}
  try{mute?.disconnect()}catch{}
  node=null;mute=null;
}
function stop(){
  session++;epoch++;cleanNodes();
  context=null;source=null;track=null;available=false;mode='idle';clearFrame();
}
async function start(ctx,src,inputTrack){
  stop();
  context=ctx;source=src;track=inputTrack;available=ctx.state==='running'&&!track.muted&&track.readyState==='live';
  const token=session;
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function'){mode='unsupported';render();return}
  mode='loading';render();
  try{
    await ctx.audioWorklet.addModule(new URL('./feedback-worklet.js',document.baseURI).href);
    if(session!==token||context!==ctx||ctx.state==='closed')return;
    const worklet=new AudioWorkletNode(ctx,'sonr-live-feedback',{
      numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],
      channelCount:1,channelCountMode:'explicit',
      processorOptions:{profile:profile.value,enabled:false,epoch}
    });
    node=worklet;
    // A second, independent zero-gain safeguard ensures no audible mic monitoring.
    mute=ctx.createGain();mute.gain.value=0;
    worklet.connect(mute);mute.connect(ctx.destination);src.connect(worklet);
    worklet.port.onmessage=({data:d})=>{
      if(session!==token||node!==worklet||d?.type!=='frame'||d.epoch!==epoch||!available||!control.checked||ctx.state!=='running'||track?.muted)return;
      if(!Number.isFinite(d.time)||ctx.currentTime-d.time>.5)return;
      if(!Number.isFinite(d.rms)||!Array.isArray(d.candidates))return;
      frame={rms:d.rms,clipping:!!d.clipping,candidates:d.candidates.slice(0,4).filter(c=>
        Number.isFinite(c.freq)&&c.freq>=80&&c.freq<=12000&&[1,2,3].includes(c.severity)&&
        [c.prominence,c.level,c.seconds,c.growth].every(Number.isFinite))};
      received=performance.now();render();
    };
    worklet.onprocessorerror=()=>{
      if(session!==token||node!==worklet)return;
      cleanNodes();mode='failed';clearFrame();
    };
    mode='active';configure();
  }catch(error){
    if(session!==token)return;
    cleanNodes();mode='failed';clearFrame();
    console.warn('SON-R AudioWorklet:',error);
  }
}
function safeDraw(){if(typeof draw==='function')draw()}
control.addEventListener('change',()=>{configure();safeDraw()});
profile.addEventListener('change',()=>{configure();safeDraw()});
window.setInterval(()=>{if(mode==='active'&&frame&&performance.now()-received>650){clearFrame();safeDraw()}},250);

function drawRTA(g,x,T,B,L,R){
  const marks=getMarkers();
  if(!marks.length)return;
  g.save();g.font='bold 10px -apple-system,sans-serif';g.textAlign='left';g.textBaseline='middle';
  for(let i=0;i<marks.length;i++){
    const c=marks[i],px=x(c.freq),color=palette[c.severity];
    if(px<L||px>R)continue;
    g.globalAlpha=.14;g.fillStyle=color;g.fillRect(px-2,T,4,B-T);
    g.globalAlpha=.9;g.strokeStyle=color;g.lineWidth=c.severity===3?2:1.3;g.setLineDash(c.severity===1?[4,3]:[]);
    g.beginPath();g.moveTo(px,T);g.lineTo(px,B);g.stroke();g.setLineDash([]);g.globalAlpha=1;
    const label=Math.round(c.freq)+' Hz',tw=g.measureText(label).width+10,ly=T+3+i*18,lx=Math.max(L,Math.min(R-tw,px-tw/2));
    g.fillStyle=color;g.fillRect(lx,ly,tw,16);
    g.fillStyle='#15202a';g.fillText(label,lx+5,ly+8);
  }
  g.restore();
}
function drawHistory(g,rows,start,total,L,R,T,B){
  g.save();
  for(let i=0;i<rows.length;i++){
    const row=rows[i];if(!row?.feedback?.length)continue;
    const yy=T+(B-T)*(start+i)/total;
    for(const c of row.feedback){
      const px=L+(R-L)*Math.log10(c.freq/20)/3;
      if(px<L||px>R)continue;
      g.fillStyle=palette[c.severity];g.fillRect(px-1,yy,3,Math.max(1.5,(B-T)/total));
    }
  }
  g.restore();
}
window.sonrFeedback={start,stop,setInputAvailable,getMarkers,drawRTA,drawHistory};
render();
})();
