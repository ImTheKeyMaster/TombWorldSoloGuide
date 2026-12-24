'use strict';
// Shared by both Experimental recon interfaces. The relay pairing is stored locally.
(function(){
  const key='tomb-world-camera-feed';
  const bridge='./api/camera/frame';
  const iZiggiSnapshot='http://10.10.10.1:8080/?action=snapshot&n=21';
  const nativeMode=typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('camera')==='scriptable';
  const pending=new Map();
  const sessionId=Date.now().toString(36)+Math.random().toString(36).slice(2);
  let sequence=0,settingsSequence=0,source='',relayCode='',relayHostname=globalThis.TombWorldWebRTC?.defaultHostname||'JR-Mini-PC',useRelay=false,relay=null;
  const relayKey='tomb-world-webrtc-code',relayModeKey='tomb-world-webrtc-active',relayHostKey='tomb-world-webrtc-hostname';
  try{
    relayCode=localStorage.getItem(relayKey)||'';
    const savedHost=localStorage.getItem(relayHostKey);
    relayHostname=savedHost||relayHostname;
    useRelay=Boolean(relayCode&&localStorage.getItem(relayModeKey)==='1');
    if(relayCode&&!savedHost)localStorage.setItem(relayHostKey,relayHostname);
  }catch{}
  function stopRelay(){relay?.close();relay=null;}
  function setRelay(value,hostname){
    if(!window.TombWorldWebRTC)throw Error('WebRTC module unavailable. Update the app and retry.');
    const code=window.TombWorldWebRTC.normalize(value);
    const name=window.TombWorldWebRTC.normalizeHostname(hostname);
    stopRelay();
    relayCode=code;relayHostname=name;useRelay=true;
    try{localStorage.setItem(relayKey,code);localStorage.setItem(relayHostKey,name);localStorage.setItem(relayModeKey,'1');}catch{}
  }
  function relayFrame(signal){
    if(!window.TombWorldWebRTC)throw Error('WebRTC module unavailable. Update the app and retry.');
    if(!relay)relay=new window.TombWorldWebRTC.Relay(relayCode,{hostname:relayHostname});
    return relay.frame(signal);
  }
  if(typeof window!=='undefined'&&window.addEventListener){
    window.addEventListener('pagehide',stopRelay);
  }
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
    useRelay=false;stopRelay();
    try{localStorage.removeItem(relayModeKey);}catch{}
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
  function nativeFrame(signal){
    return new Promise((resolve,reject)=>{
      const id=sessionId+'-'+(++sequence);
      const finish=(error,blob)=>{
        pending.delete(id);clearTimeout(timeout);signal?.removeEventListener('abort',abort);
        if(error)reject(error);else resolve(blob);
      };
      const abort=()=>finish(Error('Camera capture cancelled.'));
      const timeout=setTimeout(()=>finish(Error('iPhone Camera Bridge did not respond. Launch the game from Scriptable and retry.')),12000);
      if(signal?.aborted){abort();return;}
      signal?.addEventListener('abort',abort,{once:true});
      pending.set(id,{finish,taken:false});
    });
  }
  function takeNativeRequest(){
    if(!nativeMode)return null;
    for(const [id,request] of pending)if(!request.taken){request.taken=true;return id;}
    return null;
  }
  function finishNativeRequest(id,base64,error){
    const request=pending.get(id);
    if(!nativeMode||!request?.taken)return false;
    try{
      if(error)throw Error('iPhone Camera Bridge: '+String(error));
      if(typeof base64!=='string'||!base64.startsWith('/9j/')||base64.length>16*1024*1024)throw Error('Invalid or oversized camera JPEG.');
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
      request.finish(null,new Blob([bytes],{type:'image/jpeg'}));
    }catch(e){request.finish(e);}
    return true;
  }
  async function fetchFrame(signal){
    const direct=Boolean(source);
    let response;
    try{response=await fetch(source||bridge,{cache:'no-store',signal,mode:'cors',credentials:direct?'omit':'same-origin'});}
    catch(e){
      if(signal?.aborted)throw e;
      throw Error(direct?'Direct feed blocked or unreachable. If the snapshot works in Safari, the hosted app may be blocked by HTTP or cross-origin security restrictions. Use the iPhone Camera Bridge (Scriptable) or local Camera Bridge if direct access fails.':'Camera Bridge unavailable. Configure a direct feed or open the local bridge.');
    }
    if(!response.ok)throw Error(!direct&&response.status===404?'Camera Bridge is not running at this app address. Try the iZiggi snapshot or open the app through a local Camera Bridge.':'Camera returned HTTP '+response.status+'. Check the feed URL and authentication.');
    const type=response.headers.get('content-type')||'';
    const blob=/^multipart\/x-mixed-replace/i.test(type)?await streamImage(response):/^image\/(jpeg|jpg|png|webp|bmp)(;|$)/i.test(type)?await response.blob():null;
    if(!blob)throw Error('Not an image feed. Use the JPEG or MJPEG URL, not the camera settings page.');
    return blob;
  }
  async function frame(signal,maxSize=1200){
    const blob=nativeMode?await nativeFrame(signal):useRelay?await relayFrame(signal):await fetchFrame(signal);
    const url=URL.createObjectURL(blob);
    try{
      const im=new Image();
      await new Promise((resolve,reject)=>{im.onload=resolve;im.onerror=()=>reject(Error('Camera image could not be decoded.'));im.src=url;});
      const factor=Math.min(1,maxSize/Math.max(im.naturalWidth,im.naturalHeight));
      const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(im.naturalWidth*factor));canvas.height=Math.max(1,Math.round(im.naturalHeight*factor));
      canvas.sourceWidth=im.naturalWidth;canvas.sourceHeight=im.naturalHeight;
      canvas.getContext('2d').drawImage(im,0,0,canvas.width,canvas.height);
      return canvas;
    }finally{URL.revokeObjectURL(url);}
  }
  function settings(host,apply){
    // The user controls this disclosure; camera status updates never expand it.
    const details=document.createElement('details');details.className='rt-camera-settings';
    if(nativeMode){
      details.innerHTML='<summary>Camera Connection</summary><p>Source: iPhone Camera Bridge (Scriptable)</p><p role="status" aria-live="polite" class="rt-camera-config-status"></p><a href="Assets/camera-corner-markers.svg" target="_blank" rel="noopener noreferrer">Print AprilTag corner markers</a>';
      const status=details.querySelector('[role=status]');
      details.reportCamera=(message,state='idle')=>{status.textContent=message;status.dataset.state=state;};
      details.reportCamera('Waiting for camera capture.');host.append(details);return details;
    }
    details.innerHTML='<summary>Camera Connection</summary><label>PC relay name<input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="63"></label><div class="rt-camera-pairing"><div class="rt-camera-pairing-heading"><label data-pair-label>Windows relay pairing code</label><button type="button" data-show-pair class="rt-camera-pair-toggle" aria-label="Show pairing code">Show</button></div><input type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Pairing code from your PC"></div><button type="button" class="btn secondary" data-relay>Connect WebRTC Relay</button><p role="status" aria-live="polite" class="rt-camera-config-status"></p><a href="https://github.com/ImTheKeyMaster/TombWorldSoloGuide/blob/main/tools/webrtc-relay/README.md" target="_blank" rel="noopener noreferrer">Windows relay setup (USB or network camera)</a> · <a href="https://github.com/ImTheKeyMaster/TombWorldSoloGuide/releases" target="_blank" rel="noopener noreferrer">Download Windows Relay</a><p>For iZiggi cameras, join the camera Wi-Fi or its local network. <a href="http://10.10.10.1/" target="_blank" rel="noopener noreferrer">Camera settings</a> · <a href="http://10.10.10.1:8080/?action=snapshot&amp;n=21" target="_blank" rel="noopener noreferrer">Test iZiggi snapshot</a></p><label>Direct wireless feed URL<input type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"></label><button type="button" class="btn secondary">Connect Directly</button><button type="button" class="btn ghost">Use Camera Bridge</button><a href="Assets/camera-corner-markers.svg" target="_blank" rel="noopener noreferrer">Print AprilTag corner markers</a> · <a href="https://github.com/ImTheKeyMaster/TombWorldSoloGuide/blob/main/docs/IPEVO_CAMERA.md#iphone-camera-bridge-scriptable" target="_blank" rel="noopener noreferrer">iPhone Camera Bridge setup</a>';
    const [hostname,pair,input]=details.querySelectorAll('input'),[showPair,relayButton,direct,bridgeButton]=details.querySelectorAll('button'),status=details.querySelector('[role=status]');
    pair.id='rt-camera-pair-'+(++settingsSequence);
    details.querySelector('[data-pair-label]').htmlFor=pair.id;
    showPair.setAttribute('aria-controls',pair.id);
    function revealPair(visible){
      pair.type=visible?'text':'password';
      showPair.textContent=visible?'Hide':'Show';
      showPair.setAttribute('aria-label',visible?'Hide pairing code':'Show pairing code');
    }
    showPair.onclick=()=>revealPair(pair.type==='password');
    details.addEventListener('toggle',()=>{if(!details.open)revealPair(false);});
    hostname.value=relayHostname;
    pair.value=relayCode;
    input.value=source||iZiggiSnapshot;
    details.reportCamera=(message,state='idle')=>{
      status.textContent=message;
      status.dataset.state=state;
      relayButton.disabled=state==='busy'&&useRelay;
      relayButton.textContent=state==='busy'&&useRelay?'Connecting…':useRelay?'Reconnect WebRTC Relay':'Connect WebRTC Relay';
      direct.disabled=state==='busy'&&!useRelay&&Boolean(source);
      bridgeButton.disabled=state==='busy'&&!useRelay&&!source;
      direct.textContent=state==='busy'&&!useRelay&&source?'Connecting…':'Connect Directly';
    };
    details.reportCamera(useRelay?relayHostname+' configured. Connecting automatically on request.':source?'Direct camera configured.':'Enter the PC relay pairing code, connect directly, or choose the local Camera Bridge.');
    function connect(value){
      try{
        setSource(value);
        input.value=source||iZiggiSnapshot;
        details.reportCamera(source?'Connecting to camera…':'Connecting to Camera Bridge…','busy');
        apply();
      }catch(e){details.reportCamera(e.message,'error');}
    }
    relayButton.onclick=()=>{
      try{
        setRelay(pair.value,hostname.value);pair.value=relayCode;hostname.value=relayHostname;
        details.reportCamera('Connecting to '+relayHostname+'…','busy');apply();
      }catch(e){details.reportCamera(e.message,'error');}
    };
    direct.onclick=()=>{if(!input.value.trim()){details.reportCamera('Enter the camera image feed URL.','error');return;}connect(input.value);};
    bridgeButton.onclick=()=>connect('');
    host.append(details);
    return details;
  }
  const api={frame,settings,setSource,directURL,streamImage,getSource:()=>source,isWebRTC:()=>useRelay&&!nativeMode,takeNativeRequest,finishNativeRequest};
  if(typeof window!=='undefined')window.TombWorldCamera=api;
  if(typeof module!=='undefined')module.exports=api;
})();
