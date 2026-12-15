'use strict';
// The signaling broker only forwards authenticated, encrypted SDP envelopes.
// Camera frames use a reliable, ordered WebRTC data channel, never the broker.
(function(){
  const broker='wss://0.peerjs.com/peerjs';
  const limit=12*1024*1024;
  const enc=new TextEncoder(),dec=new TextDecoder();
  const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
  const random=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
  const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
  const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  function normalize(code){
    const value=code.trim().replace(/[\s-]/g,'').toLowerCase();
    if(!/^[0-9a-f]{32}$/.test(value))throw Error('Enter the 32-character relay pairing code from your PC.');
    return value;
  }
  async function identity(code){
    const secret=normalize(code);
    const hash=await crypto.subtle.digest('SHA-256',enc.encode('tws-rtc-id:'+secret));
    const keyBytes=await crypto.subtle.digest('SHA-256',enc.encode('tws-rtc-key:'+secret));
    return {id:'tws-'+hex(hash).slice(0,40),key:await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['encrypt','decrypt'])};
  }
  async function seal(key,type,src,dst,value){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(type+':'+src+':'+dst)},key,enc.encode(JSON.stringify(value)));
    return {iv:b64(iv),data:b64(bytes)};
  }
  async function unseal(key,type,src,dst,value){
    if(typeof value?.data!=='string'||value.data.length>60000)throw Error('Invalid relay signaling message.');
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(value.iv),additionalData:enc.encode(type+':'+src+':'+dst)},key,un64(value.data));
    return JSON.parse(dec.decode(bytes));
  }
  function gather(pc){
    return new Promise(resolve=>{
      if(pc.iceGatheringState==='complete'){resolve();return;}
      const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);resolve();};
      const check=()=>{if(pc.iceGatheringState==='complete')done();};
      const timer=setTimeout(done,3500);
      pc.addEventListener('icegatheringstatechange',check);
    });
  }
  class Relay {
    constructor(code,options={}){
      this.code=normalize(code);this.broker=options.broker||broker;this.current=null;
    }
    close(reason='WebRTC relay disconnected. Retry to reconnect.'){
      const c=this.current;this.current=null;if(!c)return;
      c.closed=true;clearInterval(c.heartbeat);clearTimeout(c.deadline);
      c.onConnect?.(Error(reason));c.onFrame?.(Error(reason));
      if(c.ws)c.ws.close();if(c.pc)c.pc.close();
    }
    async connect(signal){
      if(this.current?.channel.readyState==='open')return this.current;
      this.close();
      if(!globalThis.RTCPeerConnection||!globalThis.crypto?.subtle)throw Error('WebRTC relay requires the secure Tomb World web app.');
      const auth=await identity(this.code);
      if(signal?.aborted)throw Error('Camera capture cancelled.');
      const client='tws-client-'+random(),session=random();
      const pc=new RTCPeerConnection({iceServers:[]});
      const channel=pc.createDataChannel('tws-camera',{ordered:true});channel.binaryType='arraybuffer';
      const c={pc,channel,closed:false};this.current=c;
      const discard=msg=>{if(this.current===c)this.close(msg);};
      try{
        await new Promise((resolve,reject)=>{
          let settled=false;
          const done=error=>{
            if(settled)return;settled=true;clearTimeout(c.deadline);signal?.removeEventListener('abort',abort);
            c.onConnect=null;if(error)reject(error);else resolve();
          };
          const abort=()=>discard('Camera capture cancelled.');
          c.onConnect=done;
          c.deadline=setTimeout(()=>discard('WebRTC connection timed out. Check the PC relay, pairing code and private Wi-Fi firewall.'),12000);
          signal?.addEventListener('abort',abort,{once:true});
          channel.onopen=()=>{clearInterval(c.heartbeat);c.signalingDone=true;c.ws?.close();done();};
          channel.onclose=()=>discard('WebRTC channel closed. Retry to reconnect.');
          channel.onerror=()=>discard('WebRTC data channel failed.');
          pc.onconnectionstatechange=()=>{if(['failed','closed'].includes(pc.connectionState))discard('WebRTC connection failed. Check the same Wi-Fi and Windows firewall.');};
          const ws=c.ws=new WebSocket(this.broker+'?key=peerjs&id='+client+'&token='+random()+'&version=1.5.5');
          ws.onerror=()=>{if(!c.signalingDone)discard('Unable to reach the WebRTC signaling service. Check internet access.');};
          ws.onclose=()=>{if(!c.signalingDone)discard('WebRTC signaling service disconnected. Retry.');};
          ws.onmessage=async event=>{
            if(c.closed)return;
            try{
              const m=JSON.parse(event.data);
              if(m.type==='OPEN'&&!c.offered){
                c.offered=true;
                c.heartbeat=setInterval(()=>{if(ws.readyState===1)ws.send(JSON.stringify({type:'HEARTBEAT'}));},5000);
                await pc.setLocalDescription(await pc.createOffer());await gather(pc);
                const box=await seal(auth.key,'OFFER',client,auth.id,{session,time:Date.now(),sdp:pc.localDescription.sdp});
                if(!c.closed)ws.send(JSON.stringify({type:'OFFER',dst:auth.id,payload:{connectionId:session,type:'data',box}}));
              }else if(m.type==='ANSWER'&&m.src===auth.id&&!c.answered&&m.payload?.connectionId===session){
                const answer=await unseal(auth.key,'ANSWER',auth.id,client,m.payload.box);
                if(answer.session!==session||typeof answer.sdp!=='string')throw Error('Unexpected relay answer.');
                c.answered=true;await pc.setRemoteDescription({type:'answer',sdp:answer.sdp});
              }else if(m.type==='EXPIRE')discard('PC relay not found. Check that it is running and the pairing code is correct.');
              else if(['ERROR','ID-TAKEN','INVALID-KEY'].includes(m.type))discard('WebRTC signaling service rejected the connection.');
            }catch(e){discard('WebRTC setup failed: '+e.message);}
          };
          if(signal?.aborted)abort();
        });
        return c;
      }catch(e){discard(e.message);throw e;}
    }
    async frame(signal){
      if(signal?.aborted)throw Error('Camera capture cancelled.');
      const c=await this.connect(signal);
      if(c.onFrame)throw Error('Another relay capture is in progress.');
      return new Promise((resolve,reject)=>{
        const id=random();let remaining=null,chunks=[];
        const finish=(error,blob)=>{
          clearTimeout(timer);signal?.removeEventListener('abort',abort);
          c.onFrame=null;c.channel.onmessage=null;
          if(error)reject(error);else resolve(blob);
        };
        const fail=message=>{if(this.current===c)this.close(message);else finish(Error(message));};
        const abort=()=>fail('Camera capture cancelled.');
        const timer=setTimeout(()=>fail('WebRTC snapshot timed out. Check the camera and relay log.'),10000);
        c.onFrame=finish;signal?.addEventListener('abort',abort,{once:true});
        c.channel.onmessage=event=>{
          try{
            if(typeof event.data==='string'){
              const m=JSON.parse(event.data);
              if(m.id!==id)throw Error('Unexpected relay response.');
              if(m.type==='error'){finish(Error('PC relay: '+String(m.message).slice(0,300)));return;}
              if(m.type!=='frame'||remaining!==null||!Number.isSafeInteger(m.size)||m.size<4||m.size>limit)throw Error('Invalid relay frame size.');
              remaining=m.size;return;
            }
            if(remaining===null||!(event.data instanceof ArrayBuffer)||!event.data.byteLength||event.data.byteLength>remaining)throw Error('Invalid relay image chunk.');
            chunks.push(event.data);remaining-=event.data.byteLength;
            if(remaining===0){
              const blob=new Blob(chunks,{type:'image/jpeg'});
              finish(null,blob);
            }
          }catch(e){fail(e.message);}
        };
        try{if(signal?.aborted)abort();else c.channel.send(JSON.stringify({type:'frame',id}));}catch(e){fail(e.message);}
      });
    }
  }
  if(typeof window!=='undefined')window.TombWorldWebRTC={Relay,normalize};
  if(typeof module!=='undefined')module.exports={Relay,normalize,identity,seal,unseal};
})();
