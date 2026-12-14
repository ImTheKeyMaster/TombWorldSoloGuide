'use strict';
// Shared by both Experimental recon interfaces. No camera credentials are stored.
(function(){
  const key='tomb-world-camera-feed';
  const bridge='./api/camera/frame';
  const iZiggiSnapshot='http://10.10.10.1:8080/?action=snapshot&n=21';
  let source='';
  try{const saved=localStorage.getItem(key);if(saved)source=directURL(saved);}catch{}
  function directURL(value){
    const url=new URL(value);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)
      throw Error('Enter an HTTP(S) image or MJPEG URL without credentials or a fragment.');
    // The verified iZiggi administration pages are not image feeds.
    if(url.origin==='http://10.10.10.1'&&((url.pathname==='/'&&!url.search)||(url.pathname==='/index.cgi'&&url.search==='?video_setting')))return iZiggiSnapshot;
    return url.href;
  }
  function setSource(value){
    source=value.trim()?directURL(value.trim()):'';
    try{if(source)localStorage.setItem(key,source);else localStorage.removeItem(key);}catch{}
  }
  async function streamImage(response){
    if(!response.body)throw Error('MJPEG streaming is not supported by this browser.');
    const reader=response.body.getReader(),bytes=[];let previous=-1,started=false,total=0;
    try{
      while(total<12*1024*1024){
        const {done,value}=await reader.read();
        if(done)break;
        total+=value.length;
        for(const byte of value){
          if(!started&&previous===255&&byte===216){started=true;bytes.push(255,216);}
          else if(started){
            bytes.push(byte);
            if(previous===255&&byte===217)return new Blob([new Uint8Array(bytes)],{type:'image/jpeg'});
          }
          previous=byte;
        }
      }
      throw Error('No complete JPEG in camera stream.');
    }finally{void reader.cancel().catch(()=>{});}
  }
  async function frame(signal,maxSize=1200){
    const direct=Boolean(source);
    let response;
    try{response=await fetch(source||bridge,{cache:'no-store',signal,mode:'cors',credentials:direct?'omit':'same-origin'});}
    catch(e){
      if(signal?.aborted)throw e;
      throw Error(direct?'Direct feed blocked or unreachable. If the snapshot works in Safari, the hosted app may be blocked by HTTP or cross-origin security restrictions. Use the local Camera Bridge if direct access fails.':'Camera Bridge unavailable. Configure a direct feed or open the local bridge.');
    }
    if(!response.ok)throw Error(!direct&&response.status===404?'Camera Bridge is not running at this app address. Try the iZiggi snapshot or open the app through a local Camera Bridge.':'Camera returned HTTP '+response.status+'. Check the feed URL and authentication.');
    const type=response.headers.get('content-type')||'';
    const blob=/^multipart\/x-mixed-replace/i.test(type)?await streamImage(response):/^image\/(jpeg|jpg|png|webp|bmp)(;|$)/i.test(type)?await response.blob():null;
    if(!blob)throw Error('Not an image feed. Use the JPEG or MJPEG URL, not the camera settings page.');
    const url=URL.createObjectURL(blob);
    try{
      const im=new Image();
      await new Promise((resolve,reject)=>{im.onload=resolve;im.onerror=()=>reject(Error('Camera image could not be decoded.'));im.src=url;});
      const factor=Math.min(1,maxSize/Math.max(im.naturalWidth,im.naturalHeight));
      const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(im.naturalWidth*factor));canvas.height=Math.max(1,Math.round(im.naturalHeight*factor));
      canvas.getContext('2d').drawImage(im,0,0,canvas.width,canvas.height);
      return canvas;
    }finally{URL.revokeObjectURL(url);}
  }
  function settings(host,apply){
    const details=document.createElement('details');details.className='rt-camera-settings';
    details.innerHTML='<summary>Camera Connection</summary><p>Join iZiggi Wi-Fi or its local network. <a href="http://10.10.10.1/" target="_blank" rel="noopener noreferrer">Camera settings</a> · <a href="http://10.10.10.1:8080/?action=snapshot&amp;n=21" target="_blank" rel="noopener noreferrer">Test iZiggi snapshot</a></p><label>Direct wireless feed URL<input type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"></label><button type="button" class="btn secondary">Connect Directly</button><p role="status" aria-live="polite" class="rt-camera-config-status"></p><button type="button" class="btn ghost">Use Camera Bridge</button><a href="Assets/camera-corner-markers.svg" target="_blank" rel="noopener noreferrer">Print AprilTag corner markers</a>';
    const input=details.querySelector('input'),[direct,bridgeButton]=details.querySelectorAll('button'),status=details.querySelector('[role=status]');
    input.value=source||iZiggiSnapshot;
    details.reportCamera=(message,state='idle')=>{
      status.textContent=message;
      status.dataset.state=state;
      direct.disabled=state==='busy'&&Boolean(source);
      bridgeButton.disabled=state==='busy'&&!source;
      direct.textContent=state==='busy'&&source?'Connecting…':'Connect Directly';
      if(state==='error')details.open=true;
    };
    details.reportCamera(source?'Direct camera configured.':'Connect directly using the iZiggi snapshot URL, or choose the local Camera Bridge.');
    if(!source&&location.protocol==='https:')details.open=true;
    function connect(value){
      try{
        setSource(value);
        input.value=source||iZiggiSnapshot;
        details.open=true;
        details.reportCamera(source?'Connecting to camera…':'Connecting to Camera Bridge…','busy');
        apply();
      }catch(e){details.reportCamera(e.message,'error');}
    }
    direct.onclick=()=>{if(!input.value.trim()){details.reportCamera('Enter the camera image feed URL.','error');return;}connect(input.value);};
    bridgeButton.onclick=()=>connect('');
    host.append(details);
    return details;
  }
  const api={frame,settings,setSource,directURL,streamImage,getSource:()=>source};
  if(typeof window!=='undefined')window.TombWorldCamera=api;
  if(typeof module!=='undefined')module.exports=api;
})();
