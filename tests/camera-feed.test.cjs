'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const {directURL,setSource,getSource,streamImage}=require('../camera-feed.js');
assert.equal(directURL('http://10.10.10.1/live.jpg'),'http://10.10.10.1/live.jpg');
assert.equal(directURL('http://10.10.10.1/'),'http://10.10.10.1:8080/?action=snapshot&n=21');
assert.equal(directURL('http://10.10.10.1/index.cgi?video_setting'),'http://10.10.10.1:8080/?action=snapshot&n=21');
for(const url of ['javascript:alert(1)','http://user:secret@10.10.10.1/image','http://10.10.10.1/#fragment','invalid'])assert.throws(()=>directURL(url));
setSource('http://10.10.10.1/stream');assert.equal(getSource(),'http://10.10.10.1/stream');setSource('');assert.equal(getSource(),'');
(async()=>{
  const response=new Response(new ReadableStream({start(c){for(const data of [[1,2,255],[216,5,255],[217,7]])c.enqueue(Uint8Array.from(data));c.close();}}));
  const jpeg=await streamImage(response);
  assert.deepEqual([...new Uint8Array(await jpeg.arrayBuffer())],[255,216,5,255,217]);
  await assert.rejects(streamImage(new Response(Uint8Array.from([255,216,3]))),/No complete JPEG/);
  // Run the same production module in a Scriptable-like page without native I/O.
  class MockImage{set src(value){this.naturalWidth=640;this.naturalHeight=480;queueMicrotask(()=>this.onload());}}
  const sandbox={window:{location:{search:'?camera=scriptable'}},URL,URLSearchParams,Blob,Uint8Array,atob,Date,Math,Map,Image:MockImage,setTimeout,clearTimeout,
    document:{createElement:()=>({getContext:()=>({drawImage(){}})})},fetch:()=>{throw Error('Unexpected browser fetch');}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../camera-feed.js'),'utf8'),sandbox);
  const native=sandbox.window.TombWorldCamera;
  const capture=native.frame();const id=native.takeNativeRequest();assert.ok(id);assert.equal(native.takeNativeRequest(),null);
  assert.equal(native.finishNativeRequest(id,'/9j/2Q==',null),true);const result=await capture;assert.equal(result.width,640);assert.equal(result.height,480);assert.equal(result.sourceWidth,640);assert.equal(result.sourceHeight,480);
  assert.equal(native.finishNativeRequest(id,'/9j/2Q==',null),false);
  const reduced=native.frame(undefined,320);native.finishNativeRequest(native.takeNativeRequest(),'/9j/2Q==',null);const small=await reduced;assert.equal(small.width,320);assert.equal(small.height,240);assert.equal(small.sourceWidth,640);assert.equal(small.sourceHeight,480);
  const failure=native.frame();const failedId=native.takeNativeRequest();native.finishNativeRequest(failedId,null,'Camera unreachable');await assert.rejects(failure,/Camera unreachable/);
  const controller=new AbortController(),aborted=native.frame(controller.signal);const abortedId=native.takeNativeRequest();controller.abort();await assert.rejects(aborted,/cancelled/);assert.equal(native.finishNativeRequest(abortedId,'/9j/2Q==',null),false);
  const invalid=native.frame();native.finishNativeRequest(native.takeNativeRequest(),'not-a-jpeg',null);await assert.rejects(invalid,/Invalid or oversized/);
  // The disclosure must remain under manual control in every camera mode.
  for(const [search,stored] of [
    ['?camera=scriptable',{}],['',{}],['',{'tomb-world-camera-feed':'http://10.10.10.1/live.jpg'}],
    ['',{'tomb-world-webrtc-code':'paired','tomb-world-webrtc-active':'1'}]
  ]){
    const status={dataset:{}},controls=Array.from({length:4},()=>({setAttribute(){}})),inputs=Array.from({length:3},()=>({}));
    const details={open:false,querySelector:selector=>selector==='[role=status]'?status:{},
      querySelectorAll:selector=>selector==='input'?inputs:controls,addEventListener(){}};
    const page={window:{location:{search}},location:{protocol:'https:'},URL,URLSearchParams,Map,Date,Math,
      document:{createElement:()=>details},localStorage:{getItem:key=>stored[key]||null,setItem(){}}};
    vm.runInNewContext(fs.readFileSync(require.resolve('../camera-feed.js'),'utf8'),page);
    const panel=page.window.TombWorldCamera.settings({append(){}},()=>{});
    assert.equal(panel.open,false,'every new disclosure starts closed');
    panel.reportCamera('Stability not confirmed','error');assert.equal(panel.open,false);
    assert.equal(status.textContent,'Stability not confirmed');
    panel.open=true;
    panel.reportCamera('Connecting','busy');panel.reportCamera('Camera unavailable','error');assert.equal(panel.open,true);
    panel.open=false;
    panel.reportCamera('Camera connected','success');panel.reportCamera('Camera unavailable','error');assert.equal(panel.open,false);
  }
  console.log('Camera Connection disclosure remains under manual control in all camera modes.');
  console.log('Scriptable request queue, JPEG delivery, errors and cancellation passed.');
  console.log('Camera URL validation and chunked MJPEG extraction passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
