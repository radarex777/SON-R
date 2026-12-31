// SON-R Live Feedback: narrowband spectral tracking. No audio output or microphone control.
// Deterministic DSP shared by the real AudioWorklet and automated tests.
export const FFT_SIZE = 8192;
export const HOP_SIZE = 4096;
export const MIN_HZ = 80;
export const MAX_HZ = 12000;
export const PROFILES = Object.freeze({
  fast:     {prominence: 12, watch: .15, suspect: .40, growth: 5, minPeak: -70},
  balanced: {prominence: 15, watch: .22, suspect: .55, growth: 6, minPeak: -67},
  strict:   {prominence: 19, watch: .35, suspect: .85, growth: 8, minPeak: -62}
});
const logAmplitude = x => 20 * Math.log10(Math.max(1e-8, x));
const bound = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

class FFT {
  constructor(n) {
    this.n=n;
    this.re=new Float64Array(n); this.im=new Float64Array(n);
    this.reverse=new Uint16Array(n); this.window=new Float64Array(n);
    this.cos=new Float64Array(n/2); this.sin=new Float64Array(n/2);
    let sum=0;
    for(let i=0,j=0;i<n;i++){
      this.reverse[i]=j;
      let bit=n>>1;
      while(bit && (j&bit)){j^=bit;bit>>=1}
      j^=bit;
      this.window[i]=.5-.5*Math.cos(2*Math.PI*i/(n-1));
      sum+=this.window[i];
    }
    this.scale=2/sum; // peak-amplitude dBFS, not SPL
    for(let k=0;k<n/2;k++){const a=-2*Math.PI*k/n;this.cos[k]=Math.cos(a);this.sin[k]=Math.sin(a)}
    this.db=new Float32Array(n/2);
  }
  analyze(ring, head) {
    const n=this.n,re=this.re,im=this.im,rev=this.reverse,window=this.window;
    let sum=0,peak=0;
    for(let i=0;i<n;i++){
      const v=ring[(head+i)&(n-1)];
      sum+=v*v;peak=Math.max(peak,Math.abs(v));
      re[rev[i]]=v*window[i];im[rev[i]]=0;
    }
    for(let len=2;len<=n;len<<=1){
      const half=len>>1, stride=n/len;
      for(let base=0;base<n;base+=len){
        for(let k=0;k<half;k++){
          const a=base+k,b=a+half,t=k*stride,c=this.cos[t],s=this.sin[t];
          const r=re[b]*c-im[b]*s, i=re[b]*s+im[b]*c;
          re[b]=re[a]-r;im[b]=im[a]-i;re[a]+=r;im[a]+=i;
        }
      }
    }
    for(let k=0;k<n/2;k++)this.db[k]=logAmplitude(Math.sqrt(re[k]*re[k]+im[k]*im[k])*this.scale);
    return {db:this.db,rms:logAmplitude(Math.sqrt(sum/n)),clipping:peak>=.98};
  }
}

