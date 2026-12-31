const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');let P;const posted=[];
class Base{constructor(){this.port={postMessage:(d)=>posted.push(d)}}}
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../acoustic-worklet.js'),'utf8'),{AudioWorkletProcessor:Base,Float32Array,registerProcessor:(n,p)=>{assert.equal(n,'sonr-recorder');P=p}});
const p=new P(),out=new Float32Array(128).fill(1);p.port.onmessage({data:{type:'start',id:7}});for(let i=0;i<33;i++)assert.equal(p.process([[new Float32Array(128).fill(.25)]],[[out]]),true);assert.ok(out.every(x=>x===0));assert.equal(posted.length,1);assert.equal(posted[0].samples.byteLength,4096*4);assert.equal(posted[0].id,7);
p.port.onmessage({data:{type:'stop',id:6}});assert.equal(posted.length,1);
p.port.onmessage({data:{type:'stop',id:7}});assert.equal(posted[1].samples.byteLength,128*4);assert.equal(posted[2].done,true);assert.equal(posted[2].id,7);
p.port.onmessage({data:{type:'start',id:8}});p.process([],[[out]]);assert.equal(posted.at(-1).id,8);assert.ok(posted.at(-1).error);
console.log('Acoustic Worklet: PCM blocks, zero output, IDs and interrupted input: OK');
