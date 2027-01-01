'use strict';
// The signaling broker only forwards authenticated, encrypted SDP envelopes.
// Camera frames use a reliable, ordered WebRTC data channel, never the broker.
(function(){
  const broker='wss://0.peerjs.com/peerjs';
  const limit=12*1024*1024;
  const defaultHostname='JR-Mini-PC';
  function normalizeHostname(value){
    const name=typeof value==='string'?value.trim():'';
    if(!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(name))throw Error('Enter the PC relay name (letters, numbers and hyphens).');
    return name;
  }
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
  // Negotiate signaling separately. Never set this local description or
  // gather its candidates. Only the authenticated inner session carries data.
  async function signalingOffer(){
    const signaling=new RTCPeerConnection({iceServers:[]});
    try{
      signaling.createDataChannel('tws-camera');
      const {sdp}=await signaling.createOffer();
      if(/^a=candidate:/m.test(sdp))throw Error('Unexpected signaling address.');
      return sdp;
    }finally{signaling.close();}
  }
  function signalingDescription(type,box,sdp){
    return {type,sdp:sdp.trimEnd()+'\r\na=x-tws-encrypted:'+box.iv+'.'+box.data+'\r\n'};
  }
  function signalingBox(payload,type){
    const description=payload?.sdp;
    if(description?.type!==type||typeof description.sdp!=='string'||description.sdp.length>61000)
      throw Error('Invalid relay signaling description. Update the Windows relay to 1.1.3.');
    const matches=description.sdp.split(/\r?\n/).filter(line=>line.startsWith('a=x-tws-encrypted:'));
    const match=matches.length===1&&/^a=x-tws-encrypted:([A-Za-z0-9+/]{16})\.([A-Za-z0-9+/]+={0,2})$/.exec(matches[0]);
    if(!match||match[2].length>60000)throw Error('Invalid encrypted relay signaling.');
    return {iv:match[1],data:match[2]};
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
      this.code=normalize(code);this.hostname=normalizeHostname(options.hostname??defaultHostname);
      this.broker=options.broker||broker;this.current=null;this.generation=0;this.capturing=null;
    }
    close(reason='WebRTC relay disconnected. Retry to reconnect.'){
      this.generation++;this.disconnect(reason);
    }
    disconnect(reason,retryable=false){
      const c=this.current;this.current=null;if(!c)return;
      c.closed=true;clearInterval(c.heartbeat);clearTimeout(c.deadline);
      const error=Object.assign(Error(reason),{retryable});
      c.onConnect?.(error);c.onFrame?.(error);
      if(c.ws)c.ws.close();if(c.pc)c.pc.close();
    }
    async connect(signal,generation=this.generation){
      if(signal?.aborted||generation!==this.generation)throw Error('Camera capture cancelled.');
      if(this.current?.channel.readyState==='open'&&this.current.pc.connectionState!=='disconnected')return this.current;
      this.disconnect('Reconnecting to PC relay.');
      if(!globalThis.RTCPeerConnection||!globalThis.crypto?.subtle)throw Error('WebRTC relay requires the secure Tomb World web app.');
      const auth=await identity(this.code);
      if(signal?.aborted||generation!==this.generation)throw Error('Camera capture cancelled.');
      const client='tws-client-'+random(),session=random();
      const pc=new RTCPeerConnection({iceServers:[]});
      const channel=pc.createDataChannel('tws-camera',{ordered:true});channel.binaryType='arraybuffer';
      const c={pc,channel,closed:false,phase:'opening signaling socket'};this.current=c;
      const discard=(msg,retryable=false)=>{if(this.current===c)this.disconnect(msg,retryable);};
      try{
        await new Promise((resolve,reject)=>{
          let settled=false;
          const done=error=>{
            if(settled)return;settled=true;clearTimeout(c.deadline);signal?.removeEventListener('abort',abort);
            c.onConnect=null;if(error)reject(error);else resolve();
          };
          const abort=()=>discard('Camera capture cancelled.');
          c.onConnect=done;
          c.deadline=setTimeout(()=>{
            const detail=c.answered?'ICE '+pc.iceConnectionState:c.socketError?'WebSocket error':'no response';
            discard('WebRTC timed out: '+c.phase+' ('+detail+').',true);
          },12000);
          signal?.addEventListener('abort',abort,{once:true});
          channel.onopen=()=>{clearInterval(c.heartbeat);c.signalingDone=true;c.ws?.close();done();};
          channel.onclose=()=>discard(c.signalingDone?'WebRTC channel closed. Reconnecting on request.':'WebRTC data channel closed while '+c.phase+'.',true);
          channel.onerror=()=>discard('WebRTC data channel failed while '+(c.signalingDone?'receiving the camera image':c.phase)+'.',true);
          pc.onconnectionstatechange=()=>{if(['failed','closed'].includes(pc.connectionState))discard('WebRTC connection failed ('+pc.connectionState+', ICE '+pc.iceConnectionState+') while '+(c.signalingDone?'receiving the camera image':c.phase)+'. Check the same Wi-Fi and Windows firewall.',true);};
          const ws=c.ws=new WebSocket(this.broker+'?key=peerjs&id='+client+'&token='+random()+'&version=1.5.5');
          ws.onopen=()=>{if(!c.closed)c.phase='waiting for broker registration';};
          // Wait for the close event's numeric code instead of losing it to the
          // generic WebSocket error event. Never include IDs, keys or raw server text.
          ws.onerror=()=>{c.socketError=true;};
          ws.onclose=event=>{
            clearInterval(c.heartbeat);
            if(c.closed||c.signalingDone||c.answered||c.answerPending)return;
            const hint=event.code===1008?' Update the Windows Camera Relay to 1.1.3 and reconnect.':'';
            discard('WebRTC signaling closed (code '+event.code+') while '+c.phase+'.'+hint,event.code!==1008);
          };
          ws.onmessage=async event=>{
            if(c.closed)return;
            try{
              const m=JSON.parse(event.data);
              if(m.type==='OPEN'&&!c.offered){
                c.offered=true;c.phase='preparing encrypted offer';
                c.heartbeat=setInterval(()=>{if(ws.readyState===1)ws.send(JSON.stringify({type:'HEARTBEAT'}));},5000);
                await pc.setLocalDescription(await pc.createOffer());await gather(pc);
                const handshake=await signalingOffer();
                const box=await seal(auth.key,'OFFER',client,auth.id,{session,handshake,time:Date.now(),hostname:this.hostname,sdp:pc.localDescription.sdp});
                if(!c.closed){
                  ws.send(JSON.stringify({type:'OFFER',dst:auth.id,payload:{connectionId:session,type:'data',label:'tws-camera',serialization:'raw',reliable:true,sdp:signalingDescription('offer',box,handshake)}}));
                  c.phase='waiting for relay answer';
                }
              }else if(m.type==='ANSWER'&&m.src===auth.id&&!c.answered&&!c.answerPending&&m.payload?.connectionId===session){
                c.answerPending=true;c.phase='verifying relay answer';
                const answer=await unseal(auth.key,'ANSWER',auth.id,client,signalingBox(m.payload,'answer'));
                if(answer.session!==session)throw Error('Unexpected relay answer.');
                if(answer.error==='hostname')throw Error('PC relay name does not match '+this.hostname+'. Check the name in Windows setup.');
                if(typeof answer.hostname!=='string')throw Error('Update the Windows relay to 1.1.3 or later.');
                if(normalizeHostname(answer.hostname).toLowerCase()!==this.hostname.toLowerCase()||typeof answer.sdp!=='string')throw Error('Unexpected relay name or answer.');
                // Both descriptions contain the gathered ICE candidates. Once
                // the encrypted answer is authenticated, signaling may close
                // before the direct local data channel has finished opening.
                c.answered=true;c.answerPending=false;c.phase='opening local WebRTC channel';
                await pc.setRemoteDescription({type:'answer',sdp:answer.sdp});
              }else if(m.type==='EXPIRE')discard(this.hostname+' not found. Check that the relay is running and the pairing code is correct.',true);
              else if(['ERROR','ID-TAKEN','INVALID-KEY'].includes(m.type))discard('WebRTC signaling rejected ('+m.type+') while '+c.phase+'.');
            }catch(e){discard('WebRTC setup failed: '+e.message);}
          };
          if(signal?.aborted)abort();
        });
        return c;
      }catch(e){discard(e.message);throw e;}
    }
    async frame(signal){
      if(signal?.aborted)throw Error('Camera capture cancelled.');
      if(this.capturing&&this.capturing.generation===this.generation&&!this.capturing.signal?.aborted)throw Error('Another relay capture is in progress.');
      const request={signal,generation:this.generation};this.capturing=request;
      try{
        for(let attempt=0;;attempt++){
          try{return await this.capture(signal,request.generation);}
          catch(error){
            if(signal?.aborted||request.generation!==this.generation)throw Error('Camera capture cancelled.');
            if(!error.retryable||attempt)throw error;
            // Let the Windows relay reconnect to signaling before a single transparent retry.
            await new Promise(resolve=>{
              const done=()=>{clearTimeout(timer);signal?.removeEventListener('abort',done);resolve();};
              const timer=setTimeout(done,2000);
              signal?.addEventListener('abort',done,{once:true});
              if(signal?.aborted)done();
            });
          }
        }
      }finally{if(this.capturing===request)this.capturing=null;}
    }
    async capture(signal,generation){
      const c=await this.connect(signal,generation);
      if(signal?.aborted||generation!==this.generation)throw Error('Camera capture cancelled.');
      if(this.current!==c||c.channel.readyState!=='open')throw Object.assign(Error('WebRTC channel closed.'),{retryable:true});
      if(c.onFrame)throw Error('Another relay capture is in progress.');
      return new Promise((resolve,reject)=>{
        const id=random();let remaining=null,chunks=[];
        const finish=(error,blob)=>{
          clearTimeout(timer);signal?.removeEventListener('abort',abort);
          c.onFrame=null;c.channel.onmessage=null;
          if(error)reject(error);else resolve(blob);
        };
        const fail=(message,retryable=false)=>{if(this.current===c)this.disconnect(message,retryable);else finish(Object.assign(Error(message),{retryable}));};
        const abort=()=>fail('Camera capture cancelled.');
        const timer=setTimeout(()=>fail('WebRTC snapshot timed out. Check the camera and relay log.',true),10000);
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
        try{if(signal?.aborted)abort();else c.channel.send(JSON.stringify({type:'frame',id}));}catch(e){fail(e.message,true);}
      });
    }
  }
  if(typeof window!=='undefined')window.TombWorldWebRTC={Relay,normalize,normalizeHostname,defaultHostname};
  if(typeof module!=='undefined')module.exports={Relay,normalize,normalizeHostname,defaultHostname,identity,seal,unseal,signalingDescription,signalingBox};
})();