// Uses local spectral contrast, tone width, persistence, stationary frequency
// and level growth. Harmonic relationships reduce confidence; no single channel
// detector can prove acoustic feedback or distinguish every sustained instrument.
export class LiveFeedbackDetector {
  constructor(rate,profile='balanced'){
    this.rate=rate;
    this.binHz=rate/FFT_SIZE;
    this.hopSeconds=HOP_SIZE/rate;
    this.fft=new FFT(FFT_SIZE);
    this.ring=new Float32Array(FFT_SIZE);
    this.profile=PROFILES[profile]?profile:'balanced';
    this.reset();
  }
  reset(){
    this.head=0;this.filled=0;this.since=0;this.frames=0;
    this.tracks=[];this.nextId=1;this.ring.fill(0);
  }
  setProfile(name){
    if(PROFILES[name] && this.profile!==name){this.profile=name;this.reset()}
  }
  // Feed sample blocks of any length; callback receives a result every hop.
  push(input,onFrame){
    for(let i=0;i<input.length;i++){
      this.ring[this.head]=Number.isFinite(input[i])?input[i]:0;
      this.head=(this.head+1)&(FFT_SIZE-1);
      if(this.filled<FFT_SIZE)this.filled++;
      this.since++;
      if(this.filled===FFT_SIZE && this.since>=HOP_SIZE){
        this.since=0;onFrame(this.analyzeFrame());
      }
    }
  }
  tolerance(f){return Math.max(this.binHz*1.35,Math.min(16,f*.002))}
  findPeaks(data,rms){
    const p=PROFILES[this.profile], hz=this.binHz, peaks=[];
    const lo=Math.max(4,Math.ceil(MIN_HZ/hz)),hi=Math.min(data.length-14,Math.floor(MAX_HZ/hz));
    for(let i=lo;i<=hi;i++){
      const mid=data[i];
      if(mid<p.minPeak || mid<rms-28 || mid<=data[i-1] || mid<data[i+1])continue;
      if(mid-Math.max(data[i-3],data[i+3])<9)continue;
      const neighbors=[];for(const k of [4,5,7,9,12]){if(i-k>0)neighbors.push(data[i-k]);neighbors.push(data[i+k])}neighbors.sort((a,b)=>a-b);
      const n=neighbors.length, median=(neighbors[Math.floor((n-1)/2)]+neighbors[Math.floor(n/2)])/2;
      const prominence=mid-median;
      if(prominence<p.prominence)continue;
      // Three-point log-magnitude interpolation makes the marker more accurate
      // than selecting the largest FFT bin; accuracy is not a guarantee.
      const l=data[i-1],r=data[i+1],den=l-2*mid+r;
      const delta=den?bound(.5*(l-r)/den,-.5,.5):0;
      const freq=(i+delta)*hz,level=mid-.25*(l-r)*delta;
      if(freq<MIN_HZ||freq>MAX_HZ)continue;
      peaks.push({freq,level,prominence,harmonic:false});
    }
    peaks.sort((a,b)=>b.level-a.level);
    const strong=peaks.slice(0,24);
    for(const a of strong){
      a.harmonic=strong.some(b=>{
        if(a===b||b.level<a.level-22)return false;
        const low=Math.min(a.freq,b.freq),high=Math.max(a.freq,b.freq);
        const h=Math.round(high/low);
        return h>=2 && h<=4 && Math.abs(high-h*low)<=Math.max(hz*1.15,high*.002);
      });
    }
    return strong;
  }
  analyzeFrame(){
    this.frames++;
    const frame=this.fft.analyze(this.ring,this.head),p=PROFILES[this.profile],dt=this.hopSeconds;
    const base={rms:frame.rms,clipping:frame.clipping,binHz:this.binHz,candidates:[]};
    if(frame.clipping||frame.rms<-77){this.tracks=[];return base}
    const peaks=this.findPeaks(frame.db,frame.rms);
    const remaining=new Set(this.tracks);
    const updated=[];
    // Track by both smoothed position and initial center to reject wandering notes.
    for(const peak of peaks){
      let best=null,bestDistance=Infinity;
      for(const t of remaining){
        const d=Math.abs(t.freq-peak.freq),tol=this.tolerance(t.freq);
        if(d<=tol && Math.abs(t.anchor-peak.freq)<=tol*1.5 && d<bestDistance){best=t;bestDistance=d}
      }
      if(best)remaining.delete(best);
      const t=best||{id:this.nextId++,anchor:peak.freq,freq:peak.freq,seconds:0,misses:0,levels:[],harmonicCount:0,count:0};
      if(t.misses){t.seconds=0;t.levels=[];t.harmonicCount=0;t.count=0;t.anchor=peak.freq}
      t.freq=.55*t.freq+.45*peak.freq;
      t.seconds+=dt;t.misses=0;t.count++;
      t.harmonicCount+=peak.harmonic?1:0;
      t.prominence=peak.prominence;t.level=peak.level;
      t.levels.push(peak.level);if(t.levels.length>Math.ceil(1/dt))t.levels.shift();
      updated.push(t);
    }
    for(const t of remaining){if(++t.misses<3)updated.push(t)}
    this.tracks=updated.slice(0,48);
    for(const t of this.tracks){
      if(t.misses || t.seconds<p.watch)continue;
      const harmonic=t.harmonicCount/t.count>=.55;
      const first=t.levels.slice(0,Math.max(1,Math.floor(t.levels.length/3)));
      const last=t.levels.slice(-Math.max(1,Math.floor(t.levels.length/3)));
      const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
      const growth=t.seconds>=.22?avg(last)-avg(first):0;
      let severity=1;
      if(t.seconds>=p.suspect*(harmonic?1.85:1) && t.prominence>=p.prominence+(harmonic?7:0))severity=2;
      if(!harmonic && t.seconds>=Math.max(.30,p.watch) && t.prominence>=p.prominence+2 && growth>=p.growth)severity=3;
      base.candidates.push({
        id:t.id,freq:t.freq,level:t.level,prominence:t.prominence,seconds:t.seconds,growth,harmonic,severity
      });
    }
    base.candidates.sort((a,b)=>b.severity-a.severity || Number(a.harmonic)-Number(b.harmonic) || (b.prominence+.25*b.level)-(a.prominence+.25*a.level));
    base.candidates=base.candidates.slice(0,4);
    return base;
  }
}
