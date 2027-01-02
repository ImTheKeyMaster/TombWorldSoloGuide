/* Local-only, per-battle photographic action archive and video export. */
(function(global){
  'use strict';
  const DB='tomb-world-battle-recap', STORE='frames', AUDIO='Assets/Audio/Narration/';
  const ACTION_SECONDS=2, INTRO_SECONDS=2, MOVE_STAGE_SECONDS=.75, LOCK_SECONDS=.5;
  const arrivalEvent=f=>['reinforcements','npo-arrivals'].includes(f?.actionId);
  const LAYOUT_WIDTH=1200,LAYOUT_HEIGHT=800,VIDEO_WIDTH=1920,VIDEO_HEIGHT=1280,VIDEO_BITRATE=8000000;
  const aligned=f=>Boolean(f?.photo&&(!f.status||['confirmed','captured'].includes(f.status)));
  const movement=f=>Boolean(f?.origin&&f.actor)||['move','reposition','dash','charge','fall-back','fallBack'].includes(f?.actionId);
  // Last-known photos are registered, but a stale movement photo cannot establish
  // where that miniature arrived. Never skip over an unresolved board change.
  const priorPhoto=f=>(aligned(f)||(f?.photo&&f.status==='last-known'&&!movement(f)))?f.photo:null;
  const activationKey=f=>{
    // Recap IDs already contain the activation identity in existing archives.
    const id=f?.id;
    return typeof id==='string'&&/^\d+:\d+:(player|npo):/.test(id)?id.slice(0,id.lastIndexOf(':')):null;
  };
  function newActivation(f,previous){
    if(!previous||previous.actionId==='setup')return true;
    const key=activationKey(f),priorKey=activationKey(previous);
    if(key&&priorKey)return key!==priorKey;
    return f.turn!==previous.turn||f.side!==previous.side||f.actorName!==previous.actorName||
      (Number.isFinite(f.apBefore)&&Number.isFinite(previous.apRemaining)&&f.apBefore>previous.apRemaining);
  }
  function casualtyKeys(side,actorId,summaries){
    const actorPrefix=side==='player'?'p:':'n:',targetPrefix=side==='player'?'n:':'p:';
    const keys=new Set();
    for(const a of summaries){
      if(a.skipped)continue;
      if(a.targetId&&(a.defenderIncapacitated===true||(Number.isFinite(a.after)&&a.after<=0&&a.before>0)))keys.add(targetPrefix+a.targetId);
      if(actorId&&(a.attackerIncapacitated===true||(Number.isFinite(a.attackerAfter)&&a.attackerAfter<=0&&a.attackerBefore>0)))keys.add(actorPrefix+actorId);
    }
    return [...keys];
  }
  function attackDamage(attack){
    for(const value of [attack.damage,attack.damageDealt,attack.attackerDamageDealt]){
      if(Number.isFinite(value))return Math.max(0,value);
    }
    return Number.isFinite(attack.before)&&Number.isFinite(attack.after)?Math.max(0,attack.before-attack.after):null;
  }
  function shootingDetails(summaries,targetPrefix,fallbackKeys=[]){
    if(!summaries.length)return fallbackKeys.map(key=>({key,damage:null,weapon:''}));
    const shots=new Map();
    for(const attack of summaries){
      if(attack.skipped||!attack.targetId)continue;
      const side=attack.targetSide||attack.side;
      const key=(side==='player'?'p:':side==='npo'?'n:':targetPrefix)+attack.targetId;
      const damage=attackDamage(attack);
      const weapon=attack.weaponName||attack.profile?.weaponName||attack.profile?.name||'';
      const previous=shots.get(key);
      const eliminated=previous?.eliminated===true||attack.defenderIncapacitated===true||
        (Number.isFinite(attack.after)&&attack.after<=0&&attack.before>0);
      const outcomeKnown=eliminated||typeof attack.defenderIncapacitated==='boolean'||Number.isFinite(attack.after);
      shots.set(key,{key,damage:previous?(previous.damage!==null&&damage!==null?previous.damage+damage:null):damage,
        weapon:previous&&previous.weapon!==weapon?'':weapon,...(outcomeKnown?{eliminated}:{})});
    }
    return [...shots.values()];
  }
  function damageFromText(text){
    if(/\bskipped\b/i.test(text))return null;
    const dealt=Array.from(text.matchAll(/\bdealt\s+(\d+)\b/gi));
    if(dealt.length)return dealt.length===1?Number(dealt[0][1]):null;
    const values=Array.from(text.matchAll(/\b(\d+)\s+damage\b|\bdamage\s*:\s*(\d+)\b/gi));
    if(values.length===1&&!/\bsuffered\b/i.test(text))return Number(values[0][1]||values[0][2]);
    return !values.length&&/\b(?:no damage|missed)\b/i.test(text)?0:null;
  }
  function recapShots(frame){
    const targets=(frame.targets||[]).filter(Boolean);
    const parts=String(frame.summary||'').split(/\s+\/\s+|,\s+/);
    // Legacy summaries and target coordinates were recorded in attack order.
    // Recover each entry only when the lengths match: missing or repeated
    // target positions must not cause another model to receive its damage.
    const damages=parts.length===targets.length?parts.map(damageFromText):targets.map(()=>null);
    if(Array.isArray(frame.shots))return frame.shots.filter(shot=>shot.target).map(shot=>{
      const at=targets.findIndex(p=>Math.hypot(p.x-shot.target.x,p.y-shot.target.y)<.0001);
      return {...shot,damage:Number.isFinite(shot.damage)?shot.damage:at>=0?damages[at]:null};
    });
    return targets.map((target,i)=>({target,damage:damages[i],weapon:''}));
  }
  const samePoint=(a,b)=>a&&b&&Math.hypot(a.x-b.x,a.y-b.y)<.001;
  // Legacy archives saved only damage text and the target position. Use the
  // registered photographs, not damage totals (healing/reanimation is possible).
  function removalEvidence(before,after,target,others=[]){
    if(!before||!after||before.width!==after.width||before.height!==after.height)return null;
    const {width:w,height:h,data:a}=before,b=after.data;
    const x=target.x*w,y=target.y*h,r=Math.max(9,(target.r||.024)*w);
    if(!Number.isFinite(x)||!Number.isFinite(y)||x-r<0||y-r<0||x+r>=w||y+r>=h)return null;
    const delta=i=>(b[i]+b[i+1]+b[i+2]-a[i]-a[i+1]-a[i+2])/3;
    // Estimate exposure from the unaffected board and reject camera shifts,
    // hands in the image or widespread changes rather than guessing a death.
    const background=[];
    for(let yy=6;yy<h;yy+=8)for(let xx=6;xx<w;xx+=8){
      if(Math.hypot(xx-x,yy-y)<r*2||others.some(p=>Math.hypot(xx-p.x*w,yy-p.y*h)<(p.r||.024)*w*2))continue;
      background.push(delta((yy*w+xx)*4));
    }
    if(background.length<100)return null;
    background.sort((a,b)=>a-b);
    const exposure=background[Math.floor(background.length/2)];
    if(Math.abs(exposure)>20||background.filter(d=>Math.abs(d-exposure)>22).length/background.length>.08||
      background.reduce((sum,d)=>sum+Math.abs(d-exposure),0)/background.length>9)return null;
    let count=0,changed=0,brightened=0,darkened=0,absolute=0,signed=0;
    for(let yy=Math.ceil(y-r*.9);yy<=y+r*.9;yy++)for(let xx=Math.ceil(x-r*.9);xx<=x+r*.9;xx++){
      if(Math.hypot(xx-x,yy-y)>r*.9)continue;
      const i=(yy*w+xx)*4,d=delta(i)-exposure;
      const color=(Math.abs(b[i]-a[i]-exposure)+Math.abs(b[i+1]-a[i+1]-exposure)+Math.abs(b[i+2]-a[i+2]-exposure))/3;
      count++;absolute+=color;signed+=d;if(color>24)changed++;if(d>24)brightened++;if(d< -24)darkened++;
    }
    // If an equally large opposite change appears beside the model, it
    // may simply have been nudged rather than removed.
    let nearbyBright=0,nearbyDark=0;
    for(let yy=Math.max(0,Math.ceil(y-r*2.5));yy<Math.min(h,y+r*2.5);yy++)for(let xx=Math.max(0,Math.ceil(x-r*2.5));xx<Math.min(w,x+r*2.5);xx++){
      const distance=Math.hypot(xx-x,yy-y);
      if(distance<=r*.9||distance>r*2.5||others.some(p=>Math.hypot(xx-p.x*w,yy-p.y*h)<(p.r||.024)*w))continue;
      const d=delta((yy*w+xx)*4)-exposure;
      if(d>24)nearbyBright++;if(d< -24)nearbyDark++;
    }
    return count?{mean:absolute/count,changed:changed/count,brightened:brightened/count,signed:signed/count,
      shifted:signed>0?nearbyDark>brightened*.65:nearbyBright>darkened*.65}:null;
  }
  async function recoverLegacyEliminations(frames,readPhoto){
    const result=[];
    for(let i=0;i<frames.length;i++){
      const frame=frames[i],previous=frames[i-1],before=frame.beforePhoto||priorPhoto(previous);
      const shots=frame.actionId==='shoot'?recapShots(frame):[];
      // Explicit current outcomes always win. Older empty casualty arrays are
      // not proof of survival, because older captures often omitted casualties.
      const candidates=shots.filter(s=>s.eliminated===undefined&&s.damage>0&&
        !(frame.casualties||[]).some(p=>samePoint(p,s.target)));
      if(!candidates.length||!before||!aligned(frame)||frame.photo===before){result.push(frame);continue;}
      const [a,b]=await Promise.all([readPhoto(before),readPhoto(frame.photo)]);
      const casualties=[...(frame.casualties||[])];let inferred=false;
      for(const shot of candidates){
        const other=shots.filter(s=>s!==shot).map(s=>s.target);
        const evidence=removalEvidence(a,b,shot.target,other);
        if(!evidence||evidence.mean<23||evidence.changed<.42||evidence.shifted)continue;
        // When the new image exposes the floor, a brightening over most of
        // the model's base is strong evidence of removal. For bright models
        // on dark floors, verify the revealed patch against an older photo.
        let removed=evidence.brightened>=.42&&evidence.signed>=18;
        if(!removed){
          const references=[frames[0],...frames.slice(Math.max(0,i-8),i-1).reverse()];
          for(const ref of references){
            const photo=priorPhoto(ref);
            if(!photo||photo===before||photo===frame.photo)continue;
            const earlier=await readPhoto(photo);
            const match=removalEvidence(earlier,b,shot.target,other);
            const old=removalEvidence(earlier,a,shot.target,other);
            if(match&&old&&match.mean<10&&match.changed<.12&&old.mean>=23&&old.changed>=.42){removed=true;break;}
          }
        }
        if(removed){shot.eliminated=true;casualties.push(shot.target);inferred=true;}
      }
      result.push(inferred?{...frame,shots,casualties,eliminationInferred:true}:frame);
    }
    return result;
  }
  function recapBreach(frame){
    if(frame.actionId!=='breach'&&frame.actionId!=='breachSarcophagus'&&frame.actionId!=='breach-sarcophagus')return null;
    const kind=frame.breach?.kind||(/sarcophagus/i.test(frame.actionName||'')||frame.actionId!=='breach'?'sarcophagus':'wall');
    return {kind,...frame.breach};
  }
  function firingStyle(weapon){
    const name=String(weapon||'').toLowerCase();
    if(/gauss|tesla|disintegrat|death ray/.test(name))return {kind:'beam',glow:'#79ff9b'};
    if(/plasma/.test(name))return {kind:'pulse',glow:'#79e6ff'};
    if(/flam|incinerat/.test(name))return {kind:'flame',glow:'#ffae52'};
    if(/laser|lasgun|laspistol|lascannon|melta|ray/.test(name))return {kind:'beam',glow:'#ffae65'};
    return {kind:'tracer',glow:'#ff6666'};
  }
  function effectsFor({frame,phase,title,shots}){
    if(title||!frame)return [];
    const cue=(name,at=0,level=.42)=>({name,at,level});
    if(phase==='reinforcements')return [cue('spawn')];
    if(phase==='incapacitated')return [cue('fall')];
    if(phase==='breach-impact'||!phase&&recapBreach(frame))return [cue('B1-Breach-charge')];
    if(!phase&&['hatch','operate-hatch'].includes(frame.actionId)){
      if(frame.hatchOpen===false)return [cue('C2-Energy-close')];
      if(frame.hatchOpen===true||frame.summary==='Hatchway opened.')return [cue('O2-Energy-open')];
    }
    if(phase==='impact')return shots.some(s=>s.damage>0)?[cue('hit',0,.25)]:[];
    if(phase==='fire'||!phase&&frame.actionId==='shoot'){
      const weapon=shots?.[0]?.weapon||frame.shots?.[0]?.weapon||frame.actionName||'';
      const kind=firingStyle(weapon).kind;
      const name=kind==='beam'?'gauss':kind==='pulse'?'plasma':/pistol/i.test(weapon)?'Bolter-Single':'Bolter-Burst';
      return [cue(name)];
    }
    if((!phase||phase==='combat')&&frame.actionId==='fight'){
      const moves=frame.exchanges?.length?frame.exchanges:['strike'];
      return moves.map((move,i)=>cue(move==='block'?'Blade-Parry':'Armor-Clash',i*1.55/moves.length,.48));
    }
    return [];
  }
  async function prepareEffects(audio,slides,signal){
    const cues=slides.map(effectsFor),buffers=new Map();
    await Promise.all([...new Set(cues.flat().map(c=>c.name))].map(async name=>{
      try{
        const bytes=await get('Assets/Audio/Recap/v2/'+name+'.mp3',signal,'audio');
        buffers.set(name,await audio.decodeAudioData(bytes));
      }catch(error){
        check(signal);
        console.warn('Recap effect unavailable',name,error);
      }
    }));
    return (index,when,output,voiceEnd)=>{
      for(const {name,at,level} of cues[index]||[]){
        const buffer=buffers.get(name);
        if(!buffer)continue;
        const source=audio.createBufferSource(),gain=audio.createGain();
        source.buffer=buffer;
        source.playbackRate.value=.97+.06*Math.random();
        gain.gain.value=level*(.9+.15*Math.random())*(when+at<voiceEnd ? .32 : 1);
        source.connect(gain);gain.connect(output);
        source.start(when+at);
      }
    };
  }
  function timeline(frames,introSeconds,endSeconds){
    const setup=frames.find(f=>f.actionId==='setup'),actions=frames.filter(f=>f.actionId!=='setup');
    const slides=[{frame:setup||actions[0]||null,...(!setup&&actions[0]?.beforePhoto?{photo:actions[0].beforePhoto}:{}),duration:2,title:true}];
    let previous=setup;
    for(const frame of actions){
      // New recordings retain the exact pre-move photograph. Existing
      // archives can use the immediately preceding aligned photograph.
      const before=frame.beforePhoto||priorPhoto(previous);
      const shots=frame.actionId==='shoot'?recapShots(frame):[];
      const shootingPhoto=before||priorPhoto(frame);
      const breach=recapBreach(frame);
      if(arrivalEvent(frame)){
        slides.push({frame,phase:'reinforcements',duration:ACTION_SECONDS});
      }else if(aligned(frame)&&frame.origin&&frame.actor&&before){
        slides.push({frame,photo:before,phase:'origin',approximate:!frame.beforePhoto,duration:MOVE_STAGE_SECONDS},
          {frame,photo:before,phase:'route',approximate:!frame.beforePhoto,duration:MOVE_STAGE_SECONDS},
          {frame,photo:frame.photo,phase:'arrival',duration:MOVE_STAGE_SECONDS});
      }else if(movement(frame)&&aligned(frame)&&frame.actor){
        // No trustworthy pre-move image: show the real arrival, not a backwards
        // movement arrow over the after image.
        slides.push({frame,phase:'arrival',missingBefore:true,duration:ACTION_SECONDS});
      }else if(breach&&frame.actor&&shootingPhoto){
        const breachSlide={frame,photo:shootingPhoto,breach,approximate:!frame.beforePhoto&&shootingPhoto!==frame.photo};
        slides.push({...breachSlide,phase:'activation',duration:MOVE_STAGE_SECONDS},
          {...breachSlide,phase:'breach-target',duration:LOCK_SECONDS},
          {...breachSlide,phase:'breach-impact',duration:MOVE_STAGE_SECONDS},
          {...breachSlide,photo:aligned(frame)?frame.photo:shootingPhoto,phase:'breach-result',approximate:!aligned(frame),duration:MOVE_STAGE_SECONDS});
      }else if(frame.actor&&shots.length&&shootingPhoto){
        // A recorded lethal result must produce the skull stage even if the
        // older tracker did not store a separate casualty coordinate.
        const casualties=[...(frame.casualties||[])];
        for(const shot of shots)if(shot.eliminated===true&&!casualties.some(p=>samePoint(p,shot.target)))casualties.push(shot.target);
        const resolvedFrame=casualties.length?{...frame,casualties}:frame;
        const shotSlide={frame:resolvedFrame,photo:shootingPhoto,shots,approximate:!frame.beforePhoto&&shootingPhoto!==frame.photo};
        slides.push({...shotSlide,phase:'activation',duration:MOVE_STAGE_SECONDS},
          {...shotSlide,phase:'target-lock',duration:LOCK_SECONDS},
          {...shotSlide,phase:'fire',duration:MOVE_STAGE_SECONDS},
          {...shotSlide,phase:'impact',duration:MOVE_STAGE_SECONDS});
        if(casualties.length){
          slides.push({frame:resolvedFrame,photo:shootingPhoto,phase:'incapacitated',duration:MOVE_STAGE_SECONDS});
          if(aligned(frame)&&frame.photo!==shootingPhoto)slides.push({frame:resolvedFrame,phase:'aftermath',duration:MOVE_STAGE_SECONDS});
        }
      }else{
        // A first action may be Shoot, Fight or an interaction rather than
        // movement. Show just the active miniature before any action overlay.
        const activationPhoto=before||priorPhoto(frame);
        if(!movement(frame)&&newActivation(frame,previous)&&frame.actor&&activationPhoto)
          slides.push({frame,photo:activationPhoto,phase:'activation',approximate:!frame.beforePhoto&&activationPhoto!==frame.photo,duration:MOVE_STAGE_SECONDS});
        if(frame.casualties?.length&&(before||aligned(frame)||frame.status==='last-known'&&frame.photo)){
          const combatPhoto=before||frame.photo;
          slides.push({frame,photo:combatPhoto,duration:ACTION_SECONDS,phase:'combat'},
            {frame,photo:combatPhoto,phase:'incapacitated',duration:MOVE_STAGE_SECONDS});
          if(aligned(frame)&&frame.photo!==combatPhoto)slides.push({frame,phase:'aftermath',duration:MOVE_STAGE_SECONDS});
        }else slides.push({frame,duration:ACTION_SECONDS});
      }
      previous=frame;
    }
    // Narration starts on the fixed two-second title card, then continues over
    // deployment and actions. Only the deployment shot may extend if necessary.
    const actionDuration=slides.reduce((sum,s)=>sum+s.duration,0);
    slides[0].duration+=Math.max(0,introSeconds-INTRO_SECONDS-actionDuration);
    let time=INTRO_SECONDS;
    for(const slide of slides){slide.start=time;time+=slide.duration;slide.end=time;}
    return {slides,introDuration:INTRO_SECONDS,endStart:time,total:time+Math.max(3,endSeconds+.5)};
  }
  // Save the calendar date at capture time so a later export in another time
  // zone does not move the date to the previous or following day.
  function localDateKey(date){
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  }
  function battleDate(frames){
    const first=frames.find(f=>f.actionId==='setup')||frames[0];
    const format={month:'long',day:'numeric',year:'numeric'};
    if(/^\d{4}-\d{2}-\d{2}$/.test(first?.recordedDate||'')){
      const date=new Date(first.recordedDate+'T00:00:00Z');
      if(!Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===first.recordedDate)return date.toLocaleDateString('en-US',{...format,timeZone:'UTC'});
    }
    // Legacy archives used an epoch-millisecond timestamp multiplied by 1000.
    const timestamp=Math.floor(Number(first?.order)/1000),date=new Date(timestamp);
    return timestamp>=Date.UTC(2000,0,1)&&!Number.isNaN(date.getTime())?date.toLocaleDateString('en-US',format):'Date unavailable';
  }
  const sortFrames=frames=>frames.sort((a,b)=>a.order-b.order||a.key.localeCompare(b.key));
  if(typeof module!=='undefined'&&module.exports)module.exports={effectsFor,timeline,sortFrames,ACTION_SECONDS,casualtyKeys,shootingDetails,recapShots,recapBreach,firingStyle,paint,paintIntro,battleDate,localDateKey,removalEvidence,recoverLegacyEliminations};
  if(!global.document)return;
  let dbPromise,queue=Promise.resolve(),generation=0,serial=0,pending=0,abortCapture=new AbortController(),dbError=false;
  const memory=new Map(),urls=new Set();
  function database(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      let request;
      try{request=global.indexedDB.open(DB,1);}catch(e){reject(e);return;}
      request.onupgradeneeded=()=>request.result.createObjectStore(STORE,{keyPath:'key'});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(Error('Recap storage is blocked.'));
    }).catch(error=>{dbError=true;throw error;});
    return dbPromise;
  }
  async function transaction(mode,operation){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,mode),request=operation(tx.objectStore(STORE));
      tx.oncomplete=()=>resolve(request?.result);
      tx.onerror=()=>reject(tx.error||Error('Recap storage failed.'));
      tx.onabort=()=>reject(tx.error||Error('Recap storage interrupted.'));
    });
  }
  const newId=()=>global.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  function record(battleId,event,capture){
    if(!battleId||!event?.id)return;
    const epoch=generation,signal=abortCapture.signal,key=battleId+':'+event.id;
    const now=new Date();
    const entry={...event,key,battleId,order:now.getTime()*1000+(serial++%1000),recordedDate:localDateKey(now)};
    // Capture is started at the commit, not when the recap is played back.
    // Previous requests are serialized to prevent competing camera reads.
    pending++;
    queue=queue.then(async()=>{
      if(epoch!==generation)return;
      let scene;
      try{scene=await capture(signal);}catch(error){scene={status:'unavailable'};console.warn('[Battle recap] Camera capture failed:',error);}
      if(epoch!==generation)return;
      const row={...entry,...scene};
      try{await transaction('readwrite',store=>store.put(row));}
      catch(error){dbError=true;memory.set(key,row);console.warn('[Battle recap] Temporary memory storage:',error);}
    }).catch(error=>console.warn('[Battle recap] Record skipped:',error)).finally(()=>{if(epoch===generation)pending--;});
  }
  const settle=()=>queue;
  async function allFrames(){
    await settle();
    let rows=[];
    try{rows=await transaction('readonly',store=>store.getAll());}catch{dbError=true;}
    const combined=new Map(rows.map(row=>[row.key,row]));
    for(const [key,row] of memory)combined.set(key,row);
    return sortFrames([...combined.values()]);
  }
  async function load(id){return (await allFrames()).filter(row=>row.battleId===id);}
  // Discovery is independent of game-save validity and never changes the archive.
  async function listArchives(){
    const archives=new Map();
    for(const row of await allFrames()){
      if(!row.battleId)continue;
      const info=archives.get(row.battleId)||{id:row.battleId,actions:0,photos:0,lastOrder:0,missionId:null};
      if(row.actionId!=='setup')info.actions++;
      if(row.photo)info.photos++;
      info.lastOrder=row.order;
      if(row.missionId)info.missionId=row.missionId;
      archives.set(info.id,info);
    }
    return [...archives.values()].sort((a,b)=>b.lastOrder-a.lastOrder);
  }
  function release(url){if(urls.delete(url))URL.revokeObjectURL(url);}
  function reset(){
    generation++;pending=0;abortCapture.abort();abortCapture=new AbortController();memory.clear();
    for(const url of urls)release(url);
    queue=queue.then(()=>transaction('readwrite',store=>store.clear())).catch(error=>{dbError=true;console.warn('[Battle recap] Could not clear local archive:',error);});
    return queue;
  }
  function image(blobOrUrl){
    return new Promise((resolve,reject)=>{
      const local=typeof blobOrUrl!=='string',url=local?URL.createObjectURL(blobOrUrl):blobOrUrl,im=new Image();
      im.onload=()=>{if(local)URL.revokeObjectURL(url);resolve(im);};
      im.onerror=()=>{if(local)URL.revokeObjectURL(url);reject(Error('A recap image could not be decoded.'));};
      im.src=url;
    });
  }
  function abortError(){return new DOMException('Video creation cancelled.','AbortError');}
  function check(signal){if(signal?.aborted)throw abortError();}
  async function get(url,signal,type='json'){
    const response=await fetch(url,{signal});
    if(!response.ok)throw Error('Could not load '+url.split('/').pop()+'.');
    return type==='json'?response.json():response.arrayBuffer();
  }
  async function decode(ctx,path,signal){
    return ctx.decodeAudioData(await get(AUDIO+path,signal,'audio'));
  }
  function fit(im,x,y,w,h,cover=false){
    const ratio=cover?Math.max(w/im.width,h/im.height):Math.min(w/im.width,h/im.height);
    const width=im.width*ratio,height=im.height*ratio;
    return {x:x+(w-width)/2,y:y+(h-height)/2,w:width,h:height};
  }
  function label(ctx,text,x,y,w,size,color='#e8f7ef',bold=false){
    ctx.font=(bold?'700 ':'500 ')+size+'px system-ui,sans-serif';
    ctx.fillStyle=color;ctx.textAlign='left';ctx.textBaseline='top';
    let s=String(text||'');while(s.length>1&&ctx.measureText(s).width>w)s=s.slice(0,-2)+'…';
    ctx.fillText(s,x,y);
  }
  function paintIntro(ctx,im,missionName,date){
    const W=LAYOUT_WIDTH,H=LAYOUT_HEIGHT;
    ctx.save();ctx.scale(ctx.canvas.width/W,ctx.canvas.height/H);
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);
    const area=fit(im,0,0,W,H);ctx.drawImage(im,area.x,area.y,area.w,area.h);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
    ctx.strokeStyle='#000';ctx.fillStyle='#d6ad65';ctx.lineWidth=5;
    const text=(value,y,size)=>{
      const line=String(value||'');
      ctx.font='700 '+size+'px Georgia, "Times New Roman", serif';
      while(ctx.measureText(line).width>W-100&&size>16)ctx.font='700 '+(--size)+'px Georgia, "Times New Roman", serif';
      ctx.strokeText(line,W/2,y,W-100);ctx.fillText(line,W/2,y,W-100);
    };
    text(missionName,704,32);
    text(date,746,26);
    ctx.restore();
  }
  function paint(ctx,slide,im,options,progress=0){
    const W=LAYOUT_WIDTH,H=LAYOUT_HEIGHT;
    // Draw at the original logical coordinates directly into the HD canvas.
    // Overlay positions, radii, labels and line widths retain their proportions.
    ctx.save();ctx.scale(ctx.canvas.width/W,ctx.canvas.height/H);
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.fillStyle='#07130e';ctx.fillRect(0,0,W,H);
    const f=slide.frame;
    if(im){
      const area=fit(im,20,70,W-40,H-170);
      ctx.drawImage(im,area.x,area.y,area.w,area.h);
      const point=p=>({x:area.x+p.x*area.w,y:area.y+p.y*area.h,r:Math.max(10,(p.r||.024)*area.w)});
      const ring=(p,color)=>{
        if(!p)return;
        const q=point(p);ctx.lineWidth=7;ctx.strokeStyle='#101512';ctx.beginPath();ctx.arc(q.x,q.y,q.r,0,Math.PI*2);ctx.stroke();
        ctx.strokeStyle=color;ctx.lineWidth=3.5;ctx.stroke();
      };
      const line=(a,b,color,dashed=false,emptyDestination=false)=>{
        if(!a||!b)return;
        const p=point(a),q=point(b);let angle=Math.atan2(q.y-p.y,q.x-p.x),curve=null;
        const distance=Math.hypot(q.x-p.x,q.y-p.y);
        if(distance<2)return;
        if(emptyDestination){
          // End the arrow just outside the destination ring, keeping it empty.
          if(distance<=p.r+q.r+4){
            // On very short moves the rings overlap. Curve the arrow outside
            // both bases rather than putting its arrowhead inside either ring.
            const nx=Math.sin(angle),ny=-Math.cos(angle),offset=Math.max(p.r,q.r)+4;
            p.x+=nx*offset;p.y+=ny*offset;q.x+=nx*offset;q.y+=ny*offset;
            curve={x:(p.x+q.x)/2+nx*22,y:(p.y+q.y)/2+ny*22};
            angle=Math.atan2(q.y-curve.y,q.x-curve.x);
          }else{
            p.x+=p.r*Math.cos(angle);p.y+=p.r*Math.sin(angle);
            q.x-=(q.r+3)*Math.cos(angle);q.y-=(q.r+3)*Math.sin(angle);
          }
        }
        const head=emptyDestination?Math.max(8,Math.min(19,Math.hypot(q.x-p.x,q.y-p.y)/2)):19;
        strokeArrow([p,q],q,angle,color,dashed,head,curve);
      };
      const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
      const toward=(a,b,d)=>{
        const t=d/gap(a,b);
        return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
      };
      const shaftInset=head=>head*.72;
      const strokeArrow=(path,q,angle,color,dashed,head,curve)=>{
        // End the shaft underneath the filled head, even mid-turn on a short Dash.
        const trimShaft=slide.phase==='route'||slide.phase==='fire';
        if(trimShaft){
          const inset=shaftInset(head);
          path=path.slice();
          while(path.length>2&&gap(path.at(-2),q)<=inset)path.pop();
          const from=curve||path.at(-2);
          if(gap(from,q)<=inset)return;
          angle=Math.atan2(q.y-from.y,q.x-from.x);
          path[path.length-1]=toward(q,from,inset);
        }
        const shaftEnd=path.at(-1);
        ctx.save();ctx.lineCap=trimShaft?'butt':'round';ctx.lineJoin='round';
        if(dashed)ctx.setLineDash([12,7]);
        for(const [width,stroke] of [[8,'#0a0f0c'],[4,color]]){
          ctx.lineWidth=trimShaft?width*Math.min(1,head/10):width;ctx.strokeStyle=stroke;ctx.beginPath();ctx.moveTo(path[0].x,path[0].y);
          if(curve)ctx.quadraticCurveTo(curve.x,curve.y,shaftEnd.x,shaftEnd.y);
          else{
            for(let i=1;i<path.length-1;i++){
              const bend=path[i],radius=Math.min(6,gap(bend,path[i-1])/3,gap(bend,path[i+1])/3);
              const entry=toward(bend,path[i-1],radius),exit=toward(bend,path[i+1],radius);
              ctx.lineTo(entry.x,entry.y);
              ctx.quadraticCurveTo(bend.x,bend.y,exit.x,exit.y);
            }
            ctx.lineTo(shaftEnd.x,shaftEnd.y);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);ctx.fillStyle=color;ctx.strokeStyle='#0a0f0c';ctx.lineWidth=2;
        ctx.beginPath();ctx.moveTo(q.x,q.y);ctx.lineTo(q.x-head*Math.cos(angle-.55),q.y-head*Math.sin(angle-.55));ctx.lineTo(q.x-head*Math.cos(angle+.55),q.y-head*Math.sin(angle+.55));ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
      };
      const movementArrow=actorColor=>{
        if(f.route?.blocked)return;
        const path=[point(f.origin),...(f.route?.bends||[]).map(point),point(f.actor)];
        // Remove bends hidden under the two rings before clipping the shaft.
        const trim=r=>{
          while(path.length>2&&gap(path[0],path[1])<=r)path.splice(1,1);
          if(gap(path[0],path[1])<=r)return false;
          path[0]=toward(path[0],path[1],r);
          return true;
        };
        const shortMove=()=>line(f.origin,f.actor,actorColor,false,true);
        if(!trim(path[0].r))return shortMove();
        path.reverse();
        if(!trim(path[0].r+3))return shortMove();
        path.reverse();
        const length=path.slice(1).reduce((sum,p,i)=>sum+gap(path[i],p),0);
        // Reach the destination early enough to hold the full arrow on screen.
        const revealed=length*Math.min(1,progress/.78);
        let left=revealed;
        if(left<2)return;
        const visible=[path[0]];
        for(let i=1;i<path.length&&left>0;i++){
          const a=path[i-1],b=path[i],d=gap(a,b);
          if(d<.01)continue;
          visible.push(left<d?toward(a,b,left):b);
          left-=d;
        }
        const q=visible.at(-1),prev=visible.at(-2);
        if(!prev)return;
        const angle=Math.atan2(q.y-prev.y,q.x-prev.x);
        strokeArrow(visible,q,angle,actorColor,f.route?.teleport,Math.min(19,revealed/2),null);
      };
      const red='#ff4545';
      const targetLock=(p,amount)=>{
        const q=point(p),r=q.r+5+(1-amount)*13,leg=Math.max(6,r*.42);
        ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
        for(const [width,color] of [[6,'#101512'],[3,red]]){
          ctx.lineWidth=width;ctx.strokeStyle=color;ctx.beginPath();
          for(const x of [-1,1])for(const y of [-1,1]){
            ctx.moveTo(q.x+x*(r-leg),q.y+y*r);ctx.lineTo(q.x+x*r,q.y+y*r);ctx.lineTo(q.x+x*r,q.y+y*(r-leg));
          }
          ctx.stroke();
        }
        ctx.restore();
      };
      const fire=(actor,shot,amount)=>{
        const p=point(actor),q=point(shot.target),dx=q.x-p.x,dy=q.y-p.y,distance=Math.hypot(dx,dy);
        if(distance<2)return;
        const ux=dx/distance,uy=dy/distance,style=firingStyle(shot.weapon);
        // The arrow and every weapon layer share one endpoint. Keep the
        // original curved arrow when the bases leave no room for a beam.
        const start=p.r,tipDistance=distance-q.r-3;
        if(tipDistance-start<=1){line(actor,shot.target,red,false,true);return;}
        const headSize=Math.min(19,(tipDistance-start)/2);
        const end=tipDistance-shaftInset(headSize);
        const at=d=>({x:p.x+ux*d,y:p.y+uy*d});
        const muzzle=at(start),tip=at(end),arrowTip=at(tipDistance);
        ctx.save();ctx.lineCap='butt';ctx.strokeStyle=style.glow;
        // A coloured aura distinguishes energy weapons without changing the
        // direction or the red firing arrow common to every weapon.
        if(style.kind==='beam'||style.kind==='pulse'){
          ctx.globalAlpha=.28+.16*Math.sin(Math.PI*amount);ctx.lineWidth=style.kind==='pulse'?13:10;
          ctx.beginPath();ctx.moveTo(muzzle.x,muzzle.y);ctx.lineTo(tip.x,tip.y);ctx.stroke();
        }else if(style.kind==='flame'){
          ctx.fillStyle=style.glow;ctx.globalAlpha=.20+.15*Math.sin(Math.PI*amount);
          const spread=Math.min(25,(end-start)*.16);
          ctx.beginPath();ctx.moveTo(muzzle.x,muzzle.y);ctx.lineTo(tip.x-uy*spread,tip.y+ux*spread);ctx.lineTo(tip.x+uy*spread,tip.y-ux*spread);ctx.closePath();ctx.fill();
        }
        ctx.globalAlpha=1;
        // Fixed red arrowhead at the target end; tracer pulses travel in
        // exactly the same shooter-to-target direction.
        strokeArrow([muzzle,arrowTip],arrowTip,Math.atan2(dy,dx),red,false,headSize,null);
        const pulseCount=style.kind==='tracer'?3:1;
        for(let i=0;i<pulseCount;i++){
          const t=Math.max(0,Math.min(1,amount*1.35-i*.14));
          const head=at(start+(end-start)*t),tail=at(Math.max(start,start+(end-start)*t-20));
          ctx.strokeStyle=style.kind==='tracer'?'#ff9c9c':style.glow;ctx.lineWidth=style.kind==='pulse'?5:3;
          ctx.beginPath();ctx.moveTo(tail.x,tail.y);ctx.lineTo(head.x,head.y);ctx.stroke();
        }
        // Brief local muzzle flash, never at the defending miniature.
        const flash=Math.max(0,1-amount*2.5);
        if(flash>0&&end-start>18){
          ctx.globalAlpha=.8*flash;ctx.strokeStyle='#fff0c4';ctx.lineWidth=3;
          for(let i=0;i<6;i++){
            const angle=i*Math.PI/3,cos=Math.cos(angle),sin=Math.sin(angle);
            ctx.beginPath();ctx.moveTo(muzzle.x+cos*3,muzzle.y+sin*3);ctx.lineTo(muzzle.x+cos*(8+8*flash),muzzle.y+sin*(8+8*flash));ctx.stroke();
          }
        }
        ctx.restore();
      };
      const damageLabels=[];
      const floatingLabel=(q,text,color,size,amount,rings=[])=>{
        ctx.save();ctx.font='700 '+size+'px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        const half=ctx.measureText(text).width/2+4;
        const x=Math.max(area.x+half,Math.min(area.x+area.w-half,q.x));
        let y=Math.max(area.y+18,q.y-q.r-8-amount*13);
        const conflicts=yy=>damageLabels.some(p=>Math.abs(p.y-yy)<size+7&&Math.abs(p.x-x)<p.half+half);
        if(rings.length){
          // Prefer the nearest free row above or below this miniature.
          const clear=yy=>yy>=area.y+18&&yy<=area.y+area.h-18&&!conflicts(yy)&&
            rings.every(p=>Math.abs(p.x-x)>half+p.r+4||Math.abs(p.y-yy)>=p.r+size/2+6);
          for(let offset=q.r+size/2+7;offset<area.h;offset+=size+8){
            if(clear(q.y-offset)){y=q.y-offset;break;}
            if(clear(q.y+offset)){y=q.y+offset;break;}
          }
        }else if(conflicts(y)){
          const center=y;
          for(let i=1;i<8;i++){
            const above=center-i*(size+8),below=center+i*(size+8);
            if(above>=area.y+18&&!conflicts(above)){y=above;break;}
            if(below<=area.y+area.h-18&&!conflicts(below)){y=below;break;}
          }
        }
        damageLabels.push({x,y,half});
        ctx.strokeStyle='#101512';ctx.lineWidth=5;ctx.strokeText(text,x,y);
        ctx.fillStyle=color;ctx.fillText(text,x,y);ctx.restore();
      };
      const impact=(shot,amount)=>{
        const q=point(shot.target),known=Number.isFinite(shot.damage);
        const eliminated=shot.eliminated===true||(f.casualties||[]).some(p=>Math.hypot(p.x-shot.target.x,p.y-shot.target.y)<.001);
        const confirmedHit=eliminated||known&&shot.damage>0;
        ctx.save();
        if(confirmedHit){
          const r=q.r+amount*24;
          ctx.globalAlpha=.8*(1-amount);ctx.strokeStyle='#ff9f54';ctx.lineWidth=3;ctx.beginPath();ctx.arc(q.x,q.y,r,0,Math.PI*2);ctx.stroke();
          ctx.strokeStyle='#ffe3ad';ctx.lineWidth=2;ctx.lineCap='round';
          for(let i=0;i<8;i++){
            const angle=i*Math.PI/4,cos=Math.cos(angle),sin=Math.sin(angle),inner=q.r*.6+amount*16,outer=inner+10;
            ctx.beginPath();ctx.moveTo(q.x+cos*inner,q.y+sin*inner);ctx.lineTo(q.x+cos*outer,q.y+sin*outer);ctx.stroke();
          }
        }
        ctx.globalAlpha=1;
        floatingLabel(q,eliminated?'Eliminated':known?(shot.damage>0?'−'+shot.damage:'NO DAMAGE'):'DAMAGE NOT RECORDED',
          eliminated?'#e8f7ef':known&&shot.damage>0?'#ff6969':known?'#e8f7ef':'#ffd37f',!eliminated&&known&&shot.damage>0?26:16,amount);
        ctx.restore();
      };
      const breachEffect=(breach,phase,amount)=>{
        // Never substitute the acting miniature for a missing terrain
        // target. A legacy sarcophagus can be registered from the photograph;
        // if registration fails, show the result without a false impact.
        const p=breach.target,known=Boolean(p),gold='#ffdf72',isSarcophagus=breach.kind==='sarcophagus';
        const q=known?point(p):{x:area.x+area.w/2,y:area.y+42,r:0};
        if(phase==='breach-target'){
          if(known){
            if(!isSarcophagus)line(f.actor,p,gold,false,true);
            ring(p,isSarcophagus?red:gold);
          }
          return;
        }
        if(phase==='breach-impact'){
          if(!known)return;
          ctx.save();
          const r=q.r+5+amount*35;
          for(const [width,color] of [[9,'#101512'],[4,'#ffae52']]){
            ctx.strokeStyle=color;ctx.lineWidth=width;ctx.globalAlpha=1-amount*.65;
            ctx.beginPath();ctx.arc(q.x,q.y,r,0,Math.PI*2);ctx.stroke();
          }
          ctx.globalAlpha=1-amount*.75;ctx.lineCap='round';
          for(let i=0;i<12;i++){
            const angle=i*Math.PI/6+(i%2)*.18,cos=Math.cos(angle),sin=Math.sin(angle),d=q.r*.5+amount*(25+i%3*8);
            ctx.strokeStyle=i%2?'#fff0c4':'#ff9f54';ctx.lineWidth=3;
            ctx.beginPath();ctx.moveTo(q.x+d*cos,q.y+d*sin);ctx.lineTo(q.x+(d+10)*cos,q.y+(d+10)*sin);ctx.stroke();
          }
          ctx.restore();
          return;
        }
        const hasProgress=Number.isFinite(breach.before)&&Number.isFinite(breach.after);
        const destroyed=isSarcophagus&&hasProgress&&breach.after>=20;
        if(known)ring(p,'#77f4aa');
        const message=isSarcophagus?(hasProgress?'+'+Math.max(0,breach.after-breach.before)+' DP · '+breach.after+'/20': 'Sarcophagus Damaged'):'WALL BREACHED';
        floatingLabel(q,message,'#77f4aa',20,amount);
        if(destroyed)floatingLabel({x:q.x,y:q.y+30,r:q.r},'DESTROYED','#ffdf72',18,amount);
      };
      const skull=p=>{
        const q=point(p),r=Math.max(q.r,24),ink='#101512',bone='#f5f7ef';
        // A compact, high-contrast death marker. Draw the classic skull
        // silhouette and two separate knuckled bones, not a platform emoji.
        ctx.save();ctx.translate(q.x,q.y);ctx.scale(r/24,r/24);
        ctx.fillStyle=ink;ctx.beginPath();ctx.arc(0,0,24,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=bone;ctx.strokeStyle=bone;ctx.lineWidth=3.8;ctx.lineCap='round';
        for(const side of [-1,1]){
          const ax=-13*side,ay=5,bx=13*side,by=16;
          ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.stroke();
          // Two rounded knuckles on each bone end, perpendicular to its shaft.
          const length=Math.hypot(bx-ax,by-ay),nx=-(by-ay)/length*1.8,ny=(bx-ax)/length*1.8;
          for(const [x,y] of [[ax,ay],[bx,by]])for(const sign of [-1,1]){
            ctx.beginPath();ctx.arc(x+nx*sign,y+ny*sign,2.6,0,Math.PI*2);ctx.fill();
          }
        }
        // Rounded cranium, tapered cheeks, distinct squared jaw and teeth.
        ctx.beginPath();ctx.moveTo(0,-19);
        ctx.bezierCurveTo(-8.8,-19,-14,-13.6,-14,-6.5);
        ctx.bezierCurveTo(-14,-1.6,-11,1.2,-8,2.5);
        ctx.lineTo(-8,6);ctx.quadraticCurveTo(-8,8,-6,8);
        ctx.lineTo(6,8);ctx.quadraticCurveTo(8,8,8,6);ctx.lineTo(8,2.5);
        ctx.bezierCurveTo(11,1.2,14,-1.6,14,-6.5);
        ctx.bezierCurveTo(14,-13.6,8.8,-19,0,-19);ctx.closePath();
        ctx.strokeStyle=ink;ctx.lineWidth=2.3;ctx.lineJoin='round';ctx.stroke();ctx.fill();
        ctx.fillStyle=ink;
        for(const side of [-1,1]){
          ctx.beginPath();ctx.ellipse(side*5.6,-7.5,4.2,3.6,side*.18,0,Math.PI*2);ctx.fill();
        }
        ctx.beginPath();ctx.moveTo(0,-2);ctx.lineTo(-2.3,2.2);ctx.lineTo(2.3,2.2);ctx.closePath();ctx.fill();
        for(const x of [-4,0,4])ctx.fillRect(x-.7,4,1.4,4.2);
        ctx.restore();
      };
      if(!slide.title&&f){
        const actorColor=f.side==='npo'?'#77f4aa':'#86ceff';
        if(slide.phase==='reinforcements'){
          const arrivals=aligned(f)?(f.arrivals||[]):[];
          for(const p of arrivals)ring(p,'#77f4aa');
          if(f.actionId==='reinforcements'){
            const rings=arrivals.map(point).sort((a,b)=>a.y-b.y);
            for(const q of rings)floatingLabel(q,'Reinforcement','#f1fff7',22,0,rings);
          }else if(arrivals.length){
            const top=arrivals.reduce((a,b)=>a.y<b.y?a:b);
            floatingLabel(point(top),'New NPOs','#f1fff7',22,0);
          }
        }else if(slide.phase==='origin')ring(f.origin,actorColor);
        else if(slide.phase==='route'){
          movementArrow(actorColor);
          ring(f.origin,actorColor);ring(f.actor,'#ffdf72');
        }else if(slide.phase==='arrival'||slide.phase==='activation')ring(f.actor,actorColor);
        else if(['target-lock','fire','impact'].includes(slide.phase)){
          for(const shot of slide.shots||[]){
            if(slide.phase==='fire')fire(f.actor,shot,progress);
            if(slide.phase==='impact')impact(shot,progress);
            targetLock(shot.target,slide.phase==='target-lock'?progress:1);
          }
          ring(f.actor,actorColor);
        }else if(['breach-target','breach-impact','breach-result'].includes(slide.phase)){
          breachEffect(slide.breach,slide.phase,progress);
          ring(f.actor,actorColor);
        }else if(slide.phase==='incapacitated'){for(const casualty of f.casualties||[])skull(casualty);}
        else if(slide.phase!=='aftermath'&&(f.status!=='unaligned'||slide.photo)&&(!movement(f)||aligned(f))){
          for(const target of f.targets||[]){line(f.actor,target,'#ff8585',true);ring(target,'#ff8585');}
          ring(f.actor,actorColor);
        }
      }
    }else{
      label(ctx,'Photograph unavailable',50,Math.round(H/2),W-100,30,'#a8bcb0',true);
    }
    label(ctx,slide.title?'TOMB WORLD · BATTLE RECAP':'TURNING POINT '+(f?.turn||'?'),24,16,W-48,21,'#77f4aa',true);
    label(ctx,slide.title?options.missionName:arrivalEvent(f)?(f.actionName||'Reinforcements Arrived'):(f?.actorName||'')+' · '+(f?.actionName||''),24,H-88,W-48,32,'#f1fff7',true);
    const detail=slide.title?(f?.actionId==='setup'?'Mission deployment':'First recorded battlefield photo'):(f?.summary||'')+(slide.breach&&!slide.breach.target?'  ·  BREACH LOCATION NOT RECORDED':slide.breach?.recovered?'  ·  OBJECTIVE POSITION ESTIMATED':'')+(f?.eliminationInferred&&['impact','incapacitated'].includes(slide.phase)?'  ·  REMOVAL DETECTED IN PHOTO':'')+(Number.isFinite(f?.apBefore)?'  ·  '+f.apBefore+' → '+f.apRemaining+' AP':'');
    const photoWarning=!slide.photo&&({ 'last-known':'Last confirmed photo',unaligned:'Unaligned camera photo',unavailable:'Camera photo unavailable' }[f?.status]);
    label(ctx,detail+(photoWarning?' · '+photoWarning:''),24,H-47,W-48,20,'#b9d0c4');
    ctx.restore();
  }
  function recorderOptions(){
    if(typeof global.MediaRecorder!=='function')throw Error('This browser does not support video recording.');
    const types=['video/mp4;codecs=avc1.420032,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
    const mimeType=types.find(type=>global.MediaRecorder.isTypeSupported(type));
    if(!mimeType)throw Error('No supported video recording format is available in this browser.');
    return {mimeType,videoBitsPerSecond:VIDEO_BITRATE,audioBitsPerSecond:128000};
  }
  // Must be invoked directly from the Create Video button for iOS audio permission.
  async function createVideo(id,options,{signal,onProgress=()=>{}}={}){
    const AudioContext=global.AudioContext||global.webkitAudioContext;
    if(!AudioContext)throw Error('Audio mixing is not supported by this browser.');
    const format=recorderOptions(),canvas=document.createElement('canvas');
    canvas.width=VIDEO_WIDTH;canvas.height=VIDEO_HEIGHT;
    if(!canvas.captureStream)throw Error('Canvas video capture is not supported by this browser.');
    const audio=new AudioContext();
    let stream,recorder,sources=[],cancelListener,visibilityListener,timer,recorderError,wakeLock;
    const bounded=async(promise,ms,message)=>{
      let timeout;
      try{return await Promise.race([promise,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error(message)),ms);})]);}
      finally{clearTimeout(timeout);}
    };
    const clockError='Audio playback stalled. Keep this tab visible, stop other audio and retry Create Video. Your recap is saved.';
    try{
      await bounded(audio.resume(),8000,clockError);check(signal);
      try{wakeLock=await navigator.wakeLock?.request('screen');}catch{}
      check(signal);
      onProgress({phase:'Preparing photographs and narration',fraction:0});
      const [frames,manifest,ambient,endImage,introImage]=await Promise.all([
        load(id),get(AUDIO+'narration-manifest.json',signal),get(AUDIO+'ambient-config.json',signal),options.outcome==='draw'?null:image('Assets/Images/'+options.outcome+'.png'),image('Assets/Images/recap-intro.jpg')
      ]);
      if(!frames.length)throw Error('No recorded battle actions are available.');
      const entries=Object.values(manifest.entries||{});
      const intro=entries.find(e=>e.category==='mission-intro'&&e.missionId===options.missionId&&e.available);
      const ending=entries.find(e=>e.category==='outcome'&&e.missionId===options.missionId&&e.outcome===options.outcome&&e.available);
      if(options.missionId!=='betrayal'&&(!intro?.file||!ending?.available||!ending.file))throw Error('The mission intro or endgame narration is unavailable.');
      const [introBuffer,endBuffer,background]=await Promise.all([intro?.file?decode(audio,intro.file,signal):audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate),ending?.file?decode(audio,ending.file,signal):audio.createBuffer(1,audio.sampleRate*3,audio.sampleRate),decode(audio,ambient.file,signal)]);
      check(signal);
      // Decode only the images needed for older attacks, using a small cache
      // so long recaps do not retain full-size photos in memory.
      const pixels=new Map();
      const readPhoto=async photo=>{
        check(signal);
        if(pixels.has(photo))return pixels.get(photo);
        try{
          const im=await image(photo);
          const sample=document.createElement('canvas');
          sample.width=600;sample.height=Math.round(600*im.height/im.width);
          const ctx=sample.getContext('2d',{willReadFrequently:true});
          ctx.drawImage(im,0,0,sample.width,sample.height);
          const data=ctx.getImageData(0,0,sample.width,sample.height);
          pixels.set(photo,data);if(pixels.size>6)pixels.delete(pixels.keys().next().value);
          return data;
        }catch{return null;}
      };
      const resolvedFrames=await recoverLegacyEliminations(frames,readPhoto);
      pixels.clear();check(signal);
      const plan=timeline(resolvedFrames,introBuffer.duration,endBuffer.duration),context=canvas.getContext('2d');
      const playEffects=await prepareEffects(audio,plan.slides,signal);
      // Recover legacy sarcophagus targets once per action, before recording
      // starts. All four slides share the same breach object; the archive
      // itself is left untouched and can be rendered again on a newer release.
      const recover=global.TombWorldReconTracking?.recoverRecapSarcophagus;
      if(recover)for(const slide of plan.slides){
        if(slide.phase!=='breach-target'||slide.breach?.kind!=='sarcophagus'||slide.breach.target||!slide.photo)continue;
        check(signal);
        try{
          const photo=await image(slide.photo),target=recover(photo,slide.frame.actor);
          if(target){slide.breach.target=target;slide.breach.recovered=true;}
        }catch(error){console.warn('[Battle recap] Could not register legacy objective:',error);}
      }
      check(signal);
      // Decode one photograph ahead. Consecutive stages sharing a photograph
      // share its decoded image too; an origin and route must never race decoding.
      let cachedPhoto,cachedImage;
      const getImage=slide=>{
        const photo=slide?.photo||slide?.frame?.photo;
        if(photo===cachedPhoto&&cachedImage)return cachedImage;
        cachedPhoto=photo;cachedImage=photo?image(photo).catch(()=>null):Promise.resolve(null);
        return cachedImage;
      };
      let currentImage=await getImage(plan.slides[0]),nextImage=getImage(plan.slides[1]);
      const date=battleDate(frames),drawIntro=()=>paintIntro(context,introImage,options.missionName,date);
      drawIntro();
      const dest=audio.createMediaStreamDestination();
      const voice=audio.createGain();voice.gain.value=1;voice.connect(dest);
      const bed=audio.createGain();bed.connect(dest);
      // Keep a silent hardware output path for browsers that suspend an
      // export-only audio graph. Only the recorder gets the audible mix.
      const silent=audio.createGain();silent.gain.value=0;
      bed.connect(silent);voice.connect(silent);silent.connect(audio.destination);
      if(audio.state!=='running')await bounded(audio.resume(),8000,clockError);
      const introSource=audio.createBufferSource(),endSource=audio.createBufferSource(),ambientSource=audio.createBufferSource();
      sources=[introSource,endSource,ambientSource];
      introSource.buffer=introBuffer;endSource.buffer=endBuffer;ambientSource.buffer=background;ambientSource.loop=true;
      ambientSource.loopStart=Number(ambient.loopStartSeconds)||0;
      if(ambient.loopEndSeconds>ambientSource.loopStart)ambientSource.loopEnd=ambient.loopEndSeconds;
      introSource.connect(voice);endSource.connect(voice);ambientSource.connect(bed);
      stream=canvas.captureStream(24);
      for(const track of dest.stream.getAudioTracks())stream.addTrack(track);
      recorder=new MediaRecorder(stream,format);
      const chunks=[];
      const stopped=new Promise((resolve,reject)=>{
        recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        recorder.onstop=()=>resolve();
        recorder.onerror=e=>{recorderError=e.error||Error('Video encoder failed.');reject(recorderError);};
      });
      // Do not leave a rejected encoder promise unhandled while awaiting a frame.
      stopped.catch(()=>{});
      cancelListener=()=>{if(recorder.state!=='inactive')recorder.stop();};
      signal?.addEventListener('abort',cancelListener,{once:true});
      visibilityListener=()=>{if(document.hidden){recorderError=Error('Keep this page open and visible while creating the video. Please retry.');cancelListener();}};
      document.addEventListener('visibilitychange',visibilityListener);
      check(signal);if(document.hidden)throw Error('Keep this page visible while creating the video.');
      recorder.start(1000);
      const start=audio.currentTime+.05,normal=Number(ambient.normalGain)||.22,duck=Number(ambient.duckGain)||.055;
      bed.gain.setValueAtTime(duck,start);
      bed.gain.setValueAtTime(duck,start+introBuffer.duration);
      bed.gain.linearRampToValueAtTime(normal,start+introBuffer.duration+.3);
      ambientSource.start(start);introSource.start(start);
      const verify=()=>{check(signal);if(recorderError)throw recorderError;};
      const sleep=ms=>new Promise(resolve=>{timer=setTimeout(resolve,ms);});
      // Do not derive the slide index from elapsed audio time. Slow decoding or
      // a busy iOS browser can jump across multiple 750 ms stages. Always paint
      // each slide, start its own hold clock *after* painting, then advance once.
      // Keep audio running and move the ending narration with the actual video.
      let plannedElapsed=0,total=plan.total;
      const hold=async(draw,duration,index,notBefore=0,animated=false)=>{
        verify();draw(0);
        const began=Math.max(notBefore,audio.currentTime),deadline=began+duration;
        total=Math.max(total,began-start+plan.total-plannedElapsed);
        playEffects(index,began,dest,start+introBuffer.duration);
        let lastTime=audio.currentTime,lastTick=performance.now(),retried=false;
        while(audio.currentTime<deadline){
          verify();
          if(audio.currentTime>lastTime){
            lastTime=audio.currentTime;lastTick=performance.now();retried=false;
          }else if(performance.now()-lastTick>8000)throw Error(clockError);
          else if(!retried&&performance.now()-lastTick>1500){
            retried=true;
            if(audio.state==='running')await bounded(audio.suspend(),2000,clockError);
            await bounded(audio.resume(),3000,clockError);
          }
          const elapsed=Math.max(0,audio.currentTime-start);
          onProgress({phase:'Creating battle recap video',fraction:Math.min(1,(plannedElapsed+Math.max(0,audio.currentTime-began))/plan.total),elapsed,total,slideIndex:index,slideStart:began-start});
          await sleep(Math.max(1,Math.min(animated?42:80,(deadline-audio.currentTime)*1000)));
          verify();
          if(audio.currentTime<deadline)draw(Math.max(0,Math.min(1,(audio.currentTime-began)/duration)));
        }
        plannedElapsed+=duration;
      };
      await hold(drawIntro,plan.introDuration,-1,start);
      for(let index=0;index<plan.slides.length;index++){
        if(index){
          currentImage=await nextImage;verify();
          nextImage=getImage(plan.slides[index+1]);
        }
        const slide=plan.slides[index];
        await hold(progress=>paint(context,slide,currentImage,options,progress),slide.duration,index,0,['route','target-lock','fire','impact','breach-impact','breach-result'].includes(slide.phase));
      }
      verify();
      const drawOutcome=()=>{
        // Match the native 3:2 outcome art, full screen with no crop.
        context.imageSmoothingEnabled=true;context.imageSmoothingQuality='high';
        context.fillStyle='#000';context.fillRect(0,0,canvas.width,canvas.height);
        if(!endImage){
          context.textAlign='center';context.font='bold 72px sans-serif';context.fillStyle='#efd290';
          context.fillText('MISSION DRAW',canvas.width/2,canvas.height/2);return;
        }
        const area=fit(endImage,0,0,canvas.width,canvas.height);context.drawImage(endImage,area.x,area.y,area.w,area.h);
      };
      const now=audio.currentTime,endAt=now+.25,endDuration=plan.total-plan.endStart;
      const introFade=Math.max(0,Math.min(1,(now-start-introBuffer.duration)/.3));
      bed.gain.cancelScheduledValues(now);
      bed.gain.setValueAtTime(duck+(normal-duck)*introFade,now);
      bed.gain.linearRampToValueAtTime(duck,endAt);
      bed.gain.setValueAtTime(duck,endAt+endDuration-.3);
      bed.gain.linearRampToValueAtTime(0,endAt+endDuration);
      endSource.start(endAt);
      await hold(drawOutcome,endDuration,plan.slides.length,endAt);
      const duration=audio.currentTime-start;
      recorder.stop();await bounded(stopped,20000,'Video encoding timed out. Retry Create Video.');check(signal);
      const type=recorder.mimeType||format.mimeType,blob=new Blob(chunks,{type});
      if(!blob.size)throw Error('The encoder produced an empty video.');
      const ext=type.includes('mp4')?'mp4':'webm',url=URL.createObjectURL(blob);urls.add(url);
      return {url,blob,extension:ext,duration,frames:frames.length,missing:frames.filter(f=>!f.photo).length};
    }finally{
      clearTimeout(timer);
      if(cancelListener)signal?.removeEventListener('abort',cancelListener);
      if(visibilityListener)document.removeEventListener('visibilitychange',visibilityListener);
      if(recorder&&recorder.state!=='inactive')recorder.stop();
      for(const s of sources){try{s.stop();}catch{}}
      stream?.getTracks().forEach(track=>track.stop());
      await wakeLock?.release().catch(()=>{});
      await bounded(audio.close(),2000,clockError).catch(()=>{});
    }
  }
  global.TombWorldRecap={casualtyKeys,shootingDetails,record,load,listArchives,settle,newId,reset,release,createVideo,busy:()=>pending>0,storageLimited:()=>dbError};
})(typeof window==='undefined'?globalThis:window);
