'use strict';
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const path=require('node:path');
class Element {
  constructor(){this.children=[];this.dataset={};this.listeners={};this.classList={toggle(){}};this.textContent='';this.hidden=false;this.attrs={}}
  append(...children){this.children.push(...children)}
  addEventListener(type,fn){this.listeners[type]=fn}
  setAttribute(name,v){this.attrs[name]=v}
  click(){this.listeners.click?.()}
}
const ids=['feedbackEnabled','feedbackProfile','feedbackStatus','feedbackMeta','feedbackCandidates','feedbackHint'];
const elements=Object.fromEntries(ids.map(id=>[id,new Element()]));
elements.feedbackEnabled.checked=true;elements.feedbackProfile.value='balanced';
let clock=0,marker=null,lastNode=null,redraws=0;
const window={setInterval:fn=>{window.watchdog=fn}};
class Node {
  constructor(ctx,name,options){this.context=ctx;this.name=name;this.options=options;this.port={sent:[],postMessage:m=>this.port.sent.push(m),close:()=>{this.closed=true}};lastNode=this}
  connect(target){this.connected=target}
  disconnect(){this.disconnected=true}
}
const gains=[];
const ctx={state:'running',currentTime:0,sampleRate:48000,audioWorklet:{addModule:async url=>{assert.ok(url.endsWith('feedback-worklet.js'))}},
  createGain(){const n={gain:{value:1},connect(target){this.connected=target},disconnect(){this.disconnected=true}};gains.push(n);return n},destination:{}};
const source={connect(node){this.connected=node},disconnect(node){assert.equal(node,this.connected)}};
const track={muted:false,readyState:'live'};
const env={document:{getElementById:id=>elements[id],createElement:()=>new Element(),baseURI:'https://example.org/SON-R/audio.html'},window,
  URL,performance:{now:()=>clock},AudioWorkletNode:Node,console,draw:()=>{redraws++},setMarker:f=>{marker=f}};
vm.runInNewContext(readFileSync(path.join(__dirname,'../feedback-ui.js'),'utf8'),env);
const ui=window.sonrFeedback;
const newFrame=(node,candidates=[],options={})=>{
  const config=node.port.sent.at(-1);
  node.port.onmessage?.({data:{type:'frame',time:ctx.currentTime,epoch:config.epoch,rms:-20,clipping:false,candidates,...options}});
};
const c={freq:1324.3,severity:2,prominence:22,level:-20,seconds:.7,growth:0,harmonic:false};
(async()=>{
  await ui.start(ctx,source,track);
  assert.equal(lastNode.name,'sonr-live-feedback');
  assert.equal(gains[0].gain.value,0);
  assert.equal(gains[0].connected,ctx.destination);
  assert.equal(lastNode.connected,gains[0]);
  assert.equal(lastNode.port.sent.at(-1).enabled,true);
  newFrame(lastNode,[c]);
  assert.ok(ui.getMarkers().length);
  const cards=elements.feedbackCandidates.children;
  assert.equal(cards[0].hidden,false);assert.match(cards[0].children[0].textContent,/1324 Hz/);
  cards[0].click();assert.equal(marker,c.freq);
  const captured=[];
  const g={save(){},restore(){},fillRect(){},setLineDash(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},measureText:t=>({width:t.length*6}),fillText:t=>captured.push(t)};
  ui.drawRTA(g,()=>100,10,200,37,300);assert.deepEqual(captured,['1324 Hz']);
  const oldEpoch=lastNode.port.sent.at(-1).epoch;
  elements.feedbackEnabled.checked=false;elements.feedbackEnabled.listeners.change();
  assert.equal(cards[0].hidden,true);assert.equal(lastNode.port.sent.at(-1).enabled,false);
  newFrame(lastNode,[c],{epoch:oldEpoch});assert.equal(ui.getMarkers().length,0);
  elements.feedbackEnabled.checked=true;elements.feedbackEnabled.listeners.change();
  newFrame(lastNode,[c]);assert.equal(ui.getMarkers().length,1);
  clock=700;window.watchdog();assert.equal(ui.getMarkers().length,0);assert.equal(cards[0].hidden,true);
  newFrame(lastNode,[c]);assert.equal(ui.getMarkers().length,1);
  ui.setInputAvailable(false);assert.equal(ui.getMarkers().length,0);assert.equal(lastNode.port.sent.at(-1).enabled,false);
  ui.setInputAvailable(true);newFrame(lastNode,[c],{clipping:true});assert.equal(ui.getMarkers().length,0);
  newFrame(lastNode,[c]);assert.equal(ui.getMarkers().length,1);
  ui.stop();assert.equal(lastNode.closed,true);assert.equal(cards[0].hidden,true);assert.equal(ui.getMarkers().length,0);
  assert.ok(redraws>0);
  await ui.start({...ctx,audioWorklet:null},source,track);assert.match(elements.feedbackStatus.textContent,/no disponible/);
  console.log('Live feedback UI: markers, selection, configuration, stale messages, clipping, interruption, fallback, zero gain: OK');
})().catch(e=>{console.error(e);process.exitCode=1});
