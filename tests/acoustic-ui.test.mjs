import assert from 'node:assert/strict';
import fs from 'node:fs';
import {BANDS} from '../acoustic-core.mjs';
const html=fs.readFileSync(new URL('../acoustic.html',import.meta.url),'utf8');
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
globalThis.document=doc;globalThis.window={addEventListener(){},sonrNative:false};globalThis.devicePixelRatio=1;globalThis.Option=class extends El{constructor(text,v){super('option',v);this.textContent=text}};Object.defineProperty(globalThis,'navigator',{value:{mediaDevices:{enumerateDevices:async()=>[],addEventListener(){}}},configurable:true});
globalThis.confirm=()=>true;const rows=BANDS.map(f=>[f,6*Math.exp(-(Math.log2(f/1000)**2)/.1),40]);const points=[{id:1,name:'Centro',source:'full',stage:'before',method:'noise',rows}];
const store=new Map([['sonr-acoustic-lab-v1',JSON.stringify({points,session:{route:'test',type:'internal',profile:'generic',method:'noise',fileRows:[]}})]]);globalThis.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
await import('../acoustic-ui.mjs');
assert.equal(els.get('profile').value,'generic');assert.ok(els.get('profile').disabled);assert.equal(els.get('points').children.length,1);assert.ok(els.get('responseStatus').textContent.includes('1 antes'));assert.equal(els.get('exportEQ').disabled,false);assert.ok(els.get('filters').children.length>0);
els.get('clear').onclick();assert.equal(els.get('profile').disabled,false);assert.equal(els.get('exportEQ').disabled,true);
els.get('micType').value='external';els.get('micType').onchange();assert.equal(els.get('profile').value,'raw');assert.ok(els.get('profile').options[1].disabled);
els.get('method').value='sweep';els.get('method').onchange();assert.equal(els.get('sweepPanel').hidden,false);assert.equal(els.get('noisePanel').hidden,true);assert.equal(els.get('measure').disabled,true);
console.log('Acoustic UI: initialization, profiles, saved data, EQ, session reset and mode controls: OK (DOM harness)');
