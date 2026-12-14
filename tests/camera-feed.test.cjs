'use strict';
const assert=require('node:assert/strict');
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
  console.log('Camera URL validation and chunked MJPEG extraction passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
