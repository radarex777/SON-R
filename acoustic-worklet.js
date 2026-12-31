class SONRRecorder extends AudioWorkletProcessor {
 constructor(){super();this.block=new Float32Array(4096);this.i=0;this.active=false;this.id=null;this.port.onmessage=({data})=>{if(data.type==='start'){this.i=0;this.id=data.id;this.active=true}else if(data.type==='stop'&&data.id===this.id){this.active=false;this.flush();this.port.postMessage({done:true,id:this.id})}}}
 flush(){if(!this.i)return;const a=this.block.slice(0,this.i);this.port.postMessage({samples:a.buffer,id:this.id},[a.buffer]);this.i=0}
 process(inputs,outputs){for(const channel of outputs[0]||[])channel.fill(0);const x=inputs[0]?.[0];if(this.active){if(!x){this.active=false;this.port.postMessage({error:'Entrada interrumpida.',id:this.id})}else for(const v of x){this.block[this.i++]=v;if(this.i===this.block.length)this.flush()}}return true}
}
registerProcessor('sonr-recorder',SONRRecorder);
