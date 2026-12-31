import {LiveFeedbackDetector} from './feedback-core.mjs';

class SONRFeedbackProcessor extends AudioWorkletProcessor {
  constructor(options){
    super();
    this.detector=new LiveFeedbackDetector(sampleRate,options?.processorOptions?.profile);
    this.enabled=options?.processorOptions?.enabled!==false;
    this.epoch=options?.processorOptions?.epoch??0;
    this.port.onmessage=({data})=>{
      if(!data)return;
      if(data.type==='config'){
        this.epoch=data.epoch;this.enabled=!!data.enabled;
        this.detector.setProfile(data.profile);this.detector.reset();
      }
    };
  }
  process(inputs,outputs){
    // Silence explicitly. Never return microphone audio to a loudspeaker.
    for(const bus of outputs)for(const channel of bus)channel.fill(0);
    const samples=inputs[0]?.[0];
    if(this.enabled && samples?.length){
      this.detector.push(samples,frame=>this.port.postMessage({type:'frame',time:currentTime,epoch:this.epoch,...frame}));
    }
    return true;
  }
}
registerProcessor('sonr-live-feedback',SONRFeedbackProcessor);
