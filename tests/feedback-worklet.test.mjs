import assert from 'node:assert/strict';
globalThis.sampleRate=48000;
globalThis.currentTime=0;
let registration;
globalThis.registerProcessor=(name,processor)=>{registration={name,processor}};
globalThis.AudioWorkletProcessor=class{
  constructor(){this.messages=[];this.port={postMessage:m=>this.messages.push(m),onmessage:null}}
};
await import('../feedback-worklet.js');
assert.equal(registration.name,'sonr-live-feedback');
const worklet=new registration.processor({processorOptions:{profile:'balanced',enabled:true,epoch:7}});
let offset=0;
function blocks(seconds){
  for(let k=0;k<Math.ceil(seconds*sampleRate/128);k++){
    const input=Float32Array.from({length:128},(_,i)=>.13*Math.sin(2*Math.PI*1703.4*(offset+i)/sampleRate));
    const out=new Float32Array(128).fill(.5);
    globalThis.currentTime=offset/sampleRate;
    assert.equal(worklet.process([[input]],[[out]]),true);
    assert.ok(out.every(x=>x===0),'worklet output must be completely silent');
    offset+=128;
  }
}
blocks(1);
assert.ok(worklet.messages.some(m=>m.epoch===7&&m.candidates.some(c=>Math.abs(c.freq-1703.4)<4&&c.severity>=2)));
worklet.port.onmessage({data:{type:'config',profile:'strict',enabled:false,epoch:8}});
const before=worklet.messages.length;
blocks(.5);assert.equal(worklet.messages.length,before);
worklet.port.onmessage({data:{type:'config',profile:'fast',enabled:true,epoch:9}});
blocks(1);assert.ok(worklet.messages.length>before);
assert.ok(worklet.messages.slice(before).every(m=>m.epoch===9));
assert.ok(worklet.messages.slice(before).some(m=>m.candidates.some(c=>c.severity>=2)));
console.log('AudioWorklet processor: real DSP in test harness, configuration epochs and silent output: OK');
