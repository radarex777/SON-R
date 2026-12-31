import assert from 'node:assert/strict';
import {GENERIC,BANDS,interp,parseCalibration,normalize,spatial,commonReference,suggestEQ,peqDb,makeSignal,analyzeSweep,signalDuration,rt60,cancellation,wav,noiseBands} from '../acoustic-core.mjs';
assert.equal(interp(GENERIC,30),6);assert.equal(interp(GENERIC,60),0);assert.equal(interp(GENERIC,20),0);assert.ok(Math.abs(interp(GENERIC,Math.sqrt(30*60))-3)<1e-8);
assert.deepEqual(parseCalibration('header\n30 2\n100,0'),[[30,2],[100,0]]);assert.throws(()=>parseCalibration('30 2\n30 3'));
const rows=BANDS.map(f=>[f,7*Math.exp(-(Math.log2(f/1000)**2)/.10),30]),pts=[{rows},{rows}];const mean=spatial(pts);assert.equal(mean.length,BANDS.length);const n=normalize(rows);assert.equal(n.length,BANDS.length);
const filters=suggestEQ(mean,'flat',{points:pts});assert.ok(filters.length>0,JSON.stringify(filters));assert.ok(filters.every(f=>f.gain<=0&&f.gain>=-6&&f.freq>=100&&f.freq<=8000));assert.ok(Math.abs(peqDb(filters[0].freq,filters[0])-filters[0].gain)<1e-7);
const nullRows=BANDS.map(f=>[f,-15*Math.exp(-(Math.log2(f/1000)**2)/.04),30]);assert.ok(suggestEQ(normalize(nullRows),'flat',{allowBoost:true}).every(f=>f.gain<=0||f.freq<700||f.freq>1400));
const fs=48000,x=makeSignal(fs),offset=Math.round(fs*.7),y=new Float32Array(x.length+offset+fs);
let seed=1;for(let i=0;i<y.length;i++){seed=(seed*1664525+1013904223)>>>0;y[i]=(seed/4294967296-.5)*.00008}
for(let i=0;i<x.length;i++){y[i+offset]+=.4*x[i];if(i+offset+240<y.length)y[i+offset+240]+=.13*x[i]}
console.time('sweep');const r=analyzeSweep(y,fs);console.timeEnd('sweep');assert.ok(r.markerScore>.5);assert.ok(r.rows.find(([f,v,q])=>f>900&&f<1100&&q>25));assert.ok(r.impulse.some(([t,v])=>t>3&&t<7&&Math.abs(v)>.1));assert.ok(r.phase.some(([f,v])=>Number.isFinite(v)));console.log('marker',r.markerScore,'clock ppm',r.clockPpm,'valid',r.rows.filter(x=>x[2]>=12).length);
assert.throws(()=>analyzeSweep(new Float32Array(y.length),fs),/marcas/);y[100]=1;assert.throws(()=>analyzeSweep(y,fs),/Saturación/);
const a={rows:BANDS.map(f=>[f,-10,50])},b={rows:BANDS.map(f=>[f,-13,50])},sum={rows:BANDS.map(f=>[f,-15,50])};assert.equal(cancellation(a,b,sum).length,BANDS.length);
const ir=Float32Array.from({length:fs*2},(_,i)=>Math.exp(-6.907755*i/fs)*Math.cos(i*1.3));const rt=rt60(ir,fs);assert.ok(rt&&Math.abs(rt.seconds-1)<.15,JSON.stringify(rt));
assert.equal(wav(x,fs).byteLength,x.length*2+44);const t=noiseBands(new Float32Array(16384).fill(-90),fs,32768);assert.equal(t.length,BANDS.length);
// A sub-only, low-passed system still recognizes the multiband marks.
const sub=new Float32Array(x.length+fs*2),off=fs,alpha=1-Math.exp(-2*Math.PI*105/fs);let s1=0,s2=0,s3=0,s4=0;
for(let i=0;i<sub.length;i++){const v=x[i-off]||0;s1+=alpha*(v-s1);s2+=alpha*(s1-s2);s3+=alpha*(s2-s3);s4+=alpha*(s3-s4);seed=(seed*1664525+1013904223)>>>0;sub[i]=.7*s4+(seed/4294967296-.5)*.0003}
const sr=analyzeSweep(sub,fs);assert.ok(sr.markerScore>.3);assert.equal(commonReference([sr]),'low');
console.log('Acoustic DSP tests passed');
