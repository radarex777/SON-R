// SON-R Acoustic Lab: relative, single-channel measurements. No music, no mic monitoring.
export const GENERIC = [[30,6],[60,0],[16000,0],[20000,6]];
export const BANDS = Array.from({length:121},(_,i)=>1000*2**((i-68)/12)).filter(f=>f>=20&&f<=20000);
export const db = p=>10*Math.log10(Math.max(1e-30,p));
export const power = d=>10**(d/10);
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function interp(rows,f,out=0){
 if(!rows.length||f<rows[0][0]||f>rows.at(-1)[0])return out;
 let lo=0,hi=rows.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(rows[m][0]<=f)lo=m;else hi=m}
 const [a,b]=rows[lo],[c,d]=rows[hi];return a===c?b:b+(d-b)*Math.log(f/a)/Math.log(c/a);
}
export function parseCalibration(text){
 const rows=text.split(/\r?\n/).map(l=>l.trim().split(/[\s,;]+/)).filter(r=>r.length>=2&&r[0]&&r[1]).map(r=>[Number(r[0]),Number(r[1])]).filter(([f,d])=>Number.isFinite(f)&&f>0&&f<=100000&&Number.isFinite(d)&&Math.abs(d)<=60).sort((a,b)=>a[0]-b[0]);
 if(rows.length<2||rows.some((r,i)=>i&&r[0]===rows[i-1][0]))throw Error('Se necesitan al menos dos frecuencias únicas y correcciones dB válidas.');
 return rows;
}
export function compensate(rows,cal){return rows.map(([f,v,q])=>[f,Number.isFinite(v)?v+interp(cal,f):null,q]);}
export const REFERENCES={mid:[500,2000,8],low:[50,125,5],high:[2000,8000,8]};
function referenceRows(rows,ref){const [lo,hi]=REFERENCES[ref];return rows.filter(([f,v,q])=>f>=lo&&f<=hi&&Number.isFinite(v)&&(q==null||q>=12))}
export function commonReference(points){return ['mid','low','high'].find(ref=>points.length&&points.every(p=>referenceRows(p.rows,ref).length>=REFERENCES[ref][2]))||null}
export function normalize(rows,ref='auto'){
 if(ref==='auto')ref=commonReference([{rows}]);if(!ref)return [];
 const mid=referenceRows(rows,ref);if(mid.length<REFERENCES[ref][2])return [];
 const mean=db(mid.reduce((s,r)=>s+power(r[1]),0)/mid.length);
 return rows.map(([f,v,q])=>[f,Number.isFinite(v)?v-mean:null,q]);
}
export function spatial(points,ref=commonReference(points)){
 if(!ref)return [];
 const curves=points.map(p=>normalize(p.rows,ref)).filter(c=>c.length);
 if(!curves.length||curves.length!==points.length)return [];
 return BANDS.map((f,i)=>{const v=curves.map(c=>c[i]).filter(r=>r&&Number.isFinite(r[1])&&(r[2]==null||r[2]>=12));return [f,v.length===curves.length?db(v.reduce((s,r)=>s+power(r[1]),0)/v.length):null,v.length===curves.length?Math.min(...v.map(r=>r[2]??0)):null]});
}
export const TARGETS={
 flat:[[20,0],[20000,0]],
 worship:[[20,-10],[40,0],[63,4],[100,3],[250,0],[2000,0],[4000,-1],[8000,-3],[20000,-7]],
 live:[[20,-10],[40,1],[63,6],[100,5],[250,0],[2000,0],[8000,-2],[20000,-4]],
 room:[[20,-10],[40,0],[63,3],[100,2],[250,0],[2000,0],[4000,-2],[8000,-4],[20000,-7]]
};
export function targetValue(kind,f,bass=0,tilt=0){return interp(TARGETS[kind]||TARGETS.flat,f)+bass*clamp(Math.log2(250/f)/2,0,1)+tilt*clamp(Math.log2(f/2000)/3,0,1)}
// RBJ peaking EQ calculation, used to predict the combined filter response.
export function peqDb(f,filter,fs=48000){
 const A=10**(filter.gain/40),w0=2*Math.PI*filter.freq/fs,alpha=Math.sin(w0)/(2*filter.q),c=Math.cos(w0),w=2*Math.PI*f/fs;
 const b=[1+alpha*A,-2*c,1-alpha*A],a=[1+alpha/A,-2*c,1-alpha/A];
 const mag=t=>(t[0]+t[1]*Math.cos(w)+t[2]*Math.cos(2*w))**2+(t[1]*Math.sin(w)+t[2]*Math.sin(2*w))**2;
 return db(mag(b)/mag(a));
}
export function suggestEQ(rows,kind,{min=100,max=8000,bass=0,tilt=0,points=[],allowBoost=false}={}){
 const candidates=rows.map(([f,v,q],i)=>({f,v,q,i,target:targetValue(kind,f,bass,tilt)})).filter(r=>r.f>=min&&r.f<=max&&Number.isFinite(r.v)&&(r.q==null||r.q>=12));
 if(candidates.length<12)return [];
 const filters=[],residual=r=>r.v-r.target+filters.reduce((s,p)=>s+peqDb(r.f,p),0);
 for(let k=0;k<6;k++){
  const ranked=candidates.map(r=>({...r,d:residual(r)})).filter(r=>r.d>2.5||(allowBoost&&r.d<-3&&r.d>-8)).sort((a,b)=>Math.abs(b.d)-Math.abs(a.d));
  let chosen=null;
  for(const r of ranked){
   if(filters.some(p=>Math.abs(Math.log2(p.freq/r.f))<.22))continue;
   const nearby=candidates.filter(a=>Math.abs(Math.log2(a.f/r.f))<=.25);
   // Isolated nulls are never boosted; require broad, consistent deviation.
   const same=nearby.filter(a=>Math.sign(residual(a))===Math.sign(r.d)&&Math.abs(residual(a))>Math.abs(r.d)*.35);
   if(same.length<3)continue;
   const individual=points.map(p=>normalize(p.rows)[r.i]?.[1]).filter(Number.isFinite);
   if(individual.length>1&&Math.max(...individual)-Math.min(...individual)>5)continue;
   if(r.d<0&&nearby.some(a=>residual(a)<-8))continue;
   let lo=r.f,hi=r.f;
   for(let i=r.i-1;i>=0;i--){const a=candidates.find(x=>x.i===i);if(!a||Math.sign(residual(a))!==Math.sign(r.d)||Math.abs(residual(a))<Math.abs(r.d)*.5)break;lo=a.f}
   for(let i=r.i+1;i<rows.length;i++){const a=candidates.find(x=>x.i===i);if(!a||Math.sign(residual(a))!==Math.sign(r.d)||Math.abs(residual(a))<Math.abs(r.d)*.5)break;hi=a.f}
   chosen={freq:Math.round(r.f),gain:Math.round(clamp(-r.d*.75,-6,allowBoost?2:0)*2)/2,q:Math.round(clamp(r.f/Math.max(hi-lo,r.f*.25),.5,4)*10)/10};break;
  }
  if(!chosen)break;filters.push(chosen);
 }
 return filters;
}
export function deepDips(rows){return rows.filter(([f,v,q],i)=>{if(!Number.isFinite(v)||q<12||i<4||i>=rows.length-4)return false;const near=[rows[i-4][1],rows[i+4][1]];return near.every(Number.isFinite)&&Math.min(...near)-v>=6}).map(r=>r[0])}
export function cancellation(A,B,sum){
 if(!A||!B||!sum)return [];
 return sum.rows.filter(([f,v,q],i)=>{const a=A.rows[i],b=B.rows[i];return a&&b&&[v,a[1],b[1]].every(Number.isFinite)&&Math.min(q??0,a[2]??0,b[2]??0)>=12&&v<Math.max(a[1],b[1])-3}).map(r=>r[0]);
}
export const SIGNAL={first:.6,marker:.4,gap:.45,sweep:4,tail:2.5,end:.5,low:35,high:18000,amp:.12};
export const sweepStart=SIGNAL.first+SIGNAL.marker+SIGNAL.gap;
export const lastMarker=sweepStart+SIGNAL.sweep+SIGNAL.tail;
export const signalDuration=lastMarker+SIGNAL.marker+SIGNAL.end;
function chirp(t,T,lo,hi,amp=.12,fade=.02){
 if(t<0||t>=T)return 0;const k=Math.log(hi/lo)/T;
 return amp*Math.sin(2*Math.PI*lo*Math.expm1(k*t)/k)*Math.min(1,t/fade,(T-t)/fade);
}
export function sweep(fs){return Float32Array.from({length:Math.round(SIGNAL.sweep*fs)},(_,i)=>chirp(i/fs,SIGNAL.sweep,SIGNAL.low,Math.min(SIGNAL.high,fs*.43),SIGNAL.amp,.035))}
export function marker(fs){return Float32Array.from({length:Math.round(SIGNAL.marker*fs)},(_,i)=>chirp(i/fs,SIGNAL.marker,42,115,.095,.03)+chirp(i/fs,SIGNAL.marker,450,1800,.095,.015))}
export function makeSignal(fs=48000){
 const a=new Float32Array(Math.ceil(signalDuration*fs)),m=marker(fs);a.set(m,Math.round(SIGNAL.first*fs));a.set(sweep(fs),Math.round(sweepStart*fs));a.set(m,Math.round(lastMarker*fs));return a;
}
export function wav(samples,fs){
 const b=new ArrayBuffer(44+samples.length*2),v=new DataView(b),s=(i,t)=>{for(let k=0;k<t.length;k++)v.setUint8(i+k,t.charCodeAt(k))};
 s(0,'RIFF');v.setUint32(4,b.byteLength-8,true);s(8,'WAVE');s(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,fs,true);v.setUint32(28,fs*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);s(36,'data');v.setUint32(40,samples.length*2,true);
 samples.forEach((x,i)=>v.setInt16(44+i*2,Math.round(clamp(x,-1,1)*32767),true));return b;
}
export function fft(re,im,inverse=false){
 const n=re.length;
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){let a=re[i];re[i]=re[j];re[j]=a;a=im[i];im[i]=im[j];im[j]=a}}
 for(let size=2;size<=n;size*=2){const ang=(inverse?2:-2)*Math.PI/size,wr=Math.cos(ang),wi=Math.sin(ang),half=size>>1;
 for(let i=0;i<n;i+=size){let r=1,m=0;for(let j=i;j<i+half;j++){const k=j+half,x=re[k]*r-im[k]*m,y=re[k]*m+im[k]*r;re[k]=re[j]-x;im[k]=im[j]-y;re[j]+=x;im[j]+=y;const t=r*wr-m*wi;m=r*wi+m*wr;r=t}}}
 if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n}
}
const nextPow2=n=>2**Math.ceil(Math.log2(n));
function spectrum(samples,n){const r=new Float64Array(n),i=new Float64Array(n);r.set(samples.subarray(0,n));fft(r,i);return [r,i]}
function markerPair(record,fs){
 const step=Math.max(1,Math.round(fs/6000)),rate=fs/step,ds=new Float32Array(Math.floor(record.length/step));for(let i=0;i<ds.length;i++){let s=0;for(let j=0;j<step;j++)s+=record[i*step+j];ds[i]=s/step}
 const m=marker(rate),n=nextPow2(ds.length+m.length),[r,i]=spectrum(ds,n),[a,b]=spectrum(m,n);
 for(let k=0;k<n;k++){const re=r[k]*a[k]+i[k]*b[k],im=i[k]*a[k]-r[k]*b[k];r[k]=re;i[k]=im}fft(r,i,true);
 let energy=0,me=0;for(const x of m)me+=x*x;for(let j=0;j<m.length;j++)energy+=ds[j]*ds[j];
 const score=new Float32Array(ds.length-m.length);for(let j=0;j<score.length;j++){score[j]=clamp(Math.abs(r[j])/Math.sqrt(Math.max(1e-20,energy*me)),0,1);energy+=ds[j+m.length]**2-ds[j]**2}
 const delta=Math.round((lastMarker-SIGNAL.first)*rate),slop=Math.round(rate*.08),peaks=[];
 for(let j=1;j<score.length-delta+slop;j++)if(score[j]>.18&&score[j]>=score[j-1]&&score[j]>=score[j+1])peaks.push(j);
 peaks.sort((a,b)=>score[b]-score[a]);let best=null;
 for(const j of peaks.slice(0,40)){let kbest=-1;for(let k=Math.max(j+1,j+delta-slop);k<Math.min(score.length,j+delta+slop);k++)if(kbest<0||score[k]>score[kbest])kbest=k;
 if(kbest<0||score[kbest]<.18)continue;const value=Math.min(score[j],score[kbest]);if(!best||value>best.score)best={a:j*step,b:kbest*step,score:value}}
 if(!best)throw Error('No se reconocieron las dos marcas del barrido. Reproduce el WAV completo y sin otras fuentes.');
 const scale=(best.b-best.a)/((lastMarker-SIGNAL.first)*fs);if(Math.abs(scale-1)>.004)throw Error('Las marcas no tienen la separación esperada. Repite sin modificar la velocidad del WAV.');
 return {...best,scale};
}
export function bandBins(fs,n){
 const ratio=2**(1/24);return BANDS.map(f=>[Math.max(1,Math.ceil(f/ratio*n/fs)),Math.min(n/2,Math.ceil(f*ratio*n/fs)),f*ratio<=fs/2]);
}
export function noiseBands(fftDb,fs,n,bins=bandBins(fs,n)){
 return BANDS.map((f,i)=>{const [lo,hi,ok]=bins[i];let p=0;if(ok)for(let k=lo;k<hi;k++)p+=power(Math.max(-160,fftDb[k]));return [f,ok&&hi>lo?db(p):null,null]});
}
export function rt60(ir,fs){
 // Schroeder decay, broad band, fit -5 to -25 dB with noise-floor check.
 const block=Math.max(1,Math.round(fs*.01)),e=[];for(let j=0;j+block<=ir.length;j+=block){let p=0;for(let k=j;k<j+block;k++)p+=ir[k]**2;e.push(p)}
 if(e.length<40)return null;const tail=e.slice(-Math.max(10,Math.floor(e.length*.15))),floor=tail.reduce((s,v)=>s+v,0)/tail.length;
 if(!(Math.max(...e)>floor*1000))return null;
 let decay=[],sum=0;for(let j=e.length-1;j>=0;j--){sum+=Math.max(0,e[j]-floor);decay[j]=sum}if(!decay[0])return null;
 const norm=decay.map(v=>db(v/decay[0])),pts=[];for(let j=0;j<norm.length;j++)if(norm[j]<=-5&&norm[j]>=-25&&e[j]>floor*2)pts.push([j*block/fs,norm[j]]);
 if(pts.length<8||pts[0][1]<-8||pts.at(-1)[1]>-22)return null;const mx=pts.reduce((s,p)=>s+p[0],0)/pts.length,my=pts.reduce((s,p)=>s+p[1],0)/pts.length;
 let xx=0,xy=0,yy=0;for(const [x,y] of pts){xx+=(x-mx)**2;xy+=(x-mx)*(y-my);yy+=(y-my)**2}
 const slope=xy/xx,r2=xy**2/(xx*yy);if(slope>=0||r2<.9)return null;const t=-60/slope;return t>=.08&&t<=8?{seconds:t,r2}:null;
}
export function analyzeSweep(record,fs,cal=[]){
 if(record.length<fs*signalDuration*.9)throw Error('Captura demasiado corta.');
 let max=0;for(const x of record)max=Math.max(max,Math.abs(x));if(max>=.98)throw Error('Saturación digital. Baja el nivel y repite.');
 const pair=markerPair(record,fs),pre=.08,start=pair.a+(SIGNAL.marker+SIGNAL.gap-pre)*fs*pair.scale,L=Math.round((pre+SIGNAL.sweep+2.15)*fs);
 if(start<0||start+(L-1)*pair.scale>=record.length||pair.a<fs*.25)throw Error('Falta el silencio previo o la cola del barrido.');
 const y=new Float32Array(L);for(let j=0;j<L;j++){const k=start+j*pair.scale,i=Math.floor(k),f=k-i;y[j]=record[i]*(1-f)+record[i+1]*f}
 const quiet=record.slice(Math.max(0,pair.a-Math.round(.4*fs)),pair.a-Math.round(.04*fs));if(quiet.length<fs*.15)throw Error('Falta el silencio previo.');
 const n=nextPow2(L+Math.round(.15*fs)),[yr,yi]=spectrum(y,n),[xr,xi]=spectrum(sweep(fs),n),[nr,ni]=spectrum(quiet,n);
 const bins=bandBins(fs,n),mag=new Float64Array(n/2),signal=new Float64Array(n/2),noise=new Float64Array(n/2),hr=new Float64Array(n),hi=new Float64Array(n);
 let maxX=0;for(let k=1;k<n/2;k++)maxX=Math.max(maxX,xr[k]**2+xi[k]**2);
 for(let k=1;k<n/2;k++){const f=k*fs/n,xp=xr[k]**2+xi[k]**2,yp=yr[k]**2+yi[k]**2,d=xp+maxX*1e-8;
 const re=(yr[k]*xr[k]+yi[k]*xi[k])/d,im=(yi[k]*xr[k]-yr[k]*xi[k])/d;mag[k]=re*re+im*im;signal[k]=yp;noise[k]=(nr[k]**2+ni[k]**2)*L/quiet.length;
 const w=clamp((f-25)/15,0,1)*clamp((Math.min(SIGNAL.high,fs*.43)-f)/1500,0,1);
 hr[k]=hr[n-k]=re*w;hi[k]=im*w;hi[n-k]=-im*w;}
 const rows=BANDS.map((f,i)=>{const [lo,h,ok]=bins[i];if(!ok||h<=lo||f<45||f>Math.min(16000,fs*.39))return [f,null,null];let m=0,s=0,q=0;for(let k=lo;k<h;k++){m+=mag[k];s+=signal[k];q+=noise[k]}const snr=clamp(db(s/Math.max(q,1e-20)), -60,80);return [f,db(m/(h-lo))+interp(cal,f),snr]});
 if(normalize(rows).length===0)throw Error('Señal insuficiente sobre el fondo. Sube moderadamente el nivel o reduce el ruido.');
 fft(hr,hi,true);let peak=0,peakIndex=0;for(let k=0;k<Math.min(n,fs*.45);k++)if(Math.abs(hr[k])>peak){peak=Math.abs(hr[k]);peakIndex=k}
 if(peak<1e-9)throw Error('No se obtuvo una respuesta al impulso.');
 const tail=hr.slice(peakIndex,Math.min(n,peakIndex+Math.round(fs*1.9))),rt=rt60(tail,fs);
 const impulse=[];for(let k=-Math.round(fs*.01);k<fs*.35;k+=Math.max(1,Math.round(fs*.001))){const p=peakIndex+k;if(p<0)continue;let a=0;for(let j=p;j<Math.min(n,p+Math.round(fs*.001));j++)if(Math.abs(hr[j])>Math.abs(a))a=hr[j];impulse.push([1000*k/fs,a/peak])}
 // Phase relative to the dominant impulse, not a common reference between loudspeakers.
 const phase=[];const irWindow=new Float64Array(n),ii=new Float64Array(n);for(let k=-Math.round(fs*.006);k<fs*.075;k++){const p=peakIndex+k;if(p>=0&&p<n){const j=(k+n)%n;irWindow[j]=hr[p]*clamp((fs*.075-k)/(fs*.015),0,1)}}fft(irWindow,ii);
 for(const [f,v,q] of rows){const k=Math.round(f*n/fs);phase.push([f,Number.isFinite(v)&&q>=15?Math.atan2(ii[k],irWindow[k])*180/Math.PI:null])}
 return {rows,impulse,phase,rt,markerScore:pair.score,clockPpm:(pair.scale-1)*1e6,peakDb:20*Math.log10(max),method:'sweep'};
}
