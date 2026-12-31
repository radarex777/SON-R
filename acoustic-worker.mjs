import {analyzeSweep} from './acoustic-core.mjs';
self.onmessage=({data})=>{try{const result=analyzeSweep(new Float32Array(data.samples),data.fs,data.cal);self.postMessage({result})}catch(e){self.postMessage({error:e.message||String(e)})}};
