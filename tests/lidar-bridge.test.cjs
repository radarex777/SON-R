const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const path=require('node:path');
const src=readFileSync(path.join(__dirname,'../app.js'),'utf8');
const start=src.indexOf('const delayIds='),end=src.indexOf("$('start').onclick=start;",start);
assert.ok(start>=0 && end>start);
const fragment=src.slice(start,end);

function harness(native, initiallyRunning=false) {
  const ids={distMain:20,distFill:0,tempC:25,extraDelay:0,latMain:0,latFill:0,delayMs:'',delayTarget:'',delayDetail:'',lidarMeasure:'',lidarStatus:''};
  const nodes=Object.fromEntries(Object.entries(ids).map(([id,value])=>[id,{
    value,validity:{valid:true},textContent:'',disabled:id==='lidarMeasure',listeners:{},
    get valueAsNumber(){return Number(this.value)},
    addEventListener(name,fn){this.listeners[name]=fn}
  }]));
  const messages=[];
  let stopped=false;
  const window={};
  if(native!==undefined){
    window.sonrNative={lidar:native};
    window.webkit={messageHandlers:{sonrLidar:{postMessage(v){messages.push(v)}}}};
  }
  const env={window,$:id=>nodes[id],running:initiallyRunning,starting:false,
    stop:async ()=>{stopped=true}};
  vm.runInNewContext(fragment,env);
  return {window,nodes,messages,stopped:()=>stopped};
}
(async()=>{
  const h=harness(true,true);
  assert.equal(h.nodes.lidarMeasure.disabled,false);
  await h.nodes.lidarMeasure.listeners.click();
  assert.equal(h.stopped(),true);
  assert.deepEqual(h.messages,['measure']);
  assert.equal(h.nodes.lidarMeasure.disabled,true);
  h.window.sonrNativeLidarResult({main:4,fill:2});
  assert.equal(h.nodes.distMain.value,'4.00');assert.equal(h.nodes.distFill.value,'2.00');
  assert.equal(h.nodes.delayMs.textContent,'5.77 ms');assert.match(h.nodes.delayTarget.textContent,/refuerzo/);
  assert.equal(h.nodes.lidarMeasure.disabled,false);
  for(const invalid of [null,{main:6,fill:1},{main:2,fill:NaN},{main:'4',fill:2},{main:0.01,fill:2}]){
    h.window.sonrNativeLidarResult(invalid);
    assert.equal(h.nodes.distMain.value,'4.00');assert.equal(h.nodes.distFill.value,'2.00');
  }
  h.window.sonrNativeLidarStatus('Medición cancelada');
  assert.equal(h.nodes.lidarStatus.textContent,'Medición cancelada');
  h.window.sonrNativeLidarResult({main:2,fill:4});
  assert.match(h.nodes.delayTarget.textContent,/principal requiere/);
  h.nodes.tempC.value=20;h.nodes.latMain.value=2;h.nodes.distMain.value=4;
  h.nodes.distMain.listeners.input();
  assert.equal(h.nodes.delayMs.textContent,'2.00 ms');
  for(const native of [undefined,false]){
    const w=harness(native);
    assert.equal(w.nodes.lidarMeasure.disabled,true);
    assert.equal(w.nodes.delayMs.textContent,'57.73 ms');
    await w.nodes.lidarMeasure.listeners.click();
    assert.deepEqual(w.messages,[]);
    w.window.sonrNativeLidarResult({main:4,fill:2});
    assert.equal(w.nodes.distMain.value,20);
    w.nodes.distMain.value=4;w.nodes.distFill.value=2;
    w.nodes.distFill.listeners.input();
    assert.equal(w.nodes.delayMs.textContent,'5.77 ms');
  }
  console.log('LiDAR bridge / manual fallback / delay calculator: OK');
})().catch(err=>{console.error(err);process.exitCode=1});
