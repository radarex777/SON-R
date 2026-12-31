import assert from 'node:assert/strict';
import {LiveFeedbackDetector,FFT_SIZE,HOP_SIZE} from '../feedback-core.mjs';

function run(rate,seconds,signal,profile='balanced'){
  const d=new LiveFeedbackDetector(rate,profile),frames=[];
  let count=0;const block=new Float32Array(128);
  while(count<seconds*rate){
    for(let i=0;i<block.length;i++)block[i]=signal((count+i)/rate,count+i);
    count+=block.length;
    d.push(block,f=>frames.push({...f,t:count/rate}));
  }
  return frames;
}
let seed=123456;
function noise(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1}
const tone=(f,t,a)=>a*Math.sin(2*Math.PI*f*t);
const near=(x,f,tol=4)=>Math.abs(x.freq-f)<=tol;

for(const rate of [44100,48000]){
  const frames=run(rate,2.4,t=>t<1.6?noise()*.005+tone(1283.7,t,.075):noise()*.005);
  const alert=frames.find(f=>f.candidates.some(c=>near(c,1283.7)&&c.severity>=2));
  assert.ok(alert,'persistent stationary tone must be visible');
  assert.ok(alert.t<.95,'show in under one second');
  assert.ok(frames.find(f=>f.candidates.some(c=>near(c,1283.7)&&c.severity===1)).t<.55);
  assert.ok(!frames.at(-1).candidates.some(c=>near(c,1283.7)),'alert expires after tone ends');
  console.log(rate+' Hz sustained 1283.7 Hz detected at '+alert.t.toFixed(3)+' s');
}

const dual=run(48000,1.4,t=>noise()*.003+tone(713.3,t,.11)+tone(2870.1,t,.055));
assert.ok(dual.some(f=>f.candidates.some(c=>near(c,713.3)&&c.severity>=2)&&f.candidates.some(c=>near(c,2870.1)&&c.severity>=2)),'two simultaneous peaks');

const rising=run(48000,1.3,t=>noise()*.001+tone(2345,t,Math.min(.25,.006*10**(t*1.7))));
assert.ok(rising.some(f=>f.candidates.some(c=>near(c,2345)&&c.severity===3)),'growing stationary tone gets red priority');

const transient=run(48000,1.5,t=>noise()*.003+(t>.3&&t<.43?tone(1678,t,.25):0));
assert.ok(!transient.some(f=>f.candidates.some(c=>c.severity>=2)),'short tone not escalated');
const broadband=run(48000,4,()=>noise()*.2);
assert.ok(!broadband.some(f=>f.candidates.some(c=>c.severity>=2)),'no persistent broadband alarm in deterministic noise');
const harmonic=run(48000,1.5,t=>tone(220,t,.1)+tone(440,t,.065)+tone(660,t,.045)+tone(880,t,.03)+noise()*.003);
assert.ok(harmonic.some(f=>f.candidates.some(c=>c.harmonic)),'harmonic family flagged');
assert.ok(!harmonic.some(f=>f.candidates.some(c=>c.severity===3)),'harmonic family no red alarm');
const clip=run(48000,1,t=>1.2*Math.sin(2*Math.PI*1000*t));
assert.ok(clip.every(f=>f.clipping&&f.candidates.length===0),'clipping suspends detection');
const silent=run(48000,1,()=>0);
assert.ok(silent.every(f=>!f.candidates.length),'silence not an alert');
const d=new LiveFeedbackDetector(48000);
let result;
for(let i=0;i<48000;i+=128){
  d.push(Float32Array.from({length:128},(_,j)=>tone(1000,(i+j)/48000,.1)),f=>result=f);
}
assert.ok(result.candidates.length);
d.setProfile('strict');assert.equal(d.tracks.length,0);
d.reset();assert.equal(d.filled,0);
console.log('Live detector: FFT '+FFT_SIZE+', hop '+HOP_SIZE+', dual, growth, transient, noise, harmonics, clipping and reset: OK');
