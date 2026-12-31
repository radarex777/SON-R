import assert from 'node:assert/strict';
import fs from 'node:fs';
import {BANDS} from '../acoustic-core.mjs';
const html=fs.readFileSync(new URL('../audio.html',import.meta.url),'utf8');
const drawing=new Proxy({},{get(t,p){if(!(p in t))t[p]=()=>{};return t[p]},set(t,p,v){t[p]=v;return true}});
class El{
 constructor(tag='div',value=''){this.tagName=tag;this._value=value;this.children=[];this.options=[];this.clientWidth=390;this.clientHeight=220;this.width=0;this.height=0;this.hidden=false;this.disabled=false;this.checked=false;this.textContent='';this.parentElement={addEventListener(){}}}
 set value(v){this._value=String(v)}get value(){return this._value}
 set selectedIndex(i){this._value=this.options[i]?.value||''}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes;this.options=nodes;this._value=nodes[0]?.value||''}
 add(node){this.options.push(node)}
 addEventListener(){}getContext(){return drawing}
}
const els=new Map();for(const m of html.matchAll(/<([a-z]+)[^>]*\bid="([^"]+)"[^>]*>/g)){const e=new El(m[1],m[0].match(/\bvalue="([^"]*)"/)?.[1]||'');if(m[1]==='select'){const rest=html.slice(m.index+m[0].length).split('</select>')[0];for(const opt of rest.matchAll(/<option(?: value="([^"]*)")?[^>]*>([^<]*)/g))e.options.push(new El('option',opt[1]??opt[2]));e.value=e.options[0]?.value||''}els.set(m[2],e)}
const doc={getElementById:id=>els.get(id),createElement:tag=>new El(tag),querySelector:s=>els.get(s.slice(1)),addEventListener(){},body:new El()};
const E=id=>els.get('lab-'+id);
const events=new Map();let state=null,profileMode=null,disconnected=0,closed=0,trackStopped=0,connected=0,quota=false;
const owner={getState:()=>state,isStarting:()=>false,setProfile:m=>{profileMode=m},start:()=>{throw Error('unexpected second capture')},stop:()=>{throw Error('unexpected shared stop')}};
globalThis.document=doc;globalThis.window={sonrCapture:owner,sonrWorkspaceView:'ajuste',addEventListener(n,fn){events.set(n,fn)},sonrNative:false};globalThis.devicePixelRatio=1;globalThis.Option=class extends El{constructor(text,v){super('option',v);this.textContent=text}};Object.defineProperty(globalThis,'navigator',{value:{mediaDevices:{enumerateDevices:async()=>[],addEventListener(){}}},configurable:true});
globalThis.confirm=()=>true;globalThis.requestAnimationFrame=()=>1;globalThis.cancelAnimationFrame=()=>{};
const rows=BANDS.map(f=>[f,6*Math.exp(-(Math.log2(f/1000)**2)/.1),40]),points=[{id:1,name:'Centro',source:'full',stage:'before',method:'noise',rows}];
const store=new Map([['sonr-acoustic-lab-v1',JSON.stringify({points,session:{route:'test',type:'internal',profile:'generic',method:'noise',fileRows:[],created:1}})]]);globalThis.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>{if(quota&&k==='sonr-acoustic-library-v2')throw Error('quota');store.set(k,v)},removeItem:k=>store.delete(k)};
await import('../acoustic-ui.mjs');
assert.equal(E('profile').value,'generic');assert.equal(profileMode,'generic');assert.ok(E('profile').disabled);assert.equal(E('points').children.length,1);assert.ok(E('responseStatus').textContent.includes('1 antes'));assert.equal(E('exportEQ').disabled,false);assert.ok(E('filters').children.length>0);
assert.ok(store.has('sonr-acoustic-library-v2'));assert.ok(!store.has('sonr-acoustic-lab-v1'));
E('sessionName').value='Iglesia · PA';E('sessionName').onchange();
quota=true;E('clear').onclick();assert.equal(E('points').children.length,1);assert.match(E('storageStatus').textContent,/espacio/);quota=false;
E('clear').onclick();assert.equal(E('profile').disabled,false);assert.equal(E('exportEQ').disabled,true);
assert.equal(E('archives').children.length,1);let saved=JSON.parse(store.get('sonr-acoustic-library-v2'));assert.equal(saved.points.length,0);assert.equal(saved.archives[0].name,'Iglesia · PA');assert.equal(saved.archives[0].points.length,1);
E('archives').children[0].children[1].children[0].onclick();assert.equal(E('profile').value,'generic');assert.equal(E('points').children.length,1);assert.equal(E('sessionName').value,'Iglesia · PA');assert.equal(JSON.parse(store.get('sonr-acoustic-library-v2')).archives.length,0);
assert.equal(window.sonrLab.prepareAfter(),true);assert.equal(E('stage').value,'after');assert.match(window.sonrLab.prepareSweep(),/Archiva/);
E('clear').onclick();E('micType').value='external';E('micType').onchange();assert.equal(E('profile').value,'raw');assert.ok(E('profile').options[1].disabled);assert.equal(profileMode,'raw');
assert.equal(window.sonrLab.prepareSweep(),'');assert.equal(E('sweepPanel').hidden,false);assert.equal(E('noisePanel').hidden,true);assert.equal(E('measure').disabled,true);
const src={connect(){connected++},disconnect(){disconnected++}},track={label:'test',readyState:'live',muted:false,getSettings:()=>({deviceId:'test',sampleRate:48000,channelCount:1,echoCancellation:false,autoGainControl:false,noiseSuppression:false}),stop(){trackStopped++}};
const ac={sampleRate:48000,state:'running',audioWorklet:{addModule:async()=>{}},destination:{},createAnalyser(){return {fftSize:32768,frequencyBinCount:16384,disconnect(){}}},createGain(){return {gain:{value:1},connect(){},disconnect(){}}},close(){closed++}};
globalThis.AudioWorkletNode=class {constructor(){this.port={postMessage(){}}}connect(){}disconnect(){}};
state={ctx:ac,stream:{getTracks:()=>[track]},track,source:src};
await events.get('sonr-capture-started')();
assert.equal(connected,2);assert.equal(E('measure').disabled,false);assert.equal(E('profile').disabled,true);assert.match(E('workletStatus').textContent,/preparado/);
state=null;events.get('sonr-capture-stopped')({detail:'Detenido'});
assert.equal(disconnected,2);assert.equal(trackStopped,0);assert.equal(closed,0);assert.equal(E('measure').disabled,true);assert.equal(E('profile').disabled,false);
console.log('Acoustic UI: namespaced controls, shared capture, migration, archive/restore, storage failure, EQ, mode controls: OK');
