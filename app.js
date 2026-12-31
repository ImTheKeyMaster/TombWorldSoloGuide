(() => {
  'use strict';

  const STORAGE_KEY = 'tombWorldBattleGuide.v1';
  const RECAP_METADATA_KEY = 'tombWorldBattleRecapMetadata.v1';
  const EXPERIMENTAL_FEATURES_KEY = 'tombWorldSolo.experimentalFeatures.v1';
  const CAMERA_PREFERENCE_KEY = 'tombWorldSolo.cameraEnabled.v1';
  let cameraEnabled=false;
  try{cameraEnabled=localStorage.getItem(CAMERA_PREFERENCE_KEY)==='true';}catch{/* Opt in explicitly when storage is unavailable. */}
  document.documentElement.dataset.camera=cameraEnabled?'on':'off';
  const APP_VERSION = '11.3.3';
  const DICE_ROLL_ANIMATION_MS = 750;
  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof window.MediaMetadata === 'function') {
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: 'Tomb World Battle Guide',
        artwork: [
          {src:'Assets/icon-192.png',sizes:'192x192',type:'image/png'},
          {src:'Assets/icon-512.png',sizes:'512x512',type:'image/png'},
          {src:'Assets/icon-1024.png',sizes:'1024x1024',type:'image/png'}
        ]
      });
    } catch (error) {
      console.warn('[Media Session] Now Playing artwork could not be initialized.', error);
    }
  }
  const TombWorldNarration=window.TombWorldNarration||Object.freeze({
    init:()=>Promise.resolve(),unlock:()=>Promise.resolve(false),activateFromGesture:()=>Promise.resolve(false),playMissionIntro:()=>Promise.resolve(false),playEvent:()=>Promise.resolve(false),playGradeEscalation:()=>Promise.resolve(false),playOutcome:()=>Promise.resolve(false),playDeadlyEncounter:()=>Promise.resolve(false),replayLast:()=>Promise.resolve(false),startNarration:()=>Promise.resolve(false),stop:()=>{},setPreferenceEnabled:()=>{},isPreferenceEnabled:()=>true,setMasterEnabled:()=>{},isMasterEnabled:()=>true,isPlaybackEnabled:()=>true,setVolumeMultiplier:()=>{},canReplay:()=>false
  });
  const TombWorldAmbient=window.TombWorldAmbient||Object.freeze({init:()=>Promise.resolve(false),playFromGesture:()=>Promise.resolve(false),setActive:()=>{},setVolumeMultiplier:()=>{},stop:()=>{},reset:()=>{},removeGestureRecovery:()=>{}});
  function createDiceSfxFallback(){
    const preferenceKey='tombWorldBattleGuide.diceRollEnabled';
    let preferenceEnabled=true;
    try{preferenceEnabled=localStorage.getItem(preferenceKey)!=='false';}
    catch{/* Missing storage keeps the documented default-on behavior. */}
    return Object.freeze({
      init:()=>Promise.resolve(false),activateFromGesture:()=>Promise.resolve(false),play:()=>Promise.resolve(false),
      setPreferenceEnabled:enabled=>{
        preferenceEnabled=Boolean(enabled);
        try{localStorage.setItem(preferenceKey,String(preferenceEnabled));}
        catch{/* The fallback preference remains active for this session. */}
      },
      isPreferenceEnabled:()=>preferenceEnabled,setMasterEnabled:()=>{},setVolumeMultiplier:()=>{},stop:()=>{}
    });
  }
  const TombWorldDiceSfx=window.TombWorldDiceSfx||createDiceSfxFallback();
  const OPERATIVE_STATUS_PREFERENCE_KEY = 'tombWorldBattleGuide.showOperativeStatus';
  const AMBIENT_ENABLED_PREFERENCE_KEY = 'tombWorldBattleGuide.ambientEnabled';
  const GAME_VOLUME_PREFERENCE_KEY = 'tombWorldBattleGuide.gameVolume';
  const BACKGROUND_MANIFEST_PATH = 'Assets/Images/Backgrounds/manifest.json';
  const BACKGROUND_IMAGE_PATH = 'Assets/Images/Backgrounds/';
  const WEAPON_RULE_HANDLERS = Object.freeze({
    'dimensional-banishment':{mode:'automatic',phase:'after-attack'},
    hot:{mode:'automatic',phase:'after-weapon-use'},
    severe:{mode:'automatic',phase:'after-attack-roll'},
    'piercing-crits':{mode:'automatic',phase:'before-defense-roll'},
    stun:{mode:'automatic',phase:'after-attack-roll'},
    'seek-light':{mode:'tabletop-check',phase:'target-selection'},
    blast:{mode:'guided',phase:'secondary-targets'},
    torrent:{mode:'guided',phase:'secondary-targets'},
    shock:{mode:'guided',phase:'fight-resolution'},
    piercing:{mode:'automatic',phase:'before-defense-roll'},
    lethal:{mode:'automatic',phase:'attack-roll'},
    balanced:{mode:'guided',phase:'attack-reroll'},
    ceaseless:{mode:'guided',phase:'attack-reroll'},
    rending:{mode:'automatic',phase:'after-attack-roll'},
    punishing:{mode:'automatic',phase:'after-attack-roll'},
    devastating:{mode:'automatic',phase:'after-attack-roll'},
    saturate:{mode:'automatic',phase:'before-defense-roll'},
    accurate:{mode:'automatic',phase:'attack-roll'},
    range:{mode:'tabletop-check',phase:'target-selection'}
  });
  const warnedUnsupportedWeaponRules=new Set();
  const warnedInvalidPiercingSummaries=new Set();
  const NPO_ACTION_TRANSITIONS = Object.freeze({
    AUTO_CONTINUE:'auto-continue',
    ACKNOWLEDGE:'acknowledge',
    COMPLETE_ACTIVATION:'complete-activation'
  });
  const ROUTINE_NPO_MOVEMENT_ACTIONS = new Set(['reposition','dash','charge','fall-back']);
  const {currentSaveVersion,migrateSaveDetailed,createPersistedSave,resetActiveBattle}=TombWorldPersistence;
  const DeadlyEncounters=TombWorldDeadlyEncounters;
  const EventEffects=TombWorldEventEffects;

let lastTouchEnd=0;
document.addEventListener('touchend',function(e){
  if(e.target?.closest?.('button, input, select, textarea, a, label, summary, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="menuitem"]'))return;
  const now=Date.now();
  if(now-lastTouchEnd<=300)e.preventDefault();
  lastTouchEnd=now;
},{passive:false});
  const MAX_NPOS = 10;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const app = $('#app');
  const appHeader = $('.app-header');
  const gameMenuBtn = $('#gameMenuBtn');
  const settingsBtn = $('#settingsBtn');
  const narrationSpeakerBtn=$('#narrationSpeakerBtn');
  const supportsInAppVolumeControl=()=>window.TombWorldAudioCapabilities?.supportsInAppVolumeControl()!==false;
  let pendingBoardSetupMissionIntro=null;
  let ambientEnabled=localStorage.getItem(AMBIENT_ENABLED_PREFERENCE_KEY)!=='false';
  function readPreferredGameVolume(){
    try{
      const saved=Number(localStorage.getItem(GAME_VOLUME_PREFERENCE_KEY));
      return Number.isFinite(saved)&&saved>=0.01&&saved<=1?saved:1;
    }catch{return 1;}
  }
  function writePreferredGameVolume(){
    try{localStorage.setItem(GAME_VOLUME_PREFERENCE_KEY,String(preferredGameVolume));}
    catch{/* Live volume control remains available when preference storage is unavailable. */}
  }
  let preferredGameVolume=readPreferredGameVolume();
  TombWorldNarration.setVolumeMultiplier(preferredGameVolume);
  TombWorldAmbient.setVolumeMultiplier(preferredGameVolume);
  TombWorldDiceSfx.setMasterEnabled(TombWorldNarration.isMasterEnabled());
  TombWorldDiceSfx.setVolumeMultiplier(preferredGameVolume);
  void TombWorldDiceSfx.init();
  void TombWorldAmbient.init();
  let appliedAmbientEnabled=TombWorldNarration.isMasterEnabled()&&ambientEnabled;
  let needsAudioGestureRecovery=false;
  let narrationGestureRecoveryRequired=false;
  let diceGestureRecoveryRequired=false;
  let audioRecoveryHandler=null;
  const gradeNarrationInFlight=new Set();
  function shouldAmbientBeActive(){
    return TombWorldNarration.isMasterEnabled()&&appliedAmbientEnabled&&Boolean(state.missionId)&&['setup','game'].includes(state.screen);
  }
  function reconcileAmbientActiveState(){TombWorldAmbient.setActive(shouldAmbientBeActive());}
  function removeAudioGestureRecovery(){
    if(audioRecoveryHandler)document.removeEventListener('click',audioRecoveryHandler,true);
    audioRecoveryHandler=null;
    needsAudioGestureRecovery=false;
  }
  function armAudioGestureRecovery(event){
    if(event?.detail?.category==='ambient')return;
    if(event?.detail?.category==='dice')diceGestureRecoveryRequired=true;
    needsAudioGestureRecovery=true;
    if(audioRecoveryHandler)return;
    audioRecoveryHandler=async()=>{
      if(!needsAudioGestureRecovery||!TombWorldNarration.isMasterEnabled()){removeAudioGestureRecovery();return;}
      await applySelectedAudioFromGesture(true);
    };
    document.addEventListener('click',audioRecoveryHandler,true);
  }
  async function applySelectedAudioFromGesture(recoveryOnly=false){
    if(!TombWorldNarration.isMasterEnabled()){removeAudioGestureRecovery();return false;}
    const attempts=[];
    if(TombWorldNarration.isPlaybackEnabled()&&(!recoveryOnly||narrationGestureRecoveryRequired))attempts.push({category:'narration',promise:TombWorldNarration.activateFromGesture()});
    if(TombWorldDiceSfx.isPreferenceEnabled()&&(!recoveryOnly||diceGestureRecoveryRequired))attempts.push({category:'dice',promise:TombWorldDiceSfx.activateFromGesture()});
    const results=await Promise.allSettled(attempts.map(attempt=>attempt.promise));
    reconcileAmbientActiveState();
    results.forEach((result,index)=>{
      const required=!(result.status==='fulfilled'&&result.value===true);
      if(attempts[index].category==='narration')narrationGestureRecoveryRequired=required;
      if(attempts[index].category==='dice')diceGestureRecoveryRequired=required;
    });
    if(!narrationGestureRecoveryRequired&&!diceGestureRecoveryRequired)removeAudioGestureRecovery();
    else if(attempts.length)armAudioGestureRecovery();
    if(!narrationGestureRecoveryRequired)void narrateVisibleGradeMilestone();
    return !narrationGestureRecoveryRequired;
  }
  function handleNarrationUsable(){
    narrationGestureRecoveryRequired=false;
    if(!diceGestureRecoveryRequired)removeAudioGestureRecovery();
    void narrateVisibleGradeMilestone();
  }
  function syncNarrationControls(){
    const masterEnabled=TombWorldNarration.isMasterEnabled();
    const narrationEnabled=TombWorldNarration.isPreferenceEnabled();
    narrationSpeakerBtn.classList.toggle('is-muted',!masterEnabled);
    const enabledIcon=narrationSpeakerBtn.querySelector('.narration-icon-enabled');
    const disabledIcon=narrationSpeakerBtn.querySelector('.narration-icon-disabled');
    enabledIcon.toggleAttribute('hidden',!masterEnabled);
    disabledIcon.toggleAttribute('hidden',masterEnabled);
    narrationSpeakerBtn.setAttribute('aria-label',`Master audio ${masterEnabled?'on':'off'}`);
    narrationSpeakerBtn.setAttribute('aria-pressed',String(masterEnabled));
    narrationSpeakerBtn.title=`Master audio ${masterEnabled?'on':'off'}`;
    const narrationToggle=globalThis.document?.querySelector('#narrationToggle');
    if(narrationToggle){
      narrationToggle.setAttribute('aria-checked',String(narrationEnabled));
      narrationToggle.querySelector('.ambient-toggle-state').textContent=narrationEnabled?'On':'Off';
    }
    const ambientToggle=globalThis.document?.querySelector('#ambientNoiseToggle');
    if(ambientToggle){
      ambientToggle.setAttribute('aria-checked',String(ambientEnabled));
      ambientToggle.querySelector('.ambient-toggle-state').textContent=ambientEnabled?'On':'Off';
    }
    const diceRollToggle=globalThis.document?.querySelector('#diceRollToggle');
    if(diceRollToggle){
      const diceRollEnabled=TombWorldDiceSfx.isPreferenceEnabled();
      diceRollToggle.setAttribute('aria-checked',String(diceRollEnabled));
      diceRollToggle.querySelector('.ambient-toggle-state').textContent=diceRollEnabled?'On':'Off';
    }
    const volumeSlider=globalThis.document?.querySelector('#gameVolume');
    if(volumeSlider){
      const percentage=masterEnabled?Math.round(preferredGameVolume*100):0;
      volumeSlider.value=String(percentage);
      volumeSlider.setAttribute('aria-valuetext',percentage===0?'Muted':`${percentage} percent`);
      volumeSlider.style?.setProperty?.('--volume-percent',`${percentage}%`);
    }
  }
  async function setGameAudioEnabled(enabled){
    TombWorldNarration.setMasterEnabled(enabled);
    TombWorldDiceSfx.setMasterEnabled(enabled);
    if(enabled){
      const diceActivation=TombWorldDiceSfx.activateFromGesture();
      appliedAmbientEnabled=ambientEnabled;
      reconcileAmbientActiveState();
      const narrationUnlock=applySelectedAudioFromGesture();
      const ambientPlayback=shouldAmbientBeActive()?TombWorldAmbient.playFromGesture():Promise.resolve(false);
      playPendingBoardSetupMissionIntro();
      void Promise.allSettled([diceActivation,narrationUnlock,ambientPlayback]);
    }else{
      appliedAmbientEnabled=false;
      TombWorldAmbient.stop();
      narrationGestureRecoveryRequired=false;
      diceGestureRecoveryRequired=false;
      TombWorldAmbient.removeGestureRecovery();
      removeAudioGestureRecovery();
    }
    syncNarrationControls();
  }
  function playPendingBoardSetupMissionIntro(){
    if(!pendingBoardSetupMissionIntro||state.screen!=='setup'||currentSetupStepId()!=='killzone'||!TombWorldNarration.isPlaybackEnabled())return false;
    const missionId=pendingBoardSetupMissionIntro;
    pendingBoardSetupMissionIntro=null;
    void TombWorldNarration.playMissionIntro(missionId,true);
    return true;
  }
  function clearPendingBoardSetupMissionIntro(){pendingBoardSetupMissionIntro=null;}
  function enterBoardSetup(){
    void TombWorldDiceSfx.activateFromGesture();
    pendingBoardSetupMissionIntro=state.missionId;
    playPendingBoardSetupMissionIntro();
  }
  narrationSpeakerBtn.addEventListener('click',async()=>{
    const enabled=!TombWorldNarration.isMasterEnabled();
    await setGameAudioEnabled(enabled);
  });
  function handleNarrationChange(){
    syncNarrationControls();
    const replay=$('#replayNarration');
    if(replay)replay.disabled=!TombWorldNarration.canReplay();
  }
  window.addEventListener('tombworldnarrationchange',handleNarrationChange);
  window.addEventListener('tombworldnarrationusable',handleNarrationUsable);
  window.addEventListener('tombworldaudiorecoveryrequired',armAudioGestureRecovery);
  const gameWorkspace = $('#gameWorkspace');
  const operativeStatusPanel = $('#operativeStatusPanel');
  const operativeStatusToggle = $('#operativeStatusToggle');
  const modal = $('#modal');
  const modalBody = $('#modalBody');
  const experimentalUiDialog = $('#experimentalUiDialog');
  const experimentalUiToggle = $('#experimentalUiToggle');
  const experimentalUiClose = $('#experimentalUiClose');
  const diceEntryDialog = $('#diceEntryDialog');
  const diceEntryTitle = $('#diceEntryTitle');
  const diceEntryRoller = $('#diceEntryRoller');
  const diceEntryInstruction = $('#diceEntryInstruction');
  const diceEntryResults = $('#diceEntryResults');
  const diceEntryProgress = $('#diceEntryProgress');
  const diceEntryKeypad = $('#diceEntryKeypad');
  const diceEntryUndo = $('#diceEntryUndo');
  const diceEntryCommit = $('#diceEntryCommit');
  const toast = $('#toast');
  const toastHome = toast.parentElement, toastMessage = $('#toastMessage');
  $('#dismissToast').addEventListener('click',hideToast);
  const importInput = $('#importInput');
  const updateNotice = $('#updateNotice');
  const updateAppBtn = $('#updateAppBtn');
  const gameBackground = $('#gameBackground');
  const matchMediaProvider=window.matchMedia||globalThis.matchMedia;
  const desktopBackgroundMedia = matchMediaProvider.call(window,'(hover: hover) and (pointer: fine) and (min-width: 769px)');
  let backgroundManifest=[];
  let loadedBackgroundFilename=null;
  let loadingBackgroundFilename=null;
  const operativeStatusMedia=matchMediaProvider.call(window,'(min-width: 900px) and (orientation: landscape), (min-width: 900px) and (hover: hover) and (pointer: fine)');
  let showOperativeStatusPreference=localStorage.getItem(OPERATIVE_STATUS_PREFERENCE_KEY)==='true';
  let operativeStatusResizeTimer=null;

  // Startup must settle even with an unreliable network. A controlled PWA
  // receives its cached resources from the service worker immediately; first
  // installs cannot be allowed to wait indefinitely for a partial response.
  async function fetchInitialGameData(path,timeoutMs=7500){
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),timeoutMs);
    try{
      const response=await fetch(path,{cache:'default',signal:controller.signal});
      if(!response.ok)return response;
      // Keep the deadline through the body, not just HTTP headers. The
      // returned response remains consumable by existing .json() callers.
      const body=await response.text();
      return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
    }finally{clearTimeout(timeout);}
  }
  async function loadBackgroundManifest(){
    try{
      const response=await fetchInitialGameData(BACKGROUND_MANIFEST_PATH,4500);
      if(!response.ok)throw new Error(`Unable to load background manifest (${response.status})`);
      const data=await response.json();
      backgroundManifest=Array.isArray(data.landscape)?data.landscape.filter(filename=>/^Landscape-\d{2,}\.png$/.test(filename)):[];
      if(!backgroundManifest.length)throw new Error('Background manifest has no landscape images.');
    }catch(error){
      backgroundManifest=[];
      console.warn('[Background] Landscape backgrounds are unavailable; using the standard background.',error);
    }
    return backgroundManifest;
  }

  function selectRandomLandscapeBackground(){
    return backgroundManifest[Math.floor(Math.random()*backgroundManifest.length)]||null;
  }

  function isValidLandscapeBackground(filename){
    return backgroundManifest.includes(filename);
  }

  function ensureGameBackgroundSelection(sourceState=state){
    const current=sourceState.backgroundSelection?.landscape;
    if(isValidLandscapeBackground(current))return current;
    const selected=selectRandomLandscapeBackground();
    if(!selected)return null;
    if(current)console.warn(`[Background] Saved landscape "${current}" is unavailable; selected a replacement.`);
    sourceState.backgroundSelection={landscape:selected};
    return selected;
  }

  function updateGameBackground(){
    const filename=['setup','game'].includes(state.screen)&&isValidLandscapeBackground(state.backgroundSelection?.landscape)
      ? state.backgroundSelection.landscape
      : null;
    const shouldDisplay=Boolean(filename&&desktopBackgroundMedia.matches);
    if(!filename){
      document.documentElement.classList.remove('desktop-game-background');
      return;
    }
    if(loadedBackgroundFilename===filename){
      if(shouldDisplay){
        gameBackground.style.backgroundImage=`url("${BACKGROUND_IMAGE_PATH}${filename}")`;
        document.documentElement.classList.add('desktop-game-background');
      }else document.documentElement.classList.remove('desktop-game-background');
      return;
    }
    if(loadingBackgroundFilename===filename)return;
    document.documentElement.classList.remove('desktop-game-background');
    loadingBackgroundFilename=filename;
    const image=new Image();
    image.onload=()=>{
      loadingBackgroundFilename=null;
      loadedBackgroundFilename=filename;
      if(!['setup','game'].includes(state.screen)||state.backgroundSelection?.landscape!==filename||!desktopBackgroundMedia.matches)return;
      gameBackground.style.backgroundImage=`url("${BACKGROUND_IMAGE_PATH}${filename}")`;
      document.documentElement.classList.add('desktop-game-background');
    };
    image.onerror=()=>{
      loadingBackgroundFilename=null;
      if(state.backgroundSelection?.landscape===filename)console.warn(`[Background] Could not load "${filename}"; using the standard background.`);
    };
    image.src=`${BACKGROUND_IMAGE_PATH}${filename}`;
  }

  if(desktopBackgroundMedia.addEventListener)desktopBackgroundMedia.addEventListener('change',updateGameBackground);
  else desktopBackgroundMedia.addListener?.(updateGameBackground);

  function isStandalonePwa(){
    return window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  }

  let checkForUpdates;
  function registerServiceWorker(){
    if(!('serviceWorker' in navigator))return;
    const standalonePwa=isStandalonePwa();
    let waitingWorker=null;
    let updateRequested=false;
    let offlineInstallPercent=0;
    let offlineInstallDismissTimer=null;
    const offlineInstallStatus=$('#offlineInstallStatus');
    const offlineInstallMessage=$('#offlineInstallMessage');
    const offlineInstallPercentText=$('#offlineInstallPercent');
    const offlineInstallProgress=$('#offlineInstallProgress');
    const offlineInstallProgressBar=$('span',offlineInstallProgress);
    const updateOfflineInstallStatus=data=>{
      if(!data||!Number.isFinite(data.completed)||!Number.isFinite(data.total)||data.total<=0)return;
      const calculated=Math.round((data.completed/data.total)*100);
      const percent=Math.max(offlineInstallPercent,Math.min(100,Math.max(0,Number.isFinite(data.percent)?data.percent:calculated)));
      offlineInstallPercent=percent;
      clearTimeout(offlineInstallDismissTimer);
      offlineInstallStatus.hidden=false;
      offlineInstallProgress.hidden=false;
      offlineInstallStatus.classList.toggle('complete',data.type==='OFFLINE_INSTALL_COMPLETE');
      offlineInstallMessage.textContent=data.type==='OFFLINE_INSTALL_COMPLETE'?'Ready for offline play':'Preparing for offline play…';
      offlineInstallPercentText.textContent=`${percent}%`;
      offlineInstallProgress.setAttribute('aria-valuenow',String(percent));
      offlineInstallProgressBar.style.width=`${percent}%`;
      if(data.type==='OFFLINE_INSTALL_COMPLETE')offlineInstallDismissTimer=setTimeout(()=>{offlineInstallStatus.hidden=true;},1800);
    };
    navigator.serviceWorker.addEventListener('message',event=>{
      if(!standalonePwa)return;
      if(['OFFLINE_INSTALL_START','OFFLINE_INSTALL_PROGRESS','OFFLINE_INSTALL_COMPLETE'].includes(event.data?.type))updateOfflineInstallStatus(event.data);
      if(event.data?.type==='OFFLINE_PACKAGE_READY')offlineInstallStatus.hidden=true;
      if(event.data?.type==='OFFLINE_INSTALL_ERROR'){
        clearTimeout(offlineInstallDismissTimer);
        offlineInstallStatus.classList.remove('complete');
        offlineInstallStatus.hidden=false;
        offlineInstallMessage.textContent=event.data.message||'Offline setup could not be completed. It will be retried next time.';
        offlineInstallPercentText.textContent='';
        offlineInstallProgress.hidden=true;
        offlineInstallDismissTimer=setTimeout(()=>{offlineInstallStatus.hidden=true;},4000);
      }
    });
    let registration,observed,lastCheck=0;
    const showUpdate=worker=>{
      waitingWorker=worker;
      updateNotice.hidden=false;
      updateAppBtn.disabled=false;
      const button=$('#checkForUpdates');
      if(button)button.textContent='Update App';
    };
    const watchInstallation=()=>{
      if(registration.waiting)showUpdate(registration.waiting);
      const worker=registration.installing;
      if(!worker||worker===observed)return;
      observed=worker;
      worker.addEventListener('statechange',()=>{
        if(worker.state==='installed'&&navigator.serviceWorker.controller)showUpdate(worker);
        if(worker.state==='redundant'&&worker===observed&&$('#checkForUpdates')){
          showToast('Update download failed. Check your connection and try again.');
        }
      });
    };
    const applyUpdate=()=>{
      if(updateRequested)return;
      updateRequested=true;
      updateAppBtn.disabled=true;
      if(!waitingWorker||waitingWorker.state==='activated'){
        window.location.reload();
        return;
      }
      waitingWorker.postMessage({type:'SKIP_WAITING'});
      setTimeout(()=>{
        if(!updateRequested)return;
        updateRequested=false;
        updateAppBtn.disabled=false;
        showToast('Update has not finished. Please try again.');
      },10000);
    };
    updateAppBtn.addEventListener('click',applyUpdate);
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if(updateRequested)window.location.reload();
      else if(waitingWorker)showUpdate(null);
    });
    const connect=async()=>{
      registration=await navigator.serviceWorker.register('./service-worker.js',{scope:'./',updateViaCache:'none'});
      registration.addEventListener('updatefound',watchInstallation);
      watchInstallation();
      if(standalonePwa)navigator.serviceWorker.ready.then(readyRegistration=>{
        setTimeout(()=>readyRegistration.active?.postMessage({type:'ENSURE_OFFLINE_PACKAGE'}),12000);
      });
    };
    const check=async manual=>{
      if(!navigator.onLine){
        if(manual)showToast('Connect to the internet to check for updates.');
        return;
      }
      if(!manual&&Date.now()-lastCheck<30000)return;
      lastCheck=Date.now();
      try{
        if(!registration)await connect();
        if(!registration.installing)await registration.update();
        watchInstallation();
        if(manual&&updateNotice.hidden)showToast(registration.installing?
          'Downloading the update. You’ll be notified when it’s ready.':
          'No new update found. Installed version '+APP_VERSION+'.');
      }catch{
        if(manual)showToast('Could not check for updates. Please try again.');
      }
    };
    checkForUpdates=async button=>{
      if(!updateNotice.hidden){closeModal();applyUpdate();return;}
      button.disabled=true;
      button.textContent='Checking…';
      try{await check(true);}
      finally{
        button.disabled=false;
        button.textContent=updateNotice.hidden?'Check for Updates':'Update App';
      }
    };
    window.addEventListener('online',()=>{lastCheck=0;void check(false);});
    window.addEventListener('pageshow',event=>{if(event.persisted)void check(false);});
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='visible')void check(false);
    });
    // Never delay offline startup or wait for the window load event.
    connect().then(()=>{if(navigator.serviceWorker.controller)void check(false);}).catch(()=>{});
  }

  registerServiceWorker();

  let missionManifest=null;
  let objectiveEngine=null;
  let objectiveDefinition=null;
  let missionOperationResolving=false;
  let weaponRuleResumePending=false;
  let missionDialogLocked=false;
  let missionLoadRequestId=0;
  const missionActivationStarts=new Set();
  async function loadMissionPack(){
    const manifestResponse=await fetchInitialGameData('Missions/manifest.json');
    if(!manifestResponse.ok)throw new Error(`Unable to load Missions/manifest.json (${manifestResponse.status})`);
    missionManifest=await manifestResponse.json();
    if(!Array.isArray(missionManifest.missions)||!missionManifest.missions.length)throw new Error('Mission manifest has no missions.');
    const loaded=await Promise.all(missionManifest.missions.map(async entry=>{
      const response=await fetchInitialGameData(`Missions/${entry.file}`);
      if(!response.ok)throw new Error(`Unable to load ${entry.file} (${response.status})`);
      return response.json();
    }));
    loaded.forEach(loadedMission=>missionFirstInitiative(loadedMission));
    missions=loaded.sort((a,b)=>String(a.number).localeCompare(String(b.number)));
    maps=Object.fromEntries(missions.map(m=>[m.id,m.map||{walls:[],hatches:[],markers:[]}]));
  }

  async function loadObjectiveMission(missionId=state.missionId){
    const requestId=++missionLoadRequestId;
    objectiveEngine=null;objectiveDefinition=null;
    const selectedMission=missionDefinition(missionId);
    const registered=missionManifest?.definitions?.some(entry=>entry.id===selectedMission?.number);
    if(!registered)return;
    try{
      const restoringRuntime=state.missionRuntime?.missionId===selectedMission.number;
      state.missionState=normalizeMissionState(state.missionState,selectedMission,state.tracker);
      const definition=await TombWorldMissionEngine.loadMissionDefinition(selectedMission.number);
      if(requestId!==missionLoadRequestId||state.missionId!==missionId)return;
      objectiveDefinition=definition;
      objectiveEngine=TombWorldMissionEngine.createMissionEngine({requestDiceRoll:animateMissionDice,requestNumericInput:requestMissionNumber,setOperativeInPlay});
      state.missionRuntime=objectiveEngine.restoreMissionRuntime(objectiveDefinition,state.missionRuntime,missionLifecycleContext());
      if(selectedMission.number==='04'){
        const destruction=objectiveEngine.getObjectiveValue('destructionPoints');
        state.missionState.destruction=destruction;
        if(destruction>=20&&!state.gameEnd)completeMission('victory');
      }
      if(missionEngine(selectedMission)?.type==='sabotage')objectiveEngine.setObjectiveValue('sabotagedFeatures',state.missionState?.completedFeatureIds?.length||0,missionLifecycleContext());
      if(missionEngine(selectedMission)?.type==='transponder')objectiveEngine.setObjectiveValue('transponderRecovered',state.missionState?.escaped?1:0,missionLifecycleContext());
      const configuredEngine=missionEngine(selectedMission), progressIds=configuredEngine?.progressIdsField&&state.missionState?.[configuredEngine.progressIdsField];
      if(configuredEngine?.objectiveId&&Array.isArray(progressIds))objectiveEngine.setObjectiveValue(configuredEngine.objectiveId,progressIds.length,missionLifecycleContext());
      if(!restoringRuntime)await executeMissionLifecycleHook('onMissionInitialized');
      if(requestId!==missionLoadRequestId||state.missionId!==missionId)return;
    }catch(error){
      if(requestId!==missionLoadRequestId||state.missionId!==missionId)return;
      objectiveEngine=null;objectiveDefinition=null;
      console.error('[MissionEngine] Mission automation unavailable.',{code:error.code||'LOAD_FAILED',missionId:selectedMission?.number,path:error.details?.path,reason:error.message});
      showToast('Mission automation could not be loaded. Track this mission manually.');
    }
  }

  let playerManifest=null;
  let playerTeamData=null;
  let playerTeamLoadRequestId=0;
  let loadedPlayerTeamId=null;
  let playerTeamLoadStatus='idle';
  let playerTeamLoadError=null;
  let setupNavigationInProgress=false;
  let optionalRulesExpanded=false;
  let lastRenderedSetupStepId=null;
  async function loadPlayerManifest(){
    const response=await fetchInitialGameData('Player_Operatives/manifest.json');
    if(!response.ok)throw new Error(`Unable to load manifest.json (${response.status})`);
    const data=await response.json();
    if(!Array.isArray(data.teams)||!data.teams.length)throw new Error('manifest.json has no Kill Teams.');
    playerManifest=data;
    return data;
  }
  function playerTeamEntry(teamId=state.playerTeamId){
    return playerManifest?.teams?.find(team=>team.id===teamId)||null;
  }
  function isPvpMode(){return state.gameMode==='pvp';}
  function selectedPlayerTeamName(fallback='Kill Team'){return playerTeamData?.teamName||playerTeamEntry()?.name||fallback;}
  function transdimensionalRelocationSelectionSummary(){return `Two ${selectedPlayerTeamName('Player')} operatives were randomly selected to swap positions.`;}
  function playerSideLabel(){return selectedPlayerTeamName();}
  function opponentSingularLabel(){return 'Necron';}
  function opponentPluralLabel(){return 'Necrons';}
  function deadlyEncountersActive(){return !isPvpMode()&&state.deadlyEncountersEnabled===true;}
  function deadlyEncountersStatusLabel(){return deadlyEncountersActive()?'On':'Off';}
  function presentSideTerminology(text){
    return String(text)
      .replace(/NPOs\b/g,()=>opponentPluralLabel())
      .replace(/NPO\b/g,()=>opponentSingularLabel())
      .replace(/Player\b/g,()=>playerSideLabel());
  }
  function canBuildPlayerRoster(){
    return Boolean(state.playerTeamId&&playerTeamLoadStatus==='loaded'&&loadedPlayerTeamId===state.playerTeamId&&playerTeamData);
  }
  async function loadPlayerTeamData(teamId=state.playerTeamId){
    const requestId=++playerTeamLoadRequestId;
    const entry=playerTeamEntry(teamId);
    if(!entry)throw new Error(`Kill Team "${teamId||'unknown'}" is not listed in manifest.json.`);
    playerTeamLoadStatus='loading';
    playerTeamLoadError=null;
    loadedPlayerTeamId=null;
    playerTeamData=null;
    render();
    try{
      const response=await fetchInitialGameData(`Player_Operatives/${entry.file}`);
      if(!response.ok)throw new Error(`Unable to load ${entry.file} (${response.status})`);
      const data=await response.json();
      validatePlayerTeamData(data,entry.file);
      if(requestId!==playerTeamLoadRequestId||state.playerTeamId!==teamId)return null;
      // Begin portrait downloads as soon as team data arrives. During new-game
      // setup, keep the roster step locked until Death Korps photos are ready.
      if(data.teamName?.toLowerCase()==='deathwatch')warmDeathwatchPortraitImages(data.operatives.map(operative=>operative.id));
      if(data.teamName?.toLowerCase()==='death korps'){
        const portraitsReady=warmDeathKorpsPortraitImages(data.operatives.map(operative=>operative.id));
        if(state.screen==='setup'){
          await Promise.race([portraitsReady,new Promise(resolve=>setTimeout(resolve,12000))]);
          if(requestId!==playerTeamLoadRequestId||state.playerTeamId!==teamId)return null;
        }
      }
      playerTeamData=data;
      loadedPlayerTeamId=teamId;
      state.playerTeamFile=entry.file;
      playerTeamLoadStatus='loaded';
      const operativeIds=new Set(data.operatives.map(operative=>operative.id));
      if((state.playerRoster||[]).some(id=>!operativeIds.has(id)))clearPlayerTeamDependentState();
      assignPlayerDisplayNumbers();
      save();
      render();
      return data;
    }catch(error){
      if(requestId!==playerTeamLoadRequestId||state.playerTeamId!==teamId)return null;
      playerTeamData=null;
      loadedPlayerTeamId=null;
      playerTeamLoadStatus='error';
      playerTeamLoadError=error;
      render();
      throw error;
    }
  }
  function validatePlayerTeamData(data,fileName){
    if(!data||!Array.isArray(data.operatives)||!data.operatives.length)throw new Error(`${fileName} has no operatives.`);
    const operativeIds=new Set(),categoryIds=new Set((data.rosterCategories||[]).map(category=>category.id));
    const requireStableIds=data.validation?.requireStableIds===true;
    const factionRuleIds=new Set();
    for(const rule of [...(data.factionRules||[]),...(data.strategicGambits||[])]){
      if(requireStableIds&&(!rule.id||factionRuleIds.has(rule.id)))throw new Error(`${fileName} has an invalid or duplicate faction rule ID.`);
      if(rule.id)factionRuleIds.add(rule.id);
    }
    for(const operative of data.operatives){
      if(!operative.id||operativeIds.has(operative.id))throw new Error(`${fileName} has an invalid or duplicate operative ID.`);
      operativeIds.add(operative.id);
      if(categoryIds.size&&!categoryIds.has(operative.category))throw new Error(`${fileName} references an unknown roster category.`);
      const weaponIds=new Set(),abilityIds=new Set();
      for(const weapon of operative.weapons||[]){
        if(!['ranged','melee'].includes(weapon.type))throw new Error(`${fileName} has an invalid weapon type.`);
        if(requireStableIds&&!weapon.id)throw new Error(`${fileName} has a weapon without a stable ID for ${operative.id}.`);
        if(weapon.id&&(weaponIds.has(weapon.id)))throw new Error(`${fileName} has a duplicate weapon ID for ${operative.id}.`);
        if(weapon.id)weaponIds.add(weapon.id);
      }
      for(const ability of operative.abilities||[]){
        if(requireStableIds&&(!ability.id||abilityIds.has(ability.id)))throw new Error(`${fileName} has an invalid or duplicate ability ID for ${operative.id}.`);
        if(ability.id)abilityIds.add(ability.id);
      }
    }
  }
  function playerDefinition(id){return playerTeamData?.operatives?.find(o=>o.id===id)||null;}
  function playerCurrentWounds(id){
    const definition=playerDefinition(id);
    const stored=Number(state.playerWounds?.[id]);
    return Number.isFinite(stored)?stored:Number(definition?.wounds||0);
  }
  function livePlayerOperative(id){
    const definition=playerDefinition(id);
    return definition?{...definition,wounds:playerCurrentWounds(id)}:null;
  }
  function initializePlayerWounds(){
    state.playerWounds={};
    (state.playerRoster||[]).forEach(id=>{
      const definition=playerDefinition(id);
      if(definition)state.playerWounds[id]=Number(definition.wounds||0);
    });
  }
  function selectedPlayerOperatives(){return (state.playerRoster||[]).map(livePlayerOperative).filter(Boolean);}
  function playerOperativeState(id){return state.playerOperativeStates?.[id]||{inPlay:true};}
  function isPlayerOperativeInPlay(id){return playerOperativeState(id).inPlay!==false;}
  function inPlayPlayerOperativeIds(){return (state.playerRoster||[]).filter(isPlayerOperativeInPlay);}
  function livingPlayerOperativeIds(){
    const casualties=new Set(state.playerCasualtyIds||[]);
    return (state.playerRoster||[]).filter(id=>!casualties.has(id));
  }
  function inPlayLivingPlayerOperativeIds(){return livingPlayerOperativeIds().filter(isPlayerOperativeInPlay);}
  function setOperativeInPlay(operation){
    if(operation.side==='npo'){
      const operative=state.roster.find(item=>item.id===operation.operativeId);
      if(!operative)return false;
      const currentlyInPlay=operative.battlefieldState==='deployed'&&operative.wounds>0;
      if(operation.inPlay===currentlyInPlay)return false;
      if(operation.inPlay){
        if(operative.wounds<=0||operative.offBoardReason!==operation.reason)return false;
        operative.battlefieldState='deployed';operative.deployed=true;delete operative.offBoardReason;
      }else{
        operative.battlefieldState='reserve';operative.deployed=false;operative.ready=false;
        if(operation.reason)operative.offBoardReason=operation.reason;
      }
      return true;
    }
    if(operation.side!=='player'||!(state.playerRoster||[]).includes(operation.operativeId))return false;
    const current=playerOperativeState(operation.operativeId);
    if(operation.inPlay===isPlayerOperativeInPlay(operation.operativeId))return false;
    if(operation.inPlay&&current.offBoardReason!==operation.reason)return false;
    state.playerOperativeStates[operation.operativeId]=operation.inPlay
      ? {inPlay:true}
      : {inPlay:false,...(operation.reason?{offBoardReason:operation.reason}:{})};
    if(!operation.inPlay){
      state.combatState=null;
      if(state.npoAttackTargetId===operation.operativeId)state.npoAttackTargetId=null;
    }
    state.playerReady=playerOperativesRemaining();
    return true;
  }
  function playerRosterLimits(){
    const maxRoster=Number(playerTeamData?.maxRoster??playerTeamData?.rosterSize??5);
    const minRoster=Number(playerTeamData?.minRoster??maxRoster);
    return {minRoster,maxRoster};
  }
  function playerRosterValidation(operativeIds=state.playerRoster||[]){
    const selected=operativeIds.map(playerDefinition).filter(Boolean);
    const rules=playerTeamData?.selectionRules||{};
    const {minRoster,maxRoster}=playerRosterLimits();
    const requirements=[];
    let valid=selected.length>=minRoster&&selected.length<=maxRoster;
    for(const category of playerTeamData?.rosterCategories||[]){
      const count=selected.filter(operative=>operative.category===category.id).length;
      const minimum=Number(category.requiredCount||0);
      const maximum=Number(category.maxCount??Infinity);
      if(minimum){requirements.push(`${category.label||category.id}: ${count} of ${minimum} required`);valid=valid&&count>=minimum;}
      if(Number.isFinite(maximum)){requirements.push(`${category.label||category.id}: ${count} of ${maximum} maximum`);valid=valid&&count<=maximum;}
    }
    const maxGunners=Number(rules.maxGunners??Infinity);
    const gunnerCount=selected.filter(operative=>operative.role==='Gunner').length;
    if(Number.isFinite(maxGunners)){requirements.push(`Maximum Gunners: ${gunnerCount} of ${maxGunners}`);valid=valid&&gunnerCount<=maxGunners;}
    const maxGravis=Number(rules.maxGravis??Infinity);
    const gravisCount=selected.filter(operative=>operative.gravis).length;
    if(Number.isFinite(maxGravis)){requirements.push(`Maximum Gravis: ${gravisCount} of ${maxGravis}`);valid=valid&&gravisCount<=maxGravis;}
    const requiredLeaderId=rules.leader?.operativeId;
    if(requiredLeaderId){
      const leaderCount=operativeIds.filter(id=>id===requiredLeaderId).length;
      const requiredLeaderCount=Number(rules.leader.count||1);
      requirements.push(`Required Leader: ${leaderCount} of ${requiredLeaderCount}`);
      valid=valid&&leaderCount===requiredLeaderCount;
    }
    const mandatoryTroopers=Number(rules.mandatoryTroopers||0);
    const trooperCount=selected.filter(operative=>operative.role==='Trooper').length;
    if(mandatoryTroopers){requirements.push(`Required Troopers: ${trooperCount} of ${mandatoryTroopers}`);valid=valid&&trooperCount>=mandatoryTroopers;}
    const selectionGroupMaximum=Number(rules.selectionGroupMax??Infinity);
    if(Number.isFinite(selectionGroupMaximum)){
      const groupCounts=new Map();
      selected.filter(operative=>operative.selectionGroup).forEach(operative=>groupCounts.set(operative.selectionGroup,(groupCounts.get(operative.selectionGroup)||0)+1));
      const conflictingGroups=[...groupCounts].filter(([,count])=>count>selectionGroupMaximum);
      requirements.push(conflictingGroups.length
        ? `Loadout choices: choose only one option for ${conflictingGroups.map(([group])=>group).join(', ')}`
        : 'Loadout choices: no mutually exclusive options selected');
      valid=valid&&!conflictingGroups.length;
    }
    requirements.push(minRoster===maxRoster?`Total Operatives: ${selected.length} of ${maxRoster}`:`Total Operatives: ${selected.length} of ${maxRoster} (minimum ${minRoster})`);
    return {valid,requirements};
  }
  function factionGuidanceHtml(kind='rules'){
    const entries=(kind==='gambits'?(playerTeamData?.strategicGambits||[]):(playerTeamData?.factionRules||[]))
      .filter(entry=>kind!=='gambits'||!Array.isArray(entry.turningPoints)||entry.turningPoints.includes(state.turningPoint));
    if(!entries.length)return '';
    const title=kind==='gambits'?'Faction Strategic Gambits':'Faction Rules Guidance';
    const forwardScoutingOptions=kind==='rules'
      ? [...(playerTeamData?.factionRules||[]),...(playerTeamData?.strategicGambits||[])]
        .filter(entry=>entry.forwardScoutingOption===true)
        .sort((a,b)=>(a.forwardScoutingOrder||0)-(b.forwardScoutingOrder||0))
      : [];
    const ruleHtml=entry=>`<details class="mission-rule faction-rule-disclosure"><summary><strong>${escapeHtml(entry.name)}</strong></summary><div class="faction-rule-body">${entry.timing?`<small>${escapeHtml(entry.timing)}</small>`:''}<p>${escapeHtml(entry.text)}</p></div></details>`;
    const forwardScoutingHtml=entry=>{
      const count=forwardScoutingOptions.length;
      const options=forwardScoutingOptions.map(option=>`<article class="forward-scouting-option"><header><strong>${escapeHtml(option.name)}</strong>${Number.isFinite(option.selectionLimit)?`<span>Maximum ${option.selectionLimit}</span>`:''}</header>${option.timing?`<small>${escapeHtml(option.timing)}</small>`:''}<p>${escapeHtml(option.text)}</p></article>`).join('');
      return `<details class="mission-rule forward-scouting-rule faction-rule-disclosure"><summary><strong>${escapeHtml(entry.name)}</strong></summary><div class="faction-rule-body">${entry.timing?`<small>${escapeHtml(entry.timing)}</small>`:''}<p>${escapeHtml(entry.text)}</p><details class="forward-scouting-disclosure"><summary><span class="when-closed">View ${count} scouting options</span><span class="when-open">Hide ${count} scouting options</span></summary><div class="forward-scouting-options">${options}</div></details></div></details>`;
    };
    const visibleEntries=kind==='rules'&&forwardScoutingOptions.length?entries.filter(entry=>entry.forwardScoutingOption!==true):entries;
    return `<section class="card faction-guidance"><h3>${title}</h3>${visibleEntries.map(entry=>entry.forwardScoutingParent===true&&forwardScoutingOptions.length?forwardScoutingHtml(entry):ruleHtml(entry)).join('')}<p class="muted">Resolve these rules on the tabletop; the Guide presents reminders without simulating positioning.</p></section>`;
  }
  function playerDisplayIdentity(id){
    const definition=playerDefinition(id);
    const sourceName=definition?.name||String(id);
    const match=definition?.officialName?sourceName.match(/^(.*?)\s+\d+(\s*\(.*\))?$/):null;
    const variant=definition?.officialName&&!match?sourceName.match(/^(.*?)\s+(\([^()]+\))$/):null;
    return {
      groupName:definition?.officialName||match?.[1]||variant?.[1]||sourceName,
      baseName:match?.[1]||variant?.[1]||sourceName,
      suffix:match?.[2]||(variant?` ${variant[2]}`:'')
    };
  }
  function operativeName(operative,side){
    const isPlayer=side==='player';
    const id=isPlayer?operative:operative?.id;
    const definition=isPlayer?playerDefinition(id):npoDefinition(operative?.type);
    const identity=isPlayer?playerDisplayIdentity(id):null;
    const baseName=isPlayer?identity.baseName:(definition?.name||operative?.type||'NPO');
    const roster=isPlayer?(state.playerRoster||[]):(state.roster||[]);
    const matching=roster.filter(item=>isPlayer?playerDisplayIdentity(item).groupName===identity.groupName:(npoDefinition(item.type)?.name||item.type)===baseName);
    if(!isPlayer&&Number.isInteger(operative?.displayNumber)&&operative.displayNumber>0&&definition?.physicalQuantity>1)
      return baseName+' '+operative.displayNumber;
    if(matching.length<=1)return `${baseName}${identity?.suffix||''}`;
    if(isPlayer){
      const storedNumber=state.playerDisplayNumbers?.[id];
      const index=matching.indexOf(id);
      return `${baseName} ${Number.isInteger(storedNumber)&&storedNumber>0?storedNumber:index>=0?index+1:1}${identity.suffix}`;
    }
    const index=matching.findIndex(item=>(isPlayer?item:item.id)===id);
    return `${baseName} ${index>=0?index+1:1}`;
  }

  function playerName(id){
    return operativeName(id,'player');
  }

  function playerTargetLabel(id){
    const name=playerName(id);
    const current=Math.max(0,Number(playerCurrentWounds(id)||0));
    const maximum=Number(playerDefinition(id)?.wounds);
    return Number.isFinite(maximum)&&maximum>0
      ? `${name} (${current}/${maximum} wounds)`
      : `${name} (${current} wounds)`;
  }

  function playerTargetAriaLabel(id){
    const name=playerName(id);
    const current=Math.max(0,Number(playerCurrentWounds(id)||0));
    const maximum=Number(playerDefinition(id)?.wounds);
    return Number.isFinite(maximum)&&maximum>0
      ? `Select ${name}, ${current} of ${maximum} wounds`
      : `Select ${name}, ${current} wounds`;
  }

  function allocateDisplayNumber(usedNumbers,preferredNumber){
    if(Number.isInteger(preferredNumber)&&preferredNumber>0&&!usedNumbers.has(preferredNumber)){
      usedNumbers.add(preferredNumber);
      return preferredNumber;
    }
    let displayNumber=1;
    while(usedNumbers.has(displayNumber))displayNumber++;
    usedNumbers.add(displayNumber);
    return displayNumber;
  }

  function assignPlayerDisplayNumbers(){
    const nameCounts={};
    (state.playerRoster||[]).forEach(id=>{
      const name=playerDisplayIdentity(id).groupName;
      if(name)nameCounts[name]=(nameCounts[name]||0)+1;
    });
    const usedDisplayNumbers={};
    state.playerDisplayNumbers={};
    (state.playerRoster||[]).forEach(id=>{
      const name=playerDisplayIdentity(id).groupName;
      if(!name||nameCounts[name]<=1)return;
      const used=usedDisplayNumbers[name]||(usedDisplayNumbers[name]=new Set());
      state.playerDisplayNumbers[id]=allocateDisplayNumber(used);
    });
  }

  let missions=[];
  let maps={};

  // Expansion datacards remain separate from the Standard physical inventory. Variant
  // hooks introduce them through rules-driven generation, not the manual Add NPO tool.
  const tombsBeyondCountingNpoDefinitions = Object.freeze({
    'Flayed One': {
      id:'flayed-one',name:'Flayed One',type:'Flayed One',faction:'Necron',move:5,apl:2,save:4,wounds:9,baseSize:32,
      keywords:['Necron','Flayed One'],compatibilityBehavior:null,compatibilityAttack:{dice:4,hit:3,normal:4,crit:5},defaultWeaponId:'flayer-claws',loadoutOptions:null,
      rangedWeapons:[],meleeWeapons:[{id:'flayer-claws',name:'Flayer claws',type:'melee',attacks:4,hit:3,damage:{normal:4,critical:5},rules:['Ceaseless','Rending'],ruleIds:['ceaseless','rending']}],
      actions:[],passiveRules:[],abilities:[{id:'horrifying-flaying',name:'Horrifying Flaying',deferred:true}],strategicRules:[],behavior:{summary:'Move toward the enemy to Fight, seeking cover.',actions:['Fight','Charge','Reposition','Dash'],focus:'fight',operatesHatches:true,orderRule:'engage-if-fight-or-charge'}
    },
    'Skorpekh Destroyer': {
      id:'skorpekh-destroyer',name:'Skorpekh Destroyer',type:'Skorpekh Destroyer',faction:'Necron',move:6,apl:2,save:3,wounds:18,baseSize:50,
      keywords:['Necron','Destroyer Cult','Skorpekh Destroyer'],compatibilityBehavior:null,compatibilityAttack:{dice:4,hit:3,normal:4,crit:6},defaultWeaponId:'skorpekh-hyperphase-weapons',loadoutOptions:null,
      rangedWeapons:[],meleeWeapons:[{id:'skorpekh-hyperphase-weapons',name:'Skorpekh hyperphase weapons',type:'melee',attacks:4,hit:3,damage:{normal:4,critical:6},rules:['Balanced','Lethal 5+','Whirling Onslaught*'],ruleIds:['balanced','lethal'],lethal:5,deferredRules:['Whirling Onslaught']}],
      actions:[],passiveRules:[{id:'hulking',name:'Hulking',deferred:true}],abilities:[{id:'hulking',name:'Hulking',deferred:true}],strategicRules:[],behavior:{summary:'Move toward the enemy to Fight, seeking cover.',actions:['Fight','Charge','Reposition','Dash'],focus:'fight',operatesHatches:true,orderRule:'engage-if-fight-or-charge'}
    },
    'Hexmark Destroyer': {
      id:'hexmark-destroyer',name:'Hexmark Destroyer',type:'Hexmark Destroyer',faction:'Necron',move:6,apl:2,save:3,wounds:15,baseSize:50,
      keywords:['Necron','Destroyer Cult','Hexmark Destroyer'],compatibilityBehavior:null,compatibilityAttack:{dice:5,hit:3,normal:3,crit:2},defaultWeaponId:'enmitic-disintegrator-pistols',loadoutOptions:null,
      rangedWeapons:[{id:'enmitic-disintegrator-pistols',name:'Enmitic disintegrator pistols',type:'ranged',profiles:[
        {id:'focused',name:'Focused',attacks:5,hit:3,damage:{normal:3,critical:2},rules:['Range 9"','Ceaseless','Devastating 2','Piercing 1','Saturate'],ruleIds:['range','ceaseless','devastating','piercing','saturate'],range:9,devastating:2,piercing:1},
        {id:'sweeping',name:'Sweeping',attacks:4,hit:3,damage:{normal:3,critical:2},rules:['Range 9"','Devastating 2','Piercing 1','Saturate','Torrent 2"'],ruleIds:['range','devastating','piercing','saturate','torrent'],range:9,devastating:2,piercing:1,torrent:2,manualResolution:'Also attack each other target within 2 inches of the primary target. Resolve each attack separately. Do not attack the primary target twice.'}
      ]}],
      meleeWeapons:[{id:'enmitic-disintegrator-pistols-point-blank',name:'Enmitic disintegrator pistols (point-blank)',type:'melee',attacks:5,hit:3,damage:{normal:3,critical:4},rules:[],ruleIds:[]}],
      actions:[],passiveRules:[],abilities:[{id:'multi-threat-eliminator',name:'Multi-Threat Eliminator',deferred:true}],strategicRules:[],behavior:{summary:'Seek an unobscured shot, otherwise improve the mission position.',actions:['Fall Back','Shoot','Reposition','Dash','Fight'],focus:'shoot',operatesHatches:true,orderRule:'engage-if-shoot-or-fight'}
    },
    'Royal Warden': {
      id:'royal-warden',name:'Royal Warden',type:'Royal Warden',faction:'Necron',move:5,apl:3,save:3,wounds:14,baseSize:32,
      keywords:['Necron','Royal Warden'],compatibilityBehavior:null,compatibilityAttack:{dice:4,hit:3,normal:4,crit:6},defaultWeaponId:'relic-gauss-blaster',loadoutOptions:null,
      rangedWeapons:[{id:'relic-gauss-blaster',name:'Relic gauss blaster',type:'ranged',attacks:4,hit:3,damage:{normal:4,critical:6},rules:['Lethal 5+','Piercing 1'],ruleIds:['lethal','piercing'],lethal:5,piercing:1}],
      meleeWeapons:[{id:'bayonet',name:'Bayonet',type:'melee',attacks:4,hit:3,damage:{normal:3,critical:4},rules:[],ruleIds:[]}],
      actions:[],passiveRules:[],abilities:[{id:'engrammatic-logic',name:'Engrammatic Logic',deferred:true}],strategicRules:[],behavior:{summary:'Seek an unobscured shot, otherwise improve the mission position.',actions:['Fall Back','Shoot','Reposition','Dash','Fight'],focus:'shoot',operatesHatches:true,orderRule:'engage-if-shoot-or-fight'}
    },
    'Lychguard': {
      id:'lychguard',name:'Lychguard',type:'Lychguard',faction:'Necron',move:5,apl:2,save:3,wounds:13,baseSize:32,exclusiveMeleeLoadout:true,
      keywords:['Necron','Lychguard'],compatibilityBehavior:null,compatibilityAttack:{dice:4,hit:3,normal:4,crit:6},defaultWeaponId:'hyperphase-sword',loadoutOptions:[{id:'hyperphase-sword',name:'Hyperphase sword'},{id:'warscythe',name:'Warscythe'}],
      rangedWeapons:[],meleeWeapons:[
        {id:'hyperphase-sword',name:'Hyperphase sword',type:'melee',attacks:4,hit:3,damage:{normal:4,critical:6},rules:['Lethal 5+','Shield*'],ruleIds:['lethal'],lethal:5,deferredRules:['Shield']},
        {id:'warscythe',name:'Warscythe',type:'melee',attacks:4,hit:3,damage:{normal:5,critical:7},rules:['Lethal 5+'],ruleIds:['lethal'],lethal:5}
      ],
      actions:[],passiveRules:[],abilities:[{id:'guardian-protocol',name:'Guardian Protocol',deferred:true}],strategicRules:[],behavior:{summary:'Stay near the Royal Warden unless an enemy can be fought or charged.',actions:['Fight','Charge','Reposition','Dash'],focus:'warden',operatesHatches:true,orderRule:'engage-if-fight-charge-or-warden'}
    }
  });
  const tombsBeyondCountingEventDefinitions=Object.freeze({
    'flesh-hunger':{title:'Flesh Hunger',text:'If no Flayed One is in the killzone, set one up Ready with a Conceal order. Otherwise, one Flayed One immediately performs a free Charge or Reposition towards the closest Player operative.',execution:{type:'flesh-hunger'},duration:'immediate',redrawIfImpossible:true},
    'rewards-of-annihilation':{title:'Rewards of Annihilation',text:'Until the end of the turning point, whenever a Skorpekh Destroyer or Hexmark Destroyer incapacitates a Player operative, the Guide automatically rolls D3 and restores that many lost wounds to that NPO, or rolls 2D3 if that operative has a Wounds characteristic of 12 or more.',resultText:'Effect active until the end of this Turning Point.',execution:{type:'activate'},lifecycle:'persistent',duration:'turning-point',handlerId:'rewards-of-annihilation',gameplayHooks:[],automationType:'automatic',priority:20},
    'enforcer-of-the-phaerons':{title:'Enforcer of the Phaerons',text:'Until the end of the turning point, an NPO in the same room as a Royal Warden has Ceaseless on its weapons.',resultText:'Effect active until the end of this Turning Point.',execution:{type:'activate'},lifecycle:'persistent',duration:'turning-point',handlerId:'enforcer-of-the-phaerons',gameplayHooks:['effectiveWeapon'],automationType:'tabletop-answer',priority:20}
  });
  const STAGE3_RULE_TEXT=Object.freeze({
    multiThreatRange:'Is the attacking operative within 8 inches of the Hexmark Destroyer?',
    engrammatic:'Engrammatic Logic: if this NPO is within 6 inches of the Royal Warden, it can ignore stat changes caused by being Injured.',
    horrifyingCandidates:'Which other living Player operatives are visible to and within 3 inches of either the Flayed One or the incapacitated operative?',
    guardianRange:'Is this Royal Warden within Control Range of an Engaged Lychguard?',
    guardianPrevented:'Guardian Protocol prevents this Royal Warden from being selected.',
    lychguardMovement:'Can the Lychguard end this movement within Control Range of the Royal Warden?'
  });

  // Official NPO datacards, Tomb World Mission Pack pp. 6-7. Combat consumers use
  // these canonical profiles and delegate externally defined Core mechanics to tabletop play.
  const npoDefinitions = {
    'Canoptek Scarab Swarm': {
      id:'canoptek-scarab-swarm',name:'Canoptek Scarab Swarm',type:'Canoptek Scarab Swarm',faction:'Necron Host',physicalQuantity:3,move:6,apl:2,save:5,wounds:10,baseSize:40,
      keywords:['Necron Host','Necron','Canoptek','Scarab Swarm'],compatibilityBehavior:'Brawler',compatibilityAttack:{dice:5,hit:4,normal:1,crit:2},defaultWeaponId:'feeder-mandibles',loadoutOptions:null,
      rangedWeapons:[],meleeWeapons:[{id:'feeder-mandibles',name:'Feeder mandibles',type:'melee',attacks:5,hit:4,damage:{normal:1,critical:2},rules:[],ruleIds:[]}],
      actions:[],passiveRules:[],abilities:[],strategicRules:[],
      behavior:{summary:'Move towards the enemy to fight them, seeking cover on the way.',actions:['Fight','Charge the closest player operative via the shortest possible route','Reposition towards the closest player operative, to cover if possible','Dash towards the closest player operative, to cover if possible'],operatesHatches:true}
    },
    'Necron Warrior': {
      id:'necron-warrior',name:'Necron Warrior',type:'Necron Warrior',faction:'Necron Host',physicalQuantity:10,move:5,apl:2,save:4,wounds:9,baseSize:32,
      keywords:['Necron Host','Necron','Warrior'],compatibilityBehavior:'Marksman',compatibilityAttack:{dice:4,hit:4,normal:3,crit:4},defaultWeaponId:'gauss-flayer',loadoutOptions:[{id:'gauss-flayer',name:'Gauss flayer'},{id:'gauss-reaper',name:'Gauss reaper'}],
      rangedWeapons:[
        {id:'gauss-flayer',name:'Gauss flayer',type:'ranged',attacks:4,hit:4,damage:{normal:3,critical:4},rules:['Piercing 1'],ruleIds:['piercing']},
        {id:'gauss-reaper',name:'Gauss reaper',type:'ranged',attacks:4,hit:3,damage:{normal:3,critical:4},rules:['Range 8"','Piercing 1'],ruleIds:['range','piercing'],range:8}
      ],
      meleeWeapons:[{id:'combat-attachment',name:'Combat attachment',type:'melee',attacks:3,hit:4,damage:{normal:3,critical:4},rules:[],ruleIds:[]}],
      actions:[],passiveRules:[],abilities:[],strategicRules:[],
      behavior:{summary:'Move to an ideal position to shoot the enemy, but fight if unable to do anything else.',actions:['Fall Back','Shoot','Reposition to gain a valid unobscured target or better win the mission','Dash to gain a valid unobscured target or better win the mission','Fight'],operatesHatches:true}
    },
    'Canoptek Tomb Crawler': {
      id:'canoptek-tomb-crawler',name:'Canoptek Tomb Crawler',type:'Canoptek Tomb Crawler',faction:'Canoptek Circle',physicalQuantity:2,move:5,apl:2,save:3,wounds:21,baseSize:50,
      keywords:['Canoptek Circle','Necron','Canoptek','Tomb Crawler'],compatibilityBehavior:'Guardian',compatibilityAttack:{dice:5,hit:4,normal:4,crit:5},defaultWeaponId:'twin-gauss-reapers',
      loadoutOptions:[{id:'twin-gauss-reapers',name:'Twin gauss reapers and claws'},{id:'transdimensional-isolator',name:'Transdimensional isolator and claws'}],
      rangedWeapons:[
        {id:'twin-gauss-reapers',name:'Twin gauss reapers',type:'ranged',profiles:[
          {id:'focused',name:'Focused',attacks:5,hit:4,damage:{normal:4,critical:5},rules:['Piercing 1','Punishing'],ruleIds:['piercing','punishing']},
          {id:'sweeping',name:'Sweeping',attacks:4,hit:4,damage:{normal:4,critical:5},rules:['Piercing 1','Punishing','Torrent 1"'],ruleIds:['piercing','punishing','torrent'],torrent:1,manualResolution:'Also attack each other target within 1 inch of the primary target. Resolve each attack separately. Do not attack the primary target twice.'}
        ]},
        {id:'transdimensional-isolator',name:'Transdimensional isolator',type:'ranged',attacks:5,hit:4,damage:{normal:5,critical:6},rules:['Dimensional Banishment'],ruleIds:['dimensional-banishment'],postAttackEffect:{id:'dimensional-banishment',trigger:{damageInflictedOrCriticalRetained:true,targetMustSurvive:true},roll:'2D6',comparison:'greater-than-post-damage-wounds',incapacitationPrecedence:true}}
      ],
      meleeWeapons:[{id:'claws',name:'Claws',type:'melee',attacks:4,hit:4,damage:{normal:4,critical:4},rules:['Brutal'],ruleIds:['brutal']}],actions:[],
      passiveRules:[
        {id:'weapon-sentinel',name:'Weapon Sentinel',targetValidity:{concealCannotUseLightTerrain:true,removeCoverSave:false},description:'With a Conceal order, this operative cannot use Light terrain to prevent selection as a valid target. It still retains any cover save.'},
        {id:'steadfast',name:'Steadfast',markerControlApl:3,overridesAplChangesForControl:true,description:'For marker-control determination only, this operative may be treated as having APL 3.'}
      ],
      abilities:[{id:'weapon-sentinel',name:'Weapon Sentinel',text:'With a Conceal order, this operative cannot use Light terrain to prevent selection as a valid target. It still retains any cover save.'},{id:'steadfast',name:'Steadfast',text:'For marker-control determination only, this operative may be treated as having APL 3.'}],strategicRules:[],
      behavior:{summary:'Fight if necessary; otherwise move to an ideal position to shoot when outside player control range.',actions:['Fight','Shoot','Reposition to gain a valid unobscured target or better win the mission','Dash to gain a valid unobscured target or better win the mission'],operatesHatches:true,weaponGuidance:'Use Sweeping when it can hit at least two Player operatives.'}
    },
    'Geomancer': {
      id:'geomancer',name:'Geomancer',type:'Geomancer',faction:'Canoptek Circle',physicalQuantity:1,move:6,apl:3,save:3,wounds:14,baseSize:50,
      keywords:['Canoptek Circle','Necron','Leader','Cryptek','Geomancer'],compatibilityBehavior:'Support',compatibilityAttack:{dice:4,hit:3,normal:4,crit:5},defaultWeaponId:'tremorglaive',loadoutOptions:null,
      rangedWeapons:[{id:'tremorglaive',name:'Tremorglaive',type:'ranged',profiles:[
        {id:'part-matter',name:'Part matter',attacks:4,hit:3,damage:{normal:4,critical:5},rules:['Piercing 1','Piercing Crits 2'],ruleIds:['piercing','piercing-crits'],piercing:1,piercingCrits:2},
        {id:'quake',name:'Quake',attacks:5,hit:3,damage:{normal:1,critical:2},rules:['Blast 2"','Seek Light','Stun'],ruleIds:['blast','seek-light','stun'],blast:2,manualResolution:'Also attack each other target within 2 inches of the primary target. Resolve each attack separately. Do not attack the primary target twice.'}
      ]}],
      meleeWeapons:[{id:'tremorglaive-sweep',name:'Tremorglaive (sweep)',type:'melee',attacks:4,hit:4,damage:{normal:4,critical:5},rules:['Severe','Shock','Stun'],ruleIds:['severe','shock','stun']}],
      actions:[
        {id:'geomantic-disturbance',name:'Geomantic Disturbance',ap:1,target:{kind:'terrain-point',visible:true,range:8,affectedOperativesWithin:2},restrictions:{ordersExcluded:['Conceal'],actorOutsideEnemyControlRange:true},resolution:{manualTabletopSelection:true,dicePerTarget:'2D6',separateRollPerTarget:true,damage:'roll-minus-remaining-wounds-if-positive'},description:'1. Choose a terrain point the Geomancer can see within 8 inches. 2. Select every operative within 2 inches of that point. 3. The Guide automatically rolls 2D6 separately for each selected operative and resolves the damage. If the total is higher than its remaining wounds, deal damage equal to the difference. Cannot be used while the Geomancer has a Conceal order or is in enemy control range.'},
        {id:'canoptek-control',name:'Canoptek Control',ap:1,target:{side:'friendly',keywordsAll:['Canoptek Circle','Canoptek'],visible:true,range:6},restrictions:{actorOutsideEnemyControlRange:true,notCounteracting:true},freeAction:{ap:1,consumeTargetApl:false,startActivation:false,preserveActivatedState:true,obeyNormalRestrictions:true,maxMove:2,repositionWhollyWithin:2},description:'Choose a visible friendly Canoptek within 6 inches. It immediately performs one free 1 AP action. Any movement from that action is limited to 2 inches. Cannot be used while the Geomancer is in enemy control range or during a counteraction.'},
        {id:'molecular-breach',name:'Molecular Breach',ap:1,target:{side:'friendly',keywordsAll:['Canoptek Circle'],visible:true,range:6},restrictions:{actorOutsideEnemyControlRange:true},temporaryEffect:{id:'molecular-breach',scope:'target',trigger:'next-movement-action',consumeOnTrigger:true,persist:true,dashDistance:3,useMoveStatOtherwise:true,chargeGetsNoBonus:true,closeQuartersPassWalls:true,validPlacementRequired:true,enemyControlRangeAllowedOnlyForCharge:true},description:'Choose a visible friendly Canoptek Circle NPO within 6 inches. During its next movement action, remove it and set it up instead of moving normally. Use its Move distance, or 3 inches for Dash. In close quarters it can pass through Walls. Only Charge may end in enemy control range.'}
      ],passiveRules:[],abilities:[],strategicRules:[],behavior:{summary:'Support and control allies before attacking or repositioning.',actions:['Canoptek Control','Molecular Breach','Geomantic Disturbance','Shoot','Fight','Reposition','Dash'],operatesHatches:true}
    },
    'Canoptek Macrocyte Warrior': {
      id:'canoptek-macrocyte-warrior',name:'Canoptek Macrocyte Warrior',type:'Canoptek Macrocyte Warrior',faction:'Canoptek Circle',physicalQuantity:3,move:7,apl:2,save:4,wounds:7,baseSize:28,
      keywords:['Canoptek Circle','Necron','Canoptek','Macrocyte','Warrior'],compatibilityBehavior:'Sentinel',compatibilityAttack:{dice:4,hit:4,normal:3,crit:4},defaultWeaponId:'gauss-scalpel',loadoutOptions:[{id:'gauss-scalpel',name:'Gauss scalpel and claws & tail'},{id:'tesla-caster',name:'Tesla caster and claws & tail'}],
      rangedWeapons:[
        {id:'gauss-scalpel',name:'Gauss scalpel',type:'ranged',attacks:4,hit:4,damage:{normal:3,critical:4},rules:['Piercing 1'],ruleIds:['piercing']},
        {id:'tesla-caster',name:'Tesla caster',type:'ranged',profiles:[{id:'focused',name:'Focused',attacks:5,hit:4,damage:{normal:2,critical:3},rules:[],ruleIds:[]},{id:'living-lightning',name:'Living lightning',attacks:5,hit:4,damage:{normal:2,critical:3},rules:['Blast 2"'],ruleIds:['blast'],blast:2,manualResolution:'Also attack each other target within 2 inches of the primary target. Resolve each attack separately. Do not attack the primary target twice.'}]}
      ],
      meleeWeapons:[{id:'claws-and-tail',name:'Claws & tail',type:'melee',attacks:4,hit:4,damage:{normal:3,critical:4},rules:[],ruleIds:[]}],actions:[],
      passiveRules:[
        {id:'aggressive-defence',name:'Aggressive Defence',trigger:'incapacitated',sourceMustBeEnemyOperative:true,sourceRange:2,oncePerIncapacitation:true,roll:'D3',successThreshold:2,damage:'roll-result',resolveBeforeRemoval:true,description:'When a player operative within 2 inches incapacitates this Macrocyte, roll D3. On 2+, inflict damage equal to the D3 result (2 or 3) on the attacking player.'},
      ],abilities:[{id:'aggressive-defence',name:'Aggressive Defence',text:'If a player operative within 2 inches incapacitates this operative, the Guide automatically rolls D3 before removal in solo play. On 2+, the attacker suffers damage equal to the result.'}],
      // Joint Ops does not grant Expendable Construct or A Ceaseless Scuttling.
      strategicRules:[],
      behavior:{summary:'Fight if necessary; otherwise move to an ideal position to shoot when outside player control range.',actions:['Fight','Shoot','Reposition to gain a valid unobscured target or better win the mission','Dash to gain a valid unobscured target or better win the mission'],operatesHatches:true,weaponGuidance:'Use Living Lightning when it can hit at least two Player operatives and no NPOs.'}
    },
    'Canoptek Macrocyte Accelerator': {
      id:'canoptek-macrocyte-accelerator',name:'Canoptek Macrocyte Accelerator',type:'Canoptek Macrocyte Accelerator',faction:'Canoptek Circle',physicalQuantity:1,move:7,apl:2,save:4,wounds:7,baseSize:28,
      keywords:['Canoptek Circle','Necron','Canoptek','Macrocyte','Accelerator'],compatibilityBehavior:'Support',compatibilityAttack:{dice:4,hit:4,normal:2,crit:3},defaultWeaponId:'spark',loadoutOptions:null,
      rangedWeapons:[{id:'spark',name:'Spark',type:'ranged',attacks:4,hit:4,damage:{normal:2,critical:3},rules:['Range 4"','Piercing 1'],ruleIds:['range','piercing'],range:4}],
      meleeWeapons:[{id:'claws-and-spark',name:'Claws & spark',type:'melee',attacks:3,hit:4,damage:{normal:3,critical:4},rules:['Lethal 5+','Stun'],ruleIds:['lethal','stun'],lethal:5}],
      actions:[
        {id:'overcharge',name:'Overcharge',ap:1,target:{side:'friendly',keywordsAll:['Canoptek Circle','Canoptek'],visible:true,range:3,excludeSelf:true},restrictions:{actorOutsideEnemyControlRange:true},temporaryAplModifier:{amount:1,expires:'end-of-target-next-activation',sourceUnique:true,persist:true},description:'Choose another visible friendly Canoptek within 3 inches. It gets 1 extra AP in its next activation (+1 APL). Cannot be used while the Accelerator is in enemy control range.'},
        {id:'cranial-overload',name:'Cranial Overload',ap:1,target:{side:'enemy',visible:true,range:3},restrictions:{actorOutsideEnemyControlRange:true},temporaryAplModifier:{amount:-1,minimumEffectiveApl:1,expires:'end-of-target-next-activation',sourceUnique:true,persist:true},description:'Choose a visible Player operative within 3 inches. It gets 1 fewer AP in its next activation, to a minimum of 1 (-1 APL). Cannot be used while the Accelerator is in enemy control range.'}
      ],passiveRules:[],abilities:[],strategicRules:[],behavior:{summary:'Improve an ally or disrupt an enemy before attacking or repositioning.',actions:['Overcharge','Cranial Overload','Shoot','Fight','Reposition','Dash'],operatesHatches:true}
    },
    'Canoptek Macrocyte Reanimator': {
      id:'canoptek-macrocyte-reanimator',name:'Canoptek Macrocyte Reanimator',type:'Canoptek Macrocyte Reanimator',faction:'Canoptek Circle',physicalQuantity:1,move:7,apl:2,save:4,wounds:7,baseSize:28,
      keywords:['Canoptek Circle','Necron','Canoptek','Macrocyte','Reanimator'],compatibilityBehavior:'Support',compatibilityAttack:{dice:4,hit:4,normal:3,crit:4},defaultWeaponId:'atomiser-beam',loadoutOptions:null,
      rangedWeapons:[{id:'atomiser-beam',name:'Atomiser beam',type:'ranged',attacks:4,hit:4,damage:{normal:3,critical:4},rules:['Range 6"','Lethal 5+'],ruleIds:['range','lethal'],range:6,lethal:5}],
      meleeWeapons:[{id:'claws-and-tail',name:'Claws & tail',type:'melee',attacks:4,hit:4,damage:{normal:3,critical:4},rules:[],ruleIds:[]}],
      actions:[{id:'nanoscarab-beam',name:'Nanoscarab Beam',ap:1,oncePerTurningPoint:true,target:{side:'friendly',keywordsAll:['Canoptek Circle'],visible:true,range:6,notIncapacitated:true,excludeReanimatedThisTurningPoint:true},restrictions:{actorOutsideEnemyControlRange:true},healing:{dice:'3D3',capAtMaximum:true,recordRolledAndRestored:true},description:'Choose a visible wounded Canoptek Circle NPO within 6 inches. The Guide automatically rolls 3D3 and restores that many wounds, up to its maximum. It cannot target an incapacitated NPO or one saved by Reanimate this turning point.'}],
      passiveRules:[{id:'reanimate',name:'Reanimate',oncePerTurningPoint:true,optional:true,trigger:'another-friendly-would-be-incapacitated',target:{keywordsAll:['Canoptek Circle'],visible:true,range:6,excludeSelf:true},restrictions:{reanimatorAlive:true,bothOutsideEnemyControlRange:true,shootAttackCannotTargetReanimator:true},replacement:{wounds:1,preventIncapacitationForAction:true,freeDashAfterAction:true,dashEndsWithinSourceControlRange:true,endTargetActivationIfCurrent:true},temporaryAplModifiers:[{target:'source',amount:-1,expires:'end-of-next-activation'},{target:'saved-operative',amount:-1,expires:'end-of-next-activation'}],description:'Once per turning point, when another visible friendly Canoptek Circle operative within 6 inches would be incapacitated, it may remain at 1 wound and cannot be incapacitated again during that action. Afterward it may Dash for free, ending in the Reanimator control range. Both operatives suffer -1 APL through their next activation.'}],
      abilities:[{id:'reanimate',name:'Reanimate',text:'Once per turning point, optionally prevent another eligible friendly operative from being incapacitated, leave it at 1 wound, then resolve its free Dash and temporary APL penalties.'}],strategicRules:[],behavior:{summary:'Repair wounded allies before attacking or repositioning.',actions:['Nanoscarab Beam','Shoot','Fight','Reposition','Dash'],operatesHatches:true}
    }
  };

  // Official 2D6 table, Tomb World Mission Pack p. 5. The unavailable-model
  // instruction to use the next row is a tabletop contingency, not a fallback.
  const npoGenerationTable = [
    {min:2,max:3,type:'Canoptek Scarab Swarm',weaponIds:['feeder-mandibles']},
    {min:4,max:6,type:'Canoptek Macrocyte Warrior',weaponIds:['gauss-scalpel','tesla-caster']},
    {min:7,max:10,type:'Necron Warrior',weaponIds:['gauss-flayer','gauss-reaper']},
    {min:11,max:11,type:'Canoptek Tomb Crawler',weaponIds:['twin-gauss-reapers']},
    {min:12,max:12,type:'Canoptek Tomb Crawler',weaponIds:['transdimensional-isolator']}
  ];
  const tombsBeyondCountingNpoDefinitionsForValidation=tombsBeyondCountingNpoDefinitions;
  const persistenceNpoDefinitions=Object.freeze({
    ...npoDefinitions,
    ...Object.fromEntries(Object.entries(tombsBeyondCountingNpoDefinitions).map(([type,definition])=>[
      type,Object.freeze({...definition,physicalQuantity:definition.physicalQuantity??Infinity})
    ]))
  });
  const MAX_PHYSICAL_NPOS = Object.values(npoDefinitions).reduce((total,definition)=>total+definition.physicalQuantity,0);
  const TOMB_CRAWLER_TYPE = 'Canoptek Tomb Crawler';
  const ISOLATOR_LOADOUT = 'transdimensional-isolator';

  // Physical Tomb World Event deck, Tomb World Mission Pack pp. 20-22.
  // Card-instance IDs preserve the printed duplicate weighting.
  const eventDefinitions = {
    'subjugation-glyphs':{title:'Subjugation Glyphs',text:'The Guide automatically selects and tests eligible Player operatives without replacement, rolling D6 for each. If a result is higher than an operative’s effective APL, subtract 1 from its APL.',execution:{type:'subjugation-glyphs'},lifecycle:'immediate',duration:'persistent',handlerId:'subjugation-glyphs',gameplayHooks:['effectivePlayerApl'],automationType:'automatic',priority:10},
    'transdimensional-relocation':{title:'Transdimensional Relocation',text:'The Guide automatically selects two random Player operatives. Swap their positions.',execution:{type:'transdimensional-relocation'},duration:'immediate',redrawIfImpossible:true},
    'my-will-be-done':{title:'My Will Be Done',text:'Until the end of the turning point, while an NPO is in the same room as the sarcophagus, its weapons have Accurate 1.',resultText:'Effect active until the end of this Turning Point. The app checks the mapped room when available and asks for confirmation otherwise.',execution:{type:'activate'},lifecycle:'persistent',duration:'turning-point',handlerId:'my-will-be-done',gameplayHooks:['effectiveWeapon'],automationType:'tabletop-answer',priority:20},
    'reanimation-protocols':{title:'Reanimation Protocols',text:'Until the end of the turning point, the first time each NPO would be incapacitated, the Guide automatically rolls one D6. On 4+, it reanimates with 1 wound.',execution:{type:'activate'},lifecycle:'persistent',duration:'turning-point',handlerId:'reanimation-protocols',gameplayHooks:['incapacitationCandidates'],automationType:'automatic',priority:10},
    'dark-of-the-tomb':{title:'Dark of the Tomb',text:'Until the end of the turning point, Player Shoot attack dice cannot be rerolled when the target is more than 8 inches away.',execution:{type:'activate'},lifecycle:'persistent',duration:'turning-point',handlerId:'dark-of-the-tomb',gameplayHooks:['attackRerolls'],automationType:'tabletop-answer',priority:10},
    'countertemporal-shifting':{title:'Countertemporal Shifting',text:'Until the end of the turning point, when an attack die would inflict 3 or more damage on an NPO, the Guide automatically rolls one D6. On 5+, subtract 1 damage from that die.',execution:{type:'activate'},lifecycle:'persistent',duration:'turning-point',handlerId:'countertemporal-shifting',gameplayHooks:['damagePackets'],automationType:'automatic',priority:30},
    'living-metal-flux':{title:'Living Metal Flux',text:'For each NPO that has lost any wounds, the Guide automatically rolls D3 and restores that result plus 2 wounds.',execution:{type:'living-metal-flux'},duration:'immediate'},
    'maze-reforms':{title:'The Maze Reforms',text:'The Guide automatically rolls D3 to determine the maximum number of open hatchways you can close. Close one breach and up to that many open hatchways. If this cannot be resolved, draw another event card.',execution:{type:'maze-reforms'},duration:'immediate',redrawIfImpossible:true},
    'stirrings-of-horror':{title:'Stirrings of Horror',text:'Increase the Threat level by 1. If the Threat level is already 15, draw another event card instead.',execution:{type:'stirrings'},duration:'immediate',redrawIfImpossible:true},
    'chittering-drone':{title:'A Chittering Drone',text:'If a Canoptek Scarab Swarm has lost any wounds, it regains all lost wounds. Otherwise, set up one Ready Canoptek Scarab Swarm with a Conceal order using the placement instructions on the event card. If neither effect is possible, draw another event card.',execution:{type:'chittering-drone'},duration:'immediate',redrawIfImpossible:true},
    'awakened-warrior':{title:'Awakened Warrior',text:'Set up one Ready Necron Warrior with a Conceal order using the placement instructions on the event card. If no eligible Necron Warrior can be placed, draw another event card.',execution:{type:'awakened-warrior'},duration:'immediate',redrawIfImpossible:true},
    ...tombsBeyondCountingEventDefinitions
  };
  const eventDeck = [
    {instanceId:'subjugation-glyphs-1',definitionId:'subjugation-glyphs'},
    {instanceId:'transdimensional-relocation-1',definitionId:'transdimensional-relocation'},
    {instanceId:'my-will-be-done-1',definitionId:'my-will-be-done'},
    {instanceId:'reanimation-protocols-1',definitionId:'reanimation-protocols'},
    {instanceId:'dark-of-the-tomb-1',definitionId:'dark-of-the-tomb'},
    {instanceId:'countertemporal-shifting-1',definitionId:'countertemporal-shifting'},
    {instanceId:'living-metal-flux-1',definitionId:'living-metal-flux'},
    {instanceId:'maze-reforms-1',definitionId:'maze-reforms'},
    {instanceId:'stirrings-of-horror-1',definitionId:'stirrings-of-horror'},
    {instanceId:'chittering-drone-1',definitionId:'chittering-drone'},
    {instanceId:'awakened-warrior-1',definitionId:'awakened-warrior'},
    {instanceId:'awakened-warrior-2',definitionId:'awakened-warrior'}
  ];

  const missionStateFactories = {
    escape:()=>({escapedIds:[],auspexCalibrations:{},objectiveAchieved:false,objectiveAcknowledged:false}),
    sabotage:()=>({completedFeatureIds:[],featureOpenDetails:{},featureTransactions:{}}),
    transponder:()=>({sites:{},transponderFound:false,transponderMarkerId:null,carrierId:null,transponderStatus:'unknown',searchSitesResolved:0,escaped:false,extractionConfirmed:false,completed:false,outcome:null,lastRoll:null,transactions:{}}),
    destruction:()=>({destruction:0}),
    scout:()=>({awakenedRooms:{},scoutedRoomIds:[],scoutedByRoom:{},pendingAwakening:null}),
    regroup:()=>({operativeChecks:{},lastCheckedTurningPoint:0})
  };
  function eventDefinition(definitionId){return eventDefinitions[definitionId]||null;}

  const isRecord = value => Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
  const boundedInteger = (value,min,max,fallback=min) => {
    const number=Number(value);
    return Number.isFinite(number)?Math.max(min,Math.min(max,Math.round(number))):fallback;
  };
  const normalizeIdList = (value,allowedIds=null) => {
    if(!Array.isArray(value))return [];
    const allowed=allowedIds?new Set(allowedIds):null;
    return [...new Set(value.filter(id=>typeof id==='string'&&id&&(allowed?.has(id)??true)))];
  };

  function missionDefinition(missionId=state?.missionId){return missions.find(item=>item.id===missionId)||null;}
  function missionEngine(m=mission(),map=state?.battlefieldNumber){
    const engine=m?.missionEngine;
    if(engine?.type==='sabotage'&&map){
      return {...engine,features:window.TombWorldReconTracking.accessFeatures(map)};
    }
    return engine||null;
  }
  function freshMissionState(m=mission()){
    const factory=missionStateFactories[missionEngine(m)?.type];
    return factory?factory():{};
  }
  function normalizeMissionState(rawMissionState,m,legacyTracker=0,map=state?.battlefieldNumber){
    // Mission JSON loads after localStorage. Preserve saved progress until its
    // mission definition is available, then normalize it against that schema.
    if(!m)return isRecord(rawMissionState)?{...rawMissionState}:null;
    const engine=missionEngine(m,map), base=freshMissionState(m);
    if(!engine)return base;
    const raw=isRecord(rawMissionState)?rawMissionState:{};
    const normalized={...base,...raw};
    if(engine.type==='escape'){
      normalized.escapedIds=normalizeIdList(raw.escapedIds);
      normalized.auspexCalibrations=isRecord(raw.auspexCalibrations)?{...raw.auspexCalibrations}:{};
      normalized.objectiveAchieved=Boolean(raw.objectiveAchieved);
      normalized.objectiveAcknowledged=Boolean(raw.objectiveAcknowledged);
    }else if(engine.type==='sabotage'){
      normalized.completedFeatureIds=Array.isArray(raw.completedFeatureIds)
        ? normalizeIdList(raw.completedFeatureIds,engine.features.map(feature=>feature.id))
        : engine.features.slice(0,boundedInteger(legacyTracker,0,engine.features.length)).map(feature=>feature.id);
      const completedIds=new Set(normalized.completedFeatureIds);
      normalized.featureOpenDetails=isRecord(raw.featureOpenDetails)
        ? Object.fromEntries(Object.entries(raw.featureOpenDetails).filter(([id,detail])=>completedIds.has(id)&&isRecord(detail)).map(([id,detail])=>[id,{...detail,featureId:id,isOpen:true}]))
        : {};
      normalized.featureTransactions=isRecord(raw.featureTransactions)?{...raw.featureTransactions}:{};
    }else if(engine.type==='transponder'){
      normalized.sites=isRecord(raw.sites)?Object.fromEntries(Object.entries(raw.sites).filter(([id,value])=>engine.sites.some(site=>site.id===id)&&['found','empty','available','cleared','transponder','removed'].includes(value)).map(([id,value])=>[id,{found:'transponder',empty:'cleared'}[value]||value])):{};
      const foundEntry=Object.entries(normalized.sites).find(([,value])=>value==='transponder');
      normalized.transponderFound=Boolean(raw.transponderFound||foundEntry||raw.escaped);
      normalized.transponderMarkerId=normalized.transponderFound&&(typeof raw.transponderMarkerId==='string'?engine.sites.some(site=>site.id===raw.transponderMarkerId)&&raw.transponderMarkerId:foundEntry?.[0])||null;
      normalized.carrierId=typeof raw.carrierId==='string'&&raw.carrierId?raw.carrierId:null;
      normalized.escaped=Boolean(raw.escaped);
      normalized.extractionConfirmed=Boolean(raw.extractionConfirmed||normalized.escaped);
      normalized.transponderStatus=normalized.extractionConfirmed?'escaped':normalized.transponderFound?(normalized.carrierId?'carried':'onBattlefield'):'unknown';
      normalized.searchSitesResolved=normalized.transponderFound?engine.sites.length:engine.sites.filter(site=>['cleared','removed'].includes(normalized.sites[site.id])).length;
      normalized.completed=Boolean(raw.completed||normalized.extractionConfirmed);
      normalized.outcome=['victory','defeat'].includes(raw.outcome)?raw.outcome:normalized.extractionConfirmed?'victory':null;
      normalized.transactions=isRecord(raw.transactions)?{...raw.transactions}:{};
      normalized.lastRoll=isRecord(raw.lastRoll)?{...raw.lastRoll}:null;
      if(normalized.transponderMarkerId)engine.sites.forEach(site=>{if(site.id!==normalized.transponderMarkerId&&!normalized.sites[site.id])normalized.sites[site.id]='removed';});
    }else if(engine.type==='destruction'){
      normalized.destruction=Math.max(0,Number.isFinite(Number(raw.destruction))?Number(raw.destruction):Number(legacyTracker)||0);
    }else if(engine.type==='scout'){
      const roomIds=engine.rooms.map(room=>room.id), allowedRooms=new Set(roomIds), rosterIds=new Set(state.playerRoster||[]);
      normalized.awakenedRooms=isRecord(raw.awakenedRooms)?Object.fromEntries(Object.entries(raw.awakenedRooms).filter(([roomId,awakening])=>allowedRooms.has(roomId)&&isRecord(awakening)).map(([roomId,awakening])=>[roomId,{...awakening,roomId,awakened:true,scouted:Boolean(awakening.scouted||raw.scoutedRoomIds?.includes(roomId)),count:boundedInteger(awakening.count,0,5),generatedNpoIds:normalizeIdList(awakening.generatedNpoIds||awakening.operativeIds),operativeIds:normalizeIdList(awakening.operativeIds||awakening.generatedNpoIds),placementConfirmed:awakening.placementConfirmed!==false}])):{};
      normalized.scoutedRoomIds=Array.isArray(raw.scoutedRoomIds)
        ? normalizeIdList(raw.scoutedRoomIds,roomIds)
        : engine.rooms.slice(0,boundedInteger(legacyTracker,0,engine.rooms.length)).map(room=>room.id);
      normalized.scoutedByRoom=isRecord(raw.scoutedByRoom)?Object.fromEntries(Object.entries(raw.scoutedByRoom).filter(([roomId,operativeId])=>allowedRooms.has(roomId)&&rosterIds.has(operativeId))):{};
      normalized.pendingAwakening=isRecord(raw.pendingAwakening)&&['select','resolving'].includes(raw.pendingAwakening.phase)
        ? {...raw.pendingAwakening,phase:raw.pendingAwakening.phase==='resolving'&&allowedRooms.has(raw.pendingAwakening.roomId)?'resolving':'select',roomId:allowedRooms.has(raw.pendingAwakening.roomId)?raw.pendingAwakening.roomId:null,source:['operate-hatch','breach','first-entry'].includes(raw.pendingAwakening.source)?raw.pendingAwakening.source:'first-entry'}
        : null;
    }else if(engine.type==='regroup'){
      normalized.operativeChecks=isRecord(raw.operativeChecks)?{...raw.operativeChecks}:{};
      normalized.lastCheckedTurningPoint=boundedInteger(raw.lastCheckedTurningPoint,0,999);
    }
    return normalized;
  }

  const inertVariantHooks=Object.freeze({
    startingRosterGeneration:value=>value,
    reinforcementGeneration:value=>value,
    eventGeneratedNpoReplacement:value=>value,
    eventDeckAdditions:()=>[],
    missionRequestedNpoReplacement:value=>value,
    npoSetupReplacement:value=>value
  });
  const optionalReplacement=(request,originalType,replacements)=>request?.type===originalType?{...request,replacementOptions:[request.type,...replacements]}:request;
  const variantHooks=({replaceType=null,replacements=[],eventId=null,crownworld=false}={})=>Object.freeze({
    ...inertVariantHooks,
    startingRosterGeneration:value=>optionalReplacement(value,replaceType,replacements),
    reinforcementGeneration:value=>optionalReplacement(value,replaceType,replacements),
    eventGeneratedNpoReplacement:value=>optionalReplacement(value,replaceType,replacements),
    missionRequestedNpoReplacement:value=>optionalReplacement(value,replaceType,replacements),
    eventDeckAdditions:()=>eventId?[{instanceId:`${eventId}-1`,definitionId:eventId}]:[],
    npoSetupReplacement:value=>crownworld&&value?.type===TOMB_CRAWLER_TYPE?{...value,mandatoryPair:['Royal Warden','Lychguard']}:value
  });
  const TOMB_WORLD_VARIANTS=Object.freeze({
    standard:Object.freeze({id:'standard',name:'Standard Tomb World',available:true,summary:'Use the normal Tomb World NPO generation table and event deck.',briefing:'Standard Tomb World',hooks:inertVariantHooks}),
    'flayer-curse':Object.freeze({id:'flayer-curse',name:'Flayer Curse Infected Tomb',available:true,summary:'Flayed Ones may replace Necron Warriors. Adds the Flesh Hunger event.',briefing:'Flayed One replacements + Flesh Hunger',hooks:variantHooks({replaceType:'Necron Warrior',replacements:['Flayed One'],eventId:'flesh-hunger'})}),
    'destroyer-cult':Object.freeze({id:'destroyer-cult',name:'Destroyer Cult Tomb',available:true,summary:'Skorpekh and Hexmark Destroyers may replace Tomb Crawlers. Adds Rewards of Annihilation.',briefing:'Destroyer replacements + Rewards of Annihilation',hooks:variantHooks({replaceType:TOMB_CRAWLER_TYPE,replacements:['Skorpekh Destroyer','Hexmark Destroyer'],eventId:'rewards-of-annihilation'})}),
    crownworld:Object.freeze({id:'crownworld',name:'Crownworld of the Dynasty Tomb',available:true,summary:'The first Tomb Crawler setup becomes a Royal Warden and Lychguard. Awakened Warrior may instead create a Lychguard. Adds Enforcer of the Phaerons.',briefing:'Royal Warden/Lychguard replacements + Enforcer of the Phaerons',hooks:variantHooks({eventId:'enforcer-of-the-phaerons',crownworld:true})})
  });
  function currentTombWorldVariant(){return TOMB_WORLD_VARIANTS[state?.tombWorldVariant]||TOMB_WORLD_VARIANTS.standard;}
  function isFlayerCurseTomb(){return currentTombWorldVariant().id==='flayer-curse';}
  function isDestroyerCultTomb(){return currentTombWorldVariant().id==='destroyer-cult';}
  function isCrownworldTomb(){return currentTombWorldVariant().id==='crownworld';}
  function tombWorldVariantHook(name,value){
    const hook=currentTombWorldVariant().hooks[name];
    return typeof hook==='function'?hook(value):value;
  }
  function tombWorldEventDeckAdditions(){return tombWorldVariantHook('eventDeckAdditions',undefined);}
  function eventDeckForVariant(variantId=state?.tombWorldVariant){
    const variant=TOMB_WORLD_VARIANTS[variantId]||TOMB_WORLD_VARIANTS.standard;
    return [...eventDeck,...variant.hooks.eventDeckAdditions()];
  }
  function replaceEventGeneratedNpo(request){return tombWorldVariantHook('eventGeneratedNpoReplacement',request);}
  function replaceMissionRequestedNpo(request){return tombWorldVariantHook('missionRequestedNpoReplacement',request);}
  function replaceNpoAtSetup(request){return tombWorldVariantHook('npoSetupReplacement',request);}
  function resolveVariantNpoRequest(request,{choice=null,transactionId=null}={}){
    if(!request?.replacementOptions?.length)return request;
    const options=request.replacementOptions.filter(type=>Boolean(npoDefinition(type)));
    const prior=transactionId&&state.variantState?.replacementTransactions?.[transactionId];
    const pvpDecisionPending=isPvpMode()&&!options.includes(choice)&&!prior?.committed;
    const selected=options.includes(prior?.selectedType)?prior.selectedType
      :options.includes(choice)?choice
      :isPvpMode()?options[0]
      :isFlayerCurseTomb()&&options.includes('Flayed One')?'Flayed One'
      :isDestroyerCultTomb()&&options.includes('Skorpekh Destroyer')?'Skorpekh Destroyer'
      :options[Math.floor(Math.random()*options.length)];
    const resolved={...request,type:selected};
    if(pvpDecisionPending){resolved.replacementOptions=[...options];resolved.replacementTransactionId=transactionId;}
    else{delete resolved.replacementOptions;delete resolved.replacementTransactionId;}
    if(selected!==request.type)delete resolved.weaponId;
    if(transactionId){
      state.variantState.replacementTransactions[transactionId]={id:transactionId,originalType:request.type,originalWeaponId:request.weaponId,options:[...options],selectedType:selected,owner:isPvpMode()?'necron-controller':'guide',committed:!pvpDecisionPending};
      if(!pvpDecisionPending)log(`${currentTombWorldVariant().name}: ${request.type} request generated ${selected}.`);
    }
    return resolved;
  }

  const initialState = () => ({
    version:APP_VERSION, saveVersion:currentSaveVersion(), gameMode:null, screen:'home', tab:'play', setupStep:0, missionId:null, battlefieldNumber:null, choosingBattlefield:false,
    backgroundSelection:null, recapId:null,
    setupChecks:{}, restlessTombEnabled:false, difficulty:'normal', deadlyEncountersEnabled:false, deadlyEncountersState:DeadlyEncounters.emptyState(), tombWorldVariant:'standard', roster:[], playerTeamId:'', playerTeamFile:'', playerRoster:[], playerDisplayNumbers:{}, playerRosterInitializedForTeamId:'', playerCount:0, playerReady:0, playerDeployed:false, turningPoint:0,
    threat:0, initiative:'player', phase:'setup', nextSide:'player', tracker:0, activationFinishedForTurningPoint:{player:false,npo:false},
    activeNpoId:null, journal:[], lastActivation:null, newIds:[], completed:false,
    strategyStage:null, strategyData:null, strategyPipeline:null, missionReadyContext:{turningPoint:null,sarcophagusControllers:0}, activationNumber:0,totalActivationsThisTP:0, playerActivated:0, npoActivated:0,
    activationHistory:[], playerActivatedIds:[], playerCasualtyIds:[], playerWounds:{}, playerOperativeStates:{}, reinforcementState:{turningPoint:0,status:'idle',operativeIds:[],blockedOperativeIds:[],blocked:0,blockedByCapacity:0,blockedByInventory:0},
    gradeMilestone:null, gradeMilestoneSequence:0, tpStartThreat:0, tpStartGrade:0, tpStartDestroyedNpos:0, tpStartPlayerCasualties:0,
    npoAttackTargetId:null,
    npoAttackSummary:null, combatState:null, fightState:null, pendingDice:null, weaponRuleResolution:null, hotResolution:null, missionState:null, missionRuntime:null, missionActionContext:null, startingNpoGeneration:null,
    npoRuleState:{aplModifiers:[],pendingMovementEffects:[],oncePerTurningPoint:{},reanimatedTargetIds:[],incapacitationTriggers:[],stage3Triggers:{}},
    eventState:{available:eventDeck.map(card=>card.instanceId),used:[],active:[],transactions:{},playerAplModifiers:[],reanimationAttempts:{},rewardsTriggers:[]}, variantState:{crownworldFirstCrawlerConsumed:false,replacementTransactions:{}}, gameEnd:null,
    finalResolution:{pending:false,turningPointEnded:false,cleanupComplete:false,battleEndHookComplete:false,resultLogged:false,invalidSaveCorrected:false}
  });

  const loadedSave = load();
  const pendingStoredMigration=loadedSave?.report?.requiresRegeneration?loadedSave:null;
  const loadedState=pendingStoredMigration?null:loadedSave?.state;
  let storedMigrationNoticeShown=false;
  let state;
  let startupInitializationError=null;
  try{state=normalizeState(loadedState || initialState());}
  catch(error){
    startupInitializationError=error;
    state=initialState();
    console.error('[Startup] Saved activation restoration failed; the stored save was preserved.',error);
  }
  let lastRenderedStepKey = null;
  let focusedRelocationInstanceId = null;
  let startingNpoTimer = null;
  let threatAdjustOpen = false;
  let expandedRosterCategories = null;
  const eventRedrawsInProgress = new Set();
  let rewardsQueueInProgress=false;
  function autoSelectRequiredPlayerOperatives(){
    if(!playerTeamData||state.playerRosterInitializedForTeamId===playerTeamData.teamId)return;
    state.playerRosterInitializedForTeamId=playerTeamData.teamId;
    const operatives=playerTeamData.operatives||[];
    const requiredCategories=(playerTeamData.rosterCategories||[])
      .map(category=>({count:Number(category.requiredCount||0),eligible:operatives.filter(operative=>operative.category===category.id)}))
      .filter(category=>category.count>0);
    const selected=new Set(state.playerRoster||[]);
    requiredCategories.forEach(category=>{
      if(category.eligible.length===category.count)category.eligible.forEach(operative=>selected.add(operative.id));
    });
    state.playerRoster=[...selected];
    state.playerCount=state.playerRoster.length;
    state.playerReady=state.playerCount;
    initializePlayerWounds();
    objectiveEngine?.refreshMissionContext(missionLifecycleContext());
  }

  function applyPlayerRoster(operativeIds){
    state.playerRoster=[...operativeIds];
    state.playerDisplayNumbers={};
    state.playerCount=state.playerRoster.length;
    state.playerReady=state.playerCount;
    state.playerCasualtyIds=[];
    state.playerOperativeStates=Object.fromEntries(state.playerRoster.map(id=>[id,{inPlay:true}]));
    initializePlayerWounds();
    state.playerActivatedIds=[];
    state.playerDeployed=false;
    objectiveEngine?.refreshMissionContext(missionLifecycleContext());
  }

  function randomPlayerRoster(){
    const operatives=playerTeamData?.operatives||[];
    const rules=playerTeamData?.selectionRules||{};
    const {maxRoster}=playerRosterLimits();
    const selected=new Set();
    const shuffled=items=>{
      const result=[...items];
      for(let index=result.length-1;index>0;index--){
        const swapIndex=Math.floor(Math.random()*(index+1));
        [result[index],result[swapIndex]]=[result[swapIndex],result[index]];
      }
      return result;
    };
    const addRandom=(items,count)=>shuffled(items.filter(operative=>!selected.has(operative.id))).slice(0,count).forEach(operative=>selected.add(operative.id));

    if(rules.leader?.operativeId)selected.add(rules.leader.operativeId);
    (playerTeamData?.rosterCategories||[]).forEach(category=>{
      const required=Number(category.requiredCount||0);
      const current=operatives.filter(operative=>operative.category===category.id&&selected.has(operative.id)).length;
      addRandom(operatives.filter(operative=>operative.category===category.id),Math.max(0,required-current));
    });
    // Random Deathwatch teams should include one Gravis, matching the setup gate.
    if(operatives.some(operative=>operative.gravis)&&!operatives.some(operative=>operative.gravis&&selected.has(operative.id)))addRandom(operatives.filter(operative=>operative.gravis),1);
    const troopersRequired=Number(rules.mandatoryTroopers||0);
    const troopersSelected=operatives.filter(operative=>operative.role==='Trooper'&&selected.has(operative.id)).length;
    addRandom(operatives.filter(operative=>operative.role==='Trooper'),Math.max(0,troopersRequired-troopersSelected));

    for(const operative of shuffled(operatives)){
      if(selected.size>=maxRoster)break;
      if(selected.has(operative.id))continue;
      const category=(playerTeamData?.rosterCategories||[]).find(candidate=>candidate.id===operative.category);
      const categoryMaximum=Number(category?.maxCount??Infinity);
      if(Number.isFinite(categoryMaximum)&&operatives.filter(candidate=>candidate.category===operative.category&&selected.has(candidate.id)).length>=categoryMaximum)continue;
      const maxGunners=Number(rules.maxGunners||Infinity);
      if(operative.role==='Gunner'&&operatives.filter(candidate=>candidate.role==='Gunner'&&selected.has(candidate.id)).length>=maxGunners)continue;
      const maxGravis=Number(rules.maxGravis||1);
      if(operative.gravis&&operatives.filter(candidate=>candidate.gravis&&selected.has(candidate.id)).length>=maxGravis)continue;
      const selectionGroupMaximum=Number(rules.selectionGroupMax??Infinity);
      if(operative.selectionGroup&&Number.isFinite(selectionGroupMaximum)&&operatives.filter(candidate=>candidate.selectionGroup===operative.selectionGroup&&selected.has(candidate.id)).length>=selectionGroupMaximum)continue;
      selected.add(operative.id);
    }
    if(!playerRosterValidation([...selected]).valid){showToast('Could not generate a legal team. Please try again.');return;}
    applyPlayerRoster(selected);
  }

  function save(){
    if(objectiveEngine){
      const pendingDiceResults=state.missionRuntime?.pendingDiceResults;
      state.missionRuntime=objectiveEngine.getMissionRuntime();
      if(pendingDiceResults)state.missionRuntime.pendingDiceResults=pendingDiceResults;
    }
    state.version=APP_VERSION;
    state.saveVersion=currentSaveVersion();
    // Keep recap metadata independent of the playable save. A roster migration
    // may correctly block resuming a battle but must not block video export.
    if(state.recapId&&state.missionId&&['victory','defeat'].includes(state.gameEnd)){
      try{localStorage.setItem(RECAP_METADATA_KEY,JSON.stringify({recapId:state.recapId,missionId:state.missionId,gameEnd:state.gameEnd}));}catch{}
    }
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(createPersistedSave(state)));return true;}
    catch{showToast('The game could not be saved. Check available browser storage.');return false;}
  }
  function load(){
    try{
      const saved=localStorage.getItem(STORAGE_KEY);
      if(!saved)return null;
      const parsed=JSON.parse(saved);
      return migrateSupportedSave(parsed);
    }catch(error){
      console.warn('[Persistence] Saved game could not be loaded; the original save was left unchanged.',error);
      return null;
    }
  }
  function migrateSupportedSave(input){
    const migration=migrateSaveDetailed(input,persistenceNpoDefinitions);
    const invalidVariantNpos=[...new Set((Array.isArray(migration.state.roster)?migration.state.roster:[])
      .filter(npo=>tombsBeyondCountingNpoDefinitionsForValidation[npo.type]&&!variantAllowsExpansionNpo(npo.type,migration.state.tombWorldVariant))
      .map(npo=>npo.type))];
    migration.report.invalidVariantNpos=invalidVariantNpos;
    if(invalidVariantNpos.length){migration.report.requiresRegeneration=true;migration.report.outcome='regeneration-required';}
    return migration;
  }
  function recoverInvalidMission(){
    if(!state.missionId||missionDefinition(state.missionId))return false;
    state.missionId=null;
    state.missionState=null;
    state.screen='setup';
    showToast('The saved mission is unavailable. Select a mission to continue.');
    return true;
  }
  function normalizeState(raw){
    raw=isRecord(raw)?raw:{};
    if(Array.isArray(raw.roster)){
      const validation=validateNpoRoster(raw.roster);
      if(!validation.valid)throw new Error(`Saved NPO roster is invalid: ${validation.errors.join(' ')}`);
    }
    const base=initialState(), merged={...base,...raw};
    merged.battlefieldNumber=window.TombWorldReconTracking?.battlefields?.includes(raw.battlefieldNumber)?raw.battlefieldNumber:null;
    merged.choosingBattlefield=raw.choosingBattlefield===true&&raw.setupStep===0&&!!raw.missionId&&experimentalFeaturesEnabled()&&['solo','pvp'].includes(raw.gameMode);
    merged.recapId=typeof raw.recapId==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(raw.recapId)?raw.recapId:null;
    merged.reconTerrain=raw.reconTerrain?.missionId===raw.missionId&&Array.isArray(raw.reconTerrain?.openDoors)?{missionId:raw.missionId,openDoors:[...new Set(raw.reconTerrain.openDoors.filter(id=>Number.isInteger(id)&&id>=0&&id<20))]}:null;
    merged.gameMode=raw.gameMode===null?null:(raw.gameMode==='pvp'?'pvp':'solo');
    merged.activationFinishedForTurningPoint={
      player:raw.activationFinishedForTurningPoint?.player===true,
      npo:raw.activationFinishedForTurningPoint?.npo===true
    };
    merged.gradeMilestoneSequence=Math.max(0,Math.trunc(Number(raw.gradeMilestoneSequence)||0));
    if(isRecord(raw.gradeMilestone)){
      const tracked=typeof raw.gradeMilestone.instanceId==='string'&&typeof raw.gradeMilestone.narrationSeen==='boolean';
      const trackedSequence=tracked?Number(raw.gradeMilestone.instanceId.match(/^grade:\d+:(\d+)$/)?.[1]):0;
      merged.gradeMilestoneSequence=Math.max(merged.gradeMilestoneSequence,Math.trunc(trackedSequence)||0);
      merged.gradeMilestone={...raw.gradeMilestone,
        instanceId:tracked?raw.gradeMilestone.instanceId:`grade:${raw.gradeMilestone.grade}:legacy`,
        narrationSeen:tracked?raw.gradeMilestone.narrationSeen:true};
    }else merged.gradeMilestone=null;
    if(!['home','help','setup','game'].includes(merged.screen))merged.screen='home';
    if(!['play','mission','roster','player-roster','journal','help'].includes(merged.tab))merged.tab='play';
    merged.turningPoint=boundedInteger(raw.turningPoint,0,999);
    merged.threat=boundedInteger(raw.threat,0,15);
    merged.difficulty=['hard','extreme'].includes(raw.difficulty)?raw.difficulty:'normal';
    merged.restlessTombEnabled=raw.restlessTombEnabled===true;
    merged.deadlyEncountersEnabled=raw.deadlyEncountersEnabled===true;
    merged.deadlyEncountersState=DeadlyEncounters.normalizeState(raw.deadlyEncountersState);
    merged.tombWorldVariant=TOMB_WORLD_VARIANTS[raw.tombWorldVariant]?raw.tombWorldVariant:'standard';
    merged.roster=Array.isArray(raw.roster)?raw.roster.map(normalizeNpo).filter(Boolean):[];
    const usedDisplayNumbers={};
    if(!merged.roster.some(npo=>npo.physicalReuse===true))merged.roster.forEach(npo=>{
      const definition=npoDefinition(npo.type);
      if(definition?.physicalQuantity<=1){npo.displayNumber=null;return;}
      const used=usedDisplayNumbers[npo.type]||(usedDisplayNumbers[npo.type]=new Set());
      const preferredNumber=Number.isInteger(npo.displayNumber)?npo.displayNumber:null;
      npo.displayNumber=allocateDisplayNumber(used,preferredNumber);
    });
    if(Number(raw.turningPoint)>0){
      const importedRoster=Array.isArray(raw.roster)?raw.roster:[];
      const explicitStates=new Set(importedRoster.filter(isRecord).filter(npo=>['reserve','deployed','out-of-action'].includes(npo.battlefieldState)).map(npo=>npo.id));
      merged.roster.filter(npo=>npo.wounds>0&&!explicitStates.has(npo.id)).forEach(npo=>{npo.battlefieldState='deployed';npo.deployed=true;});
    }
    const importedDormancy=new Map((Array.isArray(raw.roster)?raw.roster:[])
      .filter(npo=>isRecord(npo)&&typeof npo.id==='string'&&typeof npo.dormant==='boolean')
      .map(npo=>[npo.id,npo.dormant]));
    merged.roster.forEach(npo=>{
      if(!npo)return;
      if(npo.battlefieldState==='out-of-action'||npo.wounds<=0){
        npo.dormant=false;
        npo.ready=false;
        return;
      }
      if(npo.battlefieldState==='reserve'){
        npo.dormant=false;
        return;
      }
      npo.dormant=importedDormancy.has(npo.id)?importedDormancy.get(npo.id):merged.threat===0;
      if(npo.dormant)npo.ready=false;
    });
    merged.journal=Array.isArray(raw.journal)?raw.journal.filter(isRecord):[];
    const importedFinalResolution=isRecord(raw.finalResolution)?raw.finalResolution:{};
    merged.finalResolution={
      // Pending resolution represented the retired four-Turning-Point fallback.
      pending:false,
      turningPointEnded:Boolean(importedFinalResolution.turningPointEnded),
      cleanupComplete:Boolean(importedFinalResolution.cleanupComplete),
      battleEndHookComplete:Boolean(importedFinalResolution.battleEndHookComplete),
      resultLogged:Boolean(importedFinalResolution.resultLogged),
      invalidSaveCorrected:Boolean(importedFinalResolution.invalidSaveCorrected)
    };
    merged.newIds=normalizeIdList(raw.newIds,merged.roster.map(npo=>npo.id));
    const importedReinforcements=isRecord(raw.reinforcementState)?raw.reinforcementState:{};
    const reinforcementIds=normalizeIdList(importedReinforcements.operativeIds,merged.roster.map(npo=>npo.id));
    const blockedReinforcementIds=normalizeIdList(importedReinforcements.blockedOperativeIds,merged.roster.map(npo=>npo.id))
      .filter(id=>!reinforcementIds.includes(id)&&merged.roster.some(npo=>npo.id===id&&npo.battlefieldState==='reserve'));
    const reinforcementStatus=['idle','placement','complete','blocked'].includes(importedReinforcements.status)?importedReinforcements.status:'idle';
    const blockedReinforcements=boundedInteger(importedReinforcements.blocked,0,MAX_NPOS);
    const hasCapacityReason=Number.isFinite(Number(importedReinforcements.blockedByCapacity));
    const hasInventoryReason=Number.isFinite(Number(importedReinforcements.blockedByInventory));
    const hasBlockedReasons=hasCapacityReason||hasInventoryReason;
    const deployedCount=merged.roster.filter(npo=>npo.battlefieldState==='deployed'&&npo.wounds>0).length;
    const legacyCapacityBlocked=Math.min(blockedReinforcements,Math.max(0,reinforcementIds.length+blockedReinforcements-Math.max(0,MAX_NPOS-deployedCount)));
    const blockedByCapacity=hasBlockedReasons
      ? hasCapacityReason?boundedInteger(importedReinforcements.blockedByCapacity,0,blockedReinforcements):Math.max(0,blockedReinforcements-boundedInteger(importedReinforcements.blockedByInventory,0,blockedReinforcements))
      : legacyCapacityBlocked;
    const blockedByInventory=hasInventoryReason?boundedInteger(importedReinforcements.blockedByInventory,0,blockedReinforcements-blockedByCapacity):blockedReinforcements-blockedByCapacity;
    merged.reinforcementState={
      turningPoint:boundedInteger(importedReinforcements.turningPoint,0,merged.turningPoint),
      status:reinforcementStatus==='placement'&&!reinforcementIds.length?'idle':reinforcementStatus,
      operativeIds:reinforcementIds,
      blockedOperativeIds:blockedReinforcementIds,
      blocked:blockedReinforcements,
      blockedByCapacity,
      blockedByInventory
    };
    if(merged.reinforcementState.status==='placement'){
      merged.reinforcementState.operativeIds.forEach(id=>{
        const npo=merged.roster.find(item=>item.id===id);
        if(!npo||npo.reinforcement?.placementConfirmed)return;
        npo.battlefieldState='reserve';npo.deployed=false;npo.dormant=false;npo.ready=false;
      });
    }
    merged.activationHistory=Array.isArray(raw?.activationHistory)?raw.activationHistory:[];
    merged.playerActivatedIds=Array.isArray(raw?.playerActivatedIds)?raw.playerActivatedIds:[];
    merged.playerCasualtyIds=Array.isArray(raw?.playerCasualtyIds)?raw.playerCasualtyIds:[];
    merged.playerWounds=raw?.playerWounds&&typeof raw.playerWounds==='object'?{...raw.playerWounds}:{};
    merged.combatState=isRecord(raw.combatState)&&raw.combatState.side==='player'&&isRecord(raw.combatState.stage)
      ? {side:'player',stage:{...normalizePendingAttackResultLists(raw.combatState.stage),threatDiceResolving:false}}
      : null;
    merged.weaponRuleResolution=normalizeMultiTargetAttackSequence(raw.weaponRuleResolution,
      raw.lastActivation?.combatDraft?.profile||raw.combatState?.stage?.shootCombatDraft?.profile);
    merged.hotResolution=normalizeHotResolution(raw.hotResolution);
    merged.playerRoster=Array.isArray(raw?.playerRoster)?raw.playerRoster:[];
    merged.playerDisplayNumbers=isRecord(raw?.playerDisplayNumbers)
      ? Object.fromEntries(Object.entries(raw.playerDisplayNumbers).filter(([id,number])=>merged.playerRoster.includes(id)&&Number.isInteger(number)&&number>0))
      : {};
    const importedPlayerStates=isRecord(raw?.playerOperativeStates)?raw.playerOperativeStates:{};
    merged.playerOperativeStates=Object.fromEntries(merged.playerRoster.map(id=>{
      const imported=isRecord(importedPlayerStates[id])?importedPlayerStates[id]:null;
      return [id,imported?.inPlay===false
        ? {...imported,inPlay:false,...(typeof imported.offBoardReason==='string'&&imported.offBoardReason?{offBoardReason:imported.offBoardReason}:{})}
        : {...(imported||{}),inPlay:true}];
    }));
    merged.setupChecks=raw?.setupChecks&&!Array.isArray(raw.setupChecks)&&typeof raw.setupChecks==='object'?{...raw.setupChecks}:{};
    const importedRuleState=isRecord(raw?.npoRuleState)?raw.npoRuleState:{};
    merged.npoRuleState={
      aplModifiers:Array.isArray(importedRuleState.aplModifiers)?importedRuleState.aplModifiers.filter(isRecord).map(modifier=>({...modifier})):[],
      pendingMovementEffects:Array.isArray(importedRuleState.pendingMovementEffects)?importedRuleState.pendingMovementEffects.filter(isRecord).map(effect=>({...effect})):[],
      oncePerTurningPoint:isRecord(importedRuleState.oncePerTurningPoint)?{...importedRuleState.oncePerTurningPoint}:{},
      reanimatedTargetIds:normalizeIdList(importedRuleState.reanimatedTargetIds),
      incapacitationTriggers:normalizeIdList(importedRuleState.incapacitationTriggers),
      stage3Triggers:isRecord(importedRuleState.stage3Triggers)?Object.fromEntries(Object.entries(importedRuleState.stage3Triggers).filter(([,trigger])=>isRecord(trigger)).map(([id,trigger])=>[id,{...trigger}])):{}
    };
    merged.fightState=isRecord(raw?.fightState)&&raw.fightState.version===1
      ? normalizeFightState(raw.fightState,merged.roster)
      : null;
    // Aggregate pre-v9.1.1 melee drafts cannot be converted into alternating
    // Strike/Block state. Reset only that unfinished action; preserve the battle.
    if(!merged.fightState&&merged.combatState?.side==='player'&&isRecord(merged.combatState.stage?.meleeCombatDraft)){
      merged.combatState={...merged.combatState,stage:{...merged.combatState.stage,meleeCombatDraft:null,pendingMelee:null,pendingMeleeResults:[]}};
    }
    if(!merged.fightState&&merged.lastActivation?.pendingAction?.id==='fight'&&isRecord(merged.lastActivation.combatDraft)){
      merged.lastActivation={...merged.lastActivation,combatDraft:null,targetConfirmed:false,attackResolved:false};
    }
    merged.startingNpoGeneration=isRecord(raw?.startingNpoGeneration)
      ? {...raw.startingNpoGeneration,dice:Array.isArray(raw.startingNpoGeneration.dice)?raw.startingNpoGeneration.dice.map(value=>boundedInteger(value,1,3,1)):[]}
      : null;
    if(merged.startingNpoGeneration){
      const rosterIds=merged.roster.map(npo=>npo.id);
      merged.startingNpoGeneration.deployedNpoIds=normalizeIdList(merged.startingNpoGeneration.deployedNpoIds,rosterIds);
      const deployedIds=new Set(merged.startingNpoGeneration.deployedNpoIds);
      merged.startingNpoGeneration.reserveNpoIds=normalizeIdList(merged.startingNpoGeneration.reserveNpoIds,rosterIds).filter(id=>!deployedIds.has(id));
      if(!merged.startingNpoGeneration.deployedNpoIds.length&&!merged.startingNpoGeneration.reserveNpoIds.length){
        // Legacy starting rosters contained only the mission-roll quantity, so
        // preserving prior gameplay means treating every surviving entry as deployed.
        merged.roster.filter(npo=>npo.battlefieldState!=='out-of-action').forEach(npo=>{npo.battlefieldState='deployed';npo.deployed=true;});
        merged.startingNpoGeneration.deployedNpoIds=merged.roster.filter(npo=>npo.battlefieldState==='deployed').map(npo=>npo.id);
        merged.startingNpoGeneration.reserveNpoIds=[];
        merged.startingNpoGeneration.availableNpos=merged.startingNpoGeneration.deployedNpoIds.length;
        merged.startingNpoGeneration.deploymentCount=Math.min(merged.startingNpoGeneration.missionRoll,merged.startingNpoGeneration.availableNpos);
      }
    }
    if(raw.version==='5.6.0'&&merged.screen==='setup'&&merged.startingNpoGeneration?.navigationComplete){
      merged.setupStep=Math.max(0,Number(merged.setupStep||0)-1);
      merged.version=APP_VERSION;
    }
    merged.playerTeamId=raw?.playerTeamId||'';
    if(isRecord(raw.strategyData)){
      const legacyEvent=raw.strategyData.event;
      const legacyTitle=Array.isArray(legacyEvent)?legacyEvent[0]:legacyEvent?.title;
      const legacyDefinitionId=Object.keys(eventDefinitions).find(id=>eventDefinitions[id].title===legacyTitle);
      const event=legacyDefinitionId?eventRecord({instanceId:`legacy-${legacyDefinitionId}`,definitionId:legacyDefinitionId}):legacyEvent;
      const playerRoll=isD6Result(raw.strategyData.playerRoll)?raw.strategyData.playerRoll:null;
      const npoRoll=isD6Result(raw.strategyData.npoRoll)?raw.strategyData.npoRoll:null;
      const hasRolledInitiative=playerRoll!==null&&npoRoll!==null;
      const initiativeRolls=Array.isArray(raw.strategyData.initiativeRolls)
        ? raw.strategyData.initiativeRolls.filter(round=>isRecord(round)&&isD6Result(round.playerRoll)&&isD6Result(round.npoRoll)).map(round=>({playerRoll:round.playerRoll,npoRoll:round.npoRoll}))
        : [];
      merged.strategyData={
        ...raw.strategyData,
        event,
        playerRoll,
        npoRoll,
        initiativeRolls,
        events:Array.isArray(raw.strategyData.events)?raw.strategyData.events:(event?[{...event,status:raw.strategyData.eventPending?'drawn':'resolved'}]:[]),
        eventIndex:Number.isInteger(raw.strategyData.eventIndex)?raw.strategyData.eventIndex:0,
        initiativeMode:['rolled','automatic','pending'].includes(raw.strategyData.initiativeMode)
          ? raw.strategyData.initiativeMode
          : hasRolledInitiative?'rolled':'automatic',
        initiativeReason:raw.strategyData.initiativeReason||(raw?.turningPoint===1?'Turning Point 1':'Legacy automatic initiative'),
        viewStep:['actions','events','review'].includes(raw.strategyData.viewStep)
          ? raw.strategyData.viewStep
          : raw.strategyData.eventPending
            ? 'events'
            : raw.reinforcementState?.status==='placement'
              ? 'review'
              : 'actions'
      };
      if(merged.strategyData.initiativeMode==='rolled'&&hasRolledInitiative&&playerRoll!==npoRoll){
        merged.strategyData.suggestedInitiative=npoRoll>playerRoll?'npo':'player';
      }
    }else merged.strategyData=null;
    const importedEvents=isRecord(raw.eventState)?raw.eventState:{},variantDeck=eventDeckForVariant(merged.tombWorldVariant);
    const validInstances=new Set(variantDeck.map(card=>card.instanceId));
    const available=Array.isArray(importedEvents.available)?normalizeIdList(importedEvents.available,validInstances):variantDeck.map(card=>card.instanceId);
    const used=normalizeIdList(importedEvents.used,validInstances).filter(id=>!available.includes(id));
    variantDeck.forEach(card=>{if(!available.includes(card.instanceId)&&!used.includes(card.instanceId))available.push(card.instanceId);});
    const normalizedActive=Array.isArray(importedEvents.active)?importedEvents.active.map(event=>{
      if(!isRecord(event))return null;
      const deckRecord=variantDeck.find(card=>card.instanceId===event.instanceId);
      const definitionId=event.definitionId||deckRecord?.definitionId;
      return eventDefinitions[definitionId]?{...event,definitionId}:null;
    }).filter(event=>event&&event.expiresAfterTurningPoint>=merged.turningPoint):[];
    merged.eventState={
      available,
      used,
      active:normalizedActive,
      transactions:isRecord(importedEvents.transactions)?{...importedEvents.transactions}:{},
      playerAplModifiers:Array.isArray(importedEvents.playerAplModifiers)?importedEvents.playerAplModifiers.filter(isRecord).map(item=>({...item})):[],
      reanimationAttempts:isRecord(importedEvents.reanimationAttempts)?{...importedEvents.reanimationAttempts}:{},
      rewardsTriggers:Array.isArray(importedEvents.rewardsTriggers)?importedEvents.rewardsTriggers.filter(isRecord).map(trigger=>({...trigger})):[]
    };
    const importedVariantState=isRecord(raw.variantState)?raw.variantState:{};
    merged.variantState={crownworldFirstCrawlerConsumed:Boolean(importedVariantState.crownworldFirstCrawlerConsumed),replacementTransactions:isRecord(importedVariantState.replacementTransactions)?{...importedVariantState.replacementTransactions}:{}};
    const livingImportedPlayers=merged.playerRoster.filter(id=>merged.playerOperativeStates[id]?.inPlay!==false&&!merged.playerCasualtyIds.includes(id)).length;
    merged.missionReadyContext=raw?.missionReadyContext&&typeof raw.missionReadyContext==='object'
      ? {turningPoint:Number.isInteger(raw.missionReadyContext.turningPoint)?raw.missionReadyContext.turningPoint:null,sarcophagusControllers:normalizeSarcophagusControllers(raw.missionReadyContext.sarcophagusControllers,livingImportedPlayers)}
      : {turningPoint:null,sarcophagusControllers:0};
    merged.strategyPipeline=isRecord(raw.strategyPipeline)
      ? {...raw.strategyPipeline,completed:Array.isArray(raw.strategyPipeline.completed)?raw.strategyPipeline.completed:[]}
      : null;
    merged.gameEnd=['victory','defeat'].includes(raw?.gameEnd)?raw.gameEnd:null;
    const savedMission=missionDefinition(merged.missionId);
    merged.missionState=normalizeMissionState(raw?.missionState,savedMission,raw?.tracker,merged.battlefieldNumber);
    for(const id of merged.missionState?.escapedIds||[]){
      if(merged.playerRoster.includes(id))merged.playerOperativeStates[id]={inPlay:false,offBoardReason:'escaped'};
    }
    if(missionEngine(savedMission)?.type==='transponder'&&merged.missionState?.escaped&&merged.playerRoster.includes(merged.missionState.carrierId)){
      merged.playerOperativeStates[merged.missionState.carrierId]={inPlay:false,offBoardReason:'escaped'};
    }
    const missionType=missionEngine(savedMission)?.type;
    const livingSavedPlayers=merged.playerRoster.filter(id=>!merged.playerCasualtyIds.includes(id)).length;
    const objectiveWasAchieved=missionType==='escape'
      ? new Set([...(merged.missionState?.escapedIds||[]),...merged.playerCasualtyIds]).size>=merged.playerRoster.length
      : missionType==='sabotage'?(merged.missionState?.completedFeatureIds||[]).length>=missionEngine(savedMission).required
      : missionType==='transponder'?Boolean(merged.missionState?.escaped)
      : missionType==='destruction'?Number(merged.missionState?.destruction||0)>=missionEngine(savedMission).required
      : missionType==='scout'?(merged.missionState?.scoutedRoomIds||[]).length>=missionEngine(savedMission).required
      : missionType==='regroup'?merged.playerRoster.filter(id=>!merged.playerCasualtyIds.includes(id)&&merged.playerOperativeStates[id]?.inPlay!==false).every(id=>{
          const check=merged.missionState?.operativeChecks?.[id]||{};
          return check.inDropZone&&check.outsideNpoControl&&check.nearPlayer;
        })
      : false;
    const obsoleteLimitDefeat=merged.turningPoint===4&&merged.gameEnd==='defeat'
      &&merged.finalResolution.turningPointEnded&&merged.finalResolution.cleanupComplete
      &&livingSavedPlayers>0&&!objectiveWasAchieved;
    if(obsoleteLimitDefeat){
      merged.gameEnd=null;merged.completed=false;merged.phase='between';
      merged.finalResolution={...merged.finalResolution,pending:false,turningPointEnded:true,cleanupComplete:true,battleEndHookComplete:false,resultLogged:false,invalidSaveCorrected:true};
      const correction='Battle restored because Tomb World Joint Ops does not automatically end after Turning Point 4.';
      if(!merged.journal.some(entry=>entry.text===correction))merged.journal.unshift({time:new Date().toISOString(),text:correction});
    }
    const legacyEscapeCount=Number(raw?.missionRuntime?.missionId)==1&&!merged.missionState?.escapedIds?.length
      ? boundedInteger(raw?.missionRuntime?.objectives?.escapedOperatives?.value,0,merged.playerRoster.length)
      : 0;
    if(legacyEscapeCount)merged.missionState.legacyEscapedCount=legacyEscapeCount;
    if(merged.turningPoint>0){
      const unavailable=new Set([...merged.playerActivatedIds,...merged.playerCasualtyIds]);
      merged.playerReady=merged.playerRoster.filter(id=>merged.playerOperativeStates[id]?.inPlay!==false&&!unavailable.has(id)).length;
    }
    merged.completed=Boolean(merged.gameEnd);
    merged.playerCount=merged.playerRoster.length;
    if(isRecord(merged.lastActivation)&&typeof merged.lastActivation.npoId==='string'){
      const activationNpo=merged.roster.find(npo=>npo.id===merged.lastActivation.npoId),definition=npoDefinition(activationNpo?.type);
      const effective=Number(merged.lastActivation.effectiveApl??definition?.apl??0),remaining=Math.max(0,Number(merged.lastActivation.remainingAp??effective));
      merged.lastActivation={
        ...merged.lastActivation,activationId:merged.lastActivation.activationId||activationIdFromState(merged,'npo',merged.lastActivation.npoId),
        baseApl:Number(merged.lastActivation.baseApl??definition?.apl??effective),effectiveApl:effective,
        startingAp:Number(merged.lastActivation.startingAp??effective),remainingAp:remaining,
        actionSequence:Number(merged.lastActivation.actionSequence??merged.lastActivation.resolvedActions?.length??0),
        completedActionIds:Array.isArray(merged.lastActivation.completedActionIds)?merged.lastActivation.completedActionIds:[],
        resolvedActions:Array.isArray(merged.lastActivation.resolvedActions)?merged.lastActivation.resolvedActions:[],
        decisionPass:Math.max(1,Number(merged.lastActivation.decisionPass||1)),
        declinedActionIds:Array.isArray(merged.lastActivation.declinedActionIds)?merged.lastActivation.declinedActionIds:[],
        declinedMovementIntentIds:Array.isArray(merged.lastActivation.declinedMovementIntentIds)?merged.lastActivation.declinedMovementIntentIds:[],
        movementIntent:isRecord(merged.lastActivation.movementIntent)&&typeof merged.lastActivation.movementIntent.id==='string'
          ? {...merged.lastActivation.movementIntent}
          : null,
        pendingFollowUpAction:isRecord(merged.lastActivation.pendingFollowUpAction)
          &&typeof merged.lastActivation.pendingFollowUpAction.actionId==='string'
          &&merged.lastActivation.pendingFollowUpAction.activationId===merged.lastActivation.activationId
          ? {...merged.lastActivation.pendingFollowUpAction}
          : null,
        questionHistory:Array.isArray(merged.lastActivation.questionHistory)
          ? merged.lastActivation.questionHistory.filter(item=>isRecord(item)&&typeof item.action==='string').map(item=>({...item}))
          : [],
        pendingAction:isRecord(merged.lastActivation.pendingAction)
          &&typeof merged.lastActivation.pendingAction.id==='string'
          &&typeof merged.lastActivation.pendingAction.name==='string'
          &&Number.isFinite(Number(merged.lastActivation.pendingAction.apCost))
          ? {...merged.lastActivation.pendingAction,apCost:Number(merged.lastActivation.pendingAction.apCost),decisionPass:Math.max(1,Number(merged.lastActivation.pendingAction.decisionPass||merged.lastActivation.decisionPass||1))}
          : null,
        currentContext:{inEnemyControlRange:null,hasValidShootTarget:null,hasValidFightTarget:null,...(isRecord(merged.lastActivation.currentContext)?merged.lastActivation.currentContext:{})},
        awaitingActionResult:isRecord(merged.lastActivation.awaitingActionResult)
          &&typeof merged.lastActivation.awaitingActionResult.id==='string'
          &&typeof merged.lastActivation.awaitingActionResult.name==='string'
          &&Number.isFinite(Number(merged.lastActivation.awaitingActionResult.apCost))
          &&Number.isFinite(Number(merged.lastActivation.awaitingActionResult.apBefore))
          &&Number.isFinite(Number(merged.lastActivation.awaitingActionResult.apRemaining))
          ? {...merged.lastActivation.awaitingActionResult}
          : null,
        attackPerformed:Boolean(merged.lastActivation.attackPerformed||merged.lastActivation.resolvedActions?.some(action=>['shoot','fight'].includes(action.id))),
        fightPerformed:Boolean(merged.lastActivation.fightPerformed||merged.lastActivation.resolvedActions?.some(action=>action.id==='fight')),
        committed:Boolean(merged.lastActivation.committed),completed:Boolean(merged.lastActivation.completed||merged.lastActivation.committed)
      };
    }else if(isRecord(merged.lastActivation)&&merged.lastActivation.side==='player'&&typeof merged.lastActivation.operativeId==='string'){
      const operative=playerDefinition(merged.lastActivation.operativeId);
      const effective=Number(merged.lastActivation.effectiveApl??operative?.apl??0);
      merged.lastActivation={...merged.lastActivation,
        playerOperativeId:merged.lastActivation.operativeId,
        activationId:merged.lastActivation.activationId||activationIdFromState(merged,'player',merged.lastActivation.operativeId),
        baseApl:Number(merged.lastActivation.baseApl??operative?.apl??effective),effectiveApl:effective,
        startingAp:Number(merged.lastActivation.startingAp??effective),remainingAp:Math.max(0,Number(merged.lastActivation.remainingAp??effective)),
        actionSequence:Number(merged.lastActivation.actionSequence??merged.lastActivation.resolvedActions?.length??0),
        completedActionIds:Array.isArray(merged.lastActivation.completedActionIds)?merged.lastActivation.completedActionIds:[],
        resolvedActions:Array.isArray(merged.lastActivation.resolvedActions)?merged.lastActivation.resolvedActions:[],
        pendingAction:isRecord(merged.lastActivation.pendingAction)?{...merged.lastActivation.pendingAction}:null,
        committed:Boolean(merged.lastActivation.committed),completed:Boolean(merged.lastActivation.completed||merged.lastActivation.committed)
      };
    }
    if(merged.strategyData?.initiativeMode!=='pending'&&['player','npo'].includes(merged.strategyData?.suggestedInitiative)){
      const resolvedSide=merged.strategyData?.suggestedInitiative==='npo'?'npo':'player';
      merged.initiative=resolvedSide;
      if(merged.phase==='strategy'&&merged.strategyStage==='initiative'&&merged.strategyPipeline?.current!=='initiative'){
        merged.phase='firefight';
        merged.strategyStage=null;
        merged.nextSide=resolvedSide;
      }
    }
    if(Array.isArray(raw.roster)){
      const validation=validateNpoRoster(merged.roster);
      const variantValidation=validateNpoRoster(merged.roster,merged.tombWorldVariant);
      if(!validation.valid||!variantValidation.valid)throw new Error(`Saved NPO roster is invalid: ${[...validation.errors,...variantValidation.errors].join(' ')}`);
    }
    return merged;
  }
  function npoDefinition(type){return npoDefinitions[type]||tombsBeyondCountingNpoDefinitions[type]||null;}
  function experimentalNpoMiniatureReuseEnabled(){
    return !isPvpMode()&&document.documentElement.dataset.ui==='tomb';
  }
  function uniqueNpoInstances(roster=state.roster){
    const seen=new Set();
    return (Array.isArray(roster)?roster:[]).filter(npo=>isRecord(npo)&&typeof npo.id==='string'&&npo.id&&!seen.has(npo.id)&&seen.add(npo.id));
  }
  function npoInventory(roster=state.roster,{reuseEliminated=false}={}){
    const used=Object.fromEntries(Object.keys(npoDefinitions).map(type=>[type,0]));
    uniqueNpoInstances(roster).forEach(npo=>{
      if(npoDefinitions[npo.type]&&(!reuseEliminated||npo.wounds>0))used[npo.type]++;
    });
    return Object.fromEntries(Object.entries(npoDefinitions).map(([type,definition])=>[type,{
      maximum:definition.physicalQuantity,used:used[type],remaining:Math.max(0,definition.physicalQuantity-used[type])
    }]));
  }
  function lowestAvailableNpoInstances(type,quantity,allocationContext={}){
    const definition=npoDefinition(type),roster=Array.isArray(allocationContext.roster)?allocationContext.roster:state.roster;
    if(!definition||!Number.isInteger(quantity)||quantity<1)return [];
    const reuseEliminated=allocationContext.reuseEliminated===true;
    const allInstances=uniqueNpoInstances(roster);
    const allocated=allInstances.filter(npo=>npo.type===type&&(!reuseEliminated||npo.wounds>0));
    if(!Number.isFinite(definition.physicalQuantity)){
      const allocatedIds=new Set(allInstances.map(npo=>npo.id)),available=[];
      for(let number=1;available.length<quantity;number++){
        const id=`${definition.id}-${number}`;
        if(!allocatedIds.has(id))available.push({id,displayNumber:number});
      }
      return available;
    }
    const allIds=new Set(allInstances.map(npo=>npo.id));
    const usedNumbers=new Set(allocated.map(npo=>Number(npo.displayNumber)).filter(Number.isInteger));
    const available=[];
    for(let number=1;number<=definition.physicalQuantity&&available.length<quantity;number++){
      if(usedNumbers.has(number)||definition.physicalQuantity===1&&allocated.length)continue;
      const baseId=`${definition.id}-${number}`;
      let id=baseId;
      if(reuseEliminated&&allIds.has(id)){
        let sequence=1;
        while(allIds.has(`${baseId}-reused-${sequence}`))sequence++;
        id=`${baseId}-reused-${sequence}`;
      }
      available.push({id,displayNumber:definition.physicalQuantity>1?number:null,physicalReuse:id!==baseId});
    }
    return available;
  }
  function validateNpoRoster(roster=state.roster,variantId=null){
    const errors=[], ids=new Set(), displayNumbers={},counts=Object.fromEntries(Object.keys(npoDefinitions).map(type=>[type,0]));
    const physicalReuseHistory=Array.isArray(roster)&&roster.some(npo=>npo?.physicalReuse===true);
    if(!Array.isArray(roster))return {valid:false,errors:['NPO roster must be an array.']};
    roster.forEach((npo,index)=>{
      if(!isRecord(npo)){errors.push(`NPO ${index+1} is invalid.`);return;}
      if(typeof npo.id!=='string'||!npo.id)errors.push(`NPO ${index+1} is missing an instance ID.`);
      else if(ids.has(npo.id))errors.push(`Duplicate NPO instance ID: ${npo.id}.`);
      else ids.add(npo.id);
      const definition=npoDefinition(npo.type);
      if(!definition){errors.push(`Unsupported NPO type: ${npo.type||'missing'}.`);return;}
      if(variantId!==null&&tombsBeyondCountingNpoDefinitionsForValidation[npo.type]&&!variantAllowsExpansionNpo(npo.type,variantId)){
        errors.push(`${npo.type} is not legal for the ${(TOMB_WORLD_VARIANTS[variantId]||TOMB_WORLD_VARIANTS.standard).name} variant.`);return;
      }
      if(npoDefinitions[npo.type]&&(!physicalReuseHistory||npo.wounds>0))counts[npo.type]++;
      if(!npo.name)errors.push(`NPO ${npo.id||index+1} is missing a name.`);
      if(definition.physicalQuantity>1){
        const used=displayNumbers[npo.type]||(displayNumbers[npo.type]=new Set());
        if(!Number.isInteger(npo.displayNumber)||npo.displayNumber<1)errors.push(`${definition.name} is missing a display number.`);
        else if((!physicalReuseHistory||npo.wounds>0)&&used.has(npo.displayNumber))errors.push(`${definition.name} has duplicate display number ${npo.displayNumber}.`);
        else if(!physicalReuseHistory||npo.wounds>0)used.add(npo.displayNumber);
      }
      if(definition.loadoutOptions&&!definition.loadoutOptions.some(option=>option.id===npo.weaponId))errors.push(`${definition.name} has an unsupported loadout.`);
    });
    Object.entries(counts).forEach(([type,count])=>{
      const definition=npoDefinitions[type];
      const scuttlingException=type==='Canoptek Macrocyte Warrior'
        && roster.filter(npo=>npo?.type===type&&npo.wounds>0).length<=definition.physicalQuantity
        && count-definition.physicalQuantity<=roster.filter(npo=>npo?.type===type&&npo.createdBy==='a-ceaseless-scuttling').length;
      if(count>definition.physicalQuantity&&!scuttlingException)errors.push(`${type} exceeds its physical quantity of ${definition.physicalQuantity}.`);
    });
    const standardAllocated=roster.filter(npo=>npoDefinitions[npo?.type]&&(!physicalReuseHistory||npo.wounds>0)).length;
    const excessIsScuttlingHistory=standardAllocated>MAX_PHYSICAL_NPOS
      && standardAllocated-MAX_PHYSICAL_NPOS<=roster.filter(npo=>npo?.createdBy==='a-ceaseless-scuttling').length;
    if(standardAllocated>MAX_PHYSICAL_NPOS&&!excessIsScuttlingHistory)errors.push(`Allocated NPOs exceed the ${MAX_PHYSICAL_NPOS}-model Tomb World inventory.`);
    if(roster.filter(npo=>npo?.type===TOMB_CRAWLER_TYPE&&npo.weaponId===ISOLATOR_LOADOUT&&(!physicalReuseHistory||npo.wounds>0)).length>1)errors.push('Only one Tomb Crawler can have a transdimensional isolator.');
    return {valid:errors.length===0,errors,inventory:npoInventory(roster,{reuseEliminated:physicalReuseHistory})};
  }
  function variantAllowsExpansionNpo(type,variantId=state?.tombWorldVariant){
    if(variantId==='flayer-curse')return type==='Flayed One';
    if(variantId==='destroyer-cult')return ['Skorpekh Destroyer','Hexmark Destroyer'].includes(type);
    if(variantId==='crownworld')return ['Royal Warden','Lychguard'].includes(type);
    return false;
  }
  function commitNpoRoster(candidate,action='update the NPO roster'){
    const validation=validateNpoRoster(candidate,state.tombWorldVariant);
    if(validation.valid){state.roster=candidate;return true;}
    console.warn(`[NPO inventory] Could not ${action}.`,validation.errors);
    showToast(validation.errors[0]);
    return false;
  }
  function npoWeapon(definition,weaponId){
    return [...(definition?.rangedWeapons||[]),...(definition?.meleeWeapons||[])].find(weapon=>weapon.id===weaponId)||null;
  }
  function weaponProfiles(weapon){
    if(!weapon)return [];
    return (weapon.profiles||[weapon]).map(profile=>({...profile,type:weapon.type,weaponId:weapon.id,weaponName:weapon.name}));
  }
  function npoAttackProfiles(npo,attackType){
    const definition=npoDefinition(npo?.type);
    if(!definition)return [];
    const weapons=attackType==='shoot'
      ? (definition.rangedWeapons||[]).filter(weapon=>weapon.id===npo.weaponId)
      : (definition.meleeWeapons||[]).filter(weapon=>!definition.exclusiveMeleeLoadout||weapon.id===npo.weaponId);
    return weapons.flatMap(weaponProfiles);
  }
  function canonicalAttackProfile(profile){
    const piercing=(profile?.rules||[]).map(String).map(rule=>rule.match(/(?:Piercing|AP)\s*(\d+)/i)).find(Boolean);
    const lethal=(profile?.rules||[]).map(String).map(rule=>rule.match(/Lethal\s*(\d)\+/i)).find(Boolean);
    return {
      dice:Number(profile?.attacks||0),hit:Number(profile?.hit||0),
      critThreshold:Number(lethal?.[1]||6),
      normal:Number(profile?.damage?.normal||0),crit:Number(profile?.damage?.critical||0),
      ap:Number(piercing?.[1]||0),
      rules:[...(profile?.rules||[])],ruleIds:[...(profile?.ruleIds||[])],weaponId:profile?.weaponId||'',profileId:profile?.id||'',
      weaponName:profile?.weaponName||profile?.name||'',profileName:profile?.name||'',
      name:profile?.weaponName===profile?.name?profile?.name:`${profile?.weaponName}: ${profile?.name}`
    };
  }
  function normalizeNpo(npo){
    if(!isRecord(npo))return null;
    const type=npo.type,definition=npoDefinition(type);
    if(!definition)return null;
    const weaponId=npoWeapon(definition,npo.weaponId)?.id||definition.defaultWeaponId;
    const battlefieldState=Number(npo.wounds)<=0
      ? 'out-of-action'
      : ['reserve','deployed','out-of-action'].includes(npo.battlefieldState)
        ? npo.battlefieldState
        : npo.deployed||npo.ready?'deployed':'reserve';
    return {
      ...npo,
      type,
      name:npo.name||definition.name,
      displayNumber:Number.isInteger(npo.displayNumber)&&npo.displayNumber>0?npo.displayNumber:null,
      move:Number(npo.move)>0?Number(npo.move):definition.move,
      apl:Number(npo.apl)>0?Number(npo.apl):definition.apl,
      save:Number(npo.save)>0?Number(npo.save):definition.save,
      maxWounds:Number(npo.maxWounds)>0?Number(npo.maxWounds):definition.wounds,
      wounds:Number.isFinite(Number(npo.wounds))&&npo.wounds!==null?Math.max(0,Number(npo.wounds)):definition.wounds,
      baseSize:Number.isFinite(Number(npo.baseSize))&&Number(npo.baseSize)>0?Number(npo.baseSize):definition.baseSize,
      behavior:npo.behavior||definition.compatibilityBehavior,
      attack:canonicalAttackProfile(npoAttackProfiles({...npo,type,weaponId},'shoot')[0]||npoAttackProfiles({...npo,type,weaponId},'melee')[0]) || {...definition.compatibilityAttack},
      weaponId,
      order:npo.order||'Conceal',
      battlefieldState,
      deployed:battlefieldState==='deployed',
      ...(typeof npo.offBoardReason==='string'&&npo.offBoardReason?{offBoardReason:npo.offBoardReason}:{}),
      dormant:Boolean(npo.dormant),
      reinforcement:npo.reinforcement&&typeof npo.reinforcement==='object'
        ? {...npo.reinforcement,hatchway:String(npo.reinforcement.hatchway||''),placementConfirmed:Boolean(npo.reinforcement.placementConfirmed)}
        : null
    };
  }
  function mission(){ return missions.find(m => m.id === state.missionId) || missions[0]; }
  function missionSetup(m=mission()){return m?.startingNpos?.formula||'0';}
  function missionTracker(m=mission()){return m?.tracker?.label||'Mission progress';}
  function missionTrackerMax(m=mission()){return Number(m?.tracker?.max||0);}
  function missionSpecial(m=mission()){return (m?.rules||[]).map(rule=>`${rule.name}: ${rule.summary}`).join(' ');}
  function isD6Result(value){return Number.isInteger(value)&&value>=1&&value<=6;}
  function missionFirstInitiative(m=mission()){
    const side=m?.firstTurningPointInitiative;
    if(side==null)return 'player';
    if(!['player','npo'].includes(side))throw new Error(`Invalid firstTurningPointInitiative: ${side}`);
    return side;
  }

  function roll(sides=6){ return Math.floor(Math.random()*sides)+1; }
  function rollD3(){ return roll(3); }
  function rollDice(count,sides){return Array.from({length:count},()=>roll(sides));}

  let activeManualDiceRequest=null;
  function discardActiveManualDiceRequest(){
    activeManualDiceRequest=null;
    if(diceEntryDialog.open)diceEntryDialog.close();
  }
  const cloneDiceData=value=>JSON.parse(JSON.stringify(value||{}));
  function diceRequestKey(kind,...parts){
    return [kind,`tp${state.turningPoint}`,`activation${state.activationNumber}`,...parts].filter(part=>part!==undefined&&part!==null&&String(part)!=='').map(String).join(':');
  }
  function validateDiceRequest(request){
    if(!request||typeof request!=='object')throw new TypeError('Dice request must be an object.');
    const {count,sides}=request;
    if(!Number.isInteger(count)||count<=0)throw new RangeError('Dice request count must be a positive integer.');
    if(!Number.isInteger(sides)||sides<2||sides>6)throw new RangeError('Dice request sides must be an integer from 2 through 6.');
    const title=typeof request.title==='string'&&request.title.trim()?request.title.trim():'Enter Dice Results';
    const instruction=typeof request.instruction==='string'&&request.instruction.trim()
      ?request.instruction.trim()
      :`Roll ${count}D${sides} on the tabletop and enter each result.`;
    const rollerLabel=typeof request.rollerLabel==='string'?request.rollerLabel.trim():'';
    const requestKey=typeof request.requestKey==='string'?request.requestKey.trim():'';
    const resumeKind=typeof request.resumeKind==='string'?request.resumeKind.trim():'';
    const resumeData=request.resumeData&&typeof request.resumeData==='object'&&!Array.isArray(request.resumeData)?cloneDiceData(request.resumeData):{};
    return {count,sides,title,instruction,rollerLabel,requestKey,resumeKind,resumeData};
  }
  function pendingDiceMatches(request,pending=state.pendingDice){
    return Boolean(pending&&request.requestKey&&pending.requestKey===request.requestKey&&pending.count===request.count&&pending.sides===request.sides);
  }
  function persistManualDice(active,status='collecting'){
    if(!active.request.requestKey||!active.request.resumeKind)return true;
    const previousPending=state.pendingDice;
    state.pendingDice={version:1,requestKey:active.request.requestKey,status,count:active.request.count,sides:active.request.sides,
      title:active.request.title,instruction:active.request.instruction,rollerLabel:active.request.rollerLabel,values:active.values.slice(),
      resumeKind:active.request.resumeKind,resumeData:cloneDiceData(active.request.resumeData)};
    if(save())return true;
    state.pendingDice=previousPending;
    return false;
  }
  function acknowledgeDiceRequest(requestKey){
    if(!requestKey||state.pendingDice?.requestKey!==requestKey||state.pendingDice.status!=='committed')return false;
    state.pendingDice=null;save();return true;
  }
  function acknowledgeCurrentDiceRequest(){return acknowledgeDiceRequest(state.pendingDice?.requestKey);}
  function renderManualDiceEntry(){
    const active=activeManualDiceRequest;
    if(!active)return;
    const complete=active.values.length===active.request.count;
    diceEntryResults.innerHTML=active.values.map((value,index)=>dieHtml({value,ariaLabel:`Die ${index+1}: ${value}`})).join('');
    diceEntryProgress.textContent=`${active.values.length} of ${active.request.count} entered`;
    diceEntryUndo.disabled=active.values.length===0||active.committed;
    diceEntryCommit.disabled=!complete||active.committed;
    $$('button',diceEntryKeypad).forEach(button=>button.disabled=complete||active.committed);
  }
  function enterManualDie(value){
    const active=activeManualDiceRequest;
    if(!active||active.committed||!Number.isInteger(value)||value<1||value>active.request.sides||active.values.length>=active.request.count)return false;
    active.values.push(value);
    if(!persistManualDice(active)){active.values.pop();return false;}
    renderManualDiceEntry();
    return true;
  }
  function undoManualDie(){
    const active=activeManualDiceRequest;
    if(!active||active.committed||!active.values.length)return false;
    const value=active.values.pop();
    if(!persistManualDice(active)){active.values.push(value);return false;}
    renderManualDiceEntry();
    return true;
  }
  function commitManualDiceResults(){
    const active=activeManualDiceRequest;
    if(!active||active.committed||active.values.length!==active.request.count)return false;
    active.committed=true;
    if(!persistManualDice(active,'committed')){active.committed=false;renderManualDiceEntry();return false;}
    renderManualDiceEntry();
    const results=active.values.slice(),resolve=active.resolve,returnFocus=active.returnFocus;
    activeManualDiceRequest=null;
    diceEntryDialog.close();
    if(returnFocus?.isConnected)try{returnFocus.focus({preventScroll:true});}catch{returnFocus.focus();}
    resolve(results);
    return true;
  }
  function requestManualDiceResults(request,restoredValues=[]){
    if(activeManualDiceRequest)return Promise.reject(new Error('A manual dice request is already active.'));
    let resolveRequest;
    const promise=new Promise(resolve=>{resolveRequest=resolve;});
    try{
      activeManualDiceRequest={request,values:restoredValues.slice(),resolve:resolveRequest,promise,committed:false,returnFocus:document.activeElement};
      if(!persistManualDice(activeManualDiceRequest))throw new Error('The manual dice request could not be saved.');
      diceEntryTitle.textContent=request.title;
      diceEntryInstruction.textContent=request.instruction;
      diceEntryRoller.textContent=request.rollerLabel;
      diceEntryRoller.hidden=!request.rollerLabel;
      diceEntryKeypad.innerHTML=Array.from({length:request.sides},(_,index)=>{
        const value=index+1;
        return `<button class="btn secondary" type="button" data-die-value="${value}" aria-label="Enter ${value}">${value}</button>`;
      }).join('');
      $$('[data-die-value]',diceEntryKeypad).forEach(button=>button.onclick=()=>enterManualDie(Number(button.dataset.dieValue)));
      renderManualDiceEntry();
      diceEntryDialog.showModal();
      requestAnimationFrame(()=>{
        const focusTarget=diceEntryKeypad.querySelector('button:not(:disabled)')||diceEntryCommit;
        focusTarget?.focus({preventScroll:true});
      });
    }catch(error){activeManualDiceRequest=null;throw error;}
    return promise;
  }
  async function requestDiceResults(request){
    const validatedRequest=validateDiceRequest(request);
    if(!isPvpMode())return rollDice(validatedRequest.count,validatedRequest.sides);
    const pending=state.pendingDice;
    if(pending){
      if(!pendingDiceMatches(validatedRequest,pending))throw new Error('A different manual dice request is already pending.');
      if(pending.status==='committed')return pending.values.slice();
      return requestManualDiceResults(validatedRequest,pending.values);
    }
    return requestManualDiceResults(validatedRequest);
  }
  function pendingDiceContextIsCurrent(pending=state.pendingDice){
    if(!pending||!isPvpMode()||state.completed||state.gameEnd)return false;
    const data=pending.resumeData||{};
    if(Number.isInteger(data.turningPoint)&&data.turningPoint!==state.turningPoint)return false;
    if(data.missionId&&data.missionId!==state.missionId)return false;
    if(data.npoId&&!state.roster.some(npo=>npo.id===data.npoId&&npo.wounds>0))return false;
    if(data.operativeId){
      const playerId=String(data.operativeId).replace(/^player:/,'');
      const livingPlayer=state.playerRoster.includes(playerId)&&!state.playerCasualtyIds.includes(playerId)&&playerOperativeState(playerId).inPlay!==false;
      const livingNpo=state.roster.some(npo=>npo.id===data.operativeId&&npo.wounds>0);
      if(!livingPlayer&&!livingNpo)return false;
    }
    if(data.targetId){
      const playerId=String(data.targetId).replace(/^player:/,'');
      const livingPlayer=state.playerRoster.includes(playerId)&&!state.playerCasualtyIds.includes(playerId)&&playerOperativeState(playerId).inPlay!==false;
      const livingNpo=state.roster.some(npo=>npo.id===data.targetId&&npo.wounds>0);
      if(!livingPlayer&&!livingNpo)return false;
    }
    if(data.eventInstanceId&&!state.strategyData?.events?.some(event=>event.instanceId===data.eventInstanceId&&event.status!=='resolved'))return false;
    if(pending.resumeKind==='strategy'&&state.phase!=='strategy')return false;
    if(pending.resumeKind==='combat'&&!state.combatState&&!state.lastActivation?.combatDraft&&!state.hotResolution&&!state.fightState)return false;
    if(pending.resumeKind==='rewards'&&!state.eventState.transactions?.[data.transactionId])return false;
    if(pending.resumeKind==='hot'&&(state.hotResolution?.id!==data.hotResolutionId||state.hotResolution.acknowledged))return false;
    if(pending.resumeKind==='player-activation'){
      const operativeId=state.combatState?.stage?.playerOperativeId;
      if(state.combatState?.side!=='player'||operativeId!==data.operativeId||missionActivationId('player',operativeId)!==data.activationId)return false;
    }
    if(pending.resumeKind==='npo-special-action'&&(state.lastActivation?.npoId!==data.npoId||!state.lastActivation.pendingAction||state.lastActivation.pendingAction.id!==data.actionId))return false;
    if(pending.resumeKind==='breach-sarcophagus'&&state.missionActionContext?.activationId!==data.activationId)return false;
    if(pending.resumeKind==='mission'){
      const operationId=data.operationId||data.resultId;
      if(operationId==='repairRoll')return state.phase==='strategy'&&state.strategyPipeline?.current==='mission-ready-hooks'&&state.missionReadyContext?.turningPoint===state.turningPoint;
      if(!['searchRoll','awakenRoll','directionRoll','distanceRoll'].includes(operationId)||state.missionActionContext?.missionId!==state.missionId)return false;
      const expectedAction={searchRoll:'searchTransponder',awakenRoll:missionEngine()?.actions?.awakenRoom,directionRoll:'auspexCalibration',distanceRoll:'auspexCalibration'}[operationId];
      if(state.missionActionContext.actionId!==expectedAction)return false;
    }
    return true;
  }
  async function resumePendingDiceWorkflow(){
    const pending=state.pendingDice;
    if(!pending)return false;
    if(!pendingDiceContextIsCurrent(pending)){
      state.pendingDice=null;save();
      return resumeCheckpointedGameplayContext();
    }
    const data=pending.resumeData||{};
    if(pending.resumeKind==='strategy'){await finishTurningPointStart();return true;}
    if(pending.resumeKind==='event'){await beginCurrentEvent();return true;}
    if(pending.resumeKind==='rewards'){
      const transaction=state.eventState.transactions?.[data.transactionId],npo=state.roster.find(item=>item.id===data.npoId);
      if(!transaction||!npo||transaction.committed){acknowledgeCurrentDiceRequest();return false;}
      delete transaction.requesting;
      await processRewardsOfAnnihilationQueue();
      return true;
    }
    if(pending.resumeKind==='combat'){
      if(state.fightState){await resumePersistedFight();return true;}
      if(state.combatState?.side==='player'){resolvePendingPlayerAttacks({...state.combatState.stage});return true;}
      if(state.lastActivation?.npoId){continueHumanNecronActivation();return true;}
      render();return true;
    }
    if(pending.resumeKind==='hot'){render();return true;}
    if(pending.resumeKind==='player-activation'){await completePlayerActivation({...state.combatState.stage,threatDiceResolving:false});return true;}
    if(pending.resumeKind==='breach-sarcophagus'){await performBreachSarcophagus({...state.combatState.stage},true);return true;}
    if(pending.resumeKind==='mission'){
      const operationId=data.operationId||data.resultId;
      if(['searchRoll','awakenRoll','directionRoll','distanceRoll'].includes(operationId))return resumeMissionActionContext();
      if(operationId==='repairRoll'){await continueTurningPointStart();return true;}
      return false;
    }
    if(pending.resumeKind==='npo-special-action'){
      return resumeNpoSpecialActionContext(data);
    }
    render();
    return true;
  }
  async function resumeMissionActionContext(){
    const context=state.missionActionContext;
    if(!context||context.missionId!==state.missionId)return false;
    if(context.actionId==='breachSarcophagus'&&state.combatState?.side==='player'){
      if(context.newTotal!=null&&state.combatState.stage?.sequential){await completePlayerActivation({...state.combatState.stage});return true;}
      await performBreachSarcophagus({...state.combatState.stage},true);return true;
    }
    if(context.actionId==='searchTransponder'){await performLocateItem(context.siteId,context.operativeId);return true;}
    if(context.actionId===missionEngine()?.actions?.awakenRoom){await performAwakenRoom(context.roomId);return true;}
    if(context.actionId==='auspexCalibration'){await performAuspexCalibration();return true;}
    return false;
  }
  function resumeNpoSpecialActionContext(data={}){
    const activation=state.lastActivation,n=state.roster.find(npo=>npo.id===(data.npoId||activation?.npoId));
    if(!n||!activation?.pendingAction)return false;
    const actionId=data.actionId||activation.pendingAction.id;
    if(activation.pendingAction.resolvedResult){
      const action=npoSpecialAction(n,activation.pendingAction.name);
      if(action)finishNpoSpecialAction(n,action,activation.pendingAction.resolvedResult,activation,activation.answers||{},activation.questionHistory||[]);
      return Boolean(action);
    }
    resolveNpoSpecialAction(n,activation,activation.answers||{},activation.questionHistory||[]);
    if(actionId==='geomantic-disturbance'){
      (activation.pendingAction.selectedTargets||[]).forEach(id=>{const input=$(`[data-disturbance-target="${CSS.escape(id)}"]`);if(input)input.checked=true;});
    }else{
      const targetId=data.targetId||activation.pendingAction.targetId;
      const select=$('#specialActionTarget');if(select&&targetId){select.value=targetId;select.dispatchEvent(new Event('change'));}
    }
    $('#confirmSpecialAction')?.click();return true;
  }
  async function resumeCheckpointedGameplayContext(){
    if(state.fightState){await resumePersistedFight();return true;}
    if(await resumeMissionActionContext())return true;
    if(state.missionState?.pendingAwakening?.phase==='select'){showAwakenedRoomSelector();return true;}
    if(state.lastActivation?.side==='player'&&state.lastActivation.committed&&state.lastActivation.completionHookPending){await completeHumanPlayerActivation();return true;}
    if(state.lastActivation?.npoId&&state.lastActivation.committed&&state.lastActivation.completionHookPending){await completeNpoActivation();return true;}
    if(isPvpMode()&&Boolean(state.lastActivation?.pendingAction?.diceResults||state.lastActivation?.pendingAction?.resolvedResult))return resumeNpoSpecialActionContext();
    if(state.lastActivation?.side==='npo'&&!state.lastActivation.committed&&state.lastActivation.awaitingActionResult){continueNpoActivation();return true;}
    if(state.combatState?.side==='player'){
      const stage={...state.combatState.stage};
      const resumableSequentialAction=stage.shoot||stage.melee||stage.missionFeatureCommitted||stage.missionBreachCommitted||Object.keys(stage.threatRolls||{}).length>0;
      if(stage.sequential&&!resumableSequentialAction){cancelCurrentHumanPlayerAction();return true;}
      resolvePendingPlayerAttacks(stage);return true;
    }
    if(activePlayerActivation()){renderHumanPlayerActionPicker();return true;}
    if(isPvpMode()&&state.lastActivation?.npoId&&!state.lastActivation.committed){continueHumanNecronActivation();return true;}
    if(state.phase==='strategy'&&state.strategyPipeline?.current==='mission-ready-hooks'){await continueTurningPointStart();return true;}
    if(state.phase==='strategy'&&['initiative','event'].includes(state.strategyPipeline?.current)){await finishTurningPointStart();return true;}
    return false;
  }
  async function missionDiceTotal(outcome,resultId,{count=1,sides=3,title='MISSION ROLL'}={}){
    const requestKey=diceRequestKey('mission-result',state.missionId,resultId);
    const supplied=outcome?.results?.[resultId]?.dice||state.missionRuntime?.pendingDiceResults?.[requestKey];
    if(Array.isArray(supplied)&&supplied.length===count&&supplied.every(value=>Number.isInteger(value)&&value>=1&&value<=sides))return supplied.reduce((sum,value)=>sum+value,0);
    const dice=await requestDiceResults({count,sides,title,instruction:`Roll ${count}D${sides} on the tabletop and enter each result.`,requestKey,resumeKind:'mission',resumeData:{missionId:state.missionId,resultId}});
    state.missionRuntime=state.missionRuntime||{};state.missionRuntime.pendingDiceResults={...(state.missionRuntime.pendingDiceResults||{}),[requestKey]:[...dice]};save();acknowledgeDiceRequest(requestKey);
    return dice.reduce((sum,value)=>sum+value,0);
  }
  diceEntryUndo.addEventListener('click',undoManualDie);
  diceEntryCommit.addEventListener('click',commitManualDiceResults);
  diceEntryDialog.addEventListener('cancel',event=>event.preventDefault());
  diceEntryDialog.addEventListener('keydown',event=>{
    if(!activeManualDiceRequest)return;
    const value=Number(event.key);
    if(Number.isInteger(value)&&value>=1&&value<=activeManualDiceRequest.request.sides){event.preventDefault();enterManualDie(value);}
    else if(event.key==='Backspace'){event.preventDefault();undoManualDie();}
    else if(event.key==='Enter'){
      event.preventDefault();
      if(!diceEntryCommit.disabled)commitManualDiceResults();
    }
  });
  window.TombWorldDiceProvider=Object.freeze({requestDiceResults,acknowledgeDiceRequest,resumePendingDiceWorkflow});
  function selectRandomDistinctPlayerOperatives(operativeIds,count=2){
    const available=[...new Set(operativeIds)];
    for(let index=available.length-1;index>0;index--){
      const swapIndex=roll(index+1)-1;
      [available[index],available[swapIndex]]=[available[swapIndex],available[index]];
    }
    return available.slice(0,count);
  }
  function eligibleTransdimensionalRelocationOperativeIds(){
    return inPlayLivingPlayerOperativeIds();
  }
  function validTransdimensionalRelocationSelection(event,eligibleIds=eligibleTransdimensionalRelocationOperativeIds()){
    const selected=event?.resolution?.playerOperativeIds;
    return event?.resolution?.type==='transdimensional-relocation'
      &&Array.isArray(selected)&&selected.length===2&&new Set(selected).size===2
      &&selected.every(id=>eligibleIds.includes(id));
  }
  function prepareTransdimensionalRelocation(event){
    if(!event||event.definitionId!=='transdimensional-relocation'||event.status==='resolved')return true;
    const eligibleIds=eligibleTransdimensionalRelocationOperativeIds();
    if(validTransdimensionalRelocationSelection(event,eligibleIds))return true;
    event.resolution=null;
    if(eligibleIds.length<2)return false;
    event.resolution={
      type:'transdimensional-relocation',
      playerOperativeIds:selectRandomDistinctPlayerOperatives(eligibleIds,2),
      confirmed:false
    };
    save();
    return true;
  }
  function npoProfileSchemaValid(definition){
    return Boolean(definition?.id&&definition?.type&&definition?.name
      &&['apl','move','save','wounds'].every(field=>Number.isFinite(definition[field]))
      &&['rangedWeapons','meleeWeapons','actions','passiveRules','strategicRules','keywords'].every(field=>Array.isArray(definition[field])));
  }
  function effectivePlayerApl(operativeId,baseApl){return EventEffects.effectivePlayerApl(state,operativeId,baseApl);}
  function effectiveNpoApl(operativeId,baseApl){return EventEffects.effectiveNpoApl(state,operativeId,baseApl);}
  function effectiveApl(operativeId,baseApl){
    return state.playerRoster?.includes(operativeId)?effectivePlayerApl(operativeId,baseApl):effectiveNpoApl(operativeId,baseApl);
  }
  function effectiveWeaponProfile(profile,context={}){return EventEffects.effectiveWeaponProfile(state,profile,{turningPoint:state.turningPoint,...context});}
  async function effectiveEnforcerNpoWeaponProfile(npo,profile,attackType){
    if(!tombWorldEventActive('enforcer-of-the-phaerons')||weaponHasRule(profile,'ceaseless')||!activeNpos().some(item=>item.type==='Royal Warden'))return effectiveWeaponProfile(profile,{attackerSide:'npo',attackType,sameRoomAsRoyalWarden:false});
    const sameRoom=npo.type==='Royal Warden'||await askYesNoRuleQuestion('Enforcer of the Phaerons',`Is ${npoName(npo)} in the same room as a Royal Warden?`);
    const transaction=eventTransaction(`enforcer-room:${state.turningPoint}:${state.activationNumber}:${npo.id}:${attackType}`,{definitionAnswers:{}});
    transaction.definitionAnswers.sameRoomAsRoyalWarden=sameRoom;save();
    return effectiveWeaponProfile(profile,{attackerSide:'npo',attackType,sameRoomAsRoyalWarden:sameRoom});
  }
  function effectiveAttackRerolls(context={}){return EventEffects.effectiveAttackRerolls(state,{turningPoint:state.turningPoint,...context});}
  function applyActiveTombWorldEventHooks(hookName,context={}){return EventEffects.applyActiveTombWorldEventHooks(state,hookName,{turningPoint:state.turningPoint,...context});}
  function resolveNpoIncapacitation(context={}){return EventEffects.resolveNpoIncapacitation(state,{turningPoint:state.turningPoint,...context});}
  function eventTransaction(id,defaults={}){
    state.eventState.transactions=state.eventState.transactions||{};
    return state.eventState.transactions[id]||(state.eventState.transactions[id]={id,turningPoint:state.turningPoint,committed:false,...defaults});
  }
  function applyTemporaryAplModifier({sourceId,targetId,ruleId,amount,deferCurrentActivation=false}){
    const modifiers=state.npoRuleState.aplModifiers;
    const duplicate=modifiers.find(item=>item.sourceId===sourceId&&item.targetId===targetId&&item.ruleId===ruleId);
    if(duplicate)return false;
    modifiers.push({id:`${ruleId}:${sourceId}:${targetId}`,sourceId,targetId,ruleId,amount,expires:'end-of-target-next-activation',deferCurrentActivation});
    return true;
  }
  function expireActivationEffects(operativeId){
    state.npoRuleState.aplModifiers=state.npoRuleState.aplModifiers.filter(item=>{
      if(item.targetId!==operativeId)return true;
      if(item.deferCurrentActivation){item.deferCurrentActivation=false;return true;}
      return false;
    });
    state.eventState.playerAplModifiers=state.eventState.playerAplModifiers.filter(item=>{
      if(item.targetId!==operativeId||item.expires!=='end-of-target-next-activation')return true;
      if(item.deferCurrentActivation){item.deferCurrentActivation=false;return true;}
      return false;
    });
  }
  function choosePriorityPlayerTarget(candidateIds){
    return [...candidateIds].sort((a,b)=>playerCurrentWounds(a)-playerCurrentWounds(b)
      ||Number(state.playerActivatedIds.includes(a))-Number(state.playerActivatedIds.includes(b))
      ||String(a).localeCompare(String(b)))[0]||null;
  }
  function chooseTabletopOperatives(title,question,candidateIds,{humanChoosesAll=false,allowNone=true}={}){
    return new Promise(resolve=>{
      const candidates=candidateIds.filter(id=>inPlayLivingPlayerOperativeIds().includes(id));
      showModal(title,`<p id="stage3TabletopQuestion">${escapeHtml(question)}</p><div class="checklist" aria-describedby="stage3TabletopQuestion">${candidates.map(id=>`<label class="check-row"><input type="${humanChoosesAll?'checkbox':'radio'}" name="stage3Target" value="${escapeHtml(id)}"><span>${escapeHtml(playerTargetLabel(id))}</span></label>`).join('')||'<p class="muted">No other living Player operatives are available.</p>'}</div><div class="wizard-actions">${allowNone?'<button class="btn ghost" id="stage3NoEligible">No eligible operative</button>':''}<button class="btn primary" id="stage3ConfirmTargets">Continue</button></div>`);
      const finish=ids=>{closeModal();resolve(ids);};
      $('#stage3NoEligible')?.addEventListener('click',()=>finish([]));
      $('#stage3ConfirmTargets').onclick=()=>finish($$('[name="stage3Target"]:checked',modal).map(input=>input.value));
    });
  }
  function applyMolecularBreach(sourceId,targetId){
    const effects=state.npoRuleState.pendingMovementEffects;
    if(effects.some(effect=>effect.targetId===targetId&&effect.ruleId==='molecular-breach'))return false;
    effects.push({id:`molecular-breach:${sourceId}:${targetId}`,ruleId:'molecular-breach',sourceId,targetId,trigger:'next-movement-action',consumeOnTrigger:true});
    return true;
  }
  function consumeMolecularBreach(targetId,actionName){
    if(!['Reposition','Dash','Charge','Fall Back'].includes(actionName))return null;
    const index=state.npoRuleState.pendingMovementEffects.findIndex(effect=>effect.targetId===targetId&&effect.ruleId==='molecular-breach');
    return index<0?null:state.npoRuleState.pendingMovementEffects.splice(index,1)[0];
  }
  function resolveGeomanticDisturbance(operatives,rollTwoD6=()=>rollDice(2,6)){
    return operatives.map(operative=>{const dice=rollTwoD6(operative),total=dice.reduce((sum,value)=>sum+value,0);return {operativeId:operative.id,dice,total,damage:Math.max(0,total-operative.wounds)};});
  }
  function markerControlApl(npo){return npo?.type===TOMB_CRAWLER_TYPE?3:effectiveApl(npo?.id,npo?.apl);}
  function npoThreatRating(npo){
    const definition=npoDefinition(npo?.type);
    if(!definition)return 0;
    const profiles=[...npoAttackProfiles(npo,'shoot'),...npoAttackProfiles(npo,'melee')];
    const peakDamage=Math.max(0,...profiles.map(profile=>Number(profile.attacks||0)*Number(profile.damage?.normal||0)));
    const durability=Math.max(0,Number(npo.wounds||0))*(7-Math.max(2,Number(definition.save||6)))/5;
    return Math.max(0,Math.round((durability+Number(definition.apl||0)+peakDamage/4)*10)/10);
  }
  function activeNpoThreat(){return activeNpos().reduce((total,npo)=>total+npoThreatRating(npo),0);}
  function ceaselessScuttlingAvailable(roster=state.roster){
    return roster.some(npo=>npo.type==='Canoptek Macrocyte Warrior');
  }
  function ceaselessScuttlingEligible(turningPoint=state.turningPoint,roster=state.roster,strategyData=state.strategyData){
    // Competitive gambit is not part of Joint Ops Solo; retain only the PvP workflow.
    if(!isPvpMode())return false;
    const living=roster.filter(npo=>npo.type==='Canoptek Macrocyte Warrior'&&npo.wounds>0).length;
    const deployed=roster.filter(npo=>npo.battlefieldState==='deployed'&&npo.wounds>0).length;
    return ceaselessScuttlingAvailable(roster)&&turningPoint>1&&living<3&&deployed<MAX_NPOS
      &&strategyData?.ceaselessScuttlingTurningPoint!==turningPoint;
  }
  function ceaselessScuttlingUnavailableReason(turningPoint=state.turningPoint,roster=state.roster,strategyData=state.strategyData){
    if(strategyData?.ceaselessScuttlingTurningPoint===turningPoint)return 'Unavailable: A Ceaseless Scuttling was already resolved this Turning Point.';
    const living=roster.filter(npo=>npo.type==='Canoptek Macrocyte Warrior'&&npo.wounds>0).length;
    if(living>=3)return `Unavailable: ${living} of 3 Macrocyte Warriors remain.`;
    const deployed=roster.filter(npo=>npo.battlefieldState==='deployed'&&npo.wounds>0).length;
    if(deployed>=MAX_NPOS)return `Unavailable: the battlefield already has the maximum ${MAX_NPOS} NPOs.`;
    return '';
  }
  function ceaselessScuttlingSoloWeaponId(){
    const definition=npoDefinition('Canoptek Macrocyte Warrior');
    const saved=state.strategyData?.ceaselessScuttlingWeaponId;
    if(definition.loadoutOptions.some(option=>option.id===saved))return saved;
    const generatedResult=npoGenerationTable.find(result=>result.type===definition.type);
    const weaponId=generatedWeaponId(generatedResult);
    state.strategyData.ceaselessScuttlingWeaponId=weaponId;
    save();
    return weaponId;
  }
  function createCeaselessScuttlingWarrior(weaponId){
    if(!ceaselessScuttlingEligible())return null;
    const definition=npoDefinition('Canoptek Macrocyte Warrior');
    if(!definition.loadoutOptions.some(option=>option.id===weaponId))return null;
    const returned=state.roster
      .filter(npo=>npo.type===definition.type&&(npo.battlefieldState==='out-of-action'||npo.wounds<=0))
      .sort((a,b)=>(Number(a.displayNumber)||0)-(Number(b.displayNumber)||0))[0];
    const warrior=returned||createNpo(definition.type,definition.name,{weaponId,ready:true,dormant:false});
    if(returned)Object.assign(warrior,{weaponId,wounds:definition.wounds,maxWounds:definition.wounds,attack:canonicalAttackProfile(npoAttackProfiles({type:definition.type,weaponId},'shoot')[0]||npoAttackProfiles({type:definition.type,weaponId},'melee')[0]),ready:true,dormant:false,deployed:true,battlefieldState:'deployed'});
    warrior.createdBy='a-ceaseless-scuttling';
    warrior.order='Conceal';
    if(!returned)state.roster.push(warrior);
    state.strategyData.ceaselessScuttlingTurningPoint=state.turningPoint;
    log(`A Ceaseless Scuttling created ${npoName(warrior)} (${definition.loadoutOptions.find(option=>option.id===weaponId).name}) ready with a Conceal order in the NPO drop zone.`);
    return warrior;
  }
  function aggressiveDefenceDamage(rollResult){return Number(rollResult)>=2?Number(rollResult):0;}
  function reanimateEligible({reanimator,target,visible,distance,sourceInControlRange=false,targetInControlRange=false,shootTargets=[]}){
    const used=state.npoRuleState.oncePerTurningPoint.reanimate===state.turningPoint;
    return !used&&reanimator&&target&&reanimator.id!==target.id&&reanimator.wounds>0&&target.type&&npoDefinition(target.type)?.keywords.includes('Canoptek Circle')
      &&visible&&distance<=6&&!sourceInControlRange&&!targetInControlRange&&!shootTargets.includes(reanimator.id);
  }
  function applyReanimate(reanimator,target,{duringTargetActivation=false}={}){
    target.wounds=1;
    state.npoRuleState.oncePerTurningPoint.reanimate=state.turningPoint;
    state.npoRuleState.reanimatedTargetIds.push(target.id);
    applyTemporaryAplModifier({sourceId:reanimator.id,targetId:reanimator.id,ruleId:'reanimate-source',amount:-1});
    applyTemporaryAplModifier({sourceId:reanimator.id,targetId:target.id,ruleId:'reanimate-target',amount:-1,deferCurrentActivation:duringTargetActivation});
    target.preventIncapacitationActionId=state.activationNumber;
    if(duringTargetActivation)target.ready=false;
    return {wounds:1,freeDash:{mustEndWithinSourceControlRange:true},activationEnded:duringTargetActivation};
  }
  function useNanoscarabBeam(target,rollResults=rollDice(3,3)){
    if(state.npoRuleState.oncePerTurningPoint.nanoscarabBeam===state.turningPoint||target.wounds<=0||state.npoRuleState.reanimatedTargetIds.includes(target.id))return null;
    const rolled=rollResults.reduce((sum,value)=>sum+value,0),before=target.wounds;
    const maximum=Number(target.maxWounds||npoDefinition(target.type)?.wounds||playerDefinition(target.id)?.wounds||before);
    target.wounds=Math.min(maximum,before+rolled);
    state.npoRuleState.oncePerTurningPoint.nanoscarabBeam=state.turningPoint;
    return {dice:rollResults,rolled,restored:target.wounds-before};
  }
  function generationResult(total){return npoGenerationTable.find(row=>total>=row.min&&total<=row.max)||null;}
  function generatedWeaponId(result){return result.weaponIds[roll(result.weaponIds.length)-1];}
  function createNpo(type,name=`${type} ${state.roster.length+1}`,options={}){
    const definition=npoDefinition(type);
    if(!definition)throw new Error(`Unknown NPO type: ${type}`);
    const allocationContext={...(options.allocationContext||{}),reuseEliminated:options.reuseEliminated===true};
    const warriorReuse=type==='Necron Warrior'&&allocationContext.reuseEliminated;
    const slots=lowestAvailableNpoInstances(type,warriorReuse?definition.physicalQuantity:1,allocationContext);
    const previous=slot=>state.roster.findLast(n=>n.type===type&&n.displayNumber===slot.displayNumber&&n.wounds<=0);
    const physicalInstance=warriorReuse
      ? slots.find(slot=>slot.physicalReuse&&previous(slot)?.weaponId===options.weaponId)||slots.find(slot=>!slot.physicalReuse)||slots[0]
      : slots[0];
    if(!physicalInstance)throw new Error(`No ${type} model remains available.`);
    const recycledWeapon=warriorReuse&&physicalInstance.physicalReuse?previous(physicalInstance)?.weaponId:null;
    let weaponId=npoWeapon(definition,recycledWeapon||options.weaponId)?.id||definition.defaultWeaponId;
    if(type===TOMB_CRAWLER_TYPE&&weaponId===ISOLATOR_LOADOUT&&state.roster.some(npo=>npo.type===type&&npo.weaponId===ISOLATOR_LOADOUT&&(!options.reuseEliminated||npo.wounds>0)))weaponId=definition.defaultWeaponId;
    const battlefieldState=options.battlefieldState||(options.deployed===false?'reserve':'deployed');
    const dormant=battlefieldState==='deployed'&&(options.dormant??state.threat===0);
    return {
      id:physicalInstance.id,name,type,displayNumber:physicalInstance.displayNumber,...(physicalInstance.physicalReuse?{physicalReuse:true}:{}),move:definition.move,apl:definition.apl,save:definition.save,
      maxWounds:definition.wounds,wounds:definition.wounds,baseSize:definition.baseSize,
      behavior:definition.compatibilityBehavior,attack:canonicalAttackProfile(npoAttackProfiles({type,weaponId},'shoot')[0]||npoAttackProfiles({type,weaponId},'melee')[0]),weaponId,order:'Conceal',
      ready:options.ready??(battlefieldState==='deployed'&&!dormant),dormant,
      battlefieldState,deployed:battlefieldState==='deployed',
      reinforcement:options.reinforcement||null,
      replacementOptions:Array.isArray(options.replacementOptions)?[...options.replacementOptions]:null,
      replacementTransactionId:options.replacementTransactionId||null
    };
  }
  function commitPvpNpoReplacement(npo,selectedType){
    const options=npo?.replacementOptions||[],transaction=state.variantState.replacementTransactions[npo?.replacementTransactionId];
    if(!isPvpMode()||!transaction||transaction.committed||!options.includes(selectedType))return npo;
    if(selectedType===npo.type){transaction.selectedType=selectedType;transaction.committed=true;delete npo.replacementOptions;delete npo.replacementTransactionId;log(`${currentTombWorldVariant().name}: the Necron controller retained ${npoName(npo)}.`);return npo;}
    const remaining=state.roster.filter(item=>item.id!==npo.id),replacement=createNpo(selectedType,`${selectedType} ${npo.displayNumber||''}`.trim(),{
      deployed:false,ready:npo.ready,dormant:false,reinforcement:npo.reinforcement,allocationContext:{roster:remaining}
    });
    replacement.order=npo.order;replacement.missionRoom=npo.missionRoom;
    if(!commitNpoRoster([...remaining,replacement],'apply the Necron controller replacement'))return null;
    const replaceId=list=>(list||[]).map(id=>id===npo.id?replacement.id:id);
    state.reinforcementState.operativeIds=replaceId(state.reinforcementState.operativeIds);
    if(state.startingNpoGeneration){state.startingNpoGeneration.deployedNpoIds=replaceId(state.startingNpoGeneration.deployedNpoIds);state.startingNpoGeneration.reserveNpoIds=replaceId(state.startingNpoGeneration.reserveNpoIds);}
    Object.values(state.missionState?.awakenedRooms||{}).forEach(awakening=>{awakening.operativeIds=replaceId(awakening.operativeIds);});
    transaction.selectedType=selectedType;transaction.committed=true;transaction.createdNpoId=replacement.id;
    log(`${currentTombWorldVariant().name}: the Necron controller replaced ${npo.type} with ${selectedType}.`);
    return replacement;
  }
  function isHumanNpoReplacementPending(npo){
    const transaction=state.variantState?.replacementTransactions?.[npo?.replacementTransactionId];
    return isPvpMode()&&npo?.replacementOptions?.length&&transaction?.owner==='necron-controller'&&!transaction.committed;
  }
  function setupCrownworldCrawlerPair(crawler,transactionId){
    const replacement=replaceNpoAtSetup({type:crawler?.type,npoId:crawler?.id,transactionId});
    if(!replacement?.mandatoryPair||state.variantState.crownworldFirstCrawlerConsumed)return {replaced:false,npos:[crawler]};
    const transactions=state.variantState.replacementTransactions,prior=transactions[transactionId];
    if(prior?.committed)return {replaced:true,npos:prior.createdIds.map(id=>state.roster.find(npo=>npo.id===id)).filter(Boolean)};
    const otherDeployed=activeNpos().filter(npo=>npo.id!==crawler.id).length;
    if(otherDeployed+2>MAX_NPOS)return {replaced:false,blocked:true,npos:[]};
    const weaponId=isPvpMode()?'hyperphase-sword':(Math.random()<0.5?'hyperphase-sword':'warscythe');
    const remaining=state.roster.filter(npo=>npo.id!==crawler.id);
    const warden=createNpo('Royal Warden','Royal Warden',{ready:true,dormant:false,allocationContext:{roster:remaining}});
    const lychguard=createNpo('Lychguard','Lychguard',{weaponId,ready:true,dormant:false,allocationContext:{roster:[...remaining,warden]}});
    warden.createdBy='crownworld-first-crawler';lychguard.createdBy='crownworld-first-crawler';
    if(!commitNpoRoster([...remaining,warden,lychguard],'set up the Crownworld replacement pair'))return {replaced:false,blocked:true,npos:[]};
    transactions[transactionId]={id:transactionId,originalNpoId:crawler.id,createdIds:[warden.id,lychguard.id],lychguardWeaponId:weaponId,instruction:"Set up the Lychguard within the Royal Warden's Control Range.",committed:true};
    state.variantState.crownworldFirstCrawlerConsumed=true;
    log(`Crownworld: ${npoName(crawler)} was replaced by Royal Warden and Lychguard (${weaponId==='warscythe'?'Warscythe':'Hyperphase sword'}). Set up the Lychguard within the Royal Warden's Control Range.`);
    return {replaced:true,npos:[warden,lychguard]};
  }
  function difficultyEnabled(){return !isPvpMode();}
  function battleDifficulty(){
    return state.difficulty&&state.difficulty!=='normal'&&difficultyEnabled()?state.difficulty:'normal';
  }
  function difficultySummary(){
    if(!difficultyEnabled())return '';
    const level=battleDifficulty();
    return `<p><strong>Difficulty</strong> · ${level[0].toUpperCase()+level.slice(1)}</p>`;
  }
  function difficultySelector(){
    if(!difficultyEnabled())return '';
    const level=battleDifficulty();
    const description={
      normal:'Roll 2D6 for each NPO type. Use the usual mission counts.',
      hard:'Roll 3D6 for each NPO type and use the highest pair that fits your available models.',
      extreme:'Hard rolls, plus one extra NPO at deployment and per reinforcement wave (maximum 10). Empty starts stay empty. Draw one extra event each turning point.'
    };
    return `<fieldset class="variant-selector field"><legend>Difficulty</legend>
      <select id="battleDifficulty" aria-label="Battle difficulty" aria-describedby="difficultyHelp">
        ${Object.keys(description).map(id=>`<option value="${id}" ${level===id?'selected':''}>${id[0].toUpperCase()+id.slice(1)}</option>`).join('')}
      </select><p id="difficultyHelp">${description[level]}</p></fieldset>`;
  }
  function rollNpo(){
    const rolls=[roll(6),roll(6)],total=rolls[0]+rolls[1],result=generationResult(total);
    return {...result,rolls,total,weaponId:generatedWeaponId(result)};
  }
  function rollAvailableNpo(canUse){
    if(battleDifficulty()==='normal'){
      const result=rollNpo();
      return canUse(generationResult(result.total))?result:null;
    }
    // Prefer higher table totals, skipping pairs that require unavailable miniatures.
    const dice=[roll(6),roll(6),roll(6)].sort((a,b)=>b-a);
    for(const [i,j] of [[0,1],[0,2],[1,2]]){
      const rolls=[dice[i],dice[j]],total=rolls[0]+rolls[1],result=generationResult(total);
      if(canUse(result))return {...result,rolls,total,weaponId:generatedWeaponId(result)};
    }
    return null;
  }
  function availableGenerationResult(){
    const inventory=npoInventory(), available=npoGenerationTable.filter(row=>inventory[row.type]?.remaining>0&&!(row.weaponIds.length===1&&row.weaponIds[0]===ISOLATOR_LOADOUT&&state.roster.some(npo=>npo.type===TOMB_CRAWLER_TYPE&&npo.weaponId===ISOLATOR_LOADOUT)));
    if(!available.length)return null;
    for(let attempts=0;attempts<24;attempts++){
      const result=rollAvailableNpo(row=>available.includes(row));
      if(result)return result;
    }
    const result=available[roll(available.length)-1];
    return {...result,rolls:[],total:null,weaponId:generatedWeaponId(result)};
  }
  function activeNpos(){ return state.roster.filter(n => n.battlefieldState==='deployed'&&n.wounds > 0); }
  function hasValidPlayerCombatTargets(stage={}){
    return activeNpos().some(npo=>projectedNpoWounds(npo.id,stage)>0);
  }
  function reserveNpos(){ return state.roster.filter(n => n.battlefieldState==='reserve'&&n.wounds > 0); }
  function readyNpos(){ return activeNpos().filter(n => n.ready&&!n.dormant); }
  function trackerNpos(){
    return state.roster.filter(npo=>npo.battlefieldState==='deployed'||npo.battlefieldState==='out-of-action');
  }
  function npoTrackerStatus(npo){
    if(npo.wounds<=0||npo.battlefieldState==='out-of-action')return {status:'ELIMINATED',className:'eliminated'};
    if(npo.battlefieldState==='reserve')return {status:'RESERVE',className:'reserve'};
    if(npo.battlefieldState==='deployed'&&npo.dormant)return {status:'DORMANT',className:'dormant'};
    if(npo.id===state.activeNpoId&&state.lastActivation?.npoId===npo.id&&!state.lastActivation?.committed)return {status:'ACTIVE',className:'active'};
    if(npo.battlefieldState==='deployed'&&npo.ready)return {status:'READY',className:'ready'};
    if(npo.battlefieldState==='deployed')return {status:'ACTIVATED',className:'activated'};
    return {status:'RESERVE',className:'reserve'};
  }
  function npoStatus(npo){
    if(npo.wounds<=0||npo.battlefieldState==='out-of-action')return 'ELIMINATED';
    if(npo.id===state.activeNpoId&&state.lastActivation?.npoId===npo.id&&!state.lastActivation?.committed)return 'ACTIVE';
    if(npo.battlefieldState==='reserve')return 'RESERVE';
    if(npo.dormant)return 'DORMANT';
    return npo.ready?'READY':'ACTIVATED';
  }
  function livingPlayerOperativeCount(){
    return livingPlayerOperativeIds().length;
  }
  function inPlayLivingPlayerOperativeCount(){return inPlayLivingPlayerOperativeIds().length;}

  function playerStatus(operativeId,activePlayerId=null){
    const operativeState=playerOperativeState(operativeId);
    if(operativeState.inPlay===false)return operativeState.offBoardReason==='escaped'?'ESCAPED':'NOT IN PLAY';
    if(playerCurrentWounds(operativeId)<=0||(state.playerCasualtyIds||[]).includes(operativeId))return 'ELIMINATED';
    if(activePlayerId===operativeId||state.combatState?.side==='player'&&state.combatState.stage?.playerOperativeId===operativeId)return 'ACTIVE';
    return (state.playerActivatedIds||[]).includes(operativeId)?'ACTIVATED':'READY';
  }
  function statusWoundsHtml(current,maximum){
    return `<span class="operative-status-wounds">${current} / ${maximum}</span>`;
  }
  function operativeStatusRow({name,type,current,maximum,status,side}){
    const eliminated=status==='ELIMINATED';
    const active=!eliminated&&status==='ACTIVE';
    const wounded=!eliminated&&current>0&&current<maximum;
    return `<div class="operative-status-row${eliminated?' eliminated':''}${active?' active':''}${wounded?' wounded':''}"><strong>${escapeHtml(name)}</strong>${statusWoundsHtml(current,maximum)}<span class="operative-status-type">${escapeHtml(type)}</span><span class="operative-status-value">${status}</span></div>`;
  }
  function renderOperativeStatusPanel(activePlayerId=null){
    const eligible=state.screen==='game'&&operativeStatusMedia.matches;
    const visible=eligible&&showOperativeStatusPreference;
    operativeStatusToggle.hidden=!eligible;
    operativeStatusToggle.setAttribute('aria-pressed',String(visible));
    operativeStatusToggle.setAttribute('aria-label',visible?'Hide operative status':'Show operative status');
    gameWorkspace.classList.toggle('operative-status-visible',visible);
    operativeStatusPanel.hidden=!visible;
    if(!visible)return;
    const npoRows=sortedNposForDisplay(state.roster).map(npo=>{
      const status=npoStatus(npo);
      return operativeStatusRow({name:npoName(npo),type:npoDefinition(npo.type)?.name||npo.type,current:Math.max(0,npo.wounds),maximum:npo.maxWounds,status,side:'npo'});
    }).join('');
    const playerRows=(state.playerRoster||[]).map(id=>{
      const definition=playerDefinition(id),maximum=Number(definition?.wounds||0);
      return operativeStatusRow({name:playerName(id),type:definition?.role||'Operative',current:Math.max(0,playerCurrentWounds(id)),maximum,status:playerStatus(id,activePlayerId),side:'player'});
    }).join('');
    operativeStatusPanel.innerHTML=`<section class="operative-status-section npo"><h2>${escapeHtml(opponentSingularLabel())} Operatives</h2><div class="operative-status-list">${npoRows||`<p class="muted">No ${escapeHtml(opponentSingularLabel())} operatives</p>`}</div></section><section class="operative-status-section player"><h2>${escapeHtml(playerSideLabel())} Operatives</h2><div class="operative-status-list">${playerRows||`<p class="muted">No ${escapeHtml(playerSideLabel())} operatives</p>`}</div></section>`;
    requestAnimationFrame(fitOperativeStatusPanel);
  }
  function fitOperativeStatusPanel(){
    if(operativeStatusPanel.hidden)return;
    const minimumOperativeCardWidth=220;
    const sections=$$('.operative-status-section',operativeStatusPanel);
    const availableHeight=operativeStatusPanel.clientHeight;
    const listHeightNeeded=list=>{
      const listTop=list.getBoundingClientRect().top;
      return [...list.children].reduce((height,row)=>Math.max(height,row.getBoundingClientRect().bottom-listTop),0);
    };
    const sectionChromeHeight=section=>{
      const list=$('.operative-status-list',section);
      const sectionStyle=getComputedStyle(section);
      return list.getBoundingClientRect().top-section.getBoundingClientRect().top
        +(parseFloat(sectionStyle.paddingBottom)||0)+(parseFloat(sectionStyle.borderBottomWidth)||0);
    };
    const sectionHeightNeeded=section=>{
      const list=$('.operative-status-list',section);
      return listHeightNeeded(list)+sectionChromeHeight(section);
    };
    const totalHeightNeeded=()=>sections.reduce((total,section)=>total+sectionHeightNeeded(section),0);
    operativeStatusPanel.style.removeProperty('--status-npo-height');
    operativeStatusPanel.style.removeProperty('--status-player-height');
    sections.forEach(section=>{
      const list=$('.operative-status-list',section);
      section.classList.remove('two-column','extra-compact','allow-scroll');
      list.style.removeProperty('--status-column-rows');
    });
    sections.forEach(section=>{
      const list=$('.operative-status-list',section);
      if(totalHeightNeeded()<=availableHeight)return;
      const twoColumnGap=parseFloat(getComputedStyle(list).columnGap)||0;
      const twoColumnCardWidth=(list.clientWidth-twoColumnGap)/2;
      if(twoColumnCardWidth>=minimumOperativeCardWidth){
        section.classList.add('two-column');
        list.style.setProperty('--status-column-rows',Math.ceil(list.children.length/2));
      }
    });
    sections.forEach(section=>{
      if(totalHeightNeeded()<=availableHeight)return;
      section.classList.add('extra-compact');
    });
    const needs=sections.map(section=>sectionHeightNeeded(section));
    const minimums=sections.map((section,index)=>{
      const list=$('.operative-status-list',section);
      const rows=[...list.children];
      const visibleCards=Math.min(rows.length,index===0?1:2);
      const gap=parseFloat(getComputedStyle(list).rowGap)||0;
      const cardsHeight=rows.slice(0,visibleCards).reduce((height,row)=>height+row.getBoundingClientRect().height,0);
      return sectionChromeHeight(section)+cardsHeight+Math.max(0,visibleCards-1)*gap;
    });
    let heights=[...needs];
    if(needs[0]+needs[1]<=availableHeight){
      heights[0]+=availableHeight-needs[0]-needs[1];
    }else{
      heights=[...minimums];
      const minimumTotal=minimums[0]+minimums[1];
      if(minimumTotal>availableHeight){
        heights=minimums.map(height=>height*availableHeight/minimumTotal);
      }
      let remaining=Math.max(0,availableHeight-heights[0]-heights[1]);
      [...sections.keys()].sort((a,b)=>(needs[a]-minimums[a])-(needs[b]-minimums[b])).forEach(index=>{
        const addition=Math.min(remaining,Math.max(0,needs[index]-minimums[index]));
        heights[index]+=addition;
        remaining-=addition;
      });
      heights[0]+=remaining;
    }
    operativeStatusPanel.style.setProperty('--status-npo-height',`${heights[0]}px`);
    operativeStatusPanel.style.setProperty('--status-player-height',`${heights[1]}px`);
    sections.forEach(section=>{
      const list=$('.operative-status-list',section);
      if(list.scrollHeight>list.clientHeight+1)section.classList.add('allow-scroll');
    });
  }
  function scheduleOperativeStatusLayout(){
    clearTimeout(operativeStatusResizeTimer);
    operativeStatusResizeTimer=setTimeout(()=>{renderOperativeStatusPanel();},120);
  }
  function syncAppHeaderHeight(){
    document.documentElement.style.setProperty('--app-header-height',`${appHeader.getBoundingClientRect().height}px`);
  }
  syncAppHeaderHeight();
  const appHeaderResizeObserver=typeof ResizeObserver==='function'?new ResizeObserver(()=>{
    syncAppHeaderHeight();
    scheduleOperativeStatusLayout();
  }):null;
  appHeaderResizeObserver?.observe(appHeader);
  operativeStatusToggle.addEventListener('click',()=>{
    showOperativeStatusPreference=!showOperativeStatusPreference;
    localStorage.setItem(OPERATIVE_STATUS_PREFERENCE_KEY,String(showOperativeStatusPreference));
    renderOperativeStatusPanel();
  });
  if(operativeStatusMedia.addEventListener)operativeStatusMedia.addEventListener('change',scheduleOperativeStatusLayout);
  else operativeStatusMedia.addListener?.(scheduleOperativeStatusLayout);
  window.addEventListener('resize',()=>{syncAppHeaderHeight();scheduleOperativeStatusLayout();});
  window.addEventListener('orientationchange',()=>{syncAppHeaderHeight();scheduleOperativeStatusLayout();});

  // iOS standalone PWAs can restore the DOM before WebKit restores the
  // external SVG image compositor surfaces. Repainting once after focus is
  // insufficient after a long suspension, even though rotating repaints them.
  // Touch only decorative SVG image nodes, never modal/game state or layout.
  let svgPortraitResumeTimer=null;
  let svgPortraitSettleTimer=null;
  function refreshSvgPortraitsAfterResume(rebuildRoots=false){
    if(document.visibilityState==='hidden')return;
    const images=document.querySelectorAll('svg image[href]');
    const replacedRoots=new Set();
    images.forEach(image=>{
      if(rebuildRoots){
        const root=image.closest?.('svg');
        if(root){
          if(!replacedRoots.has(root)){
            replacedRoots.add(root);
            root.replaceWith(root.cloneNode(true));
          }
          return;
        }
      }
      image.replaceWith(image.cloneNode(true));
    });
  }
  function scheduleSvgPortraitRefresh(){
    if(document.visibilityState==='hidden')return;
    clearTimeout(svgPortraitResumeTimer);
    clearTimeout(svgPortraitSettleTimer);
    // First restore the external image elements, then recreate their SVG
    // surfaces after WebKit has had time to restore foreground compositing.
    svgPortraitResumeTimer=setTimeout(()=>{
      svgPortraitResumeTimer=null;
      refreshSvgPortraitsAfterResume();
    },100);
    svgPortraitSettleTimer=setTimeout(()=>{
      svgPortraitSettleTimer=null;
      refreshSvgPortraitsAfterResume(true);
    },1500);
  }
  function cancelSvgPortraitRefresh(){
    clearTimeout(svgPortraitResumeTimer);
    clearTimeout(svgPortraitSettleTimer);
    svgPortraitResumeTimer=null;
    svgPortraitSettleTimer=null;
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')scheduleSvgPortraitRefresh();
    else cancelSvgPortraitRefresh();
  });
  window.addEventListener('pageshow',event=>{
    if(event.persisted)scheduleSvgPortraitRefresh();
  });
  window.addEventListener('pagehide',cancelSvgPortraitRefresh);
  window.addEventListener('focus',scheduleSvgPortraitRefresh);


  function normalizeSarcophagusControllers(value,max=livingPlayerOperativeCount()){
    const limit=Math.max(0,Math.round(Number(max)||0));
    return Math.max(0,Math.min(limit,Math.round(Number(value)||0)));
  }

  function shiftingLabyrinthResult(progress=state.missionState||freshMissionState()){
    const total=state.playerRoster.length;
    const escaped=new Set((progress.escapedIds||[]).filter(id=>state.playerRoster.includes(id)));
    const removed=new Set([...escaped,...(state.playerCasualtyIds||[]).filter(id=>state.playerRoster.includes(id))]);
    const requiredEscapes=Math.ceil(total/2);
    if(!total||removed.size<total)return {outcome:null,total,escaped:escaped.size,requiredEscapes};
    return {outcome:escaped.size>=requiredEscapes?'victory':'defeat',total,escaped:escaped.size,requiredEscapes};
  }

  function escapeMissionProgress(progress=state.missionState||freshMissionState()){
    const total=state.playerRoster.length;
    const escaped=new Set((progress.escapedIds||[]).filter(id=>state.playerRoster.includes(id)));
    const escapeRequirement=objectiveEngine?.getMissionHudModel().target??Math.ceil(total/2);
    const remaining=state.playerRoster.filter(id=>!escaped.has(id)&&!state.playerCasualtyIds.includes(id)&&playerOperativeState(id).inPlay!==false).length;
    return {escapeRequirement,escapedCount:escaped.size,total,remaining};
  }

  function missionOutcomeExplanation(outcome){
    if(missionEngine()?.type!=='escape')return outcome==='victory'?missionEngine()?.success:missionEngine()?.failure;
    const result=shiftingLabyrinthResult();
    const threshold=result.escaped>=result.requiredEscapes;
    return `${result.escaped} of ${result.total} operatives escaped. ${threshold?'At least half of':'Fewer than half of'} the player operatives escaped after every operative was removed from the killzone.`;
  }

  const missionOutcomeEvaluators = {
    escape:(engine,progress)=>shiftingLabyrinthResult(progress).outcome,
    sabotage:(engine,progress)=>progress.completedFeatureIds.length>=engine.required?'victory':null,
    transponder:(engine,progress)=>progress.escaped?'victory':null,
    destruction:(engine,progress)=>progress.destruction>=engine.required?'victory':null,
    scout:(engine,progress)=>progress.scoutedRoomIds.length>=engine.required?'victory':null,
    regroup:(engine,progress,timing)=>{
      if(timing!=='end-turning-point')return null;
      const survivors=inPlayLivingPlayerOperativeIds();
      if(!survivors.length)return null;
      return survivors.every(id=>{
        const check=progress.operativeChecks[id]||{};
        return check.inDropZone&&check.outsideNpoControl&&check.nearPlayer;
      })?'victory':null;
    }
  };

  function missionOutcome(timing='immediate'){
    const engine=missionEngine(), progress=state.missionState||freshMissionState();
    const defeat=(state.playerRoster||[]).length>0&&livingPlayerOperativeCount()===0;
    if(defeat&&engine?.type!=='escape')return 'defeat';
    const evaluator=missionOutcomeEvaluators[engine?.type];
    return evaluator?evaluator(engine,progress,timing):null;
  }

  let battleEndHookPending=false;

  function resetOutcomeScroll(){
    const scrollContainer=document.scrollingElement||document.documentElement;
    scrollContainer.scrollTop=0;
    scrollContainer.scrollLeft=0;
  }

  async function finalizeMissionCompletion(outcome,previousPhase){
    if(battleEndHookPending)return;
    battleEndHookPending=true;
    if(!state.finalResolution.battleEndHookComplete){
      const hookResult=await executeMissionLifecycleHook('onBattleEnded',{outcome});
      if(hookResult===null){
        battleEndHookPending=false;
        state.gameEnd=null;state.completed=false;
        state.phase=previousPhase;
        save();render();
        showToast('The battle result could not be recorded. Please try again.');
        return;
      }
      state.finalResolution.battleEndHookComplete=true;
    }
    void TombWorldNarration.playOutcome(state.missionId,outcome);
    if(!state.finalResolution.resultLogged){
      log(`${mission().name}: ${outcome}. ${missionOutcomeExplanation(outcome)}`);
      state.finalResolution.resultLogged=true;
    }
    state.finalResolution.pending=false;
    battleEndHookPending=false;
    closeModal();save();render();
  }

  function completeMission(outcome){
    if(!['victory','defeat'].includes(outcome)||state.gameEnd)return false;
    const previousPhase=state.phase;
    state.gameEnd=outcome;
    state.completed=true;
    state.phase='end';
    state.finalResolution=state.finalResolution||{};
    void finalizeMissionCompletion(outcome,previousPhase);
    return true;
  }

  function checkGameEnd(timing='immediate'){
    handleTransponderCarrierIncapacitation();
    const outcome=missionOutcome(timing);
    if(outcome&&missionEngine()?.type==='transponder'&&state.missionState){state.missionState.completed=true;state.missionState.outcome=outcome;}
    return outcome?completeMission(outcome):false;
  }

  function completeTurningPointCleanup(){
    state.eventState.active=state.eventState.active.filter(event=>event.expiresAfterTurningPoint!==state.turningPoint);
    state.strategyStage=null;state.strategyData=null;state.newIds=[];
    state.finalResolution.cleanupComplete=true;
  }

  function totalLivingOperatives(){
    return inPlayLivingPlayerOperativeCount()+activeNpos().length;
  }

  function activationProgressLabel(){
    const current=Math.max(1,state.activationNumber+1);
    return `ACTIVATION ${current} OF ${totalLivingOperatives()}`;
  }

  function playerOperativesRemaining(){
    const casualties=new Set(state.playerCasualtyIds||[]);
    const activated=new Set(state.playerActivatedIds||[]);
    return inPlayPlayerOperativeIds().filter(id=>!casualties.has(id)&&!activated.has(id)).length;
  }
  function activationSideName(side){
    return side==='npo'?'Necron':selectedPlayerTeamName();
  }
  function activationModelLabel(side,{plural=false}={}){
    if(side==='npo')return plural?(isPvpMode()?'Necron Operatives':'Necrons'):`a Necron${isPvpMode()?' Operative':''}`;
    const teamName=activationSideName(side);
    if(plural)return `${teamName} Operatives`;
    return `${/^[aeiou]/i.test(teamName)?'an':'a'} ${teamName} Operative`;
  }
  function canSkipUnstartedPlayerActivation(){
    const activation=activePlayerActivation();
    return Boolean(activation&&state.nextSide==='player'&&!activation.pendingAction
      &&!(activation.resolvedActions||[]).length&&!(activation.completedActionIds||[]).length
      &&!(activation.actionSequence||0));
  }
  function canSkipRemainingActivations(){
    if(state.phase!=='firefight'||state.completed||state.gameEnd)return false;
    const side=state.nextSide;
    if(side!=='player'&&side!=='npo')return false;
    if(side==='player'&&playerOperativesRemaining()<=0)return false;
    if(side==='npo'&&readyNpos().length<=0)return false;
    const activation=state.lastActivation;
    if(activation&&!activation.committed&&!activation.completed&&!canSkipUnstartedPlayerActivation())return false;
    const safe=!state.pendingDice&&!state.combatState&&!state.fightState&&!state.missionActionContext&&!state.weaponRuleResolution&&!state.hotResolution;
    if(!safe)return false;
    if(!isPvpMode()&&side==='npo')return true;
    return side==='player'?state.playerActivated>0:state.npoActivated>0;
  }
  function skipRemainingActivationsControl(){
    if(!canSkipRemainingActivations())return '';
    const models=activationModelLabel(state.nextSide,{plural:true});
    return `<button type="button" class="btn secondary skip-remaining-activations" id="skipRemainingActivations">Skip Remaining ${escapeHtml(models)}</button>`;
  }
  function destroyedNpoCount(){ return state.roster.filter(n=>n.wounds<=0).length; }
  function eligibleNpoAttackTargets(){
    return inPlayLivingPlayerOperativeIds();
  }
  function selectedNpoAttackTarget(){
    const descriptor=state.weaponRuleResolution?.orderedTargets?.find(target=>target.targetId===state.npoAttackTargetId);
    if(descriptor?.targetSide==='npo')return activeNpos().find(npo=>npo.id===state.npoAttackTargetId)||null;
    return isPlayerOperativeInPlay(state.npoAttackTargetId)?livePlayerOperative(state.npoAttackTargetId):null;
  }

  function setNextActivation(preferredSide){
    const playerCanAct=!state.activationFinishedForTurningPoint.player&&playerOperativesRemaining()>0;
    const npoCanAct=!state.activationFinishedForTurningPoint.npo&&readyNpos().length>0;

    if(!playerCanAct&&!npoCanAct){
      state.nextSide=null;
      state.phase='end';
      return null;
    }
    if(!playerCanAct){
      state.nextSide='npo';
      return 'npo';
    }
    if(!npoCanAct){
      state.nextSide='player';
      return 'player';
    }

    state.nextSide=preferredSide==='npo'?'npo':'player';
    console.assert(!state.activationFinishedForTurningPoint[state.nextSide],'Activation scheduler selected a finished side.');
    return state.nextSide;
  }

  function advanceAfterActivation(completedSide){
    state.pendingDice=null;
    state.combatState=null;
    state.fightState=null;
    state.missionActionContext=null;
    state.weaponRuleResolution=null;
    state.hotResolution=null;
    return setNextActivation(completedSide==='player'?'npo':'player');
  }

  const GRADE_CONFIG = [
    {grade:0,name:'Dormant',minThreat:0,maxThreat:0,reinforcements:0},
    {grade:1,name:'Stirring',minThreat:1,maxThreat:5,reinforcements:1},
    {grade:2,name:'Awakened',minThreat:6,maxThreat:10,reinforcements:2},
    {grade:3,name:'Overrun',minThreat:11,maxThreat:15,reinforcements:3}
  ];
  function gradeConfig(grade){return GRADE_CONFIG.find(config=>config.grade===Number(grade))||GRADE_CONFIG[0];}
  function threatGrade(){return GRADE_CONFIG.find(config=>state.threat>=config.minThreat&&state.threat<=config.maxThreat)?.grade??0;}
  function normalStrategyEventCount({turningPoint,grade,suggestedInitiative,threat}){
    if(turningPoint<=1||grade!==3)return 0;
    return suggestedInitiative==='npo'||threat===15?2:1;
  }
  function strategyEventCount(data=state.strategyData||{},context={}){
    const turningPoint=context.turningPoint??state.turningPoint;
    const threat=context.threat??state.threat;
    const restlessTombEnabled=context.restlessTombEnabled??state.restlessTombEnabled;
    const normalCount=normalStrategyEventCount({turningPoint,grade:data.grade,suggestedInitiative:data.suggestedInitiative,threat});
    const count=restlessTombEnabled&&turningPoint>=2?Math.max(normalCount,1):normalCount;
    return count+(battleDifficulty()==='extreme'?1:0);
  }
  function gradeGameplayDescription(grade,context={}){
    const config=gradeConfig(grade);
    const turningPoint=context.turningPoint??Math.max(2,state.turningPoint);
    const threat=context.threat??config.minThreat;
    const suggestedInitiative=context.suggestedInitiative??'player';
    const restlessTombEnabled=context.restlessTombEnabled??state.restlessTombEnabled;
    const normalEvents=normalStrategyEventCount({turningPoint,grade:config.grade,suggestedInitiative,threat});
    const effectiveEvents=strategyEventCount({grade:config.grade,suggestedInitiative},{turningPoint,threat,restlessTombEnabled});
    const standardEvents=normalStrategyEventCount({turningPoint,grade:config.grade,suggestedInitiative:'player',threat:config.minThreat});
    const elevatedEvents=Math.max(
      normalStrategyEventCount({turningPoint,grade:config.grade,suggestedInitiative:'npo',threat:config.minThreat}),
      normalStrategyEventCount({turningPoint,grade:config.grade,suggestedInitiative:'player',threat:config.maxThreat})
    );
    const extra=battleDifficulty()==='extreme'?1:0;
    const wave=config.reinforcements+extra;
    const reinforcementEffect={
      id:'npo-reinforcements',
      subject:'NPO reinforcements',
      automation:config.reinforcements?'guided':'informational',
      text:config.reinforcements
        ? `The Guide will prompt you to place ${wave} NPO reinforcement${wave===1?'':'s'} during each Strategy Phase after Turning Point 1.`
        : 'No NPO reinforcements will be added through the normal Grade rules.'
    };
    let eventText;
    if(extra)eventText=standardEvents<elevatedEvents
      ? 'Resolve 2 events each turning point, or 3 with NPO initiative or maximum threat. This includes the extra Extreme event.'
      : `Resolve ${effectiveEvents} event${effectiveEvents===1?'':'s'} each turning point after the first, including the extra Extreme event.`;
    else if(effectiveEvents===0)eventText='Grade 1 will not trigger any Tomb World events. Other enabled rules may still trigger them.';
    else if(restlessTombEnabled&&effectiveEvents>normalEvents)eventText=`The Guide will prompt you to resolve at least ${effectiveEvents} Tomb World event${effectiveEvents===1?'':'s'} during each Strategy Phase after Turning Point 1 because Restless Tomb is enabled.`;
    else if(elevatedEvents>standardEvents)eventText=`The Guide will prompt you to resolve ${standardEvents} Tomb World event${standardEvents===1?'':'s'} during each Strategy Phase after Turning Point 1, or ${elevatedEvents} when NPOs have initiative or Threat reaches ${config.maxThreat}.`;
    else eventText=`The Guide will prompt you to resolve ${effectiveEvents} Tomb World event${effectiveEvents===1?'':'s'} during each Strategy Phase after Turning Point 1.`;
    const eventEffect={id:'tomb-world-events',subject:'Tomb World events',automation:effectiveEvents?'guided':'informational',text:eventText};
    const awakeningEffect={
      id:'npo-deployment-state',
      subject:'NPO deployment state',
      automation:'automatic',
      text:config.grade===0
        ? 'Deployed NPOs will remain Dormant unless another rule makes them Ready.'
        : 'Deployed NPOs will enter play Ready instead of Dormant.'
    };
    return {grade:config.grade,name:config.name,threatRange:`Threat Level ${config.minThreat}${config.minThreat===config.maxThreat?'':`–${config.maxThreat}`}`,effects:[reinforcementEffect,eventEffect,awakeningEffect].filter(Boolean)};
  }
  function threatLabel(){return gradeConfig(threatGrade()).name;}
  function nextGradeThreat(){return GRADE_CONFIG[threatGrade()+1]?.minThreat??null;}
  function threatToNext(){const next=nextGradeThreat();return next===null?0:next-state.threat;}
  function log(text){ state.journal.unshift({time:new Date().toISOString(),text}); state.journal=state.journal.slice(0,150); }
  function setThreat(amount,reason){
    const before=state.threat;
    const beforeGrade=threatGrade();
    state.threat=boundedInteger(state.threat+amount,0,15,state.threat);
    if(before===0&&state.threat>0){
      activeNpos().filter(npo=>npo.dormant).forEach(npo=>{npo.dormant=false;npo.ready=true;});
      if(readyNpos().length){state.activationFinishedForTurningPoint.npo=false;log('Threat is no longer 0. Dormant NPOs became Ready.');}
    }
    const afterGrade=threatGrade();
    if(state.threat!==before) log(`Threat ${before} → ${state.threat}: ${reason}`);
    if(afterGrade>beforeGrade){
      state.gradeMilestoneSequence=(state.gradeMilestoneSequence||0)+1;
      state.gradeMilestone={grade:afterGrade,threat:state.threat,label:threatLabel(),instanceId:`grade:${afterGrade}:${state.gradeMilestoneSequence}`,narrationSeen:false};
      log(`Threat reached Grade ${afterGrade}: ${threatLabel()}.`);
    }
  }
  function escapeHtml(s){ return String(s).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }
  function rosterCategoryRequirementText(category,accessible=false){
    const parts=[];
    const required=Number(category.requiredCount||0);
    const maximum=Number(category.maxCount??Infinity);
    if(required)parts.push(`${accessible?'required':'Req'} ${required}`);
    if(Number.isFinite(maximum))parts.push(`${accessible?'maximum':'Max'} ${maximum}`);
    return parts;
  }
  function inlineOperativeList(names){return names.filter(Boolean).join(' · ');}

  function startingNpoRoll(){
    const formula=missionSetup(), dice=formula==='2D3+3'?[rollD3(),rollD3()]:formula==='D3+6'?[rollD3()]:[];
    const baseRoll=formula==='2D3+3'?dice[0]+dice[1]+3:formula==='D3+6'?dice[0]+6:0;
    const bonus=baseRoll>0&&battleDifficulty()==='extreme'?1:0;
    const missionRoll=baseRoll+bonus;
    const calculation=bonus?`${baseRoll} + 1 (Extreme) = ${missionRoll}`:formula==='2D3+3'?`${dice[0]} + ${dice[1]} + 3 = ${missionRoll}`:formula==='D3+6'?`${dice[0]} + 6 = ${missionRoll}`:'0';
    return {dice,missionRoll,deploymentCount:Math.min(missionRoll,MAX_NPOS),availableNpos:MAX_NPOS,calculation,deployedNpoIds:[],reserveNpoIds:[],animationShown:false,navigationComplete:false};
  }

  function restoredStartingNpoGeneration(){
    const missionRoll=state.roster.length, formula=missionSetup();
    const d3Total=missionRoll-3;
    const dice=formula==='2D3+3'?[Math.max(1,d3Total-3),Math.min(3,d3Total-1)]:formula==='D3+6'?[Math.max(1,Math.min(3,missionRoll-6))]:[];
    const calculation=formula==='2D3+3'?`${dice[0]} + ${dice[1]} + 3 = ${missionRoll}`:formula==='D3+6'?`${dice[0]} + 6 = ${missionRoll}`:'0';
    return {dice,missionRoll,deploymentCount:Math.min(missionRoll,state.roster.length),availableNpos:state.roster.length,calculation,deployedNpoIds:[],reserveNpoIds:[],animationShown:true,navigationComplete:false};
  }

  function selectStartingNpos(generation){
    const available=state.roster.filter(npo=>npo.wounds>0),shuffled=[...available];
    const assignedIds=new Set([...(generation.deployedNpoIds||[]),...(generation.reserveNpoIds||[])]);
    if(assignedIds.size===available.length&&available.every(npo=>assignedIds.has(npo.id)))return false;
    generation.availableNpos=available.length;
    generation.deploymentCount=Math.min(generation.missionRoll,available.length);
    for(let index=shuffled.length-1;index>0;index--){
      const swapIndex=Math.floor(Math.random()*(index+1));
      [shuffled[index],shuffled[swapIndex]]=[shuffled[swapIndex],shuffled[index]];
    }
    const selectedTypeCounts=shuffled.slice(0,generation.deploymentCount).reduce((counts,npo)=>({...counts,[npo.type]:(counts[npo.type]||0)+1}),{});
    generation.deployedNpoIds=Object.entries(selectedTypeCounts).flatMap(([type,quantity])=>available
      .filter(npo=>npo.type===type)
      .sort((a,b)=>(Number(a.displayNumber)||0)-(Number(b.displayNumber)||0))
      .slice(0,quantity)
      .map(npo=>npo.id));
    const deployedIds=new Set(generation.deployedNpoIds);
    generation.reserveNpoIds=available.filter(npo=>!deployedIds.has(npo.id)).map(npo=>npo.id);
    available.forEach(npo=>{
      npo.battlefieldState=deployedIds.has(npo.id)?'deployed':'reserve';
      npo.deployed=npo.battlefieldState==='deployed';
      npo.dormant=npo.deployed&&state.threat===0;
      npo.ready=false;
    });
    return true;
  }

  function startingNpoDeploymentComplete(generation=state.startingNpoGeneration){
    const deployedIds=generation?.deployedNpoIds||[],deployedIdSet=new Set(deployedIds);
    const reserveIds=generation?.reserveNpoIds||[],reserveIdSet=new Set(reserveIds);
    return deployedIds.length>0&&deployedIdSet.size===deployedIds.length
      &&reserveIdSet.size===reserveIds.length
      &&deployedIds.every(id=>!reserveIdSet.has(id)&&state.roster.some(npo=>npo.id===id&&npo.deployed&&npo.battlefieldState==='deployed'))
      &&reserveIds.every(id=>state.roster.some(npo=>npo.id===id&&!npo.deployed&&npo.battlefieldState==='reserve'));
  }

  function setStartingNposDeployed(deployed){
    const generation=state.startingNpoGeneration;
    if(!generation)return false;
    const selected=new Set(generation.deployedNpoIds||[]);
    if(deployed&&!state.variantState.crownworldFirstCrawlerConsumed){
      const crawler=state.roster.find(npo=>selected.has(npo.id)&&npo.type===TOMB_CRAWLER_TYPE);
      if(crawler){
        const pair=setupCrownworldCrawlerPair(crawler,`crownworld:starting:${crawler.id}`);
        if(pair.blocked){
          state.setupChecks['starting-npos']=false;
          showToast('The Royal Warden and Lychguard pair requires two available NPO battlefield slots.');
          return false;
        }
        if(pair.replaced){
          selected.delete(crawler.id);
          pair.npos.forEach(npo=>selected.add(npo.id));
          generation.deployedNpoIds=[...selected];
        }
      }
    }
    state.roster.filter(npo=>selected.has(npo.id)).forEach(npo=>{
      npo.deployed=deployed;
      npo.battlefieldState=deployed?'deployed':'reserve';
    });
    const reserves=new Set(generation.reserveNpoIds||[]);
    state.roster.filter(npo=>reserves.has(npo.id)).forEach(npo=>{
      npo.deployed=false;
      npo.battlefieldState='reserve';
    });
    state.setupChecks['starting-npos']=Boolean(deployed);
    return true;
  }

  function generateRoster(generation){
    const m=mission(),count=MAX_NPOS,formula=generation.calculation;
    const previousRoster=state.roster;
    state.roster=[];
    for(let i=0;i<count;i++){
      const request=tombWorldVariantHook('startingRosterGeneration',availableGenerationResult());
      const result=resolveVariantNpoRequest(request,{transactionId:`starting:${i}:${request?.type||'none'}`});
      if(!result){
        console.warn(`[NPO inventory] ${m.name} requested ${count} models, but only ${state.roster.length} legal generated models were available.`);
        state.roster=previousRoster;showToast('A complete legal NPO roster could not be generated.');return null;
      }
      state.roster.push(createNpo(result.type,`${result.type} ${i+1}`,{weaponId:result.weaponId,ready:false,deployed:false,replacementOptions:result.replacementOptions,replacementTransactionId:result.replacementTransactionId}));
    }
    const validation=validateNpoRoster(state.roster,state.tombWorldVariant);
    if(!validation.valid){state.roster=previousRoster;console.warn('[NPO inventory] Generated roster was rejected.',validation.errors);showToast('A legal NPO roster could not be generated.');return null;}
    selectStartingNpos(generation);
    state.newIds=[]; log(`${m.name}: selected ${generation.deploymentCount} of ${state.roster.length} starting NPOs (${formula}).`); return {count:state.roster.length,formula};
  }

  function rerollStartingNpoRoster(){
    if(state.screen!=='setup'||currentSetupStepId()!=='deploy'||!state.startingNpoGeneration?.deployedNpoIds?.length)return false;
    const previous={
      roster:state.roster,startingNpoGeneration:state.startingNpoGeneration,
      variantState:state.variantState,setupChecks:{...state.setupChecks},
      newIds:state.newIds,journal:[...state.journal]
    };
    // Variant replacement transactions must not carry over to the newly rolled force.
    state.variantState={...state.variantState,crownworldFirstCrawlerConsumed:false,replacementTransactions:{}};
    const generation=startingNpoRoll();
    let result=null;
    try{result=generateRoster(generation);}
    catch(error){console.error('[NPO roster] Re-roll failed.',error);}
    if(!result){
      Object.assign(state,previous);
      save();render();
      return false;
    }
    state.startingNpoGeneration=generation;
    state.setupChecks['starting-npos']=false;
    save();render();
    return true;
  }

  function ensureStartingNpoGeneration(){
    if(state.startingNpoGeneration)return false;
    if(state.roster.length){
      state.startingNpoGeneration=restoredStartingNpoGeneration();
      selectStartingNpos(state.startingNpoGeneration);
      save();
      return false;
    }
    state.startingNpoGeneration=startingNpoRoll();
    generateRoster(state.startingNpoGeneration);
    save();
    return true;
  }
  function render(){
    sortOperativesGlobally();
    const currentStepKey = [
      state.screen,
      state.setupStep ?? '',
      state.tab ?? '',
      state.phase ?? '',
      state.turningPoint ?? '',
      state.nextSide ?? '',
      state.activationNumber ?? ''
    ].join(':');
    const movedToNewStep = lastRenderedStepKey !== null && currentStepKey !== lastRenderedStepKey;
    lastRenderedStepKey = currentStepKey;

    gameMenuBtn.hidden = !['setup','game'].includes(state.screen);
    settingsBtn.hidden = state.screen!=='home';
    if(state.screen==='home') renderHome();
    else if(state.screen==='help') renderHowItWorks();
    else if(state.screen==='setup') renderSetup();
    else renderGame();
    bindCommon();
    updateGameBackground();
    renderOperativeStatusPanel();

    if(state.hotResolution&&!state.hotResolution.acknowledged&&!modal.open){
      showHotResult(state.hotResolution,()=>resumePersistedHotContinuation(state.hotResolution));
    }
    if(state.fightState&&fightDicePoolsComplete(state.fightState)&&!fightCompletionInProgress&&!modal.open){
      if(restoreFightContinuation()){
        if(state.fightState.history.length)renderFightResolution();
        else renderFightRoll(state.fightState,{animate:false});
      }
    }

    if(movedToNewStep){
      requestAnimationFrame(()=>{
        window.scrollTo({top:0,left:0,behavior:'auto'});
        document.documentElement.scrollTop=0;
        document.body.scrollTop=0;
        const setupHeading=document.querySelector('.wizard-shell .progress-head h2');
        if(setupHeading){setupHeading.tabIndex=-1;setupHeading.focus({preventScroll:true});}
      });
    }
  }

  function guideInstructionsHtml(full=false){
    const overview=`<section class="help-section">
      <h3>What the Guide does</h3>
      <p>Tomb World Battle Guide walks you through setup, Turning Points, alternating Player and NPO activations, Threat, reinforcements, combat, and the battle record. ${isPvpMode()?'The second player chooses Necron actions and targets while the Guide handles legal choices, rules, state, and bookkeeping.':'The Guide controls NPO decisions while you control your Kill Team.'} You still move models, measure distances, determine line of sight, and apply any operative-specific rules on the tabletop.</p>
    </section>`;

    const flow=`<section class="help-section">
      <h3>Game flow</h3>
      <ol class="guide-flow-list">
        <li><strong>Set up the mission</strong><span>Choose a mission and build the killzone. The Guide automatically generates the starting NPO roster; you deploy both sides.</span></li>
        <li><strong>Prepare the Turning Point</strong><span>The Guide readies operatives, applies mission Ready rules, automatically rolls one D6 for each side to determine initiative after Turning Point 1, then automatically determines and generates reinforcements. You place generated models on the tabletop.</span></li>
        <li><strong>Alternate activations</strong><span>The side with initiative activates first. Player and NPO activations then alternate until one side runs out of ready operatives.</span></li>
        <li><strong>End the Turning Point</strong><span>Score mission progress, resolve end-of-turn effects, and begin the next Turning Point.</span></li>
      </ol>
    </section>`;

    const ai=isPvpMode()?`<section class="help-section ai-help-section">
      <h3>How Necron decisions work</h3>
      <p>The second player controls the Necrons and chooses their legal actions, targets, and weapon profiles. The Guide tracks action points, wounds, effects, activation state, and mission consequences; it does not choose Necron actions or targets.</p>
      <p>Roll physical gameplay dice on the tabletop and enter the results when prompted. The appropriate player confirms visibility, range, control range, and other tabletop facts.</p>
    </section>`:`<section class="help-section ai-help-section">
      <h3>How the NPO AI decides</h3>
      <div class="ai-step-grid">
        <article><span>1</span><div><strong>Queue the NPO</strong><p>The Guide identifies the next ready NPO. Every battlefield question applies only to that operative.</p></div></article>
        <article><span>2</span><div><strong>Follow its behavior</strong><p><b>Brawler:</b> close distance, Charge, and Fight. <b>Marksman:</b> seek a legal shot and useful cover. <b>Sentinel:</b> engage nearby threats first, then act like a Marksman.</p></div></article>
        <article><span>3</span><div><strong>Evaluate the battlefield</strong><p>Your answers tell the Guide whether the NPO can Fight, Charge, Shoot, contest an objective, pursue a wounded target, operate a hatch, or reposition.</p></div></article>
        <article><span>4</span><div><strong>Choose the most dangerous legal option</strong><p>When several choices are legal, the AI favors damage, mission denial, and pressure against the Player.</p></div></article>
        <article><span>5</span><div><strong>Break true ties</strong><p>If two options remain genuinely equal, choose the result most favorable to the Tomb World. Randomize only when they are still indistinguishable.</p></div></article>
        <article><span>6</span><div><strong>Resolve it on the tabletop</strong><p>The Guide gives the action sequence, target priority, stance, and attack dice. You carry out movement, measuring, visibility, and special rules.</p></div></article>
      </div>
      <div class="golden-rule"><strong>Golden rule</strong><span>If the Guide cannot distinguish between two legal choices, use the option most favorable to the NPOs.</span></div>
    </section>`;

    const combat=`<section class="help-section">
      <h3>Player activation and combat</h3>
      <p>Select a Ready Player operative, choose one legal action, and resolve it completely. The Guide commits that action and its AP before returning to the action picker. Canceling a later uncommitted action never rolls back actions already completed.</p>
    </section>`;

    const terrain=`<section class="help-section" id="tombTerrainRulesReference">
      <h3>Terrain update · 28 October 2026</h3>
      <p><strong>Tomb World walls:</strong> Walls remain Heavy and Wall terrain. No operative can move or see over or through them; measure distances around them. For cover and obscuring, only corners and ends of Wall terrain can intervene unless the active operative has passed that wall. Follow the official Tomb World diagram for this exception.</p>
      <p><strong>Vantage Points:</strong> When targeting an operative on Vantage terrain from below, a rampart above the targeting line counts as intervening only when it is within the target's Control Range. Apply the Light or Heavy cover classification using that rule and the current Core Rules illustrations.</p>
      <p><strong>Ladders:</strong> A ladder does not extend a Reposition beyond its permitted span to reach a higher ledge in one move. Check the legal move and endpoint on the tabletop.</p>
      <p class="muted">The Guide cannot measure terrain, visibility or movement geometry. Check the current official rules and diagrams at <a href="https://www.warhammer-community.com/en-gb/articles/k04goqrk/kill-team-october-update/" target="_blank" rel="noopener noreferrer">Games Workshop's October 2026 update</a>.</p>
    </section>`;

    const npoRoster=`<section class="help-section">
      <h3>Tomb World NPO roster</h3>
      <p>The supported pool uses the physical models in the Tomb World box: the <strong>Canoptek Circle</strong> (Geomancer, Canoptek Tomb Crawler, Canoptek Macrocyte Warrior, Canoptek Macrocyte Accelerator, and Canoptek Macrocyte Reanimator), <strong>Necron Warriors</strong>, and <strong>Canoptek Scarab Swarms</strong>.</p>
      <p>NPO lists are alphabetical, and applicable loadouts are selected for each operative instance. NPO portraits are intentionally not displayed in Current UI. Experimental Tomb UI adds portraits to supported Tomb World Necron activation flows. The Obelisk Node Matrix is not supported by the Guide.</p>
      <p>Current saves and older saves use the v7 migration flow. If an active legacy battle contains an unsupported retired NPO, the Guide asks before returning that battle to setup so a legal roster can be regenerated.</p>
    </section>`;

    const quick=`<section class="help-section quick-reference-grid">
      <article><h4>${escapeHtml(playerSideLabel())}</h4><p>${isPvpMode()?'The operatives from the selected player-controlled Kill Team.':'Your solo kill-team operatives.'}</p></article>
      <article><h4>${escapeHtml(opponentSingularLabel())}</h4><p>${isPvpMode()?'A Necron operative controlled by the second player.':'A non-player operative controlled by the Guide.'}</p></article>
      <article><h4>APL</h4><p>The number of action points an operative may spend during its activation.</p></article>
      <article><h4>THREAT LEVEL</h4><p>A 0–15 alert meter. Higher grades generate more reinforcements and events.</p></article>
      <article><h4>Ready</h4><p>The operative can still activate during this Turning Point.</p></article>
      <article><h4>Expended</h4><p>The operative has activated or is otherwise unavailable.</p></article>
    </section>`;

    if(full)return presentSideTerminology(overview+npoRoster+flow+ai+combat+terrain+quick);
    return presentSideTerminology(npoRoster+ai+terrain+quick);
  }

  function renderHome(){
    const saved=load();
    const savedGame=saved?.report?.requiresRegeneration?null:saved?.state;
    const canContinue=Boolean(savedGame?.missionId&&savedGame?.screen==='game');
    app.innerHTML=`<section class="hero-card">
      <img class="hero-symbol" src="Assets/icon-192.png" alt="">
      <p class="eyebrow">A STEP-BY-STEP DIGITAL GAME MASTER</p>
      <h2>Enter the Tomb</h2>
      <p>Choose a mission, build the board, deploy the correct NPO roster, and follow one clear next action through every Turning Point.</p>
      <div class="button-row">
        <button class="btn primary" id="newGameBtn">New Game</button>
        <button class="btn secondary" id="continueBtn" ${canContinue?'':'disabled'}>Continue Game</button>
        <button class="btn secondary" id="recoverLastRecap">Recover Last Battle Recap</button>
        <button class="btn ghost" id="homeHelpBtn">How It Works</button>
      </div>
    </section>`;
    $('#newGameBtn').onclick=async()=>{
      // An orphaned recap can exist even when Continue Game is disabled.
      const archiveApi=window.TombWorldRecap;
      const archived=await archiveApi?.listArchives().catch(()=>[]);
      if(archived?.length||archiveApi?.storageLimited())confirmNewGame();else startNewGameSetup();
    };
    $('#recoverLastRecap').onclick=showRecoveredBattleRecap;
    $('#continueBtn').onclick=()=>{ if(savedGame){state=normalizeState(savedGame);state.screen='game';render();} };
    $('#homeHelpBtn').onclick=()=>{
      state.screen='help';
      render();
      window.scrollTo({top:0,left:0,behavior:'auto'});
    };
  }


  function renderHowItWorks(){
    app.innerHTML=`<section class="how-it-works-screen">
      <div class="screen-toolbar">
        <button class="btn ghost compact" id="howItWorksBackBtn" type="button" aria-label="Return to Home">← Back</button>
        <span class="screen-version">v${APP_VERSION}</span>
      </div>
      <header class="screen-heading">
        <p class="eyebrow">TOMB WORLD SOLO GUIDE</p>
        <h2>How It Works</h2>
        <p>Use the Guide as a digital game master while you handle models, measuring, visibility, and operative-specific rules on the tabletop.</p>
      </header>
      <div class="how-it-works-content">
        ${guideInstructionsHtml(true)}
      </div>
      <div class="wizard-actions how-it-works-footer">
        <button class="btn primary" id="howItWorksDoneBtn" type="button">Back to Home</button>
      </div>
    </section>`;

    const goHome=()=>{
      state.screen='home';
      render();
      window.scrollTo({top:0,left:0,behavior:'auto'});
    };
    $('#howItWorksBackBtn').onclick=goHome;
    $('#howItWorksDoneBtn').onclick=goHome;
  }

  function hasMultiplePlayerTeams(){return (playerManifest?.teams?.length||0)>1;}
  function clearPlayerTeamDependentState(){
    state.playerRosterInitializedForTeamId='';
    state.playerRoster=[];
    state.playerDisplayNumbers={};
    state.playerCount=0;
    state.playerReady=0;
    state.playerCasualtyIds=[];
    state.playerWounds={};
    state.playerActivatedIds=[];
    state.playerDeployed=false;
  }
  function selectPlayerTeam(teamId){
    ++playerTeamLoadRequestId;
    state.playerTeamId=teamId;
    state.playerTeamFile='';
    playerTeamData=null;
    loadedPlayerTeamId=null;
    playerTeamLoadStatus='loading';
    playerTeamLoadError=null;
    clearPlayerTeamDependentState();
    save();
    render();
    loadPlayerTeamData(teamId).catch(error=>{
      if(state.playerTeamId===teamId){
        console.error(error);
        showToast('Unable to load this Kill Team. Select it again to retry.');
      }
    });
  }
  function playerTeamLoadPresentation(){
    if(playerTeamLoadStatus==='error')return '<p class="muted" role="alert">Unable to load this Kill Team. Select it again to retry.</p>';
    return '';
  }
  function playerTeamLoadingAnnouncement(){
    return playerTeamLoadStatus==='loading'?'<span class="visually-hidden" role="status" aria-live="polite">Loading selected Kill Team operatives.</span>':'';
  }
  function buildPlayerRosterButton(id){
    const loading=playerTeamLoadStatus==='loading';
    const reason=loading?'The selected Kill Team is still loading.':playerTeamLoadStatus==='error'?'The selected Kill Team could not be loaded.':'Select a Kill Team first.';
    return `<button class="btn primary" id="${id}" ${canBuildPlayerRoster()?'':`disabled aria-disabled="true" title="${reason}"`}>${loading?'Loading Team...':'Build Roster'}</button>`;
  }
  function setupHexArt(){
    return '<div class="setup-hex-art setup-hex-art-upper" aria-hidden="true">'+('<i></i>'.repeat(25))+'</div><div class="setup-hex-art setup-hex-art-lower" aria-hidden="true">'+('<i></i>'.repeat(20))+'</div>';
  }
  function renderTeamSelection(){
    const cards=(playerManifest?.teams||[]).map(team=>`<button type="button" class="team-select-card ${state.playerTeamId===team.id?'selected':''}" data-player-team="${escapeHtml(team.id)}">
      <div class="team-select-card-head"><div><strong>${escapeHtml(team.name)}</strong><small>${escapeHtml(team.faction||'Kill Team')}</small></div>${state.playerTeamId===team.id?'<span>✓</span>':''}</div>
      <p>${escapeHtml(team.description||'')}</p>
    </button>`).join('');
    app.innerHTML=`<div class="wizard-shell"><div class="progress-head"><div><p class="eyebrow">NEW GAME SETUP</p><h2>Choose Kill Team</h2><p>Select the player-controlled Kill Team for this battle.</p></div></div><section class="wizard-card setup-true-hex-card" aria-busy="${playerTeamLoadStatus==='loading'}">${setupHexArt()}${playerTeamLoadingAnnouncement()}<div class="team-select-grid">${cards}</div>${playerTeamLoadPresentation()}<div class="wizard-actions"><button class="btn ghost" id="teamSelectHome">Back</button>${buildPlayerRosterButton('teamSelectNext')}</div></section></div>`;
    $('#teamSelectHome').onclick=()=>{state.screen='home';save();render();};
    $('#teamSelectNext').onclick=()=>{if(!canBuildPlayerRoster()){showToast('Wait for the selected Kill Team to finish loading.');return;}state.screen='setup';state.setupStep=activeSetupSteps().indexOf('playerRoster');save();render();};
    $$('[data-player-team]').forEach(button=>button.onclick=()=>selectPlayerTeam(button.dataset.playerTeam));
  }

  const setupStepDefinitions={
    battlefield:{title:'Select Battlefield',subtitle:'Choose a layout or roll for a random map.'},
    mission:{title:'Choose Mission',subtitle:'Select the mission the Guide will run.'},
    killzone:{title:'Build the Killzone',subtitle:'Follow the board checklist before deploying models.'},
    team:{title:'Choose Player Kill Team',subtitle:'Select the player-controlled Kill Team for this battle.'},
    playerRoster:{title:'Build Player Roster',subtitle:'Choose the operatives you will use in this battle.'},
    options:{title:'Optional Rules & Expansions',subtitle:'Configure optional game content before the Necron roster is generated.'},
    deploy:{title:'Deploy Kill Teams',subtitle:'Place both forces on the battlefield and confirm deployment.'},
    ready:{title:'Ready to Begin',subtitle:'Review the mission, then begin Turning Point 1.'}
  };
  function activeSetupSteps(){
    const steps=['mission','killzone'];
    if(hasMultiplePlayerTeams())steps.push('team');
    steps.push('playerRoster','options','deploy','ready');
    return steps;
  }
  function currentSetupStepId(){
    const steps=activeSetupSteps();
    state.setupStep=Math.max(0,Math.min(Number(state.setupStep||0),steps.length-1));
    // Share the mission step index so saved setup positions never shift.
    if(!state.setupStep&&state.choosingBattlefield&&canChooseBattlefield())return 'battlefield';
    return steps[state.setupStep];
  }
  function renderSetup(){
    if(!state.gameMode){renderGameModeSelection();return;}
    const steps=activeSetupSteps();
    const stepId=currentSetupStepId();
    if(stepId==='options'&&lastRenderedSetupStepId!=='options')optionalRulesExpanded=false;
    lastRenderedSetupStepId=stepId;
    if(stepId==='playerRoster'){
      if(!canBuildPlayerRoster()){
        if(playerTeamLoadStatus==='loading'){
          const teamStep=steps.indexOf('team');
          app.innerHTML=`<div class="wizard-shell"><div class="progress-head"><div><p class="eyebrow">NEW GAME SETUP</p><h2>Build Player Roster</h2><p>Loading the selected Kill Team before displaying its operatives.</p></div></div><section class="wizard-card setup-true-hex-card" aria-busy="true">${setupHexArt()}${playerTeamLoadingAnnouncement()}${teamStep>=0?'<div class="wizard-actions"><button class="btn ghost" id="playerRosterLoadBack">Back</button></div>':''}</section></div>`;
          $('#playerRosterLoadBack')?.addEventListener('click',()=>{state.setupStep=teamStep;save();render();});
          return;
        }
        const teamStep=steps.indexOf('team');
        if(teamStep<0){
          const failed=playerTeamLoadStatus==='error';
          app.innerHTML=`<div class="wizard-shell"><div class="progress-head"><div><p class="eyebrow">NEW GAME SETUP</p><h2>Build Player Roster</h2><p>Loading the selected Kill Team before displaying its operatives.</p></div></div><section class="wizard-card setup-true-hex-card" aria-busy="${!failed}">${setupHexArt()}${failed?'<p role="alert">Unable to load this Kill Team.</p>':playerTeamLoadingAnnouncement()}${failed?'<div class="wizard-actions"><button class="btn primary" id="retryPlayerTeamLoad" aria-label="Retry selected Kill Team load">Retry Team Load</button></div>':''}</section></div>`;
          $('#retryPlayerTeamLoad')?.addEventListener('click',()=>loadPlayerTeamData(state.playerTeamId).catch(()=>{}));
          return;
        }
        state.setupStep=teamStep;
        save();
        render();
        if(state.playerTeamId&&playerTeamLoadStatus!=='loading')setTimeout(()=>loadPlayerTeamData(state.playerTeamId).catch(()=>{}),0);
        setTimeout(()=>showToast('Wait for the selected Kill Team to finish loading.'),0);
        return;
      }
      autoSelectRequiredPlayerOperatives();
      save();
    }
    if(stepId==='deploy')ensureStartingNpoGeneration();
    if(stepId==='deploy')satisfyEmptyStartingNpoDeployment();
    const details=setupStepDefinitions[stepId];
    const stepCount=steps.length+Number(canChooseBattlefield());
    const stepNumber=state.setupStep+1+Number(canChooseBattlefield()&&stepId!=='mission');
    app.innerHTML=`<div class="wizard-shell"><div class="progress-head"><div><p class="eyebrow">NEW GAME SETUP</p><h2>${details.title}</h2><p>${details.subtitle}</p></div><div class="step-count">${stepNumber} / ${stepCount}</div></div><div class="progress-bar"><span style="width:${stepNumber/stepCount*100}%"></span></div><section class="wizard-card setup-true-hex-card"${stepId==='team'?` aria-busy="${playerTeamLoadStatus==='loading'}"`:''}>${setupHexArt()}${setupContent(stepId)}</section></div>`;
    bindSetup(stepId);
  }
  function renderGameModeSelection(){
    app.innerHTML=`<div class="wizard-shell"><div class="progress-head"><div><p class="eyebrow">NEW GAME SETUP</p><h2>Choose Game Mode</h2><p>Choose who will control the Necrons for this battle.</p></div></div><section class="wizard-card setup-true-hex-card">${setupHexArt()}<div class="team-select-grid game-mode-grid">
      <button type="button" class="team-select-card" data-game-mode="solo" aria-label="Solo: play your Kill Team against Necrons controlled by the Guide"><div class="team-select-card-head"><div><strong>Solo</strong><small>Guide-controlled Necrons</small></div></div><p>Play your Kill Team against Necrons controlled by the Guide.</p></button>
      <button type="button" class="team-select-card" data-game-mode="pvp" aria-label="Player vs. Player: one player controls the selected Kill Team and the second player controls the Necrons"><div class="team-select-card-head"><div><strong>Player vs. Player</strong><small>Two players</small></div></div><p>One player controls the selected Kill Team. The second player controls the Necrons.</p></button>
      </div><div class="wizard-actions"><button class="btn ghost" id="gameModeBack" type="button">Back</button></div></section></div>`;
    $('#gameModeBack').onclick=()=>{state.screen='home';save();render();};
    $$('[data-game-mode]').forEach(button=>button.onclick=()=>{
      if(state.gameMode)return;
      state.gameMode=button.dataset.gameMode;
      save();render();
    });
  }
  function missionSetupChecks(stage){
    const checks=Array.isArray(mission().setupChecks)?mission().setupChecks:[];
    const currentIds=new Set(checks.map(check=>check.id));
    state.setupChecks=Object.fromEntries(Object.entries(state.setupChecks||{}).filter(([id])=>currentIds.has(id)));
    checks.forEach(check=>{if(typeof state.setupChecks[check.id]!=='boolean')state.setupChecks[check.id]=false;});
    return checks.filter(check=>check.stage===stage).map(check=>({...check,label:check.label
      .replace(/the Mission [1-6] map/g,battlefieldLabel(battlefieldNumber()))
      .replace('the two breach points','the breach points')}));
  }
  function clearMissionSetupChecks(stage){
    missionSetupChecks(stage).forEach(check=>{state.setupChecks[check.id]=false;});
  }
  function invalidateStartingNpoSetup(){
    state.roster=[];
    state.startingNpoGeneration=null;
    delete state.setupChecks['starting-npos'];
  }
  function setTombWorldVariant(variantId){
    if(state.screen!=='setup'||!TOMB_WORLD_VARIANTS[variantId]?.available||variantId===state.tombWorldVariant)return false;
    state.tombWorldVariant=variantId;
    invalidateStartingNpoSetup();
    state.variantState={crownworldFirstCrawlerConsumed:false,replacementTransactions:{}};
    state.eventState.available=[...eventDeck,...tombWorldEventDeckAdditions()].map(card=>card.instanceId);
    state.eventState.used=[];
    state.eventState.active=[];
    state.eventState.transactions={};
    state.eventState.rewardsTriggers=[];
    return true;
  }
  function satisfyEmptyStartingNpoDeployment(){
    const generation=state.startingNpoGeneration;
    if(!generation||generation.deployedNpoIds.length)return;
    const deploymentCheck=missionSetupChecks('deploy').find(check=>check.id==='starting-npos');
    if(deploymentCheck&&!state.setupChecks[deploymentCheck.id]){
      state.setupChecks[deploymentCheck.id]=true;
      save();
    }
  }
  function setupChecklistHtml(checks){
    return checks.map(check=>`<label class="check-row"><input type="checkbox" data-check="${escapeHtml(check.id)}" ${state.setupChecks[check.id]?'checked':''}><span><strong>${escapeHtml(presentSideTerminology(check.label))}</strong><small>Confirm this step on the physical board.</small></span></label>`).join('');
  }
  function setupContent(stepId){
    if(stepId==='battlefield')return battlefieldPicker();
    if(stepId==='mission') return `<h3>Which mission are you playing?</h3><p>You can review the objective before committing.</p><div class="mission-list">${missions.map(m=>`<button class="mission-choice ${state.missionId===m.id?'selected':''}" data-mission="${m.id}" aria-pressed="${state.missionId===m.id}"><div class="team-select-card-head"><div><small>${m.number}</small><strong>${m.name}</strong></div>${state.missionId===m.id?'<span>✓</span>':''}</div><span>${escapeHtml(presentSideTerminology(m.brief))}</span></button>`).join('')}</div><div class="wizard-actions"><button class="btn ghost" id="setupHome">Back</button><button class="btn primary" id="setupNext" ${state.missionId?'':'disabled'}>Next</button></div>`;
    if(stepId==='killzone'){
      const m=mission();
      const checks=missionSetupChecks('killzone');
      const allChecked=checks.length>0&&checks.every(check=>state.setupChecks[check.id]);
      return `<h3>${m.name} board setup</h3><p><strong>Objective:</strong> ${escapeHtml(presentSideTerminology(m.objective))}</p>${boardSvg(m.id)}<div class="setup-bulk-row"><button class="btn secondary" id="checkAllSetup" ${allChecked?'disabled':''}>Check All</button></div><div class="checklist">${setupChecklistHtml(checks)}</div><div class="wizard-actions"><button class="btn ghost" id="setupBack">Back</button><button class="btn primary" id="setupNext" ${allChecked?'':'disabled'}>Board Ready</button></div>`;
    }
    if(stepId==='team'){
      const cards=(playerManifest?.teams||[]).map(team=>`<button type="button" class="team-select-card ${state.playerTeamId===team.id?'selected':''}" data-player-team="${escapeHtml(team.id)}"><div class="team-select-card-head"><div><strong>${escapeHtml(team.name)}</strong><small>${escapeHtml(team.faction||'Kill Team')}</small></div>${state.playerTeamId===team.id?'<span>✓</span>':''}</div><p>${escapeHtml(team.description||'')}</p></button>`).join('');
      return `<h3>Which Kill Team are you playing?</h3><p>Your choice determines the operatives available on the next step.</p>${playerTeamLoadingAnnouncement()}<div class="team-select-grid">${cards}</div>${playerTeamLoadPresentation()}<div class="wizard-actions"><button class="btn ghost" id="setupBack">Back</button>${buildPlayerRosterButton('setupNext')}</div>`;
    }
    if(stepId==='playerRoster'){
      const selected=new Set(state.playerRoster||[]);
      const selectedDefs=selectedPlayerOperatives();
      const gravisCount=selectedDefs.filter(o=>o.gravis).length;
      const gunnerCount=selectedDefs.filter(o=>o.role==='Gunner').length;
      const maxGunners=Number(playerTeamData?.selectionRules?.maxGunners??Infinity);
      const maxGravis=Number(playerTeamData?.selectionRules?.maxGravis||1);
      const requiredLeaderId=playerTeamData?.selectionRules?.leader?.operativeId||'';
      const leaderSelected=!requiredLeaderId||selected.has(requiredLeaderId);
      const requiredLeaderCategory=(playerTeamData?.rosterCategories||[]).find(category=>category.id==='leader'&&Number(category.requiredCount||0)>0);
      const requiredLeaderCount=requiredLeaderId?Number(playerTeamData?.selectionRules?.leader?.count||1):Number(requiredLeaderCategory?.requiredCount||0);
      const selectedLeaderCount=requiredLeaderId
        ? (leaderSelected?1:0)
        : (playerTeamData?.operatives||[]).filter(operative=>operative.category==='leader'&&selected.has(operative.id)).length;
      const requiredLeaderSelected=requiredLeaderId
        ? leaderSelected
        : selectedLeaderCount>=requiredLeaderCount;
      const hasGravis=(playerTeamData?.operatives||[]).some(o=>o.gravis);
      const {minRoster,maxRoster}=playerRosterLimits();
      const categoryMetadata=new Map((playerTeamData?.rosterCategories||[]).map(category=>[category.id,category]));
      const categories=[];
      (playerTeamData?.operatives||[]).forEach(operative=>{
        const categoryId=operative.category;
        let category=categories.find(entry=>entry.id===categoryId);
        if(!category){
          const metadata=categoryMetadata.get(categoryId)||{};
          category={
            id:categoryId,
            label:metadata.label||categoryId,
            order:Number(metadata.order??categories.length),
            requiredCount:metadata.requiredCount,
            maxCount:metadata.maxCount,
            operatives:[]
          };
          categories.push(category);
        }
        category.operatives.push(operative);
      });
      categories.sort((a,b)=>a.label.localeCompare(b.label));
      if(expandedRosterCategories===null)expandedRosterCategories=new Set();
      const sections=categories.map((category,index)=>{
        const categorySelected=category.operatives.filter(operative=>selected.has(operative.id)).length;
        const expanded=expandedRosterCategories.has(category.id);
        const panelId=`roster-category-${index}`;
        const cards=category.operatives.map(o=>{
          const chosen=selected.has(o.id);
          const rosterBlocked=!chosen&&selected.size>=maxRoster;
          const gravisBlocked=!chosen&&o.gravis&&gravisCount>=maxGravis;
          const gunnerBlocked=!chosen&&o.role==='Gunner'&&gunnerCount>=maxGunners;
          const categoryMaximum=Number(categoryMetadata.get(o.category)?.maxCount??Infinity);
          const categoryBlocked=!chosen&&Number.isFinite(categoryMaximum)&&categorySelected>=categoryMaximum;
          const selectionGroupMaximum=Number(playerTeamData?.selectionRules?.selectionGroupMax??Infinity);
          const selectionGroupBlocked=!chosen&&o.selectionGroup&&Number.isFinite(selectionGroupMaximum)&&selectedDefs.filter(candidate=>candidate.selectionGroup===o.selectionGroup).length>=selectionGroupMaximum;
          return `<button type="button" class="player-roster-card ${chosen?'selected':''}" data-select-player="${o.id}" ${rosterBlocked||gravisBlocked||gunnerBlocked||categoryBlocked||selectionGroupBlocked?'disabled':''}><div class="player-roster-card-head"><div><strong>${escapeHtml(chosen?playerName(o.id):o.name)}</strong><small>${escapeHtml(o.role)}${o.gravis?' · GRAVIS':''}</small></div><span>${chosen?'✓':'+'}</span></div><div class="operative-stat-line"><span><small>APL</small><b>${o.apl}</b></span><span><small>MOVE</small><b>${o.move}"</b></span><span><small>SAVE</small><b>${o.save}+</b></span><span><small>WOUNDS</small><b>${o.wounds}</b></span></div></button>`;
        }).join('');
        const constraints=rosterCategoryRequirementText(category);
        const accessibleConstraints=rosterCategoryRequirementText(category,true);
        const categoryStatus=`${categorySelected} selected${constraints.length?` · ${constraints.join(' · ')}`:''}`;
        const accessibleStatus=`${categorySelected} selected${accessibleConstraints.length?`, ${accessibleConstraints.join(', ')}`:''}`;
        return `<section class="roster-category"><button type="button" class="roster-category-heading" data-roster-category-toggle="${escapeHtml(category.id)}" aria-expanded="${expanded}" aria-controls="${panelId}" aria-label="${escapeHtml(`${category.label}, ${accessibleStatus}`)}"><span class="roster-category-title"><span class="roster-category-indicator" aria-hidden="true">›</span>${escapeHtml(category.label)}</span><span class="roster-category-status" aria-hidden="true">${escapeHtml(categoryStatus)}</span></button><div class="player-roster-grid roster-category-content" id="${panelId}" ${expanded?'':'hidden'}>${cards}</div></section>`;
      }).join('');
      const selectionPrompt=minRoster===maxRoster?`Select exactly ${maxRoster} operatives.`:`Select between ${minRoster} and ${maxRoster} operatives.`;
      const validation=playerRosterValidation([...selected]);
      const valid=validation.valid&&requiredLeaderSelected&&(!hasGravis||(gravisCount>=1&&gravisCount<=maxGravis));
      const rosterCount=minRoster===maxRoster?`${selected.size} of ${maxRoster} operatives`:`${selected.size} of ${maxRoster} operatives (minimum ${minRoster})`;
      return `<h3>Choose your ${escapeHtml(playerTeamData?.teamName||playerTeamEntry()?.name||'Kill Team')} roster</h3><p>${selectionPrompt}</p><div class="setup-bulk-row"><button class="btn secondary" id="randomPlayerTeam">Random Team</button></div><div class="roster-categories">${sections}</div><section class="summary-box selected-roster-summary" aria-label="Selected roster"><div class="selected-roster-heading"><strong>Selected roster</strong><span class="selected-roster-readiness${valid?' ready':''}">${valid?'✓ Ready':'Incomplete'}</span></div><p><strong>Roster Status:</strong> ${rosterCount}</p><div>${selectedDefs.length?inlineOperativeList(selectedDefs.map(o=>escapeHtml(playerName(o.id)))):'No operatives selected.'}</div></section><div class="wizard-actions"><button class="btn ghost" id="setupBack">Back</button><button class="btn primary" id="setupNext" ${valid?'':'disabled'}>Roster Ready</button></div>`;
    }
    if(stepId==='options'){
      const variantOptions=Object.values(TOMB_WORLD_VARIANTS).filter(variant=>variant.available).map(variant=>`<label class="variant-card"><input type="radio" name="tombWorldVariant" value="${escapeHtml(variant.id)}" aria-describedby="variant-${escapeHtml(variant.id)}-description" ${state.tombWorldVariant===variant.id?'checked':''}><span><strong>${escapeHtml(variant.name)}</strong>${variant.id==='standard'?'':`<span class="rule-classification official">Official Expansion - White Dwarf 517</span>`}<small id="variant-${escapeHtml(variant.id)}-description">${escapeHtml(variant.summary)}</small></span></label>`).join('');
      const deadlyOption=isPvpMode()?''
        : `<label class="check-row deadly-encounters-option"><input id="deadlyEncountersEnabled" type="checkbox" aria-label="Enable Deadly Encounters: Tomb Worlds official expansion" ${state.deadlyEncountersEnabled?'checked':''}><span><strong>Deadly Encounters: Tomb Worlds</strong><span class="rule-classification official">Official Expansion - White Dwarf 521</span><small>Official expansion. Reveal persistent Room and Objective Features using the official D33 tables when Player operatives explore the tomb. PvE Player actions reveal features; NPOs never reveal them, but revealed features can affect NPOs. This independent expansion increases battlefield complexity and danger.</small></span></label>`;
      const cameraOption=isPvpMode()?'':`<label class="check-row camera-option"><input id="setupCameraEnabled" type="checkbox" ${cameraEnabled?'checked':''}><span><strong>Use Battlefield Camera</strong><small>Overhead camera tracking and automatic battle recap recording. Your preference is saved on this device.</small></span></label>`;
      const optionalRuleCount=Number(state.restlessTombEnabled)+Number(!isPvpMode()&&state.deadlyEncountersEnabled);
      const selectedCount=optionalRuleCount?`<span class="optional-rules-count">${optionalRuleCount} selected</span>`:'';
      return `<h3>Choose optional game content</h3><p>Choose one variant for this battle. The starting Necron roster is generated after this step.</p>${difficultySelector()}<fieldset class="variant-selector"><legend>Tomb World Variant</legend><div class="variant-card-grid">${variantOptions}</div></fieldset><details class="other-optional-rules" ${optionalRulesExpanded?'open':''}><summary><span>Other Optional Rules${selectedCount}</span><span class="optional-rules-chevron" aria-hidden="true"></span></summary><div class="checklist optional-rules"><label class="check-row restless-tomb-option"><input id="restlessTombEnabled" type="checkbox" aria-label="Enable Restless Tomb official expansion" ${state.restlessTombEnabled?'checked':''}><span><strong>Restless Tomb</strong><span class="rule-classification official">Official Expansion - White Dwarf 521</span><small>Beginning with Turning Point 2, resolve at least one Tomb World event during each Strategy Phase, regardless of Threat Grade. Turning Point 1 is unaffected, and standard event rules may require additional events at higher Threat. This optional official expansion increases activity and difficulty.</small></span></label>${deadlyOption}</div></details>${cameraOption}<div class="wizard-actions"><button class="btn ghost" id="setupBack">Back</button><button class="btn primary" id="setupNext">Continue</button></div>`;
    }
    if(stepId==='deploy'){
      const generation=state.startingNpoGeneration;
      const hasStartingNpos=generation.deployedNpoIds.length>0;
      const dice=generation.dice.map(value=>dieHtml({value,kind:'hit'})).join('');
      const missionRoll=hasStartingNpos
        ? `<div class="starting-npo-event" id="startingNpoEvent" role="status" aria-live="polite"><small>GUIDE-AUTOMATED MISSION ROLL</small><div class="dice-row ${generation.animationShown?'settled':'animated-roll'}" id="startingNpoDice">${generation.animationShown?dice:generation.dice.map(()=>rollingDieHtml()).join('')}</div><div class="starting-npo-result" id="startingNpoResult" ${generation.animationShown?'':'hidden'}><strong>${generation.missionRoll} Starting ${escapeHtml(opponentPluralLabel())}</strong><span>${generation.calculation}</span></div></div>`
        : `<div class="no-npo-message" role="status"><small>STARTING ${escapeHtml(opponentPluralLabel().toUpperCase())}</small><strong>None</strong><span>This mission begins with no ${escapeHtml(opponentPluralLabel())} deployed. Enemy operatives will enter play later according to the mission rules.</span></div>`;
      const placementChecks=missionSetupChecks('deploy');
      const deploymentCheck=placementChecks.find(check=>check.id==='starting-npos');
      const otherPlacementChecks=placementChecks.filter(check=>check.id!=='starting-npos');
      const deploymentInstruction=reconTrackingEnabled()?`Set aside the ${generation.deployedNpoIds.length} starting ${opponentPluralLabel()} for camera placement after terrain alignment.`:`Deploy the ${generation.deployedNpoIds.length} selected starting ${opponentPluralLabel()}.`;
      const deployedNpoRoster=inlineOperativeList(sortedNposForDisplay(generation.deployedNpoIds.map(id=>state.roster.find(npo=>npo.id===id)).filter(Boolean)).map(npo=>escapeHtml(npoName(npo))));
      const playerRoster=inlineOperativeList((state.playerRoster||[]).map(id=>escapeHtml(playerName(id))));
      const playerRosterHtml=playerRoster?`<span class="deployment-roster">${playerRoster}</span>`:'';
      const rerollControl=hasStartingNpos
        ? '<div class="setup-roster-reroll"><button type="button" class="setup-roster-reroll-button" id="rerollStartingNpoRoster" aria-label="Re-roll Necron roster and starting deployment" title="Generate another Necron roster and starting deployment roll">&#8635; Re-roll roster</button></div>'
        : '';
      const deploymentDetails=presentSideTerminology(mission().startingNpos?.deployment||'Use the mission deployment rules.');
      const allNposPlaced=startingNpoDeploymentComplete(generation);
      const npoDeploymentSatisfied=!hasStartingNpos||allNposPlaced;
      const deploymentRow=hasStartingNpos&&deploymentCheck?`<label class="check-row deployment-check"><input id="npoDeployed" type="checkbox" data-check="${escapeHtml(deploymentCheck.id)}" ${state.setupChecks[deploymentCheck.id]&&allNposPlaced?'checked':''}><span><strong>${deploymentInstruction}</strong><span class="deployment-roster">${deployedNpoRoster}</span><small>${escapeHtml(deploymentDetails)}</small></span></label>`:'';
      const requiredPlacementChecks=hasStartingNpos?placementChecks:otherPlacementChecks;
      const allPlacementChecked=requiredPlacementChecks.every(check=>state.setupChecks[check.id]);
      const {minRoster,maxRoster}=playerRosterLimits();
      const playerValid=playerRosterValidation().valid;
      return `<h3>Deploy Kill Teams</h3><p>The Guide automatically generated the starting ${escapeHtml(opponentSingularLabel())} roster. ${reconTrackingEnabled()&&hasStartingNpos?'Deploy your operatives first. Leave the NPOs off the board until the camera shows their positions.':`Place that roster and the selected ${escapeHtml(playerSideLabel())} roster, then confirm every mission deployment requirement.`}</p>${missionRoll}${rerollControl}${hasStartingNpos?`<div class="setup-bulk-row"><button class="btn secondary" id="checkAllDeployment" ${playerValid&&state.playerDeployed&&npoDeploymentSatisfied&&allPlacementChecked?'disabled':''}>Check All</button></div>`:''}<div class="checklist deployment-checklist">${deploymentRow}${setupChecklistHtml(otherPlacementChecks)}<label class="check-row deployment-check"><input id="playerDeployed" type="checkbox" ${state.playerDeployed?'checked':''} ${playerValid?'':'disabled'}><span><strong>Deploy ${escapeHtml(playerTeamData?.teamName||playerTeamEntry()?.name||(isPvpMode()?'Kill Team':'Player'))} Kill Team</strong>${playerRosterHtml}<small>All selected ${escapeHtml(playerSideLabel())} operatives are on the battlefield.</small></span></label></div>${factionGuidanceHtml()}<div class="wizard-actions"><button class="btn ghost" id="setupBack">Back</button><button class="btn primary" id="setupNext" ${playerValid&&state.playerDeployed&&npoDeploymentSatisfied&&allPlacementChecked?'':'disabled'}>Deployment Complete</button></div>`;
    }
    const m=mission();
    const rules=(m.rules||[]).map(rule=>`<div class="mission-rule"><strong>${escapeHtml(presentSideTerminology(rule.name||'Special Rule'))}</strong>${rule.timing?`<small>${escapeHtml(presentSideTerminology(rule.timing))}</small>`:''}<p>${escapeHtml(presentSideTerminology(rule.summary||''))}</p></div>`).join('');
    const deadlyBriefing=isPvpMode()?'':`<section class="mission-rule" aria-labelledby="briefing-deadly-encounters-title"><strong id="briefing-deadly-encounters-title">Deadly Encounters</strong><small>Official Expansion<br>White Dwarf 521</small><p>${state.deadlyEncountersEnabled?'Enabled':'Disabled'}</p></section>`;
    const selectedVariant=currentTombWorldVariant();
    const variantBriefing=selectedVariant.briefing===selectedVariant.name?'':`<p>${escapeHtml(selectedVariant.briefing)}</p>`;
    const variantSource=selectedVariant.id==='standard'?'<small>Tomb World Variant</small>':'<small>Tomb World Variant<br>Tombs Beyond Counting · Official Expansion<br>White Dwarf 517</small>';
    return `<h3>Mission Briefing</h3><div class="mission-briefing"><div class="mission-briefing-section mission-heading"><span>Mission</span><strong>${escapeHtml(m.number)} · ${escapeHtml(m.name)}</strong></div><div class="mission-briefing-section"><h4>Objective</h4><p>${escapeHtml(presentSideTerminology(m.objective))}</p></div><div class="mission-briefing-section"><h4>Special Rules</h4>${rules||`<p>${escapeHtml(presentSideTerminology(missionSpecial()))}</p>`}</div><div class="mission-briefing-section optional-rules-summary"><h4>Optional Rules &amp; Expansions</h4>${difficultySummary()}<section class="mission-rule" aria-labelledby="briefing-variant-title"><strong id="briefing-variant-title">${escapeHtml(selectedVariant.name)}</strong>${variantSource}${variantBriefing}</section><section class="mission-rule" aria-labelledby="briefing-restless-tomb-title"><strong id="briefing-restless-tomb-title">Restless Tomb</strong><small>Official Expansion - White Dwarf 521</small><p>${state.restlessTombEnabled?'On':'Off'}</p></section>${deadlyBriefing}<small class="optional-rules-instruction">Go Back to Optional Rules &amp; Expansions to change these settings before beginning the battle.</small></div></div><div class="wizard-actions"><button class="btn ghost" id="setupBack">Back</button><button class="btn primary" id="beginGame">Begin Turning Point 1</button></div>`;
  }

  function advanceSetupStep(stepId){
    if(setupNavigationInProgress)return;
    if(currentSetupStepId()!==stepId)return;
    if(stepId==='team'&&!canBuildPlayerRoster()){showToast('Wait for the selected Kill Team to finish loading.');return;}
    setupNavigationInProgress=true;
    if(stepId==='mission'&&!canChooseBattlefield()&&state.battlefieldNumber){
      chooseBattlefield(mission().number);
      state.battlefieldNumber=null;
    }
    if(stepId==='mission'&&canChooseBattlefield()){
      state.choosingBattlefield=true;
      save();render();setupNavigationInProgress=false;return;
    }
    if(stepId==='battlefield'){
      state.battlefieldNumber=battlefieldNumber();
      state.choosingBattlefield=false;
    }
    if(stepId==='playerRoster')assignPlayerDisplayNumbers();
    if(stepId==='killzone')clearPendingBoardSetupMissionIntro();
    const steps=activeSetupSteps();state.setupStep=Math.min(steps.length-1,state.setupStep+1);save();render();
    if(stepId==='mission'||stepId==='battlefield')enterBoardSetup();
    setupNavigationInProgress=false;
  }

  function bindSetup(stepId){
    if(stepId==='battlefield'){
      const buttons=$$('[data-battlefield]');
      const selectMap=button=>{
        const number=button.dataset.battlefield;
        chooseBattlefield(number);
        // Keep the grid mounted so a first tap cannot collapse unloaded rows.
        for(const tile of buttons)tile.setAttribute('aria-pressed',String(tile===button));
        const expand=$('#previewMap');
        expand.setAttribute('aria-label','Expand '+battlefieldLabel(number));
        button.after(expand);
        $('#setupNext').textContent='Use '+battlefieldLabel(number);
      };
      for(const button of buttons)button.onclick=()=>selectMap(button);
      $('#randomMap').onclick=()=>{
        const button=buttons[Math.floor(Math.random()*buttons.length)];
        selectMap(button);
        const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        button.scrollIntoView({block:'center',inline:'nearest',behavior:reduced?'instant':'smooth'});
      };
      $('#previewMap').onclick=()=>{
        // Keep the full-screen layer outside the scrolling setup card on iOS.
        const preview=document.createElement('dialog');
        const selected=battlefieldNumber();
        preview.className='battlefield-preview';
        preview.setAttribute('aria-label',battlefieldLabel(selected)+' preview');
        preview.innerHTML=`<button type="button" class="btn ghost" autofocus>Close</button>${battlefieldImage(selected)}`;
        preview.querySelector('button').onclick=()=>preview.close();
        preview.onclose=()=>preview.remove();
        document.body.append(preview);
        preview.showModal();
      };
    }
    $$('.mission-choice').forEach(button=>button.onclick=()=>{
      const missionId=button.dataset.mission;
      if(state.missionId!==missionId||!canChooseBattlefield()){
        state.battlefieldNumber=null;
        state.reconTerrain=null;
      }
      state.missionId=missionId;
      state.missionState=freshMissionState(mission());
      state.missionRuntime=null;
      state.tracker=0;
      state.setupChecks={};
      state.roster=[];
      state.startingNpoGeneration=null;
      save();

      const narrationUnlock=TombWorldNarration.isPlaybackEnabled()
        ? TombWorldNarration.activateFromGesture()
        : Promise.resolve(false);
      reconcileAmbientActiveState();
      const ambientPlayback=shouldAmbientBeActive()
        ? TombWorldAmbient.playFromGesture()
        : Promise.resolve(false);

      render();
      void Promise.allSettled([narrationUnlock,ambientPlayback]);
      setTimeout(()=>loadObjectiveMission(missionId).then(()=>{
        if(state.missionId===missionId)save();
      }),0);
    });
    $('#setupHome')?.addEventListener('click',()=>{state.gameMode=null;save();render();});
    $('#setupBack')?.addEventListener('click',()=>{
      state.choosingBattlefield=stepId==='killzone'&&canChooseBattlefield();
      if(stepId==='killzone'){clearPendingBoardSetupMissionIntro();TombWorldNarration.stop();}state.setupStep=Math.max(0,state.setupStep-1);save();render();});
    $('#setupNext')?.addEventListener('click',()=>advanceSetupStep(stepId));
    $$('[data-player-team]').forEach(button=>button.onclick=()=>selectPlayerTeam(button.dataset.playerTeam));
    $$('[data-check]').filter(c=>c.id!=='npoDeployed').forEach(c=>c.onchange=()=>{state.setupChecks[c.dataset.check]=c.checked;save();render();});
    $('#checkAllSetup')?.addEventListener('click',()=>{missionSetupChecks('killzone').forEach(check=>{state.setupChecks[check.id]=true;});save();render();});
    $('#randomPlayerTeam')?.addEventListener('click',()=>{randomPlayerRoster();save();render();});
    if(stepId==='deploy')runStartingNpoGeneration();
    $('#rerollStartingNpoRoster')?.addEventListener('click',rerollStartingNpoRoster);
    $('#npoDeployed')?.addEventListener('change',e=>{
      setStartingNposDeployed(e.target.checked);
      save();render();
    });
    $('#checkAllDeployment')?.addEventListener('click',()=>{
      missionSetupChecks('deploy').filter(check=>check.id!=='starting-npos').forEach(check=>{state.setupChecks[check.id]=true;});
      setStartingNposDeployed(true);
      if(playerRosterValidation().valid)state.playerDeployed=true;
      save();render();
    });
    $$('[data-roster-category-toggle]').forEach(button=>button.addEventListener('click',()=>{
      const expanded=button.getAttribute('aria-expanded')==='true';
      if(expanded)expandedRosterCategories.delete(button.dataset.rosterCategoryToggle);
      else expandedRosterCategories.add(button.dataset.rosterCategoryToggle);
      button.setAttribute('aria-expanded',String(!expanded));
      const content=document.getElementById(button.getAttribute('aria-controls'));
      if(content)content.hidden=expanded;
    }));
    $$('[data-select-player]').forEach(button=>button.addEventListener('click',()=>{
      const id=button.dataset.selectPlayer;
      const selected=new Set(state.playerRoster||[]);
      if(selected.has(id))selected.delete(id);
      else if(selected.size<playerRosterLimits().maxRoster){
        const candidate=playerDefinition(id);
        if(candidate?.gravis&&selectedPlayerOperatives().some(o=>o.gravis)){showToast('This Kill Team can include only one Gravis operative.');return;}
        const maxGunners=Number(playerTeamData?.selectionRules?.maxGunners??Infinity);
        if(candidate?.role==='Gunner'&&selectedPlayerOperatives().filter(o=>o.role==='Gunner').length>=maxGunners){showToast(`This Kill Team can include only ${maxGunners} Gunners.`);return;}
        const selectionGroupMaximum=Number(playerTeamData?.selectionRules?.selectionGroupMax??Infinity);
        if(candidate?.selectionGroup&&Number.isFinite(selectionGroupMaximum)&&selectedPlayerOperatives().filter(o=>o.selectionGroup===candidate.selectionGroup).length>=selectionGroupMaximum){showToast('Choose only one loadout for each operative.');return;}
        selected.add(id);
      }
      applyPlayerRoster(selected);
      save();render();
    }));
    $('#playerDeployed')?.addEventListener('change',e=>{state.playerDeployed=e.target.checked;save();render();});
    $('#setupCameraEnabled')?.addEventListener('change',e=>setCameraEnabled(e.target.checked));
    $('.other-optional-rules')?.addEventListener('toggle',e=>{optionalRulesExpanded=e.target.open;});
    $('#battleDifficulty')?.addEventListener('change',e=>{
      if(!difficultyEnabled()||state.difficulty===e.target.value)return;
      state.difficulty=e.target.value;
      invalidateStartingNpoSetup();
      state.variantState={crownworldFirstCrawlerConsumed:false,replacementTransactions:{}};
      save();render();
    });
    $('#restlessTombEnabled')?.addEventListener('change',e=>{state.restlessTombEnabled=e.target.checked;save();render();});
    $('#deadlyEncountersEnabled')?.addEventListener('change',e=>{if(isPvpMode())return;state.deadlyEncountersEnabled=e.target.checked;save();render();});
    $$('input[name="tombWorldVariant"]').forEach(input=>input.addEventListener('change',e=>{if(e.target.checked&&setTombWorldVariant(e.target.value)){save();render();}}));
    $('#beginGame')?.addEventListener('click',async()=>{
      state.screen='game';state.tab='play';state.turningPoint=0;state.phase='between';state.nextSide='player';state.playerCount=(state.playerRoster||[]).length;state.playerReady=state.playerCount;
      if(!backgroundManifest.length)await loadBackgroundManifest();
      ensureGameBackgroundSelection();
      objectiveEngine?.refreshMissionContext(missionLifecycleContext());
      if(!state.playerWounds||Object.keys(state.playerWounds).length===0)initializePlayerWounds();
      state.roster.forEach(n=>n.ready=false);log(`Mission started: ${mission().name}.`);if(deadlyEncountersActive())log('Deadly Encounters: Tomb Worlds enabled (official PvE expansion, White Dwarf 521).');startTurningPoint();
    });
  }

  function runStartingNpoGeneration(){
    if(typeof startingNpoTimer==='function')startingNpoTimer();
    else clearTimeout(startingNpoTimer);
    startingNpoTimer=null;
    const event=$('#startingNpoEvent'),generation=state.startingNpoGeneration;
    if(!event||!generation)return;
    const showResult=()=>{
      const result=$('#startingNpoResult');
      if(!result)return;
      result.hidden=false;
    };
    if(generation.animationShown)return;
    generation.animationShown=true;
    save();
    startingNpoTimer=settleAnimatedDice([{
      row:$('#startingNpoDice'),
      dice:generation.dice.map(value=>({value,kind:'hit'}))
    }],()=>{
      startingNpoTimer=null;
      showResult();
    });
  }

  function renderGame(){
    if(state.gameEnd){
      const victory=state.gameEnd==='victory';
      const resultLabel=victory?'Victory':'Defeat';
      const resultClass=victory?'victory':'defeat';
      app.innerHTML=`<section class="hero-card mission-outcome"><p class="eyebrow">BATTLE COMPLETE</p><img class="game-end-image" src="Assets/Images/${resultClass}.png" alt=""><h2>Battle Complete</h2><h3 class="battle-result battle-result--${resultClass}">MISSION ${resultLabel.toUpperCase()}</h3><p>${escapeHtml(missionOutcomeExplanation(state.gameEnd))}</p>${missionProgressHtml(true)}<div class="button-row"><button class="btn secondary" id="reviewCompletedMission">Review Mission</button>${state.recapId?'<button class="btn secondary" id="battleRecap">Battle Recap</button>':''}<button class="btn primary" id="gameEndNewGame">Start New Game</button></div></section>`;
      $('#reviewCompletedMission').onclick=()=>showModal(`${mission().number} · ${mission().name}`,`<p><strong>Objective:</strong> ${escapeHtml(mission().objective)}</p><p><strong>Outcome:</strong> ${escapeHtml(missionOutcomeExplanation(state.gameEnd))}</p><div class="wizard-actions"><button class="btn primary" data-close>Done</button></div>`);
      $('#battleRecap')?.addEventListener('click',()=>showBattleRecap());
      $('#gameEndNewGame').onclick=confirmNewGame;
      requestAnimationFrame(()=>{resetOutcomeScroll();$('#reviewCompletedMission')?.focus({preventScroll:true});});
      return;
    }
    if(state.tab==='play') renderPlay();
    else if(state.tab==='mission'){renderMission();bindMissionProgressControls();}
    else if(state.tab==='roster') renderRoster();
    else if(state.tab==='player-roster') renderPlayerRoster();
    else if(state.tab==='journal') renderJournal();
    else renderHelp();

    if(state.tab!=='play'){
      app.insertAdjacentHTML('afterbegin',`<div class="reference-return"><button class="btn primary" id="returnToGuide">Return to Guided Play</button><small>Reference screens do not change the current Turning Point or activation state.</small></div>`);
      $('#returnToGuide').onclick=()=>{state.tab='play';save();render();};
    }
  }

  function missionHudHtml(){
    const model=objectiveEngine?.getMissionHudModel();
    const visible=model?.visible!==false;
    if(!visible)return '';
    const label=model?.label||'MISSION';
    const transponder=missionEngine()?.type==='transponder'?state.missionState:null;
    const escapeObjectiveMet=missionEngine()?.type==='escape'&&model?.completed&&!state.completed;
    const objectiveValue=model?(model.completed?'COMPLETE':`${model.value} / ${model.target}`):'DETAILS';
    const value=transponder?(transponder.transponderFound?'TRANSPONDER FOUND':`SEARCH ${transponder.searchSitesResolved||0}/3`):(escapeObjectiveMet?'OBJECTIVE MET':objectiveValue);
    const completeMark=model?.completed?'<span class="mission-complete-mark" aria-hidden="true">✓ </span>':'';
    const status=transponder?transponder.transponderFound?`transponder found, ${transponder.carrierId?`carried by ${playerName(transponder.carrierId)}`:'on battlefield with no carrier'}`:`${transponder.searchSitesResolved||0} of 3 search sites resolved`:escapeObjectiveMet?`${model.value} of ${model.target}, objective met, battle continues`:model?`${model.value} of ${model.target}${model.completed?', objective complete':''}`:'details';
    const name=model?.name||mission()?.name||'selected mission';
    return `<button class="hud-cell mission-hud" id="missionHud" type="button" aria-label="Mission Details, ${escapeHtml(name)}, ${escapeHtml(status)}"><small>${escapeHtml(label)}</small><strong>${completeMark}${escapeHtml(value)}</strong></button>`;
  }

  function hud(){return `<div class="hud"><div class="hud-cell"><small>Turning<span class="portrait-break"><br></span> Point</small><strong>${state.turningPoint||'Setup'}</strong></div><button class="hud-cell hud-threat" id="threatHudToggle" type="button" aria-expanded="${threatAdjustOpen}" aria-controls="threatAdjuster"><small>Threat<span class="portrait-break"><br></span> Level</small><strong>${state.threat}</strong></button><div class="hud-cell"><small>Grade<span class="portrait-break"><br></span> Level</small><strong>${threatGrade()}</strong></div><div class="hud-cell"><small>${escapeHtml(playerSideLabel())}<span class="portrait-break"><br></span> Ready</small><strong>${state.playerReady}</strong></div><div class="hud-cell"><small>${escapeHtml(opponentSingularLabel())}<span class="portrait-break"><br></span> Ready</small><strong>${readyNpos().length}</strong></div>${missionHudHtml()}</div><div class="threat-strip ${threatAdjustOpen?'':'hidden'}" id="threatAdjuster"><div><strong>THREAT LEVEL: ${threatLabel()}</strong><small>${threatGrade()===3?'Maximum Grade':`Next Grade at Threat Level ${nextGradeThreat()}`}</small></div><div class="threat-meter"><span style="width:${(state.threat/15)*100}%"></span></div><button class="mini-btn" id="threatDown" aria-label="Decrease Threat">−</button><button class="mini-btn" id="threatUp" aria-label="Increase Threat">+</button></div>`;}

  const missionProgressRenderers = {
    escape:(engine,progress,{readOnly=false}={})=>{
      const escaped=new Set(progress.escapedIds);
      const missionProgress=escapeMissionProgress(progress);
      const rows=(state.playerRoster||[]).map(id=>{const incapacitated=state.playerCasualtyIds.includes(id), operativeState=playerOperativeState(id), escapedHere=escaped.has(id)&&operativeState.offBoardReason==='escaped', unavailable=operativeState.inPlay===false&&!escapedHere;return `<div class="mission-objective-row"><span><strong>${escapeHtml(playerName(id))}</strong><small>${escapedHere?'Escaped · Off Board':unavailable?`Off Board${operativeState.offBoardReason?` · ${escapeHtml(operativeState.offBoardReason)}`:''}`:incapacitated?'Eliminated':'Still in the killzone'}</small></span>${readOnly||incapacitated||unavailable?'':`<button class="btn compact ${escapedHere?'secondary':'ghost'}" data-mission-escaped="${escapeHtml(id)}">${escapedHere?'Undo Escape':'Confirm Escape'}</button>`}</div>`;}).join('');
      const migrationWarning=progress.legacyEscapedCount&&!escaped.size?`<div class="summary-box"><strong>Legacy escape progress needs confirmation.</strong><br>This save recorded ${progress.legacyEscapedCount} escaped operative${progress.legacyEscapedCount===1?'':'s'} without names. No identity was guessed; confirm a named operative to replace the aggregate progress safely.</div>`:'';
      return `${migrationWarning}<p><strong>Escape Requirement: ${Math.min(missionProgress.escapedCount,missionProgress.escapeRequirement)} / ${missionProgress.escapeRequirement}</strong><br>Total Escaped: ${missionProgress.escapedCount} / ${missionProgress.total}<br>Operatives Remaining: ${missionProgress.remaining}</p><div class="mission-objective-list">${rows}</div>`;
    },
    sabotage:(engine,progress,{readOnly=false}={})=>{
      const completed=new Set(progress.completedFeatureIds);
      const model=objectiveEngine?.getMissionHudModel();
      const featureCard=feature=>{
        const labelParts=feature.label.match(/^(.*\S)\s+(\d+)$/);
        const featureLabel=labelParts?.[1]||feature.label;
        const featureNumber=labelParts?.[2]||'';
        const label=`${featureLabel}${featureNumber?` ${featureNumber}`:''}`;
        const openedBy=progress.featureOpenDetails?.[feature.id]?.openedBy;
        const status=completed.has(feature.id)?`Opened by ${openedBy==='operate-hatch'?'Operate Hatch':'Breach'}`:'Not opened';
        return `<span class="mission-feature-card__text"><span class="mission-feature-card__label">${escapeHtml(label)}</span><span class="mission-feature-card__status">${escapeHtml(status)}</span></span>`;
      };
      return `<p>${model?.value??completed.size} of ${model?.target??engine.required} required features have been permanently opened by Breach.</p><div class="mission-objective-grid">${engine.features.map(feature=>readOnly?`<div class="mission-objective-check">${featureCard(feature)}</div>`:`<label class="mission-objective-check"><input type="checkbox" data-mission-feature="${feature.id}" ${completed.has(feature.id)?'checked':''} ${missionOperationResolving?'disabled':''}>${featureCard(feature)}</label>`).join('')}</div>`;
    },
    transponder:(engine,progress,{readOnly=false}={})=>{
      const sites=engine.sites.map(site=>{const result=progress.sites[site.id]||'available';const status={available:'Available',cleared:'Cleared',transponder:'Transponder',removed:'Removed / resolved'}[result]||'Available';return `<div class="mission-objective-row"><span><strong>${escapeHtml(site.label)}</strong><small>${status}</small></span></div>`;}).join('');
      if(!progress.transponderFound)return `<p><strong>Status: SEARCHING</strong></p><p>Find the transponder and escape through Player A's killzone edge.</p><div class="mission-objective-list">${sites}</div><div class="summary-box"><strong>Search Sites Resolved: ${progress.searchSitesResolved||0} / 3</strong></div>`;
      const carrier=progress.carrierId?playerName(progress.carrierId):'On battlefield / no carrier';
      const controls=readOnly?'':`<div class="wizard-actions"><button class="btn primary" id="transponderEscape" ${progress.carrierId&&isPlayerOperativeInPlay(progress.carrierId)&&!state.playerCasualtyIds.includes(progress.carrierId)&&!progress.escaped?'':'disabled'}>Confirm Escape</button></div>`;
      return `<p><strong>Status: EXTRACTION</strong></p><p>Escape through Player A's killzone edge while carrying the transponder.</p><div class="mission-objective-list">${sites}</div><div class="summary-box"><strong>Transponder:</strong> Found<br><strong>Location:</strong> ${escapeHtml(engine.sites.find(site=>site.id===progress.transponderMarkerId)?.label||'Objective marker')}<br><strong>Carrier:</strong> ${escapeHtml(carrier)}${progress.escaped?' · Escaped':''}</div>${controls}`;
    },
    destruction:(engine,progress,{readOnly=false}={})=>{
      if(!objectiveEngine)return '<p class="muted">Mission automation is unavailable.</p>';
      const model=objectiveEngine.getMissionHudModel();
      const objective=objectiveDefinition.objectives.find(item=>item.id===model.objectiveId);
      const finalState=`<div class="summary-box"><strong>${model.completed?'✓ COMPLETE':'FINAL PROGRESS'}</strong><br>${model.value} / ${model.target} ${escapeHtml(objective.label)}</div>`;
      return `<p><strong>${model.value} / ${model.target} ${escapeHtml(objective.label)}</strong></p>${readOnly?finalState:'<p>Player operatives can perform Breach Sarcophagus during their activations while within the sarcophagus’s control range.</p>'}`;
    },
    scout:(engine,progress,{readOnly=false}={})=>{
      const scouted=new Set(progress.scoutedRoomIds);
      const rooms=engine.rooms.map(room=>{const awakening=progress.awakenedRooms[room.id],scout=progress.scoutedByRoom?.[room.id];const actions=readOnly?'':`<div class="mission-objective-actions">${awakening&&!awakening.placementConfirmed?`<button class="btn secondary compact" data-confirm-room-placement="${room.id}">Correct Legacy Placement</button>`:awakening&&!scouted.has(room.id)?'<small>Use Scout Room when the room is clear on the tabletop</small>':''}${scouted.has(room.id)?`<button class="btn ghost compact" data-correct-scout-room="${room.id}">Correct</button>`:''}</div>`;const generated=awakening?` · ${awakening.count} NPO${awakening.count===1?'':'s'} generated`:'';const status=scouted.has(room.id)?`Scouted${scout?` by ${escapeHtml(playerName(scout))}`:''}`:awakening?`Awakened · Unscouted${generated}`:'Unopened';return `<div class="mission-objective-row"><span><strong>${escapeHtml(room.label)}</strong><small>${status}</small></span>${actions}</div>`;}).join('');
      return `<p>${objectiveEngine?.getMissionHudModel().value??scouted.size} of ${objectiveEngine?.getMissionHudModel().target??engine.required} rooms scouted. Use the operative action guide to Scout Room.</p><div class="mission-objective-list">${rooms}</div>`;
    },
    regroup:(engine,progress,{readOnly=false}={})=>{
      const survivors=inPlayLivingPlayerOperativeIds();
      const rows=survivors.map(id=>{const check=progress.operativeChecks[id]||{};const item=(key,label)=>readOnly?`<span>${check[key]?'✓':'—'} ${label}</span>`:`<label><input type="checkbox" data-regroup-check="${key}" data-operative-id="${id}" ${check[key]?'checked':''}> ${label}</label>`;return `<div class="mission-regroup-row"><strong>${escapeHtml(playerName(id))}</strong>${item('inDropZone','Wholly in NPO drop zone')}${item('outsideNpoControl','Outside NPO control range')}${item('nearPlayer','Within 3 inches of another Player operative')}</div>`;}).join('');
      return `<p>Record the position of every surviving operative. Victory is evaluated only when the Turning Point is finished.</p><div class="mission-objective-list">${rows}</div>`;
    }
  };

  function missionProgressHtml(readOnly=false){
    const engine=missionEngine(), progress=state.missionState||freshMissionState();
    const renderer=missionProgressRenderers[engine?.type];
    if(!renderer)return '';
    return `<section class="card mission-objective-card${readOnly?' mission-objective-readonly':''}"><p class="eyebrow">MISSION OBJECTIVE</p><h3>${escapeHtml(engine.progressLabel)}</h3><div>${renderer(engine,progress,{readOnly})}</div>${readOnly?'<p class="muted">Completed mission state is preserved for review.</p>':''}</section>`;
  }

  function updateMissionProgress(message){
    if(message)log(`${mission().name}: ${message}`);
    if(checkGameEnd())return;
    save();render();
  }

  function scoutRoomState(){
    if(missionEngine()?.type!=='scout')return {rooms:[],remaining:[],reason:'Clear a room first'};
    const progress=state.missionState||{},scouted=new Set(progress.scoutedRoomIds||[]);
    const remaining=missionEngine().rooms.filter(room=>!scouted.has(room.id));
    const rooms=remaining.filter(room=>progress.awakenedRooms?.[room.id]?.placementConfirmed);
    const reason=state.threat===0?'Threat Level must be above 0':!remaining.length?'All rooms scouted':!rooms.length?'Clear a room first':'Available';
    return {rooms:state.threat===0?[]:rooms,remaining,reason};
  }

  function eligibleScoutRooms(){return scoutRoomState().rooms;}

  function canPerformScoutRoom(activation,operativeId,stage){
    const pending=activation?.pendingAction;
    return activation?.operativeId===operativeId&&stage?.humanActionId==='scoutRoom'&&pending?.activationId===activation.activationId&&pending?.actionId==='scoutRoom'&&!(activation.completedActionIds||[]).includes('scoutRoom')&&pending.cost<=activation.remainingAp;
  }

  async function performScoutRoom(roomId,operativeId,stage){
    const activation=activePlayerActivation(),room=eligibleScoutRooms().find(item=>item.id===roomId);
    if(!room||!canPerformScoutRoom(activation,operativeId,stage))return;
    const actionId=missionEngine().actions?.recordScout;
    const outcome=objectiveEngine?await runMissionEvent(()=>objectiveEngine.executeMissionAction(actionId,{...missionLifecycleContext({activationId:activation.activationId,operativeId}),roomId})):null;
    if(objectiveEngine&&!outcome)return;
    if(!commitHumanPlayerAction(stage,{deferContinuation:true,deferPersistence:true}))return;
    const ids=new Set(state.missionState.scoutedRoomIds||[]);ids.add(roomId);state.missionState.scoutedRoomIds=[...ids];
    if(state.missionState.awakenedRooms?.[roomId])state.missionState.awakenedRooms[roomId].scouted=true;
    state.missionState.scoutedByRoom={...(state.missionState.scoutedByRoom||{}),[roomId]:operativeId};
    const gradeFloor=[0,0,5,10][threatGrade()];
    if(state.threat>gradeFloor)setThreat(gradeFloor-state.threat,'Scout Room');
    log(`${playerName(operativeId)} performed Scout Room in ${room.label}.`);
    save();
    if(!checkGameEnd())continueAfterCommittedHumanAction();
  }

  async function performLocateItem(siteId,carrierId,stage=state.combatState?.stage){
    if(!siteId||!carrierId||!stage)return;
    const progress=state.missionState,existing=progress?.sites?.[siteId];
    if(existing&&existing!=='available'){state.missionActionContext=null;acknowledgeCurrentDiceRequest();return;}
    const transactionId=`${activePlayerActivation()?.activationId}:${activePlayerActivation()?.pendingAction?.actionSequence}:${siteId}`;
    if(progress.transactions?.[transactionId])return;
    state.missionActionContext={missionId:state.missionId,actionId:'searchTransponder',siteId,operativeId:carrierId,activationId:activePlayerActivation()?.activationId,transactionId};save();
    const available=missionEngine().sites.filter(site=>!progress.sites[site.id]||progress.sites[site.id]==='available');
    const automatic=available.length===1;
    const outcome=automatic?null:objectiveEngine?await runMissionEvent(()=>objectiveEngine.executeMissionAction('searchTransponder',{...missionLifecycleContext(),activationId:activePlayerActivation()?.activationId,operativeId:carrierId,siteId})):null;
    if(!automatic&&objectiveEngine&&!outcome)return;
    const result=automatic?null:await missionDiceTotal(outcome,'searchRoll',{title:'LOCATE ITEM'});
    const found=automatic||TombWorldMissionEngine.resolveRemainingEntityRoll(result,available.length).found;
    if(progress.transactions?.[transactionId])return;
    if(!commitHumanPlayerAction(stage,{deferContinuation:true,deferPersistence:true}))return;
    progress.transactions={...(progress.transactions||{}),[transactionId]:{siteId,...(result===null?{}:{roll:result}),committed:true}};
    progress.sites[siteId]=found?'transponder':'cleared';
    progress.lastRoll={siteId,...(result===null?{}:{roll:result}),result:found?'transponder found':'false signal'};
    if(found){
      progress.transponderFound=true;progress.transponderMarkerId=siteId;progress.carrierId=carrierId;progress.transponderStatus='carried';progress.searchSitesResolved=missionEngine().sites.length;
      missionEngine().sites.forEach(site=>{if(site.id!==siteId&&(!progress.sites[site.id]||progress.sites[site.id]==='available'))progress.sites[site.id]='removed';});
    }else progress.searchSitesResolved=missionEngine().sites.filter(site=>progress.sites[site.id]==='cleared').length;
    const marker=missionEngine().sites.find(site=>site.id===siteId),history=objectiveEngine?.getMissionRuntime().history||[],entry=history.at(-1);
    const summary=found?`${playerName(carrierId)} found the transponder at ${marker.label}.`:`${playerName(carrierId)} searched ${marker.label}: false signal.`;
    if(entry&&!automatic){entry.type='transponder-search';entry.summary=summary;entry.title=summary;entry.transactionId=transactionId;}
    else if(automatic)objectiveEngine?.recordMissionHistory({id:transactionId,type:'transponder-search',title:summary,summary,operativeId:carrierId,turningPoint:state.turningPoint,transactionId},missionLifecycleContext());
    state.missionActionContext=null;save();acknowledgeCurrentDiceRequest();
    const removed=found?missionEngine().sites.filter(site=>site.id!==siteId&&progress.sites[site.id]==='removed').map(site=>site.label.replace(/Objective Marker /i,'')).join(' and '):'';
    const body=found?`<p><strong>${escapeHtml(marker.label)} contains the transponder.</strong></p><p>${escapeHtml(playerName(carrierId))} is carrying the transponder.</p>${removed?`<p>Remove Objective Markers ${escapeHtml(removed)} from the killzone.</p>`:''}`:`<p><strong>${escapeHtml(marker.label)} was a false signal.</strong></p><p>Remove ${escapeHtml(marker.label)} from the killzone.</p>`;
    const diceResult=result===null?'':`<div class="summary-box"><strong>D3: ${result}</strong></div>`;
    showModal(found?'TRANSPONDER FOUND':'ITEM NOT FOUND',`${body}${diceResult}<div class="wizard-actions"><button class="btn primary" id="continueLocateItem" data-dialog-focus>Continue</button></div>`);
    $('#continueLocateItem').onclick=()=>continueAfterCommittedHumanAction();
  }

  let transponderEscapePending=false;
  async function confirmTransponderEscape(){
    const progress=state.missionState,carrierId=progress?.carrierId;
    if(transponderEscapePending||missionEngine()?.type!=='transponder'||!progress?.transponderFound||!carrierId||progress.escaped||progress.completed||state.gameEnd||state.playerCasualtyIds.includes(carrierId)||!isPlayerOperativeInPlay(carrierId))return;
    const transactionId=`transponder-escape:${carrierId}`;
    if(progress.transactions?.[transactionId])return;
    transponderEscapePending=true;
    const button=$('#transponderEscape');if(button)button.disabled=true;
    const outcome=objectiveEngine?await runMissionEvent(()=>objectiveEngine.executeMissionAction('recordTransponderEscape',{...missionLifecycleContext(),activationId:transactionId,operativeId:carrierId})):null;
    if(objectiveEngine&&!outcome){transponderEscapePending=false;if(button?.isConnected)button.disabled=false;return;}
    progress.transactions={...(progress.transactions||{}),[transactionId]:{committed:true}};
    progress.escaped=true;progress.extractionConfirmed=true;progress.transponderStatus='escaped';progress.completed=true;progress.outcome='victory';
    const summary=`${playerName(carrierId)} escaped with the transponder.`;
    const entry=objectiveEngine?.getMissionRuntime().history?.at(-1);if(entry){entry.type='transponder-escape';entry.title=summary;entry.summary=summary;}
    save();completeMission('victory');transponderEscapePending=false;
  }

  function handleTransponderCarrierIncapacitation(){
    const progress=state.missionState,carrierId=progress?.carrierId;
    if(missionEngine()?.type!=='transponder'||!progress?.transponderFound||!carrierId||!state.playerCasualtyIds.includes(carrierId)||progress.escaped)return false;
    progress.carrierId=null;progress.transponderStatus='onBattlefield';
    const summary=`Transponder dropped when ${playerName(carrierId)} was incapacitated.`;
    objectiveEngine?.recordMissionHistory({id:`transponder-drop:${carrierId}:${state.turningPoint}:${state.activationNumber}`,type:'transponder-drop',title:summary,summary,turningPoint:state.turningPoint},missionLifecycleContext());
    log(`${mission().name}: ${summary}`);save();
    if(livingPlayerOperativeCount()>0)showToast(`TRANSPONDER DROPPED — ${playerName(carrierId)} was incapacitated. Update the marker on the tabletop.`);
    return true;
  }

  function unawakenedScoutRooms(){
    if(state.missionId!=='scout-sub-crypt'||missionEngine()?.type!=='scout')return [];
    return missionEngine().rooms.filter(room=>!state.missionState?.awakenedRooms?.[room.id]);
  }

  function continueAfterRoomAwakeningBookkeeping(){
    if(activePlayerActivation())return renderHumanPlayerActionPicker();
    closeModal();render();return true;
  }

  function showAwakenedRoomSelector(){
    const pending=state.missionState?.pendingAwakening,rooms=unawakenedScoutRooms();
    if(!pending)return continueAfterRoomAwakeningBookkeeping();
    if(!rooms.length){state.missionState.pendingAwakening=null;save();return continueAfterRoomAwakeningBookkeeping();}
    const question=pending.source==='first-entry'?'WHICH ROOM WAS ENTERED FOR THE FIRST TIME?':'SELECT AWAKENED ROOM';
    const choices=rooms.map(room=>`<button type="button" class="btn secondary big-action" data-select-awakened-room="${escapeHtml(room.id)}">${escapeHtml(room.label)}</button>`).join('');
    showModal(question,`<p>Select the eligible room that was first ${pending.source==='first-entry'?'entered':'opened'}.</p><div class="human-npo-action-list">${choices}</div><div class="wizard-actions"><button class="btn ghost" id="cancelPendingAwakening">Back</button></div>`);
    $('#cancelPendingAwakening').onclick=()=>{state.missionState.pendingAwakening=null;save();continueAfterRoomAwakeningBookkeeping();};
    $$('[data-select-awakened-room]',modalBody).forEach(button=>button.onclick=()=>{button.disabled=true;void performAwakenRoom(button.dataset.selectAwakenedRoom);});
  }

  function beginRoomAwakeningSelection(source){
    if(!unawakenedScoutRooms().length)return false;
    state.missionState.pendingAwakening={phase:'select',source,activationId:activePlayerActivation()?.activationId||null,operativeId:activePlayerActivation()?.operativeId||null,turningPoint:state.turningPoint};
    save();showAwakenedRoomSelector();return true;
  }

  function showFirstOpenPrompt(source){
    if(!unawakenedScoutRooms().length)return renderHumanPlayerActionPicker();
    showModal('DID THIS OPEN A ROOM FOR THE FIRST TIME?',`<p>If this ${source==='breach'?'breach':'hatch'} opened access to an eligible room that has not previously been opened or entered, select that room now.</p><div class="wizard-actions"><button class="btn ghost" id="noRoomOpened">NO</button><button class="btn primary" id="selectOpenedRoom">YES... SELECT ROOM</button></div>`);
    $('#noRoomOpened').onclick=renderHumanPlayerActionPicker;
    $('#selectOpenedRoom').onclick=()=>beginRoomAwakeningSelection(source);
  }

  async function performAwakenRoom(roomId){
    if(!roomId)return;
    if(state.missionState?.awakenedRooms?.[roomId]){state.missionActionContext=null;acknowledgeCurrentDiceRequest();return;}
    const pending=state.missionState?.pendingAwakening;
    if(!pending||!unawakenedScoutRooms().some(room=>room.id===roomId)||(pending.phase==='resolving'&&pending.roomId!==roomId))return;
    const actionId=missionEngine().actions?.awakenRoom;
    state.missionState.pendingAwakening={...pending,phase:'resolving',roomId};
    state.missionActionContext={missionId:state.missionId,actionId,roomId,source:pending.source};save();
    const outcome=objectiveEngine?await runMissionEvent(()=>objectiveEngine.executeMissionAction(actionId,{...missionLifecycleContext(),roomId})):null;
    if(objectiveEngine&&!outcome)return;
    const awakenRoll=await missionDiceTotal(outcome,'awakenRoll',{title:'AWAKEN ROOM'});
    const grade=threatGrade(),uncappedCount=awakenRoll+grade,requestedCount=Math.min(5,uncappedCount),ids=[];
    const room=missionEngine().rooms.find(item=>item.id===roomId),source=pending.source;
    for(let i=0;i<requestedCount&&activeNpos().length<MAX_NPOS;i++){
      const rawResult=availableGenerationResult();if(!rawResult)break;
      const request=replaceMissionRequestedNpo({...rawResult,source:'mission-05-awaken-room'});
      const result=resolveVariantNpoRequest(request,{transactionId:`mission:${state.missionId}:${roomId}:${i}:${request.type}`});
      if(!result)break;
      const n=createNpo(result.type,`${result.type} ${roomId}`,{weaponId:result.weaponId,deployed:true,ready:state.threat>0,dormant:state.threat===0,order:'Conceal',replacementOptions:result.replacementOptions,replacementTransactionId:result.replacementTransactionId});
      n.sourceRoomId=roomId;n.missionRoom=roomId;state.roster.push(n);ids.push(n.id);
    }
    if(state.variantState&&!state.variantState.crownworldFirstCrawlerConsumed){
      const crawler=state.roster.find(npo=>ids.includes(npo.id)&&npo.type===TOMB_CRAWLER_TYPE);
      if(crawler){
        const crawlerIndex=ids.indexOf(crawler.id);
        const pair=ids.length>=5?{blocked:true}:setupCrownworldCrawlerPair(crawler,`crownworld:mission:${state.missionId}:${roomId}:${crawler.id}`);
        if(pair.blocked){state.roster=state.roster.filter(npo=>npo.id!==crawler.id);ids.splice(crawlerIndex,1);}
        else if(pair.replaced){
          pair.npos.forEach(npo=>Object.assign(npo,{ready:state.threat>0,dormant:state.threat===0,sourceRoomId:roomId,missionRoom:roomId}));
          ids.splice(crawlerIndex,1,...pair.npos.map(npo=>npo.id));
        }
      }
    }
    state.missionState.awakenedRooms[roomId]={roomId,awakened:true,scouted:false,awakeningTurningPoint:state.turningPoint,awakeningSource:source,awakeningRoll:awakenRoll,threatGrade:grade,uncappedCount,requestedCount,count:ids.length,generatedNpoIds:ids,operativeIds:ids,placementConfirmed:true};
    state.missionState.pendingAwakening=null;
    if(ids.some(id=>state.roster.find(npo=>npo.id===id)?.ready))state.activationFinishedForTurningPoint.npo=false;
    state.missionActionContext=null;
    const sourceText=source==='first-entry'?'by entering it':source==='breach'?'with Breach':'with Operate Hatch';
    log(`${playerName(pending.operativeId)||'A player operative'} opened ${room.label} for the first time ${sourceText}.`);
    log(`Scout Sub-Crypt awakening roll: D3 ${awakenRoll} + Grade ${grade} = ${uncappedCount}${uncappedCount>5?', capped at 5':''} NPOs.`);
    log(`${ids.length} NPO${ids.length===1?' was':'s were'} generated for ${room.label}.${ids.length<requestedCount?` ${requestedCount-ids.length} blocked by the NPO cap or available model inventory.`:state.threat===0?' Threat is 0, so they are Dormant.':' They are Ready immediately.'}`);
    log(`${room.label} is Awakened and remains Unscouted.`);
    save();acknowledgeCurrentDiceRequest();continueAfterRoomAwakeningBookkeeping();
  }

  async function performAuspexCalibration(){
    if(state.missionState?.auspexCalibrations?.[state.turningPoint]){state.missionActionContext=null;acknowledgeCurrentDiceRequest();return;}
    state.missionActionContext={missionId:state.missionId,actionId:'auspexCalibration',turningPoint:state.turningPoint};save();
    const outcome=objectiveEngine?await runMissionEvent(()=>objectiveEngine.executeMissionAction('auspexCalibration',missionLifecycleContext())):null;
    if(objectiveEngine&&!outcome)return;
    const directionRoll=await missionDiceTotal(outcome,'directionRoll',{title:'AUSPEX CALIBRATION - ESCAPE MARKER DIRECTION'});
    const distanceRoll=await missionDiceTotal(outcome,'distanceRoll',{title:'AUSPEX CALIBRATION - ESCAPE MARKER DISTANCE'}),distance=distanceRoll+3;
    const instruction=directionRoll===1?`Move the Escape marker ${distance} inches left.`:directionRoll===2?'Do not move the Escape marker.':`Move the Escape marker ${distance} inches right.`;
    state.missionState.auspexCalibrations[state.turningPoint]={directionRoll,distance,instruction};
    state.missionActionContext=null;log(`Auspex Calibration: ${instruction}`);save();acknowledgeCurrentDiceRequest();render();
  }

  function missionFeatureIdentity(feature){
    const match=String(feature?.id||'').match(/^(hatchway|breach)-(\d+)$/);
    if(!match)return null;
    return {featureId:feature.id,featureType:match[1]==='breach'?'breach-point':'hatchway',featureNumber:Number(match[2])};
  }

  function closedMissionFeatures(featureType){
    const engine=missionEngine(),opened=new Set(state.missionState?.completedFeatureIds||[]);
    if(engine?.type!=='sabotage')return [];
    return engine.features.filter(feature=>missionFeatureIdentity(feature)?.featureType===featureType&&!opened.has(feature.id));
  }

  function commitMissionFeatureOpened({missionId,featureId,featureType,featureNumber,openedBy='breach',source='mission-map',operativeId=null,turningPoint=state.turningPoint,transactionId}={}){
    const selectedMission=missionDefinition(missionId||state.missionId),engine=missionEngine(selectedMission);
    if(selectedMission?.id!=='demolition-protocol'||selectedMission.id!==state.missionId||engine?.type!=='sabotage')return {status:'unavailable'};
    const feature=engine.features.find(item=>item.id===featureId),identity=missionFeatureIdentity(feature);
    if(!feature||!identity||identity.featureType!==featureType||identity.featureNumber!==Number(featureNumber))return {status:'invalid-target'};
    const progress=state.missionState||(state.missionState=freshMissionState(selectedMission));
    const ids=new Set(progress.completedFeatureIds||[]),transactionKey=String(transactionId||`manual:${featureId}:${turningPoint}:${ids.has(featureId)?'existing':'open'}`);
    progress.featureTransactions=isRecord(progress.featureTransactions)?progress.featureTransactions:{};
    if(progress.featureTransactions[transactionKey]||ids.has(featureId))return {status:'already-open',feature};
    ids.add(featureId);
    const completedFeatureIds=engine.features.map(item=>item.id).filter(id=>ids.has(id));
    const before=completedFeatureIds.length-1,after=completedFeatureIds.length;
    const runtimeSnapshot=objectiveEngine?JSON.parse(JSON.stringify(objectiveEngine.getMissionRuntime())):null;
    try{
      if(objectiveEngine){
        objectiveEngine.setObjectiveValue('sabotagedFeatures',after,missionLifecycleContext({activationId:transactionKey,operativeId}));
        const historyId=`mission-feature-open:${transactionKey}`;
        const history=objectiveEngine.getMissionRuntime().history||[];
        const actionLabel=openedBy==='operate-hatch'?'Operate Hatch':'Breach';
        if(!history.some(entry=>entry.id===historyId))objectiveEngine.recordMissionHistory({id:historyId,type:'mission-feature-opened',title:`${actionLabel}: Opened ${feature.label}`,summary:`${actionLabel}: Opened ${feature.label}: +1`,featureId,openedBy,source,operativeId,turningPoint,delta:1,changes:[{objectiveId:'sabotagedFeatures',before,after}]},missionLifecycleContext({activationId:transactionKey,operativeId}));
      }
    }catch(error){
      if(objectiveEngine&&runtimeSnapshot)state.missionRuntime=objectiveEngine.restoreMissionRuntime(objectiveDefinition,runtimeSnapshot,missionLifecycleContext());
      console.error('[MissionFeature] Feature commit failed.',error);
      return {status:'commit-failed',feature};
    }
    progress.completedFeatureIds=completedFeatureIds;
    progress.featureOpenDetails=isRecord(progress.featureOpenDetails)?progress.featureOpenDetails:{};
    progress.featureOpenDetails[featureId]={...identity,isOpen:true,openedBy,source,operativeId,turningPoint,transactionId:transactionKey};
    progress.featureTransactions[transactionKey]=featureId;
    const actionLabel=openedBy==='operate-hatch'?'Operate Hatch':'Breach';
    const activity=`${source==='player-activation'?`${playerName(operativeId)} used ${actionLabel} on`:'Opened'} ${feature.label}${source==='player-activation'?'':' by Breach'}: +1.`;
    log(`${mission().name}: ${activity}`);
    return {status:'completed',feature,before,after,transactionId:transactionKey};
  }

  function bindMissionProgressControls(){
    $$('[data-mission-escaped]').forEach(button=>button.onclick=async()=>{
      const id=button.dataset.missionEscaped, ids=new Set(state.missionState.escapedIds);
      const wasEscaped=ids.has(id);
      if(!wasEscaped&&!isPlayerOperativeInPlay(id)){showToast(`${playerName(id)} is already off the battlefield.`);return;}
      const outcome=objectiveEngine?await runMissionEvent(()=>objectiveEngine.executeMissionAction(wasEscaped?'correctEscape':'recordEscape',{...missionLifecycleContext(),operativeId:id,gameplay:{...missionLifecycleContext().gameplay,escapedOperativeCount:ids.size+(wasEscaped?-1:1)}})):null;
      if(objectiveEngine&&!outcome)return;
      wasEscaped?ids.delete(id):ids.add(id);
      state.missionState.escapedIds=[...ids];
      delete state.missionState.legacyEscapedCount;
      if(objectiveEngine)objectiveEngine.setObjectiveValue('escapedOperatives',state.missionState.escapedIds.length,missionLifecycleContext());
      const model=objectiveEngine?.getMissionHudModel();
      const objectiveChange=outcome?.changes?.find(change=>change.objectiveId===model?.objectiveId);
      const targetFirstReached=model?.completed&&objectiveChange?.before<model.target&&!state.missionState.objectiveAchieved;
      if(targetFirstReached){
        state.missionState.objectiveAchieved=true;
        log(`Mission objective achieved: ${model.target} operatives escaped. Extraction may continue.`);
      }
      if(model?.completed&&!state.missionState.objectiveAcknowledged)showEscapeTargetMet();
      updateMissionProgress(`${playerName(id)} ${ids.has(id)?'escaped via the Escape marker':'escape status was corrected'}.`);
    });
    $$('[data-mission-feature]').forEach(input=>input.onchange=async()=>{
      const ids=new Set(state.missionState.completedFeatureIds);
      $$('[data-mission-feature]').forEach(control=>{control.disabled=true;});
      const feature=missionEngine()?.features.find(item=>item.id===input.dataset.missionFeature),identity=missionFeatureIdentity(feature);
      if(input.checked){
        const outcome=commitMissionFeatureOpened({...identity,missionId:state.missionId,source:'mission-map',transactionId:`mission-map:${identity?.featureId}:${Date.now()}`});
        if(outcome.status!=='completed'){input.checked=false;$$('[data-mission-feature]').forEach(control=>{control.disabled=false;});return;}
        updateMissionProgress();
        return;
      }
      ids.delete(input.dataset.missionFeature);
      state.missionState.completedFeatureIds=missionEngine().features.map(item=>item.id).filter(id=>ids.has(id));
      delete state.missionState.featureOpenDetails?.[input.dataset.missionFeature];
      if(objectiveEngine){
        const before=ids.size+1,after=ids.size;
        objectiveEngine.setObjectiveValue('sabotagedFeatures',after,missionLifecycleContext());
        objectiveEngine.recordMissionHistory({type:'mission-feature-corrected',title:`Corrected ${feature.label}`,summary:`Corrected ${feature.label}: -1`,featureId:feature.id,turningPoint:state.turningPoint,delta:-1,changes:[{objectiveId:'sabotagedFeatures',before,after}]},missionLifecycleContext());
      }
      updateMissionProgress(`corrected ${feature.label}.`);
    });
    $('#transponderEscape')?.addEventListener('click',confirmTransponderEscape);
    $('#resolveMissionAction')?.addEventListener('click',confirmMissionAction);
    $$('[data-awaken-room]').forEach(button=>button.onclick=()=>performAwakenRoom(button.dataset.awakenRoom));
    $$('[data-confirm-room-placement]').forEach(button=>button.onclick=()=>{
      const awakening=state.missionState.awakenedRooms[button.dataset.confirmRoomPlacement];awakening.placementConfirmed=true;
      if(!state.variantState.crownworldFirstCrawlerConsumed){
        const crawler=state.roster.find(npo=>awakening.operativeIds.includes(npo.id)&&npo.type===TOMB_CRAWLER_TYPE);
        if(crawler){
          const pair=setupCrownworldCrawlerPair(crawler,`crownworld:mission:${state.missionId}:${button.dataset.confirmRoomPlacement}:${crawler.id}`);
          if(pair.blocked){awakening.placementConfirmed=false;showToast('The Royal Warden and Lychguard pair could not be set up within the 10-NPO limit.');save();render();return;}
          if(pair.replaced){
            pair.npos.forEach(npo=>Object.assign(npo,{ready:state.threat>0,dormant:state.threat===0,sourceRoomId:button.dataset.confirmRoomPlacement,missionRoom:button.dataset.confirmRoomPlacement}));
            awakening.operativeIds=awakening.operativeIds.flatMap(id=>id===crawler.id?pair.npos.map(npo=>npo.id):[id]);
            awakening.generatedNpoIds=[...awakening.operativeIds];awakening.count=awakening.operativeIds.length;
          }
        }
      }
      state.roster.filter(npo=>awakening.operativeIds.includes(npo.id)).forEach(npo=>{npo.deployed=true;npo.battlefieldState='deployed';npo.ready=state.threat>0;npo.dormant=state.threat===0;npo.sourceRoomId=npo.sourceRoomId||button.dataset.confirmRoomPlacement;});
      if(state.threat>0&&awakening.operativeIds.length)state.activationFinishedForTurningPoint.npo=false;
      updateMissionProgress(`confirmed NPO placement in ${button.dataset.confirmRoomPlacement}.`);
    });
    $$('[data-correct-scout-room]').forEach(button=>button.onclick=async()=>{
      const actionId=missionEngine().actions?.correctScout;
      const outcome=objectiveEngine?await runMissionEvent(()=>objectiveEngine.executeMissionAction(actionId,missionLifecycleContext())):null;
      if(objectiveEngine&&!outcome)return;
      const ids=new Set(state.missionState.scoutedRoomIds);ids.delete(button.dataset.correctScoutRoom);state.missionState.scoutedRoomIds=[...ids];
      if(state.missionState.awakenedRooms?.[button.dataset.correctScoutRoom])state.missionState.awakenedRooms[button.dataset.correctScoutRoom].scouted=false;
      delete state.missionState.scoutedByRoom[button.dataset.correctScoutRoom];
      updateMissionProgress(`corrected the Scout Room record for ${button.dataset.correctScoutRoom}.`);
    });
    $$('[data-regroup-check]').forEach(input=>input.onchange=()=>{
      const id=input.dataset.operativeId;
      state.missionState.operativeChecks[id]={...(state.missionState.operativeChecks[id]||{}),[input.dataset.regroupCheck]:input.checked};
      state.missionState.lastCheckedTurningPoint=state.turningPoint;save();
    });
  }

  async function narrateVisibleGradeMilestone(){
    const milestone=state.gradeMilestone;
    if(!milestone||milestone.narrationSeen||!$('.grade-milestone')||!TombWorldNarration.isPlaybackEnabled())return false;
    const instanceId=milestone.instanceId;
    if(gradeNarrationInFlight.has(instanceId))return false;
    gradeNarrationInFlight.add(instanceId);
    try{
      const started=await TombWorldNarration.playGradeEscalation(milestone.grade,instanceId);
      const currentMilestone=state.gradeMilestone;
      if(started&&currentMilestone?.instanceId===instanceId){
        currentMilestone.narrationSeen=true;
        save();
      }else if(!started&&currentMilestone?.instanceId===instanceId){
        narrationGestureRecoveryRequired=true;
        armAudioGestureRecovery();
      }
      return started;
    }finally{
      gradeNarrationInFlight.delete(instanceId);
    }
  }

  function renderPlay(){
    const gradeDescription=state.gradeMilestone?gradeGameplayDescription(state.gradeMilestone.grade,{threat:state.gradeMilestone.threat,turningPoint:Math.max(2,state.turningPoint),suggestedInitiative:state.strategyData?.suggestedInitiative,restlessTombEnabled:state.restlessTombEnabled}):null;
    const milestone=gradeDescription?`<section class="grade-milestone" role="dialog" aria-labelledby="grade-milestone-heading" aria-describedby="grade-milestone-description"><div><small>THREAT ESCALATION</small><h2 id="grade-milestone-heading">Grade ${gradeDescription.grade}: ${escapeHtml(gradeDescription.name)}</h2><span>${escapeHtml(gradeDescription.threatRange)}</span><section id="grade-milestone-description" class="grade-gameplay-changes" aria-labelledby="grade-gameplay-heading"><h3 id="grade-gameplay-heading">GAMEPLAY CHANGES</h3><ul>${gradeDescription.effects.map(effect=>`<li>${escapeHtml(effect.text)}</li>`).join('')}</ul></section></div><button class="btn ghost compact" id="dismissGradeMilestone">Dismiss</button></section>`:'';
    app.innerHTML=hud()+milestone+`<div class="phase-track"><span class="${state.phase==='strategy'?'current':''}">Strategy</span>›<span class="${state.phase==='firefight'?'current':''}">Activations</span>›<span class="${state.phase==='end'?'current':''}">End Turning Point</span></div>${state.phase!=='strategy'?activeEventEffectsHtml():''}${nextStepCard()}${state.phase==='firefight'?activationTracker():''}`;
    if(state.phase==='strategy'&&state.turningPoint===1&&state.strategyStage==='summary'&&reconTrackingEnabled()&&reconCaptureCompletedFor!==state){
      app.insertAdjacentHTML('beforeend','<section class="card"><p class="eyebrow">BATTLEFIELD RECON · OPTIONAL</p><button class="btn secondary big-action" id="retryReconSetup" type="button">Capture Battlefield</button><p class="muted" id="reconLaunchNotice" role="status"></p></section>');
      const notice=$('#reconLaunchNotice');
      if(reconLaunchError)notice.textContent='Previous capture could not open: '+reconLaunchError;
      $('#retryReconSetup').onclick=()=>{try{if(!showReconTracking(null,true))throw Error('Photo interface did not mount');}catch(error){recordReconLaunchError(error);if(modal.open)closeModal();notice.textContent='Unable to open capture: '+reconLaunchError;}};
    }
    bindPlay();
    requestAnimationFrame(autoOpenBattlefieldRecon);
    requestAnimationFrame(narrateVisibleStrategyEvents);
    requestAnimationFrame(narrateVisibleGradeMilestone);
    if(gradeDescription)requestAnimationFrame(()=>$('#dismissGradeMilestone')?.focus({preventScroll:true}));
  }

  function activeEventEffectsHtml(){
    const active=state.eventState.active||[];
    if(!active.length)return '';
    const heading=`ACTIVE TOMB WORLD ${active.length===1?'EVENT':'EVENTS'}`;
    return `<section class="card active-events-panel"><details class="active-events-details"><summary class="active-events-summary" aria-label="${active.length===1?'Active Tomb World Event':'Active Tomb World Events'}, ${active.length} active"><span>${heading}</span><span class="active-events-count">${active.length} ACTIVE</span></summary><div class="active-events-content">${active.map(event=>`<div class="summary-box"><strong>${escapeHtml(presentSideTerminology(event.title))}</strong><br>${escapeHtml(presentSideTerminology(event.text))}</div>`).join('')}</div></details></section>`;
  }

  function tombWorldEventActive(definitionId){
    return EventEffects.activeRecords(state,state.turningPoint).some(event=>event.definitionId===definitionId);
  }

  function nextStepCard(){
    if(state.completed) return `<section class="next-card"><span class="phase">MISSION COMPLETE</span><h2>Record the outcome</h2><p>The mission has reached its conclusion. Review the Journal or begin a new game.</p><button class="btn primary big-action" id="newGameFromPlay">Start New Game</button></section>`;
    if(state.phase==='between'){
      return `<section class="next-card"><span class="phase">NEXT STEP</span><h2>Start Turning Point ${state.turningPoint+1}</h2><p>The Guide will ready operatives, apply mission Ready rules, determine initiative, then process current events and reinforcements.</p><button class="btn primary big-action" id="startTp">Start Next Turning Point</button></section>`;
    }
    if(state.phase==='strategy') return strategyCard();
    if(state.phase==='end'){
      const npoLosses=Math.max(0,destroyedNpoCount()-(state.tpStartDestroyedNpos||0));
      const playerLosses=Math.max(0,(state.playerCasualtyIds||[]).length-(state.tpStartPlayerCasualties||0));
      const threatChanged=state.threat!==(state.tpStartThreat??state.threat);
      const gradeChanged=threatGrade()!==(state.tpStartGrade??threatGrade());
      const awakeningPending=Boolean(state.missionState?.pendingAwakening);
      const pendingWarning=awakeningPending?`<div class="summary-box" role="alert"><strong>Room awakening incomplete.</strong><br>Select the awakened room before finishing this Turning Point.${state.missionState.pendingAwakening.phase==='select'?'<div class="event-controls"><button class="btn secondary" id="resolvePendingAwakening">Select Awakened Room</button></div>':''}</div>`:'';
      return `<section class="next-card"><span class="phase">TURNING POINT ${state.turningPoint} COMPLETE</span><h2>Battle summary</h2><div class="turn-summary-grid"><div><small>Threat</small><strong>${state.tpStartThreat??state.threat} → ${state.threat}</strong><span>${threatChanged?'Changed this Turning Point':'No change'}</span></div><div><small>Grade</small><strong>${state.tpStartGrade??threatGrade()} → ${threatGrade()}</strong><span>${gradeChanged?'Grade increased':'Grade unchanged'}</span></div><div><small>${escapeHtml(opponentPluralLabel())} destroyed</small><strong>${npoLosses}</strong><span>This Turning Point</span></div><div><small>${escapeHtml(playerSideLabel())} casualties</small><strong>${playerLosses}</strong><span>This Turning Point</span></div></div><h3>Score and clean up</h3><p>Score mission objectives, resolve end-of-turn effects, and confirm all temporary markers have been cleared.</p>${missionProgressHtml()}${pendingWarning}<div class="checklist"><label class="check-row required-confirmation-row"><input id="endChecked" type="checkbox" ${awakeningPending?'disabled':''}><span><strong>End-of-turn steps complete</strong><small>Objectives scored, temporary effects resolved, and physical tokens cleaned up.</small></span></label></div><button class="btn primary big-action" id="finishTp" disabled>Finish Turning Point</button></section>`;
    }
    setNextActivation(state.nextSide || state.initiative || 'player');
    if(state.phase==='end'){save();return nextStepCard();}
    if(state.nextSide==='player' && playerOperativesRemaining()>0){
      const teamName=activationSideName('player');
      if(['deathwatch','death korps'].includes(teamName.toLowerCase())&&document.documentElement.dataset.ui==='tomb'){
        const active=activePlayerActivation();
        const selection=active
          ?`<p>${escapeHtml(playerName(active.operativeId))} has an activation in progress.</p><button class="btn primary big-action" id="playerActivation">Resume Activation</button>`
          :experimentalDeathwatchRosterMarkup(remainingPlayerOperatives(),{inline:true});
        return `<section class="next-card experimental-inline-deathwatch-card"><span class="phase">FIREFIGHT PHASE · ${activationProgressLabel()}</span><h2>${escapeHtml(teamName)} Activation</h2>${selection}${skipRemainingActivationsControl()}</section>`;
      }
      const action=state.playerActivated>0?`Activate Next ${teamName} Operative`:`Activate ${activationModelLabel('player')}`;
      return `<section class="next-card"><span class="phase">FIREFIGHT PHASE · ${activationProgressLabel()}</span><h2>${escapeHtml(teamName)} Activation</h2><p>Activate one ${escapeHtml(teamName)} operative on the tabletop. After it completes, the Guide will alternate to a Necron if one is ready.</p><button class="btn primary big-action" id="playerActivation">${escapeHtml(action)}</button>${skipRemainingActivationsControl()}</section>`;
    }
    if(state.nextSide==='npo' && readyNpos().length>0){
      const active=state.activeNpoId&&state.lastActivation?.npoId===state.activeNpoId&&!state.lastActivation.committed?state.lastActivation:null;
      const selection=active
        ?`<p>${escapeHtml(active.name||opponentSingularLabel())} has an activation in progress.</p><button class="btn primary big-action" id="npoActivation">Resume Activation</button>`
        :experimentalNecronRosterMarkup(readyNpos(),{inline:true});
      return `<section class="next-card npo-activation-card experimental-inline-necron-card"><span class="phase">NECRON ACTIVATION · ${activationProgressLabel()}</span><h2 class="npo-activation-title">Necron Activation</h2>${selection}${skipRemainingActivationsControl()}</section>`;
    }
    setNextActivation(state.nextSide==='player'?'npo':'player');
    save();
    return nextStepCard();
  }

  function missionStrategyPending(){
    return missionEngine()?.type==='escape'&&state.turningPoint>1&&!state.missionState.escapedIds.length&&!state.missionState.auspexCalibrations[state.turningPoint];
  }

  function missionStrategyPromptHtml(){
    if(missionEngine()?.type!=='escape'||state.turningPoint<=1||state.missionState.escapedIds.length)return '';
    const calibration=state.missionState.auspexCalibrations[state.turningPoint];
    if(calibration)return `<div class="summary-box"><p class="eyebrow">MISSION RULE</p><strong>Auspex Calibration</strong><br>${escapeHtml(calibration.instruction)}</div>`;
    return `<div class="summary-box"><p class="eyebrow">MISSION RULE</p><strong>Auspex Calibration</strong><br>No operatives have escaped. Resolve this mission rule before continuing.<div class="event-controls"><button class="btn secondary" id="resolveAuspexCalibration">Roll Auspex Calibration</button></div></div>`;
  }

  function strategyEventPresentation(data=state.strategyData||{}){
    const currentRequirement=data.eventRequirementTurningPoint===state.turningPoint;
    const currentEvents=currentRequirement&&Array.isArray(data.events)?data.events:[];
    return {
      required:currentRequirement?(Number(data.requiredEventCount)||0):0,
      cardsDrawn:currentEvents.length,
      resolved:currentEvents.filter(event=>event.status==='resolved').length,
      events:currentEvents
    };
  }

  function strategyEventRequirementLabel(data,presentation){
    if(!presentation.required)return '';
    const eventWord=presentation.required===1?'event':'events';
    if(data.extremeEvent)return `${presentation.required} ${eventWord} required, including one extra for Extreme difficulty.`;
    const standardRequired=Number(data.normalEventCount)>0||presentation.events.some(event=>event.requiredBy==='standard');
    const source=standardRequired?'the standard Tomb World rules':'Restless Tomb';
    return `${presentation.required} ${eventWord} required by ${source}.`;
  }

  function strategyEventActiveEffect(event,activeEffects=state.eventState.active||[]){
    return activeEffects.find(active=>{
      if(event.instanceId&&active.instanceId)return event.instanceId===active.instanceId;
      return Boolean(event.definitionId&&active.definitionId&&event.definitionId===active.definitionId);
    })||null;
  }

  function strategyEventSummary(presentation){
    const {required,cardsDrawn,resolved}=presentation;
    return {
      visible:`${required} required • ${cardsDrawn} ${cardsDrawn===1?'card':'cards'} drawn • ${resolved} resolved`,
      accessible:`${required} ${required===1?'event':'events'} required, ${cardsDrawn} event ${cardsDrawn===1?'card':'cards'} drawn, ${resolved} ${resolved===1?'event':'events'} resolved`
    };
  }

  function strategyViewStep(data=state.strategyData||{}){
    return ['actions','events','review'].includes(data?.viewStep)?data.viewStep:'actions';
  }

  function strategyProgressHtml(step){
    const steps={actions:[1,'Strategy Actions'],events:[2,'Tomb World Events'],review:[3,'Reinforcements & Review']};
    const [number,label]=steps[step];
    return `<div class="strategy-progress" role="status" aria-label="Strategy Phase, step ${number} of 3: ${label}"><span>STRATEGY PHASE · STEP ${number} OF 3</span><div class="strategy-progress-bar" aria-hidden="true">${[1,2,3].map(item=>`<i class="${item<=number?'complete':''}"></i>`).join('')}</div></div>`;
  }

  function strategyNavigationHtml({backId,backLabel,continueId,continueLabel,disabled=false,disabledReason=''}){
    return `<div class="strategy-navigation${backId?' two-actions':''}">${backId?`<button type="button" class="btn ghost" id="${backId}">${backLabel}</button>`:''}<button type="button" class="btn primary" id="${continueId}" ${disabled?'disabled':''}${disabledReason?` title="${escapeHtml(disabledReason)}"`:''}>${continueLabel}</button></div>`;
  }

  function strategyRequiredRedrawPending(){
    return Object.values(state.eventState.transactions||{}).some(transaction=>transaction?.type==='event-redraw'&&transaction.turningPoint===state.turningPoint&&!transaction.committed);
  }

  function soloCeaselessScuttlingPending(){return !isPvpMode()&&ceaselessScuttlingEligible();}

  function canLeaveStrategyActions(){return !missionStrategyPending()&&!soloCeaselessScuttlingPending();}

  function canLeaveStrategyEvents(){
    const d=state.strategyData||{};
    return !d.eventPending&&(d.events||[])[d.eventIndex||0]?.status!=='drawn'&&!strategyRequiredRedrawPending();
  }

  function strategyHasNoDownstreamWork(){
    const d=state.strategyData||{},reinforcements=state.reinforcementState||{};
    const presentation=strategyEventPresentation(d);
    const reinforcementProcessed=reinforcements.turningPoint===state.turningPoint
      &&state.strategyPipeline?.completed?.includes('reinforcement');
    return presentation.required===0
      &&!d.eventPending
      &&!presentation.events.some(event=>event.status==='drawn')
      &&!strategyRequiredRedrawPending()
      &&canLeaveStrategyEvents()
      &&reinforcementProcessed
      &&reinforcements.status==='complete'
      &&!(reinforcements.operativeIds||[]).length
      &&!(Number(reinforcements.blocked)||0)
      &&!(Number(reinforcements.blockedByCapacity)||0)
      &&!(Number(reinforcements.blockedByInventory)||0)
      &&!(Number(d.blocked)||0);
  }

  function canCompleteStrategyPhase(){
    return state.phase==='strategy'&&state.strategyStage==='summary'&&canLeaveStrategyActions()&&canLeaveStrategyEvents()&&state.reinforcementState.status!=='placement';
  }

  function showStrategyViewStep(step,fromStep){
    const d=state.strategyData;
    if(state.phase!=='strategy'||state.strategyStage!=='summary'||!d||strategyViewStep(d)!==fromStep)return;
    const allowed=fromStep==='actions'&&step==='events'?canLeaveStrategyActions()
      : fromStep==='events'&&step==='review'?canLeaveStrategyEvents()
      : (fromStep==='events'&&step==='actions')||(fromStep==='review'&&step==='events');
    if(!allowed)return;
    d.viewStep=step;
    save();render();
    requestAnimationFrame(()=>{
      window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      focusInitialDialogControl(app);
    });
  }

  function strategyActionsStepHtml(d){
    const missionPending=missionStrategyPending();
    const scuttlingPending=soloCeaselessScuttlingPending();
    const completeFromActions=strategyHasNoDownstreamWork();
    const scuttlingAvailable=ceaselessScuttlingAvailable();
    const scuttlingEligible=ceaselessScuttlingEligible();
    const scuttlingResolved=state.strategyData?.ceaselessScuttlingTurningPoint===state.turningPoint;
    const scuttlingSetUp=scuttlingResolved&&(state.activationHistory||[]).some(entry=>entry.action==='A Ceaseless Scuttling'&&entry.turningPoint===state.turningPoint);
    const soloScuttlingControl=scuttlingSetUp
      ? '<p class="strategy-exception-complete">Macrocyte Warrior set up.</p>'
      : scuttlingResolved
        ? '<p class="strategy-exception-complete">No legal setup location was available.</p>'
        : '<button type="button" class="btn primary big-action" id="scuttlingSetup">Set Up Macrocyte Warrior</button><button type="button" class="btn ghost strategy-exception-action" id="scuttlingNoLegalSetup">No Legal Setup Location</button>';
    const scuttlingCard=isPvpMode()&&state.turningPoint>1&&scuttlingAvailable&&(scuttlingEligible||scuttlingResolved)
      ? `<section class="card reinforcement-card"><p class="eyebrow">STRATEGIC GAMBIT</p><h3>A Ceaseless Scuttling</h3><p>${scuttlingEligible?(isPvpMode()?'Fewer than three Macrocyte Warriors remain. You may reuse an incapacitated miniature to set up a new operative instance.':'Fewer than three Macrocyte Warriors remain. Set up another Macrocyte Warrior ready with a Conceal order wholly within the NPO drop zone.'):scuttlingResolved&&!isPvpMode()?'A Ceaseless Scuttling is complete for this Turning Point.':escapeHtml(ceaselessScuttlingUnavailableReason())}</p>${isPvpMode()?`<button class="btn secondary" id="ceaselessScuttling" ${scuttlingEligible?'':'disabled'}>Use A Ceaseless Scuttling</button>`:soloScuttlingControl}</section>`:'';
    const actionsHtml=`${missionStrategyPromptHtml()}${factionGuidanceHtml('gambits')}${scuttlingCard}`;
    const actionsBlocked=missionPending||scuttlingPending;
    const blockedReason=missionPending?'Resolve the mandatory mission Strategy Phase rule before continuing.':scuttlingPending?'Confirm the Macrocyte Warrior setup before continuing.':'';
    const gambitChecklistItem=isPvpMode()?'Review optional Strategic Gambits.':'Resolve applicable Strategic Gambits.';
    return `${completeFromActions?'':strategyProgressHtml('actions')}<h2 id="strategy-step-heading">Resolve Strategy Phase Actions</h2><div class="strategy-phase-guide"><h3>Strategy Phase Checklist</h3><ol><li>Generate Command Points as required.</li><li>Play any Strategic Ploys.</li><li>Resolve abilities and mission rules.</li><li>${gambitChecklistItem}</li></ol></div>${actionsHtml||'<p class="strategy-empty-message">No additional guided Strategy Phase actions are required.</p>'}${strategyNavigationHtml({continueId:completeFromActions?'completeStrategyFromActions':'continueStrategyEvents',continueLabel:completeFromActions?'Strategy Phase Complete':'Continue to Tomb World Events',disabled:actionsBlocked,disabledReason:blockedReason})}`;
  }

  function strategyEventsStepHtml(d){
    const presentation=strategyEventPresentation(d);
    const displayedEvents=presentation.events.filter((event,index)=>event.status!=='drawn'||index===d.eventIndex);
    const activeEffects=state.eventState.active||[];
    const unmatched=activeEffects.filter(active=>!displayedEvents.some(event=>strategyEventActiveEffect(event,[active]))).map(event=>`<div class="summary-box"><strong>${escapeHtml(presentSideTerminology(event.title))}</strong><br>${escapeHtml(presentSideTerminology(event.text))}</div>`).join('');
    const requirement=strategyEventRequirementLabel(d,presentation), summary=strategyEventSummary(presentation);
    const hasEvents=presentation.required||presentation.cardsDrawn||unmatched;
    const content=hasEvents?`${requirement?`<p class="strategy-event-requirement">${escapeHtml(presentSideTerminology(requirement))}</p>`:''}<p class="strategy-event-summary" aria-label="${escapeHtml(presentSideTerminology(summary.accessible))}">${escapeHtml(presentSideTerminology(summary.visible))}</p>${displayedEvents.map(event=>strategyEventHtml(event,activeEffects)).join('')}${unmatched?`<h3 class="strategy-section-heading">Other Active Event Effects</h3>${unmatched}`:''}`:'<div class="summary-box"><strong>No Tomb World Event</strong><p>No Tomb World event is required during this Strategy Phase.</p></div>';
    const blocked=!canLeaveStrategyEvents();
    return `${strategyProgressHtml('events')}<h2 id="strategy-step-heading">Resolve Tomb World Events</h2>${content}${strategyNavigationHtml({backId:'backStrategyActions',backLabel:'Back to Strategy Actions',continueId:'continueStrategyReview',continueLabel:'Continue to Reinforcements',disabled:blocked,disabledReason:blocked?'Resolve the required Tomb World event or redraw before continuing.':''})}`;
  }

  function reinforcementPlacementPortrait(npo){
    const artwork=experimentalNecronPortraitSvg(npo,`reinforcementPlacement-${npo.id}`,'reinforcement-placement-artwork');
    return artwork?`<span class="reinforcement-placement-portrait" aria-hidden="true">${artwork}</span>`:'';
  }

  function strategyReviewStepHtml(d){
    const deployingNpos=sortedNposForDisplay((state.reinforcementState.operativeIds||[]).map(id=>state.roster.find(npo=>npo.id===id)).filter(Boolean));
    const deployedNpos=deployingNpos.filter(npo=>npo.reinforcement?.placementConfirmed);
    const pendingNpos=deployingNpos.filter(npo=>!npo.reinforcement?.placementConfirmed);
    const blockedCount=state.reinforcementState.blocked||d.blocked||0;
    const capacityBlocked=state.reinforcementState.blockedByCapacity||0;
    const inventoryBlocked=state.reinforcementState.blockedByInventory||0;
    const blockedReason=reinforcementBlockedReason(capacityBlocked,inventoryBlocked,blockedCount);
    const deployedSection=deployedNpos.length?`<div class="reinforcement-deployed"><h3>${deployedNpos.length} ${escapeHtml(deployedNpos.length===1?opponentSingularLabel():opponentPluralLabel())} deployed</h3><ul class="reinforcement-list">${deployedNpos.map(npo=>`<li>${escapeHtml(npoName(npo))}</li>`).join('')}</ul></div>`:'';
    const canGuide=reconTrackingEnabled()&&!state.reinforcementState.manualPlacement&&pendingNpos.length&&pendingNpos.every(n=>!isHumanNpoReplacementPending(n)&&(!isCrownworldTomb()||n.type!==TOMB_CRAWLER_TYPE||state.variantState.crownworldFirstCrawlerConsumed));
    const guideButton=canGuide?'<button type="button" id="guideWave" class="btn primary">Show Placement Map</button>':'';
    const pendingSection=canGuide?`<div class="reinforcement-pending"><h3>Get reinforcements ready</h3><p>Keep these models off the board until the map shows where to place them.</p><ul class="reinforcement-list">${pendingNpos.map(npo=>`<li class="check-row reinforcement-placement-row has-portrait"><span>${npo.physicalReuse?'Reuse ':''}${escapeHtml(npoName(npo))} · ${escapeHtml(npoWeapon(npoDefinition(npo.type),npo.weaponId)?.name||npo.weaponId)}</span>${reinforcementPlacementPortrait(npo)}</li>`).join('')}</ul>${guideButton}</div>`:pendingNpos.length?`<div class="reinforcement-pending"><h3>Deploy ${pendingNpos.length} ${escapeHtml(pendingNpos.length===1?opponentSingularLabel():opponentPluralLabel())}</h3><ul class="reinforcement-list">${pendingNpos.map(npo=>`<li>${escapeHtml(npoName(npo))}</li>`).join('')}</ul><p>Deploy ${pendingNpos.length===1?`this ${escapeHtml(opponentSingularLabel())}`:`these ${escapeHtml(opponentPluralLabel())}`} onto the battlefield using the Tomb World reinforcement rules.</p></div>`:'';
    const retryBlocked=canRetryBlockedReinforcements()?'<div class="wizard-actions"><button type="button" class="btn secondary" id="retryBlockedReinforcements">Retry Reinforcements</button></div>':'';
    const reinforcementCard=deployingNpos.length||blockedCount
      ? `<section class="card reinforcement-card" aria-live="polite"><p class="eyebrow">REINFORCEMENTS</p>${canGuide||!pendingNpos.length?'':'<p>The Guide automatically determined and generated this Turning Point’s reinforcements. Place the generated models using the instructions below.</p>'}${deployedSection}${pendingSection}${blockedCount?`<div class="reinforcement-blocked" role="status"><h3>${deployingNpos.length?`${blockedCount} additional reinforcement${blockedCount===1?'':'s'} could not be deployed`:'No reinforcements could be deployed'}</h3><p>${blockedReason}</p></div>`:''}${retryBlocked}</section>`
      : '<div class="summary-box strategy-empty-message">The Guide automatically determined that no reinforcements were generated this Turning Point.</div>';
    const placements=canGuide?'':deployingNpos.map(npo=>{const portrait=reinforcementPlacementPortrait(npo);return `<label class="check-row reinforcement-placement-row${portrait?' has-portrait':''}"><input type="checkbox" data-reinforcement-placement="${escapeHtml(npo.id)}" aria-label="Confirm placement for ${escapeHtml(npoName(npo))}" ${npo.reinforcement?.placementConfirmed?'checked':''}><span><strong>${escapeHtml(npoName(npo))} · ${escapeHtml(npoWeapon(npoDefinition(npo.type),npo.weaponId)?.name||npo.weaponId)}</strong>${isHumanNpoReplacementPending(npo)?`<span class="field"><span>Choose NPO</span><select aria-label="Choose replacement for ${escapeHtml(npoName(npo))}" data-reinforcement-replacement="${escapeHtml(npo.id)}">${npo.replacementOptions.map(type=>`<option value="${escapeHtml(type)}">${escapeHtml(type)}</option>`).join('')}</select></span>`:''}<small>${npo.reinforcement?.placementConfirmed?'Placement confirmed.':'Roll a D6 to select one of the six hatchways, open or closed. Set up with a Conceal order within control range of its access point or as close as possible. Avoid enemy control range if possible, then confirm.'}</small></span>${portrait}</label>`;}).join('');
    const showStatTooltips=window.matchMedia('(min-width:601px) and (hover:hover) and (pointer:fine)').matches;
    const tooltipAttrs=text=>showStatTooltips?` tabindex="0" data-tooltip="${text}"`:'';
    const infoDot=showStatTooltips?'<span class="info-dot">i</span>':'';
    const battlefield=`<section class="battlefield-state-section" aria-labelledby="battlefield-state-heading"><h3 id="battlefield-state-heading" class="strategy-section-heading">Current Battlefield State</h3><div class="stat-grid strategy-stat-grid"><div class="stat tooltip-stat"${tooltipAttrs('Threat rises from loud or aggressive actions. Higher Threat can increase the Grade, reinforcements, and Tomb World events.')}><small>THREAT LEVEL ${infoDot}</small><strong>${state.threat}</strong></div><div class="stat tooltip-stat"${tooltipAttrs('Grade 0–3 is derived from Threat and determines reinforcement pressure and some events.')}><small>GRADE LEVEL ${infoDot}</small><strong>${threatGrade()}</strong></div><div class="stat tooltip-stat"${tooltipAttrs(`The number of living ${opponentPluralLabel()} that are Ready and may still activate during this Turning Point.`)}><small>${escapeHtml(opponentPluralLabel())} Ready ${infoDot}</small><strong>${readyNpos().length}</strong></div></div></section>`;
    const unresolved=!canLeaveStrategyEvents();
    const blocked=!canCompleteStrategyPhase();
    const warning=unresolved?'<div class="summary-box strategy-warning"><strong>Event resolution is incomplete.</strong><p>Return to Tomb World Events and finish the required event transaction.</p></div>':'';
    const placementChecklist=deployingNpos.length?placements&&`<div class="checklist">${placements}</div>`:'';
    const reinforcementContent=`${placementChecklist}${reinforcementCard}`;
    const reason=canGuide?'Confirm the reinforcement positions on the map to continue.':state.reinforcementState.status==='placement'?'Confirm every reinforcement placement before completing the Strategy Phase.':missionStrategyPending()?'Resolve the mandatory mission Strategy Phase rule before completing the Strategy Phase.':unresolved?'Resolve the required Tomb World event or redraw before completing the Strategy Phase.':'';
    return `${strategyProgressHtml('review')}<h2 id="strategy-step-heading">Deploy Reinforcements and Review</h2>${warning}${reinforcementContent}${battlefield}${strategyNavigationHtml({backId:'backStrategyEvents',backLabel:'Back to Tomb World Events',continueId:'continueStrategy',continueLabel:'Strategy Phase Complete',disabled:blocked,disabledReason:reason})}`;
  }

  function reinforcementBlockedReason(capacityBlocked,inventoryBlocked,totalBlocked){
    if(capacityBlocked&&inventoryBlocked)return 'The battlefield limit was reached and no eligible physical NPO models remain.';
    if(capacityBlocked)return `The battlefield limit of ${MAX_NPOS} NPOs was reached.`;
    if(inventoryBlocked)return 'No eligible physical NPO models remain in the Tomb World inventory.';
    return totalBlocked?`The battlefield limit of ${MAX_NPOS} NPOs was reached.`:'';
  }

  function strategyCard(){
    const d=state.strategyData||{};
    if(state.strategyStage==='mission-ready')return `<section class="next-card"><span class="phase">STRATEGY PHASE · READY STEP</span><h2>Mission event pending</h2><p>Complete the mission Ready-step event before initiative is determined.</p><button class="btn primary big-action" id="retryMissionReady">Continue Mission Event</button></section>`;
    if(['initiative','event'].includes(state.strategyStage))return `<section class="next-card"><span class="phase">STRATEGY PHASE</span><h2>Resume Strategy Phase</h2><p>The Guide paused during initiative or event resolution. Resume from saved progress. Dice results already recorded will not be rerolled.</p><button class="btn primary big-action" id="retryStrategyDice">Continue Strategy Phase</button></section>`;
    if(state.strategyStage!=='summary')return '';
    const step=strategyViewStep(d);
    return `<section class="next-card strategy-step">${step==='actions'?strategyActionsStepHtml(d):step==='events'?strategyEventsStepHtml(d):strategyReviewStepHtml(d)}</section>`;
  }

  function prepareMazeClosures(event){
    const terrain=state.reconTerrain;
    if(!reconTrackingEnabled()||terrain?.missionId!==state.missionId||!Array.isArray(terrain?.openDoors)){
      delete event.mazePlan;
      return null;
    }
    const signature=[state.missionId,event.openHatchwayLimit,...terrain.openDoors.slice().sort((a,b)=>a-b)].join(':');
    if(event.mazePlan?.signature===signature)return event.mazePlan.targets;
    const targets=window.TombWorldReconTracking.mazeClosures(battlefieldNumber(),terrain.openDoors,event.openHatchwayLimit);
    if(!targets)return null;
    event.mazePlan={signature,targets};
    save();
    return targets;
  }

  function strategyEventHtml(event,activeEffects=state.eventState.active||[]){
    const title=event.title||event[0],description=event.text||event.description||event[1];
    if(event.type!=='tomb-world-event')return `<div class="summary-box"><strong>${escapeHtml(title)}</strong><br>${escapeHtml(description)}</div>`;
    const isRelocation=event.definitionId==='transdimensional-relocation';
    if(isRelocation&&event.status==='drawn')prepareTransdimensionalRelocation(event);
    const guidedWarrior=event.status==='drawn'&&guideAwakenedWarrior(event);
    const closures=event.status==='drawn'&&event.definitionId==='maze-reforms'?prepareMazeClosures(event):null;
    const displayDescription=closures
      ? closures.length?'Close only the marked openings, then confirm. D3 roll '+event.openHatchwayLimit+'.':'No breach points or hatchways are open. Draw another event.'
      : guidedWarrior?'Set aside one Necron Warrior. Keep it off the board until the map shows its position beside a wall end. Verify the sculpted Warrior is there before confirming.':isRelocation&&['drawn','resolved'].includes(event.status)&&event.resolution?.playerOperativeIds?.length===2
      ? transdimensionalRelocationSelectionSummary()
      : description;
    const eventHeader=`<div class="tomb-world-event-header"><span class="tomb-world-event-icon" aria-hidden="true"><svg
  class="tomb-world-event-anomaly-icon"
  viewBox="0 0 32 32"
  width="32"
  height="32"
  fill="none"
  xmlns="http://www.w3.org/2000/svg"
  aria-hidden="true"
  focusable="false"
>
  <!-- Outer broken energy ring -->
  <path
    d="M16 3.5A12.5 12.5 0 0 1 27.7 11.6"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
  />
  <path
    d="M28.3 16A12.3 12.3 0 0 1 20.8 27.3"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
  />
  <path
    d="M15.8 28.5A12.5 12.5 0 0 1 4.2 20.3"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
  />
  <path
    d="M3.7 15.8A12.2 12.2 0 0 1 11.2 4.6"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
  />
  <!-- Inner anomaly core -->
  <circle
    cx="16"
    cy="16"
    r="4.25"
    stroke="currentColor"
    stroke-width="2"
  />
  <!-- Energy spokes -->
  <path
    d="M16 7.25V11.5"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
  />
  <path
    d="M16 20.5V24.75"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
  />
  <path
    d="M7.25 16H11.5"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
  />
  <path
    d="M20.5 16H24.75"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
  />
  <!-- Necron-like floating shards -->
  <path
    d="M9.4 8.9L11.9 8.2L11.2 10.7L9.4 8.9Z"
    fill="currentColor"
  />
  <path
    d="M22.7 9.4L24.9 11.2L22.3 11.8L22.7 9.4Z"
    fill="currentColor"
  />
  <path
    d="M22.8 22.6L20.4 23.5L21.1 20.9L22.8 22.6Z"
    fill="currentColor"
  />
  <path
    d="M9.1 22.1L7.2 20.3L9.8 19.8L9.1 22.1Z"
    fill="currentColor"
  />
  <!-- Center singularity -->
  <circle
    cx="16"
    cy="16"
    r="1.45"
    fill="currentColor"
  />
</svg></span><span class="tomb-world-event-label">TOMB WORLD EVENT</span></div>`;
    const activeEffect=event.status==='resolved'?strategyEventActiveEffect(event,activeEffects):null;
    const statusLabels={drawn:'PENDING',resolved:activeEffect?'RESOLVED • ACTIVE':'RESOLVED',redrawn:'REDRAWN'};
    const activeLabel=activeEffect?.expiresAfterTurningPoint!==undefined?'Resolved and active until the end of the Turning Point':'Resolved and active';
    const statusLabel=statusLabels[event.status]||escapeHtml(event.status).toUpperCase();
    const resolvedHeadingId=isRelocation&&event.status==='resolved'?' id="resolved-transdimensional-relocation-heading"':'';
    const eventDetails=`${eventHeader}<div class="tomb-world-event-heading"><h3 class="tomb-world-event-title"${resolvedHeadingId}>${escapeHtml(presentSideTerminology(title))}</h3><span class="strategy-event-status" data-event-status="${escapeHtml(event.status)}"${activeEffect?` data-event-active="true" aria-label="${activeLabel}"`:''}>${statusLabel}</span></div><div class="tomb-world-event-effect"><div class="tomb-world-event-effect-label">Effect</div><p class="tomb-world-event-description">${escapeHtml(presentSideTerminology(displayDescription))}</p></div>`;
    if(event.status!=='drawn'){
      const cardStatusClass=event.status==='redrawn'?' tomb-world-event-card--redrawn':'';
      return `<div class="summary-box strategy-event tomb-world-event-card${cardStatusClass}" aria-live="polite">${eventDetails}<div class="event-resolution">${escapeHtml(presentSideTerminology(event.result||'Complete'))}</div></div>`;
    }
    if(closures){
      const names=closures.map(t=>(t.label.startsWith('B')?'Breach point ':'Hatchway ')+t.label).join(' · ');
      const controls=closures.length
        ? `<p><strong>${escapeHtml(names)}</strong></p><canvas id="mazeMap" role="img" aria-label="Close ${escapeHtml(names)}" style="display:block;width:100%;height:auto;margin:12px 0;border-radius:10px"></canvas><button type="button" class="btn primary" id="resolveStrategyEvent">Confirm Closures</button>`
        : '<button type="button" class="btn primary" id="redrawStrategyEvent">Draw Another Event</button>';
      return `<div class="summary-box strategy-event tomb-world-event-card">${eventDetails}<div class="event-controls">${controls}</div></div>`;
    }
    if(isRelocation){
      const selected=event.resolution?.playerOperativeIds||[];
      if(selected.length!==2)return `<div class="summary-box strategy-event tomb-world-event-card" aria-live="polite">${eventDetails}<div class="event-resolution">Another event card is being drawn because fewer than two ${escapeHtml(playerSideLabel())} operatives are on the battlefield.</div></div>`;
      const names=selected.map(playerName);
      const accessibleNames=names.join(' and ');
      return `<div class="summary-box strategy-event tomb-world-event-card" aria-live="polite" aria-label="Transdimensional Relocation. Operatives to swap: ${escapeHtml(accessibleNames)}.">${eventDetails}<div class="event-resolution"><h4 id="transdimensional-relocation-selection-heading">OPERATIVES TO SWAP</h4><ol>${names.map(name=>`<li>${escapeHtml(name)}</li>`).join('')}</ol><p>Remove both operatives from the killzone. Set each operative up in the other operative’s previous position.</p><p>Keep their wounds, order, Ready or Expended state, and all other statuses unchanged.</p></div><div class="event-controls"><button type="button" class="btn primary" id="resolveStrategyEvent" aria-label="Confirm positions swapped for ${escapeHtml(accessibleNames)}">Confirm Positions Swapped</button></div></div>`;
    }
    const labels={
      'awakened-warrior':guidedWarrior?'Show Placement Map':'Confirm Necron Warrior Placement',
      'chittering-drone':'Confirm Scarab Placement',
      'flesh-hunger':'Confirm Flesh Hunger',
      'maze-reforms':'Confirm Terrain Changes'
    };
    const hasScarabChoices=event.execution.type==='chittering-drone'&&Array.isArray(event.eligibleNpoIds)&&event.eligibleNpoIds.length>1;
    const scarabGuide=event.execution.type==='chittering-drone'
      ? `<div class="event-resolution event-guide-action"><h4>GUIDE ACTION</h4><p>${hasScarabChoices?'Multiple wounded Canoptek Scarab Swarms are eligible. Choose one below. The Guide will automatically restore the selected swarm to full wounds.':`No wounded Canoptek Scarab Swarms are currently on the battlefield. Set up one Ready Canoptek Scarab Swarm with a Conceal order using the event card's placement instructions, then confirm below.`}</p></div>`:'';
    const scarabChoices=hasScarabChoices
      ? `<div class="field"><label for="eventNpoSelect">Wounded Scarab Swarm</label><select id="eventNpoSelect"><option value="">Select a Scarab Swarm...</option>${sortedNposForDisplay(event.eligibleNpoIds.map(id=>activeNpos().find(item=>item.id===id)).filter(Boolean)).map(n=>`<option value="${escapeHtml(n.id)}">${escapeHtml(npoName(n))} — ${n.wounds} of ${n.maxWounds} wounds</option>`).join('')}</select></div>`:'';
    const fleshChoices=event.execution.type==='flesh-hunger'&&event.eligibleNpoIds?.length&&isPvpMode()
      ? `<div class="field"><label for="eventNpoSelect">Flayed One</label><select id="eventNpoSelect">${event.eligibleNpoIds.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(npoName(activeNpos().find(npo=>npo.id===id)))}</option>`).join('')}</select></div><div class="field"><label for="eventFreeMovement">Free movement</label><select id="eventFreeMovement"><option>Charge</option><option>Reposition</option></select></div>`:'';
    const fleshGuide=event.execution.type==='flesh-hunger'?`<div class="event-resolution event-guide-action"><h4>GUIDE ACTION</h4><p>${event.eligibleNpoIds?.length?'Perform the selected free Charge or Reposition towards the closest Player operative. This costs 0 AP, starts no activation, and grants no attack.':`Random hatchway: ${escapeHtml(event.placementHatchway||'pending')}. Set up the Flayed One Ready with a Conceal order, wholly within NPO territory. Put the hatchway access point within its Control Range; if impossible, place it as close as possible and within Control Range of a Player operative if possible.`}</p></div>`:'';
    const awakenedOptions=event.execution.type==='awakened-warrior'&&isPvpMode()
      ? replaceEventGeneratedNpo({type:'Necron Warrior',source:'event'}).replacementOptions|| (isCrownworldTomb()?['Necron Warrior','Lychguard']:[])
      : [];
    const awakenedChoices=awakenedOptions.length
      ? `<div class="field"><label for="eventReplacementChoice">Choose NPO</label><select id="eventReplacementChoice">${awakenedOptions.map(type=>`<option value="${escapeHtml(type)}">${escapeHtml(type)}</option>`).join('')}</select></div>${isCrownworldTomb()?'<div class="field" id="eventLychguardLoadoutField" hidden><label for="eventLychguardLoadout">Lychguard weapon</label><select id="eventLychguardLoadout"><option value="hyperphase-sword">Hyperphase sword</option><option value="warscythe">Warscythe</option></select></div>':''}`:'';
    if(hasScarabChoices)labels['chittering-drone']='Restore Selected Scarab Swarm';
    const impossibleControl=guidedWarrior?'<button type="button" class="btn secondary" id="redrawStrategyEvent">No Eligible Wall End or A2 Side · Draw Again</button>':event.execution.type==='maze-reforms'?'<button type="button" class="btn secondary" id="redrawStrategyEvent" aria-label="No valid terrain changes are possible; draw another Tomb World event card">No Valid Changes · Draw Again</button>':'';
    return `<div class="summary-box strategy-event tomb-world-event-card">${eventDetails}${scarabGuide}<div class="event-controls">${scarabChoices}${fleshGuide}${fleshChoices}${awakenedChoices}<button type="button" class="btn primary" id="resolveStrategyEvent" ${scarabChoices?'disabled':''}>${labels[event.definitionId]||labels[event.execution.type]||'Resolve Event'}</button>${impossibleControl}</div></div>`;
  }

  function activationTracker(){
    const activatedIds=new Set(state.playerActivatedIds||[]);
    const casualtyIds=new Set(state.playerCasualtyIds||[]);
    const playerRows=(state.playerRoster||[]).map(operativeId=>{
      const casualty=casualtyIds.has(operativeId);
      const activated=activatedIds.has(operativeId);
      const operativeState=playerOperativeState(operativeId);
      const status=operativeState.inPlay===false?(operativeState.offBoardReason==='escaped'?'ESCAPED':'OFF BOARD'):casualty?'ELIMINATED':activated?'ACTIVATED':'READY';
      const cls=operativeState.inPlay===false?'activated':casualty?'eliminated':activated?'activated':'ready';
      return `<button type="button" class="tracker-operative player ${cls}" data-player-operative="${operativeId}" title="Select ${escapeHtml(playerName(operativeId))} to mark it eliminated or restore it">
        <span>${escapeHtml(playerName(operativeId))}</span><span class="tracker-operative-status"><strong>${status}</strong></span>
      </button>`;
    }).join('');
    const npoRows=sortedNposForDisplay(trackerNpos()).map(n=>{
      const trackerStatus=npoTrackerStatus(n);
      return `<div class="tracker-operative npo ${trackerStatus.className}"><span>${escapeHtml(npoName(n))}</span><span class="tracker-operative-status"><strong>${trackerStatus.status}</strong></span></div>`;
    }).join('');
    return `<section class="card activation-tracker"><details class="activation-details">
      <summary><div><p class="eyebrow">ACTIVATION TRACKER</p><h3>${state.activationNumber} activations completed</h3></div></summary>
      <div class="activation-details-content">
      <div class="tracker-section">
        <small>${escapeHtml(selectedPlayerTeamName('Player'))} operatives</small>
        <p class="muted compact-copy">All selected operatives are listed, including eliminated operatives. Select a ${escapeHtml(playerSideLabel())} operative to mark it eliminated or restore it.</p>
        <div class="tracker-operative-grid">${playerRows||'<span class="muted">No player operatives selected</span>'}</div>
      </div>
      <div class="tracker-section">
        <small>${escapeHtml(opponentPluralLabel())}</small>
        <div class="tracker-operative-grid">${npoRows||`<span class="muted">No ${escapeHtml(opponentSingularLabel())} operatives generated</span>`}</div>
      </div>
      </div>
    </details></section>`;
  }

  function showPlayerOperativeStatus(operativeId){
    const battlefieldState=playerOperativeState(operativeId);
    if(battlefieldState.inPlay===false){showToast(`${playerName(operativeId)} is off the battlefield.`);return;}
    const casualties=new Set(state.playerCasualtyIds||[]);
    const eliminated=casualties.has(operativeId);
    const operativeName=playerName(operativeId);
    showModal(operativeName,`
      <p>This status carries across Turning Points and is reflected in the activation tracker and ${escapeHtml(playerSideLabel())} Ready count.</p>
      <div class="summary-box"><strong>Current status:</strong> ${eliminated?'Eliminated':'Active'}</div>
      <div class="wizard-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ${eliminated?'secondary':'danger'}" id="togglePlayerCasualty">${eliminated?'Restore Operative':'Mark Eliminated'}</button></div>`);
    $('#togglePlayerCasualty').onclick=()=>{
      const ids=new Set(state.playerCasualtyIds||[]);
      state.playerWounds=state.playerWounds||{};
      if(ids.has(operativeId)){
        ids.delete(operativeId);
        state.playerWounds[operativeId]=Number(playerDefinition(operativeId)?.wounds||0);
        log(`${operativeName} restored.`);
      }else{
        ids.add(operativeId);
        state.playerWounds[operativeId]=0;
        if(!state.playerActivatedIds.includes(operativeId))state.playerActivatedIds.push(operativeId);
        log(`${operativeName} eliminated.`);
      }
      state.playerCasualtyIds=[...ids];
      state.playerReady=playerOperativesRemaining();
      if(checkGameEnd())return;
      setNextActivation(state.nextSide||'npo');
      closeModal();
      save();
      render();
    };
  }

  function bindPlay(){
    const mazeMap=$('#mazeMap');
    if(mazeMap)window.TombWorldReconTracking.drawMazeClosures(mazeMap,state,battlefieldNumber(),currentEvent().mazePlan.targets);
    $('#dismissGradeMilestone')?.addEventListener('click',()=>{state.gradeMilestone=null;save();render();});
    $$('[data-player-operative]').forEach(button=>button.addEventListener('click',()=>showPlayerOperativeStatus(button.dataset.playerOperative)));
    $('#startTp')?.addEventListener('click',()=>void startTurningPoint());
    $('#guideWave')?.addEventListener('click',guideReinforcementWave);
    $$('[data-reinforcement-placement]').forEach(input=>input.addEventListener('change',()=>{if(!input.checked&&reconReinforcementReview?.token===state)reconReinforcementReview.reviewed.delete('n:'+input.dataset.reinforcementPlacement);confirmReinforcementPlacement(input.dataset.reinforcementPlacement,input.checked);}));
    $('#retryBlockedReinforcements')?.addEventListener('click',event=>{
      if(!canRetryBlockedReinforcements())return;
      event.currentTarget.disabled=true;
      processReinforcementStage({retryBlockedInventory:true});
      save();render();
    });
    $('#eventNpoSelect')?.addEventListener('change',e=>{$('#resolveStrategyEvent').disabled=!e.target.value;});
    $('#eventReplacementChoice')?.addEventListener('change',e=>{$('#eventLychguardLoadoutField')?.toggleAttribute('hidden',e.target.value!=='Lychguard');});
    $('#resolveStrategyEvent')?.addEventListener('click',event=>{
      const button=event.currentTarget;
      if(button.disabled)return;
      button.disabled=true;
      void resolveStrategyEvent(button).catch(error=>{console.error('[Strategy Event]',error);state.strategyStage='event';save();render();}).finally(()=>{if(button.isConnected&&state.strategyData?.eventPending)button.disabled=false;});
    });
    const pendingRelocation=currentEvent();
    const relocationVisible=strategyViewStep(state.strategyData)==='events'&&pendingRelocation?.definitionId==='transdimensional-relocation'&&pendingRelocation.status==='drawn';
    if(relocationVisible){
      if(validTransdimensionalRelocationSelection(pendingRelocation)){
        if(focusedRelocationInstanceId!==pendingRelocation.instanceId){
          focusedRelocationInstanceId=pendingRelocation.instanceId;
          requestAnimationFrame(()=>focusInitialDialogControl(app));
        }
      }
      else setTimeout(()=>{void redrawCurrentEvent('Transdimensional Relocation could not be resolved because fewer than two Player operatives were on the battlefield.').catch(error=>{console.error('[Strategy Event Redraw]',error);state.strategyStage='event';save();render();});},0);
    }else focusedRelocationInstanceId=null;
    $('#redrawStrategyEvent')?.addEventListener('click',async event=>{
      const button=event.currentTarget;
      if(button.disabled)return;
      button.disabled=true;
      try{if(!await redrawCurrentEvent(guideAwakenedWarrior(currentEvent())?'No eligible Warrior placement.':'No breach or open hatchway could be changed.'))button.disabled=false;}
      catch(error){console.error('[Strategy Event Redraw]',error);state.strategyStage='event';save();render();}
    });
    $('#continueStrategyEvents')?.addEventListener('click',()=>showStrategyViewStep('events','actions'));
    $('#completeStrategyFromActions')?.addEventListener('click',()=>{if(!strategyHasNoDownstreamWork()||!canCompleteStrategyPhase())return;beginFirefight(state.strategyData?.suggestedInitiative==='npo'?'npo':'player');});
    $('#backStrategyActions')?.addEventListener('click',()=>showStrategyViewStep('actions','events'));
    $('#continueStrategyReview')?.addEventListener('click',()=>showStrategyViewStep('review','events'));
    $('#backStrategyEvents')?.addEventListener('click',()=>showStrategyViewStep('events','review'));
    $('#continueStrategy')?.addEventListener('click',()=>{if(!canCompleteStrategyPhase()||scanReinforcementPositions())return;beginFirefight(state.strategyData?.suggestedInitiative==='npo'?'npo':'player');});
    $('#ceaselessScuttling')?.addEventListener('click',showCeaselessScuttling);
    $('#scuttlingSetup')?.addEventListener('click',confirmSoloCeaselessScuttlingSetup);
    $('#scuttlingNoLegalSetup')?.addEventListener('click',resolveCeaselessScuttlingWithoutSetup);
    $('#retryMissionReady')?.addEventListener('click',continueTurningPointStart);
    $('#retryStrategyDice')?.addEventListener('click',finishTurningPointStart);
    $('#playerActivation')?.addEventListener('click',()=>showPlayerActivation());
    const inlineDeathwatchPicker=$('#experimentalInlineDeathwatchPicker');
    if(inlineDeathwatchPicker)bindExperimentalDeathwatchRosterRail(inlineDeathwatchPicker);
    const inlineNecronPicker=$('#experimentalInlineNecronPicker');
    if(inlineNecronPicker)bindExperimentalNecronRosterRail(inlineNecronPicker);
    $('#npoActivation')?.addEventListener('click',showNpoSelection);
    $('#skipRemainingActivations')?.addEventListener('click',confirmSkipRemainingActivations);
    $('#missionHud')?.addEventListener('click',showMissionDetails);
    bindMissionProgressControls();
    $('#resolveAuspexCalibration')?.addEventListener('click',performAuspexCalibration);
    $('#resolvePendingAwakening')?.addEventListener('click',showAwakenedRoomSelector);
    $('#endChecked')?.addEventListener('change',e=>{$('#finishTp').disabled=!e.target.checked||Boolean(state.missionState?.pendingAwakening);});
    $('#finishTp')?.addEventListener('click',async()=>{
      if(state.missionState?.pendingAwakening)return;
      if(await executeMissionLifecycleHook('onTurningPointEnded')===null)return;
      log(`Turning Point ${state.turningPoint} completed.`);
      completeTurningPointCleanup();
      if(checkGameEnd('end-turning-point'))return;
      state.phase='between';
      save();render();
    });
    $('#newGameFromPlay')?.addEventListener('click',confirmNewGame);
    $('#threatHudToggle')?.addEventListener('click',()=>{threatAdjustOpen=!threatAdjustOpen;render();});
    $('#threatUp')?.addEventListener('click',()=>{setThreat(1,'Manual adjustment');save();render();});
    $('#threatDown')?.addEventListener('click',()=>{setThreat(-1,'Manual adjustment');save();render();});
  }

  let skipRemainingActivationsPending=false;
  function confirmSkipRemainingActivations(){
    if(skipRemainingActivationsPending)return;
    if(!canSkipRemainingActivations()){
      const active=activePlayerActivation();
      if(active&&state.nextSide==='player'){
        showModal('Activation in Progress',`<p>${escapeHtml(playerName(active.operativeId))} has an unfinished activation with recorded actions or a pending step. Resume and end this activation before skipping the remaining operatives.</p><div class="wizard-actions"><button type="button" class="btn ghost" data-close>Back</button><button type="button" class="btn primary" id="resumeActivationBeforeSkip">Resume Activation</button></div>`);
        $('#resumeActivationBeforeSkip').onclick=()=>{void resumeCheckpointedGameplayContext();};
      }
      return;
    }
    const side=state.nextSide;
    const sideName=activationSideName(side),otherName=activationSideName(side==='player'?'npo':'player');
    const models=activationModelLabel(side,{plural:true});
    const otherModels=side==='player'?'Necrons':`${otherName} operatives`;
    const readiness=side==='player'?'ready':'eligible';
    const activeSkip=side==='player'&&canSkipUnstartedPlayerActivation()
      ?` This includes ${escapeHtml(playerName(state.lastActivation.operativeId))}'s current, untouched activation; no actions will be recorded for it.`:'';
    showModal(`SKIP REMAINING ${models.toUpperCase()}?`,`<p>All remaining ${readiness} ${escapeHtml(models)} will be treated as finished for this Turning Point.${activeSkip} ${escapeHtml(otherModels)} may continue to activate.</p><div class="wizard-actions"><button type="button" class="btn ghost" data-close data-dialog-focus>BACK</button><button type="button" class="btn secondary" id="confirmSkipRemainingActivations">SKIP ${escapeHtml(sideName.toUpperCase())}</button></div>`);
    $('#confirmSkipRemainingActivations').onclick=skipRemainingActivations;
  }

  function skipRemainingActivations(){
    if(skipRemainingActivationsPending||!canSkipRemainingActivations())return false;
    skipRemainingActivationsPending=true;
    const side=state.nextSide;
    if(side==='player'){
      const unstartedId=canSkipUnstartedPlayerActivation()?state.lastActivation.operativeId:null;
      const unresolvedPlayerIds=remainingPlayerOperatives();
      if(unstartedId){
        state.lastActivation=null;
        log(`${playerName(unstartedId)}'s untouched activation skipped.`);
      }
      state.playerActivatedIds=[...new Set([...(state.playerActivatedIds||[]),...unresolvedPlayerIds])];
      state.playerReady=0;
    }else{
      readyNpos().forEach(npo=>{npo.ready=false;});
      state.activeNpoId=null;
    }
    state.activationFinishedForTurningPoint[side]=true;
    advanceAfterActivation(side);
    log(`Remaining ${activationModelLabel(side,{plural:true})} skipped.`);
    save();
    closeModal();
    render();
    skipRemainingActivationsPending=false;
    return true;
  }

  function showCeaselessScuttling(){
    if(!isPvpMode()||!ceaselessScuttlingEligible())return;
    const definition=npoDefinition('Canoptek Macrocyte Warrior');
    const loadoutHtml=`<div class="field"><label for="scuttlingLoadout">Loadout</label><select id="scuttlingLoadout">${definition.loadoutOptions.map(option=>`<option value="${escapeHtml(option.id)}">${escapeHtml(option.name)}</option>`).join('')}</select></div>`;
    showModal('A Ceaseless Scuttling',`<p>Select a supported loadout for the new operative instance, then confirm a valid setup wholly within the NPO drop zone.</p>${loadoutHtml}<label class="check-row"><input id="scuttlingPlacement" type="checkbox"><span>Valid NPO drop-zone setup location confirmed</span></label><div class="wizard-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="confirmScuttling" disabled>Confirm Setup</button></div>`);
    $('#scuttlingPlacement').onchange=()=>{$('#confirmScuttling').disabled=!$('#scuttlingPlacement').checked;};
    $('#confirmScuttling').onclick=()=>{
      const warrior=createCeaselessScuttlingWarrior($('#scuttlingLoadout').value);
      if(!warrior)return;
      state.activationHistory.unshift({side:'npo',label:npoName(warrior),action:'A Ceaseless Scuttling',loadout:warrior.weaponId,turningPoint:state.turningPoint,instanceId:warrior.id});
      save();closeModal();render();
    };
  }

  function confirmSoloCeaselessScuttlingSetup(){
    if(isPvpMode()||!ceaselessScuttlingEligible())return false;
    const warrior=createCeaselessScuttlingWarrior(ceaselessScuttlingSoloWeaponId());
    if(!warrior)return false;
    state.activationHistory.unshift({side:'npo',label:npoName(warrior),action:'A Ceaseless Scuttling',loadout:warrior.weaponId,turningPoint:state.turningPoint,instanceId:warrior.id});
    save();render();
    requestAnimationFrame(()=>{$('#continueStrategyEvents, #completeStrategyFromActions')?.focus();});
    return true;
  }

  function resolveCeaselessScuttlingWithoutSetup(){
    if(isPvpMode()||!ceaselessScuttlingEligible())return false;
    state.strategyData.ceaselessScuttlingTurningPoint=state.turningPoint;
    log('A Ceaseless Scuttling could not set up a Macrocyte Warrior because no legal NPO drop-zone location was available.');
    save();render();
    requestAnimationFrame(()=>{$('#continueStrategyEvents, #completeStrategyFromActions')?.focus();});
    return true;
  }

  let reconSetupFinishedFor=null;
  let reconCaptureCompletedFor=null;
  let reconLaunchError='';
  function recordReconLaunchError(error){reconLaunchError=String(error?.message||error||'Unknown error');console.warn('[Battlefield Recon] Capture unavailable.',error);}
  let turningPointStartInFlight=null;
  async function startTurningPoint({skipRecon=false}={}){
    if(state.phase!=='between'||turningPointStartInFlight===state)return;
    if(state.turningPoint===0&&reconTrackingEnabled()&&reconSetupFinishedFor!==state){
      if(!skipRecon){
        if(playerTeamLoadStatus==='loading'){showToast('Operative data is still loading.');return;}
        try{
          save();render();
          if(showReconTracking(null,true))return;
          throw new Error('Recon setup did not open');
        }catch(error){
          recordReconLaunchError(error);
          if(modal.open)closeModal();
          showToast('Battlefield Recon unavailable. Starting the game without it.');
        }
      }
      reconSetupFinishedFor=state;
    }
    const startState=state;
    turningPointStartInFlight=startState;
    try{
    state.turningPoint++;
    state.finalResolution={...state.finalResolution,pending:false,turningPointEnded:false,cleanupComplete:false};
    state.npoRuleState.reanimatedTargetIds=[];
    state.npoRuleState.incapacitationTriggers=[];
    if(missionEngine()?.type==='regroup')state.missionState={operativeChecks:{},lastCheckedTurningPoint:state.turningPoint};
    state.tpStartThreat=state.threat;
    state.tpStartGrade=threatGrade();
    state.tpStartDestroyedNpos=destroyedNpoCount();
    state.tpStartPlayerCasualties=(state.playerCasualtyIds||[]).length;
    state.gradeMilestone=null;
    state.playerReady=Math.max(0,state.playerCount-(state.playerCasualtyIds||[]).length);
    state.activationFinishedForTurningPoint={player:false,npo:false};
    state.playerActivated=0;state.npoActivated=0;state.activationNumber=0;state.activationHistory=[];state.playerActivatedIds=[];
    state.strategyData={grade:threatGrade(),reinforcements:[],actualReinforcements:0,blocked:0,event:null,playerRoll:null,npoRoll:null,initiativeRolls:[],suggestedInitiative:'player',missionReadyHooks:[],viewStep:'actions'};
    state.strategyPipeline={current:'ready',completed:[]};
    processReadyStep();
    const missionReadyCompleted=await applyMissionReadyHooks();
    if(!missionReadyCompleted){
      state.phase='strategy';state.strategyStage='mission-ready';state.nextSide='player';state.activeNpoId=null;
      save();render();return;
    }
    await finishTurningPointStart();
    }finally{
      if(turningPointStartInFlight===startState)turningPointStartInFlight=null;
    }
  }

  async function continueTurningPointStart(){
    if(!await applyMissionReadyHooks())return;
    await finishTurningPointStart();
  }

  async function finishTurningPointStart(){
    try{
      if(state.strategyPipeline.current==='initiative'){
        state.phase='strategy';state.strategyStage='initiative';state.nextSide='player';state.activeNpoId=null;
        state.strategyData.initiativeMode='pending';save();
        await determineInitiative();
      }
      if(state.strategyPipeline.current==='event'){
        state.phase='strategy';state.strategyStage='event';save();
        if(Array.isArray(state.strategyData.events))await beginCurrentEvent();
        else await processEventStage();
      }
      if(!state.strategyData.eventPending)processReinforcementStage();
    }catch(error){
      console.error('[Strategy Phase]',error);
      save();render();
      return false;
    }
    const {grade,reinforcements}=state.strategyData;
    state.phase='strategy';state.strategyStage='summary';state.nextSide='player';state.activeNpoId=null;
    log(`Turning Point ${state.turningPoint} started. Grade ${grade}; ${state.strategyData.eventPending?'reinforcements await event resolution':`${reinforcements.length} reinforcement(s)`}.`);
    save();render();
    return true;
  }

  function completeStrategyStage(stage,next){
    state.strategyPipeline.completed.push(stage);
    state.strategyPipeline.current=next;
  }

  function processReadyStep(){
    recycleUsedEvents();
    activeNpos().filter(npo=>!npo.dormant).forEach(npo=>{npo.ready=true;});
    completeStrategyStage('ready','mission-ready-hooks');
  }

  async function applyMissionReadyHooks(){
    const outcomes=await executeMissionLifecycleHook('onStrategyPhaseReadyStep',{phase:'strategy-ready'});
    if(outcomes===null)return false;
    if(outcomes)state.strategyData.missionReadyHooks.push(...outcomes.filter(outcome=>outcome.status==='completed'));
    completeStrategyStage('mission-ready-hooks','initiative');save();acknowledgeCurrentDiceRequest();
    return true;
  }

  async function determineInitiative(){
    await rollInitiative();
    completeStrategyStage('initiative','event');
  }

  async function processEventStage(){
    const d=state.strategyData;
    d.events=[];
    d.eventIndex=0;
    d.normalEventCount=normalStrategyEventCount({turningPoint:state.turningPoint,grade:d.grade,suggestedInitiative:d.suggestedInitiative,threat:state.threat});
    d.requiredEventCount=strategyEventCount(d);
    d.extremeEvent=battleDifficulty()==='extreme';
    d.eventRequirementTurningPoint=state.turningPoint;
    d.eventSlotsDrawn=0;
    for(let i=0;i<d.requiredEventCount;i++){
      const event=drawEvent();
      if(event){
        event.requiredBy=d.extremeEvent&&i===d.requiredEventCount-1?'extreme':i>=d.normalEventCount?'restless-tomb':'standard';
        d.eventSlotsDrawn++;
      }
    }
    d.event=d.events[0]||null;
    save();
    if(d.event){await beginCurrentEvent();return;}
    completeStrategyStage('event','reinforcement');
  }

  function eventRecord(card){
    const definition=eventDefinitions[card.definitionId];
    return {...card,type:'tomb-world-event',title:definition.title,text:definition.text,execution:{...definition.execution},duration:definition.duration,status:'drawn'};
  }

  function recycleUsedEvents(){
    const legalIds=new Set(eventDeckForVariant().map(card=>card.instanceId));
    state.eventState.available=(state.eventState.available||[]).filter(id=>legalIds.has(id));
    state.eventState.used=(state.eventState.used||[]).filter(id=>legalIds.has(id));
    for(const id of legalIds)if(!state.eventState.available.includes(id)&&!state.eventState.used.includes(id))state.eventState.available.push(id);
    const used=state.eventState.used||[];
    if(!used.length)return;
    state.eventState.available=[...new Set([...(state.eventState.available||[]),...used])];
    state.eventState.used=[];
  }

  function drawEvent(insertAt=null){
    if(!state.eventState.available.length)return null;
    const index=roll(state.eventState.available.length)-1;
    const instanceId=state.eventState.available.splice(index,1)[0];
    const card=eventDeckForVariant().find(candidate=>candidate.instanceId===instanceId);
    if(!card)return null;
    state.eventState.used.push(instanceId);
    const event=eventRecord(card);
    if(Number.isInteger(insertAt))state.strategyData.events.splice(insertAt,0,event);
    else state.strategyData.events.push(event);
    return event;
  }

  function drawReplacementEvent(originalEvent,insertAt){
    const available=state.eventState.available||[],used=state.eventState.used||[];
    let pool=available.filter(instanceId=>instanceId!==originalEvent.instanceId);
    let recycling=false;
    if(!pool.length){
      pool=[...new Set([...available,...used])].filter(instanceId=>instanceId!==originalEvent.instanceId);
      recycling=true;
    }
    const variantDeck=eventDeckForVariant();
    const validPool=pool.filter(instanceId=>variantDeck.some(card=>card.instanceId===instanceId));
    if(!validPool.length)return null;
    const instanceId=validPool[roll(validPool.length)-1];
    const card=variantDeck.find(candidate=>candidate.instanceId===instanceId);
    if(!card)return null;
    if(recycling){
      state.eventState.available=[...new Set([...available,...used])].filter(id=>id!==instanceId);
      state.eventState.used=[instanceId];
    }else{
      state.eventState.available=available.filter(id=>id!==instanceId);
      if(!used.includes(instanceId))state.eventState.used=[...used,instanceId];
    }
    const replacement=eventRecord(card);
    state.strategyData.events.splice(insertAt,0,replacement);
    return replacement;
  }

  function currentEvent(){return state.strategyData?.events?.[state.strategyData.eventIndex||0]||null;}

  function narrateAcceptedEvent(event){
    void TombWorldNarration.playEvent(event.definitionId,event.instanceId);
  }

  function narrateVisibleStrategyEvents(){
    const d=state.strategyData;
    if(state.phase!=='strategy'||state.strategyStage!=='summary'||strategyViewStep(d)!=='events'||!$('.strategy-event'))return;
    const events=Array.isArray(d?.events)?d.events:[];
    const acceptedCount=Math.min(events.length,(d.eventIndex||0)+(d.eventPending?1:0));
    events.slice(0,acceptedCount).filter(event=>event.status!=='redrawn').forEach(narrateAcceptedEvent);
  }

  async function beginCurrentEvent(){
    const d=state.strategyData,event=currentEvent();
    d.event=event;
    if(!event){
      d.eventPending=false;
      completeStrategyStage('event','reinforcement');
      processReinforcementStage();
      return;
    }
    const type=event.execution.type;
    if(type==='transdimensional-relocation'){
      if(!prepareTransdimensionalRelocation(event)){
        await redrawCurrentEvent('Transdimensional Relocation could not be resolved because fewer than two Player operatives were on the battlefield.');
        return;
      }
      d.eventPending=true;
      save();
      return;
    }
    if(type==='subjugation-glyphs'){
      const transaction=eventTransaction(`event:${event.instanceId}:${state.turningPoint}`,{definitionId:event.definitionId,selections:[],rolls:[]});
      if(!transaction.committed){
        const eligible=(state.playerRoster||[]).filter(id=>!state.playerCasualtyIds.includes(id)&&playerOperativeState(id).inPlay!==false);
        const remaining=eligible.filter(id=>!transaction.selections.includes(id));
        while(remaining.length||transaction.pendingOperativeId){
          let operativeId=transaction.pendingOperativeId;
          if(!operativeId){const selectedIndex=roll(remaining.length)-1;operativeId=remaining.splice(selectedIndex,1)[0];}
          transaction.pendingOperativeId=operativeId;save();
          const requestKey=diceRequestKey('event',event.instanceId,'subjugation-glyphs',operativeId);
          if(state.pendingDice?.status==='committed'&&state.pendingDice.requestKey!==requestKey)acknowledgeCurrentDiceRequest();
          const [die]=await requestDiceResults({count:1,sides:6,title:'SUBJUGATION GLYPHS',instruction:'Roll 1D6 on the tabletop and enter the result.',rollerLabel:playerName(operativeId),requestKey,resumeKind:'event',resumeData:{eventInstanceId:event.instanceId,operativeId}});
          const baseApl=Number(playerDefinition(operativeId)?.apl||3),apl=effectivePlayerApl(operativeId,baseApl);
          transaction.selections.push(operativeId);transaction.rolls.push(die);delete transaction.pendingOperativeId;
          save();
          if(die>apl){
            const modifierId=`subjugation-glyphs:${event.instanceId}:${operativeId}`;
            if(!state.eventState.playerAplModifiers.some(item=>item.id===modifierId))state.eventState.playerAplModifiers.push({id:modifierId,sourceId:event.instanceId,targetId:operativeId,ruleId:'subjugation-glyphs',amount:-1,expires:null});
            transaction.affectedOperativeId=operativeId;
            break;
          }
        }
        transaction.committed=true;save();acknowledgeCurrentDiceRequest();
      }
      const tested=transaction.selections.map((id,index)=>`${playerName(id)} rolled ${transaction.rolls[index]}`).join('; ');
      await completeCurrentEvent(`${tested||'No eligible operatives.'}${transaction.affectedOperativeId?`; ${playerName(transaction.affectedOperativeId)} suffers -1 APL.`:'; no operative was affected.'}`);
      return;
    }
    if(type==='living-metal-flux'){
      const restored=[],wounded=sortedNposForDisplay(activeNpos().filter(npo=>npo.wounds<npo.maxWounds));
      const transaction=eventTransaction(`event:${event.instanceId}:${state.turningPoint}`,{definitionId:event.definitionId,selections:[],rolls:[]});
      const committed=[];
      for(const npo of wounded){
        const committedIndex=transaction.selections.indexOf(npo.id);
        let die=transaction.rolls[committedIndex];
        if(!Number.isInteger(die)){
          const requestKey=diceRequestKey('event',event.instanceId,'living-metal-flux',npo.id);
          if(state.pendingDice?.status==='committed'&&state.pendingDice.requestKey!==requestKey)acknowledgeCurrentDiceRequest();
          [die]=await requestDiceResults({count:1,sides:3,title:'LIVING METAL FLUX',instruction:'Roll 1D3. This model regains D3 + 2 wounds.',rollerLabel:npoName(npo),requestKey,resumeKind:'event',resumeData:{eventInstanceId:event.instanceId,npoId:npo.id}});
          transaction.selections.push(npo.id);transaction.rolls.push(die);
          save();
        }
        committed.push({npo,die});
      }
      committed.forEach(({npo,die})=>{
        const amount=die+2,before=npo.wounds;
        npo.wounds=Math.min(npo.maxWounds,npo.wounds+amount);
        restored.push({npo,die,result:`${npoName(npo)} rolled ${die}: ${before}→${npo.wounds}`});
      });
      const summary=sortedNposForDisplay(restored.map(entry=>entry.npo))
        .map(npo=>restored.find(entry=>entry.npo===npo).result)
        .join('; ');
      transaction.committed=true;save();acknowledgeCurrentDiceRequest();
      await completeCurrentEvent(summary||'No wounded NPOs.');
      return;
    }
    if(type==='stirrings'){
      if(state.threat===15){await redrawCurrentEvent('Threat was already 15.');return;}
      setThreat(1,event.title);
      await completeCurrentEvent(`Threat increased to ${state.threat}.`);
      return;
    }
    if(type==='activate'){
      if(event.definitionId==='enforcer-of-the-phaerons'&&!activeNpos().some(npo=>npo.type==='Royal Warden')){
        await redrawCurrentEvent('No living, deployed Royal Warden was in the killzone.');return;
      }
      if(!state.eventState.active.some(active=>active.instanceId===event.instanceId&&active.startedTurningPoint===state.turningPoint)){
        const definition=eventDefinitions[event.definitionId];
        state.eventState.active.push({...event,lifecycle:definition.lifecycle,handlerId:definition.handlerId,gameplayHooks:[...definition.gameplayHooks],automationType:definition.automationType,priority:definition.priority,startedTurningPoint:state.turningPoint,expiresAfterTurningPoint:state.turningPoint,status:'active'});
      }
      await completeCurrentEvent(eventDefinitions[event.definitionId]?.resultText||'Effect active until the end of this Turning Point.');
      return;
    }
    if(type==='chittering-drone'){
      const wounded=activeNpos().filter(npo=>npo.type==='Canoptek Scarab Swarm'&&npo.wounds<npo.maxWounds);
      if(wounded.length===1){const before=wounded[0].wounds;wounded[0].wounds=wounded[0].maxWounds;await completeCurrentEvent(`The Guide automatically restored ${npoName(wounded[0])} to full wounds (${before} → ${wounded[0].maxWounds}).`);return;}
      if(wounded.length>1){event.eligibleNpoIds=wounded.map(npo=>npo.id);d.eventPending=true;return;}
      if(activeNpos().length>=MAX_NPOS||!npoInventory()['Canoptek Scarab Swarm'].remaining){await redrawCurrentEvent('No Scarab Swarm could be set up.');return;}
    }
    if(type==='flesh-hunger'){
      const flayed=activeNpos().filter(npo=>npo.type==='Flayed One');
      if(flayed.length){event.eligibleNpoIds=flayed.map(npo=>npo.id);d.eventPending=true;return;}
      if(activeNpos().length>=MAX_NPOS){await redrawCurrentEvent('No Flayed One could be set up and none was available to move.');return;}
      event.placementHatchway=`Hatchway ${roll(6)}`;d.eventPending=true;return;
    }
    if(type==='maze-reforms'){
      const transaction=eventTransaction(`event:${event.instanceId}:${state.turningPoint}`,{definitionId:event.definitionId,rolls:[]});
      if(!Number.isInteger(transaction.rolls[0])){
        const requestKey=diceRequestKey('event',event.instanceId,'maze-reforms');
        const [die]=await requestDiceResults({count:1,sides:3,title:'THE MAZE REFORMS',instruction:'Roll 1D3 on the tabletop and enter the result.',requestKey,resumeKind:'event',resumeData:{eventInstanceId:event.instanceId}});
        transaction.rolls=[die];
        transaction.committed=true;save();acknowledgeDiceRequest(requestKey);
      }
      event.openHatchwayLimit=transaction.rolls[0];
      const closures=prepareMazeClosures(event);
      if(closures?.length===0){await redrawCurrentEvent('No breach points or hatchways were open.');return;}
      event.text=`Close one breach and up to ${event.openHatchwayLimit} open hatchway${event.openHatchwayLimit===1?'':'s'}. If this cannot be resolved, draw another event card.`;
    }
    if(type==='awakened-warrior'&&currentTombWorldVariant().id==='standard'&&(activeNpos().length>=MAX_NPOS||!npoInventory(state.roster,{reuseEliminated:experimentalNpoMiniatureReuseEnabled()})['Necron Warrior'].remaining)){await redrawCurrentEvent('No Necron Warrior could be set up.');return;}
    if(type==='awakened-warrior'&&currentTombWorldVariant().id!=='standard'&&activeNpos().length>=MAX_NPOS){await redrawCurrentEvent('No eligible operative could be set up.');return;}
    d.eventPending=true;
  }

  async function completeCurrentEvent(result){
    const d=state.strategyData,event=currentEvent();
    if(!event)return;
    event.status='resolved';event.result=result;
    d.eventAction={eventId:event.instanceId,result};
    d.eventIndex=(d.eventIndex||0)+1;
    d.eventPending=false;
    const source=event.requiredBy==='extreme'?'Extreme difficulty':event.requiredBy==='restless-tomb'?'Restless Tomb minimum':'standard rules';
    log(`Turning Point ${state.turningPoint} · ${event.title} (${source}): ${result}`);
    save();
    await beginCurrentEvent();
  }

  async function redrawCurrentEvent(reason){
    const data=state.strategyData,event=currentEvent();
    if(!data||!event||event.status!=='drawn')return false;
    const eventIndex=data.eventIndex||0;
    const transactionId=`event-redraw:${state.turningPoint}:${event.instanceId}:${eventIndex}`;
    if(eventRedrawsInProgress.has(transactionId))return false;
    const existing=state.eventState.transactions?.[transactionId];
    if(existing&&typeof existing==='object'&&existing.committed&&existing.originalEventInstanceId===event.instanceId){
      const replacementIndex=data.events.findIndex(item=>item.instanceId===existing.replacementInstanceId);
      if(replacementIndex>=0){
        data.eventIndex=replacementIndex;
        data.event=data.events[replacementIndex];
        data.eventPending=data.event.status==='drawn';
        return false;
      }
    }
    eventRedrawsInProgress.add(transactionId);
    const replacement=drawReplacementEvent(event,eventIndex+1);
    if(!replacement){
      data.event=event;
      data.eventPending=true;
      state.eventState.transactions[transactionId]={
        transactionId,type:'event-redraw',turningPoint:state.turningPoint,
        originalEventInstanceId:event.instanceId,originalDefinitionId:event.definitionId,
        replacementInstanceId:null,reason,status:'failed',committed:false
      };
      log(`${event.title}: another event card could not be drawn; the redraw remains available.`);
      save();
      eventRedrawsInProgress.delete(transactionId);
      showModal('Another event card could not be drawn.',`<p>The event deck has no valid replacement card available. Try again or use the Game Menu to review the battle state.</p><div class="wizard-actions"><button type="button" class="btn primary" data-close>Return to Event</button></div>`);
      return false;
    }
    event.status='redrawn';event.result=reason;
    replacement.requiredBy=event.requiredBy;
    data.eventIndex=eventIndex+1;
    data.event=replacement;
    data.eventPending=true;
    state.eventState.transactions[transactionId]={
      transactionId,type:'event-redraw',turningPoint:state.turningPoint,
      originalEventInstanceId:event.instanceId,originalDefinitionId:event.definitionId,
      replacementInstanceId:replacement.instanceId,reason,status:'committed',committed:true
    };
    log(`${event.title}: ${reason} Another event card was drawn.`);
    save();
    await beginCurrentEvent();
    save();
    eventRedrawsInProgress.delete(transactionId);
    render();
    return true;
  }

  function canRetryBlockedReinforcements(){
    const reinforcement=state.reinforcementState||{};
    return experimentalNpoMiniatureReuseEnabled()
      &&state.phase==='strategy'&&state.strategyStage==='summary'
      &&state.strategyPipeline?.completed?.includes('reinforcement')
      &&reinforcement.turningPoint===state.turningPoint
      &&reinforcement.status==='blocked'
      &&Number(reinforcement.blocked)>0
      &&Number(reinforcement.blockedByInventory)===Number(reinforcement.blocked)
      &&!(reinforcement.operativeIds||[]).length;
  }

  function processReinforcementStage({retryBlockedInventory=false}={}){
    if(retryBlockedInventory&&!canRetryBlockedReinforcements())return;
    if(state.strategyPipeline.completed.includes('reinforcement')&&!retryBlockedInventory)return;
    const reuseEliminated=experimentalNpoMiniatureReuseEnabled();
    const d=state.strategyData,reinforcements=[];
    let blocked=0;
    state.reinforcementState={turningPoint:state.turningPoint,status:'idle',operativeIds:[],blockedOperativeIds:[],blocked:0,blockedByCapacity:0,blockedByInventory:0};
    d.grade=threatGrade();
    if(reinforcementTriggered(d)||retryBlockedInventory&&state.turningPoint>1&&Number(d.grade)>0){
      const requested=gradeConfig(d.grade).reinforcements+(battleDifficulty()==='extreme'?1:0),slots=Math.max(0,MAX_NPOS-activeNpos().length),actual=Math.min(requested,slots);
      blocked=requested-actual;
      state.reinforcementState.blockedByCapacity=blocked;
      for(let i=0;i<actual;i++){
        const request=tombWorldVariantHook('reinforcementGeneration',randomReinforcement());
        const rr=resolveVariantNpoRequest(request,{transactionId:`reinforcement:${state.turningPoint}:${i}:${request?.type||'none'}`});
        if(!rr){blocked++;state.reinforcementState.blockedByInventory++;continue;}
        const type=rr.type;
        let n=reserveNpos().find(candidate=>candidate.type===type&&!state.reinforcementState.operativeIds.includes(candidate.id)&&!state.reinforcementState.blockedOperativeIds.includes(candidate.id));
        if(n){
          n.reinforcement={turningPoint:state.turningPoint,placementConfirmed:false};
          n.battlefieldState='reserve';n.deployed=false;n.dormant=false;n.ready=false;
          n.replacementOptions=rr.replacementOptions||null;n.replacementTransactionId=rr.replacementTransactionId||null;
        }else{
          if(!lowestAvailableNpoInstances(type,1,{reuseEliminated}).length){
            blocked++;state.reinforcementState.blockedByInventory++;
            continue;
          }
          n=createNpo(type,`${type} R${state.turningPoint}-${i+1}`,{weaponId:rr.weaponId,deployed:false,reuseEliminated,reinforcement:{turningPoint:state.turningPoint,placementConfirmed:false},replacementOptions:rr.replacementOptions,replacementTransactionId:rr.replacementTransactionId});
          if(!commitNpoRoster([...state.roster,n],'add a reinforcement')){blocked++;state.reinforcementState.blockedByInventory++;continue;}
          state.newIds.push(n.id);
        }
        if(state.startingNpoGeneration)state.startingNpoGeneration.reserveNpoIds=(state.startingNpoGeneration.reserveNpoIds||[]).filter(id=>id!==n.id);
        reinforcements.push(rr);
        state.reinforcementState.operativeIds.push(n.id);
      }
    }
    d.reinforcements=reinforcements;
    d.actualReinforcements=reinforcements.length;
    d.blocked=blocked;
    state.reinforcementState.blocked=blocked;
    state.reinforcementState.status=reinforcements.length?'placement':blocked?'blocked':'complete';
    if(!state.strategyPipeline.completed.includes('reinforcement'))completeStrategyStage('reinforcement','complete');
    state.strategyPipeline.current='complete';
  }

  function reinforcementTriggered(data=state.strategyData||{}){
    return state.strategyPipeline?.current==='reinforcement'&&state.turningPoint>1&&Number(data.grade)>0;
  }

  function confirmReinforcementPlacement(id,confirmed){
    applyReinforcementPlacement(id,confirmed);
  }
  function applyReinforcementPlacement(id,confirmed,batch=false){
    let npo=state.roster.find(item=>item.id===id&&state.reinforcementState.operativeIds.includes(item.id));
    if(!npo?.reinforcement)return;
    if(confirmed&&isHumanNpoReplacementPending(npo)){
      const selected=$$('[data-reinforcement-replacement]').find(select=>select.dataset.reinforcementReplacement===npo.id)?.value;
      npo=commitPvpNpoReplacement(npo,selected);
      if(!npo){showToast('That replacement could not be added.');save();render();return;}
      id=npo.id;
    }
    if(confirmed&&npo.type===TOMB_CRAWLER_TYPE&&!state.variantState.crownworldFirstCrawlerConsumed){
      const pair=setupCrownworldCrawlerPair(npo,`crownworld:reinforcement:${state.turningPoint}:${npo.id}`);
      if(pair.blocked){state.reinforcementState.blocked++;state.reinforcementState.blockedByCapacity++;showToast('The Royal Warden and Lychguard pair could not be set up within the 10-NPO limit.');save();render();return;}
      if(pair.replaced){
        pair.npos.forEach(created=>{created.reinforcement={turningPoint:state.turningPoint,placementConfirmed:true};});
        state.reinforcementState.operativeIds=state.reinforcementState.operativeIds.flatMap(operativeId=>operativeId===id?pair.npos.map(created=>created.id):[operativeId]);
        const complete=state.reinforcementState.operativeIds.every(operativeId=>state.roster.find(item=>item.id===operativeId)?.reinforcement?.placementConfirmed);
        state.reinforcementState.status=complete?'complete':'placement';
        save();render();return;
      }
    }
    npo.reinforcement.placementConfirmed=Boolean(confirmed);
    npo.deployed=npo.reinforcement.placementConfirmed;
    npo.battlefieldState=npo.deployed?'deployed':'reserve';
    npo.dormant=npo.deployed&&state.threat===0;
    npo.ready=npo.deployed&&!npo.dormant;
    const complete=state.reinforcementState.operativeIds.every(operativeId=>state.roster.find(item=>item.id===operativeId)?.reinforcement?.placementConfirmed);
    state.reinforcementState.status=complete?'complete':'placement';
    if(!batch){save();render();}
  }

  async function rollInitiative(){
    if(!state.strategyData)state.strategyData={};
    if(state.turningPoint===1){
      const side=missionFirstInitiative();
      state.strategyData.playerRoll=null;
      state.strategyData.npoRoll=null;
      state.strategyData.initiativeRolls=[];
      state.strategyData.suggestedInitiative=side;
      state.initiative=side;
      state.strategyData.initiativeMode='automatic';
      state.strategyData.initiativeReason='Mission-defined Turning Point 1 initiative';
      return;
    }
    const playerLabel=selectedPlayerTeamName();
    const rounds=Array.isArray(state.strategyData.initiativeRolls)?state.strategyData.initiativeRolls:[];
    state.strategyData.initiativeRolls=rounds;
    let p=state.strategyData.playerRoll,n=state.strategyData.npoRoll;
    while(true){
      const round=rounds.length+1;
      if(!isD6Result(p)){
        const requestKey=`initiative:tp${state.turningPoint}:round${round}:player`;
        [p]=await requestDiceResults({count:1,sides:6,title:'INITIATIVE',instruction:'Roll 1D6 and enter the result.',rollerLabel:playerLabel,requestKey,resumeKind:'strategy',resumeData:{turningPoint:state.turningPoint,side:'player',round}});
        state.strategyData.playerRoll=p;save();
        acknowledgeDiceRequest(requestKey);
      }
      if(!isD6Result(n)){
        const requestKey=`initiative:tp${state.turningPoint}:round${round}:necrons`;
        [n]=await requestDiceResults({count:1,sides:6,title:'INITIATIVE',instruction:'Roll 1D6 and enter the result.',rollerLabel:'Necrons',requestKey,resumeKind:'strategy',resumeData:{turningPoint:state.turningPoint,side:'necrons',round}});
        state.strategyData.npoRoll=n;save();
        acknowledgeDiceRequest(requestKey);
      }
      if(p!==n)break;
      rounds.push({playerRoll:p,npoRoll:n});
      state.strategyData.playerRoll=null;
      state.strategyData.npoRoll=null;
      p=null;n=null;save();
    }
    state.strategyData.suggestedInitiative=n>p?'npo':'player';
    state.initiative=state.strategyData.suggestedInitiative;
    state.strategyData.initiativeMode='rolled';
    state.strategyData.initiativeReason=null;
    save();
  }

  function beginFirefight(side){
    if(state.phase==='firefight')return state.nextSide;
    if(!['player','npo'].includes(side))throw new Error(`Invalid initiative side: ${side}`);
    state.initiative=side;
    state.phase='firefight';
    state.strategyStage=null;
    setNextActivation(side);
    log(`${side==='npo'?'NPOs':'Player'} begin the Firefight Phase with initiative.`);
    save();
    render();
    return state.nextSide;
  }

  function guideAwakenedWarrior(event){
    return event?.execution?.type==='awakened-warrior'&&reconTrackingEnabled()&&currentTombWorldVariant().id==='standard'&&!event.manualPlacement;
  }
  async function resolveStrategyEvent(button=null,placed=null){
    const event=currentEvent();
    if(state.phase!=='strategy'||state.strategyStage!=='summary'||!event||!state.strategyData.eventPending)return;
    let result='Tabletop effect confirmed.';
    if(event.execution.type==='transdimensional-relocation'){
      if(event.status!=='drawn'||event.resolution?.confirmed){if(button)button.disabled=false;return;}
      if(!validTransdimensionalRelocationSelection(event)){
        if(!prepareTransdimensionalRelocation(event))await redrawCurrentEvent('Transdimensional Relocation could not be resolved because fewer than two Player operatives were on the battlefield.');
        else render();
        return;
      }
      const names=event.resolution.playerOperativeIds.map(playerName);
      event.resolution.confirmed=true;
      result=`${names[0]} and ${names[1]} swapped positions.`;
    }else if(event.execution.type==='chittering-drone'&&event.eligibleNpoIds?.length){
      const operativeId=$('#eventNpoSelect')?.value;
      const n=activeNpos().find(item=>item.id===operativeId&&event.eligibleNpoIds.includes(item.id)&&item.wounds<item.maxWounds);
      if(!n)return;
      const before=n.wounds;
      n.wounds=n.maxWounds;
      result=`The Guide automatically restored ${npoName(n)} to full wounds (${before} → ${n.maxWounds}).`;
    }else if(event.execution.type==='flesh-hunger'&&event.eligibleNpoIds?.length){
      const operativeId=isPvpMode()?($('#eventNpoSelect')?.value||event.eligibleNpoIds[0]):event.eligibleNpoIds[0];
      const n=activeNpos().find(item=>item.id===operativeId&&event.eligibleNpoIds.includes(item.id));if(!n)return;
      const action=isPvpMode()?($('#eventFreeMovement')?.value||'Reposition'):'Charge';
      const transaction=eventTransaction(`event:${event.instanceId}:${state.turningPoint}:movement`,{npoId:n.id,action});
      if(!transaction.committed){transaction.committed=true;log(`Flesh Hunger: ${npoName(n)} performed a free ${action} towards the closest Player operative (0 AP; no activation or attack).`);}
      result=`${npoName(n)} performed a free ${action} towards the closest Player operative. No Fight or Shoot was granted.`;
    }else if(event.execution.type==='chittering-drone'||event.execution.type==='awakened-warrior'||event.execution.type==='flesh-hunger'){
      let request={type:event.execution.type==='chittering-drone'?'Canoptek Scarab Swarm':event.execution.type==='flesh-hunger'?'Flayed One':'Necron Warrior',source:'event'};
      if(event.execution.type==='awakened-warrior'){
        request=replaceEventGeneratedNpo(request);
        if(isCrownworldTomb())request={...request,replacementOptions:['Necron Warrior','Lychguard']};
        request=resolveVariantNpoRequest(request,{choice:$('#eventReplacementChoice')?.value||null,transactionId:`event:${event.instanceId}:${state.turningPoint}:replacement`});
      }
      const type=request.type;
      if(activeNpos().length>=MAX_NPOS){await redrawCurrentEvent(`${type} could not be set up.`);return;}
      const weaponId=type==='Lychguard'?(isPvpMode()?($('#eventLychguardLoadout')?.value||'hyperphase-sword'):(Math.random()<0.5?'hyperphase-sword':'warscythe')):undefined;
      const n=placed||createNpo(type,`${type} E${state.turningPoint}`,{order:'Conceal',weaponId,reuseEliminated:type==='Necron Warrior'&&experimentalNpoMiniatureReuseEnabled()});
      if(!placed&&guideAwakenedWarrior(event)){
        const key='n:'+n.id,token=state;
        const valid=()=>state===token&&currentEvent()===event&&event.status==='drawn';
        showReconTracking(null,false,false,{valid,identifyAll:true,incoming:[n],guidedWave:[key],
          hatchRolls:{[key]:'wall-end'},reinforcementKeys:[key],changedKeys:[key],
          complete:()=>{if(valid()){closeModal();void resolveStrategyEvent(null,n);}},
          manual:()=>{if(valid()){event.manualPlacement=true;closeModal();save();render();}},closed:()=>{}});
        return;
      }
      n.ready=true;n.dormant=false;
      if(!commitNpoRoster([...state.roster,n],'resolve that event')){await redrawCurrentEvent(`${type} could not be set up.`);return;}
      state.newIds.push(n.id);
      if(placed)recordRecapArrivals(['n:'+n.id]);
      result=event.execution.type==='flesh-hunger'
        ? `${npoName(n)} was set up Ready with a Conceal order at ${event.placementHatchway}; place its access point within Control Range, wholly within NPO territory, as close as possible and within Control Range of a Player operative if possible.`
        : `${npoName(n)} was set up Ready with a Conceal order using the event card’s placement instructions.`;
    }
    if(event.execution.type==='maze-reforms'){
      if(event.mazePlan){
        const shown=event.mazePlan,targets=prepareMazeClosures(event);
        if(!targets?.length||shown!==event.mazePlan){render();return;}
        const ids=targets.map(t=>t.id);
        state.reconTerrain.openDoors=window.TombWorldReconTracking.closeMazeDoors(state,battlefieldNumber(),state.reconTerrain.openDoors,ids);
        result='Closed '+targets.map(t=>t.label).join(', ')+'.';
      }else{
        state.reconTerrain=null;
        globalThis.TombWorldReconTracking?.resetSession?.();
        result='Breach and hatchway changes completed on the tabletop.';
      }
    }
    await completeCurrentEvent(result);
    save();render();
    if(event.definitionId==='transdimensional-relocation')requestAnimationFrame(()=>focusInitialDialogControl(app));
  }

  function randomReinforcement(){
    const alreadySelected=new Set([...(state.reinforcementState?.operativeIds||[]),...(state.reinforcementState?.blockedOperativeIds||[])]);
    const availableReserves=reserveNpos().filter(npo=>!alreadySelected.has(npo.id));
    const inventory=npoInventory(state.roster,{reuseEliminated:experimentalNpoMiniatureReuseEnabled()});
    const canAllocate=result=>availableReserves.some(npo=>npo.type===result.type)||inventory[result.type]?.remaining>0;
    for(let attempts=0;attempts<24;attempts++){const result=rollAvailableNpo(canAllocate);if(result)return result;}
    const legal=npoGenerationTable.filter(canAllocate);
    if(!legal.length){console.warn('[NPO inventory] No legal physical model remains for reinforcement.');return null;}
    const result=legal[roll(legal.length)-1];return {...result,weaponId:generatedWeaponId(result)};
  }
  // Experimental photo tracking is transient; the physical board remains authoritative.
  let reconApprovedPlan=null,reconDisplayPlan=null,reconContinuation=null;
  function reconTrackingEnabled(){return !isPvpMode()&&cameraEnabled&&Boolean(window.TombWorldReconTracking);}
  function setCameraEnabled(enabled){
    cameraEnabled=Boolean(enabled);
    document.documentElement.dataset.camera=cameraEnabled?'on':'off';
    try{localStorage.setItem(CAMERA_PREFERENCE_KEY,String(cameraEnabled));}catch{/* Keep the current session preference. */}
    if(!cameraEnabled){
      reconApprovedPlan=null;reconDisplayPlan=null;reconContinuation=null;
      reconCombatMeasurement=null;reconAutoAttempt=null;reconManualActivation=null;reconPlayerScanAttempt=null;reconReinforcementReview=null;
      reconSetupFinishedFor=null;reconCaptureCompletedFor=null;
      window.TombWorldReconTracking?.resetSession?.();
    }
  }
  // Keep the archive independent of game rules, saves and the alignment session.
  // Only actually committed AP costs are recorded, never proposed actions.
  function recordBattleRecap(side,activation,record,actorId,actorName,movement=false,breachDetails=null,hatchOpen=null){
    if(!reconTrackingEnabled()||!window.TombWorldRecap||!(record.apCost>0||record.id==='hatch'&&record.apCost===0))return;
    try{
      const targetPrefix=side==='player'?'n:':'p:';
      const summaries=record.attackSummaries?.length?record.attackSummaries:record.attackSummary?[record.attackSummary]:[];
      let targetKeys=[...new Set(summaries.map(a=>a.targetId).filter(Boolean).map(id=>targetPrefix+id))];
      if(side==='npo'&&!targetKeys.length&&['shoot','fight'].includes(record.id)&&state.npoAttackTargetId)targetKeys.push(targetPrefix+state.npoAttackTargetId);
      const shotDetails=record.id==='shoot'?window.TombWorldRecap.shootingDetails(summaries,targetPrefix,targetKeys):null;
      if(shotDetails)targetKeys=shotDetails.map(shot=>shot.key);
      const combatSummary=summaries.map(a=>[a.targetName,a.skipped?'Skipped':Number.isFinite(a.damageDealt)?'Dealt '+a.damageDealt+' · Suffered '+(a.damageSuffered||0):Number.isFinite(a.damage)?a.damage+' damage':''].filter(Boolean).join(' · ')).join(' / ');
      const breach=breachDetails?{kind:breachDetails.kind,before:breachDetails.before,after:breachDetails.after}:null;
      state.recapId||=window.TombWorldRecap.newId();
      window.TombWorldRecap.record(state.recapId,{
        id:[state.turningPoint,state.activationNumber,side,activation.activationId,record.sequence].join(':'),turn:state.turningPoint,side,actorName,missionId:state.missionId,
        ...(record.id==='fight'?{exchanges:summaries.flatMap(a=>(a.fightHistory||[]).map(h=>h.type).filter(type=>['strike','block'].includes(type)))}:{}),
        actionId:record.id,actionName:record.name,apBefore:record.apBefore,apRemaining:record.apRemaining,
        summary:combatSummary|| (typeof record.result==='string'?record.result:record.result?.summary)||record.summary||'',
        ...(typeof hatchOpen==='boolean'?{hatchOpen}:{}),
        ...(breach?{breach}:{})
      },window.TombWorldReconTracking.prepareRecapCapture({token:state,actorKey:(side==='player'?'p:':'n:')+actorId,targetKeys,movement,actionId:record.id,shotDetails,breachDetails,missionNumber:battlefieldNumber(),activationStart:!(activation.resolvedActions||[]).some(a=>a.sequence<record.sequence&&a.apCost>0),casualtyKeys:window.TombWorldRecap.casualtyKeys(side,actorId,summaries)}));
    }catch(error){console.warn('[Battle recap] Could not queue action:',error);}
  }
  let recapWait=null;
  function waitForBattleRecap(resume){
    if(!reconTrackingEnabled()||state.gameEnd||!window.TombWorldRecap?.busy())return false;
    const token=state,activation=state.lastActivation,pending=activation?.pendingAction,sequence=activation?.actionSequence;
    if(recapWait?.token===token&&recapWait.activation===activation&&recapWait.sequence===sequence&&recapWait.status?.isConnected)return true;
    const ticket={token,activation,sequence};recapWait=ticket;
    showModal('Battlefield Recon','<p role="status" id="recapPhotoPending">Saving the action photograph…</p>');
    ticket.status=$('#recapPhotoPending');
    missionDialogLocked=true;
    window.TombWorldRecap.settle().then(()=>{
      if(recapWait!==ticket)return;recapWait=null;
      // A stale photo completion must not replace a newer action, activation,
      // mission dialog or game. Only resume the specific blocked transition.
      if(!ticket.status?.isConnected)return;
      missionDialogLocked=false;
      if(state!==token||state.lastActivation!==activation||activation?.pendingAction!==pending||activation?.actionSequence!==sequence)return;
      if(state.gameEnd){closeModal();render();return;}
      resume();
    });
    return true;
  }
  function recordRecapSetup(){
    if(!reconTrackingEnabled()||!window.TombWorldRecap||state.recapId)return;
    try{
      state.recapId=window.TombWorldRecap.newId();
      window.TombWorldRecap.record(state.recapId,{id:'setup',actionId:'setup',actionName:'Deployment',turn:0,missionId:state.missionId},
        window.TombWorldReconTracking.prepareRecapCapture({token:state,actorKey:null,setup:true}));
      save();
    }catch(error){console.warn('[Battle recap] Could not queue deployment:',error);}
  }
  function recordRecapArrivals(keys,reinforcements=false){
    if(!reconTrackingEnabled()||!window.TombWorldRecap||!keys.length)return;
    try{
      const arrivalKeys=[...new Set(keys)].sort();
      state.recapId||=window.TombWorldRecap.newId();
      const turn=state.turningPoint,count=arrivalKeys.length,actionId=reinforcements?'reinforcements':'npo-arrivals';
      window.TombWorldRecap.record(state.recapId,{
        id:reinforcements?turn+':reinforcements':[turn,actionId,...arrivalKeys].join(':'),turn,side:'npo',missionId:state.missionId,
        actionId,actionName:reinforcements?'Reinforcements Arrived':'New NPOs Arrived',summary:count+' NPO'+(count===1?'':'s')+' added to the battlefield'
      },window.TombWorldReconTracking.prepareRecapCapture({token:state,actorKey:null,arrivalKeys}));
      save();
    }catch(error){console.warn('[Battle recap] Could not queue arrivals:',error);}
  }
  function localRecapMetadata(id){
    const candidates=[state,loadedSave?.state];
    for(const key of [STORAGE_KEY,RECAP_METADATA_KEY]){
      try{const raw=localStorage.getItem(key);if(raw)candidates.push(JSON.parse(raw));}catch{}
    }
    const matches=candidates.filter(candidate=>candidate?.recapId===id);
    return {
      missionId:matches.find(candidate=>missions.some(m=>m.id===candidate.missionId))?.missionId,
      outcome:matches.find(candidate=>['victory','defeat'].includes(candidate.gameEnd))?.gameEnd
    };
  }
  async function showRecoveredBattleRecap(){
    const recap=window.TombWorldRecap;
    if(!recap){showToast('Battle recap is unavailable.');return;}
    showModal('Recover Last Battle Recap','<p id="recapRecoveryStatus" role="status">Looking for locally recorded photographs…</p><div class="wizard-actions"><button class="btn ghost" data-close>Cancel</button></div>');
    const status=$('#recapRecoveryStatus');
    try{
      const archives=await recap.listArchives();
      if(!status.isConnected)return;
      const archive=archives[0];
      if(!archive||!archive.photos){status.textContent=recap.storageLimited()?'The local recap database could not be read reliably. Do not clear browser data.':'No saved battle photographs were found on this device. A new game or cleared browser storage may have removed them.';return;}
      const saved=localRecapMetadata(archive.id),selected=missions.find(m=>m.id===(saved.missionId||archive.missionId));
      const open=(m,outcome)=>showBattleRecap(archive.id,{missionId:m.id,missionNumber:m.number,missionName:m.name,outcome});
      if(selected&&saved.outcome){open(selected,saved.outcome);return;}
      // Older archives lack mission/outcome metadata when their original save
      // cannot be read. Confirm these values rather than inventing narration.
      showModal('Recover Last Battle Recap',`<p>${archive.actions} recorded action(s) · ${archive.photos} photograph(s). Confirm the mission and result for its narration.</p>
        <label for="recoveredMission">Mission</label><select id="recoveredMission"><option value="">Select mission</option>${missions.map(m=>`<option value="${escapeHtml(m.id)}" ${m.id===selected?.id?'selected':''}>${escapeHtml(m.name)}</option>`).join('')}</select>
        <label for="recoveredOutcome">Battle result</label><select id="recoveredOutcome"><option value="">Select result</option><option value="victory" ${saved.outcome==='victory'?'selected':''}>Victory</option><option value="defeat" ${saved.outcome==='defeat'?'selected':''}>Defeat</option></select>
        <div class="wizard-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="openRecoveredRecap" disabled>Open Battle Recap</button></div>`);
      const missionChoice=$('#recoveredMission'),outcomeChoice=$('#recoveredOutcome'),next=$('#openRecoveredRecap');
      const update=()=>{next.disabled=!missions.some(m=>m.id===missionChoice.value)||!['victory','defeat'].includes(outcomeChoice.value);};
      missionChoice.onchange=outcomeChoice.onchange=update;update();
      next.onclick=()=>{const m=missions.find(m=>m.id===missionChoice.value);if(m&&['victory','defeat'].includes(outcomeChoice.value))open(m,outcomeChoice.value);};
    }catch(error){if(status.isConnected)status.textContent='Unable to read the local battle recap: '+error.message;}
  }
  function showBattleRecap(id=state.recapId,options=null){
    const recap=window.TombWorldRecap;
    if(!id||!recap)return;
    if(!options){const selected=mission();options={missionId:selected.id,missionNumber:selected.number,missionName:selected.name,outcome:state.gameEnd};}
    let controller=null,result=null,closed=false;
    const cleanup=()=>{
      closed=true;controller?.abort();
      preview.pause();preview.removeAttribute('src');preview.load();
      if(result)recap.release(result.url);
    };
    showModal('Battle Recap',`<p id="recapStatus" role="status" aria-live="polite">Loading locally recorded battle actions…</p><progress id="recapProgress" max="1" value="0" hidden style="width:100%;accent-color:#77f4aa"></progress><p id="recapDetails" class="muted"></p><video id="recapPreview" class="recap-preview" controls playsinline preload="metadata" aria-label="Battle recap video preview" hidden></video><p id="recapYouTubeHelp" class="muted" hidden>Review your video above. Download the video first to enable Upload to YouTube.</p><div class="wizard-actions recap-video-actions"><button class="btn primary" id="createRecapVideo" disabled>Create Video</button><a class="btn primary" id="downloadRecapVideo" hidden download>Download Video</a><a class="btn secondary" id="uploadRecapYouTube" role="link" aria-disabled="true" tabindex="-1" target="_blank" rel="noopener noreferrer" aria-describedby="recapYouTubeHelp" hidden>Upload to YouTube</a><button class="btn ghost" data-close id="closeRecapVideo">Done</button></div>`,cleanup);
    const status=$('#recapStatus'),details=$('#recapDetails'),progress=$('#recapProgress'),create=$('#createRecapVideo'),download=$('#downloadRecapVideo'),upload=$('#uploadRecapYouTube'),preview=$('#recapPreview'),help=$('#recapYouTubeHelp'),close=$('#closeRecapVideo');
    const setVideoReady=ready=>{
      for(const element of [preview,help,download,upload]){
        element.hidden=!ready;element.style.display=ready?'':'none';
      }
    };
    const setUploadReady=ready=>{
      upload.setAttribute('aria-disabled',String(!ready));
      upload.tabIndex=ready?0:-1;
      if(ready)upload.href='https://www.youtube.com/upload';
      else upload.removeAttribute('href');
      help.textContent=ready?'Finish saving the downloaded file, then tap Upload to YouTube.':'Review your video above. Download the video first to enable Upload to YouTube.';
    };
    setVideoReady(false);setUploadReady(false);
    download.addEventListener('click',()=>{
      if(result&&!closed)setUploadReady(true);
    });
    upload.addEventListener('click',event=>{
      if(!result||closed||upload.getAttribute('aria-disabled')==='true'){event.preventDefault();return;}
      // A browser can initiate a download but cannot check whether the user saved it.
      const confirmed=window.confirm('Upload to YouTube\n\n1. Make sure you saved '+download.download+' to Files (for example, Downloads).\n2. In YouTube, choose Browse or Files and select the saved video. If you saved it to Google Drive, select it there instead.\n3. At the Visibility step, select Private, then Save.\n\nTap OK only when the file has been saved. Tap Cancel to return to the recap.');
      if(!confirmed)event.preventDefault();
      else preview.pause();
    });
    preview.addEventListener('error',()=>{
      if(!closed&&result)status.textContent='This browser could not preview the video. You can still download it and review it before uploading.';
    });
    recap.load(id).then(frames=>{
      if(closed)return;
      const actions=frames.filter(f=>f.actionId!=='setup'),photos=frames.filter(f=>f.photo).length;
      status.textContent=actions.length+' recorded action'+(actions.length===1?'':'s')+' · '+photos+' photograph'+(photos===1?'':'s');
      details.textContent=frames.length?'Movement is shown in three 750 ms stages; other actions are shown for 2 seconds, with full mission narration and background audio. Keep this screen open while the video is created.'+(recap.storageLimited()?' Some photos may only be available until this page is closed.':''):'No recap frames are available on this device.';
      create.disabled=!frames.length;
    }).catch(error=>{if(!closed)status.textContent=error.message;});
    create.onclick=async()=>{
      if(closed||controller)return;
      controller=new AbortController();create.disabled=true;progress.hidden=false;progress.value=0;close.textContent='Cancel';
      if(result){preview.pause();preview.removeAttribute('src');preview.load();recap.release(result.url);result=null;}setVideoReady(false);setUploadReady(false);
      try{
        result=await recap.createVideo(id,options,{signal:controller.signal,onProgress:info=>{
          if(closed)return;progress.value=info.fraction;
          status.textContent=info.total?`${info.phase} · ${Math.floor(info.elapsed)} / ${Math.ceil(info.total)} sec`:info.phase+'…';
        }});
        if(closed){recap.release(result.url);return;}
        progress.value=1;progress.hidden=true;status.textContent='Video ready to review';
        details.textContent=`${Math.round(result.duration)} seconds · ${(result.blob.size/1048576).toFixed(1)} MB · ${result.extension.toUpperCase()}`+(result.missing?` · ${result.missing} unavailable photograph(s)`:'');
        preview.src=result.url;download.href=result.url;download.download='tomb-world-battle-recap.'+result.extension;setVideoReady(true);create.hidden=true;create.style.display='none';
      }catch(error){
        if(!closed){status.textContent=error.name==='AbortError'?'Video creation cancelled.':error.message;progress.hidden=true;create.disabled=false;}
      }finally{controller=null;close.textContent='Done';}
    };
  }

  let reconAutoAttempt=null,reconManualActivation=null,reconCombatMeasurement=null,reconPlayerScanAttempt=null,reconReinforcementReview=null;
  const reconBreachChecks=new WeakMap();
  function reconActivationKey(){return state.turningPoint+':'+state.activationNumber;}
  function reconManualForActivation(){return reconManualActivation?.token===state&&reconManualActivation.key===reconActivationKey();}
  function reconUseManual(){
    reconManualActivation={token:state,key:reconActivationKey()};
    reconCombatMeasurement=null;
  }
  function tryAutoRecon(actor=null){
    // A resumed game can render while its asynchronous team load is in flight.
    // Do not record an attempt until the roster is available; the loader renders again.
    if(!reconTrackingEnabled()||!canBuildPlayerRoster()||reconManualForActivation())return false;
    if(state.phase==='firefight'&&state.playerRoster.length&&!livingPlayerOperativeCount()&&checkGameEnd())return true;
    const key=reconActivationKey()+':'+(actor?.id||'')+':'+(actor?state.lastActivation?.decisionPass||0:0);
    if(reconAutoAttempt?.token===state&&reconAutoAttempt.key===key)return false;
    reconAutoAttempt={token:state,key};
    try{if(showReconTracking(actor))return true;}catch(error){recordReconLaunchError(error);if(modal.open)closeModal();}
    reconUseManual();return false;
  }
  function guideReinforcementWave(){
    const token=state,turn=state.turningPoint;
    const incoming=state.roster.filter(n=>state.reinforcementState.operativeIds.includes(n.id)&&!n.reinforcement?.placementConfirmed);
    if(!incoming.length||modal.open)return;
    const keys=incoming.map(n=>'n:'+n.id);
    // Retain each hatch roll through refreshes and reopening the placement map.
    for(const n of incoming)n.reinforcement.hatchRoll??=roll(6);
    const hatchRolls=Object.fromEntries(incoming.map(n=>['n:'+n.id,n.reinforcement.hatchRoll]));
    save();
    const valid=()=>state===token&&state.turningPoint===turn&&state.reinforcementState.status==='placement'&&incoming.every(n=>state.roster.includes(n)&&!n.reinforcement?.placementConfirmed);
    const complete=()=>{
      if(!valid())return;
      closeModal();
      reconReinforcementReview={token,turn,reviewed:new Set(keys),active:true};
      for(const n of incoming)applyReinforcementPlacement(n.id,true,true);
      save();
      reconReinforcementReview.active=false;
      recordRecapArrivals(keys,true);
      render();
    };
    showReconTracking(null,false,false,{valid,identifyAll:true,incoming,hatchRolls,guidedWave:keys,reinforcementKeys:keys,changedKeys:keys,complete,manual:()=>{
      if(!valid())return;
      state.reinforcementState.manualPlacement=true;
      closeModal();save();render();
    },closed:()=>{}});
  }
  function scanReinforcementPositions(){
    if(state.reinforcementState?.manualPlacement||!reconTrackingEnabled()||state.screen!=='game'||state.tab!=='play'||state.phase!=='strategy'||state.strategyStage!=='summary'||strategyViewStep()!=='review'||state.reinforcementState.status!=='complete'||state.reinforcementState.turningPoint!==state.turningPoint)return false;
    const token=state,turn=state.turningPoint;
    const keys=activeNpos().filter(n=>state.reinforcementState.operativeIds.includes(n.id)&&n.reinforcement?.placementConfirmed).map(n=>'n:'+n.id);
    if(!keys.length)return false;
    if(reconReinforcementReview?.token!==token||reconReinforcementReview.turn!==turn)reconReinforcementReview={token,turn,reviewed:new Set(),active:false};
    const review=reconReinforcementReview,pending=keys.filter(key=>!review.reviewed.has(key));
    if(!pending.length)return false;
    if(review.active||modal.open)return true;
    if(!canBuildPlayerRoster())return true;
    const valid=()=>state===token&&state.turningPoint===turn&&state.phase==='strategy'&&state.strategyStage==='summary'&&strategyViewStep()==='review'&&state.reinforcementState.status==='complete'&&pending.every(key=>state.reinforcementState.operativeIds.includes(key.slice(2))&&activeNpos().some(n=>'n:'+n.id===key&&n.reinforcement?.placementConfirmed));
    // A returned physical model must never inherit a position from an earlier life.
    pending.forEach(key=>window.TombWorldReconTracking.invalidatePosition?.(token,key));
    review.active=true;
    let finished=false;
    const finish=(captured=false)=>{
      if(finished)return;
      finished=true;review.active=false;
      if(!valid())return;
      if(captured)recordRecapArrivals(keys,true);
      pending.forEach(key=>review.reviewed.add(key));
      if(modal.open)closeModal();
      render();
    };
    try{
      if(showReconTracking(null,false,false,{valid,identifyAll:true,changedKeys:pending,reinforcementKeys:keys,complete:()=>finish(true),manual:()=>finish(),closed:()=>finish()}))return true;
    }catch(error){recordReconLaunchError(error);}
    showToast('Reinforcement camera scan unavailable. Use the manual guide or refresh at the next scan.');
    finish();
    return false;
  }
  function autoOpenBattlefieldRecon(){
    if(state.phase==='strategy'){scanReinforcementPositions();return;}
    if(!reconTrackingEnabled()||state.screen!=='game'||state.tab!=='play'||state.phase!=='firefight'||state.nextSide!=='npo'||state.completed||state.gameEnd||state.activeNpoId||modal.open||state.pendingDice||state.fightState||state.combatState||!readyNpos().length)return;
    tryAutoRecon();
  }
  function setReconCombatMeasurement(side,id,snapshot,actionKey=null,targeting=null){
    reconCombatMeasurement=snapshot?{token:state,key:reconActivationKey(),side,id,actionKey,snapshot,targeting}:null;
  }
  function reconCover(side,id,targetSide,targetId,actionKey=null,reverse=false){
    const m=reconCombatMeasurement;
    if(!reconTrackingEnabled()||!m||m.token!==state||m.key!==reconActivationKey()||
      m.side!==side||m.id!==id||m.actionKey!==actionKey)return false;
    const key=(side,id)=>(side==='player'?'p:':'n:')+id;
    const a=key(side,id),b=key(targetSide,targetId);
    return window.TombWorldReconTracking.confirmedCover?.(state,battlefieldNumber(),m.snapshot,reverse?b:a,reverse?a:b)===true;
  }
  function reconCombatRange(side,id,fromSide,fromId,toSide,toId,inches,actionKey=null){
    const m=reconCombatMeasurement;
    if(!reconTrackingEnabled()||!m||m.token!==state||m.key!==reconActivationKey()||m.side!==side||m.id!==id||(actionKey!=null&&m.actionKey!==actionKey))return null;
    const prefix=s=>s==='player'?'p:':'n:';
    return window.TombWorldReconTracking.withinRange?.(m.snapshot,prefix(fromSide)+fromId,prefix(toSide)+toId,Number(inches))??null;
  }
  function reconPlayerActionKey(stage,attackType){
    const identity=playerActionTransactionIdentity(stage,attackType);
    return identity.activationId+':'+identity.actionId;
  }
  function reconPlayerRange(stage,attackType,targetId,inches,targetSide='npo'){
    return reconCombatRange('player',stage.playerOperativeId,'player',stage.playerOperativeId,targetSide,targetId,inches,reconPlayerActionKey(stage,attackType));
  }
  function scanCompletedMovement(side,id,valid,complete){
    const movingKey=(side==='player'?'p:':'n:')+id;
    const invalidate=()=>window.TombWorldReconTracking?.invalidatePosition?.(state,movingKey);
    if(!reconTrackingEnabled()||!canBuildPlayerRoster()){invalidate();return false;}
    let finished=false;
    const resume=()=>{if(finished||!valid())return;finished=true;complete();};
    try{
      if(showReconTracking(null,false,false,{id,valid,movingKey,complete:resume,manual:()=>{invalidate();resume();}}))return true;
    }catch(error){recordReconLaunchError(error);}
    invalidate();return false;
  }
  function showReconTracking(actor=null,setup=false,reusePrevious=false,measurement=null){
    if(!reconTrackingEnabled())return;
    if(!canBuildPlayerRoster())throw Error('Operative definitions are not loaded yet.');
    reconCombatMeasurement=null;
    const token=state,turn=state.turningPoint,activationNumber=state.activationNumber,phase=state.phase,activation=state.lastActivation,scanKey=`${turn}:${state.activationNumber}:${actor?.id||''}:${actor?activation?.decisionPass||0:0}`;
    const np=[...activeNpos(),...(measurement?.incoming||[])].map(n=>{
      const d=npoDefinition(n.type),profiles=setup||measurement?[]:npoAttackProfiles(n,'shoot');
      const ranges=profiles.map(p=>{const match=(p.rules||[]).map(String).map(r=>r.match(/^Range\s*(\d+)/i)).find(Boolean);return Number(p.range??match?.[1]??Infinity);});
      const ranged=profiles.map((p,i)=>({...canonicalAttackProfile(p),range:ranges[i]}));
      const melee=setup||measurement?[]:npoAttackProfiles(n,'melee').map(canonicalAttackProfile);
      const portrait=experimentalNecronPortraitImage(n);
      return {key:'n:'+n.id,id:n.id,side:'npo',name:npoName(n),portrait:portrait?portrait+'?v='+APP_VERSION:'',base:Number(d?.baseSize)||null,move:npoRepositionDistance(n),ap:setup?Number(d?.apl||0):actor?.id===n.id?activation?.remainingAp:effectiveApl(n.id,d?.apl),ready:!setup&&readyNpos().some(x=>x.id===n.id),wounds:n.wounds,ranged,melee,canShoot:profiles.length>0,range:ranges.length?Math.max(...ranges):null,type:n.type,operatesHatches:Boolean(d?.behavior?.operatesHatches),canOperateHatch:actor?.id!==n.id||!activation?.completedActionIds?.includes('operate-hatch'),focus:setup?null:npoMovementFocus(n,d?.behavior?.actions?.find(action=>action.startsWith('Reposition'))||'')};
    });
    const team=selectedPlayerTeamName().toLowerCase();
    const playerPortrait=id=>team==='deathwatch'?deathwatchPortraitImage(id):team==='death korps'?deathKorpsPortraitImage(id):'';
    const pp=inPlayLivingPlayerOperativeIds().map(id=>({key:'p:'+id,id,side:'player',name:playerName(id),portrait:playerPortrait(id),base:Number(playerDefinition(id)?.baseSize)||null,save:playerDefinition(id)?.save,wounds:playerCurrentWounds(id),ready:!(state.playerActivatedIds||[]).includes(id)}));
    const models=[...np,...pp];
    if(models.some(m=>!Number.isFinite(m.base)||m.base<=0))throw Error('Operative base dimensions are unavailable.');
    const valid=()=>state===token&&reconTrackingEnabled()&&state.turningPoint===turn&&state.activationNumber===activationNumber&&modal.open&&(measurement?measurement.valid():setup?state.phase===phase&&(phase==='between'&&turn===0||phase==='strategy'&&turn===1&&state.strategyStage==='summary'):state.nextSide==='npo')&&(!actor||(state.activeNpoId===actor.id&&state.lastActivation?.decisionPass===activation.decisionPass&&!state.lastActivation.pendingAction));
    const finishSetup=(captured=false)=>{if(!valid())return;reconSetupFinishedFor=state;if(captured){reconCaptureCompletedFor=state;reconLaunchError='';recordRecapSetup();}closeModal();if(phase==='between')void startTurningPoint({skipRecon:true});else render();};
    let accepted=false;
    showModal(setup?'Capture Battlefield':'Battlefield Recon','<div id="reconTrackingHost"></div>',()=>{if(!accepted&&measurement?.closed){measurement.closed();return;}if(!accepted&&!setup&&!measurement&&state===token&&state.turningPoint===turn&&state.activationNumber===activationNumber&&$('#reconTrackingHost',modal))reconUseManual();});
    const host=modalBody.querySelector('#reconTrackingHost');
    if(!host)throw Error('Capture dialog host missing');
    window.TombWorldReconTracking.open(host,{token,turn,scanKey,setup,guidePlacement:setup||Boolean(measurement?.guidedWave),guidedWave:measurement?.guidedWave,hatchRolls:measurement?.hatchRolls,measure:Boolean(measurement),reinforcementKeys:measurement?.reinforcementKeys||[],onNewNpos:keys=>{if(valid())recordRecapArrivals(keys);},controlCheck:measurement?.controlCheck||null,targeting:Boolean(measurement?.targeting),identifyAll:Boolean(measurement?.identifyAll||measurement?.targeting),changedKeys:measurement?.changedKeys||(measurement?[measurement.movingKey||'p:'+measurement.id]:[]),movingKey:measurement?.movingKey||null,missionNumber:battlefieldNumber(),scenarioNumber:mission().number,openDoors:state.reconTerrain?.missionId===state.missionId?state.reconTerrain.openDoors:[],terrainChanged:ids=>{if(valid()){state.reconTerrain={missionId:state.missionId,openDoors:[...ids]};save();}},complete:(snapshot,control,targeting)=>measurement?measurement.complete(snapshot,control,targeting):finishSetup(true),models,actorKey:actor?'n:'+actor.id:null,preferShot:Boolean(actor&&activation.reconShotIntent===activation.actionSequence),reusePrevious,completedActionIds:actor?[...(activation.completedActionIds||[])]:[],startingAp:actor?activation.startingAp:null,completedActions:actor?(activation.resolvedActions||[]).map(x=>conciseNpoActionName(x)):[],activated:pp.filter(p=>!p.ready).map(p=>p.key),ready:np.filter(p=>p.ready).map(p=>p.key),valid,
      actionOrder:(m,inControl,planned=[] )=>{const n=readyNpos().find(x=>'n:'+x.id===m.key);if(!n)return [];const context={inEnemyControlRange:inControl,remainingAp:m.ap,completedActionIds:[...(actor?activation.completedActionIds||[]:[]),...planned]};return recommendedNpoActions(n,context).filter(name=>!actor||!(activation.declinedActionIds||[]).includes(npoActionId(name)));},
      settings:setup?()=>{closeModal();showGameMenu();}:null,
      endActivation:!setup&&!measurement?assessment=>{
        if(!valid()||accepted||!['actions','exhausted'].includes(assessment?.code))return false;
        const n=readyNpos().find(x=>'n:'+x.id===assessment.actor);
        if(!n||actor&&n.id!==actor.id)return false;
        if(actor&&(state.lastActivation!==activation||activation.committed||activation.completed||activation.pendingAction||activation.awaitingActionResult||activation.pendingFollowUpAction||activation.remainingAp<=0))return false;
        if(!actor&&state.activeNpoId)return false;
        accepted=true;
        reconApprovedPlan=null;reconDisplayPlan=null;reconContinuation=null;reconCombatMeasurement=null;
        if(actor)finishReconPass(n);
        else beginNpoActivation(n,{reconPass:true});
        return true;
      }:null,
      manual:()=>{reconApprovedPlan=null;reconDisplayPlan=null;reconContinuation=null;reconCombatMeasurement=null;if(measurement){measurement.manual();return;}if(setup){finishSetup();return;}reconUseManual();if(actor)runNpoPrompt(actor,0,{},activation.questionHistory||[]);else{closeModal();render();}},
      accept:(plan,snapshot)=>{
        if(!valid())return;
        const n=readyNpos().find(x=>'n:'+x.id===plan.actor);
        if(!n||actor&&n.id!==actor.id){showToast('The selected NPO is no longer ready.');closeModal();render();return;}
        accepted=true;
        setReconCombatMeasurement('npo',n.id,snapshot);
        reconApprovedPlan={...plan,npoId:n.id,token};reconDisplayPlan=reconApprovedPlan;
        if(actor)runNpoPrompt(actor,0,{},activation.questionHistory||[]);
        else beginNpoActivation(n,{refreshPlayCard:true});
      }
    });
    if(!host.querySelector('.recon-tracking'))throw Error('Capture interface did not mount');
    reconLaunchError='';
    return true;
  }
  function applyReconRecommendation(n,answers,history){
    const p=reconApprovedPlan;reconApprovedPlan=null;
    if(!reconTrackingEnabled()||!p||p.token!==state||p.npoId!==n.id)return false;
    const activation=state.lastActivation,id=npoActionId(p.action);
    const context={...activation.currentContext,inEnemyControlRange:p.inControl,hasValidShootTarget:p.shootable,hasValidFightTarget:p.fightable};
    if(id==='operate-hatch'){
      if(!npoBehavior(n)?.operatesHatches||context.inEnemyControlRange||activation.remainingAp<1||activation.completedActionIds.includes(id)||!Number.isInteger(p.doorId)){reconDisplayPlan=null;return false;}
      activation.currentContext=context;
      activation.pendingFollowUpAction=null;activation.movementIntent=null;
      activation.pendingAction={id,name:'Operate Hatch',apCost:1,decisionPass:activation.decisionPass};
      reconContinuation={token:state,activationId:activation.activationId,actionId:id};
      return commitNpoAction({actionId:id,actionName:'Operate Hatch',apCost:1,result:'Hatchway opened.',changesPosition:true,transitionMode:NPO_ACTION_TRANSITIONS.AUTO_CONTINUE});
    }
    if(!recommendedNpoActions(n,context).includes(p.action)||(activation.declinedActionIds||[]).includes(id)){reconDisplayPlan=null;reconCombatMeasurement=null;return false;}
    const target=p.target?.startsWith('p:')?p.target.slice(2):null;
    if(['shoot','fight'].includes(id)&&(!target||!eligibleNpoAttackTargets().includes(target))){reconDisplayPlan=null;reconCombatMeasurement=null;return false;}
    const contextBefore={...activation.currentContext};activation.currentContext=context;
    // Do not guarantee a follow-up: recalculate using the confirmed movement and actual combat results.
    // Retain intent, not a guaranteed target: the fresh board still decides legality.
    activation.reconShotIntent=p.movementConfirmed&&p.followUp==='shoot'&&['reposition','dash'].includes(id)?(activation.actionSequence||0)+1:null;
    activation.movementIntent=['reposition','dash'].includes(id)?{id:id+'-recon',purpose:'general-position',actionId:id,decisionPass:activation.decisionPass}:null;
    activation.pendingFollowUpAction=null;
    const nextHistory=[...history,{index:0,answers,answer:true,action:p.action,type:'feasibility',question:'Photo recommendation confirmed',contextBefore},{action:p.action,type:'selected',question:conciseNpoActionName({id,name:p.action})}];
    reconContinuation={token:state,activationId:activation.activationId,actionId:id};
    resolveNpo(n,{...answers,action:p.action},nextHistory,['shoot','fight'].includes(id)?target:null,Boolean(p.movementConfirmed&&npoActionChangesContext(id)));
    return true;
  }

  function nextNpo(){return readyNpos().find(n=>n.id===state.activeNpoId)||null;}
  function finishReconPass(n){
    reconApprovedPlan=null;reconDisplayPlan=null;reconContinuation=null;reconCombatMeasurement=null;
    window.TombWorldReconTracking?.clearPreview();
    const remaining=state.lastActivation.remainingAp;
    const message=`${npoName(n)}: No useful legal action remains. ${remaining} AP unused.`;
    log(message);showToast(message);
    void completeNpoActivation();
  }
  function beginNpoActivation(n,{refreshPlayCard=false,reconPass=false}={}){
    const definition=npoDefinition(n.type),apl=effectiveApl(n.id,definition.apl);
    state.activeNpoId=n.id;
    state.lastActivation={
      activationId:missionActivationId('npo',n.id),side:'npo',operativeId:n.id,npoId:n.id,name:npoName(n),baseApl:definition.apl,effectiveApl:apl,
      startingAp:apl,remainingAp:apl,actionSequence:0,completedActionIds:[],resolvedActions:[],decisionPass:1,
      declinedActionIds:[],declinedMovementIntentIds:[],movementIntent:null,pendingFollowUpAction:null,questionHistory:[],pendingAction:null,currentContext:{inEnemyControlRange:null,hasValidShootTarget:null,hasValidFightTarget:null},attackPerformed:false,fightPerformed:false,
      committed:false,completed:false
    };
    notifyMissionActivationStarted('npo',n.id);
    save();
    if(reconPass){finishReconPass(n);return;}
    if(refreshPlayCard)render();
    continueNpoActivation();
  }

  function showNpoSelection(){
    if(state.activeNpoId&&state.lastActivation?.npoId===state.activeNpoId&&!state.lastActivation.committed){continueNpoActivation();return;}
    const candidates=readyNpos();
    if(candidates.length===1){state.activeNpoId=candidates[0].id;beginNpoActivation(candidates[0]);return;}
    const options=sortedNposForDisplay(candidates).map(n=>`<option value="${escapeHtml(n.id)}">${escapeHtml(npoName(n))}</option>`).join('');
    if(document.documentElement.dataset.ui==='tomb'){
      showExperimentalNecronRosterRail(candidates);
      return;
    }
    if(isPvpMode()){
      showModal('Necron Activation',`<p>Choose a Ready Necron to activate.</p><div class="field"><label for="officialNpoSelection">Ready Necron</label><select id="officialNpoSelection" data-dialog-focus><option value="">Select a Ready Necron</option>${options}</select></div><div class="wizard-actions"><button class="btn ghost" data-close>Close Guide</button><button class="btn primary" id="confirmNpoSelection" disabled>Continue</button></div>`);
      $('#officialNpoSelection').onchange=()=>{$('#confirmNpoSelection').disabled=!$('#officialNpoSelection').value;};
      $('#confirmNpoSelection').onclick=()=>{
        const n=readyNpos().find(item=>item.id===$('#officialNpoSelection').value);
        if(n)beginNpoActivation(n);
        else{closeModal();render();showToast('That Necron is no longer Ready. Choose another Ready Necron.');}
      };
      return;
    }
    showModal(`Select ${opponentSingularLabel()} to Activate`,`<p>Use the Threat Principle in order. Select a ${escapeHtml(opponentSingularLabel())} that:</p><ol><li>has an ability, or is a threat, to Shoot or Fight a ${escapeHtml(playerSideLabel())} operative;</li><li>is not in cover;</li><li>is closest to a ${escapeHtml(playerSideLabel())} operative.</li></ol><p class="muted">If more than one ${escapeHtml(opponentSingularLabel())} is still tied, determine one at random on the tabletop.</p><div class="field"><label for="officialNpoSelection">Next ready ${escapeHtml(opponentSingularLabel())}</label><select id="officialNpoSelection" data-dialog-focus><option value="">Select matching ${escapeHtml(opponentSingularLabel())}</option>${options}</select></div><div class="wizard-actions"><button class="btn ghost" data-close>Close Guide</button><button class="btn primary" id="confirmNpoSelection" disabled>Continue</button></div>`);
    $('#officialNpoSelection').onchange=()=>{$('#confirmNpoSelection').disabled=!$('#officialNpoSelection').value;};
    $('#confirmNpoSelection').onclick=()=>{const n=candidates.find(item=>item.id===$('#officialNpoSelection').value);if(n)beginNpoActivation(n);};
  }

  function remainingPlayerOperatives(){
    const used=new Set(state.playerActivatedIds||[]);
    const casualties=new Set(state.playerCasualtyIds||[]);
    return inPlayPlayerOperativeIds().filter(id=>!used.has(id)&&!casualties.has(id));
  }

  const HUMAN_ACTION_GROUPS=[
    {id:'movement',label:'Movement'},
    {id:'combat',label:'Combat'},
    {id:'mission',label:'Mission / Battlefield'},
    {id:'operative',label:'Operative Actions'}
  ];

  function activePlayerActivation(){
    return state.lastActivation?.side==='player'&&!state.lastActivation.committed?state.lastActivation:null;
  }

  function playerActivationOperativeEliminated(operativeId){
    return playerCurrentWounds(operativeId)<=0||(state.playerCasualtyIds||[]).includes(operativeId);
  }

  // Completing a previously started action is different from choosing a Ready
  // operative. A Fight or retaliatory effect may incapacitate the actor before
  // the action is committed, but that action must still be recorded and closed.
  function finishingCurrentHumanPlayerAction(stage,operativeId){
    const activation=activePlayerActivation();
    return Boolean(stage?.sequential&&activation?.operativeId===operativeId
      &&activation.pendingAction?.activationId===activation.activationId
      &&activation.pendingAction?.actionId===stage.humanActionId);
  }

  function beginPlayerActivation(operativeId,{refreshPlayCard=false}={}){
    const operative=playerDefinition(operativeId);
    if(!operative||!remainingPlayerOperatives().includes(operativeId))return false;
    const baseApl=Number(operative.apl||3),apl=effectiveApl(operativeId,baseApl);
    state.lastActivation={
      activationId:missionActivationId('player',operativeId),side:'player',operativeId,playerOperativeId:operativeId,
      baseApl,effectiveApl:apl,startingAp:apl,remainingAp:apl,actionSequence:0,
      completedActionIds:[],resolvedActions:[],pendingAction:null,committed:false,completed:false
    };
    notifyMissionActivationStarted('player',operativeId);
    save();
    if(refreshPlayCard)render();
    renderHumanPlayerActionPicker();
    return true;
  }

  function isDeathwatchPlayerTeam(){return selectedPlayerTeamName().toLowerCase()==='deathwatch';}
  function isSpectrePlayerTeam(){return selectedPlayerTeamName().toLowerCase()==='spectre squad';}
  function playerActionUses(activation,actionId){
    return (activation?.resolvedActions||[]).filter(action=>action.id===actionId).length;
  }
  function playerMayRepeatAction(activation,actionId){
    return isDeathwatchPlayerTeam()&&['shoot','melee'].includes(actionId)&&playerActionUses(activation,actionId)<2
      &&playerActionUses(activation,actionId==='shoot'?'melee':'shoot')<2;
  }
  function deathwatchSecondShootExtraCost(activation,weaponName){
    if(!isDeathwatchPlayerTeam()||!playerActionUses(activation,'shoot'))return 0;
    const last=activation?.resolvedActions?.filter(action=>action.id==='shoot').at(-1);
    const prior=last?.attackSummaries?.[0]?.weaponName||'';
    const special=/auxiliary grenade launcher|frag cannon|heavy plasma incinerator|infernus heavy bolter|plasma pistol|stalker bolt rifle/i;
    const melta=/melta bomb/i;
    return Number(melta.test(weaponName)||melta.test(prior)||(special.test(weaponName)&&special.test(prior)));
  }
  function spectreFieldcraftRecord(){
    const key=`spectre-fieldcraft:${state.turningPoint}`;
    const record=eventTransaction(key,{points:null,usedOperativeIds:[],interruptedEnemyActivationIds:[],issuedOperativeIds:[],coolHeadedUsed:false});
    for(const field of ['usedOperativeIds','interruptedEnemyActivationIds','issuedOperativeIds']){
      if(!Array.isArray(record[field]))record[field]=[];
    }
    return record;
  }
  function spectreIssueMissionCandidates(){
    if(!isSpectrePlayerTeam())return [];
    const record=spectreFieldcraftRecord();
    return inPlayLivingPlayerOperativeIds().filter(id=>id!=='vox-relay-beacon'
      &&state.playerActivatedIds.includes(id)&&!record.usedOperativeIds.includes(id)
      &&!record.issuedOperativeIds.includes(id));
  }
  function spectreMedicCandidates(){
    if(!isSpectrePlayerTeam())return [];
    return inPlayLivingPlayerOperativeIds().filter(id=>id!=='vox-relay-beacon'
      &&playerCurrentWounds(id)<Number(playerDefinition(id)?.wounds||0));
  }
  function spectreLoaderCandidates(loaderId){
    if(!isSpectrePlayerTeam())return [];
    return inPlayLivingPlayerOperativeIds().filter(id=>id!==loaderId&&id!=='vox-relay-beacon'
      &&playerAttackWeapons(id,'shoot').length);
  }
  function playerHumanActionCatalog(activation=activePlayerActivation()){
    const operativeId=activation?.operativeId,operative=playerDefinition(operativeId);
    if(!operative)return [];
    const missionAction=mission()?.actionGuide?.missionAction;
    const breachLabel=missionAction?.existingAction==='breach'?missionAction.displayLabel:'Breach';
    if(isSpectrePlayerTeam()&&operative.id==='vox-relay-beacon')return [{id:'signal',name:'Signal',group:'mission',cost:1}];
    const actions=[
      {id:'move',name:'Reposition',group:'movement',cost:1},
      {id:'dash',name:'Dash',group:'movement',cost:1},
      {id:'charge',name:'Charge',group:'movement',cost:1},
      {id:'fallBack',name:'Fall Back',group:'movement',cost:2},
      {id:'shoot',name:'Shoot',group:'combat',cost:1},
      {id:'melee',name:'Fight',group:'combat',cost:1},
      {id:'hatch',name:'Operate Hatch',group:'mission',cost:1},
      {id:'breach',name:breachLabel,group:'mission',cost:breachApCost(operative)}
    ];
    if(isSpectrePlayerTeam()){
      if(operative.id.startsWith('vox-operator-'))actions.push({id:'signal',name:'Signal',group:'mission',cost:1});
      if(operative.id==='veteran-sergeant')actions.push({id:'issueMission',name:'Issue Mission',group:'operative',cost:0});
      if(operative.id.startsWith('field-medicae-'))actions.push({id:'medikit',name:'Medikit',group:'operative',cost:0});
      if(operative.id.startsWith('loader-'))actions.push({id:'loadWeapon',name:'Load Weapon',group:'operative',cost:1});
    }
    const transponder=state.missionState;
    if(missionAction?.id==='pickUpMarker'&&missionEngine()?.type==='transponder'&&!transponder?.transponderFound&&missionEngine().sites.some(site=>!transponder?.sites?.[site.id]||transponder.sites[site.id]==='available')){
      actions.push({id:missionAction.id,name:missionAction.displayLabel,group:'mission',cost:missionAction.apCost});
    }
    if(missionAction?.id==='scoutRoom'&&!objectiveEngine?.getMissionHudModel().completed){
      actions.push({id:missionAction.id,name:missionAction.displayLabel,group:'mission',cost:missionAction.apCost});
    }
    return actions;
  }

  function playerHumanActionState(action,activation=activePlayerActivation()){
    const completed=new Set(activation?.completedActionIds||[]),remaining=Number(activation?.remainingAp||0);
    const discountedBreachCompleted=(activation?.resolvedActions||[]).some(record=>record.id==='breach'&&record.apCost===1);
    if(completed.has(action.id)&&!playerMayRepeatAction(activation,action.id))return {status:'Used',disabled:true,reason:'Used'};
    const freeScoutHatch=action.id==='hatch'&&spectreGuideScoutingAvailable()
      &&!(activation?.resolvedActions||[]).some(record=>record.scoutTerrainDiscount);
    if(action.cost>remaining&&!freeScoutHatch)return {status:'Insufficient AP',disabled:true,reason:`Needs ${action.cost} AP`};
    if(action.id==='charge'&&['move','dash','fallBack'].some(id=>completed.has(id)))return {status:'Unavailable',disabled:true,reason:'Unavailable after movement'};
    if(['move','dash','fallBack'].includes(action.id)&&completed.has('charge'))return {status:'Unavailable',disabled:true,reason:'Unavailable after Charge'};
    if(action.id==='fallBack'&&completed.has('move'))return {status:'Unavailable',disabled:true,reason:'Unavailable after Reposition'};
    if(action.id==='move'&&completed.has('fallBack'))return {status:'Unavailable',disabled:true,reason:'Unavailable after Fall Back'};
    if(discountedBreachCompleted&&['shoot','charge'].includes(action.id))return {status:'Unavailable',disabled:true,reason:'Unavailable after Breach'};
    if(action.id==='signal'&&!inPlayLivingPlayerOperativeIds().some(id=>id!==activation.operativeId&&playerDefinition(id)?.id!=='vox-relay-beacon'))return {status:'Unavailable',disabled:true,reason:'No eligible teammate'};
    if(action.id==='issueMission'&&!spectreIssueMissionCandidates().length)return {status:'Unavailable',disabled:true,reason:'No eligible expended teammate'};
    if(action.id==='medikit'&&!spectreMedicCandidates().length)return {status:'Unavailable',disabled:true,reason:'No wounded teammate'};
    if(action.id==='loadWeapon'&&!spectreLoaderCandidates(activation.operativeId).length)return {status:'Unavailable',disabled:true,reason:'No teammate with a ranged weapon'};
    if(action.id==='loadWeapon'&&['charge','dash','shoot'].some(id=>completed.has(id)))return {status:'Unavailable',disabled:true,reason:'Unavailable after Charge, Dash or Shoot'};
    if(completed.has('loadWeapon')&&['charge','dash','shoot'].includes(action.id))return {status:'Unavailable',disabled:true,reason:'Unavailable after Load Weapon'};
    if(action.id==='shoot'&&!playerAttackWeapons(activation.operativeId,'shoot').length)return {status:'Unavailable',disabled:true,reason:'No ranged weapon'};
    if(action.id==='shoot'&&isDeathwatchPlayerTeam()&&playerActionUses(activation,'shoot')){
      const minimumAp=Math.min(...playerAttackWeapons(activation.operativeId,'shoot').map(weapon=>1+deathwatchSecondShootExtraCost(activation,weapon.name)));
      if(minimumAp>remaining)return {status:'Insufficient AP',disabled:true,reason:`Second Shoot requires ${minimumAp} AP`};
    }
    if(action.id==='melee'&&!playerAttackWeapons(activation.operativeId,'melee').length)return {status:'Unavailable',disabled:true,reason:'No melee weapon'};
    if(['shoot','melee'].includes(action.id)&&!hasValidPlayerCombatTargets({}))return {status:'Unavailable',disabled:true,reason:'No valid target'};
    if(action.id==='hatch'&&state.missionId==='demolition-protocol'&&!closedMissionFeatures('hatchway').length)return {status:'Unavailable',disabled:true,reason:'No closed hatchway'};
    if(action.id==='breach'&&state.missionId==='demolition-protocol'&&!closedMissionFeatures('breach-point').length)return {status:'Unavailable',disabled:true,reason:'No breach point'};
    if(action.id==='breach'&&action.cost===1&&(completed.has('shoot')||completed.has('charge')))return {status:'Unavailable',disabled:true,reason:'Unavailable after Shoot or Charge'};
    if(action.id==='scoutRoom'){
      const scout=scoutRoomState();
      if(scout.reason!=='Available')return {status:'Unavailable',disabled:true,reason:scout.reason};
    }
    return {status:'Available',disabled:false,reason:'Available'};
  }

  function renderHumanActivationShell({title,name,wounds,maxWounds,baseApl,effectiveAp,remainingAp,startingAp,order,loadout,effects=[],completedActions=[],actions,onAction,onEnd,onFirstRoomEntry,portraitMarkup=''}){
    const groups=HUMAN_ACTION_GROUPS.map(group=>{
      const items=actions.filter(action=>action.group===group.id);
      if(!items.length)return '';
      return `<section class="activation-group human-action-group" aria-labelledby="human-group-${group.id}"><div class="activation-group-title"><div><strong id="human-group-${group.id}">${escapeHtml(group.label.toUpperCase())}</strong></div></div><div class="human-npo-action-list">${items.map(action=>{
        const stateInfo=action.state;
        const status=stateInfo.status||(stateInfo.disabled?'Unavailable':'Available');
        const detail=stateInfo.reason&&stateInfo.reason!==status?`, ${stateInfo.reason}`:'';
        const accessible=`${action.name}, ${action.cost} AP, ${status}${detail}, ${remainingAp} AP remaining`;
        return `<button type="button" class="btn secondary human-npo-action" data-human-action="${escapeHtml(action.id)}" ${stateInfo.disabled?'disabled':''} aria-label="${escapeHtml(accessible)}"${stateInfo.disabled?` aria-disabled="true" aria-description="${escapeHtml(stateInfo.reason)}"`:''}><span><strong>${escapeHtml(action.name)}</strong><small>${action.cost} AP</small></span><small class="human-action-status">${escapeHtml(stateInfo.reason)}</small></button>`;
      }).join('')}</div></section>`;
    }).filter(Boolean).join('');
    const history=completedActions.length?`<section class="summary-box human-completed-actions"><strong>Completed Actions</strong><ul>${completedActions.map(action=>`<li>✓ ${escapeHtml(action.summary||action.name)}</li>`).join('')}</ul></section>`:'';
    const bookkeeping=onFirstRoomEntry?'<div class="activation-bookkeeping" aria-label="Activation bookkeeping"><button type="button" class="btn ghost" id="firstRoomEntry">FIRST ROOM ENTRY</button></div>':'';
    const resolvedPortraitMarkup=portraitMarkup;

    showModal(title,`<div class="human-activation-shell${resolvedPortraitMarkup?' has-operative-portrait':''}">${resolvedPortraitMarkup?`<div class="experimental-activation-portrait" aria-hidden="true">${resolvedPortraitMarkup}</div>`:''}<h2>${escapeHtml(name)}</h2><div class="activation-profile-strip" role="status" aria-label="Activation profile"><span>Wounds: ${wounds}/${maxWounds}</span><span><strong>${remainingAp} / ${startingAp} AP remaining</strong></span>${loadout?`<span>${escapeHtml(loadout)}</span>`:''}${effects.map(effect=>`<span>${escapeHtml(effect)}</span>`).join('')}</div>${bookkeeping}${history}<div class="activation-groups">${groups}</div><div class="wizard-actions"><button class="btn ghost" data-close>Close Guide</button><button class="btn primary" id="endHumanActivation">End Activation</button></div></div>`,undefined,'human-activation');
    $$('[data-human-action]',modalBody).forEach(button=>button.onclick=()=>onAction(button.dataset.humanAction));
    if(onFirstRoomEntry)$('#firstRoomEntry').onclick=onFirstRoomEntry;
    $('#endHumanActivation').onclick=onEnd;
  }

  function renderHumanPlayerActionPicker(){
    if(waitForBattleRecap(renderHumanPlayerActionPicker))return;
    const activation=activePlayerActivation();
    if(!activation)return showPlayerActivation();
    if(playerActivationOperativeEliminated(activation.operativeId)){void completeHumanPlayerActivation();return;}
    if(activation.remainingAp<=0){
      const zeroCostAction=playerHumanActionCatalog(activation).some(action=>
        (action.cost===0||action.id==='hatch'&&spectreGuideScoutingAvailable())
        &&!playerHumanActionState(action,activation).disabled);
      if(!zeroCostAction){void completeHumanPlayerActivation();return;}
    }
    const operative=playerDefinition(activation.operativeId);
    const effects=[...(state.npoRuleState?.aplModifiers||[]),...(state.eventState?.playerAplModifiers||[])]
      .filter(item=>item.targetId===activation.operativeId)
      .map(item=>`${item.amount>0?'+':''}${item.amount} AP (${titleCaseRuleId(item.ruleId)})`);
    const loadout=(operative.weapons||[]).map(weapon=>weapon.name).filter(Boolean).join(' · ');
    const actions=playerHumanActionCatalog(activation).map(action=>({...action,state:playerHumanActionState(action,activation)}));
    renderHumanActivationShell({
      title:`${selectedPlayerTeamName().toUpperCase()} ACTIVATION`,name:playerName(activation.operativeId),
      wounds:playerCurrentWounds(activation.operativeId),maxWounds:operative.wounds,baseApl:activation.baseApl,
      effectiveAp:activation.effectiveApl,remainingAp:activation.remainingAp,startingAp:activation.startingAp,
      order:state.playerOperativeStates?.[activation.operativeId]?.order||'Tabletop',loadout,effects,
      completedActions:activation.resolvedActions||[],actions,onAction:selectHumanPlayerAction,
      onEnd:confirmEndHumanPlayerActivation,
      onFirstRoomEntry:unawakenedScoutRooms().length?()=>beginRoomAwakeningSelection('first-entry'):null,
      portraitMarkup:document.documentElement.dataset.ui==='tomb'&&selectedPlayerTeamName().toLowerCase()==='deathwatch'&&deathwatchPortraitImage(activation.operativeId)
        ?deathwatchPortraitSvg(activation.operativeId,'experimental-activation-portrait-svg')
        :document.documentElement.dataset.ui==='tomb'&&selectedPlayerTeamName().toLowerCase()==='death korps'&&deathKorpsPortraitImage(activation.operativeId)
        ?deathKorpsPortraitPhoto(activation.operativeId,'experimental-activation-portrait-svg'):''
    });
    renderOperativeStatusPanel(activation.operativeId);
  }

  function playerSequentialStage(action){
    const activation=activePlayerActivation();
    return {
      playerOperativeId:activation.operativeId,baseApl:activation.baseApl,apl:activation.effectiveApl,
      sequential:true,humanActionId:action.id,humanActionName:action.name,humanActionCost:action.cost,
      [action.id]:true,...(action.id==='melee'?{melee:true}:{}),threatRolls:{}
    };
  }

  function cancelCurrentHumanPlayerAction(){
    const activation=activePlayerActivation();
    if(!activation)return;
    activation.pendingAction=null;state.combatState=null;state.missionActionContext=null;state.weaponRuleResolution=null;
    save();renderHumanPlayerActionPicker();
  }

  function showSpectreSignalSelection(stage){
    const activation=activePlayerActivation();
    if(!activation||!isSpectrePlayerTeam())return cancelCurrentHumanPlayerAction();
    const beacon=activation.operativeId==='vox-relay-beacon';
    const candidates=inPlayLivingPlayerOperativeIds().filter(id=>id!==activation.operativeId&&playerDefinition(id)?.id!=='vox-relay-beacon');
    const choices=candidates.map(id=>'<option value="'+escapeHtml(id)+'">'+escapeHtml(playerName(id))+'</option>').join('');
    const requirement=beacon?'within 6 inches':'visible to the Vox-Operator';
    showModal('Spectre Signal',`<p>Select an eligible teammate ${requirement}. Confirm tabletop range, visibility and that the signalling operative is not within enemy Control Range.</p><div class="field"><label for="spectreSignalTarget">Recipient</label><select id="spectreSignalTarget"><option value="">Select an operative...</option>${choices}</select></div><div class="wizard-actions"><button class="btn ghost" id="cancelSpectreSignal">Cancel</button><button class="btn primary" id="confirmSpectreSignal" disabled>Confirm Signal · 1AP</button></div>`);
    $('#cancelSpectreSignal').onclick=cancelCurrentHumanPlayerAction;
    $('#spectreSignalTarget').onchange=()=>{$('#confirmSpectreSignal').disabled=!candidates.includes($('#spectreSignalTarget').value);};
    $('#confirmSpectreSignal').onclick=()=>{
      const targetId=$('#spectreSignalTarget').value;
      if(!candidates.includes(targetId)||!activePlayerActivation()?.pendingAction)return;
      if(!commitHumanPlayerAction(stage,{deferContinuation:true}))return;
      // Player APL is calculated from eventState.playerAplModifiers (not NPO modifiers).
      const effectId=`spectre-signal:${activation.activationId}:${targetId}`;
      if(!state.eventState.playerAplModifiers.some(item=>item.id===effectId))state.eventState.playerAplModifiers.push({id:effectId,sourceId:activation.operativeId,targetId,ruleId:'spectre-signal',amount:1,expires:'end-of-target-next-activation'});
      log(`${playerName(activation.operativeId)} signalled ${playerName(targetId)}: +1 APL until the end of the target's next activation.`);
      save();continueAfterCommittedHumanAction();
    };
  }

  function showSpectreSpecialistAction(stage,action){
    const activation=activePlayerActivation();
    if(!activation)return;
    let candidates=[];
    if(action.id==='issueMission')candidates=spectreIssueMissionCandidates();
    if(action.id==='medikit')candidates=spectreMedicCandidates();
    if(action.id==='loadWeapon')candidates=spectreLoaderCandidates(activation.operativeId);
    if(!candidates.length){cancelCurrentHumanPlayerAction();return;}
    const names=candidates.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(playerName(id))}</option>`).join('');
    const instructions={
      issueMission:'Select an expended teammate visible to the Veteran Sergeant. Confirm the Sergeant is outside all enemy Control Ranges. This operative may interrupt once with Elite Fieldcraft despite being expended, but cannot then counteract; Reposition remains prohibited if already used this turning point.',
      medikit:'Select a wounded friendly operative in the Medicae’s Control Range. Confirm the Medicae is outside enemy Control Range, and that Medic! has not saved the recipient during this turning point. Roll 2D3 on the tabletop and enter their total.',
      loadWeapon:'Select a friendly operative within the Loader’s Control Range and more than 3 inches from every enemy. The Loader must be outside enemy Control Range. That operative immediately performs a free Shoot action (not Guard) and may change order. Resolve its shooting on the tabletop and record any wounds in the roster before confirming.'
    };
    const totalField=action.id==='medikit'?'<div class="field"><label for="spectreMedikitTotal">2D3 total</label><select id="spectreMedikitTotal"><option value="">Select roll...</option>'+[2,3,4,5,6].map(n=>`<option value="${n}">${n}</option>`).join('')+'</select></div>':'';
    const confirmation=action.id==='medikit'?'<label class="check-row"><input id="spectreMedikitLegal" type="checkbox"> Recipient did not benefit from Medic! this turning point</label>':'<label class="check-row"><input id="spectreSpecialLegal" type="checkbox"> Confirm all tabletop conditions and resulting actions have been resolved</label>';
    showModal(action.name,`<p>${escapeHtml(instructions[action.id])}</p><div class="field"><label for="spectreSpecialTarget">Friendly operative</label><select id="spectreSpecialTarget"><option value="">Select an operative...</option>${names}</select></div>${totalField}${confirmation}<div class="wizard-actions"><button class="btn ghost" id="cancelSpectreSpecial">Back</button><button class="btn primary" id="confirmSpectreSpecial" disabled>Confirm · ${action.cost}AP</button></div>`);
    const confirm=$('#confirmSpectreSpecial');
    const update=()=>{confirm.disabled=!candidates.includes($('#spectreSpecialTarget').value)||!(action.id==='medikit'?$('#spectreMedikitLegal').checked&&Number($('#spectreMedikitTotal').value)>=2:$('#spectreSpecialLegal').checked);};
    $('#spectreSpecialTarget').onchange=update;
    $('#spectreMedikitTotal')?.addEventListener('change',update);
    $('#spectreMedikitLegal')?.addEventListener('change',update);
    $('#spectreSpecialLegal')?.addEventListener('change',update);
    $('#cancelSpectreSpecial').onclick=cancelCurrentHumanPlayerAction;
    confirm.onclick=()=>{
      const targetId=$('#spectreSpecialTarget').value;
      if(confirm.disabled||!candidates.includes(targetId))return;
      const healing=action.id==='medikit'?Number($('#spectreMedikitTotal').value):0;
      const woundsBefore=action.id==='medikit'?playerCurrentWounds(targetId):0;
      if(!commitHumanPlayerAction(stage,{deferContinuation:true}))return;
      if(action.id==='issueMission'){
        const record=spectreFieldcraftRecord();
        record.issuedOperativeIds.push(targetId);
        log(`${playerName(targetId)} may use Elite Fieldcraft despite being expended until the end of this turning point.`);
      }else if(action.id==='medikit'){
        const maximum=Number(playerDefinition(targetId)?.wounds||woundsBefore);
        const restored=Math.min(maximum,woundsBefore+healing);
        state.playerWounds=state.playerWounds||{};
        state.playerWounds[targetId]=restored;
        log(`${playerName(targetId)} recovered ${restored-woundsBefore} wounds using Medikit (${healing} rolled).`);
      }else{
        log(`${playerName(targetId)} performed a free Shoot action directed by ${playerName(activation.operativeId)} (Load Weapon). Record any inflicted wounds in the roster.`);
      }
      save();continueAfterCommittedHumanAction();
    };
  }
  function spectreGuideScoutingAvailable(){
    // Official commentary: territory scouted by the Guide remains scouted
    // even if the Guide is later incapacitated.
    return isSpectrePlayerTeam()&&(state.playerRoster||[]).some(id=>id.startsWith('guide-'));
  }
  function selectSpectreScoutHatchDiscount(stage,action){
    const activation=activePlayerActivation();
    const used=(activation?.resolvedActions||[]).some(record=>record.scoutTerrainDiscount);
    const proceed=discount=>{
      if(!activePlayerActivation()?.pendingAction)return;
      const cost=discount?0:1;
      activation.pendingAction.cost=cost;stage.humanActionCost=cost;stage.scoutTerrainDiscount=discount;
      save();
      if(state.missionId==='demolition-protocol')showActivationFeatureTargetSelection(stage,'operate-hatch');
      else showPendingHumanPlayerActionCompletion(stage,action,{hatch:'Confirm that Operate Hatch was completed on the tabletop.'},'Action Complete');
    };
    if(used){proceed(false);return;}
    showModal('Scout Terrain · Operate Hatch',`<p>Is this hatchway's access point scouted, and has this operative not used the Scout Terrain benefit in this activation? The Guide scouts terrain in your territory or within 3 inches of it. Territory terrain remains scouted if the Guide is incapacitated.</p><div class="wizard-actions"><button class="btn ghost" id="cancelScoutHatch">Cancel</button><button class="btn secondary" id="regularScoutHatch">No · 1AP</button><button class="btn primary" id="discountedScoutHatch">Yes · 0AP</button></div>`);
    $('#cancelScoutHatch').onclick=cancelCurrentHumanPlayerAction;
    if(activation.remainingAp<1)$('#regularScoutHatch').disabled=true;
    $('#regularScoutHatch').onclick=()=>{if(activation.remainingAp>=1)proceed(false);};
    $('#discountedScoutHatch').onclick=()=>proceed(true);
  }

  function selectHumanPlayerAction(actionId){
    const activation=activePlayerActivation();
    const action=playerHumanActionCatalog(activation).find(item=>item.id===actionId);
    if(!action||playerHumanActionState(action,activation).disabled)return;
    activation.pendingAction={activationId:activation.activationId,actionId:action.id,actionSequence:activation.actionSequence+1,cost:action.cost};
    const stage=playerSequentialStage(action);
    state.combatState={side:'player',stage};save();
    if(action.id==='signal'){showSpectreSignalSelection(stage);return;}
    if(['issueMission','medikit','loadWeapon'].includes(action.id)){showSpectreSpecialistAction(stage,action);return;}
    if(action.id==='shoot'||action.id==='melee'){
      showPendingPlayerAttackWizard(stage,action.id,result=>continuePlayerMultiTargetAttack(stage,action.id,result),cancelCurrentHumanPlayerAction);
      return;
    }
    if(action.id==='hatch'&&spectreGuideScoutingAvailable()){selectSpectreScoutHatchDiscount(stage,action);return;}
    if(action.id==='hatch'&&state.missionId==='demolition-protocol'){showActivationFeatureTargetSelection(stage,'operate-hatch');return;}
    if(action.id==='breach'&&state.missionId==='demolition-protocol'){showActivationFeatureTargetSelection(stage,'breach');return;}
    if(action.id==='breach'&&mission()?.actionGuide?.missionAction?.existingAction==='breach'){
      delete stage.breach;
      stage.breachSarcophagus=true;
      beginBreachSarcophagus(stage);return;
    }
    if(action.id==='pickUpMarker'){
      const available=missionEngine().sites.filter(site=>!state.missionState.sites[site.id]||state.missionState.sites[site.id]==='available');
      if(!available.length){
        console.error('[Recover Transponder] Pick Up Marker cannot resolve because no unresolved markers remain. Saved mission state was preserved.');
        cancelCurrentHumanPlayerAction();showToast('Pick Up Marker could not be completed. Mission progress was preserved.');return;
      }
      if(available.length===1){void performLocateItem(available[0].id,activation.operativeId,stage);return;}
      const choices=available.map(site=>`<button type="button" class="btn secondary big-action" data-locate-site="${escapeHtml(site.id)}">${escapeHtml(site.label.toUpperCase())}</button>`).join('');
      showModal('LOCATE ITEM',`<p>Which objective marker is this operative searching?</p><div class="human-npo-action-list">${choices}</div><div class="wizard-actions"><button class="btn ghost" id="cancelLocateItem">Back</button></div>`);
      $('#cancelLocateItem').onclick=cancelCurrentHumanPlayerAction;
      $$('[data-locate-site]',modalBody).forEach(button=>button.onclick=()=>{button.disabled=true;void performLocateItem(button.dataset.locateSite,activation.operativeId,stage);});
      return;
    }
    if(action.id==='scoutRoom'){
      const rooms=eligibleScoutRooms();
      if(!rooms.length){cancelCurrentHumanPlayerAction();return;}
      const choices=rooms.map(room=>`<button type="button" class="btn secondary human-npo-action scout-room-choice" data-activation-scout-room="${escapeHtml(room.id)}"><span><strong>${escapeHtml(room.label.toUpperCase())}</strong><small>Ready to scout</small></span></button>`).join('');
      showModal('SCOUT ROOM',`<p><strong>Which room is this operative scouting?</strong></p><p>Select the room this operative currently occupies. Only select it if the operative can legally perform Scout Room on the tabletop.</p><div class="human-npo-action-list">${choices}</div><div class="wizard-actions"><button class="btn ghost" id="cancelScoutRoom">Back</button></div>`);
      $('#cancelScoutRoom').onclick=cancelCurrentHumanPlayerAction;
      $$('[data-activation-scout-room]',modalBody).forEach(button=>button.onclick=()=>{button.disabled=true;void performScoutRoom(button.dataset.activationScoutRoom,activation.operativeId,stage);});
      return;
    }
    const descriptions={move:'Confirm that Reposition has been completed on the tabletop.',dash:'Confirm that Dash has been completed on the tabletop.',charge:'Confirm that Charge has been completed on the tabletop.',fallBack:'Confirm that Fall Back has been completed on the tabletop.',hatch:'Confirm that Operate Hatch is complete.',breach:'Confirm that Breach is complete.',objective:'Confirm that the mission action resolved successfully.'};
    const completionLabel=['move','dash','charge','fallBack'].includes(action.id)?'Movement Complete':'Action Complete';
    showPendingHumanPlayerActionCompletion(stage,action,descriptions,completionLabel);
  }

  function showPendingHumanPlayerActionCompletion(stage,action,descriptions={},completionLabel='Action Complete'){
    showModal(action.name,`<p>${escapeHtml(descriptions[action.id]||`Confirm ${action.name} is complete.`)}</p><div class="wizard-actions"><button class="btn ghost" id="cancelHumanPlayerAction">Cancel</button><button class="btn primary" id="commitHumanPlayerAction">${completionLabel}</button></div>`);
    $('#cancelHumanPlayerAction').onclick=cancelCurrentHumanPlayerAction;
    $('#commitHumanPlayerAction').onclick=()=>{
      const activation=activePlayerActivation(),pending=activation?.pendingAction,token=state;
      const valid=()=>state===token&&activePlayerActivation()===activation&&activation?.pendingAction===pending;
      const complete=()=>void completePlayerActivation(stage);
      if(['move','dash','charge','fallBack'].includes(action.id)&&scanCompletedMovement('player',stage.playerOperativeId,valid,complete))return;
      complete();
    };
  }

  function commitHumanPlayerAction(stage,{deferContinuation=false,deferPersistence=false}={}){
    const activation=activePlayerActivation(),pending=activation?.pendingAction;
    if(!activation||!pending||pending.activationId!==activation.activationId||pending.actionId!==stage.humanActionId)return false;
    if((activation.completedActionIds||[]).includes(pending.actionId)&&!playerMayRepeatAction(activation,pending.actionId))return false;
    const before=activation.remainingAp;
    if(!Number.isFinite(pending.cost)||pending.cost<0||pending.cost>before)return false;
    const attacks=[...pendingAttackResults(stage,'shoot'),...pendingAttackResults(stage,'melee')];
    const primary=attacks[0];
    const summary=primary?primary.attackType==='melee'?`${stage.humanActionName} · ${primary.targetName} · Dealt ${Number(primary.damageDealt??primary.damage??0)} · Suffered ${Number(primary.damageSuffered??0)}`:`${stage.humanActionName} · ${primary.targetName} · ${attacks.reduce((sum,item)=>sum+Number(item.damage||0),0)} damage`:stage.humanActionName;
    activation.remainingAp=before-pending.cost;
    activation.actionSequence=pending.actionSequence;
    if(pending.actionId==='shoot'&&isDeathwatchPlayerTeam()&&stage.deathwatchAmmoRule&&!deathwatchAmmoTransaction().used){
      deathwatchAmmoTransaction().used=true;
      deathwatchAmmoTransaction().rule=stage.deathwatchAmmoRule;
    }
    activation.completedActionIds=[...(activation.completedActionIds||[]),pending.actionId];
    activation.resolvedActions=[...(activation.resolvedActions||[]),{sequence:pending.actionSequence,id:pending.actionId,name:stage.humanActionName,summary,apCost:pending.cost,apBefore:before,apRemaining:activation.remainingAp,scoutTerrainDiscount:Boolean(stage.scoutTerrainDiscount),attackSummaries:attacks.map(item=>item.attackType==='melee'?{weaponName:item.weaponName||'',targetId:item.targetId,targetName:item.targetName,before:item.before,after:item.after,damage:item.damage,attackType:item.attackType,damageDealt:item.attackerDamageDealt,damageSuffered:item.defenderDamageDealt,attackerBefore:item.attackerBefore,attackerAfter:item.attackerAfter,defenderBefore:item.defenderBefore,defenderAfter:item.defenderAfter,attackerIncapacitated:item.attackerIncapacitated,defenderIncapacitated:item.defenderIncapacitated,fightTransactionId:item.fightTransactionId}:{weaponName:item.weaponName||'',targetId:item.targetId,targetName:item.targetName,before:item.before,after:item.after,damage:item.damage,attackType:item.attackType})}];
    const breachDetails=pending.actionId==='breach'?stage.breachSarcophagus?
      {kind:'sarcophagus',before:stage.missionBreachRecord?.previousTotal,after:stage.missionBreachRecord?.newTotal}:{kind:'wall'}:null;
    let hatchOpen=pending.actionId==='hatch'&&state.missionId==='demolition-protocol'?true:null;
    if(reconTrackingEnabled()&&['hatch','breach'].includes(pending.actionId)&&!stage.breachSarcophagus){
      const ids=window.TombWorldReconTracking.recordTerrainAction?.(state,battlefieldNumber(),'p:'+activation.operativeId,Number(playerDefinition(activation.operativeId)?.baseSize),pending.actionId==='hatch'?'hatch':'breach',door=>{
        if(breachDetails)breachDetails.target=door;
        else hatchOpen=!door.open;
      });
      // An unlocated operation invalidates the saved list until the next terrain review.
      state.reconTerrain=ids?{missionId:state.missionId,openDoors:ids}:null;
    }
    recordBattleRecap('player',activation,activation.resolvedActions.at(-1),activation.operativeId,playerName(activation.operativeId),['move','dash','charge','fallBack'].includes(pending.actionId),breachDetails,hatchOpen);
    const promptForFirstOpen=state.missionId==='scout-sub-crypt'&&['hatch','breach'].includes(pending.actionId)&&unawakenedScoutRooms().length>0;
    activation.pendingAction=null;state.combatState=null;state.missionActionContext=null;
    log(`${playerName(activation.operativeId)} completed ${summary}. ${activation.remainingAp} AP remaining.`);
    if(!deferPersistence){save();acknowledgeCurrentDiceRequest();}
    if(deferContinuation)return true;
    if(promptForFirstOpen){showFirstOpenPrompt(pending.actionId==='breach'?'breach':'operate-hatch');return true;}
    return continueAfterCommittedHumanAction();
  }

  function continueAfterCommittedHumanAction(){
    const activation=activePlayerActivation();
    if(!activation)return false;
    if(playerActivationOperativeEliminated(activation.operativeId)){void completeHumanPlayerActivation();return true;}
    if(activation.remainingAp<=0){
      const furtherFreeActions=playerHumanActionCatalog(activation).some(action=>
        (action.cost===0||action.id==='hatch'&&spectreGuideScoutingAvailable())
        &&!playerHumanActionState(action,activation).disabled);
      if(!furtherFreeActions){void completeHumanPlayerActivation();return true;}
    }
    renderHumanPlayerActionPicker();
    return true;
  }

  function buildThreatCheckResult(type,roll,threatBefore,threatAfter){
    const breach=type==='breach';
    return {
      version:1,type,roll,threatBefore,threatAfter,
      baseThreat:breach?1:0,rollThreat:roll>=4?1:0,acknowledged:false,presentationSeen:false
    };
  }

  function renderThreatCheckResult(stage){
    const result=stage.threatCheckResult;
    if(!result||result.acknowledged)return false;
    const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate=!isPvpMode()&&!result.presentationSeen&&!reducedMotion;
    if(!result.presentationSeen){
      result.presentationSeen=true;
      state.combatState={side:'player',stage:{...stage}};
      save();
    }
    const breach=result.type==='breach';
    const title=breach?'Breach · Threat Check Result':'Operate Hatch · Threat Check Result';
    const outcome=breach
      ?result.rollThreat?'+1 ADDITIONAL THREAT':'NO ADDITIONAL THREAT'
      :result.rollThreat?'+1 THREAT':'NO THREAT INCREASE';
    const change=result.threatBefore===result.threatAfter
      ?`Threat remains ${result.threatAfter}`
      :`Threat: ${result.threatBefore} <span aria-hidden="true">→</span><span class="sr-only"> to </span> ${result.threatAfter}`;
    const maximum=result.threatAfter===15&&result.threatBefore===result.threatAfter&&(result.baseThreat+result.rollThreat)>0
      ?'<p class="threat-check-maximum">Threat is already at maximum.</p>':'';
    const details=`<strong class="threat-check-outcome">${outcome}</strong><dl class="threat-check-breakdown">${breach?`<div><dt>Opening the Breach</dt><dd>+${result.baseThreat}</dd></div>`:''}<div><dt>Threat Check</dt><dd>+${result.rollThreat}</dd></div></dl><p class="threat-check-change">${change}</p>${maximum}`;
    showModal(title,`<section class="threat-check-result" role="status" aria-label="Threat Check result"><div class="threat-check-roll"><small>ROLL</small><div class="dice-row compact ${animate?'animated-roll':'settled'}" id="threatCheckResultDie">${animate?rollingDieHtml():dieHtml({value:result.roll,ariaLabel:`Committed roll: ${result.roll}`})}</div></div><div id="threatCheckResultDetails" ${animate?'hidden':''}>${details}</div><div class="wizard-actions"><button class="btn primary" id="continueThreatCheckResult" data-dialog-focus ${animate?'disabled':''}>Continue</button></div></section>`,undefined,'threat-check-result');
    const button=$('#continueThreatCheckResult');
    if(animate){
      void TombWorldDiceSfx.play();
      setTimeout(()=>{
        if(!button?.isConnected)return;
        const die=$('#threatCheckResultDie');
        die.innerHTML=dieHtml({value:result.roll,ariaLabel:`Committed roll: ${result.roll}`});
        die.classList.replace('animated-roll','settled');
        $('#threatCheckResultDetails').hidden=false;
        button.disabled=false;
        button.focus({preventScroll:true});
      },DICE_ROLL_ANIMATION_MS);
    }
    button.onclick=()=>{
      const button=$('#continueThreatCheckResult');button.disabled=true;
      result.acknowledged=true;
      state.combatState={side:'player',stage:{...stage}};
      save();commitHumanPlayerAction(stage);
    };
    return true;
  }

  function confirmEndHumanPlayerActivation(){
    const activation=activePlayerActivation();if(!activation)return;
    const message=(activation.resolvedActions||[]).length
      ?`${activation.remainingAp} AP remain${activation.remainingAp===1?'s':''}.`
      :'This operative has not performed any actions.';
    showModal('End Activation?',`<p>${escapeHtml(message)}</p><div class="wizard-actions"><button class="btn ghost" id="continueHumanPlayerActivation">Continue Activation</button><button class="btn primary" id="confirmEndHumanPlayerActivation">End Activation</button></div>`);
    $('#continueHumanPlayerActivation').onclick=renderHumanPlayerActionPicker;
    $('#confirmEndHumanPlayerActivation').onclick=()=>completeHumanPlayerActivation();
  }

  async function completeHumanPlayerActivation(){
    if(waitForBattleRecap(()=>void completeHumanPlayerActivation()))return true;
    const activation=state.lastActivation?.side==='player'?state.lastActivation:null;
    if(!activation)return;
    if(activation.committed){
      if(!activation.completionHookPending)return;
      closeModal();
      await executeMissionLifecycleHook('onPlayerActivationCompleted',{activationId:activation.activationId,operativeId:activation.operativeId});
      activation.completionHookPending=false;save();
      if(state.lastActivation===activation){state.lastActivation=null;save();}
      if(!checkGameEnd())render();
      return;
    }
    activation.committed=true;activation.completed=true;
    activation.completionHookPending=true;
    const operativeId=activation.operativeId,activationId=activation.activationId;
    if(!state.playerActivatedIds.includes(operativeId))state.playerActivatedIds.push(operativeId);
    state.playerReady=playerOperativesRemaining();state.playerActivated=state.playerActivatedIds.length;state.activationNumber++;
    const actions=[...(activation.resolvedActions||[])],summary=actions.map(item=>item.name).join(', ')||'No actions recorded';
    const attackSummaries=actions.flatMap(item=>item.attackSummaries||[]);
    state.activationHistory.unshift({side:'player',label:playerName(operativeId),summary,actions,attackSummary:attackSummaries.at(-1)||null,attackSummaries});
    expireActivationEffects(operativeId);advanceAfterActivation('player');
    log(`${playerName(operativeId)} completed activation: ${summary}.`);
    state.combatState=null;state.missionActionContext=null;save();closeModal();
    await executeMissionLifecycleHook('onPlayerActivationCompleted',{activationId,operativeId});
    activation.completionHookPending=false;save();
    if(state.lastActivation===activation){state.lastActivation=null;save();}
    if(!checkGameEnd())render();
  }

  
  const PLAYER_ACTION_COSTS={
    move:1,
    dash:1,
    charge:1,
    fallBack:2,
    shoot:1,
    melee:1,
    hatch:1,
    breach:2,
    objective:1
  };

  function playerActionCost(stage){
    return Object.entries(PLAYER_ACTION_COSTS).reduce((total,[key,cost])=>total+(stage[key]?cost:0),0)
      + (stage.missionBreachCommitted?Math.max(1,Number(stage.missionBreachCost)||2):0);
  }

  function structuredTextValues(value){
    if(typeof value==='string')return [value];
    if(Array.isArray(value))return value.flatMap(structuredTextValues);
    if(value&&typeof value==='object')return Object.values(value).flatMap(structuredTextValues);
    return [];
  }

  function qualifyingBreachDiscount(operative){
    if(!operative)return false;
    const {weapons=[], ...datacard}=operative;
    const datacardText=structuredTextValues(datacard).join(' ');
    if(/\bbreach marker\b|\bgrenadier\b|\bmine\b/i.test(datacardText))return true;
    return weapons.some(weapon=>{
      const rules=structuredTextValues(weapon.rules);
      return rules.some(rule=>/^Piercing(?: Crits)? 2(?:\s|$)/i.test(rule.trim()))
        &&!rules.some(rule=>/^(?:Blast|Torrent)(?:\s|$)/i.test(rule.trim()));
    });
  }

  function breachApCost(operative){
    return qualifyingBreachDiscount(operative)?1:2;
  }

  function breachSarcophagusApCost(operativeId){
    return breachApCost(playerDefinition(operativeId));
  }

  function canOfferBreachSarcophagus(stage,operativeId){
    if(state.missionId!=='destroy-sarcophagus'||state.gameEnd||state.nextSide!=='player'||state.phase!=='firefight')return false;
    if(!operativeId||!isPlayerOperativeInPlay(operativeId)||state.playerCasualtyIds.includes(operativeId))return false;
    if(stage.missionBreachCommitted||(activePlayerActivation()?.completedActionIds||[]).includes('breach'))return false;
    return Number(objectiveEngine?.getMissionHudModel().value||state.missionState?.destruction||0)<20;
  }

  // One renderer for all supplied Tomb UI cutouts (Deathwatch, Death Korps,
  // Necrons). Keep image selection separate from presentation so iOS WebKit
  // doesn't need to restore external images inside SVG paint surfaces.
  function portraitImageMarkup(src,cssClass='',factionClass=''){
    if(!src)return '';
    const classes=[cssClass,factionClass].filter(Boolean).join(' ');
    return `<img class="${escapeHtml(classes)}" src="${escapeHtml(src)}" width="384" height="384" decoding="async" draggable="false" alt="">`;
  }

  // Approved green Deathwatch cutouts shared by Standard and Experimental.
  // Uploaded filenames headtake / horder-slayer differ from operative IDs.
  const DEATHWATCH_PORTRAIT_ROOT='Assets/Images/TombUI/Deathwatch/';
  const DEATHWATCH_PORTRAITS=Object.freeze({
    sergeant:'Deathwatch_sergeant.png',aegis:'Deathwatch_aegis.png',
    breacher:'Deathwatch_breacher.png',blademaster:'Deathwatch_blademaster.png',
    marksman:'Deathwatch_marksman.png',demolisher:'Deathwatch_demolisher.png',
    'horde-slayer':'Deathwatch_horder-slayer.png',headtaker:'Deathwatch_headtake.png',
    gunner:'Deathwatch_gunner.png',bombard:'Deathwatch_bombard.png',
    disruptor:'Deathwatch_disruptor.png'
  });
  function deathwatchPortraitImage(id){
    const filename=DEATHWATCH_PORTRAITS[id];
    return filename?`${DEATHWATCH_PORTRAIT_ROOT}${filename}`:'';
  }
  // Reuse one decoded photograph for roster, selection, activation and combat.
  const warmedDeathwatchPortraitImages=new Map();
  function warmDeathwatchPortraitImages(ids){
    if(document.documentElement.dataset.ui!=='tomb')return;
    for(const id of ids){
      const src=deathwatchPortraitImage(id);
      if(!src||warmedDeathwatchPortraitImages.has(src))continue;
      const image=new Image();
      warmedDeathwatchPortraitImages.set(src,image);
      image.decoding='async';
      image.onerror=()=>{if(warmedDeathwatchPortraitImages.get(src)===image)warmedDeathwatchPortraitImages.delete(src);};
      image.src=src;
      if(typeof image.decode==='function')void image.decode().catch(()=>{});
    }
  }
  function deathwatchPortraitSvg(id,svgClass=''){
    return portraitImageMarkup(deathwatchPortraitImage(id),svgClass,'deathwatch-portrait-photo');
  }

  // User-photographed Death Korps cutouts shared by Standard and Experimental Tomb modes.
  const DEATH_KORPS_PORTRAIT_ROOT='Assets/Images/TombUI/DeathKorps/';
  const DEATH_KORPS_PORTRAITS=Object.freeze({
    watchmaster:'watchmaster',confidant:'confidant',sapper:'sapper',spotter:'spotter',
    'gunner-flamer':'gunner_flamer','gunner-grenade-launcher':'gunner_grenade',
    'gunner-meltagun':'gunner-meltagun','gunner-plasma-gun':'gunner_plasma',
    medic:'medic',sniper:'sniper',zealot:'zealot',bruiser:'bruiser',
    'trooper-1':'trooper_1','trooper-2':'trooper_2',
    'trooper-3':'trooper_3','trooper-4':'trooper_4',
    'trooper-5':'trooper_5',
    'vox-operator':'vox-operator_2',veteran:'veteran'
  });
  function deathKorpsPortraitImage(id){
    const filename=DEATH_KORPS_PORTRAITS[id];
    return filename?`${DEATH_KORPS_PORTRAIT_ROOT}Death_Korps_${filename}.png`:'';
  }
  function deathKorpsPortraitPhoto(id,cssClass=''){
    return portraitImageMarkup(deathKorpsPortraitImage(id),cssClass,'death-korps-portrait-photo');
  }
  // Keep one decoded image per unique photograph across roster, combat, and
  // activation screens. Return readiness so team setup can wait for first use.
  const warmedDeathKorpsPortraits=new Map();
  const readyDeathKorpsPortraits=new Map();
  function warmDeathKorpsPortraitImages(ids){
    const pending=[];
    for(const id of ids){
      const src=deathKorpsPortraitImage(id);
      if(!src)continue;
      if(warmedDeathKorpsPortraits.has(src)){
        pending.push(readyDeathKorpsPortraits.get(src));
        continue;
      }
      const image=new Image();
      warmedDeathKorpsPortraits.set(src,image);
      image.decoding='async';
      const loaded=new Promise(resolve=>{
        image.onload=resolve;
        image.onerror=()=>{
          if(warmedDeathKorpsPortraits.get(src)===image){
            warmedDeathKorpsPortraits.delete(src);
            readyDeathKorpsPortraits.delete(src);
          }
          resolve();
        };
      });
      image.src=src;
      const decoded=typeof image.decode==='function'?image.decode().catch(()=>{}):Promise.resolve();
      const ready=Promise.all([loaded,decoded]).then(()=>{});
      readyDeathKorpsPortraits.set(src,ready);
      pending.push(ready);
    }
    return Promise.all(pending);
  }
  function playerRosterPortraitMarkup(id,svgClass=''){
    if(selectedPlayerTeamName().toLowerCase()!=='death korps')return deathwatchPortraitSvg(id,svgClass);
    const src=deathKorpsPortraitImage(id);
    if(!src)return '<span class="death-korps-portrait-placeholder" aria-hidden="true">?</span>';
    return deathKorpsPortraitPhoto(id,svgClass);
  }
  function usesPlayerPortraitRail(){
    return document.documentElement.dataset.ui==='tomb'&&['deathwatch','death korps'].includes(selectedPlayerTeamName().toLowerCase());
  }

  const EXPERIMENTAL_NECRON_IMAGE_ROOT='Assets/Images/TombUI/NecronActivation/';

  function experimentalNecronPortraitImage(npo){
    if(!npo)return '';
    if(npo.type==='Canoptek Scarab Swarm')return `${EXPERIMENTAL_NECRON_IMAGE_ROOT}canoptek-scarab-swarm.webp`;
    if(npo.type==='Necron Warrior')return `${EXPERIMENTAL_NECRON_IMAGE_ROOT}${npo.weaponId==='gauss-reaper'?'necron-warrior-gauss-reaper':'necron-warrior-gauss-flayer'}.webp`;
    if(npo.type==='Canoptek Tomb Crawler')return `${EXPERIMENTAL_NECRON_IMAGE_ROOT}canoptek-tomb-crawler-${Number(npo.displayNumber)===2?2:1}.webp`;
    if(npo.type==='Geomancer')return `${EXPERIMENTAL_NECRON_IMAGE_ROOT}geomancer.webp`;
    if(npo.type==='Canoptek Macrocyte Accelerator')return `${EXPERIMENTAL_NECRON_IMAGE_ROOT}canoptek-macrocyte-accelerator.webp`;
    if(npo.type==='Canoptek Macrocyte Reanimator')return `${EXPERIMENTAL_NECRON_IMAGE_ROOT}canoptek-macrocyte-reanimator.webp`;
    if(npo.type==='Canoptek Macrocyte Warrior'){
      const number=Math.max(1,Math.min(3,Number(npo.displayNumber)||1));
      return `${EXPERIMENTAL_NECRON_IMAGE_ROOT}canoptek-macrocyte-warrior-${number}.webp`;
    }
    return '';
  }

  function experimentalNecronPortraitSvg(npo,filterId,svgClass=''){
    const src=experimentalNecronPortraitImage(npo);
    return portraitImageMarkup(src?`${src}?v=${APP_VERSION}`:'',svgClass,'experimental-necron-framed-svg');
  }

  function experimentalNecronPortraitMarkup(npo,filterId,svgClass=''){
    const portrait=experimentalNecronPortraitSvg(npo,filterId,svgClass);
    return portrait||'<img src="Assets/icon-192.png" alt="" aria-hidden="true">';
  }

  function experimentalNecronRosterMarkup(candidates,{inline=false}={}){
    const ordered=sortedNposForDisplay(candidates);
    const railOverflowClass=ordered.length>5?' is-overflowing':'';
    const items=ordered.map((npo,index)=>`<button type="button" class="experimental-roster-item" role="radio" aria-checked="false" tabindex="${index===0?'0':'-1'}" data-roster-npo="${escapeHtml(npo.id)}">
      <span class="experimental-roster-image">${experimentalNecronPortraitMarkup(npo,`experimentalNecronRosterTint-${index}`,'experimental-roster-tinted-svg')}</span>
      <span class="experimental-roster-name">${escapeHtml(npoName(npo))}</span>
    </button>`).join('');
    const instruction=isPvpMode()
      ? 'Select a Ready Necron from the roster rail.'
      : `Use the Threat Principle: choose a Necron that can threaten or use an ability, is not in cover, then is closest to a ${escapeHtml(playerSideLabel())} operative. Resolve any remaining tie randomly, then select that Ready Necron below.`;

    return `<section class="experimental-roster-picker experimental-necron-roster-picker"${inline?' id="experimentalInlineNecronPicker"':''}>
      <p class="experimental-roster-instruction" tabindex="-1" data-dialog-focus>${instruction}</p>
      <div class="experimental-roster-rail-shell">
        <div class="experimental-roster-rail experimental-necron-roster-rail${railOverflowClass}" role="radiogroup" aria-label="Ready Necron operatives">${items}</div>
      </div>
      <section class="experimental-roster-detail" aria-live="polite">
        <div class="experimental-roster-detail-image placeholder" id="experimentalNecronRosterDetailImage" aria-hidden="true"><img src="Assets/icon-192.png" alt=""></div>
        <div class="experimental-roster-detail-copy">
          <p class="eyebrow">NECRON OPERATIVE</p>
          <h3 id="experimentalNecronRosterDetailName">Choose a Necron</h3>
          <p id="experimentalNecronRosterDetailRole">Select an operative above.</p>
          <div class="experimental-roster-stats placeholder" id="experimentalNecronRosterStats" aria-hidden="true">
            <span><small>APL</small><strong>—</strong></span>
            <span><small>MOVE</small><strong>—</strong></span>
            <span><small>SAVE</small><strong>—</strong></span>
            <span><small>WOUNDS</small><strong>—</strong></span>
          </div>
        </div>
      </section>
      <div class="wizard-actions experimental-roster-actions">
        ${inline?'':'<button class="btn ghost" data-close>Close Guide</button>'}
        <button class="btn primary" id="confirmExperimentalNecronSelection" disabled>Begin Activation</button>
      </div>
    </section>`;
  }

  function showExperimentalNecronRosterRail(candidates){
    showModal(isPvpMode()?'NECRON ACTIVATION':'SELECT NECRON TO ACTIVATE',experimentalNecronRosterMarkup(candidates));
    modal.classList.add('experimental-roster-rail-modal');
    bindExperimentalNecronRosterRail(modal);
  }

  function bindExperimentalNecronRosterRail(root){
    const updateRosterNameDensity=()=>{
      $$('[data-roster-npo]',root).forEach(button=>{
        const name=button.querySelector('.experimental-roster-name');
        if(!name)return;
        button.classList.remove('single-line-name');
        const lineHeight=parseFloat(getComputedStyle(name).lineHeight)||0;
        if(lineHeight&&name.scrollHeight<=lineHeight*1.35)button.classList.add('single-line-name');
      });
    };
    requestAnimationFrame(updateRosterNameDensity);

    let selectedId='';
    const confirm=$('#confirmExperimentalNecronSelection',root);
    const detailImage=$('#experimentalNecronRosterDetailImage',root);
    const detailName=$('#experimentalNecronRosterDetailName',root);
    const detailRole=$('#experimentalNecronRosterDetailRole',root);
    const stats=$('#experimentalNecronRosterStats',root);

    const selectNpo=id=>{
      selectedId=id;
      $$('[data-roster-npo]',root).forEach(button=>{
        const selected=button.dataset.rosterNpo===selectedId;
        button.classList.toggle('selected',selected);
        button.setAttribute('aria-checked',String(selected));
        button.tabIndex=selected?0:-1;
      });
      const npo=readyNpos().find(item=>item.id===selectedId);
      if(!npo)return;
      const definition=npoDefinition(npo.type)||{};
      const loadout=definition.loadoutOptions?.find(option=>option.id===npo.weaponId)?.name||npoWeapon(definition,npo.weaponId)?.name||definition.faction||'Necron operative';
      detailImage.innerHTML=experimentalNecronPortraitMarkup(npo,'experimentalNecronRosterDetailTint','experimental-roster-tinted-svg');
      detailImage.classList.remove('placeholder');
      detailName.textContent=npoName(npo);
      detailRole.textContent=loadout;
      stats.innerHTML=`<span><small>APL</small><strong>${escapeHtml(String(effectiveApl(npo.id,definition.apl??npo.apl??2)))}</strong></span><span><small>MOVE</small><strong>${escapeHtml(String(definition.move??npo.move??'—'))}"</strong></span><span><small>SAVE</small><strong>${escapeHtml(String(definition.save??npo.save??'—'))}+</strong></span><span><small>WOUNDS</small><strong>${escapeHtml(String(npo.wounds))} / ${escapeHtml(String(npo.maxWounds??definition.wounds??'—'))}</strong></span>`;
      stats.classList.remove('placeholder');
      stats.removeAttribute('aria-hidden');
      confirm.disabled=false;
    };

    $$('[data-roster-npo]',root).forEach(button=>{
      button.onclick=()=>selectNpo(button.dataset.rosterNpo);
      button.onkeydown=event=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
        event.preventDefault();
        const controls=$$('[data-roster-npo]',root);
        const current=controls.indexOf(button);
        const next=event.key==='Home'?0:event.key==='End'?controls.length-1:event.key==='ArrowLeft'?(current-1+controls.length)%controls.length:(current+1)%controls.length;
        controls[next].focus();
        selectNpo(controls[next].dataset.rosterNpo);
      };
    });
    confirm.onclick=()=>{
      if(state.activeNpoId&&state.lastActivation?.npoId===state.activeNpoId&&!state.lastActivation.committed){continueNpoActivation();return;}
      const npo=readyNpos().find(item=>item.id===selectedId);
      if(npo)beginNpoActivation(npo,{refreshPlayCard:root.id==='experimentalInlineNecronPicker'});
      else{
        if(root.id!=='experimentalInlineNecronPicker')closeModal();
        render();
        showToast('That Necron is no longer Ready. Choose another Ready Necron.');
      }
    };
  }

  function experimentalDeathwatchRosterMarkup(candidates,{inline=false}={}){
    if(selectedPlayerTeamName().toLowerCase()==='deathwatch')warmDeathwatchPortraitImages(candidates);
    if(selectedPlayerTeamName().toLowerCase()==='death korps')warmDeathKorpsPortraitImages(candidates);
    const items=candidates.map((id,index)=>{
      return `<button type="button" class="experimental-roster-item" role="radio" aria-checked="false" tabindex="${index===0?'0':'-1'}" data-roster-operative="${escapeHtml(id)}">
        <span class="experimental-roster-image">${playerRosterPortraitMarkup(id,'experimental-roster-tinted-svg')}</span>
        <span class="experimental-roster-name">${escapeHtml(playerName(id))}</span>
      </button>`;
    }).join('');

    return `<section class="experimental-roster-picker"${inline?' id="experimentalInlineDeathwatchPicker"':''}>
      <p class="experimental-roster-instruction" tabindex="-1" data-dialog-focus>Select a Ready operative from the roster rail.</p>
      <div class="experimental-roster-rail-shell">
        <div class="experimental-roster-rail experimental-deathwatch-roster-rail" role="radiogroup" aria-label="Ready Deathwatch operatives">${items}</div>
      </div>
      <section class="experimental-roster-detail" aria-live="polite">
        <div class="experimental-roster-detail-image placeholder" id="experimentalRosterDetailImage" aria-hidden="true"><img src="Assets/icon-192.png" alt=""></div>
        <div class="experimental-roster-detail-copy">
          <p class="eyebrow">${escapeHtml(selectedPlayerTeamName().toUpperCase())} OPERATIVE</p>
          <h3 id="experimentalRosterDetailName">Choose an operative</h3>
          <p id="experimentalRosterDetailRole">Select an operative above.</p>
          <div class="experimental-roster-stats placeholder" id="experimentalRosterStats" aria-hidden="true">
            <span><small>APL</small><strong>—</strong></span>
            <span><small>MOVE</small><strong>—</strong></span>
            <span><small>SAVE</small><strong>—</strong></span>
            <span><small>WOUNDS</small><strong>—</strong></span>
          </div>
        </div>
      </section>
      <div class="wizard-actions experimental-roster-actions">
${inline?'':'<button class="btn ghost" data-close>Close Guide</button>'}
        <button class="btn primary" id="confirmExperimentalRosterSelection" disabled>Begin Activation</button>
      </div>
    </section>`;
  }

  function showExperimentalDeathwatchRosterRail(candidates){
    showModal(`${selectedPlayerTeamName().toUpperCase()} ACTIVATION`,experimentalDeathwatchRosterMarkup(candidates));
    modal.classList.add('experimental-roster-rail-modal');
    bindExperimentalDeathwatchRosterRail(modal);
  }

  function bindExperimentalDeathwatchRosterRail(root){
    const updateRosterNameDensity=()=>{
      $$('[data-roster-operative]',root).forEach(button=>{
        const name=button.querySelector('.experimental-roster-name');
        if(!name)return;
        button.classList.remove('single-line-name');
        const lineHeight=parseFloat(getComputedStyle(name).lineHeight)||0;
        if(lineHeight&&name.scrollHeight<=lineHeight*1.35)button.classList.add('single-line-name');
      });
    };
    requestAnimationFrame(updateRosterNameDensity);

    let selectedId='';
    const confirm=$('#confirmExperimentalRosterSelection',root);
    const detailImage=$('#experimentalRosterDetailImage',root);
    const detailName=$('#experimentalRosterDetailName',root);
    const detailRole=$('#experimentalRosterDetailRole',root);
    const stats=$('#experimentalRosterStats',root);

    const selectOperative=id=>{
      selectedId=id;
      $$('[data-roster-operative]',root).forEach(button=>{
        const selected=button.dataset.rosterOperative===selectedId;
        button.classList.toggle('selected',selected);
        button.setAttribute('aria-checked',String(selected));
        button.tabIndex=selected?0:-1;
      });
      const operative=livePlayerOperative(selectedId)||playerDefinition(selectedId)||{};
      const definition=playerDefinition(selectedId)||operative;
      const apl=effectiveApl(selectedId,Number(definition.apl||3));
      detailImage.innerHTML=playerRosterPortraitMarkup(selectedId,'experimental-roster-tinted-svg');
      detailImage.classList.remove('placeholder');
      detailName.textContent=playerName(selectedId);
      detailRole.textContent=operative.role||'Operative';
      stats.innerHTML=`<span><small>APL</small><strong>${escapeHtml(String(apl))}</strong></span><span><small>MOVE</small><strong>${escapeHtml(String(operative.move??'—'))}"</strong></span><span><small>SAVE</small><strong>${escapeHtml(String(operative.save??'—'))}+</strong></span><span><small>WOUNDS</small><strong>${escapeHtml(String(playerCurrentWounds(selectedId)))} / ${escapeHtml(String(definition.wounds??'—'))}</strong></span>`;
      stats.classList.remove('placeholder');
      stats.removeAttribute('aria-hidden');
      confirm.disabled=false;
    };

    $$('[data-roster-operative]',root).forEach(button=>{
      button.onclick=()=>selectOperative(button.dataset.rosterOperative);
      button.onkeydown=event=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
        event.preventDefault();
        const controls=$$('[data-roster-operative]',root);
        const current=controls.indexOf(button);
        const next=event.key==='Home'?0:event.key==='End'?controls.length-1:event.key==='ArrowLeft'?(current-1+controls.length)%controls.length:(current+1)%controls.length;
        controls[next].focus();
        selectOperative(controls[next].dataset.rosterOperative);
      };
    });
    confirm.onclick=()=>{
      if(!selectedId)return;
      if(activePlayerActivation()){void resumeCheckpointedGameplayContext();return;}
      beginPlayerActivation(selectedId,{refreshPlayCard:root.id==='experimentalInlineDeathwatchPicker'});
    };
  }

function showPlayerActivation(){
    const active=activePlayerActivation();
    if(active){void resumeCheckpointedGameplayContext();return;}
    const candidates=remainingPlayerOperatives();
    if(!candidates.length){state.playerReady=0;setNextActivation('npo');save();render();return;}
    if(candidates.length===1){beginPlayerActivation(candidates[0]);return;}
    if(usesPlayerPortraitRail()){
      showExperimentalDeathwatchRosterRail(candidates);
      return;
    }
    const options=candidates.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(playerName(id))}</option>`).join('');
    showModal(`${selectedPlayerTeamName().toUpperCase()} ACTIVATION`,`<p>Choose a Ready operative.</p><div class="field"><label for="humanPlayerSelection">Ready operative</label><select id="humanPlayerSelection" data-dialog-focus><option value="">Select a Ready operative</option>${options}</select></div><div class="wizard-actions"><button class="btn ghost" data-close>Close Guide</button><button class="btn primary" id="confirmHumanPlayerSelection" disabled>Continue</button></div>`);
    $('#humanPlayerSelection').onchange=()=>{$('#confirmHumanPlayerSelection').disabled=!$('#humanPlayerSelection').value;};
    $('#confirmHumanPlayerSelection').onclick=()=>beginPlayerActivation($('#humanPlayerSelection').value);
  }

  function playerActivationSummary(stage){
    const actions=[];
    if(stage.move)actions.push('Move');
    if(stage.dash)actions.push('Dash');
    if(stage.charge)actions.push('Charge');
    if(stage.fallBack)actions.push('Fall Back');
    if(stage.shoot)actions.push('Shooting attack resolved');
    if(stage.melee)actions.push('Melee attack resolved');
    if(stage.hatch)actions.push('Operate Hatch');
    if(stage.breach)actions.push('Breach');
    if(stage.objective)actions.push('Mission action');
    if(stage.missionBreachCommitted)actions.push('Breach Sarcophagus');
    return actions.length?actions.join(', '):'No actions recorded';
  }

  function newlyEliminated(attack){
    return attack&&Number(attack.before)>0&&Number(attack.after)<=0;
  }

  function renderEliminationSummary(attack){
    if(!newlyEliminated(attack)||document.documentElement.dataset.ui==='tomb')return '';
    const side=attack.side==='player'?'PLAYER':'NPO';
    return `<section class="elimination-banner" aria-label="${side} eliminated">
      <span class="elimination-icon" aria-hidden="true">☠</span>
      <div><small>${side} ELIMINATED</small><strong>${escapeHtml(attack.targetName)}</strong></div>
    </section>`;
  }

  function multiTargetSummaryPortrait(result,sequence){
    if(document.documentElement.dataset.ui!=='tomb'||!result?.targetId)return '';
    const id=result.targetId;
    const targetSide=result.side||result.defenderSide||sequence?.orderedTargets?.find(item=>item.targetId===id)?.targetSide;
    let portrait='';
    let scarabClass='';
    if(targetSide==='player'&&selectedPlayerTeamName().toLowerCase()==='deathwatch'&&playerDefinition(id)){
      portrait=deathwatchPortraitSvg(id,'blast-result-portrait-artwork');
    }else if(targetSide==='player'&&selectedPlayerTeamName().toLowerCase()==='death korps'&&playerDefinition(id)){
      portrait=deathKorpsCombatPortraitSvg(id,'blast-result-portrait-artwork');
    }else if(targetSide==='npo'){
      const npo=state.roster.find(item=>item.id===id);
      if(npo){
        portrait=experimentalNecronPortraitSvg(npo,'blastResultNecronPortrait','blast-result-portrait-artwork');
        if(portrait&&npo.type==='Canoptek Scarab Swarm')scarabClass=' scarab-swarm-portrait';
      }
    }
    return portrait?`<span class="blast-result-portrait${scarabClass}" aria-hidden="true">${portrait}</span>`:'';
  }

  function renderAttackSummary(attack,{portraitHtml=''}={}){
    const lethal=newlyEliminated(attack);
    const tombElimination=lethal&&document.documentElement.dataset.ui==='tomb';
    const hot=attack.hot;
    const hotSummary=hot?`<div class="summary-box hot-attack-summary"><strong>D6 Roll: ${hot.roll}</strong><p>${hot.damage?`Attacker suffered ${hot.damage} damage (${hot.woundsBefore} → ${hot.woundsAfter} wounds).`:'Attacker suffered no damage.'}</p></div>`:'';
    return `<section class="attack-confirmation-card ${lethal?'eliminated':''}${portraitHtml?' has-target-portrait':''}${tombElimination?' experimental-eliminated-card':''}">
      ${portraitHtml}
      <div class="attack-confirmation-heading">
        <small>${attack.attackType==='shoot'?'SHOOTING':'MELEE'}</small>
        ${lethal&&!tombElimination?'<span class="eliminated-badge">☠ ELIMINATED</span>':''}
      </div>
      <strong class="attack-confirmation-target">${escapeHtml(attack.targetName)}</strong>
      <div class="attack-confirmation-stats">
        <div><small>Damage</small><strong>${attack.damage}</strong></div>
        <div><small>Wounds</small><strong>${attack.before} → <span class="${lethal?'zero-wounds':''}">${attack.after}</span></strong></div>
      </div>
      ${tombElimination?'<strong class="experimental-eliminated-label">ELIMINATED</strong>':''}
      ${hotSummary}
    </section>`;
  }

  // Only show rules that demonstrably changed this shooting resolution.
  // Derive each entry from the committed dice/results so saved combat renders identically.
  function appliedShootingRuleMessages(combat){
    if(combat?.attackType!=='shoot'||combat.recordedOutcome||!Array.isArray(combat.attackDice)||!combat.attackDice.length)return [];
    const attackDice=combat.attackDice,profile=combat.profile||{},messages=[];
    if(combat.saveDice?.some(d=>d.cover))messages.push('Cover retained one normal save without a roll.');
    const conversions=type=>attackDice.filter(die=>die[type]).length;
    const severe=conversions('severeConverted');
    if(severe)messages.push(`Severe: ${severe} normal ${severe===1?'success became a critical success':'successes became critical successes'}.`);
    const punishing=conversions('punishingConverted');
    if(punishing)messages.push(`Punishing: ${punishing} failed attack die retained as a normal success.`);
    const rending=conversions('rendingConverted');
    if(rending)messages.push(`Rending: ${rending} normal ${rending===1?'success became a critical success':'successes became critical successes'}.`);
    const lethal=Number(profile.critThreshold||6);
    const lethalCrits=lethal<6?attackDice.filter(die=>die.retained&&die.kind==='crit'&&Number(die.value)>=lethal&&Number(die.value)<6&&!die.severeConverted&&!die.rendingConverted).length:0;
    if(lethalCrits)messages.push(`Lethal ${lethal}+: ${lethalCrits} ${lethalCrits===1?'roll counted':'rolls counted'} as critical.`);
    const accurate=attackDice.filter(die=>die.retained&&String(die.automatic||'').toLowerCase().startsWith('accurate')).length;
    if(accurate)messages.push(`Accurate: ${accurate} normal ${accurate===1?'success retained':'successes retained'} automatically.`);
    for(const rule of ['balanced','ceaseless']){
      const count=attackDice.filter(die=>die.rerolledBy===rule).length;
      if(count)messages.push(`${rule[0].toUpperCase()+rule.slice(1)}: ${count} ${count===1?'die':'dice'} re-rolled.`);
    }
    // When Devastating incapacitated the defender, no defense dice were requested;
    // do not misleadingly credit Piercing for eliminating a roll that never happened.
    if(!combat.devastatingIncapacitated&&Array.isArray(combat.saveDice)){
      const baseline=3,actual=effectiveDefenseDiceCount(profile,attackDice,baseline);
      if(actual<baseline&&combat.saveDice.length===actual){
        const piercing=Math.max(0,Number(profile.ap||0));
        const criticalPresent=attackDice.some(die=>die.retained&&die.kind==='crit');
        const critPiercing=criticalPresent?weaponRuleValue(profile,'piercing-crits'):0;
        const applied=critPiercing>piercing?`Piercing Crits ${critPiercing}`:`Piercing ${piercing}`;
        messages.push(`${applied}: defense dice ${baseline} → ${actual}.`);
      }
    }
    const devastating=weaponRuleValue(profile,'devastating');
    const damage=Number(combat.devastatingDamage||0);
    if(devastating>0&&damage>0)messages.push(`Devastating ${devastating}: ${damage} immediate damage from critical successes.`);
    return messages;
  }

  function shootingRulesAppliedHtml(combat){
    if(document.documentElement.dataset.ui!=='tomb')return '';
    const messages=appliedShootingRuleMessages(combat);
    return messages.length
      ? `<section class="combat-applied-rules" aria-label="Rules applied"><small>RULES APPLIED</small><ul>${messages.map(message=>`<li>${escapeHtml(message)}</li>`).join('')}</ul></section>`
      : '';
  }

  function renderCombatResolution(combat,{pending=false,animate=true,showParticipants=true}={}){
    const tombElimination=newlyEliminated(combat)&&document.documentElement.dataset.ui==='tomb';
    const elimination=renderEliminationSummary({
      ...combat,side:combat.defenderSide,targetName:combat.defenderName
    });
    const diceStages=combat.recordedOutcome
      ? '<div class="combat-stage"><small>TABLETOP RESOLUTION</small><p>Physical dice and retained successes resolved by the player.</p></div>'
      : combatDiceStageHtml('attacker','ATTACK DICE',`<div class="dice-row ${animate?'animated-roll':'settled'}" data-combat-attack-dice>${combat.attackDice.map(d=>animate?rollingDieHtml():dieHtml(d)).join('')}</div>`,shootingRulesAppliedHtml(combat)?'':severeAppliedHtml(combat.attackDice,combat.severeApplied))
        +combatDiceStageHtml('defender','DEFENSE DICE',`<div class="dice-row ${animate?'animated-roll':'settled'}" data-combat-save-dice>${combat.saveDice.length?combat.saveDice.map(d=>animate?rollingDieHtml():dieHtml(d)).join(''):'<span class="muted">No defense dice rolled</span>'}</div>`,combat.coverRetained?'<span class="cover-retain">+ 1 retained normal cover save</span>':'',tombElimination);
    return `<section class="combat-resolution" aria-label="Combat resolution">
      ${showParticipants?`<div class="damage-summary combat-participants">
        <div><small>Attacker</small><strong>${escapeHtml(combat.attackerName)}</strong></div>
        <div><small>Defender</small><strong>${escapeHtml(combat.defenderName)}</strong></div>
        <div><small>Attack type</small><strong>${combat.attackType==='shoot'?'Shooting':'Melee'}</strong></div>
        ${combat.recordedOutcome?'':`<div><small>Retained saves</small><strong>${combat.retainedSaves??(combat.coverRetained?1:0)}</strong></div>`}
      </div>`:''}
      ${diceStages}
      ${shootingRulesAppliedHtml(combat)}
      ${elimination}
      ${combatAbilityReminder(combat)}
      ${(combat.eventMessages||combat.profile?.eventMessages||[]).map(message=>`<div class="summary-box"><strong>${escapeHtml(message)}</strong></div>`).join('')}
      ${combat.dimensionalBanishmentTriggered?`<div class="summary-box"><strong>Normal attack damage:</strong> ${combat.before} → ${combat.dimensionalBanishmentRemainingWounds}<br><strong>Dimensional Banishment:</strong> ${combat.dimensionalBanishmentIncapacitated?'incapacitated':'survived'}</div>`:''}
      <div class="damage-summary">
        <div><small>${combat.recordedOutcome?'Retained normal successes':'Unsaved normal hits'}</small><strong>${combat.normalRemaining}</strong></div>
        <div><small>${combat.recordedOutcome?'Retained critical successes':'Unsaved critical hits'}</small><strong>${combat.critRemaining}</strong></div>
        <div><small>${pending?'Pending damage':'Total damage'}</small><strong>${combat.damage}</strong></div>
        <div><small>Wounds</small><strong>${combat.before} → ${combat.after}</strong></div>
      </div>
      ${tombElimination&&combat.recordedOutcome?'<strong class="experimental-eliminated-label">ELIMINATED</strong>':''}
    </section>`;
  }

  function combatAttackLabel(profile){
    return `${profile.dice} dice · ${profile.hit}+`;
  }

  function deathKorpsCombatPortraitSvg(id,svgClass=''){
    return deathKorpsPortraitPhoto(id,svgClass);
  }
  // Shared shooting dice cards reuse the Fight Roll portrait markup and styling.
  // Templates live in the current combat modal so restored/animated rolls
  // never display a portrait belonging to a previous opponent.
  function combatDiceStageHtml(role,heading,diceRow,details='',eliminated=false){
    const slot=role==='attacker'?'Attacker':'Defender';
    const defeatedDefender=role==='defender'&&eliminated;
    const portrait=document.documentElement.dataset.ui==='tomb'
      ? $(`#combat${slot}PortraitTemplate`)?.innerHTML||'' : '';
    const name=portrait?$('#combat'+slot+'Name')?.textContent||'':'';
    const portraitClass=portrait?' fight-roll-pool shooting-roll-pool has-fight-portrait':'';
    return `<section class="combat-stage${portraitClass}${defeatedDefender?' experimental-eliminated-card':''}" aria-label="${escapeHtml(heading)}${name?` for ${escapeHtml(name)}`:''}${defeatedDefender?', eliminated':''}">${portrait}<small>${escapeHtml(heading)}</small>${name?`<strong class="shooting-roll-participant">${escapeHtml(name)}</strong>`:''}${diceRow}${details}${defeatedDefender?'<strong class="experimental-eliminated-label">ELIMINATED</strong>':''}</section>`;
  }
  function showSharedCombatResolutionScreen({title,attackerName,defenderName,attackerPortrait='',defenderPortrait='',attackType,weaponName,attackLabel='',defenseLabel,cancelId,continueId,guidanceHtml='',rulesHtml='',extraHtml='',detailsHtml='',progressHtml=''}){
    showModal(title,`
      <section class="dedicated-combat-screen" aria-label="Combat resolution screen">
        <template id="combatAttackerPortraitTemplate">${attackerPortrait}</template>
        <template id="combatDefenderPortraitTemplate">${defenderPortrait}</template>
        <div class="damage-summary combat-participants compact-combat-profile combat-summary-grid${attackLabel?' has-attack-profile':''}">
          <div class="combat-participant-pill"><small>Attacker</small><strong class="combat-summary-value" id="combatAttackerName">${escapeHtml(attackerName)}</strong></div>
          <div class="combat-participant-pill"><small>Defender</small><strong class="combat-summary-value" id="combatDefenderName">${escapeHtml(defenderName)}</strong></div>
          <div><small>Attack type</small><strong class="combat-summary-value">${attackType==='shoot'?'Shooting':'Melee'}</strong></div>
          <div><small>Weapon</small><strong class="combat-summary-value">${escapeHtml(weaponName)}</strong></div>
          ${attackLabel?`<div><small>Attack</small><strong class="combat-summary-value">${escapeHtml(attackLabel)}</strong></div>`:''}
          <div><small>Defense</small><strong class="combat-summary-value">${escapeHtml(defenseLabel)}</strong></div>
        </div>
        ${guidanceHtml}
        ${rulesHtml}
        ${extraHtml}
        ${progressHtml}
        <div id="automaticCombat" class="combat-results combat-dice-area" aria-live="polite"></div>
        <div id="combatResults" class="combat-results" aria-live="polite"></div>
        <div id="combatDetails">${detailsHtml}</div>
        <div class="wizard-actions combat-resolution-footer"><button class="btn ghost" id="${cancelId}">Cancel</button><button class="btn primary" id="${continueId}" disabled>Continue</button></div>
      </section>`);
    modal.classList.add('combat-resolution-modal');
    window.scrollTo({top:0,left:0,behavior:'auto'});
    modal.scrollTop=0;
    modalBody.scrollTop=0;
    return {dice:$('#automaticCombat'),results:$('#combatResults'),cancelButton:$(`#${cancelId}`),continueButton:$(`#${continueId}`)};
  }

  function showCombatResumeRecovery(onReturn){
    console.error('[Combat] Guided weapon-rule combat screen could not be restored.');
    showModal('Combat could not resume',`<p>No dice or damage were committed. Return to the combat screen and try again.</p><div class="wizard-actions"><button class="btn primary" id="returnToCombat">Return to Combat</button></div>`);
    $('#returnToCombat').onclick=onReturn;
  }

  function resumeCombatAfterWeaponRuleCheck({render,onMounted,onRecovery}){
    if(weaponRuleResumePending)return;
    weaponRuleResumePending=true;
    save();
    requestAnimationFrame(()=>{
      let mounted=null;
      try{
        mounted=render();
      }catch(error){
        console.error('[Combat] Guided weapon-rule combat screen render failed.',error);
      }finally{
        weaponRuleResumePending=false;
      }
      const combatResults=$('#combatResults');
      const completeButton=mounted?.continueButton;
      if(!combatResults||!completeButton||!mounted?.dice?.isConnected){
        showCombatResumeRecovery(onRecovery||render);
        return;
      }
      onMounted(mounted);
    });
  }

  // The promoted mobile combat presentation adjusts dialog scroll in Tomb UI.
  // Keep the currently animated roll visible before its first painted frame.
  const EXPERIMENTAL_COMBAT_MOBILE_QUERY='(max-width:600px), (max-width:950px) and (max-height:520px) and (orientation:landscape) and (pointer:coarse)';
  function revealExperimentalCombatDice(container){
    if(document.documentElement.dataset.ui!=='tomb'
      ||!window.matchMedia?.(EXPERIMENTAL_COMBAT_MOBILE_QUERY)?.matches
      ||!modal.open||!container?.isConnected)return;
    const roll=container.querySelector('.animated-roll');
    if(!roll)return;
    const stage=roll.closest('.combat-stage')||roll;
    // Keep the multi-target counter in view
    // along with the first animated dice card rather than scrolling past it.
    const progress=container.closest?.('.dedicated-combat-screen')?.querySelector('.multi-target-attack-progress');
    const anchor=progress&&stage===container.querySelector('.combat-stage')?progress:stage;
    const stageBounds=stage.getBoundingClientRect(),anchorBounds=anchor.getBoundingClientRect(),dialogBounds=modal.getBoundingClientRect();
    if(anchorBounds.top>=dialogBounds.top+12&&stageBounds.bottom<=dialogBounds.bottom-12)return;
    modal.scrollTop=Math.max(0,modal.scrollTop+anchorBounds.top-dialogBounds.top-12);
  }

  function displaySharedCombatResult(combat,{pending=false,animate=false,waiting=false,message='',onContinue,extraHtml=''}={}){
    const results=$('#combatResults');
    const dice=$('#automaticCombat');
    const button=$('.combat-resolution-footer .btn.primary');
    if(!results||!button||!dice?.isConnected){
      showCombatResumeRecovery(closeModal);
      return;
    }
    dice.replaceChildren();
    results.innerHTML=`${renderCombatResolution(combat,{pending,animate,showParticipants:false})}${extraHtml}${message?`<p class="muted">${escapeHtml(message)}</p>`:''}`;
    let visualComplete=!animate&&!waiting;
    const completeWaiting=()=>{
      visualComplete=true;
      if(button.isConnected)button.disabled=false;
    };
    button.textContent='Continue';
    button.disabled=!visualComplete;
    button.onclick=()=>{if(visualComplete&&onContinue)onContinue();};
    if(animate)revealExperimentalCombatDice(results);
    if(animate)settleCombatDice(combat,()=>{
      visualComplete=!waiting;
      if(button.isConnected)button.disabled=waiting;
    },results);
    return {completeWaiting};
  }

  function settleDimensionalBanishment(combat,onSettled=()=>{}){
    const row=$('[data-dimensional-banishment-dice]');
    const values=combat.dimensionalBanishmentDice||[];
    if(!row||values.length!==2){onSettled();return ()=>{};}
    return settleAnimatedDice([{row,dice:values.map((value,index)=>({value,ariaLabel:`Dimensional Banishment die ${index+1}: ${value}`}))}],()=>{
      const rolling=$('[data-dimensional-banishment-rolling]');
      const result=$('[data-dimensional-banishment-result]');
      if(rolling)rolling.remove();
      if(result)result.hidden=false;
      onSettled();
    });
  }

  function settleCombatDice(combat,onSettled=()=>{},root=document){
    return settleAnimatedDice([
      {row:$('[data-combat-attack-dice]',root),dice:combat.attackDice},
      {row:$('[data-combat-save-dice]',root),dice:combat.saveDice}
    ],onSettled);
  }

  function settleAnimatedDice(rows,onSettled=()=>{}){
    if(rows.some(({row,dice})=>row?.classList.contains('animated-roll')&&dice.length))void TombWorldDiceSfx.play();
    const timer=setTimeout(()=>{
      rows.forEach(({row,dice})=>{
        if(!row)return;
        if(dice.length)row.innerHTML=dice.map(dieHtml).join('');
        row.classList.replace('animated-roll','settled');
      });
      onSettled();
    },DICE_ROLL_ANIMATION_MS);
    return ()=>clearTimeout(timer);
  }

  function projectedNpoWounds(npoId,stage){
    let wounds=state.roster.find(n=>n.id===npoId)?.wounds||0;
    for(const pending of [...pendingAttackResults(stage,'shoot'),...pendingAttackResults(stage,'melee')]){
      if(pending?.targetId===npoId)wounds=pending.after;
    }
    return wounds;
  }

  function pendingAttackResults(stage,attackType){
    const list=stage?.[attackType==='shoot'?'pendingShootResults':'pendingMeleeResults'];
    if(Array.isArray(list)&&list.length)return list;
    const legacy=stage?.[attackType==='shoot'?'pendingShoot':'pendingMelee'];
    return legacy?[legacy]:[];
  }

  function normalizePendingAttackResultLists(stage={}){
    const normalized={...stage};
    for(const attackType of ['shoot','melee']){
      const listKey=attackType==='shoot'?'pendingShootResults':'pendingMeleeResults';
      const legacyKey=attackType==='shoot'?'pendingShoot':'pendingMelee';
      const results=Array.isArray(stage[listKey])?stage[listKey].filter(isRecord):stage[legacyKey]?[stage[legacyKey]]:[];
      normalized[listKey]=attackType==='melee'?results.map(result=>state.roster.some(npo=>npo.id===result.targetId&&npo.type==='Canoptek Macrocyte Warrior')?{...result,attackerWithinTwo:true}:result):results;
    }
    if(isRecord(normalized.meleeCombatDraft)&&state.roster.some(npo=>npo.id===normalized.meleeCombatDraft.targetId&&npo.type==='Canoptek Macrocyte Warrior'))normalized.meleeCombatDraft={...normalized.meleeCombatDraft,attackerWithinTwo:true};
    return normalized;
  }

  function normalizeImpossiblePlayerCombat(stage={}){
    const normalized=normalizePendingAttackResultLists(stage);
    if(hasValidPlayerCombatTargets(normalized))return normalized;
    let cleared=false;
    for(const attackType of ['shoot','melee']){
      const selected=normalized[attackType]||(attackType==='melee'&&normalized.fight);
      if(!selected||pendingAttackResults(normalized,attackType).length)continue;
      normalized[attackType]=false;
      if(attackType==='melee')normalized.fight=false;
      normalized[attackType==='shoot'?'pendingShoot':'pendingMelee']=null;
      normalized[attackType==='shoot'?'pendingShootResults':'pendingMeleeResults']=[];
      normalized[`${attackType}CombatDraft`]=null;
      cleared=true;
    }
    if(cleared){
      state.weaponRuleResolution=null;
      if(state.combatState?.side==='player')state.combatState={side:'player',stage:{...normalized}};
      save();
    }
    return normalized;
  }

  function resolvePendingPlayerAttacks(stage){
    stage=normalizeImpossiblePlayerCombat(stage);
    if(stage.shoot&&!pendingAttackResults(stage,'shoot').length){
      showPendingPlayerAttackWizard(
        stage,
        'shoot',
        result=>continuePlayerMultiTargetAttack(stage,'shoot',result),
        ()=>stage.sequential?cancelCurrentHumanPlayerAction():showPlayerActivation(stage)
      );
      return;
    }
    if(stage.melee&&!pendingAttackResults(stage,'melee').length){
      const remainingTargets=activeNpos().filter(n=>projectedNpoWounds(n.id,stage)>0);
      if(!remainingTargets.length){
        resolvePendingPlayerAttacks({...stage,melee:false});
        return;
      }
      showPendingPlayerAttackWizard(
        stage,
        'melee',
        result=>continuePlayerMultiTargetAttack(stage,'melee',result),
        ()=>stage.sequential?cancelCurrentHumanPlayerAction():showPlayerActivation(stage)
      );
      return;
    }
    state.combatState={side:'player',stage:{...stage}};
    save();
    if(applyPendingPlayerDamage(stage))return;
    finishPlayerAttackResolution(stage);
  }

  function finishPlayerAttackResolution(stage){
    const shootResults=pendingAttackResults(stage,'shoot').filter(result=>result?.committed&&!result.skipped);
    const result=shootResults[0];
    const finish=()=>{state.combatState=null;completePlayerActivation(stage);};
    if(!result){finish();return;}
    completeShootingWeaponUse({
      attackerSide:'player',attackerId:stage.playerOperativeId,
      activationId:missionActivationId('player',stage.playerOperativeId),actionId:'shoot',
      profile:result.profile,weaponName:result.weaponName
    },finish);
  }

  function showActivationFeatureTargetSelection(stage,action){
    const isHatch=action==='operate-hatch',featureType=isHatch?'hatchway':'breach-point';
    const targetLabel=isHatch?'Hatchway':'Breach point';
    const targetPlaceholder=isHatch?'Select hatchway…':'Select breach point…';
    const targetKey=isHatch?'hatchTargetId':'breachTargetId';
    const typeKey=isHatch?'hatchFeatureType':'breachFeatureType';
    const transactionKey=isHatch?'hatchTransactionId':'breachTransactionId';
    const actionLabel=isHatch?'Operate Hatch':'Breach';
    const available=closedMissionFeatures(featureType);
    const pendingId=available.some(feature=>feature.id===stage[targetKey])?stage[targetKey]:null;
    state.combatState={side:'player',stage:{...stage,[targetKey]:pendingId,[typeKey]:featureType}};
    save();
    if(!available.length){
      showModal(`${actionLabel} target unavailable`,`<p>No closed ${isHatch?'hatchways':'breach points'} remain. No action was spent and no mission progress was changed.</p><div class="wizard-actions"><button class="btn ghost" id="returnFromBreachTarget">Return to Activation</button></div>`);
      $('#returnFromBreachTarget').onclick=()=>stage.sequential?cancelCurrentHumanPlayerAction():showPlayerActivation(stage);
      return;
    }
    showModal(`Select ${actionLabel} Target`,`<p>Choose the ${isHatch?'hatchway':'breach point'} this operative successfully opened. Mission progress and AP are committed when this action resolves.</p><div class="field"><label for="activationBreachTarget">${targetLabel}</label><select id="activationBreachTarget"><option value="">${targetPlaceholder}</option>${available.map(feature=>`<option value="${escapeHtml(feature.id)}" ${feature.id===pendingId?'selected':''}>${escapeHtml(feature.label)}</option>`).join('')}</select></div><div class="wizard-actions"><button class="btn ghost" id="cancelActivationBreach">Back</button><button class="btn primary" id="confirmActivationBreach" ${pendingId?'':'disabled'}>Confirm Target</button></div>`,undefined,'activation-breach-target');
    const select=$('#activationBreachTarget'),confirm=$('#confirmActivationBreach');
    select.onchange=()=>{confirm.disabled=!available.some(feature=>feature.id===select.value);};
    $('#cancelActivationBreach').onclick=()=>stage.sequential?cancelCurrentHumanPlayerAction():showPlayerActivation(stage);
    confirm.onclick=()=>{
      if(confirm.disabled)return;
      const feature=available.find(item=>item.id===select.value);
      if(!feature)return showActivationFeatureTargetSelection(stage,action);
      confirm.disabled=true;
      const transactionId=stage[transactionKey]||`${missionActivationId('player',stage.playerOperativeId)}:${action}`;
      const nextStage={...stage,[targetKey]:feature.id,[typeKey]:featureType,[transactionKey]:transactionId};
      state.combatState={side:'player',stage:nextStage};
      save();
      if(isHatch&&nextStage.breach&&!nextStage.breachTargetId){
        showActivationFeatureTargetSelection(nextStage,'breach');
        return;
      }
      resolvePendingPlayerAttacks(nextStage);
    };
  }

  function showActivationBreachTargetSelection(stage){showActivationFeatureTargetSelection(stage,'breach');}

  function continuePlayerMultiTargetAttack(stage,attackType,result){
    const listKey=attackType==='shoot'?'pendingShootResults':'pendingMeleeResults';
    const legacyKey=attackType==='shoot'?'pendingShoot':'pendingMelee';
    const results=[...pendingAttackResults(stage,attackType).filter(item=>item.targetId!==result.targetId),result];
    const nextStage={...stage,[listKey]:results,[legacyKey]:results[0]||null,[`${attackType}CombatDraft`]:null};
    const sequence=state.weaponRuleResolution;
    if(sequence?.currentTargetId===result.targetId){
      state.weaponRuleResolution=advanceMultiTargetAttackSequence(sequence,result.targetId,result);
      state.combatState={side:'player',stage:{...nextStage}};
      save();
      if(state.weaponRuleResolution.currentTargetId){
        showPlayerCombatResolution(nextStage,attackType,state.weaponRuleResolution.currentTargetId,result.weaponIndex,
          nextResult=>continuePlayerMultiTargetAttack(nextStage,attackType,nextResult),
          ()=>showPlayerActivation(nextStage),{deferRoll:false});
        return;
      }
      const completed=state.weaponRuleResolution;
      showMultiTargetAttackSummary(completed,'player',()=>{
        state.weaponRuleResolution=null;
        save();
        resolvePendingPlayerAttacks(nextStage);
      });
      return;
    }
    resolvePendingPlayerAttacks(nextStage);
  }

  function applyPendingPlayerDamage(stage){
    for(const pending of [...pendingAttackResults(stage,'shoot'),...pendingAttackResults(stage,'melee')]){
      if(!pending||pending.committed)continue;
      if(pending.side==='player'||pending.defenderSide==='player'){
        const before=playerCurrentWounds(pending.targetId);
        state.playerWounds[pending.targetId]=Math.max(0,pending.after);
        if(pending.after<=0&&!state.playerCasualtyIds.includes(pending.targetId))state.playerCasualtyIds.push(pending.targetId);
        pending.committed=true;
        log(`${playerName(stage.playerOperativeId)} dealt ${pending.damage} Blast damage to ${playerName(pending.targetId)} (${before} → ${pending.after} wounds).`);
        continue;
      }
      const n=state.roster.find(x=>x.id===pending.targetId);
      if(!n)continue;
      const incapacitationId=`${state.turningPoint}:${state.activationNumber}:${pending.attackType}:${n.id}`;
      if(pending.after<=0&&!state.npoRuleState.incapacitationTriggers.includes(incapacitationId)){
        const eventAttemptKey=`${state.turningPoint}:${n.id}`;
        const candidates=resolveNpoIncapacitation({npoId:n.id,eventAttempts:state.eventState.reanimationAttempts,candidates:[]}).candidates;
        const eventEligible=candidates.some(candidate=>candidate.sourceId==='tomb-world-event:reanimation-protocols');
        const reanimator=activeNpos().find(item=>item.type==='Canoptek Macrocyte Reanimator'&&item.id!==n.id);
        const reanimateAvailable=Boolean(reanimator&&state.npoRuleState.oncePerTurningPoint.reanimate!==state.turningPoint);
        const pipelineTransaction=eventTransaction(`incapacitation:${incapacitationId}:pipeline`,{npoId:n.id});
        if(eventEligible&&reanimateAvailable&&!pipelineTransaction.firstSourceId){
          showIncapacitationOrderChoice(stage,pending,n,reanimator,incapacitationId,pipelineTransaction);
          return true;
        }
        if(reanimateAvailable&&pipelineTransaction.firstSourceId==='macrocyte-reanimate'){
          offerReanimateForPendingDamage(stage,pending,n,reanimator,incapacitationId,()=>{
            pipelineTransaction.firstSourceId='tomb-world-event:reanimation-protocols';
            save();
            if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);
          });
          return true;
        }
        if(eventEligible){
          const transaction=eventTransaction(`incapacitation:${incapacitationId}:reanimation-protocols`,{definitionId:'reanimation-protocols',npoId:n.id});
          if(!Number.isInteger(transaction.roll)){
            if(!transaction.requesting){
              transaction.requesting=true;
              const requestKey=diceRequestKey('reanimation-protocols',transaction.id,n.id);
              void requestDiceResults({count:1,sides:6,title:'REANIMATION PROTOCOLS',rollerLabel:npoName(n),requestKey,resumeKind:'combat',resumeData:{transactionId:transaction.id,npoId:n.id},
                instruction:'Roll 1D6 for Reanimation Protocols and enter the result.'}).then(([value])=>{
                transaction.roll=value;delete transaction.requesting;save();
                acknowledgeDiceRequest(requestKey);
                if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);
              }).catch(error=>{delete transaction.requesting;console.error('[Reanimation Protocols] Dice request failed. No combat consequence was applied.',error);});
            }
            return true;
          }
          if(!isPvpMode()&&!transaction.acknowledged){
            showReanimationProtocolsResolution(stage,n,transaction);
            return true;
          }
          state.eventState.reanimationAttempts[eventAttemptKey]={roll:transaction.roll,transactionId:transaction.id,consumed:true};
          transaction.committed=true;
          state.npoRuleState.incapacitationTriggers.push(incapacitationId);
          if(transaction.roll>=4){
            pending.after=1;pending.damage=Math.max(0,pending.before-1);pending.discardRemainingAttackDice=true;pending.eventReanimation={sourceId:'tomb-world-event:reanimation-protocols',roll:transaction.roll};
            n.ready=false;
            applyTemporaryAplModifier({sourceId:pending.transactionId||incapacitationId,targetId:n.id,ruleId:'tomb-world-event-reanimation-protocols',amount:-1});
            n.preventIncapacitationActionId=state.activationNumber;
            log(`Reanimation Protocols event: ${npoName(n)} rolled ${transaction.roll} and reanimated with 1 wound; remaining attack dice from this action were discarded.`);
          }else log(`Reanimation Protocols event: ${npoName(n)} rolled ${transaction.roll}; its once-per-Turning-Point attempt was consumed.`);
          save();
        }
        if(pending.after<=0&&reanimator&&state.npoRuleState.oncePerTurningPoint.reanimate!==state.turningPoint){
          offerReanimateForPendingDamage(stage,pending,n,reanimator,incapacitationId);
          return true;
        }
      }
      const before=n.wounds;
      const protectedForAction=n.preventIncapacitationActionId===state.activationNumber;
      if(pending.after<=0&&!protectedForAction&&n.type==='Canoptek Macrocyte Warrior'&&pending.attackerWithinTwo&&!pending.aggressiveDefenseResolved){
        showAggressiveDefenseResolution(stage,pending,n,incapacitationId);
        return true;
      }
      if(pending.attackType==='shoot'&&npoDefinition(n.type)?.id==='hexmark-destroyer'&&!pending.multiThreatResolved){
        void resolveMultiThreatEliminator(stage,pending,n);return true;
      }
      n.wounds=Math.max(0,pending.after);
      if(protectedForAction)n.wounds=Math.max(1,n.wounds);
      pending.committed=true;
      if(n.wounds===0)n.ready=false;
      if(n.wounds===0){n.deployed=false;n.battlefieldState='out-of-action';}
      const normalAfter=pending.dimensionalBanishmentRemainingWounds??n.wounds;
      log(`${playerName(stage.playerOperativeId)} ${pending.attackType==='shoot'?'shot':'made a Melee attack against'} ${npoName(n)} for ${pending.damage} damage (${before} → ${normalAfter} wounds).`);
      if(pending.dimensionalBanishmentTriggered&&!pending.dimensionalBanishmentJournaled){
        const outcome=pending.dimensionalBanishmentIncapacitated
          ? `${pending.dimensionalBanishmentRoll} exceeded ${normalAfter} remaining wounds, so ${npoName(n)} was incapacitated.`
          : `${npoName(n)} survived with ${normalAfter} wounds.`;
        log(`${playerName(stage.playerOperativeId)} rolled ${pending.dimensionalBanishmentRoll} for Dimensional Banishment against ${npoName(n)}. ${outcome}`);
        pending.dimensionalBanishmentJournaled=true;
      }
      if(checkGameEnd()&&!stage.sequential)return true;
    }
    return false;
  }

  function showReanimationProtocolsResolution(stage,target,transaction){
    const name=npoName(target),succeeded=transaction.roll>=4;
    missionDialogLocked=true;
    showModal('REANIMATION PROTOCOLS',`<p>${escapeHtml(name)} would be incapacitated.</p><div class="dice-row animated-roll" id="reanimationProtocolsDie">${rollingDieHtml()}</div><div id="reanimationProtocolsResult" hidden><p><strong>D6: ${transaction.roll}</strong></p><div class="summary-box"><strong>${succeeded?'REANIMATED':'REANIMATION FAILED'}</strong><p>${escapeHtml(name)} ${succeeded?'returns with 1 wound.':'is incapacitated.'}</p></div></div><div class="wizard-actions"><button class="btn primary" id="continueReanimationProtocols" disabled>Continue</button></div>`);
    const die=$('#reanimationProtocolsDie'),result=$('#reanimationProtocolsResult'),button=$('#continueReanimationProtocols');
    const cancelAnimation=settleAnimatedDice([{row:die,dice:[{value:transaction.roll,ariaLabel:`Reanimation Protocols D6 result: ${transaction.roll}`}]}],()=>{
      if(!result?.isConnected||!button?.isConnected)return;
      result.hidden=false;
      button.disabled=false;
    });
    button.onclick=()=>{
      if(button.disabled||transaction.acknowledged)return;
      button.disabled=true;
      transaction.acknowledged=true;
      state.combatState={side:'player',stage:{...stage}};
      if(!save()){transaction.acknowledged=false;button.disabled=false;return;}
      cancelAnimation();missionDialogLocked=false;closeModal();
      if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);
    };
  }

  function finalDiscardedFailedAttackDice(attackDice=[]){return attackDice.filter(die=>!die.retained&&die.kind==='miss').length;}
  function focusedHexmarkReactionProfile(hexmark,failedDice){
    const focused=npoAttackProfiles(hexmark,'shoot').map(canonicalAttackProfile).find(profile=>profile.profileId==='focused');
    return focused?{...focused,dice:Math.min(finalDiscardedFailedAttackDice(failedDice)+1,4)}:null;
  }
  async function resolveMultiThreatEliminator(stage,pending,hexmark){
    const transactionId=pending.transactionId||`${playerActionTransactionIdentity(stage,'shoot').activationId}:shoot:${hexmark.id}`;
    const reaction=stage3Trigger(`multi-threat-eliminator:${transactionId}`,{shootTransactionId:transactionId,withinEight:null,offered:false,decision:null,attackCount:null,profile:null,orderBefore:null,orderChanged:false,attackDice:null,defenseDice:null,damageCommitted:false});
    if(reaction.status==='complete'){pending.multiThreatResolved=true;if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);return;}
    if(reaction.withinEight===null){reaction.withinEight=reconPlayerRange(stage,'shoot',hexmark.id,8)??await askYesNoRuleQuestion('Multi-Threat Eliminator',STAGE3_RULE_TEXT.multiThreatRange);save();}
    if(!reaction.withinEight){reaction.status='complete';pending.multiThreatResolved=true;save();if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);return;}
    if(!reaction.offered){reaction.offered=true;save();}
    if(reaction.decision===null){reaction.decision=isPvpMode()?await askPerformOrSkip('Multi-Threat Eliminator','The Hexmark can perform a free Shoot against the attacking operative.'):'perform';save();}
    if(reaction.decision==='skip'){reaction.status='complete';pending.multiThreatResolved=true;save();if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);return;}
    const profile=reaction.profile?{...reaction.profile}:focusedHexmarkReactionProfile(hexmark,pending.attackDice||[]);if(!profile)return;
    if(!reaction.profile){reaction.attackCount=profile.dice;reaction.profile={...profile};reaction.orderBefore=hexmark.order;reaction.orderChanged=true;hexmark.order='Engage';save();}
    else if(reaction.orderChanged&&hexmark.order!=='Engage'){hexmark.order='Engage';save();}
    const base=`multi-threat-eliminator:${transactionId}`;
    if(!reaction.attackDice){reaction.attackDice=await requestAttackDiceForProfile(profile,{rollerLabel:npoName(hexmark),requestKeyBase:base,attackerSide:'npo'});save();}
    if(!reaction.defenseDice){
      const cover=reconCover('player',stage.playerOperativeId,'npo',hexmark.id,reconPlayerActionKey(stage,'shoot'),true);
      reaction.defenseDice=await rollShootingSaves(profile,effectiveDefenseDiceCount(profile,reaction.attackDice,3),playerDefinition(stage.playerOperativeId)?.save||3,cover,{rollerLabel:playerName(stage.playerOperativeId),requestKeyBase:base});save();acknowledgeDiceRequest(`${base}:defense`);}
    if(!reaction.damageCommitted){const result=resolveRetainedCombat(reaction.attackDice,reaction.defenseDice,profile),damage=result.damage+devastatingDamageForAttack(reaction.attackDice,profile);commitStage3PlayerDamage(stage.playerOperativeId,damage,{sourceNpo:hexmark,transactionId:`multi-threat-eliminator:${transactionId}`});reaction.damageCommitted=true;}
    reaction.status='complete';pending.multiThreatResolved=true;save();if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);
  }
  function askYesNoRuleQuestion(title,question){return new Promise(resolve=>{showModal(title,`<p>${escapeHtml(question)}</p><div class="wizard-actions"><button class="btn ghost" id="ruleAnswerNo">No</button><button class="btn primary" id="ruleAnswerYes">Yes</button></div>`);$('#ruleAnswerNo').onclick=()=>{closeModal();resolve(false);};$('#ruleAnswerYes').onclick=()=>{closeModal();resolve(true);};});}
  function askPerformOrSkip(title,message){return new Promise(resolve=>{showModal(title,`<p>${escapeHtml(message)}</p><div class="wizard-actions"><button class="btn ghost" id="skipRuleAction">Skip</button><button class="btn primary" id="performRuleAction">Perform Free Shoot</button></div>`);$('#skipRuleAction').onclick=()=>{closeModal();resolve('skip');};$('#performRuleAction').onclick=()=>{closeModal();resolve('perform');};});}
  function commitStage3PlayerDamage(operativeId,damage,{sourceNpo=null,transactionId=''}={}){
    if(!inPlayLivingPlayerOperativeIds().includes(operativeId))return false;
    const before=playerCurrentWounds(operativeId);
    state.playerWounds[operativeId]=Math.max(0,before-Math.max(0,Number(damage)||0));
    if(state.playerWounds[operativeId]<=0){
      if(!state.playerCasualtyIds.includes(operativeId))state.playerCasualtyIds.push(operativeId);
      if(!state.playerActivatedIds.includes(operativeId))state.playerActivatedIds.push(operativeId);
    }
    if(before>0&&state.playerWounds[operativeId]<=0&&sourceNpo)void resolveRewardsOfAnnihilation(sourceNpo,{id:operativeId,maxWounds:playerDefinition(operativeId)?.wounds},{transactionId});
    state.playerReady=playerOperativesRemaining();return true;
  }

  async function showAggressiveDefenseResolution(stage,pending,target,incapacitationId){
    const retaliation=eventTransaction(`aggressive-defence:${incapacitationId}`);
    const persistedRoll=Number.isInteger(retaliation.roll)
      ? retaliation.roll
      : (Number.isInteger(pending.aggressiveDefenseRoll)?pending.aggressiveDefenseRoll:null);
    const restoredRoll=persistedRoll!==null;
    if(restoredRoll)retaliation.roll=persistedRoll;
    if(!Number.isInteger(retaliation.roll)){
      try{
        const requestKey=diceRequestKey('aggressive-defence',retaliation.id,target.id);
        [retaliation.roll]=await requestDiceResults({count:1,sides:3,title:'AGGRESSIVE DEFENCE',rollerLabel:npoName(target),requestKey,resumeKind:'combat',resumeData:{transactionId:retaliation.id,targetId:target.id},
          instruction:'Roll 1D3 on the tabletop and enter the result.'});
      }catch(error){console.error('[Aggressive Defence] Dice request failed. No retaliation damage was applied.',error);return;}
    }
    pending.aggressiveDefenseRoll=retaliation.roll;
    pending.aggressiveDefenseDamage=aggressiveDefenseDamage(retaliation.roll);
    retaliation.committed=true;
    state.combatState={side:'player',stage:{...stage}};
    save();
    acknowledgeCurrentDiceRequest();
    missionDialogLocked=true;
    const animate=!isPvpMode()&&!restoredRoll;
    const usePortraitResult=!isPvpMode()&&document.documentElement.dataset.ui==='tomb';
    const outcome=usePortraitResult
      ? experimentalAggressiveDefenseOutcome(retaliation.roll,stage.playerOperativeId,playerName(stage.playerOperativeId),playerCurrentWounds(stage.playerOperativeId),Boolean(pending.aggressiveDefenseDamageApplied))
      : aggressiveDefenseOutcome(retaliation.roll,playerName(stage.playerOperativeId));
    showModal('Aggressive Defence',`<p><strong>${escapeHtml(npoName(target))}</strong> was incapacitated by an enemy operative within 2 inches.</p><section class="combat-stage" aria-label="Aggressive Defence roll"><div class="dice-row ${animate?'animated-roll':'settled'}" id="aggressiveDefenseDie">${animate?rollingDieHtml():dieHtml({value:retaliation.roll,kind:'hit',retained:true})}</div><div class="aggressive-defense-result" id="aggressiveDefenseResult" role="status" aria-live="polite" ${animate?'hidden':''} ${animate?'':`aria-label="${escapeHtml(outcome.announcement)}"`}>${animate?'':outcome.html}</div></section><div class="wizard-actions"><button class="btn primary" id="continueAggressiveDefense" ${animate?'disabled':''}>Continue</button></div>`);
    if(animate)void TombWorldDiceSfx.play();
    const button=$('#continueAggressiveDefense');
    const die=$('#aggressiveDefenseDie');
    if(animate)setTimeout(()=>{
      if(!button?.isConnected)return;
      die.innerHTML=dieHtml({value:retaliation.roll,kind:'hit',retained:true});
      die.classList.replace('animated-roll','settled');
      const result=$('#aggressiveDefenseResult');
      result.innerHTML=outcome.html;
      result.setAttribute('aria-label',outcome.announcement);
      result.hidden=false;
      window.TombWorldFightPortraitScale?.mountSpecialResult(modalBody);
      button.disabled=false;
    },DICE_ROLL_ANIMATION_MS);
    button.onclick=()=>{
      if(button.disabled||pending.aggressiveDefenseResolved)return;
      pending.aggressiveDefenseResolved=true;
      const aggressiveDamage=aggressiveDefenseDamageValue(pending);
      if(aggressiveDamage>0&&!pending.aggressiveDefenseDamageApplied){
        const playerBefore=playerCurrentWounds(stage.playerOperativeId);
        const playerAfter=Math.max(0,playerBefore-aggressiveDamage);
        state.playerWounds[stage.playerOperativeId]=playerAfter;
        pending.aggressiveDefenseDamageApplied=true;
        if(playerAfter<=0&&!state.playerCasualtyIds.includes(stage.playerOperativeId))state.playerCasualtyIds.push(stage.playerOperativeId);
        log(`Aggressive Defence dealt ${aggressiveDamage} damage to ${playerName(stage.playerOperativeId)} (${playerBefore} → ${playerAfter} wounds).`);
      }
      state.combatState={side:'player',stage:{...stage}};
      save();missionDialogLocked=false;closeModal();
      if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);
    };
  }

  function showIncapacitationOrderChoice(stage,pending,target,reanimator,incapacitationId,transaction){
    showModal('Choose Incapacitation Effect',`<p>${escapeHtml(npoName(target))} would be incapacitated and two prevention effects are available. Choose which one to resolve first; the other remains available if the first does not prevent incapacitation.</p><div class="wizard-actions"><button class="btn secondary" id="eventReanimationFirst">Event Reanimation Protocols</button><button class="btn secondary" id="macrocyteReanimateFirst">${escapeHtml(npoName(reanimator))} Reanimate</button></div>`);
    const choose=sourceId=>{
      if(transaction.firstSourceId)return;
      transaction.firstSourceId=sourceId;
      save();closeModal();
      if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);
    };
    $('#eventReanimationFirst').onclick=()=>choose('tomb-world-event:reanimation-protocols');
    $('#macrocyteReanimateFirst').onclick=()=>choose('macrocyte-reanimate');
  }

  function offerReanimateForPendingDamage(stage,pending,target,reanimator,incapacitationId,onDecline=null){
    showModal('Reanimate?',`<p>${escapeHtml(npoName(target))} would be incapacitated. ${escapeHtml(npoName(reanimator))} may use Reanimate before removal if all tabletop restrictions are met.</p><div class="checklist"><label class="check-row"><input id="reanimateVisible" type="checkbox"><span>The target is visible to and within 6 inches of the Reanimator.</span></label><label class="check-row"><input id="reanimateControl" type="checkbox"><span>Neither operative is within enemy control range.</span></label>${pending.attackType==='shoot'?'<label class="check-row"><input id="reanimateShoot" type="checkbox"><span>The Reanimator was not a primary or secondary target of this Shoot action.</span></label>':''}</div><div class="wizard-actions"><button class="btn ghost" id="declineReanimate">Decline</button><button class="btn primary" id="acceptReanimate" disabled>Use Reanimate</button></div>`);
    const update=()=>{$('#acceptReanimate').disabled=!$('#reanimateVisible').checked||!$('#reanimateControl').checked||(pending.attackType==='shoot'&&!$('#reanimateShoot').checked);};
    $$('input',modal).forEach(input=>input.onchange=update);
    const resume=()=>{save();closeModal();if(!applyPendingPlayerDamage(stage))finishPlayerAttackResolution(stage);};
    $('#declineReanimate').onclick=()=>{
      if(onDecline){closeModal();onDecline();return;}
      state.npoRuleState.incapacitationTriggers.push(incapacitationId);resume();
    };
    $('#acceptReanimate').onclick=()=>{
      if(!reanimateEligible({reanimator,target,visible:true,distance:6,shootTargets:[]}))return;
      state.npoRuleState.incapacitationTriggers.push(incapacitationId);
      pending.after=1;pending.damage=Math.max(0,pending.before-1);
      const effect=applyReanimate(reanimator,target,{duringTargetActivation:false});
      log(`${npoName(reanimator)} used Reanimate on ${npoName(target)}; it remains at 1 wound. Apply the optional free Dash within the Reanimator's control range and both -1 APL effects.`);
      pending.reanimate=effect;
      resume();
    };
  }

  async function completePlayerActivation(stage={}){
    stage=normalizeImpossiblePlayerCombat(stage);
    const operativeId=String(stage.playerOperativeId||'');
    const incapacitatedByCurrentHot=state.hotResolution?.attackerSide==='player'
      &&state.hotResolution.attackerId===operativeId&&state.hotResolution.incapacitated;
    if(!remainingPlayerOperatives().includes(operativeId)
      &&!incapacitatedByCurrentHot
      &&!finishingCurrentHumanPlayerAction(stage,operativeId)){
      state.combatState=null;
      // Never leave an eliminated operative's old activation open with AP.
      // A matching, valid pending action takes the regular commit path below.
      if(activePlayerActivation()?.operativeId===operativeId&&playerActivationOperativeEliminated(operativeId)){
        void completeHumanPlayerActivation();
        return;
      }
      showToast('That operative is no longer available to activate.');
      closeModal();
      setNextActivation('player');
      save();render();
      return;
    }
    if(stage.sequential&&stage.threatCheckResult&&!stage.threatCheckResult.acknowledged){
      renderThreatCheckResult(stage);
      return true;
    }
    const requiredThreatChecks=[
      ...(stage.hatch&&state.missionId!=='scout-sub-crypt'?[{id:'operateHatch',title:'OPERATE HATCH - THREAT CHECK',instruction:'Roll 1D6. On 4+, Threat increases by 1.'}]:[]),
      ...(stage.breach?[{id:'breach',title:'BREACH - THREAT CHECK',instruction:'Roll 1D6. On 4+, Threat increases by an additional 1.'}]:[])
    ];
    stage.threatRolls=stage.threatRolls&&typeof stage.threatRolls==='object'?stage.threatRolls:{};
    if(stage.threatDiceResolving)return false;
    const missingThreatChecks=requiredThreatChecks.filter(check=>!Number.isInteger(stage.threatRolls[check.id]));
    if(missingThreatChecks.length){
      stage.threatDiceResolving=true;
      state.combatState={side:'player',stage:{...stage}};
      try{
        for(const check of missingThreatChecks){
          const requestKey=diceRequestKey('player-activation',activePlayerActivation()?.activationId||missionActivationId('player',operativeId),stage.humanActionId||'batch','threat',check.id);
          if(state.pendingDice?.status==='committed'&&state.pendingDice.requestKey!==requestKey)acknowledgeCurrentDiceRequest();
          const [die]=await requestDiceResults({count:1,sides:6,title:check.title,instruction:check.instruction,rollerLabel:playerName(operativeId),requestKey,resumeKind:'player-activation',resumeData:{activationId:missionActivationId('player',operativeId),operativeId,checkId:check.id}});
          stage.threatRolls[check.id]=die;
          state.combatState={side:'player',stage:{...stage}};save();
        }
      }catch(error){
        console.error('[Player Activation Threat Dice]',error);
        stage.threatDiceResolving=false;
        state.combatState={side:'player',stage:{...stage}};
        save();
        return false;
      }
      stage.threatDiceResolving=false;
      state.combatState={side:'player',stage:{...stage}};
      save();
    }
    const activationId=missionActivationId('player',operativeId);
    const missionFeatureActions=[
      ...(stage.hatch?[{action:'operate-hatch',targetKey:'hatchTargetId',typeKey:'hatchFeatureType',transactionKey:'hatchTransactionId',featureType:'hatchway'}]:[]),
      ...(stage.breach?[{action:'breach',targetKey:'breachTargetId',typeKey:'breachFeatureType',transactionKey:'breachTransactionId',featureType:'breach-point'}]:[])
    ];
    if(state.missionId==='demolition-protocol'&&missionFeatureActions.length&&!stage.missionFeatureCommitted){
      const pending=missionFeatureActions.map(item=>{
        const feature=missionEngine()?.features.find(feature=>feature.id===stage[item.targetKey]);
        const identity=missionFeatureIdentity(feature);
        const transactionId=stage[item.transactionKey]||(item.action==='breach'&&stage.missionFeatureTransactionId)||`${activationId}:${item.action}`;
        const alreadyOpen=Boolean(feature&&state.missionState?.completedFeatureIds?.includes(feature.id));
        const replayed=alreadyOpen&&state.missionState?.featureTransactions?.[transactionId]===feature.id;
        return {...item,feature,identity,transactionId,alreadyOpen,replayed,valid:identity?.featureType===item.featureType&&(!alreadyOpen||replayed)};
      });
      const invalid=pending.find(item=>!item.valid);
      if(invalid){
        const alreadyOpen=invalid.alreadyOpen;
        const retryStage={...stage,[invalid.targetKey]:null,[invalid.typeKey]:invalid.featureType,[invalid.transactionKey]:invalid.transactionId};
        state.combatState={side:'player',stage:retryStage};
        save();
        showModal(alreadyOpen?'Feature already open':`${invalid.action==='operate-hatch'?'Operate Hatch':'Breach'} target unavailable`,`<p>${alreadyOpen?'This feature is already open and does not add additional mission progress. No action was spent.':'The selected feature is missing, stale, or is the wrong type for this action. No action was spent and no mission progress was changed.'}</p><div class="wizard-actions"><button class="btn primary" id="recoverActivationBreach">Return to Target Selection</button></div>`);
        $('#recoverActivationBreach').onclick=()=>showActivationFeatureTargetSelection(retryStage,invalid.action);
        return;
      }
      const missionStateSnapshot=JSON.parse(JSON.stringify(state.missionState));
      const missionRuntimeSnapshot=objectiveEngine?JSON.parse(JSON.stringify(objectiveEngine.getMissionRuntime())):null;
      const journalSnapshot=[...(state.journal||[])];
      for(const item of pending){
        const outcome=commitMissionFeatureOpened({...item.identity,missionId:state.missionId,openedBy:item.action,source:'player-activation',operativeId,turningPoint:state.turningPoint,transactionId:item.transactionId});
        const replayed=outcome.status==='already-open'&&state.missionState?.featureTransactions?.[item.transactionId]===item.feature.id;
        if(outcome.status!=='completed'&&!replayed){
          state.missionState=missionStateSnapshot;
          state.journal=journalSnapshot;
          if(objectiveEngine&&missionRuntimeSnapshot)state.missionRuntime=objectiveEngine.restoreMissionRuntime(objectiveDefinition,missionRuntimeSnapshot,missionLifecycleContext());
          const retryStage={...stage,[item.targetKey]:null,[item.typeKey]:item.featureType,[item.transactionKey]:item.transactionId};
          state.combatState={side:'player',stage:retryStage};
          save();
          showModal(`${item.action==='operate-hatch'?'Operate Hatch':'Breach'} could not be recorded`,'<p>The mission update could not be completed. No action was spent and no mission progress was changed.</p><div class="wizard-actions"><button class="btn primary" id="recoverActivationBreach">Return to Target Selection</button></div>');
          $('#recoverActivationBreach').onclick=()=>showActivationFeatureTargetSelection(retryStage,item.action);
          return;
        }
      }
      stage.missionFeatureCommitted=true;
      stage.missionFeatureCommittedActions=Object.fromEntries(pending.map(item=>[item.action,{featureId:item.feature.id,featureType:item.featureType,transactionId:item.transactionId}]));
      stage.missionFeatureRecord=pending.at(-1)?{featureId:pending.at(-1).feature.id,featureType:pending.at(-1).featureType,openedBy:pending.at(-1).action,transactionId:pending.at(-1).transactionId}:null;
      state.combatState={side:'player',stage:{...stage}};
    }
    let inc=0;
    if(stage.shoot)inc++;
    if(stage.melee)inc++;
    if(stage.hatch&&state.missionId!=='scout-sub-crypt'){
      const r=stage.threatRolls.operateHatch;
      if(r>=4)inc++;
    }
    if(stage.breach){
      inc++;
      const r=stage.threatRolls.breach;
      if(r>=4)inc++;
    }
    const threatCommitKey=stage.sequential?`threat:${stage.humanActionId}:${activePlayerActivation()?.pendingAction?.actionSequence||0}`:'batch-threat';
    const threatAlreadyCommitted=stage.sequential&&(activePlayerActivation()?.committedEffectKeys||[]).includes(threatCommitKey);
    const threatBefore=state.threat;
    if(!threatAlreadyCommitted){
      if(inc)setThreat(inc,stage.sequential?`${stage.humanActionName} action`:'Player activation');
      if(stage.sequential){
        const activation=activePlayerActivation();
        activation.committedEffectKeys=[...(activation.committedEffectKeys||[]),threatCommitKey];
      }
    }
    if(stage.sequential){
      if((stage.hatch&&state.missionId!=='scout-sub-crypt')||stage.breach){
        const type=stage.breach?'breach':'operateHatch';
        const roll=stage.threatRolls[type];
        if(!stage.threatCheckResult){
          stage.threatCheckResult=buildThreatCheckResult(type,roll,threatBefore,state.threat);
        }
        state.combatState={side:'player',stage:{...stage}};
        save();
        if(!stage.threatCheckResult.acknowledged){renderThreatCheckResult(stage);return true;}
      }
      commitHumanPlayerAction(stage);
      return true;
    }
    state.combatState=null;
    state.missionActionContext=null;
    if(!state.playerActivatedIds.includes(operativeId))state.playerActivatedIds.push(operativeId);
    state.playerReady=playerOperativesRemaining();
    state.playerActivated=state.playerActivatedIds.length;
    state.activationNumber++;
    const summary=playerActivationSummary(stage);
    const attackSummaries=[...pendingAttackResults(stage,'shoot'),...pendingAttackResults(stage,'melee')].map(attack=>({
      targetId:attack.targetId,targetName:attack.targetName,before:attack.before,after:attack.after,damage:attack.damage,attackType:attack.attackType
    }));
    if(state.hotResolution?.attackerSide==='player'&&state.hotResolution.attackerId===operativeId){
      const hot=state.hotResolution;
      const shootingSummary=attackSummaries.find(attack=>attack.attackType==='shoot');
      if(shootingSummary)shootingSummary.hot={roll:hot.roll,damage:hot.damage,woundsBefore:hot.woundsBefore,woundsAfter:hot.woundsAfter,incapacitated:hot.incapacitated};
    }
    state.activationHistory.unshift({side:'player',label:playerName(operativeId),summary,attackSummary:attackSummaries.at(-1)||null,attackSummaries,...(stage.missionBreachRecord?{missionAction:stage.missionBreachRecord}:{})});
    expireActivationEffects(operativeId);
    advanceAfterActivation('player');
    log(`${playerName(operativeId)} completed activation: ${summary}.`);
    if(stage.missionFeatureCommitted||!livingPlayerOperativeCount())checkGameEnd();
    closeModal();
    save();
    acknowledgeCurrentDiceRequest();
    render();
    await executeMissionLifecycleHook('onPlayerActivationCompleted',{activationId,operativeId});
  }

  function npoName(n){
    return operativeName(n,'npo');
  }

  function compareNpoDisplayNames(a,b){
    const displayName=value=>typeof value==='string'?value:npoName(value);
    return String(displayName(a)||'').localeCompare(String(displayName(b)||''),undefined,{numeric:true,sensitivity:'base'});
  }

  function sortedNposForDisplay(npos){
    return [...(Array.isArray(npos)?npos:[])]
      .map((npo,index)=>({npo,index}))
      .sort((a,b)=>compareNpoDisplayNames(a.npo,b.npo)||a.index-b.index)
      .map(item=>item.npo);
  }

  function sortOperativesGlobally(){
    const compareText=(a,b)=>String(a||'').localeCompare(String(b||''),undefined,{sensitivity:'base',numeric:true});

    // Sort the complete Player team definition so setup, selectors, and roster views agree.
    if(Array.isArray(playerTeamData?.operatives)){
      playerTeamData.operatives.sort((a,b)=>compareText(a.name,b.name)||compareText(a.id,b.id));
    }

    // Sort selected Player operatives by their roster names.
    if(Array.isArray(state.playerRoster)){
      state.playerRoster.sort((a,b)=>compareText(playerName(a),playerName(b))||compareText(a,b));
    }

  }

  function playerAttackWeapons(operativeId,attackType){
    const operative=playerDefinition(operativeId);
    const wantedType=attackType==='shoot'?'ranged':'melee';
    return (operative?.weapons||[]).filter(w=>w.type===wantedType);
  }

  function parseWeaponDamage(damage){
    const match=String(damage||'0/0').match(/(\d+)\s*\/\s*(\d+)/);
    return {normal:Number(match?.[1]||0),crit:Number(match?.[2]||0)};
  }

  function weaponPiercingValue(weapon){
    for(const rule of weapon?.rules||[]){
      const match=String(rule).match(/(?:Piercing|AP)\s*(\d+)/i);
      if(match)return Number(match[1]);
    }
    return 0;
  }

  function normalizeStableId(value){
    return typeof value==='string'?value.trim():'';
  }

  function stablePlayerIdentityPart(value,fallback){
    const normalized=String(value||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
    return normalized||fallback;
  }

  function canonicalPlayerWeaponIdentity({operativeId,attackType,weapon,weaponIndex}){
    const explicitWeaponId=normalizeStableId(weapon?.id);
    const stableIndex=Number.isInteger(weaponIndex)&&weaponIndex>=0?weaponIndex:0;
    const fallbackWeaponId=`player:${stablePlayerIdentityPart(operativeId,'operative')}:${stablePlayerIdentityPart(attackType,'attack')}:${stableIndex}:${stablePlayerIdentityPart(weapon?.name,'weapon')}`;
    const weaponId=explicitWeaponId||fallbackWeaponId;
    const explicitProfileId=normalizeStableId(weapon?.profileKey)||normalizeStableId(weapon?.profileId);
    return {weaponId,profileId:explicitProfileId||`${weaponId}:default`};
  }

  const DEATHWATCH_SPECIAL_AMMO=Object.freeze(['Blast 1"','Devastating 1','Lethal 5+','Piercing Crits 1','Saturate','Severe']);

  // Short, player-facing consequences of each official Special Issue Ammunition choice.
  const DEATHWATCH_AMMO_BENEFITS=Object.freeze({
    'Blast 1"':'Shoot other operatives visible to and within 1" of the primary target (including allies), resolving each attack separately. Useful against clusters.',
    'Devastating 1':'Each retained critical success deals 1 immediate damage before defence, in addition to its normal attack damage.',
    'Lethal 5+':'Attack rolls of 5 or 6 count as critical successes, increasing your chance of critical damage and effects.',
    'Piercing Crits 1':'If you retain a critical success, the defender rolls 1 fewer defence die. This does not stack with stronger Piercing.',
    'Saturate':'The defender cannot retain cover saves, even when they are in cover.',
    'Severe':'If you retain no critical successes but have a normal success, change one normal success into a critical.'
  });
  function deathwatchAmmoBenefitHtml(rule,weapon){
    const benefit=DEATHWATCH_AMMO_BENEFITS[rule];
    if(!benefit||!deathwatchAmmoLegal(weapon,rule))return '';
    const innate=(weapon?.rules||[]).includes(rule);
    const note=innate?'This weapon already has this rule, so selecting it adds no extra effect.':'The Guide applies this effect automatically.';
    return `<div class="deathwatch-ammo-benefit-heading"><strong>${escapeHtml(rule)}</strong><span>AMMUNITION BENEFIT</span></div><p>${escapeHtml(benefit)}</p><small>${escapeHtml(note)}</small>`;
  }
  function deathwatchAmmoTransaction(){
    const key=`deathwatch-ammunition:${state.turningPoint}`;
    const transactions=state.eventState.transactions||(state.eventState.transactions={});
    return transactions[key]||(transactions[key]={id:key,used:false,turningPoint:state.turningPoint});
  }
  function deathwatchAmmoLegal(weapon,rule){
    if(!weapon||!rule||!DEATHWATCH_SPECIAL_AMMO.includes(rule)||/melta bomb|frag grenade|krak grenade/i.test(weapon.name||''))return false;
    return rule!=='Blast 1"'||!(weapon.rules||[]).some(value=>/\bTorrent\b/i.test(value));
  }
  function deathwatchAugmentProfile(weapon,profile,context){
    const rule=context.stage?.deathwatchAmmoRule;
    if(!isDeathwatchPlayerTeam()||context.attackType!=='shoot'||!deathwatchAmmoLegal(weapon,rule)||deathwatchAmmoTransaction().used)return profile;
    const rules=profile.rules.includes(rule)?profile.rules:[...profile.rules,rule];
    return {...profile,rules,critThreshold:rule==='Lethal 5+'?Math.min(5,profile.critThreshold):profile.critThreshold};
  }

  function playerWeaponProfile(weapon,{operativeId,attackType,weaponIndex,stage}={}){
    const damage=parseWeaponDamage(weapon?.damage);
    const lethalRule=(weapon?.rules||[]).map(String).map(rule=>rule.match(/Lethal\s*(\d)\+/i)).find(Boolean);
    const identity=canonicalPlayerWeaponIdentity({operativeId,attackType,weapon,weaponIndex});
    const profile={
      dice:Number(weapon?.attacks||4),
      hit:Number(weapon?.hit||3),
      critThreshold:Number(lethalRule?.[1]||6),
      normal:damage.normal,
      crit:damage.crit,
      ap:weaponPiercingValue(weapon),
      rules:[...(weapon?.rules||[])],
      ruleIds:[...(weapon?.ruleIds||[])],
      weaponId:identity.weaponId,profileId:identity.profileId,
      weaponName:weapon?.name||'',profileName:weapon?.profileName||weapon?.name||'',
      name:weapon?.profileName||weapon?.name||''
    };
    if(isDeathwatchPlayerTeam()&&operativeId==='demolisher'&&attackType==='melee'&&stage?.sequential&&/heavy thunder hammer/i.test(weapon?.name||'')){
      profile.rules.push('Brutal');
      if((activePlayerActivation()?.resolvedActions||[]).some(action=>action.id==='charge'))profile.rules.push('Ceaseless');
    }
    return deathwatchAugmentProfile(weapon,profile,{attackType,stage});
  }

  const combatAbilityHandlers = {
    'dimensional-banishment':({criticalSuccesses,damage,targetIncapacitated})=>
      !targetIncapacitated&&(damage>0||criticalSuccesses>0),
    'aggressive-defence':({targetIncapacitated,attackerWithinTwo})=>
      targetIncapacitated&&attackerWithinTwo
  };

  function weaponRulesHtml(profile,{semanticHeading=false}={}){
    const summaries=weaponRuleSummaries(profile).map(summary=>`<li>${escapeHtml(summary.label)}</li>`).join('');
    const heading=semanticHeading?'<h3>Weapon Rules</h3>':'<strong>Weapon rules</strong>';
    return summaries?`<section class="weapon-rules">${heading}<ul>${summaries}</ul></section>`:'';
  }

  function tombWeaponRulesAtSelection(){
    return document.documentElement.dataset.ui==='tomb';
  }

  function normalizedGuidanceMatchText(value){
    return String(value||'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9\s]/g,' ').trim().replace(/\s+/g,' ');
  }

  function inferWeaponGuidanceContext(definition,guidanceText){
    const guidance=` ${normalizedGuidanceMatchText(guidanceText)} `;
    if(!guidance.trim())return null;
    const matches=[];
    for(const [attackType,weapons] of [['shoot',definition?.rangedWeapons||[]],['melee',definition?.meleeWeapons||[]]]){
      for(const weapon of weapons){
        const weaponName=normalizedGuidanceMatchText(weapon.name);
        const candidates=[{name:weaponName,context:{attackType,weaponId:weapon.id}}];
        for(const profile of weapon.profiles||[]){
          const profileName=normalizedGuidanceMatchText(profile.name);
          const context={attackType,weaponId:weapon.id,profileId:profile.id};
          candidates.push(
            {name:`${profileName} ${weaponName}`,context},
            {name:`${weaponName} ${profileName}`,context},
            {name:profileName,context}
          );
        }
        for(const candidate of candidates){
          if(candidate.name&&guidance.includes(` ${candidate.name} `))matches.push(candidate);
        }
      }
    }
    if(!matches.length)return null;
    matches.sort((a,b)=>b.name.length-a.name.length||Number(Boolean(b.context.profileId))-Number(Boolean(a.context.profileId)));
    const mostSpecific=matches.filter(match=>match.name.length===matches[0].name.length);
    const contexts=new Map(mostSpecific.map(match=>[`${match.context.attackType}|${match.context.weaponId}|${match.context.profileId||''}`,match.context]));
    return contexts.size===1?[...contexts.values()][0]:null;
  }

  function npoCombatGuidanceHtml(npo,{attackType,profile,matchProfile=false}={}){
    if(isPvpMode())return '';
    const definition=npoDefinition(npo?.type);
    const weaponSentinel=(definition?.abilities||[]).find(ability=>ability.id==='weapon-sentinel');
    const rawGuidance=definition?.behavior?.weaponGuidance;
    const guidance=typeof rawGuidance==='string'
      ? {text:rawGuidance,...inferWeaponGuidanceContext(definition,rawGuidance)}
      : rawGuidance&&typeof rawGuidance==='object'
        ? {...(inferWeaponGuidanceContext(definition,rawGuidance.text)||{}),...rawGuidance}
        : null;
    const injuredReminder=npo&&npo.wounds<npo.maxWounds&&activeNpos().some(item=>npoDefinition(item.type)?.id==='royal-warden')?{text:STAGE3_RULE_TEXT.engrammatic,attackType}:null;
    const items=[guidance,weaponSentinel&&{text:`${weaponSentinel.name}: ${weaponSentinel.text}`,attackType:'shoot'},injuredReminder]
      .filter(item=>item?.text&&item.attackType===attackType&&(!profile||(!item.weaponId||item.weaponId===profile.weaponId)&&(!matchProfile||!item.profileId||item.profileId===profile.profileId)));
    return items.length?`<div class="summary-box"><strong>Weapon guidance</strong><ul>${items.map(item=>`<li>${escapeHtml(item.text)}</li>`).join('')}</ul></div>`:'';
  }

  function recordedCombat({attackerName,defenderName,attackType,attackerSide,defenderSide,profile,before,normalSuccesses=0,criticalSuccesses=0,damage=0}){
    const appliedDamage=Math.max(0,Math.round(Number(damage)||0));
    return {attackerName,defenderName,attackType,attackerSide,defenderSide,profile,
      normalRemaining:Math.max(0,Math.round(Number(normalSuccesses)||0)),
      critRemaining:Math.max(0,Math.round(Number(criticalSuccesses)||0)),damage:appliedDamage,
      before,after:Math.max(0,before-appliedDamage),attackDice:[],saveDice:[],retainedSaves:0,recordedOutcome:true};
  }

  function resolveDimensionalBanishment(combat,dice){
    if(combat.dimensionalBanishmentResolved)return {...combat};
    const legacyRemaining=Number.isInteger(combat.dimensionalBanishmentRoll)&&combat.dimensionalBanishmentRoll>0&&combat.dimensionalBanishmentTriggered
      ? Math.max(0,Number(combat.before||0)-Number(combat.damage||0))
      : combat.after;
    const normalAfter=Math.max(0,Number(combat.dimensionalBanishmentRemainingWounds??legacyRemaining)||0);
    const triggered=combat.profile?.weaponId==='transdimensional-isolator'
      &&combatAbilityHandlers['dimensional-banishment']({criticalSuccesses:combat.critRemaining,damage:combat.damage,targetIncapacitated:normalAfter<=0});
    if(!triggered)return {...combat,dimensionalBanishmentTriggered:false,dimensionalBanishmentResolved:true};

    const values=Array.isArray(dice)&&dice.length>=2
      ? dice.slice(0,2).map(value=>Math.max(1,Math.min(6,Math.round(Number(value)||1))))
      : [];
    const recordedTotal=!values.length&&Number.isInteger(combat.dimensionalBanishmentRoll)&&combat.dimensionalBanishmentRoll>0
      ? combat.dimensionalBanishmentRoll
      : null;
    const total=recordedTotal??values.reduce((sum,value)=>sum+value,0);
    const incapacitated=total>normalAfter;
    return {...combat,
      dimensionalBanishmentTriggered:true,dimensionalBanishmentResolved:true,
      dimensionalBanishmentDice:values,dimensionalBanishmentRoll:total,
      dimensionalBanishmentRemainingWounds:normalAfter,
      dimensionalBanishmentIncapacitated:incapacitated,
      dimensionalBanishmentAnimationShown:recordedTotal!==null,
      after:incapacitated?0:normalAfter};
  }

  function reuseCommittedDimensionalBanishment(combat){
    if(combat.dimensionalBanishmentResolved)return {...combat};
    if(Number.isInteger(combat.dimensionalBanishmentRoll)&&combat.dimensionalBanishmentRoll>0){
      return resolveDimensionalBanishment(combat,[]);
    }
    return {...combat};
  }

  async function requestDimensionalBanishment(combat,rollerLabel){
    if(combat.dimensionalBanishmentResolved)return {...combat};
    if(Number.isInteger(combat.dimensionalBanishmentRoll)&&combat.dimensionalBanishmentRoll>0)return resolveDimensionalBanishment(combat,[]);
    const triggered=combat.profile?.weaponId==='transdimensional-isolator'
      &&combatAbilityHandlers['dimensional-banishment']({criticalSuccesses:combat.critRemaining,damage:combat.damage,targetIncapacitated:combat.after<=0});
    const requestKey=diceRequestKey('combat',combat.transactionId||combat.targetId,combat.profile?.weaponId,combat.profile?.profileId,'dimensional-banishment');
    const dice=triggered?await requestDiceResults({count:2,sides:6,title:'DIMENSIONAL BANISHMENT',rollerLabel,requestKey,resumeKind:'combat',resumeData:{transactionId:combat.transactionId||'',targetId:combat.targetId||''},
      instruction:'Roll 2D6 on the tabletop and enter each result.'}):[];
    return resolveDimensionalBanishment(combat,dice);
  }

  function classifyCombatDice(values,threshold,critThreshold=6){
    return values.map(value=>({value,kind:value>=critThreshold?'crit':value>=threshold?'hit':'miss',retained:false}));
  }
  function rolledCombatDice(count,threshold,critThreshold=6){
    return classifyCombatDice(rollDice(Math.max(0,count),6),threshold,critThreshold);
  }
  function rolledAttackDiceForProfile(profile){
    const accurate=Math.min(Number(profile?.accurate||0),Math.max(0,Number(profile?.dice||0)));
    const retainedDice=retainSuccessfulDice([
      ...Array.from({length:accurate},()=>({value:Number(profile.hit||2),kind:'hit',retained:true,automatic:'Accurate 1'})),
      ...rolledCombatDice(Math.max(0,Number(profile.dice||0)-accurate),profile.hit,profile.critThreshold)
    ]);
    const severe=applySevereToAttackDice(retainedDice,profile);
    return applyRendingToAttackDice(severe.dice,profile).dice;
  }

  async function requestAttackDiceForProfile(profile,{rollerLabel='',requestKeyBase='',attackerSide='npo',container,onInitialRoll,rerollPolicy}={}){
    const total=Math.max(0,Number(profile?.dice||0));
    const accurate=Math.min(Number(profile?.accurate||0),total);
    const rolledCount=total-accurate;
    const requestKey=`${requestKeyBase||diceRequestKey('combat',profile.weaponId,profile.profileId)}:attack`;
    const values=rolledCount?await requestDiceResults({
      count:rolledCount,sides:6,title:'ATTACK ROLL',rollerLabel,
      instruction:`Roll ${rolledCount}D6 on the tabletop and enter each result.${accurate?` Accurate ${accurate} already retained ${accurate===1?'one normal success':`${accurate} normal successes`}.`:''}`,requestKey,resumeKind:'combat',resumeData:{phase:'attack'}
    }):[];
    const dice=retainSuccessfulDice([
      ...Array.from({length:accurate},()=>({value:Number(profile.hit||2),kind:'hit',retained:true,automatic:'Accurate 1'})),
      ...classifyCombatDice(values,profile.hit,profile.critThreshold)
    ]);
    if(onInitialRoll)onInitialRoll(dice);
    if(isPvpMode())acknowledgeDiceRequest(requestKey);
    const rerolled=await applyWeaponRuleRerolls(dice,profile,{attackerSide,container,rollerLabel,requestKeyBase,onCheckpoint:onInitialRoll,rerollPolicy});
    return applyAttackSuccessConversions(rerolled,profile);
  }

  async function requestDefenseDice(count,threshold,{rollerLabel='',requestKeyBase=''}={}){
    if(count<=0)return [];
    const requestKey=`${requestKeyBase||diceRequestKey('combat')}:defense`;
    const values=await requestDiceResults({count,sides:6,title:'DEFENSE ROLL',rollerLabel,requestKey,resumeKind:'combat',resumeData:{phase:'defense'},
      instruction:`Roll ${count}D6 on the tabletop and enter each result.`});
    return retainSuccessfulDice(classifyCombatDice(values,Number(threshold)||3));
  }

  function retainSuccessfulDice(dice=[]){
    return dice.map(die=>({...die,retained:die.kind==='hit'||die.kind==='crit'}));
  }

  function applyRendingToAttackDice(dice,profile){
    const updatedDice=(dice||[]).map(die=>({...die}));
    // A resumed combat draft may already contain the converted die.
    if(!weaponHasRule(profile,'rending')||updatedDice.some(die=>die.rendingConverted)
      ||!updatedDice.some(die=>die.retained&&die.kind==='crit'))return {dice:updatedDice,applied:false,convertedIndex:-1};
    const convertedIndex=updatedDice.findIndex(die=>die.retained&&die.kind==='hit');
    if(convertedIndex<0)return {dice:updatedDice,applied:false,convertedIndex:-1};
    updatedDice[convertedIndex]={...updatedDice[convertedIndex],kind:'crit',originalKind:'hit',rendingConverted:true};
    return {dice:updatedDice,applied:true,convertedIndex};
  }

  function applyPunishingToAttackDice(dice,profile){
    // Joint Ops Tomb Crawler: a retained critical success allows one failed
    // attack die to be retained as a normal success. Apply after any rerolls
    // and before later success conversions. Persist the conversion on the die.
    const updated=(dice||[]).map(die=>({...die}));
    if(!weaponHasRule(profile,'punishing')||updated.some(die=>die.punishingConverted)
      ||!updated.some(die=>die.retained&&die.kind==='crit'))return {dice:updated,applied:false,convertedIndex:-1};
    const index=updated.findIndex(die=>!die.retained&&die.kind==='miss');
    if(index<0)return {dice:updated,applied:false,convertedIndex:-1};
    updated[index]={...updated[index],kind:'hit',retained:true,originalKind:'miss',punishingConverted:true};
    return {dice:updated,applied:true,convertedIndex:index};
  }
  function applyAttackSuccessConversions(dice,profile){
    const punished=applyPunishingToAttackDice(retainSuccessfulDice(dice),profile);
    const severe=applySevereToAttackDice(punished.dice,profile);
    return applyRendingToAttackDice(severe.dice,profile).dice;
  }

  function beneficialRerollChoice(dice,profile,ruleId){
    const candidates=(dice||[]).map((die,index)=>({die,index})).filter(item=>!item.die.automatic&&item.die.kind!=='crit');
    if(!candidates.length)return null;
    if(ruleId==='balanced'){
      const failed=candidates.filter(item=>item.die.kind==='miss').sort((a,b)=>a.die.value-b.die.value||a.index-b.index);
      return (failed[0]||null)?.index??null;
    }
    const failedCounts=new Map();
    candidates.filter(item=>item.die.kind==='miss').forEach(item=>failedCounts.set(item.die.value,(failedCounts.get(item.die.value)||0)+1));
    return [...failedCounts].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0]?.[0]??null;
  }

  function chooseHumanWeaponReroll(container,dice,ruleId){
    return new Promise(resolve=>{
      const label=ruleId==='balanced'?'Balanced':'Ceaseless';
      const choices=ruleId==='balanced'
        ? dice.map((die,index)=>({die,index})).filter(item=>!item.die.automatic).map(item=>({value:String(item.index),label:`Die ${item.index+1}: ${item.die.value}`}))
        : [...new Set(dice.filter(die=>!die.automatic).map(die=>die.value))].sort().map(value=>({value:String(value),label:`All ${value}s`}));
      container.innerHTML=`<section class="combat-stage weapon-reroll-choice"><small>${label.toUpperCase()} REROLL</small><div class="dice-row settled">${dice.map(dieHtml).join('')}</div><p>${label==='Balanced'?'Select exactly one attack die to reroll, or Skip.':'Select one rolled result value; every die showing it will be rerolled. Or Skip.'}</p><div class="wizard-actions">${choices.map(choice=>`<button class="btn secondary" type="button" data-reroll-choice="${choice.value}">${choice.label}</button>`).join('')}<button class="btn ghost" type="button" data-reroll-skip>Skip</button></div></section>`;
      $$('[data-reroll-choice]',container).forEach(button=>button.onclick=()=>resolve(button.dataset.rerollChoice));
      $('[data-reroll-skip]',container).onclick=()=>resolve(null);
    });
  }

  function markWeaponRerollResolved(dice,ruleId){
    return (dice||[]).map(die=>({...die,rerollRulesResolved:[...new Set([...(die.rerollRulesResolved||[]),ruleId])]}));
  }

  function weaponRuleRerollsComplete(dice,profile,rerollPolicy){
    if(rerollPolicy?.attackDice===false)return true;
    const rules=['balanced','ceaseless'].filter(ruleId=>weaponHasRule(profile,ruleId));
    return rules.every(ruleId=>(dice||[]).every(die=>(die.rerollRulesResolved||[]).includes(ruleId)));
  }

  async function applyWeaponRuleRerolls(dice,profile,{attackerSide='npo',container,rollerLabel='',requestKeyBase='',onCheckpoint,rerollPolicy}={}){
    let updated=(dice||[]).map(die=>({...die}));
    if(rerollPolicy?.attackDice===false)return updated;
    const humanControlled=attackerSide==='player'||isPvpMode();
    for(const ruleId of ['balanced','ceaseless']){
      if(!weaponHasRule(profile,ruleId))continue;
      if(updated.every(die=>(die.rerollRulesResolved||[]).includes(ruleId)))continue;
      const requestKey=`${requestKeyBase||diceRequestKey('combat',profile.weaponId,profile.profileId)}:reroll:${ruleId}:1`;
      const resumedIndexes=state.pendingDice?.requestKey===requestKey&&state.pendingDice?.resumeData?.ruleId===ruleId
        ? state.pendingDice.resumeData.selectedIndexes : null;
      const choice=Array.isArray(resumedIndexes)?null:humanControlled?await chooseHumanWeaponReroll(container,updated,ruleId):beneficialRerollChoice(updated,profile,ruleId);
      if(!Array.isArray(resumedIndexes)&&(choice===null||choice===undefined)){
        updated=markWeaponRerollResolved(updated,ruleId);
        if(onCheckpoint)onCheckpoint(updated);
        continue;
      }
      const indexes=Array.isArray(resumedIndexes)
        ? resumedIndexes.filter(index=>Number.isInteger(index)&&updated[index]&&!updated[index].automatic)
        : ruleId==='balanced'
          ? [Number(choice)].filter(index=>Number.isInteger(index)&&updated[index]&&!updated[index].automatic)
          : updated.map((die,index)=>!die.automatic&&die.value===Number(choice)?index:-1).filter(index=>index>=0);
      if(!indexes.length){updated=markWeaponRerollResolved(updated,ruleId);if(onCheckpoint)onCheckpoint(updated);continue;}
      const replacements=await requestDiceResults({requestKey,resumeKind:'combat',resumeData:{phase:'attack-reroll',ruleId,weaponId:profile.weaponId,profileId:profile.profileId,selectedIndexes:indexes},count:indexes.length,sides:6,title:`${ruleId.toUpperCase()} REROLL`,rollerLabel,
        instruction:`Reroll ${indexes.length===1?`the selected die (${updated[indexes[0]].value})`:`all ${updated[indexes[0]].value}s (${indexes.length} dice)`} and enter ${indexes.length===1?'its result':'each result'}.`,
      });
      indexes.forEach((index,replacementIndex)=>{updated[index]={...updated[index],...classifyCombatDice([replacements[replacementIndex]],profile.hit,profile.critThreshold)[0],rerolledBy:ruleId};});
      updated=markWeaponRerollResolved(updated,ruleId);
      if(onCheckpoint)onCheckpoint(updated);
      if(isPvpMode())acknowledgeDiceRequest(requestKey);
    }
    return updated;
  }

  function weaponHasRule(profile,ruleId){
    const normalizedId=String(ruleId).trim().toLowerCase();
    return (profile?.ruleIds||[]).some(id=>String(id).trim().toLowerCase()===normalizedId)
      ||(profile?.rules||[]).some(rule=>String(rule||'').trim().toLowerCase()===normalizedId
        ||String(rule||'').trim().toLowerCase().startsWith(`${normalizedId.replace(/-/g,' ')} `));
  }

  function normalizedWeaponRuleId(rule){
    const normalized=String(rule||'').trim().toLowerCase().replace(/[“”"]/g,'').replace(/\s+/g,' ');
    if(/^piercing crits(?:\s+\d+)?$/.test(normalized))return 'piercing-crits';
    if(/^seek light$/.test(normalized))return 'seek-light';
    const match=normalized.match(/^([a-z]+)(?:\s+\d+(?:\+)?)?$/);
    return match?.[1]||normalized.replace(/\s+/g,'-');
  }

  function normalizedWeaponRuleWarningKey(rule){
    return String(rule||'').trim().toLowerCase().replace(/[“”]/g,'"').replace(/\s+/g,' ');
  }

  function weaponRuleValue(profile,ruleId){
    const normalizedId=String(ruleId||'').trim().toLowerCase();
    const direct=Number(profile?.[normalizedId.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]);
    if(Number.isFinite(direct)&&direct>0)return direct;
    for(const rule of profile?.rules||[]){
      if(normalizedWeaponRuleId(rule)!==normalizedId)continue;
      const value=String(rule).match(/(\d+)/);
      if(value)return Number(value[1]);
    }
    return 0;
  }

  function effectiveDefenseDiceCount(profile,attackDice,baseDice=3){
    let reduction=Math.max(0,Number(profile?.ap||0));
    const piercingCrits=weaponRuleValue(profile,'piercing-crits');
    if(piercingCrits>0&&(attackDice||[]).some(die=>die.retained&&die.kind==='crit'))reduction=Math.max(reduction,piercingCrits);
    return Math.max(0,Number(baseDice||0)-reduction);
  }

  function automaticWeaponRuleMessages(profile,attackDice){
    const messages=[];
    const piercingCrits=weaponRuleValue(profile,'piercing-crits');
    const hasCritical=(attackDice||[]).some(die=>die.retained&&die.kind==='crit');
    if(piercingCrits>0&&hasCritical)messages.push(`Piercing Crits ${piercingCrits} applied: the defender rolls ${piercingCrits} fewer defense dice.`);
    const devastating=weaponRuleValue(profile,'devastating');
    const criticals=retainedDiceTotals(attackDice).critical;
    if(devastating>0&&criticals>0)messages.push(`Devastating ${devastating}: ${criticals*devastating} immediate damage from ${criticals} retained critical ${criticals===1?'success':'successes'}; those critical successes remain in the attack pool.`);
    return messages;
  }

  function applyStunForAttack({profile,attackDice,sourceAttackId,targetId,targetName='the target',targetSide='npo'}){
    if(!weaponHasRule(profile,'stun')||!(attackDice||[]).some(die=>die.retained&&die.kind==='crit'))return {applied:false,message:''};
    const modifiers=targetSide==='player'?state.eventState.playerAplModifiers:state.npoRuleState.aplModifiers;
    const id=`stun:${sourceAttackId}:${targetId}`;
    if(modifiers.some(modifier=>modifier.id===id))return {applied:false,message:''};
    modifiers.push({id,sourceId:sourceAttackId,targetId,ruleId:'stun',amount:-1,expires:'end-of-target-next-activation',deferCurrentActivation:false});
    return {applied:true,message:`Stun applied: ${targetName} has -1 APL until the end of its next activation.`};
  }

  function resolveShockCriticalStrike(opponentDice,shockApplied=false){
    const dice=(opponentDice||[]).map(die=>({...die}));
    if(shockApplied)return {dice,applied:false,discardedKind:null};
    let index=dice.findIndex(die=>die.retained&&die.kind==='hit');
    if(index<0)index=dice.findIndex(die=>die.retained&&die.kind==='crit');
    if(index<0)return {dice,applied:true,discardedKind:null};
    const discardedKind=dice[index].kind==='hit'?'normal':'critical';
    dice[index]={...dice[index],retained:false,discardedByShock:true};
    return {dice,applied:true,discardedKind,message:`Shock applied: one unresolved ${discardedKind} success was discarded.`};
  }

  function showGuidedShockStep(combat,onContinue,onBack){
    showModal('Shock',`<p id="shockHelp">Did ${isPvpMode()?'the attacking Necron':'this NPO'} just strike with its first critical success?</p><p class="muted">Check the unresolved successes in this Fight sequence. Shock triggers only once.</p><div class="wizard-actions"><button class="btn ghost" id="shockBack">Back</button><button class="btn ghost" data-close>Close Guide</button><button class="btn secondary" id="shockNo">No</button><button class="btn primary" id="shockYes">Yes</button></div>`);
    $('#shockBack').onclick=onBack;
    $('#shockNo').onclick=()=>onContinue({...combat,shockResolved:true,shockApplied:false});
    $('#shockYes').onclick=()=>{
      showModal('Shock',`<p id="shockDiscardHelp">Which unresolved opponent success was discarded?</p><p class="muted">Discard one unresolved normal success. Only discard a critical success if no normal success remains.</p><div class="wizard-actions"><button class="btn ghost" id="shockChoiceBack">Back</button><button class="btn ghost" data-close>Close Guide</button><button class="btn secondary" id="shockCritical">Critical success</button><button class="btn primary" id="shockNormal">Normal success</button></div>`);
      $('#shockChoiceBack').onclick=()=>showGuidedShockStep(combat,onContinue,onBack);
      const finish=discardedKind=>onContinue({...combat,shockResolved:true,shockApplied:true,shockDiscardedKind:discardedKind,eventMessages:[...(combat.eventMessages||[]),`Shock applied: one unresolved ${discardedKind} success was discarded.`]});
      $('#shockNormal').onclick=()=>finish('normal');
      $('#shockCritical').onclick=()=>finish('critical');
    };
  }

  function weaponRuleSummary(profile,rule){
    const id=normalizedWeaponRuleId(rule),handler=WEAPON_RULE_HANDLERS[id];
    if(!handler){
      const warningKey=normalizedWeaponRuleWarningKey(rule);
      if(!warnedUnsupportedWeaponRules.has(warningKey)){
        warnedUnsupportedWeaponRules.add(warningKey);
        console.warn(`[Weapon rules] ${rule} is not yet supported by the Guide.`);
      }
      return {id:normalizedWeaponRuleWarningKey(rule),label:`${rule} is not yet supported by the Guide.`};
    }
    if(id==='piercing'){
      const value=Number(profile?.ap);
      if(Number.isInteger(value)&&value>0){
        const defenseDice=value===1?'defense die':'defense dice';
        return {id:`piercing-${value}`,label:`Piercing ${value}: Defender rolls ${value} fewer ${defenseDice}. Handled automatically.`};
      }
      const warningKey=`${profile?.weaponId||''}:${profile?.profileId||''}:${String(rule)}`;
      if(!warnedInvalidPiercingSummaries.has(warningKey)){
        warnedInvalidPiercingSummaries.add(warningKey);
        console.warn('[Weapon rules] Piercing has no valid positive value for its summary.');
      }
      return {id:'piercing',label:'Piercing: Handled automatically.'};
    }
    if(id==='hot')return {id,label:"Hot: After this weapon is used, the Guide will roll one D6. If the result is lower than the weapon's Hit stat, the attacker suffers twice the result in damage. Handled automatically."};
    if(id==='dimensional-banishment')return {id,label:'Dimensional Banishment: After this attack, if the rule triggers and the target survives, the Guide rolls 2D6. If the total exceeds the target’s remaining wounds, it is incapacitated. Handled automatically.'};
    if(handler.mode==='automatic')return {id,label:`${rule}: Handled automatically.`};
    if(id==='range')return {id:`${id}-${weaponRuleValue(profile,id)}`,label:`${rule}: target distance checked before combat`};
    if(id==='blast'||id==='torrent')return {id:`${id}-${weaponRuleValue(profile,id)}`,label:`${rule}: additional targets will be selected next`};
    if(id==='seek-light')return {id,label:'Seek Light: target terrain will be checked'};
    if(id==='shock')return {id,label:'Shock: resolved during the Fight sequence'};
    return {id,label:`${rule}: informational only`};
  }

  function weaponRuleSummaries(profile){
    const summaries=[],seen=new Set();
    for(const rule of profile?.rules||[]){
      const summary=weaponRuleSummary(profile,rule);
      if(seen.has(summary.id))continue;
      seen.add(summary.id);
      summaries.push(summary);
    }
    return summaries;
  }

  function weaponRuleStatuses(profile){
    return weaponRuleSummaries(profile).map(summary=>summary.label);
  }

  function normalizeEffectiveHit(value){
    const hit=Number(value);
    return Number.isInteger(hit)&&hit>=2&&hit<=6?hit:null;
  }

  const HOT_RULE_EXPLANATION='This weapon has the Hot rule. After it is used, the Guide checks whether the weapon overheats and injures the attacker.';
  function hotRuleInstruction(){
    return `${isPvpMode()?'Roll':'The Guide rolls'} one D6. If the result is lower than the weapon's Hit stat, the attacker suffers damage equal to twice the result.`;
  }

  function normalizeHotResolution(record){
    if(!isRecord(record)||typeof record.id!=='string'||!record.id.startsWith('hot:'))return null;
    const rollValue=Number(record.roll),damageValue=Number(record.damage);
    return {...record,effectiveHit:normalizeEffectiveHit(record.effectiveHit),
      roll:Number.isInteger(rollValue)&&rollValue>=1&&rollValue<=6?rollValue:null,
      damage:Number.isInteger(damageValue)&&damageValue>=0?damageValue:null,
      applied:record.applied===true,acknowledged:record.acknowledged===true,
      historyRecorded:record.historyRecorded===true,continuation:isRecord(record.continuation)?record.continuation:null,
      status:record.status==='error'?'error':record.acknowledged?'complete':'pending'};
  }

  function hotWeaponUseContext({attackerSide,attackerId,activationId,actionId,profile,weaponName,continuation=null}){
    if(!profile||!weaponHasRule(profile,'hot'))return null;
    const duplicateCount=(profile.rules||[]).filter(rule=>normalizedWeaponRuleId(rule)==='hot').length;
    if(duplicateCount>1)console.warn('[Weapon rules] Duplicate Hot rules were normalized to one resolution.',{attackerId,weaponId:profile.weaponId,profileId:profile.profileId});
    return {activationId,actionId,attackerSide,attackerId,weaponId:profile.weaponId,profileId:profile.profileId,
      weaponName:weaponName||profile.weaponName||profile.name,effectiveHit:normalizeEffectiveHit(profile.hit),continuation};
  }

  function createHotResolution(context){
    if(!context)return null;
    const id=`hot:${context.activationId}:${context.actionId}:${context.weaponId}:${context.profileId}`;
    if(state.hotResolution?.id===id)return state.hotResolution;
    return {id,...context,status:'pending',roll:null,damage:null,woundsBefore:null,woundsAfter:null,
      applied:false,acknowledged:false,historyRecorded:false};
  }

  function applyHotDamage(record){
    if(record.applied)return record;
    const attacker=record.attackerSide==='player'?livePlayerOperative(record.attackerId):state.roster.find(npo=>npo.id===record.attackerId);
    const before=record.attackerSide==='player'?playerCurrentWounds(record.attackerId):Number(attacker?.wounds);
    if(!attacker||!Number.isFinite(before))return {...record,status:'error',damage:0,applied:true};
    const damage=record.roll<record.effectiveHit?record.roll*2:0;
    const after=Math.max(0,before-damage),incapacitated=after===0&&before>0;
    if(record.attackerSide==='player'){
      state.playerWounds[record.attackerId]=after;
      if(incapacitated&&!state.playerCasualtyIds.includes(record.attackerId))state.playerCasualtyIds.push(record.attackerId);
      if(incapacitated&&!state.playerActivatedIds.includes(record.attackerId))state.playerActivatedIds.push(record.attackerId);
      state.playerReady=playerOperativesRemaining();
    }else if(attacker){
      attacker.wounds=after;
      if(incapacitated){attacker.ready=false;attacker.deployed=false;attacker.battlefieldState='out-of-action';}
    }
    return {...record,damage,woundsBefore:before,woundsAfter:after,incapacitated,applied:true};
  }

  async function resolveHotTransaction(record){
    if(record.acknowledged)return record;
    if(!record.effectiveHit){
      console.warn('[Hot] Effective Hit stat is unavailable.',{attackerId:record.attackerId,weaponId:record.weaponId,profileId:record.profileId,storedHit:record.effectiveHit});
      return {...record,status:'error',damage:0,applied:true};
    }
    if(!Number.isInteger(record.roll)){
      const name=record.attackerSide==='player'?playerName(record.attackerId):npoName(state.roster.find(npo=>npo.id===record.attackerId));
      const requestKey=`${record.id}:roll`;
      const [value]=await requestDiceResults({count:1,sides:6,title:'HOT WEAPON CHECK',rollerLabel:name,requestKey,resumeKind:'hot',resumeData:{hotResolutionId:record.id},
        instruction:`${HOT_RULE_EXPLANATION} ${hotRuleInstruction()}`});
      record={...record,roll:value};
      state.hotResolution=record;
      save();
      acknowledgeDiceRequest(requestKey);
    }
    if(!record.applied){
      record=applyHotDamage(record);
      state.hotResolution=record;
      save();
    }
    if(!record.historyRecorded&&!state.journal.some(entry=>entry.transactionId===record.id)){
      const name=record.attackerSide==='player'?playerName(record.attackerId):npoName(state.roster.find(npo=>npo.id===record.attackerId));
      const text=record.incapacitated
        ? `${name} rolled ${record.roll} for Hot, suffered ${record.damage} damage, and was incapacitated.`
        : record.damage?`${name} rolled ${record.roll} for Hot and suffered ${record.damage} damage (${record.woundsBefore} -> ${record.woundsAfter} wounds).`
          : `${name} rolled ${record.roll} for Hot and suffered no damage.`;
      state.journal.unshift({time:new Date().toISOString(),text,transactionId:record.id});
      state.journal=state.journal.slice(0,150);
      record={...record,historyRecorded:true};
      state.hotResolution=record;
      save();
    }else if(!record.historyRecorded){
      record={...record,historyRecorded:true};
      state.hotResolution=record;
      save();
    }
    return record;
  }

  // Both Solo Tomb modes present the same operative portrait and committed Hot wound result.
  // This renderer is read-only: applyHotDamage() has already committed its result once.
  function hotWeaponPortraitOutcome(record){
    const participant={side:record.attackerSide,id:record.attackerId};
    const name=record.attackerSide==='player'
      ? playerName(record.attackerId)
      : npoName(state.roster.find(npo=>npo.id===record.attackerId));
    const portrait=fightParticipantPortrait(participant,'hot-weapon');
    const damage=Math.max(0,Number(record.damage)||0);
    const before=Math.max(0,Number(record.woundsBefore)||0);
    const after=Math.max(0,Number(record.woundsAfter)||0);
    const eliminated=Boolean(record.incapacitated);
    const consequence=damage>0?`Took ${damage} Hot damage`:'No damage';
    return `<div class="aggressive-defense-operative${eliminated?' eliminated':''}">${portrait?`<span class="aggressive-defense-operative-portrait">${portrait}</span>`:''}<div class="aggressive-defense-operative-details"><strong class="aggressive-defense-operative-name">${escapeHtml(name)}</strong><span class="aggressive-defense-damage ${damage>0?'retaliation':'no-retaliation'}">${consequence}</span><span class="aggressive-defense-wounds">Wounds <strong>${before} → ${after}</strong></span>${eliminated?'<strong class="fight-eliminated">ELIMINATED</strong>':''}</div></div>`;
  }

  async function showHotResult(record,onContinue){
    try{record=await resolveHotTransaction(record);}
    catch(error){console.error('[Hot] Dice request failed. No Hot damage was applied.',error);return;}
    state.hotResolution=record;save();
    missionDialogLocked=true;
    if(record.status==='error'){
      showModal('Hot could not be resolved',`<p>The weapon's Hit stat could not be determined. The shooting attack was preserved and no Hot damage was applied.</p><div class="wizard-actions"><button class="btn primary" id="continueHot">Continue</button></div>`);
    }else{
      const name=record.attackerSide==='player'?playerName(record.attackerId):npoName(state.roster.find(npo=>npo.id===record.attackerId));
      const comparison=record.damage?`${record.roll} is lower than ${record.effectiveHit}.`:`${record.roll} is not lower than ${record.effectiveHit}.`;
      const outcome=record.damage?`${escapeHtml(name)} suffers ${record.damage} damage.${record.incapacitated?' The operative is incapacitated.':`<br>Wounds: ${record.woundsBefore} -&gt; ${record.woundsAfter}`}`:'No damage.';
      const showPortraitResult=!isPvpMode()&&document.documentElement.dataset.ui==='tomb';
      const resultOutcome=showPortraitResult?hotWeaponPortraitOutcome(record):`<strong>${outcome}</strong>`;
      const reducedMotion=isPvpMode()||matchMedia('(prefers-reduced-motion: reduce)').matches;
      const die=reducedMotion?dieHtml({value:record.roll,ariaLabel:`D6 roll: ${record.roll}`}):rollingDieHtml();
      showModal('HOT WEAPON CHECK',`<p>${HOT_RULE_EXPLANATION}</p><p>${hotRuleInstruction()}</p><section class="combat-stage" aria-label="Hot Weapon Check result"><div class="dice-row ${reducedMotion?'settled':'animated-roll'}" id="hotRollDie">${die}</div><div id="hotRollResult" class="${showPortraitResult?'aggressive-defense-result hot-weapon-result':''}" role="status" aria-live="polite" ${reducedMotion?'':'hidden'}><p><strong>D6 Roll: ${record.roll}</strong><br>Hit Stat: ${record.effectiveHit}+</p><p>${escapeHtml(comparison)}</p>${resultOutcome}</div></section><div class="wizard-actions"><button class="btn primary" id="continueHot" ${reducedMotion?'':'disabled'}>Continue</button></div>`,undefined,`hot:${record.id}`);
      if(!reducedMotion){
        void TombWorldDiceSfx.play();
        setTimeout(()=>{
          const rollDie=$('#hotRollDie');
          if(!rollDie?.isConnected)return;
          rollDie.innerHTML=dieHtml({value:record.roll,ariaLabel:`D6 roll: ${record.roll}`});
          rollDie.classList.replace('animated-roll','settled');
          $('#hotRollResult').hidden=false;
          $('#continueHot').disabled=false;
        },DICE_ROLL_ANIMATION_MS);
      }
    }
    const button=$('#continueHot');button.focus({preventScroll:true});
    button.onclick=()=>{
      if(state.hotResolution?.acknowledged)return;
      button.disabled=true;
      state.hotResolution={...state.hotResolution,acknowledged:true,status:'complete'};
      save();missionDialogLocked=false;closeModal();onContinue();
    };
  }

  function completeShootingWeaponUse(context,onContinue){
    const hotContext=hotWeaponUseContext(context);
    if(!hotContext){onContinue();return;}
    const record=createHotResolution(hotContext);
    state.hotResolution=record;save();
    if(record.acknowledged){onContinue();return;}
    void showHotResult(record,onContinue);
  }

  function resumePersistedHotContinuation(record){
    if(record.attackerSide==='player'){
      const stage=state.combatState?.side==='player'?state.combatState.stage:null;
      if(stage)completePlayerActivation(stage);
      else render();
      return;
    }
    const continuation=record.continuation,activation=state.lastActivation;
    if(!continuation||!activation?.pendingAction||activation.npoId!==record.attackerId){render();return;}
    const pending=activation.pendingAction;
    state.weaponRuleResolution=null;
    const hot={roll:record.roll,damage:record.damage,woundsBefore:record.woundsBefore,woundsAfter:record.woundsAfter,incapacitated:record.incapacitated};
    const attackSummary=continuation.attackSummary?{...continuation.attackSummary,hot}:null;
    commitNpoAction({actionId:pending.id,actionName:pending.name,apCost:pending.apCost,
      result:continuation.result,attackSummary,
      attackSummaries:continuation.attackSummaries,transitionMode:NPO_ACTION_TRANSITIONS.AUTO_CONTINUE});
  }

  function createWeaponRuleResolution({activationId,actionId,attackerSide,attackerId,attackType='shoot',weaponId,weaponName,profileKey,profileName,weaponRules=[],ruleId,primaryTargetId,secondaryTargetIds=[],targetDescriptors=[]}){
    if(attackerSide==='player'&&(!weaponId||!profileKey))return null;
    const orderedTargetIds=[...new Set([primaryTargetId,...secondaryTargetIds].filter(Boolean))];
    const descriptorById=new Map(targetDescriptors.filter(isRecord).map(target=>[target.targetId||target.id,target]));
    const orderedTargets=orderedTargetIds.map(targetId=>({targetId,targetSide:descriptorById.get(targetId)?.targetSide||null}));
    return {activationId,actionId,attackerSide,attackerId,attackType,weaponId,weaponName,profileKey,profileName,weaponRules:[...weaponRules],ruleId,primaryTargetId,
      secondaryTargetIds:orderedTargetIds.slice(1),orderedTargetIds,orderedTargets,currentSequenceIndex:0,
      currentTargetId:orderedTargetIds[0]||null,completedTargetIds:[],committedTargetIds:[],sequenceResults:[],
      tabletopCheckConfirmed:true,continueConfirmed:false,completed:orderedTargetIds.length===0};
  }

  function normalizeMultiTargetAttackSequence(resolution,legacyCombatProfile=null){
    if(!isRecord(resolution))return null;
    const orderedTargetIds=[...new Set((Array.isArray(resolution.orderedTargetIds)
      ? resolution.orderedTargetIds
      : [resolution.primaryTargetId,...(resolution.secondaryTargetIds||[])]).filter(Boolean))];
    const completedTargetIds=normalizeIdList(resolution.completedTargetIds).filter(id=>orderedTargetIds.includes(id));
    const nextIndex=orderedTargetIds.findIndex(id=>!completedTargetIds.includes(id));
    const currentId=resolution.currentTargetId&&!completedTargetIds.includes(resolution.currentTargetId)
      ? resolution.currentTargetId
      : nextIndex>=0?orderedTargetIds[nextIndex]:null;
    const legacyProfile=!resolution.weaponId&&legacyCombatProfile?.weaponId&&legacyCombatProfile?.profileId
      ? {weaponId:legacyCombatProfile.weaponId,weaponName:legacyCombatProfile.weaponName,profileKey:legacyCombatProfile.profileId,profileName:legacyCombatProfile.profileName||legacyCombatProfile.name,weaponRules:[...(legacyCombatProfile.rules||[])]}
      : {};
    return {...resolution,...legacyProfile,orderedTargetIds,secondaryTargetIds:orderedTargetIds.slice(1),completedTargetIds,
      committedTargetIds:normalizeIdList(resolution.committedTargetIds),sequenceResults:Array.isArray(resolution.sequenceResults)?resolution.sequenceResults.filter(isRecord):[],
      currentTargetId:currentId,currentSequenceIndex:currentId?orderedTargetIds.indexOf(currentId):orderedTargetIds.length,
      totalSequences:orderedTargetIds.length,completed:currentId===null};
  }

  function advanceMultiTargetAttackSequence(sequence,completedTargetId,result){
    const normalized=normalizeMultiTargetAttackSequence(sequence);
    const completedTargetIds=[...new Set([...(normalized.completedTargetIds||[]),completedTargetId])];
    const sequenceResults=[...(normalized.sequenceResults||[]).filter(item=>item.targetId!==completedTargetId),{...result,targetId:completedTargetId}];
    const nextIndex=normalized.orderedTargetIds.findIndex(id=>!completedTargetIds.includes(id));
    return {...normalized,completedTargetIds,sequenceResults,currentSequenceIndex:nextIndex>=0?nextIndex:normalized.orderedTargetIds.length,
      currentTargetId:nextIndex>=0?normalized.orderedTargetIds[nextIndex]:null,completed:nextIndex<0};
  }

  const advanceWeaponRuleResolution=advanceMultiTargetAttackSequence;

  function lockedMultiTargetProfile(sequence,attacker){
    if(!sequence?.weaponId||!sequence?.profileKey||!attacker)return null;
    if(sequence.attackerSide==='npo'){
      const definition=npoDefinition(attacker.type);
      const weapon=npoWeapon(definition,sequence.weaponId);
      const allowedWeapons=sequence.attackType==='shoot'?definition?.rangedWeapons:definition?.meleeWeapons;
      if(!weapon||!allowedWeapons?.includes(weapon))return null;
      const profile=weaponProfiles(weapon).map(canonicalAttackProfile)
        .find(candidate=>candidate.weaponId===sequence.weaponId&&candidate.profileId===sequence.profileKey);
      return profile?{weapon,profile}:null;
    }
    const operativeId=attacker.id||attacker;
    const weapons=playerAttackWeapons(operativeId,sequence.attackType);
    for(let weaponIndex=0;weaponIndex<weapons.length;weaponIndex++){
      const weapon=weapons[weaponIndex];
      const profile=playerWeaponProfile(weapon,{operativeId,attackType:sequence.attackType,weaponIndex});
      if(profile.weaponId===sequence.weaponId&&profile.profileId===sequence.profileKey)return {weapon,profile,weaponIndex};
    }
    return null;
  }

  function normalizeLegacyPlayerMultiTargetIdentity(sequence,operativeId){
    if(!sequence||sequence.attackerSide!=='player'||(sequence.weaponId&&sequence.profileKey))return {sequence,status:'current'};
    if(!operativeId||!sequence.attackType||!sequence.weaponName||!sequence.profileName)return {sequence,status:'ambiguous'};
    const comparable=value=>String(value||'').trim().toLowerCase();
    const matches=playerAttackWeapons(operativeId,sequence.attackType).map((weapon,weaponIndex)=>({
      weapon,profile:playerWeaponProfile(weapon,{operativeId,attackType:sequence.attackType,weaponIndex})
    })).filter(candidate=>comparable(candidate.profile.weaponName)===comparable(sequence.weaponName)
      &&comparable(candidate.profile.profileName)===comparable(sequence.profileName));
    if(matches.length!==1)return {sequence,status:'ambiguous'};
    const normalized={...sequence,weaponId:matches[0].profile.weaponId,profileKey:matches[0].profile.profileId};
    state.weaponRuleResolution=normalized;
    save();
    return {sequence:normalized,status:'normalized'};
  }

  function showLegacyPlayerWeaponRecovery(onReselect){
    showModal('Weapon selection must be confirmed',`<div class="modal-inner"><div class="summary-box"><strong>Weapon selection must be confirmed</strong><p>The saved attack did not contain a stable weapon identifier. Select the weapon again to continue. No dice or damage were committed.</p></div><div class="wizard-actions"><button class="btn primary" id="reselectLegacyPlayerWeapon">Select Weapon</button></div></div>`);
    $('#reselectLegacyPlayerWeapon').onclick=onReselect;
  }

  function showMultiTargetProfileRecovery(attackerSide,onReturn){
    const attackerLabel=attackerSide==='npo'?opponentSingularLabel():playerSideLabel();
    showModal('Attack profile unavailable',`<div class="modal-inner"><div class="summary-box"><strong>Attack profile unavailable</strong><p>The weapon selected for this multi-target attack could not be restored. Completed target results were preserved.</p></div><div class="wizard-actions"><button class="btn primary" id="returnFromMissingProfile">Return to ${escapeHtml(attackerLabel)} Activation</button></div></div>`);
    $('#returnFromMissingProfile').onclick=onReturn;
  }

  function weaponRuleTargetOption(target){
    const id=escapeHtml(target.id),label=escapeHtml(target.label);
    const ariaLabel=target.ariaLabel?` aria-label="${escapeHtml(target.ariaLabel)}"`:'';
    return `<label class="check-row" for="weapon-rule-target-${id}"><input id="weapon-rule-target-${id}" type="checkbox" value="${id}" data-weapon-rule-target${ariaLabel}><span>${label}</span></label>`;
  }

  function showSeekLightCheck({target,resolutionKey,onContinue,onBack}){
    const saved=state.weaponRuleResolution;
    if(target?.order!=='Conceal'){onContinue(null);return;}
    const savedAnswer=saved?.resolutionKey===resolutionKey?saved.seekLightAnswer:null;
    showModal('Seek Light',`<p id="seekLightHelp">Is the target visible and using Light terrain for cover?</p><p class="muted">Seek Light only bypasses Conceal when the target is using Light terrain for cover. It does not remove a cover save.</p><div class="wizard-actions"><button class="btn ghost" id="seekLightBack">Back</button><button class="btn ghost" data-close>Close Guide</button><button class="btn secondary" id="seekLightNo" aria-pressed="${savedAnswer==='no'}">No${savedAnswer==='no'?' (selected)':''}</button><button class="btn primary" id="seekLightYes" aria-pressed="${savedAnswer==='yes'}">Yes${savedAnswer==='yes'?' (selected)':''}</button></div>`);
    const answer=value=>{state.weaponRuleResolution={...(saved?.resolutionKey===resolutionKey?saved:{}),resolutionKey,primaryTargetId:target.id,seekLightAnswer:value,tabletopCheckConfirmed:false};save();onContinue(value);};
    $('#seekLightBack').onclick=onBack;
    $('#seekLightNo').onclick=()=>answer('no');
    $('#seekLightYes').onclick=()=>answer('yes');
  }

  function showSecondaryTargetCheck({ruleId,distance,attackerSide,attackerId,activationId=null,actionId=null,primaryTargetId,targets,weaponId,weaponName,profileKey,profileName,weaponRules,onContinue,onBack,evaluatingWeapon=false}){
    const isBlast=ruleId==='blast';
    const primarySide=attackerSide==='player'?'npo':'player';
    const candidates=(targets||[]).filter(target=>target.id!==attackerId&&target.id!==primaryTargetId&&target.inPlay!==false&&Number(target.wounds)>0);
    const measured=candidates.map(target=>({target,within:reconCombatRange(attackerSide,attackerId,primarySide,primaryTargetId,target.targetSide||primarySide,target.id,distance,attackerSide==='player'?activationId+':'+actionId:null)}));
    const allMeasured=measured.every(item=>item.within!==null);
    const eligible=measured.filter(item=>item.within!==false).map(item=>item.target);
    const question=allMeasured?(isBlast?'Which nearby operatives are visible to the primary target?':'Which nearby enemy operatives are valid targets?'):isBlast
      ? `Which other operatives are visible to and within ${distance} inches of the primary target?`
      : `Are there other valid targets within ${distance} inches of the primary target?`;
    const help=allMeasured?'Recon has checked distance. Confirm only visibility and target eligibility.':isBlast
      ? `Blast attacks every other operative visible to and within ${distance} inches of the primary target, including friendly operatives.`
      : `Torrent attacks each selected valid enemy target within ${distance} inches of the primary target.`;
    const saved=state.weaponRuleResolution;
    const sameStep=saved?.ruleId===ruleId&&saved?.primaryTargetId===primaryTargetId&&saved?.profileKey===profileKey;
    // With no other living, in-play candidate, the secondary-target list is empty.
    // Continue with just the primary target instead of displaying a confirmation dialog.
    if(!eligible.length){
      const resolution=createWeaponRuleResolution({activationId:activationId||`${state.turningPoint}:${state.activationNumber}`,actionId:actionId||(attackerSide==='npo'?'npo-attack':'player-attack'),attackerSide,attackerId,weaponId,weaponName,profileKey,profileName,weaponRules,ruleId,primaryTargetId,targetDescriptors:[{targetId:primaryTargetId,targetSide:attackerSide==='player'?'npo':'player'}]});
      if(resolution){
        const seekLightAnswer=saved?.primaryTargetId===primaryTargetId?saved.seekLightAnswer:null;
        state.weaponRuleResolution={...resolution,evaluatingWeapon,continueConfirmed:true,...(seekLightAnswer?{seekLightAnswer}:{})};
        save();
        onContinue(state.weaponRuleResolution);
        return;
      }
    }
    showModal(evaluatingWeapon?'Check Nearby Operatives':ruleId[0].toUpperCase()+ruleId.slice(1),`<p id="secondaryTargetHelp">${escapeHtml(question)}</p><p class="muted">${escapeHtml(help)}</p><div class="checklist" aria-describedby="secondaryTargetHelp">${eligible.length?eligible.map(weaponRuleTargetOption).join(''):'<p class="muted">No other operatives are available.</p>'}</div><label class="check-row required-confirmation-row"><input id="tabletopCheckConfirmed" type="checkbox"><span>I have confirmed ${allMeasured?'visibility and target eligibility':'visibility and distance'} on the tabletop.</span></label><div class="wizard-actions"><button class="btn ghost" id="secondaryTargetsBack">Back</button><button class="btn ghost" data-close>Close Guide</button><button class="btn primary" id="confirmSecondaryTargets" disabled>Continue</button></div>`);
    $$('[data-weapon-rule-target]').forEach(input=>{input.checked=sameStep?(saved.secondaryTargetIds||[]).includes(input.value):false;});
    const confirmation=$('#tabletopCheckConfirmed');
    confirmation.checked=Boolean(sameStep&&saved.tabletopCheckConfirmed);
    const persistStep=()=>{
      const secondaryTargetIds=$$('[data-weapon-rule-target]:checked').map(input=>input.value).filter(id=>id!==primaryTargetId);
      const seekLightAnswer=state.weaponRuleResolution?.primaryTargetId===primaryTargetId?state.weaponRuleResolution.seekLightAnswer:null;
      const selectedTargets=[{id:primaryTargetId,targetSide:attackerSide==='player'?'npo':'player'},...eligible.filter(target=>secondaryTargetIds.includes(target.id))];
      const targetDescriptors=selectedTargets.map(target=>({targetId:target.id,targetSide:target.targetSide||(attackerSide==='player'?'npo':'player')}));
      const resolution=createWeaponRuleResolution({activationId:activationId||`${state.turningPoint}:${state.activationNumber}`,actionId:actionId||(attackerSide==='npo'?'npo-attack':'player-attack'),attackerSide,attackerId,weaponId,weaponName,profileKey,profileName,weaponRules,ruleId,primaryTargetId,secondaryTargetIds,targetDescriptors});
      if(!resolution)return;
      state.weaponRuleResolution={...resolution,evaluatingWeapon,tabletopCheckConfirmed:confirmation.checked,continueConfirmed:false,...(seekLightAnswer?{seekLightAnswer}:{})};
      save();
    };
    $('#secondaryTargetsBack').onclick=onBack;
    $$('[data-weapon-rule-target]').forEach(input=>input.onchange=persistStep);
    confirmation.onchange=()=>{persistStep();$('#confirmSecondaryTargets').disabled=!confirmation.checked;};
    $('#confirmSecondaryTargets').disabled=!confirmation.checked;
    $('#confirmSecondaryTargets').onclick=event=>{
      if(weaponRuleResumePending)return;
      event.currentTarget.disabled=true;
      persistStep();
      state.weaponRuleResolution={...state.weaponRuleResolution,continueConfirmed:true};
      save();onContinue(state.weaponRuleResolution);
    };
  }

  function multiTargetSequenceCount(resolution){
    if(!resolution)return 0;
    // Freshly selected targets may not have totalSequences until the sequence advances.
    if(Array.isArray(resolution.orderedTargetIds))return resolution.orderedTargetIds.length;
    const total=Number(resolution.totalSequences);
    return Number.isInteger(total)&&total>0?total:0;
  }

  function multiTargetAttackProgress(resolution){
    const total=multiTargetSequenceCount(resolution);
    if(document.documentElement.dataset.ui!=='tomb'||total<2)return '';
    const index=Number(resolution.currentSequenceIndex??0);
    if(!Number.isInteger(index)||index<0||index>=total)return '';
    return `<p class="multi-target-attack-progress" aria-live="polite">Target ${index+1} of ${total}</p>`;
  }

  function weaponRuleSequenceProgress(resolution,targetName,wounds=''){
    const total=multiTargetSequenceCount(resolution);
    if(total<2)return '';
    const displayRule=resolution.profileKey==='sweeping'?'Sweeping':resolution.ruleId||'multi-target';
    const label=displayRule[0].toUpperCase()+displayRule.slice(1);
    const weapon=resolution.weaponName?`<strong>${escapeHtml(resolution.weaponName)}</strong><br>`:'';
    return `<p class="weapon-rule-progress" aria-live="polite"><strong>${label.toUpperCase()} ATTACK</strong><br>${weapon}Target ${Number(resolution.currentSequenceIndex??0)+1} of ${total}<br>${escapeHtml(targetName)}${wounds?` (${escapeHtml(wounds)})`:''}</p>`;
  }

  function showMultiTargetAttackSummary(sequence,attackerSide,onContinue){
    const results=sequence?.sequenceResults||[];
    const ruleName=String(sequence?.ruleId||'multi-target').toUpperCase();
    const rows=results.map(result=>result.skipped
      ? `<div class="attack-confirmation-card"><strong>${escapeHtml(result.targetName||result.targetId)}</strong><p>Skipped: ${escapeHtml(result.skipReason||'Target unavailable')}</p></div>`
      : renderAttackSummary(result,{portraitHtml:multiTargetSummaryPortrait(result,sequence)})).join('');
    const pending=attackerSide==='player'?'<p class="muted">These results remain pending until this combat action is committed.</p>':'';
    const buttonLabel=attackerSide==='player'?'Continue Player Activation':'Continue Activation';
    showModal(`${ruleName} ATTACK COMPLETE`,`<div class="modal-inner"><div aria-live="polite">${rows}</div>${pending}<div class="wizard-actions"><button class="btn primary" id="continueMultiTargetSummary">${buttonLabel}</button></div></div>`);
    $('#continueMultiTargetSummary').onclick=onContinue;
  }

  function applySevereToAttackDice(dice,profile){
    const updatedDice=(dice||[]).map(die=>({...die}));
    if(!weaponHasRule(profile,'severe')||updatedDice.some(die=>die.retained&&die.kind==='crit')){
      return {dice:updatedDice,applied:false,convertedIndex:-1};
    }
    const convertedIndex=updatedDice.findIndex(die=>die.retained&&die.kind==='hit');
    if(convertedIndex<0)return {dice:updatedDice,applied:false,convertedIndex:-1};
    updatedDice[convertedIndex]={...updatedDice[convertedIndex],kind:'crit',retained:true,originalKind:'hit',severeConverted:true};
    return {dice:updatedDice,applied:true,convertedIndex};
  }

  function severeAppliedHtml(dice=[],severeApplied=false){
    return severeApplied||dice.some(die=>die.severeConverted)
      ? '<p class="severe-applied" role="status">Severe applied: one normal success became a critical success.</p>'
      : '';
  }

  function attackRuleAppliedHtml(dice=[]){
    const messages=[];
    if(dice.some(die=>die.rendingConverted))messages.push('Rending applied: one normal success became a critical success.');
    if(dice.some(die=>die.punishingConverted))messages.push('Punishing applied: one failed die was retained as a normal success.');
    const rerollRules=[...new Set(dice.map(die=>die.rerolledBy).filter(Boolean))];
    rerollRules.forEach(rule=>messages.push(`${rule[0].toUpperCase()+rule.slice(1)} reroll applied.`));
    return messages.map(message=>`<p class="severe-applied" role="status">${escapeHtml(message)}</p>`).join('');
  }

  async function rollShootingSaves(profile,count,save,cover,options){
    const retain=cover&&count>0&&!weaponHasRule(profile,'saturate');
    const dice=await requestDefenseDice(count-Number(retain),save,options);
    if(retain)dice.unshift({kind:'hit',retained:true,cover:true});
    return dice;
  }
  function runAutomaticCombatRolls({container,profile,defenseSave,cover=false,defenderWounds=0,attackerSide='npo',attackType='shoot',attackerLabel='',defenderLabel='',requestKeyBase='',rolledAttackDice=null,rolledDefenseDice=null,rerollPolicy,onAttackComplete,onComplete,onError}){
    // Restored pools still receive the same conversion represented previously by
    // applySevereToAttackDice(retainSuccessfulDice(rolledAttackDice),profile).dice;
    // Fresh pools remain: rolledAttackDice ? restored : await requestAttackDiceForProfile(profile, ...).
    // Solo attacks formerly entered through rolledAttackDiceForProfile(profile); the
    // Dice Provider path now supplies the same classified pool before shared rerolls.
    let timer=null;
    let cancelled=false;
    const run=async()=>{
      try{
        let attackDice;
        if(rolledAttackDice){
          if(isPvpMode()&&state.pendingDice?.requestKey===`${requestKeyBase}:attack`)acknowledgeDiceRequest(state.pendingDice.requestKey);
          const needsRerollResume=!weaponRuleRerollsComplete(rolledAttackDice,profile,rerollPolicy);
          const resumedDice=needsRerollResume
            ? await applyWeaponRuleRerolls(rolledAttackDice,profile,{attackerSide,container,rollerLabel:attackerLabel,requestKeyBase,onCheckpoint:onAttackComplete,rerollPolicy})
            : rolledAttackDice;
          attackDice=applyAttackSuccessConversions(resumedDice,profile);
        }else attackDice=await requestAttackDiceForProfile(profile,{rollerLabel:attackerLabel,requestKeyBase,attackerSide,container,onInitialRoll:onAttackComplete,rerollPolicy});
        if(cancelled||!container.isConnected)return;
        if(isPvpMode()&&!rolledAttackDice&&onAttackComplete){onAttackComplete(attackDice);acknowledgeDiceRequest(`${requestKeyBase}:attack`);}
        else if(onAttackComplete)onAttackComplete(attackDice);
        const animate=!isPvpMode()&&!rolledAttackDice;
        container.innerHTML=combatDiceStageHtml('attacker','ATTACK DICE',`<div class="dice-row ${animate?'animated-roll':'settled'}">${animate?attackDice.map(()=>rollingDieHtml()).join(''):attackDice.map(dieHtml).join('')}</div>`)
                  +combatDiceStageHtml('defender','DEFENSE DICE','<div class="dice-row"><span class="muted">Rolling after the attack…</span></div>');
        if(animate)revealExperimentalCombatDice(container);
        if(animate&&attackDice.length)void TombWorldDiceSfx.play();
        if(animate)await new Promise(resolve=>{timer=setTimeout(resolve,DICE_ROLL_ANIMATION_MS);});
        if(cancelled||!container.isConnected)return;
        const devastatingDamage=devastatingDamageForAttack(attackDice,profile);
        const devastatingIncapacitated=Number(defenderWounds)>0&&devastatingDamage>=Number(defenderWounds);
        const defenseCount=effectiveDefenseDiceCount(profile,attackDice,3);
        const defenseDice=devastatingIncapacitated?[]:rolledDefenseDice||await rollShootingSaves(
          profile,defenseCount,defenseSave,attackType==='shoot'&&cover,{rollerLabel:defenderLabel,requestKeyBase});
        if(cancelled||!container.isConnected)return;
        const animateDefense=!isPvpMode()&&!rolledDefenseDice;
        const showDefenseAnimation=!devastatingIncapacitated&&animateDefense;
        const automaticMessages=automaticWeaponRuleMessages(profile,attackDice);
        if(defenseDice.some(d=>d.cover))automaticMessages.push('Cover retained one normal save.');
        const saturateMessage=attackType==='shoot'&&weaponHasRule(profile,'saturate')?'<p role="status">Saturate: cover saves cannot be retained.</p>':'';
        container.innerHTML=combatDiceStageHtml('attacker','ATTACK DICE',`<div class="dice-row settled" data-combat-attack-dice>${attackDice.map(dieHtml).join('')}</div>`,severeAppliedHtml(attackDice)+attackRuleAppliedHtml(attackDice)+automaticMessages.map(message=>`<p role="status">${escapeHtml(message)}</p>`).join(''))
                  +combatDiceStageHtml('defender','DEFENSE DICE',`<div class="dice-row ${showDefenseAnimation?'animated-roll':'settled'}" data-combat-save-dice>${defenseDice.length?(showDefenseAnimation?defenseDice.map(()=>rollingDieHtml()).join(''):defenseDice.map(dieHtml).join('')):'<span class="muted">No defense dice rolled</span>'}</div>`,saturateMessage);
        attackDice.immediateEffects={devastatingDamage,devastatingIncapacitated};
        if(showDefenseAnimation){
          revealExperimentalCombatDice(container);
          timer=settleCombatDice({attackDice,saveDice:defenseDice},()=>{timer=null;if(container.isConnected)onComplete(attackDice,defenseDice);},container);
        }else {onComplete(attackDice,defenseDice);if(isPvpMode()&&!rolledDefenseDice&&!devastatingIncapacitated&&defenseCount>0)acknowledgeDiceRequest(`${requestKeyBase}:defense`);}
      }catch(error){
        console.error('[Combat] Dice request failed. No combat result was committed.',error);
        if(onError)onError(error);
      }
    };
    void run();
    return ()=>{
      cancelled=true;
      if(typeof timer==='function')timer();
      else if(timer)clearTimeout(timer);
      timer=null;
    };
  }

  function retainedDiceTotals(dice=[]){
    return dice.reduce((totals,die)=>{
      if(die.retained&&die.kind==='crit')totals.critical++;
      if(die.retained&&die.kind==='hit')totals.normal++;
      return totals;
    },{normal:0,critical:0});
  }

  function devastatingDamageForAttack(attackDice=[],profile={}){
    const value=weaponRuleValue(profile,'devastating');
    if(!value)return 0;
    return retainedDiceTotals(attackDice).critical*value;
  }

  function resolveRetainedCombat(attackDice=[],defenseDice=[],profile={}){
    const attack=retainedDiceTotals(attackDice);
    const defense=retainedDiceTotals(defenseDice);
    // Critical saves can cancel either result. Try every legal split of
    // normal saves as well, including saving two to cancel a critical.
    let best=null;
    for(let crit=0;crit<=Math.min(attack.critical,defense.critical);crit++){
      const pairs=Math.min(attack.critical-crit,Math.floor(defense.normal/2));
      for(let pair=0;pair<=pairs;pair++){
        const critical=attack.critical-crit-pair;
        const normal=Math.max(0,attack.normal-(defense.critical-crit)-(defense.normal-2*pair));
        const damage=normal*Number(profile.normal||0)+critical*Number(profile.crit||0);
        if(!best||damage<best.damage||damage===best.damage&&critical<best.critical)best={normal,critical,damage};
      }
    }
    return best;
  }

  let activeFightContinuation=null;
  let fightResumePending=false;
  let fightCompletionInProgress=false;
  function fightDicePoolsComplete(fight){return Boolean(fight?.attacker?.attackDiceComplete&&fight?.defender?.attackDiceComplete);}
  function restoreFightContinuation(){
    if(activeFightContinuation)return activeFightContinuation;
    const playerStage=state.combatState?.side==='player'?state.combatState.stage:null;
    if(playerStage)activeFightContinuation=result=>continuePlayerMultiTargetAttack(playerStage,'melee',result);
    else if(state.lastActivation?.pendingAction?.id==='fight')activeFightContinuation=result=>{
      const pending=state.lastActivation?.pendingAction;
      if(pending)commitNpoAction({actionId:pending.id,actionName:pending.name,apCost:pending.apCost,result:`${result.targetName} · Dealt ${result.damageDealt} · Suffered ${result.damageSuffered}`,attackSummary:result,attackSummaries:[result],transitionMode:NPO_ACTION_TRANSITIONS.AUTO_CONTINUE});
    };
    return activeFightContinuation;
  }
  async function resumePersistedFight(){
    const fight=state.fightState;
    if(!fight||fightResumePending)return false;
    const continuation=restoreFightContinuation();
    if(!continuation)return false;
    fightResumePending=true;
    try{
      if(fight.pendingStage3){void resumeStage3FightTrigger(fight);}
      else if(fightDicePoolsComplete(fight)){
        if(fight.history.length)renderFightResolution();
        else renderFightRoll(fight,{animate:false});
      }
      else await startSharedFight({id:fight.id,attacker:fight.attacker,defender:fight.defender,onComplete:continuation});
      return true;
    }finally{fightResumePending=false;}
  }
  function normalizeFightState(fight,roster){
    if(!isRecord(fight)||fight.version!==1||typeof fight.id!=='string'||!fight.id)return null;
    const participants={};
    for(const role of ['attacker','defender']){
      const participant=fight[role];
      if(!isRecord(participant)||!['player','npo'].includes(participant.side)||typeof participant.id!=='string'||!participant.id||!isRecord(participant.profile))return null;
      participants[role]={...participant,attackDice:Array.isArray(participant.attackDice)?participant.attackDice.filter(isRecord).map(item=>({...item})):[],attackDiceComplete:Boolean(participant.attackDiceComplete)};
    }
    const playerFightingMacrocyte=fight.attacker?.side==='player'&&roster.some(npo=>npo.id===fight.defender?.id&&npo.type==='Canoptek Macrocyte Warrior');
    return {...fight,...participants,attackerWithinTwo:playerFightingMacrocyte?true:Boolean(fight.attackerWithinTwo),turn:['attacker','defender'].includes(fight.turn)?fight.turn:'attacker',resolutionIndex:Math.max(0,Number(fight.resolutionIndex||0)),successes:Object.fromEntries(['attacker','defender'].map(role=>[role,Array.isArray(fight.successes?.[role])?fight.successes[role].filter(isRecord).map(item=>({...item})):[]])),history:Array.isArray(fight.history)?fight.history.filter(isRecord).map(item=>({...item})):[],ruleTriggers:isRecord(fight.ruleTriggers)?{...fight.ruleTriggers}:{},completed:Boolean(fight.completed),resultAcknowledged:Boolean(fight.resultAcknowledged)};
  }
  function otherFightRole(role){return role==='attacker'?'defender':'attacker';}
  function unresolvedFightSuccesses(fight,role){return (fight?.successes?.[role]||[]).filter(success=>success.status==='unresolved');}
  function fightSuccessesFromDice(id,role,dice=[]){return dice.map((die,index)=>({id:`${id}:${role}:${index}:${die.kind}`,dieIndex:index,kind:die.kind==='crit'?'critical':'normal',status:die.retained?'unresolved':'discarded',value:die.value}));}
  function fightBlockTargets(fight,role,blocker){
    const opponent=fight[otherFightRole(role)];
    if(weaponHasRule(opponent.profile,'brutal')&&blocker.kind!=='critical')return [];
    return unresolvedFightSuccesses(fight,otherFightRole(role)).filter(target=>blocker.kind==='critical'||target.kind==='normal');
  }
  function canFightBlock(fight,role,blocker){return fightBlockTargets(fight,role,blocker).length>0;}
  function advanceFightTurn(fight){
    const other=otherFightRole(fight.turn);
    if(unresolvedFightSuccesses(fight,other).length)fight.turn=other;
    else if(!unresolvedFightSuccesses(fight,fight.turn).length)fight.completed=true;
  }
  function resolveFightShock(fight,role){
    const key=`shock:${role}`;
    if(!weaponHasRule(fight[role].profile,'shock')||fight.ruleTriggers[key])return null;
    const pool=unresolvedFightSuccesses(fight,otherFightRole(role));
    const discarded=pool.find(item=>item.kind==='normal')||pool.find(item=>item.kind==='critical')||null;
    fight.ruleTriggers[key]=true;if(discarded)discarded.status='discarded-by-shock';return discarded;
  }
  function setFightOperativeWounds(participant,wounds){
    if(participant.side==='player'){
      state.playerWounds[participant.id]=Math.max(0,wounds);
      if(wounds<=0&&!state.playerCasualtyIds.includes(participant.id))state.playerCasualtyIds.push(participant.id);
      state.playerReady=playerOperativesRemaining();return;
    }
    const npo=state.roster.find(item=>item.id===participant.id);if(!npo)return;
    npo.wounds=Math.max(0,wounds);if(npo.wounds<=0){npo.ready=false;npo.deployed=false;npo.battlefieldState='out-of-action';}
  }
  function pendingPlayerNpoFightIncapacitation(fight){
    return fight?.attacker?.side==='player'&&fight?.defender?.side==='npo'&&fight.defender.wounds<=0;
  }
  function stage3Trigger(id,defaults={}){
    state.npoRuleState.stage3Triggers=state.npoRuleState.stage3Triggers||{};
    return state.npoRuleState.stage3Triggers[id]||(state.npoRuleState.stage3Triggers[id]={id,status:'pending',...defaults});
  }
  function fightParticipantDefinitionId(participant){return npoDefinition(state.roster.find(item=>item.id===participant?.id)?.type)?.id||null;}
  function shieldBlockCapacity(participant){
    if(participant?.side==='player'&&isDeathwatchPlayerTeam()&&participant.id==='aegis'&&weaponHasRule(participant.profile,'shield'))return 2;
    return fightParticipantDefinitionId(participant)==='lychguard'&&participant.profile?.weaponId==='hyperphase-sword'?2:1;
  }
  function qualifyingWhirlingStrike(fight,role,success){return success?.kind==='critical'&&fightParticipantDefinitionId(fight?.[role])==='skorpekh-destroyer'&&fight[role].profile?.weaponId==='skorpekh-hyperphase-weapons';}
  function qualifyingHorrifyingFlaying(fight,role,after){return after<=0&&fightParticipantDefinitionId(fight?.[role])==='flayed-one';}
  async function resolveWhirlingOnslaught(fight,historyEntry){
    fight.pendingStage3=true;save();
    const occurrence=stage3Trigger(`whirling:${fight.id}:${historyEntry.index}`,{fightId:fight.id,historyIndex:historyEntry.index,candidateIds:null,damageByTarget:{}});
    if(occurrence.status==='complete'){fight.pendingStage3=false;save();renderFightResolution();return;}
    const primaryId=fight[otherFightRole(historyEntry.role)].id;
    const eligible=inPlayLivingPlayerOperativeIds().filter(id=>id!==primaryId);
    if(!Array.isArray(occurrence.candidateIds)){
      occurrence.candidateIds=await chooseTabletopOperatives('Whirling Onslaught','Which other Player operatives are within this Skorpekh’s Control Range?',eligible,{humanChoosesAll:true});save();
    }
    for(const targetId of occurrence.candidateIds.filter(id=>inPlayLivingPlayerOperativeIds().includes(id))){
      if(occurrence.damageByTarget[targetId]!==undefined)continue;
      const requestKey=diceRequestKey('whirling-onslaught',fight.id,historyEntry.index,targetId);
      const [damage]=await requestDiceResults({count:1,sides:3,title:'WHIRLING ONSLAUGHT',instruction:'Roll D3 damage for this nearby operative.',rollerLabel:playerName(targetId),requestKey,resumeKind:'fight',resumeData:{fightId:fight.id}});
      const sourceNpo=state.roster.find(item=>item.id===fight[historyEntry.role].id);
      const before=playerCurrentWounds(targetId);
      occurrence.damageByTarget[targetId]=damage;commitStage3PlayerDamage(targetId,damage);
      if(before>0&&playerCurrentWounds(targetId)<=0&&sourceNpo)void resolveRewardsOfAnnihilation(sourceNpo,{id:targetId,maxWounds:playerDefinition(targetId)?.wounds},{transactionId:`whirling:${fight.id}:${historyEntry.index}:${targetId}`});
      save();
    }
    occurrence.status='complete';fight.pendingStage3=false;save();renderFightResolution();
  }
  async function resolveHorrifyingFlaying(fight,historyEntry){
    fight.pendingStage3=true;save();
    const occurrence=stage3Trigger(`horrifying-flaying:${fight.id}:${historyEntry.index}`,{fightId:fight.id,historyIndex:historyEntry.index,candidateIds:null,targetId:null,roll:null,applied:false});
    if(occurrence.status==='complete'){fight.pendingStage3=false;save();renderFightResolution();return;}
    const incapacitatedId=historyEntry.targetId,eligible=inPlayLivingPlayerOperativeIds().filter(id=>id!==incapacitatedId);
    if(!Array.isArray(occurrence.candidateIds)){occurrence.candidateIds=await chooseTabletopOperatives('Horrifying Flaying',STAGE3_RULE_TEXT.horrifyingCandidates,eligible,{humanChoosesAll:!isPvpMode(),allowNone:true});save();}
    if(!occurrence.candidateIds.length){occurrence.status='complete';fight.pendingStage3=false;save();renderFightResolution();return;}
    if(!occurrence.targetId){occurrence.targetId=isPvpMode()?occurrence.candidateIds[0]:choosePriorityPlayerTarget(occurrence.candidateIds);save();}
    if(occurrence.roll===null){const [roll]=await requestDiceResults({count:1,sides:6,title:'HORRIFYING FLAYING',instruction:'Roll D6. On 3+, the selected operative suffers -1 APL.',rollerLabel:playerName(occurrence.targetId),requestKey:diceRequestKey('horrifying-flaying',fight.id,historyEntry.index),resumeKind:'fight',resumeData:{fightId:fight.id}});occurrence.roll=roll;}
    if(occurrence.roll>=3&&!occurrence.applied)occurrence.applied=applyTemporaryAplModifier({sourceId:`${fight.id}:${historyEntry.index}`,targetId:occurrence.targetId,ruleId:'horrifying-flaying',amount:-1});
    occurrence.status='complete';fight.pendingStage3=false;save();renderFightResolution();
  }
  async function resumeStage3FightTrigger(fight){
    const trigger=Object.values(state.npoRuleState.stage3Triggers||{}).find(item=>item.fightId===fight.id&&item.status!=='complete');
    const historyEntry=fight.history.find(item=>item.index===trigger?.historyIndex);
    if(!trigger||!historyEntry){fight.pendingStage3=false;save();renderFightResolution();return;}
    if(trigger.id.startsWith('whirling:'))await resolveWhirlingOnslaught(fight,historyEntry);
    else if(trigger.id.startsWith('horrifying-flaying:'))await resolveHorrifyingFlaying(fight,historyEntry);
  }
  function commitFightStrike(fight,role,successId,{automatic=false}={}){
    if(!fight||fight.completed||fight.turn!==role)return false;
    const success=unresolvedFightSuccesses(fight,role).find(item=>item.id===successId);if(!success)return false;
    const actor=fight[role],target=fight[otherFightRole(role)],resolvingRemaining=!unresolvedFightSuccesses(fight,otherFightRole(role)).length;
    const rawDamage=success.kind==='critical'?actor.profile.crit:actor.profile.normal;
    // Official Deathwatch Demolisher: each 3+ damage strike is reduced by 1
    // while fighting or retaliating. Do not stack with Shield That Slays.
    const demolisherDefense=isDeathwatchPlayerTeam()&&target.side==='player'&&target.id==='demolisher'&&rawDamage>=3;
    const damage=rawDamage-(demolisherDefense?1:0);
    success.status='struck';const before=target.wounds,after=Math.max(0,before-damage);target.wounds=after;
    if(!pendingPlayerNpoFightIncapacitation(fight))setFightOperativeWounds(target,after);
    const shock=success.kind==='critical'?resolveFightShock(fight,role):null;
    const historyEntry={index:fight.resolutionIndex++,type:'strike',role,successId,successKind:success.kind,damage,before,after,targetSide:target.side,targetId:target.id,...(automatic?{automatic:true}:{}),...(resolvingRemaining?{resolvingRemaining:true}:{}),...(shock?{shockDiscardedSuccessId:shock.id}:{})};fight.history.push(historyEntry);
    if(after<=0){fight.completed=true;fight.incapacitatedRole=otherFightRole(role);}else advanceFightTurn(fight);save();
    if(before>0&&after<=0&&actor.side==='npo'&&target.side==='player'){
      const sourceNpo=state.roster.find(item=>item.id===actor.id);
      if(sourceNpo)void resolveRewardsOfAnnihilation(sourceNpo,{id:target.id,maxWounds:target.maxWounds},{transactionId:`fight:${fight.id}:${historyEntry.index}`});
    }
    if(typeof qualifyingWhirlingStrike==='function'&&qualifyingWhirlingStrike(fight,role,success))void resolveWhirlingOnslaught(fight,historyEntry);
    if(typeof qualifyingHorrifyingFlaying==='function'&&qualifyingHorrifyingFlaying(fight,role,after)&&target.side==='player')void resolveHorrifyingFlaying(fight,historyEntry);
    return true;
  }
  function commitFightBlock(fight,role,blockerId,targetSuccessIds){
    if(!fight||fight.completed||fight.turn!==role)return false;
    const blocker=unresolvedFightSuccesses(fight,role).find(item=>item.id===blockerId),requested=[...new Set(Array.isArray(targetSuccessIds)?targetSuccessIds:[targetSuccessIds])];
    const legal=fightBlockTargets(fight,role,blocker||{}),targets=requested.map(id=>legal.find(item=>item.id===id)).filter(Boolean),capacity=Math.max(1,Number(fight.blockCapacity?.[role]||1));
    if(!blocker||!targets.length||targets.length>capacity||targets.length!==requested.length)return false;
    blocker.status='blocked';targets.forEach(target=>{target.status='blocked';});
    fight.history.push({index:fight.resolutionIndex++,type:'block',role,successId:blocker.id,successKind:blocker.kind,blockedSuccessIds:targets.map(item=>item.id),blockedKinds:targets.map(item=>item.kind)});
    advanceFightTurn(fight);save();return true;
  }
  function soloNpoFightDecision(fight,role){
    const actor=fight[role],opponent=fight[otherFightRole(role)],own=unresolvedFightSuccesses(fight,role),enemy=unresolvedFightSuccesses(fight,otherFightRole(role)),capacity=Math.max(1,Number(fight.blockCapacity?.[role]||1));
    const kill=[...own].sort((a,b)=>(a.kind==='critical')-(b.kind==='critical')).find(item=>(item.kind==='critical'?actor.profile.crit:actor.profile.normal)>=opponent.wounds);if(kill)return {type:'strike',successId:kill.id};
    const incomingDamage=enemy.reduce((total,item)=>total+(item.kind==='critical'?opponent.profile.crit:opponent.profile.normal),0);
    if(capacity>1&&incomingDamage>=actor.wounds){
      const shieldPlans=own.map(blocker=>({blocker,targets:fightBlockTargets(fight,role,blocker).sort((a,b)=>(b.kind==='critical'?opponent.profile.crit:opponent.profile.normal)-(a.kind==='critical'?opponent.profile.crit:opponent.profile.normal)).slice(0,capacity)}))
        // A Shield Block is only defensive if the remaining successes
        // cannot still incapacitate this NPO. In particular, never spend a
        // normal success blocking a normal while a lethal crit is untouched.
        .filter(plan=>plan.targets.length&&incomingDamage-plan.targets.reduce((total,item)=>total+(item.kind==='critical'?opponent.profile.crit:opponent.profile.normal),0)<actor.wounds)
        .sort((a,b)=>b.targets.reduce((total,item)=>total+(item.kind==='critical'?opponent.profile.crit:opponent.profile.normal),0)-a.targets.reduce((total,item)=>total+(item.kind==='critical'?opponent.profile.crit:opponent.profile.normal),0));
      if(shieldPlans.length)return {type:'block',successId:shieldPlans[0].blocker.id,targetSuccessIds:shieldPlans[0].targets.map(item=>item.id)};
    }
    const lethal=enemy.filter(item=>(item.kind==='critical'?opponent.profile.crit:opponent.profile.normal)>=actor.wounds);
    if(lethal.length){
      for(const blocker of own){
        const legal=fightBlockTargets(fight,role,blocker);
        if(lethal.length<=capacity&&lethal.every(d=>legal.includes(d))){
          const targets=[...lethal,...legal.filter(d=>!lethal.includes(d))].slice(0,capacity);
          return {type:'block',successId:blocker.id,targetSuccessIds:targets.map(d=>d.id)};
        }
      }
      // The next strike is lethal whatever we block. Deal maximum damage now.
      const damage=d=>d.kind==='critical'?actor.profile.crit:actor.profile.normal;
      return {type:'strike',successId:own.reduce((a,b)=>damage(b)>damage(a)?b:a).id};
    }
    const normal=own.find(item=>item.kind==='normal');return {type:'strike',successId:(normal||own[0]).id};
  }
  function fightPoolHtml(fight,role){
    const participant=fight[role],pool=unresolvedFightSuccesses(fight,role),normal=pool.filter(item=>item.kind==='normal').length,critical=pool.length-normal;
    const active=fight.turn===role;
    return `<section class="fight-pool ${active?'active':''}" aria-label="${active?'Acting now: ':''}${escapeHtml(participant.label)}">${active?'<span class="fight-active-label">ACTING NOW</span>':''}<small>${escapeHtml(participant.label)} · ${escapeHtml(participant.profile.name)}</small><strong>${participant.wounds}/${participant.maxWounds} wounds</strong><div class="fight-unresolved"><small>UNRESOLVED SUCCESSES</small><span>★ Critical × ${critical}</span><span>● Normal × ${normal}</span></div></section>`;
  }
  function fightDiePresentation(die,index){
    const result=die.retained?(die.kind==='crit'?'critical success':'normal success'):'failure';
    return {...die,ariaLabel:`Die ${index+1}: ${die.value}, ${result}${die.rerolledBy?`, rerolled by ${die.rerolledBy}`:''}`};
  }
  function fightRollSummary(dice=[]){
    const critical=dice.filter(die=>die.retained&&die.kind==='crit').length;
    const normal=dice.filter(die=>die.retained&&die.kind==='hit').length;
    if(!critical&&!normal)return '<strong>No retained successes</strong>';
    return `<strong>${critical?`${critical} Critical ${critical===1?'Success':'Successes'}`:''}${critical&&normal?'<br>':''}${normal?`${normal} Normal ${normal===1?'Success':'Successes'}`:''}</strong>`;
  }
  function fightParticipantPortrait(participant,role){
    if(!participant?.id)return '';
    let artwork='',baseMm=0;
    if(participant.side==='npo'){
      const npo=state.roster.find(item=>item.id===participant.id);
      if(npo){
        artwork=experimentalNecronPortraitSvg(npo,`fightPortraitNecron-${role}`,'fight-portrait-artwork');
        baseMm=Number(npo.baseSize)||28; // Use the NPO's recorded physical base, where available.
      }
    }else if(participant.side==='player'&&selectedPlayerTeamName().toLowerCase()==='deathwatch'&&playerDefinition(participant.id)){
      artwork=deathwatchPortraitSvg(participant.id,'fight-portrait-artwork');
      baseMm=Number(playerDefinition(participant.id).baseSize)||32;
    }else if(participant.side==='player'&&selectedPlayerTeamName().toLowerCase()==='death korps'&&playerDefinition(participant.id)){
      artwork=deathKorpsCombatPortraitSvg(participant.id,'fight-portrait-artwork');
      baseMm=Number(playerDefinition(participant.id).baseSize)||25;
    }
    const deathwatch=participant.side==='player'&&selectedPlayerTeamName().toLowerCase()==='deathwatch'
      &&!!deathwatchPortraitImage(participant.id);
    const deathKorps=participant.side==='player'&&selectedPlayerTeamName().toLowerCase()==='death korps'
      &&!!deathKorpsPortraitImage(participant.id);
    return artwork?`<span class="fight-portrait fight-portrait-${role}${deathwatch?' deathwatch-portrait':''}${deathKorps?' death-korps-portrait':''}" data-fight-base-mm="${baseMm}" aria-hidden="true">${artwork}</span>`:'';
  }
  function scaleFightPortraits(){
    if(document.documentElement.dataset.ui==='tomb')window.TombWorldFightPortraitScale?.mount(modalBody);
  }
  function fightRollParticipantHtml(fight,role,animate){
    const participant=fight[role],profile=participant.profile,dice=participant.attackDice.map(fightDiePresentation);
    const portrait=fightParticipantPortrait(participant,role);
    return `<section class="combat-stage fight-roll-pool${portrait?' has-fight-portrait':''}" aria-label="${escapeHtml(participant.label)} Fight roll">${portrait}<small>${escapeHtml(participant.label)}</small><strong>${escapeHtml(profile.name)} · ${profile.dice} dice · ${profile.hit}+ · ${profile.normal}/${profile.crit}</strong><div class="dice-row ${animate?'animated-roll':'settled'}" data-fight-roll-dice="${role}">${dice.map(die=>animate?rollingDieHtml():dieHtml(die)).join('')}</div>${attackRuleAppliedHtml(dice)}${severeAppliedHtml(dice)}<div class="fight-roll-result"><small>RESULT</small>${fightRollSummary(dice)}</div></section>`;
  }
  function fightWeaponRulesHtml(fight){
    return ['attacker','defender'].map(role=>{
      const participant=fight[role];
      const rules=weaponRulesHtml(participant.profile,{semanticHeading:true});
      return rules?`<div class="fight-weapon-rules"><strong>${escapeHtml(participant.label)}</strong>${rules}</div>`:'';
    }).join('');
  }
  function renderFightRoll(fight,{animate=false}={}){
    showModal('Fight Roll',`<div class="fight-roll"><p>The Fight dice are rolled. Review each participant’s retained results before resolving successes.</p>${fightWeaponRulesHtml(fight)}${fightRollParticipantHtml(fight,'attacker',animate)}${fightRollParticipantHtml(fight,'defender',animate)}<div class="wizard-actions"><button class="btn primary" id="continueFightResolution" ${animate?'disabled':''}>Resolve Strike or Block</button></div></div>`);
    const continueButton=$('#continueFightResolution');
    continueButton.onclick=renderFightResolution;
    if(animate)settleAnimatedDice(['attacker','defender'].map(role=>({row:$(`[data-fight-roll-dice="${role}"]`,modal),dice:fight[role].attackDice.map(fightDiePresentation)})),()=>{if(continueButton.isConnected)continueButton.disabled=false;});
  }
  function fightResolutionRecordHtml(fight,entry){
    const actor=fight[entry.role],target=fight[otherFightRole(entry.role)];
    const actorName=actor.side==='player'?'YOU':actor.label;
    const action=entry.type==='strike'?'STRUCK':'BLOCKED';
    const detail=entry.type==='strike'
      ? `<span>${titleCaseRuleId(entry.successKind)} Success · ${entry.damage} damage</span><span>${escapeHtml(target.label)}: ${entry.before} → ${entry.after} wounds</span>`
      : `<span>Used ${titleCaseRuleId(entry.successKind)} Success to block ${entry.blockedKinds.length>1?'enemy ':`1 ${escapeHtml(target.label)} `}${entry.blockedKinds.map(titleCaseRuleId).join(' and ')} ${entry.blockedKinds.length===1?'Success':'Successes'}.</span>`;
    return `<div class="fight-resolution-record"><strong>${escapeHtml(actorName)} ${action}</strong>${detail}</div>`;
  }
  function experimentalFightExchangeRecordHtml(fight,entry,position){
    const actor=fight[entry.role];
    const isPlayer=actor.side==='player',isStrike=entry.type==='strike';
    const owner=isPlayer?'YOUR ACTION':position%2===0?'NPO ACTION':'NPO RESPONSE';
    const icon=isStrike
      ? '<svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor" aria-hidden="true"><path d="M21.2 2.8 18.9 10l-7.2 7.2-4-4 7.2-7.2 6.3-3.2Z"/><path d="m5.9 11.7 6.4 6.4-1.5 1.5-6.4-6.4z"/><path d="m8.1 17.1-4.4 4.4-1.5-1.5 4.4-4.4z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor" aria-hidden="true"><path d="M12 2 21 5.5V12c0 5.5-3.7 9.2-9 11-5.3-1.8-9-5.5-9-11V5.5L12 2Z"/><path d="M12 5.5 6.3 7.7V12c0 3.5 2 6 5.7 7.6V5.5Z" fill="#092319"/></svg>';
    const headline=`${titleCaseRuleId(entry.successKind)} Success`;
    const blockedKinds=(entry.blockedKinds||[]).map(titleCaseRuleId);
    const damage=Number(entry.damage)||0;
    const detail=isStrike?`${entry.before} → ${entry.after} wounds`
      :`${blockedKinds.length} ${blockedKinds.join(' + ')} ${blockedKinds.length===1?'Success':'Successes'} canceled`;
    const outcome=isStrike?`${damage} DAMAGE`:'BLOCKED';
    // One sequential number per resolved action. History is never re-ordered,
    // grouped into artificial rounds, or changed in persistent game state.
    return `<div class="fight-exchange-card ${isPlayer?'fight-exchange-player':'fight-exchange-npo'}" role="listitem" aria-label="Action ${position+1}: ${owner}, ${escapeHtml(actor.label)}, ${escapeHtml(headline)}, ${escapeHtml(outcome)}">
      <span class="fight-exchange-number" aria-hidden="true">${position+1}</span>
      <span class="fight-exchange-icon" aria-hidden="true">${icon}</span>
      <div class="fight-exchange-copy">
        <span class="fight-exchange-actor" title="${escapeHtml(actor.label)}">${escapeHtml(actor.label)}</span>
        <strong>${escapeHtml(headline)}</strong>
        <span class="fight-exchange-outcome">${outcome}</span>
        <span class="fight-exchange-details">${escapeHtml(detail)}</span>
      </div>
    </div>`;
  }
  function fightLastResolutionHtml(fight){
    const latest=fight.history.at(-1);if(!latest)return '';
    const previous=fight.history.at(-2),soloExchange=!isPvpMode()&&fight[latest.role]?.side==='npo'&&previous&&fight[previous.role]?.side==='player';
    const entries=soloExchange?[previous,latest]:[latest];
    // Approved Solo Fight exchange history is shared by Standard and Experimental.
    // PvP and non-Tomb layouts keep their existing renderer.
    if(document.documentElement.dataset.ui==='tomb'&&!isPvpMode()){
      // One compact card per action, numbered in actual chronological order.
      // No fabricated "next" entry or interactive "clear" action.
      const actionCards=fight.history.map((entry,index)=>experimentalFightExchangeRecordHtml(fight,entry,index));
      return `<section class="fight-last-resolution fight-last-resolution-timeline" role="group" aria-label="Fight exchange history">
        <div class="fight-exchanges-heading"><small>EXCHANGE HISTORY</small>${actionCards.length>2?'<span class="fight-exchange-swipe-hint">SWIPE TO REVIEW</span>':''}</div>
        <div class="fight-exchange-history" role="list" tabindex="0" aria-label="Chronological fight actions, swipe horizontally to review">${actionCards.join('')}</div>
      </section>`;
    }
    return `<section class="fight-last-resolution" role="status" aria-label="Last exchange"><small>LAST EXCHANGE</small>${entries.map(entry=>fightResolutionRecordHtml(fight,entry)).join('')}</section>`;
  }
  function equivalentRemainingFightStrikes(fight,role){
    const own=unresolvedFightSuccesses(fight,role),enemy=unresolvedFightSuccesses(fight,otherFightRole(role));
    return own.length&&!enemy.length&&new Set(own.map(success=>success.kind)).size===1?own:null;
  }
  function showFightBlockSelection(fight,role,blockerId,initialTargetId){
    const blocker=unresolvedFightSuccesses(fight,role).find(item=>item.id===blockerId);
    const legal=fightBlockTargets(fight,role,blocker||{});
    const capacity=Math.max(1,Number(fight.blockCapacity?.[role]||1));
    // If Shield can cancel every legal enemy success, select all by default.
    // With more legal targets than capacity, preserve the user's initial choice.
    const defaultIds=legal.length<=capacity
      ?legal.map(target=>target.id)
      :[legal.find(target=>target.id===initialTargetId)?.id||legal[0]?.id].filter(Boolean);
    const preselected=new Set(defaultIds);
    showModal('Shield Block',`<p>You're using your <strong>${titleCaseRuleId(blocker?.kind||'normal')} Success</strong> to block up to ${capacity} enemy successes.</p><p><strong>Select enemy successes to cancel:</strong></p><div class="checklist" role="group" aria-label="Enemy successes to cancel">${legal.map(target=>`<label class="check-row"><input type="checkbox" name="shieldBlockTarget" value="${escapeHtml(target.id)}" ${preselected.has(target.id)?'checked':''}><span>${titleCaseRuleId(target.kind)} Success</span></label>`).join('')}</div><div class="wizard-actions"><button class="btn primary" id="commitShieldBlock" ${preselected.size?'':'disabled'}>Block Selected Successes</button></div>`);
    const inputs=$$('[name="shieldBlockTarget"]',modal),button=$('#commitShieldBlock');
    inputs.forEach(input=>input.onchange=()=>{const selected=inputs.filter(item=>item.checked);if(selected.length>capacity)input.checked=false;button.disabled=!inputs.some(item=>item.checked);});
    button.onclick=()=>{const selected=inputs.filter(input=>input.checked).map(input=>input.value);if(commitFightBlock(fight,role,blockerId,selected))renderFightResolution();};
  }
  function semanticFightActions(fight,role){
    const participant=fight[role],own=unresolvedFightSuccesses(fight,role),capacity=Math.max(1,Number(fight.blockCapacity?.[role]||1)),strikes=[],blocks=[],strikeKeys=new Set(),blockKeys=new Set();
    own.forEach(success=>{
      const damage=success.kind==='critical'?participant.profile.crit:participant.profile.normal,key=`${success.kind}:${damage}`;
      if(!strikeKeys.has(key)){strikeKeys.add(key);strikes.push({success,damage});}
      fightBlockTargets(fight,role,success).forEach(target=>{
        const blockKey=capacity>1?`${success.kind}:shield`:`${success.kind}:${target.kind}`;
        if(!blockKeys.has(blockKey)){blockKeys.add(blockKey);blocks.push({blocker:success,target});}
      });
    });
    return {strikes,blocks};
  }
  function fightRoleDamage(fight,role){
    return fight.history.filter(entry=>entry.type==='strike'&&entry.role===role).reduce((total,entry)=>total+Math.max(0,Number(entry.before)-Number(entry.after)),0);
  }
  function fightResultExplanation(fight,result){
    const retained=role=>(fight[role].attackDice||[]).filter(die=>die.retained).length;
    const attackerRetained=retained('attacker'),defenderRetained=retained('defender');
    if(!attackerRetained&&!defenderRetained)return ['Neither operative retained a success.','No damage was dealt.'];
    const lines=[];
    if(!attackerRetained)lines.push(`${fight.attacker.label} retained no successes.`);
    if(!defenderRetained)lines.push(`${fight.defender.label} retained no successes.`);
    ['attacker','defender'].forEach(role=>{
      const blockedKinds=fight.history.filter(entry=>entry.type==='block'&&entry.role===role).flatMap(entry=>entry.blockedKinds||[]);
      if(!blockedKinds.length)return;
      const kinds=[...new Set(blockedKinds)],count=blockedKinds.length,target=fight[otherFightRole(role)].label;
      const detail=kinds.length===1?`${titleCaseRuleId(kinds[0])} ${count===1?'Success':'Successes'}`:`${count===1?'success':'successes'}`;
      lines.push(`${fight[role].label} blocked ${count} ${target} ${detail}.`);
    });
    if(result.attackerDamageDealt>0)lines.push(`${fight.attacker.label} dealt ${result.attackerDamageDealt} total Strike damage.`);
    if(result.defenderDamageDealt>0)lines.push(`${fight.defender.label} dealt ${result.defenderDamageDealt} total Strike damage.`);
    if(result.attackerDamageDealt<=0&&result.defenderDamageDealt<=0)lines.push('No damage was dealt.');
    return lines;
  }
  function buildFightResult(fight){
    const attackerDamageDealt=fightRoleDamage(fight,'attacker'),defenderDamageDealt=fightRoleDamage(fight,'defender');
    const participant=role=>({id:fight[role].id,name:fight[role].label,side:fight[role].side,before:fight[role].initialWounds,after:fight[role].wounds,incapacitated:fight[role].wounds<=0,damageDealt:role==='attacker'?attackerDamageDealt:defenderDamageDealt});
    const result={resultVersion:2,transactionId:fight.id,attackType:'melee',attackerName:fight.attacker.label,defenderName:fight.defender.label,targetId:fight.defender.id,targetName:fight.defender.label,side:fight.defender.side,weaponName:fight.attacker.profile.name,profile:fight.attacker.profile,before:fight.defender.initialWounds,after:fight.defender.wounds,damage:attackerDamageDealt,damageDealt:attackerDamageDealt,damageSuffered:defenderDamageDealt,attackerDamageDealt,defenderDamageDealt,attackerBefore:fight.attacker.initialWounds,attackerAfter:fight.attacker.wounds,defenderBefore:fight.defender.initialWounds,defenderAfter:fight.defender.wounds,attackerIncapacitated:fight.attacker.wounds<=0,defenderIncapacitated:fight.defender.wounds<=0,attackerWithinTwo:Boolean(fight.attackerWithinTwo),participants:{attacker:participant('attacker'),defender:participant('defender')},committed:!pendingPlayerNpoFightIncapacitation(fight),fightHistory:fight.history.map(item=>({...item})),fightTransactionId:fight.id};
    result.explanation=fightResultExplanation(fight,result);return result;
  }
  function fightResultParticipantHtml(participant,role){
    const portrait=fightParticipantPortrait(participant,role);
    const tombElimination=participant.incapacitated&&document.documentElement.dataset.ui==='tomb';
    return `<section class="fight-result-card${portrait?' has-fight-portrait':''}${tombElimination?' experimental-eliminated-card':''}" aria-label="${escapeHtml(participant.name)}, ${role} participant">${portrait}<h3>${escapeHtml(participant.name)}</h3><dl><div><dt>Damage Dealt</dt><dd>${participant.damageDealt}</dd></div><div><dt>Wounds</dt><dd>${participant.before} <span aria-hidden="true">→</span><span class="sr-only">to</span> ${participant.after}</dd></div></dl>${participant.incapacitated?'<strong class="fight-eliminated">ELIMINATED</strong>':''}</section>`;
  }
  function acknowledgeFightResult(fight){
    fight.resultAcknowledged=true;save();
    const continuation=activeFightContinuation||restoreFightContinuation();
    if(!continuation)return;
    fightCompletionInProgress=true;activeFightContinuation=null;
    try{continuation(fight.result);state.fightState=null;save();}
    finally{fightCompletionInProgress=false;}
  }
  function experimentalFightAutomaticStrikeResultHtml(result){
    if(isPvpMode()||document.documentElement.dataset.ui!=='tomb')return '';
    const history=Array.isArray(result?.fightHistory)?result.fightHistory:[];
    const automatic=history.filter(entry=>entry.type==='strike'&&entry.automatic);
    if(!automatic.length)return '';
    const strikes=history.filter(entry=>entry.type==='strike');
    const hasChosenStrike=strikes.some(entry=>!entry.automatic);
    const rows=strikes.map(entry=>{
      const before=Number(entry.before),after=Number(entry.after),potential=Number(entry.damage);
      const actor=entry.role==='attacker'?result.attackerName:result.defenderName;
      const damageText=`Dealt ${potential} damage · ${before} → ${after} wounds${before>0&&after===0?' (Eliminated)':''}`;
      return `<li><strong>${entry.automatic?'(AUTO) ':''}${escapeHtml(actor)} · ${escapeHtml(titleCaseRuleId(entry.successKind))} Strike</strong><span>${escapeHtml(damageText)}</span></li>`;
    }).join('');
    return `<section class="fight-auto-strike-result" aria-label="Fight strike breakdown"><h3>STRIKES RESOLVED</h3><p>With no enemy successes remaining, the Guide automatically resolved ${automatic.length}${hasChosenStrike?' additional':''} ${automatic.length===1?'Strike':'Strikes'}${hasChosenStrike?' after your choice':''}.</p><ol>${rows}</ol><p>Damage Dealt totals count wounds actually lost, excluding excess damage.</p></section>`;
  }
  // Keep the full saved explanation for compatibility, but avoid repeating
  // long-form damage sentences beneath the two participant cards in Tomb UI.
  function compactFightResultSummaryHtml(result){
    const damageRows=['attacker','defender'].map(role=>{
      const participant=result.participants[role];
      return `<div class="fight-result-summary-row"><span>${escapeHtml(participant.name)}</span><strong>${Number(participant.damageDealt)||0}</strong></div>`;
    }).join('');
    const notes=(result.explanation||[]).filter(line=>line!=='No damage was dealt.'&&!/ dealt \d+ total Strike damage\.$/.test(line));
    return `<div class="fight-result-summary-header"><h3>SUMMARY</h3><span>DAMAGE DEALT</span></div><div class="fight-result-summary-rows" aria-label="Damage dealt by each fighter">${damageRows}</div>${notes.map(line=>`<p class="fight-result-summary-note">${escapeHtml(line)}</p>`).join('')}`;
  }
  function renderFightResult(fight){
    const result=fight.result;
    showModal('Fight Result',`<div class="fight-result" role="status" aria-label="Fight finished"><p class="fight-finished">FIGHT FINISHED</p><div class="fight-result-participants">${fightResultParticipantHtml(result.participants.attacker,'attacker')}${fightResultParticipantHtml(result.participants.defender,'defender')}</div><div class="fight-result-explanation">${document.documentElement.dataset.ui==='tomb'?'':'<h3>SUMMARY</h3>'}${document.documentElement.dataset.ui==='tomb'?compactFightResultSummaryHtml(result):result.explanation.map(line=>`<p>${escapeHtml(line)}</p>`).join('')}</div>${experimentalFightAutomaticStrikeResultHtml(result)}<div class="wizard-actions"><button class="btn primary" id="continueFightResult" data-dialog-focus>Continue</button></div></div>`,undefined,'fight-result');
    scaleFightPortraits();
    $('#continueFightResult').onclick=()=>{const button=$('#continueFightResult');button.disabled=true;acknowledgeFightResult(fight);};
  }
  function finishFight(fight){
    if(fightCompletionInProgress)return;
    const completeResult=fight.result?.resultVersion===2&&fight.result?.participants?.attacker&&fight.result?.participants?.defender&&Array.isArray(fight.result?.explanation);
    if(!fight.resultCommitted||!completeResult){fight.result=buildFightResult(fight);fight.resultCommitted=true;fight.resultAcknowledged=false;if(!fight.resultLogged){log(`${fight.attacker.label} fought ${fight.defender.label}: dealt ${fight.result.attackerDamageDealt} damage, suffered ${fight.result.defenderDamageDealt}.`);fight.resultLogged=true;}save();}
    if(fight.resultAcknowledged){acknowledgeFightResult(fight);return;}
    renderFightResult(fight);
  }
  function experimentalFightPoolHtml(fight,role){
    const participant=fight[role],pool=unresolvedFightSuccesses(fight,role);
    const critical=pool.filter(item=>item.kind==='critical').length,normal=pool.length-critical;
    const active=fight.turn===role,portrait=fightParticipantPortrait(participant,role);
    // The approved static rolled dice are shared by Standard and Experimental.
    // Keep the Experimental toggle available for future features.
    const successesHtml=`<div class="experimental-fight-card-successes experimental-fight-card-dice" aria-label="Unresolved successes: ${critical} critical, ${normal} normal">${pool.map(success=>{
          const rolledDie=participant.attackDice?.[success.dieIndex];
          const value=Number(rolledDie?.value??success.value);
          if(!Number.isInteger(value)||value<1||value>6)return '<span class="experimental-fight-die-unavailable" aria-label="Die value unavailable">?</span>';
          return dieHtml({value,kind:success.kind==='critical'?'crit':'hit',ariaLabel:`Unresolved ${success.kind} success, rolled ${value}`});
        }).join('')||'<span class="experimental-fight-no-dice">No successes</span>'}</div>`;
    return `<section class="fight-pool experimental-fight-pool${active?' active':''}${portrait?' has-fight-portrait':''}" aria-label="${active?'Acting now: ':''}${escapeHtml(participant.label)}">
      ${portrait}
      <div class="experimental-fight-pool-details">
        <span class="experimental-fight-card-status${active?' is-acting':''}">${active?'ACTING NOW':participant.side==='player'?'OPERATIVE':'NECRON'}</span>
        <strong class="experimental-fight-card-name">${escapeHtml(participant.label)}</strong>
        <small class="experimental-fight-card-weapon">${escapeHtml(participant.profile.name)}</small>
        <div class="experimental-fight-card-wounds"><strong>${participant.wounds}/${participant.maxWounds}</strong><span>wounds</span></div>
        ${successesHtml}
      </div>
    </section>`;
  }
  function experimentalFightResolutionHtml(fight,role,participant,strikes,blocks,capacity){
    const soloPlayerTurn=!isPvpMode()&&participant.side==='player';
    const heading=soloPlayerTurn?'Your Turn':`${escapeHtml(participant.label)}'s Turn`;
    const help=isPvpMode()
      ?'Starting with the attacker, players alternate resolving one success as a Strike or Block.'
      :'You and the NPO alternate resolving one success. You choose for your operative. The Guide automatically resolves the NPO’s response.';
    return `<div class="fight-sequence experimental-fight-sequence">
      <div class="fight-pools experimental-fight-pools">${experimentalFightPoolHtml(fight,'attacker')}${experimentalFightPoolHtml(fight,'defender')}</div>
      ${fightLastResolutionHtml(fight)}
      <section class="fight-turn experimental-fight-turn" aria-label="Acting now: ${escapeHtml(participant.label)}">
        <div class="experimental-fight-turn-header"><h3 class="fight-turn-heading">${heading}</h3>${soloPlayerTurn?`<span class="experimental-fight-turn-operative">${escapeHtml(participant.label)}</span>`:''}</div>
        <p>Choose one unresolved success.</p>
        ${capacity>1?'<p class="experimental-fight-shield-note"><strong>Shield:</strong> a Block can stop up to two legal successes.</p>':''}
        <section class="fight-action-group" aria-labelledby="fightStrikeHeading"><h4 id="fightStrikeHeading">STRIKE</h4><div class="fight-actions">${strikes}</div></section>
        ${blocks?`<section class="fight-action-group" aria-labelledby="fightBlockHeading"><h4 id="fightBlockHeading">${capacity>1?'BLOCK · SHIELD':'BLOCK'}</h4><div class="fight-actions">${blocks}</div></section>`:''}
      </section>
      <p class="experimental-fight-footnote">Damage and blocks apply immediately.</p>
      <details class="experimental-fight-help"><summary>How Fight Resolution works</summary><p>${help}</p></details>
    </div>`;
  }

  // Shared Tomb UI Action First Fight Resolution. Classic retains its existing flow.
  // Contextual advice is shown only when both normal and critical successes remain.
  // It does not imply that the player is guaranteed another turn before the NPO acts.
  function experimentalFightAutomaticStrikePreview(fight,role,success,damage){
    if(isPvpMode()||document.documentElement.dataset.ui!=='tomb')return '';
    const enemy=otherFightRole(role),target=fight[enemy];
    if(unresolvedFightSuccesses(fight,enemy).length||!target||target.wounds<=damage)return '';
    const remaining=unresolvedFightSuccesses(fight,role).filter(item=>item.id!==success.id);
    if(!remaining.length||remaining.some(item=>item.kind!==remaining[0].kind))return '';
    const kind=remaining[0].kind,each=Number(kind==='critical'?fight[role].profile.crit:fight[role].profile.normal);
    if(!Number.isFinite(each)||each<=0)return '';
    const total=damage+remaining.length*each;
    const count=remaining.length,kindName=titleCaseRuleId(kind);
    return `Then ${count} ${kindName} ${count===1?'Success':'Successes'} auto-strike for ${each} each (${remaining.length*each} more). ${total>=target.wounds?`Combined damage ${total} eliminates this ${target.wounds}-wound target.`:`Combined potential damage: ${total}.`}`;
  }
  function experimentalFightStrikeAdvice(fight,role,success,damage,actions){
    const automaticPreview=experimentalFightAutomaticStrikePreview(fight,role,success,damage);
    if(automaticPreview)return automaticPreview;
    const own=unresolvedFightSuccesses(fight,role);
    const criticalCount=own.filter(item=>item.kind==='critical').length;
    const normalCount=own.filter(item=>item.kind==='normal').length;
    if(!criticalCount||!normalCount)return '';
    const enemyCritical=unresolvedFightSuccesses(fight,otherFightRole(role)).some(item=>item.kind==='critical');
    const canBlockCritical=actions.blocks.some(item=>item.blocker.kind==='critical'&&item.target.kind==='critical');
    if(success.kind==='normal'){
      return enemyCritical&&canBlockCritical
        ?'Keeps your crit for a possible later Block, if you act again.'
        :'Keeps your crit for later in this fight.';
    }
    const normalStrike=actions.strikes.find(item=>item.success.kind==='normal');
    const moreDamage=normalStrike&&damage>normalStrike.damage;
    if(criticalCount>1)return moreDamage?'More damage now; another crit remains.':'Another crit remains for later.';
    if(enemyCritical&&canBlockCritical)return moreDamage
      ?'More damage now, but spends your critical Block option.'
      :'Spends your critical Block option.';
    return moreDamage?'More damage now; spends your crit.':'Spends your crit now.';
  }
  // Explain an unavailable Block only when Brutal is actually what rules it out.
  // If the enemy has only critical successes, a normal Block is illegal anyway.
  function experimentalFightBlockUnavailableHtml(fight,role,actions){
    if(actions.blocks.length)return '';
    const own=unresolvedFightSuccesses(fight,role);
    const opponentRole=otherFightRole(role);
    const enemy=unresolvedFightSuccesses(fight,opponentRole);
    const opponent=fight[opponentRole];
    // Explain every absent Block option without implying that a rules-legal
    // Block with no remaining enemy success is prohibited on the tabletop.
    if(!own.length)return '';
    let reason='';
    if(!enemy.length){
      reason='No unresolved enemy successes remain to cancel. The Guide only offers a Block when there is a success to cancel; tabletop rules also allow a Block with none remaining.';
    }else if(own.some(success=>success.kind==='critical')){
      // A critical success can Block either kind of enemy success,
      // even against Brutal. A missing option here would be a bug.
      return '';
    }else if(weaponHasRule(opponent.profile,'brutal')){
      const weapon=escapeHtml(opponent.profile.name||'enemy weapon');
      reason=`<strong>Brutal (${weapon}):</strong> Only critical successes can Block this enemy's attacks. You have no critical successes remaining.`;
    }else if(enemy.every(success=>success.kind==='critical')){
      reason='The enemy has only critical successes. You need a critical success to Block one.';
    }else return '';
    return `<section class="experimental-fight-block-unavailable" role="note" aria-labelledby="fightBlockUnavailableHeading">
      <span class="experimental-fight-block-unavailable-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><defs><clipPath id="experimentalFightBlockShieldClip"><path d="M12 2 20 5.5V12c0 4.8-3.2 8.2-8 10-4.8-1.8-8-5.2-8-10V5.5L12 2Z" fill="white" stroke="none"/></clipPath></defs><path d="m5 19 14-14" clip-path="url(#experimentalFightBlockShieldClip)"/><path d="M12 2 20 5.5V12c0 4.8-3.2 8.2-8 10-4.8-1.8-8-5.2-8-10V5.5L12 2Z"/></svg></span>
      <div><h5 id="fightBlockUnavailableHeading">BLOCK UNAVAILABLE</h5><p>${reason}</p></div>
    </section>`;
  }
  function experimentalActionFirstFightHtml(fight,role,participant,actions,capacity){
    const enemy=fight[otherFightRole(role)];
    const help=isPvpMode()
      ?'Starting with the attacker, players alternate resolving one success as a Strike or Block.'
      :'You and the NPO alternate resolving one success. You choose for your operative. The Guide automatically resolves the NPO’s response.';
    const duelPreview=!isPvpMode();
    const strikeGlyph=`<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M21.2 2.8 18.9 10l-7.2 7.2-4-4 7.2-7.2 6.3-3.2Z"/><path d="m5.9 11.7 6.4 6.4-1.5 1.5-6.4-6.4z"/><path d="m8.1 17.1-4.4 4.4-1.5-1.5 4.4-4.4z"/></svg>`;
    const blockGlyph=`<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M12 2 21 5.5V12c0 5.5-3.7 9.2-9 11-5.3-1.8-9-5.5-9-11V5.5L12 2Z"/><path d="M12 5.5 6.3 7.7V12c0 3.5 2 6 5.7 7.6V5.5Z" fill="#092319"/></svg>`;
    const strikes=actions.strikes.map(({success,damage})=>{
      const advice=experimentalFightStrikeAdvice(fight,role,success,damage,actions);
      return `<button type="button" class="experimental-fight-option" data-exp-fight-choice="strike" data-fight-strike="${escapeHtml(success.id)}" data-exp-fight-kind="${escapeHtml(success.kind)}" data-exp-fight-damage="${damage}" aria-pressed="false" aria-label="Strike with ${success.kind} success, deal ${damage} damage to ${escapeHtml(enemy.label)}${advice?`. ${advice}`:''}">
        ${duelPreview?'':`<span class="experimental-fight-option-icon" aria-hidden="true">${strikeGlyph}</span>`}
        <span class="experimental-fight-option-copy"><strong>${titleCaseRuleId(success.kind)} Success</strong><span>Deal ${damage} damage</span>${advice?`<small class="experimental-fight-strike-advice">${escapeHtml(advice)}</small>`:''}</span>
        <span class="experimental-fight-option-radio" aria-hidden="true"></span>
      </button>`;
    }).join('');
    const blocks=actions.blocks.map(({blocker,target})=>`<button type="button" class="experimental-fight-option" data-exp-fight-choice="block" data-fight-blocker="${escapeHtml(blocker.id)}" data-fight-block-target="${escapeHtml(target.id)}" data-exp-fight-kind="${escapeHtml(blocker.kind)}" data-exp-fight-target-kind="${escapeHtml(target.kind)}" aria-pressed="false" aria-label="Block ${target.kind} enemy success using ${blocker.kind} success${capacity>1?', Shield up to two successes':''}">
      ${duelPreview?'':`<span class="experimental-fight-option-icon" aria-hidden="true">${blockGlyph}</span>`}
      <span class="experimental-fight-option-copy"><strong>${titleCaseRuleId(blocker.kind)} Success</strong><span>${capacity>1?'Shield: choose up to 2 enemy successes':`Cancel 1 enemy ${titleCaseRuleId(target.kind)} Success`}</span></span>
      <span class="experimental-fight-option-radio" aria-hidden="true"></span>
    </button>`).join('');
    return `<div class="fight-sequence experimental-fight-sequence experimental-fight-choice-screen${duelPreview?' is-duel-layout':''}">
      <div class="fight-pools experimental-fight-pools">${experimentalFightPoolHtml(fight,'attacker')}${experimentalFightPoolHtml(fight,'defender')}${duelPreview?'<span class="experimental-fight-versus" aria-hidden="true"><span>VS</span></span>':''}</div>
      ${fightLastResolutionHtml(fight)}
      <section class="fight-turn experimental-fight-turn" aria-label="Acting now: ${escapeHtml(participant.label)}">
        <div class="experimental-fight-step">${duelPreview?'':'<span class="experimental-fight-step-number" aria-hidden="true">1</span>'}<h4>Choose your action</h4></div>
        ${duelPreview?'<div class="experimental-fight-choice-columns">':''}
        <section class="experimental-fight-choice-group" aria-labelledby="fightStrikeHeading">
          <h5 id="fightStrikeHeading">${duelPreview?`<span class="experimental-fight-heading-symbol" aria-hidden="true">${strikeGlyph}</span><span class="experimental-fight-heading-label"><strong>STRIKE</strong></span>`:'STRIKE <span>Deal damage</span>'}</h5>
          <div class="experimental-fight-option-list">${strikes}</div>
        </section>
        ${blocks?`<section class="experimental-fight-choice-group" aria-labelledby="fightBlockHeading">
          <h5 id="fightBlockHeading">${duelPreview?`<span class="experimental-fight-heading-symbol" aria-hidden="true">${blockGlyph}</span><span class="experimental-fight-heading-label"><strong>${capacity>1?'BLOCK · SHIELD':'BLOCK'}</strong></span>`:`${capacity>1?'BLOCK · SHIELD':'BLOCK'} <span>Cancel an enemy attack success</span>`}</h5>
          <div class="experimental-fight-option-list">${blocks}</div>
        </section>`:experimentalFightBlockUnavailableHtml(fight,role,actions)}
        ${duelPreview?'</div>':''}
        <div class="experimental-fight-step">${duelPreview?'':'<span class="experimental-fight-step-number" aria-hidden="true">2</span>'}<h4>Confirm your action</h4></div>
        <button type="button" class="btn primary experimental-fight-confirm" id="confirmExperimentalFightChoice" disabled>Resolve Selected Action</button>
      </section>
      <details class="experimental-fight-help"><summary>How Fight Resolution works</summary><p>${help}</p></details>
    </div>`;
  }
  function bindExperimentalActionFirstFight(fight,role,capacity){
    const choices=Array.from(modal.querySelectorAll('[data-exp-fight-choice]'));
    const confirm=$('#confirmExperimentalFightChoice');
    let selected=null;
    choices.forEach(button=>button.onclick=()=>{
      selected=button;
      choices.forEach(choice=>{
        const chosen=choice===button;
        choice.classList.toggle('is-selected',chosen);
        choice.setAttribute('aria-pressed',String(chosen));
      });
      confirm.disabled=false;
    });
    confirm.onclick=()=>{
      if(!selected||confirm.disabled)return;
      if(selected.dataset.expFightChoice==='strike'){
        if(commitFightStrike(fight,role,selected.dataset.fightStrike))renderFightResolution();
      }else if(capacity>1){
        showFightBlockSelection(fight,role,selected.dataset.fightBlocker,selected.dataset.fightBlockTarget);
      }else if(commitFightBlock(fight,role,selected.dataset.fightBlocker,[selected.dataset.fightBlockTarget])){
        renderFightResolution();
      }
    };
  }
  function renderFightResolution(){
    const fight=state.fightState;if(!fight||fight.pendingStage3)return;if(fight.completed){finishFight(fight);return;}
    if(!unresolvedFightSuccesses(fight,fight.turn).length){
      const other=otherFightRole(fight.turn);
      if(unresolvedFightSuccesses(fight,other).length)fight.turn=other;else fight.completed=true;
      save();renderFightResolution();return;
    }
    const role=fight.turn,participant=fight[role],human=participant.side==='player'||isPvpMode();
    const automaticStrikes=equivalentRemainingFightStrikes(fight,role);
    if(human&&automaticStrikes){commitFightStrike(fight,role,automaticStrikes[0].id,{automatic:true});renderFightResolution();return;}
    if(!human){const choice=soloNpoFightDecision(fight,role);if(choice.type==='block')commitFightBlock(fight,role,choice.successId,choice.targetSuccessIds);else commitFightStrike(fight,role,choice.successId);renderFightResolution();return;}
    const actions=semanticFightActions(fight,role);
    const capacity=Math.max(1,Number(fight.blockCapacity?.[role]||1));
    if(document.documentElement.dataset.ui==='tomb'){
      showModal('Fight Resolution',experimentalActionFirstFightHtml(fight,role,participant,actions,capacity));
      const exchangeHistory=modal.querySelector('.fight-exchange-history');
      if(exchangeHistory){
        if(!isPvpMode())exchangeHistory.scrollLeft=exchangeHistory.scrollWidth-exchangeHistory.clientWidth;
        else exchangeHistory.scrollTop=exchangeHistory.scrollHeight;
      }
      scaleFightPortraits();
      bindExperimentalActionFirstFight(fight,role,capacity);
      return;
    }
    const strikes=actions.strikes.map(({success,damage})=>`<button class="btn secondary fight-action" data-fight-strike="${escapeHtml(success.id)}" aria-label="Strike with ${success.kind} success, deal ${damage} damage"><strong>${titleCaseRuleId(success.kind)} Success</strong><span>Deal ${damage} damage</span></button>`).join('');
    const blocks=actions.blocks.map(({blocker,target})=>`<button class="btn secondary fight-action" data-fight-blocker="${escapeHtml(blocker.id)}" data-fight-block-target="${escapeHtml(target.id)}" aria-label="Block enemy ${target.kind} success using ${blocker.kind} success"><strong>${titleCaseRuleId(blocker.kind)} Success</strong><span>${capacity>1?'Block up to 2 legal enemy successes':`Block 1 enemy ${titleCaseRuleId(target.kind)}`}</span></button>`).join('');
    const intro=isPvpMode()?'Starting with the attacker, players alternate resolving one success as a Strike or Block.':'You and the NPO alternate resolving one success. You choose for your operative. The Guide automatically resolves the NPO’s response.';
    showModal('Fight Resolution',document.documentElement.dataset.ui==='tomb'?experimentalFightResolutionHtml(fight,role,participant,strikes,blocks,capacity):`<div class="fight-sequence"><p>${intro}</p><div class="fight-pools">${fightPoolHtml(fight,'attacker')}${fightPoolHtml(fight,'defender')}</div>${fightLastResolutionHtml(fight)}<section class="fight-turn" aria-label="Acting now: ${escapeHtml(participant.label)}"><h3 class="fight-turn-heading">${escapeHtml(participant.label)}'s Turn</h3><p>Choose how ${escapeHtml(participant.label)} uses one of its unresolved successes.</p>${capacity>1?'<p><strong>Shield:</strong> this Block can block up to two unresolved successes.</p>':''}<section class="fight-action-group" aria-labelledby="fightStrikeHeading"><h4 id="fightStrikeHeading">STRIKE</h4><div class="fight-actions">${strikes}</div></section>${blocks?`<section class="fight-action-group" aria-labelledby="fightBlockHeading"><h4 id="fightBlockHeading">${capacity>1?'BLOCK · SHIELD':'BLOCK'}</h4><div class="fight-actions">${blocks}</div></section>`:''}</section><p class="muted">Choose one success to resolve. Damage and Blocks commit immediately.</p></div>`);
    $$('[data-fight-strike]',modal).forEach(button=>button.onclick=()=>{commitFightStrike(fight,role,button.dataset.fightStrike);renderFightResolution();});
    $$('[data-fight-blocker]',modal).forEach(button=>button.onclick=()=>{if(capacity>1)showFightBlockSelection(fight,role,button.dataset.fightBlocker,button.dataset.fightBlockTarget);else{commitFightBlock(fight,role,button.dataset.fightBlocker,[button.dataset.fightBlockTarget]);renderFightResolution();}});
  }
  async function rollFightParticipant(fight,role){
    const participant=fight[role];if(participant.attackDiceComplete)return;
    if(participant.attackDice?.length){
      const rerolled=weaponRuleRerollsComplete(participant.attackDice,participant.profile)
        ? participant.attackDice
        : await applyWeaponRuleRerolls(participant.attackDice,participant.profile,{attackerSide:participant.side,container:modalBody,rollerLabel:participant.label,requestKeyBase:`fight:${fight.id}:${role}`,onCheckpoint:dice=>{participant.attackDice=dice.map(item=>({...item}));save();}});
      participant.attackDice=applyAttackSuccessConversions(rerolled,participant.profile);
    }else participant.attackDice=await requestAttackDiceForProfile(participant.profile,{rollerLabel:participant.label,requestKeyBase:`fight:${fight.id}:${role}`,attackerSide:participant.side,container:modalBody,onInitialRoll:dice=>{participant.attackDice=dice.map(item=>({...item}));participant.attackDiceComplete=false;save();}});
    participant.attackDice=participant.attackDice.map(item=>({...item}));participant.attackDiceComplete=true;fight.successes[role]=fightSuccessesFromDice(fight.id,role,participant.attackDice);
    const target=fight[otherFightRole(role)];const stun=applyStunForAttack({profile:participant.profile,attackDice:participant.attackDice,sourceAttackId:`${fight.id}:${role}`,targetId:target.id,targetName:target.label,targetSide:target.side});if(stun.message)fight.messages=[...(fight.messages||[]),stun.message];save();
  }
  async function startSharedFight({id,attacker,defender,onComplete,attackerWithinTwo=false}){
    activeFightContinuation=onComplete;let fight=state.fightState?.id===id?state.fightState:null;
    if(!fight){fight={version:1,id,attacker:{...attacker},defender:{...defender},attackerWithinTwo:Boolean(attackerWithinTwo),successes:{attacker:[],defender:[]},turn:'attacker',resolutionIndex:0,history:[],ruleTriggers:{},blockCapacity:{attacker:shieldBlockCapacity(attacker),defender:shieldBlockCapacity(defender)},completed:false,resultCommitted:false};state.fightState=fight;save();}
    for(const role of ['attacker','defender']){
      const participant=fight[role],current=participant.side==='player'?playerCurrentWounds(participant.id):state.roster.find(item=>item.id===participant.id)?.wounds;
      if(Number.isFinite(current)&&fight.history.length===0)participant.wounds=current;
    }
    const restored=fightDicePoolsComplete(fight);
    try{await rollFightParticipant(fight,'attacker');await rollFightParticipant(fight,'defender');acknowledgeCurrentDiceRequest();renderFightRoll(fight,{animate:!isPvpMode()&&!restored});}catch(error){console.error('[Fight] Dice request failed. The Fight remains resumable.',error);}
  }

  function fightParticipantState({side,id,label,profile,wounds,maxWounds}){
    return {side,id,label,profile:{...profile},initialWounds:Number(wounds),wounds:Number(wounds),maxWounds:Number(maxWounds)};
  }
  function choosePlayerRetaliationWeapon(operativeId,onSelected,onCancel){
    const weapons=playerAttackWeapons(operativeId,'melee');
    if(!weapons.length){showToast(`${playerName(operativeId)} has no melee weapon available to retaliate.`);onCancel();return;}
    if(weapons.length===1){onSelected(playerWeaponProfile(weapons[0],{operativeId,attackType:'melee',weaponIndex:0}));return;}
    showModal('Select Retaliation Weapon',`<p>${escapeHtml(playerName(operativeId))} must select a melee weapon for this Fight.</p><div class="field"><label for="retaliationWeapon">Melee weapon</label><select id="retaliationWeapon"><option value="">Select a weapon…</option>${weapons.map((weapon,index)=>`<option value="${index}">${escapeHtml(weapon.name)}</option>`).join('')}</select></div><div class="wizard-actions"><button class="btn ghost" id="cancelRetaliationWeapon">Back</button><button class="btn primary" id="confirmRetaliationWeapon" disabled>Roll Fight Dice</button></div>`);
    const select=$('#retaliationWeapon'),confirm=$('#confirmRetaliationWeapon');select.onchange=()=>{confirm.disabled=select.value==='';};
    $('#cancelRetaliationWeapon').onclick=onCancel;confirm.onclick=()=>{const index=Number(select.value);onSelected(playerWeaponProfile(weapons[index],{operativeId,attackType:'melee',weaponIndex:index}));};
  }

  function aggressiveDefenseFields(npo,attackType,measured=null){
    return attackType==='shoot'&&npo?.type==='Canoptek Macrocyte Warrior'&&measured===null
      ? '<label class="check-row compact-check"><input type="checkbox" id="attackerWithinTwo"><span><strong>Attacker is within 2&quot; of this Macrocyte</strong><small>Required only if this attack incapacitates the Macrocyte.</small></span></label>'
      : '';
  }

  function aggressiveDefenseDamage(rollResult){
    const result=Math.max(1,Math.min(3,Math.round(Number(rollResult)||1)));
    return result>=2?result:0;
  }

  function aggressiveDefenseDamageValue(combat){
    return Math.max(0,Number(combat?.aggressiveDefenseDamage??combat?.aggressiveDefenceDamage)||0);
  }

  function aggressiveDefenseOutcome(roll,attackerName=''){
    const displayDamage=aggressiveDefenseDamage(roll);
    const name=String(attackerName||'').trim();
    const subject=name?escapeHtml(name):'The attacking operative';
    const heading=displayDamage>0?'RETALIATION':'NO RETALIATORY DAMAGE';
    const consequence=displayDamage>0?`${subject} suffers ${displayDamage} retaliatory damage.`:`${subject} suffers no damage.`;
    const announcement=displayDamage>0
      ? `D3 Roll ${roll}. Aggressive Defence retaliation. ${name||'The attacking operative'} suffers ${displayDamage} damage.`
      : `D3 Roll ${roll}. No retaliatory damage. ${name||'The attacking operative'} suffers no damage.`;
    const outcomeClass=displayDamage>0?'retaliation':'no-retaliation';
    return {html:`<strong>D3 ROLL: ${roll}</strong><small class="${outcomeClass}">${heading}</small><p>${consequence}</p>`,announcement};
  }

  // Shared Solo Tomb result preview. Damage is still committed once on Continue.
  function experimentalAggressiveDefenseOutcome(roll,operativeId,attackerName='',beforeWounds=0,alreadyApplied=false){
    const damage=aggressiveDefenseDamage(roll);
    const name=String(attackerName||'').trim()||'The attacking operative';
    const before=Math.max(0,Number(beforeWounds)||0);
    const after=alreadyApplied?before:Math.max(0,before-damage);
    const eliminated=after===0;
    const portrait=fightParticipantPortrait({side:'player',id:operativeId},'aggressive-defence');
    const consequence=alreadyApplied?'Retaliatory damage already applied':damage>0?`Took ${damage} retaliatory damage`:'No retaliatory damage';
    const announcement=`D3 Roll ${roll}. ${name}. ${consequence}. Wounds ${before} to ${after}.${eliminated?' Eliminated.':''}`;
    return {html:`<strong>D3 ROLL: ${roll}</strong><div class="aggressive-defense-operative${eliminated?' eliminated':''}">${portrait?`<span class="aggressive-defense-operative-portrait">${portrait}</span>`:''}<div class="aggressive-defense-operative-details"><strong class="aggressive-defense-operative-name">${escapeHtml(name)}</strong><span class="aggressive-defense-damage ${damage>0?'retaliation':'no-retaliation'}">${escapeHtml(consequence)}</span><span class="aggressive-defense-wounds">Wounds <strong>${before} → ${after}</strong></span>${eliminated?'<strong class="fight-eliminated">ELIMINATED</strong>':''}</div></div>`,announcement};
  }
  function aggressiveDefenseRollHtml(){
    return `<section class="combat-stage" id="aggressiveDefenseRoll" aria-label="Aggressive Defence roll">
      <small>AGGRESSIVE DEFENSE CONSTRUCT</small>
      <p>The destroyed Macrocyte retaliates.</p>
      <div class="dice-row animated-roll" id="aggressiveDefenseDie">${rollingDieHtml()}</div>
    </section>`;
  }

  function combatAbilityReminder(combat){
    if(combat.dimensionalBanishmentTriggered){
      const dice=combat.dimensionalBanishmentDice||[];
      const total=combat.dimensionalBanishmentRoll;
      const remaining=combat.dimensionalBanishmentRemainingWounds;
      const target=escapeHtml(combat.defenderName||combat.targetName||'The target');
      const rolling=!combat.dimensionalBanishmentAnimationShown&&dice.length===2;
      const diceHtml=dice.length===2
        ? `<div class="dice-row ${rolling?'animated-roll':'settled'}" data-dimensional-banishment-dice>${dice.map((value,index)=>rolling?rollingDieHtml():dieHtml({value,ariaLabel:`Dimensional Banishment die ${index+1}: ${value}`})).join('')}</div>`
        : '';
      const rollText=dice.length===2?`Rolled ${dice[0]} + ${dice[1]} = ${total}.`:`Recorded Dimensional Banishment total: ${total}`;
      const comparison=combat.dimensionalBanishmentIncapacitated
        ? `${total} is greater than the target’s ${remaining} remaining wounds.`
        : `${total} is not greater than the target’s ${remaining} remaining wounds.`;
      const outcome=combat.dimensionalBanishmentIncapacitated?`${target} is incapacitated.`:`${target} survives with ${remaining} wounds.`;
      return `<section class="combat-stage dimensional-banishment-result" aria-label="Dimensional Banishment result"><small>DIMENSIONAL BANISHMENT</small>${diceHtml}<div data-dimensional-banishment-result ${rolling?'hidden':''} aria-live="polite"><p>${rollText}</p><p aria-label="Dimensional Banishment total: ${total}">${comparison}</p><strong>${outcome}</strong></div>${rolling?'<p data-dimensional-banishment-rolling>Rolling 2D6...</p>':''}</section>`;
    }
    if(combat.aggressiveDefenseAnimating)return aggressiveDefenseRollHtml();
    const aggressiveDamage=aggressiveDefenseDamageValue(combat);
    if(Number.isInteger(combat.aggressiveDefenseRoll)||aggressiveDamage>0){
      const outcome=aggressiveDefenseOutcome(combat.aggressiveDefenseRoll,combat.attackerName);
      return `<section class="combat-stage aggressive-defense-result" aria-label="Aggressive Defence result">
        <small>AGGRESSIVE DEFENSE CONSTRUCT</small>
        ${outcome.html}
      </section>`;
    }
    return '';
  }

  function cancelPendingPlayerCombat(stage,attackType,onCancel){
    reconPlayerScanAttempt=null;reconCombatMeasurement=null;
    stage[`${attackType}CombatDraft`]=null;
    state.combatState=null;
    save();
    onCancel();
  }

  function playerActionTransactionIdentity(stage,attackType){
    const activation=activePlayerActivation(),pending=activation?.pendingAction;
    if(stage?.sequential&&activation&&pending){
      return {activationId:activation.activationId,actionId:`${stage.humanActionId||attackType}:${pending.actionSequence}`};
    }
    return {activationId:`${state.turningPoint}:${state.activationNumber}`,actionId:attackType};
  }

  function experimentalPlayerAttackTargetRail(targets,stage,preferredTargetId,targetSideLabel){
    const selectedId=targets.some(npo=>npo.id===preferredTargetId)?preferredTargetId:'';
    const items=targets.map((npo,index)=>{
      const selected=npo.id===selectedId;
      const current=projectedNpoWounds(npo.id,stage);
      const maximum=npo.maxWounds;
      const name=npoName(npo), numbered=name.match(/^(.*) (\d+)$/);
      return `<button type="button" class="experimental-roster-item player-combat-target-item${selected?' selected':''}" role="radio" aria-checked="${selected}" tabindex="${selected||(!selectedId&&index===0)?'0':'-1'}" data-player-combat-target="${escapeHtml(npo.id)}" aria-label="${escapeHtml(`${npoName(npo)}, ${current} of ${maximum} wounds, save ${npo.save}+`)}">
        <span class="experimental-roster-image">${experimentalNecronPortraitMarkup(npo,`playerCombatTargetPortrait-${index}`,'experimental-roster-tinted-svg')}</span>
        <span class="experimental-roster-name" title="${escapeHtml(npoName(npo))}">${escapeHtml((numbered?numbered[1]:name).replace(/^Canoptek /,''))}</span>
        ${numbered?`<span class="player-combat-target-number">#${escapeHtml(numbered[2])}</span>`:''}
        <span class="player-combat-target-wounds">${escapeHtml(String(current))}/${escapeHtml(String(maximum))} wounds</span>
      </button>`;
    }).join('');
    return `<div class="field player-combat-target-field"><p id="playerCombatTargetLabel" class="player-combat-target-label">Target ${escapeHtml(targetSideLabel)}</p><div class="experimental-roster-rail-shell player-combat-target-shell"><div class="experimental-roster-rail player-combat-target-rail" role="radiogroup" aria-labelledby="playerCombatTargetLabel">${items}</div></div><input type="hidden" id="combatTarget" value="${escapeHtml(selectedId)}"></div>`;
  }
  // Never coerce an unselected weapon (the empty option) to profile index zero.
  function selectedPlayerWeaponIndex(rawValue,weapons){
    if(typeof rawValue!=='string'||!/^(0|[1-9]\d*)$/.test(rawValue))return -1;
    const index=Number(rawValue);
    return Number.isSafeInteger(index)&&index<weapons.length?index:-1;
  }

  function showPendingPlayerAttackWizard(stage,attackType,onResolved,onCancel,preferredTargetId=''){
    const targetSideLabel=isPvpMode()?'Necron':'NPO';
    const targets=sortedNposForDisplay(activeNpos().filter(n=>projectedNpoWounds(n.id,stage)>0));
    if(!targets.length){
      showToast(`No active ${targetSideLabel} is available as a target.`);
      if(stage.sequential)onCancel();
      else showPlayerActivation(normalizeImpossiblePlayerCombat(stage));
      return;
    }

    const attackLabel=attackType==='shoot'?'Shooting':'Melee';
    const weapons=playerAttackWeapons(stage.playerOperativeId,attackType);
    if(!weapons.length){
      showToast(`${playerName(stage.playerOperativeId)} has no ${attackType==='shoot'?'ranged':'melee'} weapon in its roster profile.`);
      if(stage.sequential)onCancel();
      else showPlayerActivation(stage);
      return;
    }

    const draft=stage[`${attackType}CombatDraft`];
    if(draft){
      showPlayerCombatResolution(stage,attackType,draft.targetId,draft.weaponIndex,onResolved,onCancel,draft.rolling
        ? {animate:false,committedAttackDice:draft.attackDice,committedDefenseDice:draft.saveDice}
        : {result:draft,animate:false});
      return;
    }

    // A player may have moved since the last NPO scan. Refresh once for this
    // attack, after movement and before the target/weapon is chosen.
    const requiresRangeScan=reconTrackingEnabled()&&state.phase==='firefight'&&attackType==='shoot';
    if(requiresRangeScan){
      const token=state,key=reconPlayerActionKey(stage,attackType),id=stage.playerOperativeId;
      if(reconPlayerScanAttempt?.token!==token||reconPlayerScanAttempt.key!==key||reconPlayerScanAttempt.id!==id){
        reconPlayerScanAttempt={token,key,id};
        const valid=()=>state===token&&reconPlayerActionKey(stage,attackType)===key;
        const resume=(snapshot,_control,targeting)=>{if(!valid())return;setReconCombatMeasurement('player',id,snapshot,key,targeting);showPendingPlayerAttackWizard(stage,attackType,onResolved,onCancel,preferredTargetId);};
        try{if(showReconTracking(null,false,false,{id,valid,targeting:true,complete:resume,manual:()=>resume(null),closed:()=>resume(null)}))return;}catch(error){recordReconLaunchError(error);}
      }
    }

    const actorKey='p:'+stage.playerOperativeId;
    const measurement=reconCombatMeasurement;
    const targetScene=requiresRangeScan&&measurement?.token===state&&measurement.key===reconActivationKey()&&measurement.actionKey===reconPlayerActionKey(stage,attackType)&&measurement.id===stage.playerOperativeId?measurement.targeting:null;
    const useTargetMap=Boolean(targetScene?.frame&&targetScene.positions?.[actorKey]&&targetScene.models?.some(m=>m.key===actorKey&&Number.isFinite(m.base)&&m.base>0)&&targets.every(n=>targetScene.positions['n:'+n.id])&&window.TombWorldReconTracking?.renderTargetMap);
    const mapTargets=useTargetMap?targets.map((n,index)=>({key:'n:'+n.id,id:n.id,name:npoName(n),number:index+1})):[];
    let targetAssessments={},rangeCheckKey=null,selectedAssessment=null;
    const fallbackRangeCheck=requiresRangeScan&&!useTargetMap;
    let fallbackRange=null;
    const mapControl=useTargetMap?`<div class="field rt-targeting-field"><label for="combatTarget">Target NPO</label><p class="rt-targeting-hint" id="reconTargetHint" aria-live="polite"></p><div class="recon-frame rt-targeting-map" id="reconTargetMap"></div><select id="combatTarget"><option value="">Tap a highlighted miniature...</option>${mapTargets.map(t=>`<option value="${escapeHtml(t.id)}"${t.id===preferredTargetId?' selected':''}>${escapeHtml(t.number+'. '+t.name)}</option>`).join('')}</select><label class="check-row compact-check" id="reconTargetVerify" hidden><input type="checkbox" id="reconTargetVerified"><span><strong id="reconTargetVerifyText">Confirm the target is in range and visible.</strong></span></label></div>`:'';
    const singleTarget=targets.length===1?targets[0]:null;
    const useExperimentalTargetRail=document.documentElement.dataset.ui==='tomb'&&!singleTarget;
    const targetControl=useTargetMap?mapControl:useExperimentalTargetRail
      ? experimentalPlayerAttackTargetRail(targets,stage,preferredTargetId,targetSideLabel)
      : singleTarget
      ? `<div class="field"><label>Target ${targetSideLabel}</label><div class="readonly-select">${escapeHtml(npoName(singleTarget))} · Wounds ${projectedNpoWounds(singleTarget.id,stage)}/${singleTarget.maxWounds} · Save ${singleTarget.save}+</div><input type="hidden" id="combatTarget" value="${singleTarget.id}"></div>`
      : `<div class="field"><label for="combatTarget">Target ${targetSideLabel}</label><select id="combatTarget"><option value="">Select a target ${targetSideLabel}...</option>${targets.map(n=>`<option value="${n.id}"${n.id===preferredTargetId?' selected':''}>${escapeHtml(npoName(n))} · Wounds ${projectedNpoWounds(n.id,stage)}/${n.maxWounds} · Save ${n.save}+</option>`).join('')}</select></div>`;
    const weaponFieldClass='field weapon-field';
    const weaponControl=weapons.length===1
      ? `<div class="${weaponFieldClass}"><label>Weapon</label><div class="readonly-select">${escapeHtml(weapons[0].name)}</div><input type="hidden" id="playerWeaponSelect" value="0"></div>`
      : `<div class="${weaponFieldClass}"><label>Weapon</label><select id="playerWeaponSelect"><option value="">Select a weapon...</option>${weapons.map((weapon,index)=>`<option value="${index}">${escapeHtml(weapon.name)}</option>`).join('')}</select></div>`;
    const selectionControls=useTargetMap?`${weaponControl}${targetControl}`:`${targetControl}${weaponControl}`;
    const ammunitionAvailable=attackType==='shoot'&&isDeathwatchPlayerTeam()&&!deathwatchAmmoTransaction().used;
    const ammunitionControl=ammunitionAvailable
      ? `<div class="field deathwatch-ammunition-field"><label for="deathwatchAmmo">Special Issue Ammunition (once per turning point)</label><select id="deathwatchAmmo"><option value="">No special ammunition</option>${DEATHWATCH_SPECIAL_AMMO.map(rule=>`<option value="${escapeHtml(rule)}"${stage.deathwatchAmmoRule===rule?' selected':''}>${escapeHtml(rule)}</option>`).join('')}</select><div class="readonly-select" id="deathwatchAmmoUnavailable" hidden>No special ammunition</div></div>`
      : '';
    const showAmmoGuidance=ammunitionAvailable&&document.documentElement.dataset.ui==='tomb';
    const secondShoot=attackType==='shoot'&&isDeathwatchPlayerTeam()&&playerActionUses(activePlayerActivation(),'shoot')>0;
    const secondShootHint=secondShoot?'<p class="muted">Veteran Astartes: a second Shoot may cost an additional AP depending on both selected weapons.</p>':'';
    const meleeWeaponSummarySizers=attackType==='melee'
      ? weapons.map(weapon=>`<div class="melee-weapon-summary-sizer" aria-hidden="true">${weapon.attacks} dice · ${weapon.hit}+ · ${escapeHtml(weapon.damage)}</div>`).join('')
      : '';
    const priorShoot=pendingAttackResults(stage,'shoot').find(item=>Number(item.after)<=0);
    const priorElimination=attackType==='melee'&&priorShoot
      ? `<section class="compact-elimination-notice"><strong>☠ ${escapeHtml(priorShoot.targetName)} was eliminated by the Shoot attack.</strong><span>Choose another melee target, or Cancel to revise the activation.</span></section>`
      : '';

    const darkDistance=attackType==='shoot'&&tombWorldEventActive('dark-of-the-tomb')
      ? '<label class="check-row compact-check"><input type="checkbox" id="darkOfTombDistance"><span><strong>Target is more than 8 inches away</strong><small>Required for Dark of the Tomb because the Guide cannot measure tabletop distance.</small></span></label>'
      : '';
    showModal(`Resolve ${attackLabel} Attack`,`
      ${priorElimination}
      <p ${useExperimentalTargetRail?'tabindex="-1" data-dialog-focus':''}>Select the target and attack profile before rolling.</p>
      ${selectionControls}
      ${fallbackRangeCheck?'<div id="reconFallbackRange" hidden><p class="muted" id="reconFallbackRangeError" hidden>Target is outside the selected weapon’s range.</p><label class="check-row compact-check" id="reconFallbackVerify" hidden><input type="checkbox" id="reconFallbackVerified"><span><strong>Confirm the target is within weapon range.</strong></span></label></div>':''}
      ${ammunitionControl}
      ${showAmmoGuidance?'<section class="deathwatch-ammo-benefit" id="deathwatchAmmoBenefit" aria-live="polite" aria-label="Selected special issue ammunition benefit" hidden></section>':''}
      ${secondShootHint}
      <p class="combat-ap-guidance" id="playerShootApGuidance" role="status" aria-live="polite" hidden></p>
      ${darkDistance?'<div id="darkDistanceField">'+darkDistance+'</div>':''}
      <div class="summary-box weapon-details${attackType==='melee'?' melee-weapon-summary melee-weapon-summary-pending':''}" id="playerWeaponSummary" aria-hidden="true"${attackType==='shoot'?' hidden':''}><div id="playerWeaponSummaryContent"></div>${meleeWeaponSummarySizers}</div>
      <div id="aggressiveDefenseFields"></div>
      <div class="wizard-actions"><button class="btn ghost" id="cancelPendingAttack">Cancel</button><button class="btn primary" id="openCombatResolution" disabled>Continue</button></div>`);

    const targetSelect=$('#combatTarget');
    const weaponSelect=$('#playerWeaponSelect');
    const renderChoices=()=>{
      let target=activeNpos().find(n=>n.id===targetSelect.value&&projectedNpoWounds(n.id,stage)>0);
      const weaponIndex=selectedPlayerWeaponIndex(weaponSelect.value,weapons);
      const weapon=weaponIndex<0?null:weapons[weaponIndex];
      const weaponSummary=$('#playerWeaponSummary');
      const ammunition=$('#deathwatchAmmo');
      if(ammunition){
        for(const option of ammunition.options)if(option.value)option.disabled=!deathwatchAmmoLegal(weapon,option.value);
        if(ammunition.value&&!deathwatchAmmoLegal(weapon,ammunition.value))ammunition.value='';
        const noAmmoChoices=Boolean(weapon)&&![...ammunition.options].some(option=>option.value&&!option.disabled);
        ammunition.hidden=noAmmoChoices;
        $('#deathwatchAmmoUnavailable').hidden=!noAmmoChoices;
        stage.deathwatchAmmoRule=ammunition.value;
        const benefit=$('#deathwatchAmmoBenefit');
        if(benefit){
          const html=ammunition.value?deathwatchAmmoBenefitHtml(ammunition.value,weapon):'';
          benefit.innerHTML=html;
          benefit.hidden=!html;
        }
      }
      const profile=weapon?playerWeaponProfile(weapon,{operativeId:stage.playerOperativeId,attackType,weaponIndex,stage}):null;
      if(useTargetMap){
        const range=weapon?(weaponRuleValue(profile,'range')||Number(weapon.range)||Infinity):null;
        targetAssessments=Object.fromEntries(mapTargets.map(t=>[t.key,range===null?{status:'out',reason:'Choose weapon first',distance:null}:window.TombWorldReconTracking.targetingAssessment(targetScene,actorKey,t.key,range)]));
        for(const t of mapTargets){
          const option=[...targetSelect.options].find(o=>o.value===t.id),assessment=targetAssessments[t.key];
          option.disabled=range===null||assessment.status==='out';
          option.textContent=t.number+'. '+t.name+(assessment.distance!=null?' · '+assessment.distance.toFixed(1)+'″':'')+(assessment.status==='eligible'?'':' · '+assessment.reason);
        }
        if(target&&targetAssessments['n:'+target.id]?.status==='out'){targetSelect.value='';target=null;}
        selectedAssessment=target?targetAssessments['n:'+target.id]:null;
        const nextCheckKey=weaponIndex+':'+(target?.id||'');
        if(nextCheckKey!==rangeCheckKey){$('#reconTargetVerified').checked=false;rangeCheckKey=nextCheckKey;}
        $('#reconTargetVerify').hidden=selectedAssessment?.status!=='uncertain';
        $('#reconTargetVerifyText').textContent=selectedAssessment?.reason==='Verify visibility around terrain'?'Confirm the target is visible on the tabletop.':'Confirm the target is in range and visible on the tabletop.';
        $('#reconTargetHint').textContent=range===null?'Choose a weapon to display its range.':(Number.isFinite(range)?range+'″ from the edge of your operative’s base. ':'No maximum range. ')+(mapTargets.some(t=>targetAssessments[t.key].status!=='out')?'Tap a green or amber target. Red targets are unavailable.':'No targets within range.');
        window.TombWorldReconTracking.renderTargetMap($('#reconTargetMap'),targetScene,{actorKey,targets:mapTargets,range,selected:target?'n:'+target.id:null,assessments:targetAssessments,onSelect:key=>{targetSelect.value=key?key.slice(2):'';renderChoices();}});
      }
      if(fallbackRangeCheck){
        const range=weapon?(weaponRuleValue(profile,'range')||Number(weapon.range)||Infinity):null;
        const check=target&&Number.isFinite(range)?reconPlayerRange(stage,attackType,target.id,range):true;
        const nextCheckKey=weaponIndex+':'+(target?.id||'');
        if(nextCheckKey!==rangeCheckKey){$('#reconFallbackVerified').checked=false;rangeCheckKey=nextCheckKey;}
        $('#reconFallbackRange').hidden=check===true;
        $('#reconFallbackRangeError').hidden=check!==false;
        $('#reconFallbackVerify').hidden=check!==null;
        fallbackRange=check;
      }
      $('#playerWeaponSummaryContent').innerHTML=weapon
        ? `<div class="weapon-profile-stats">${weapon.attacks} dice · ${weapon.hit}+ · ${escapeHtml(weapon.damage)}</div>${weaponRulesHtml(profile,{semanticHeading:true})}`
        : '';
      if(attackType==='melee'){
        weaponSummary.classList.toggle('melee-weapon-summary-pending',!weapon);
      }else weaponSummary.hidden=!weapon;
      weaponSummary.setAttribute('aria-hidden',String(!weapon));
      const nearTwo=target?reconPlayerRange(stage,attackType,target.id,2):null;
      $('#aggressiveDefenseFields').innerHTML=aggressiveDefenseFields(target,attackType,nearTwo);
      const darkField=$('#darkDistanceField');
      if(darkDistance){const within=target?reconPlayerRange(stage,attackType,target.id,8):null;if(within!==null)darkField.replaceChildren();else if(!$('#darkOfTombDistance'))darkField.innerHTML=darkDistance;}
      if(npoDefinition(target?.type)?.id==='skorpekh-destroyer'&&target.order==='Conceal')$('#aggressiveDefenseFields').insertAdjacentHTML('beforeend','<p class="muted"><strong>Hulking:</strong> while Concealed, this Skorpekh cannot use Light terrain to prevent it from being selected as a target.</p>');
      const activation=activePlayerActivation();
      const extraAp=attackType==='shoot'&&weapon?deathwatchSecondShootExtraCost(activation,weapon.name):0;
      const requiredAp=1+extraAp;
      const remainingAp=Number(activation?.remainingAp)||0;
      const insufficientAp=Boolean(activation?.pendingAction&&weapon&&remainingAp<requiredAp);
      const apGuidance=$('#playerShootApGuidance');
      if(apGuidance){
        apGuidance.hidden=!insufficientAp;
        apGuidance.textContent=insufficientAp
          ? `This ${secondShoot?'second ':''}Shoot with ${weapon.name} requires ${requiredAp} AP; only ${remainingAp} AP ${remainingAp===1?'remains':'remain'}. Cancel and choose another action.`
          : '';
      }
      $('#openCombatResolution').disabled=!target||!weapon||insufficientAp;
      if(useTargetMap&&(selectedAssessment?.status==='out'||selectedAssessment?.status==='uncertain'&&!$('#reconTargetVerified').checked)||fallbackRangeCheck&&(fallbackRange===false||fallbackRange===null&&!$('#reconFallbackVerified').checked))$('#openCombatResolution').disabled=true;
    };
    targetSelect.addEventListener('change',renderChoices);
    if(useExperimentalTargetRail&&!useTargetMap){
      const buttons=$$('[data-player-combat-target]',modal);
      const selectTarget=id=>{
        if(!targets.some(npo=>npo.id===id))return;
        targetSelect.value=id;
        buttons.forEach(button=>{
          const selected=button.dataset.playerCombatTarget===id;
          button.classList.toggle('selected',selected);
          button.setAttribute('aria-checked',String(selected));
          button.tabIndex=selected?0:-1;
        });
        renderChoices();
      };
      buttons.forEach(button=>{
        button.onclick=()=>selectTarget(button.dataset.playerCombatTarget);
        button.onkeydown=event=>{
          if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
          event.preventDefault();
          const current=buttons.indexOf(button);
          const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:event.key==='ArrowLeft'?(current-1+buttons.length)%buttons.length:(current+1)%buttons.length;
          const nextButton=buttons[next];
          nextButton.focus();
          nextButton.scrollIntoView({block:'nearest',inline:'nearest'});
          selectTarget(nextButton.dataset.playerCombatTarget);
        };
      });
    }
    weaponSelect.addEventListener('change',renderChoices);
    $('#reconTargetVerified')?.addEventListener('change',renderChoices);
    $('#reconFallbackVerified')?.addEventListener('change',renderChoices);
    $('#deathwatchAmmo')?.addEventListener('change',renderChoices);
    $('#cancelPendingAttack').onclick=()=>cancelPendingPlayerCombat(stage,attackType,onCancel);
    $('#openCombatResolution').onclick=()=>{
      const target=activeNpos().find(n=>n.id===targetSelect.value&&projectedNpoWounds(n.id,stage)>0);
      const weaponIndex=selectedPlayerWeaponIndex(weaponSelect.value,weapons);
      const weapon=weaponIndex<0?null:weapons[weaponIndex];
      if(!weapon){
        renderChoices();
        showToast('Select a weapon before continuing.');
        if(weaponSelect.tagName==='SELECT')weaponSelect.focus();
        return;
      }
      if(!target){
        renderChoices();
        showToast('Select an available target before continuing.');
        return;
      }
      const profile=playerWeaponProfile(weapon,{operativeId:stage.playerOperativeId,attackType,weaponIndex,stage});
      if(fallbackRangeCheck){
        const range=weaponRuleValue(profile,'range')||Number(weapon.range)||Infinity;
        const within=Number.isFinite(range)?reconPlayerRange(stage,attackType,target.id,range):true;
        if(within===false||within===null&&!$('#reconFallbackVerified').checked){renderChoices();return;}
      }
      if(useTargetMap){
        const assessment=window.TombWorldReconTracking.targetingAssessment(targetScene,actorKey,'n:'+target.id,weaponRuleValue(profile,'range')||Number(weapon.range)||Infinity);
        if(assessment.status==='out'||assessment.status==='uncertain'&&!$('#reconTargetVerified').checked){renderChoices();return;}
      }
      const pending=activePlayerActivation()?.pendingAction;
      if(pending&&attackType==='shoot'){
        const required=1+deathwatchSecondShootExtraCost(activePlayerActivation(),weapon.name);
        if(activePlayerActivation().remainingAp<required){showToast('This second Shoot requires more AP with the selected weapon.');return;}
        pending.cost=required;stage.humanActionCost=required;save();
      }
      const measuredEight=reconPlayerRange(stage,attackType,target.id,8);
      const moreThanEight=attackType==='shoot'&&tombWorldEventActive('dark-of-the-tomb')&&(measuredEight===null?Boolean($('#darkOfTombDistance')?.checked):!measuredEight);
      const measuredTwo=reconPlayerRange(stage,attackType,target.id,2);
      const attackerWithinTwo=measuredTwo??Boolean($('#attackerWithinTwo')?.checked);
      const proceed=()=>{
        resumeCombatAfterWeaponRuleCheck({
          render:()=>showPlayerCombatResolution(stage,attackType,target.id,weaponIndex,onResolved,onCancel,{moreThanEight,attackerWithinTwo,deferRoll:true}),
          onMounted:mounted=>mounted.startRoll(),
          onRecovery:()=>showPendingPlayerAttackWizard(stage,attackType,onResolved,onCancel)
        });
      };
      const back=()=>showPendingPlayerAttackWizard(stage,attackType,onResolved,onCancel);
      const guardianProtocolCheck=async()=>{
        if(attackType!=='shoot'||npoDefinition(target.type)?.id!=='royal-warden'||!activeNpos().some(item=>npoDefinition(item.type)?.id==='lychguard'&&item.order==='Engage'))return false;
        const identity=playerActionTransactionIdentity(stage,attackType),decision=stage3Trigger(`guardian-protocol:${identity.activationId}:${identity.actionId}:${target.id}`,{activationId:identity.activationId,actionId:identity.actionId,targetId:target.id,withinControlRange:null});
        if(decision.withinControlRange===null){decision.withinControlRange=await askYesNoRuleQuestion('Guardian Protocol',STAGE3_RULE_TEXT.guardianRange);decision.status='complete';save();}
        const protectedTarget=decision.withinControlRange;
        if(!protectedTarget)return false;
        showModal('Guardian Protocol',`<p>${STAGE3_RULE_TEXT.guardianPrevented}</p><div class="wizard-actions"><button class="btn primary" id="returnToShootTarget">Select Another Target</button></div>`);
        $('#returnToShootTarget').onclick=back;return true;
      };
      const ruleId=weaponHasRule(profile,'blast')?'blast':weaponHasRule(profile,'torrent')?'torrent':null;
      const actionIdentity=playerActionTransactionIdentity(stage,attackType);
      const resolutionKey=`player:${actionIdentity.activationId}:${actionIdentity.actionId}:${stage.playerOperativeId}:${target.id}:${profile.weaponId}`;
      const selectSecondaryTargets=()=>{
        if(!ruleId){proceed();return;}
        const playerTargets=(state.playerRoster||[]).map(id=>({id,targetSide:'player',label:playerTargetLabel(id),ariaLabel:playerTargetAriaLabel(id),wounds:playerCurrentWounds(id),inPlay:state.playerOperativeStates?.[id]?.inPlay!==false}));
        const npoTargets=activeNpos().map(npo=>({id:npo.id,targetSide:'npo',label:npoName(npo),wounds:npo.wounds,inPlay:npo.battlefieldState==='deployed'}));
        showSecondaryTargetCheck({ruleId,distance:weaponRuleValue(profile,ruleId),attackerSide:'player',attackerId:stage.playerOperativeId,activationId:actionIdentity.activationId,actionId:actionIdentity.actionId,primaryTargetId:target.id,targets:ruleId==='blast'?[...playerTargets,...npoTargets]:npoTargets,weaponId:profile.weaponId,weaponName:profile.weaponName,profileKey:profile.profileId,profileName:profile.profileName,weaponRules:profile.rules,onContinue:proceed,onBack:back});return;
      };
      void guardianProtocolCheck().then(blocked=>{if(blocked)return;if(weaponHasRule(profile,'seek-light')&&target.order==='Conceal'){showSeekLightCheck({target,resolutionKey,onContinue:selectSecondaryTargets,onBack:back});return;}selectSecondaryTargets();});
    };
    renderChoices();
    const singleProfile=weapons.length===1?playerWeaponProfile(weapons[0],{operativeId:stage.playerOperativeId,attackType,weaponIndex:0,stage}):null;
    const requiresStage3TargetCheck=attackType==='shoot'&&(npoDefinition(singleTarget?.type)?.id==='royal-warden'&&activeNpos().some(item=>npoDefinition(item.type)?.id==='lychguard'&&item.order==='Engage')||npoDefinition(singleTarget?.type)?.id==='skorpekh-destroyer'&&singleTarget.order==='Conceal');
    const requiresTabletopCheck=requiresStage3TargetCheck||singleProfile&&['seek-light','blast','torrent'].some(ruleId=>weaponHasRule(singleProfile,ruleId));
    const rulesRequireSelection=attackType==='shoot'&&tombWeaponRulesAtSelection()&&Boolean(weaponRulesHtml(singleProfile));
    if(!useTargetMap&&!fallbackRangeCheck&&!isPvpMode()&&!(attackType==='shoot'&&isDeathwatchPlayerTeam())&&singleTarget&&weapons.length===1&&singleTarget.type!=='Canoptek Macrocyte Warrior'&&!darkDistance&&!requiresTabletopCheck&&!rulesRequireSelection)showPlayerCombatResolution(stage,attackType,singleTarget.id,0,onResolved,onCancel);
  }

  function showPlayerCombatResolution(stage,attackType,targetId,weaponIndex,onResolved,onCancel,{result=null,animate=true,moreThanEight=null,attackerWithinTwo:confirmedWithinTwo=null,deferRoll=false,committedAttackDice=null,committedDefenseDice=null}={}){
    let sequence=state.weaponRuleResolution;
    const legacyIdentity=normalizeLegacyPlayerMultiTargetIdentity(sequence,stage.playerOperativeId);
    sequence=legacyIdentity.sequence;
    if(legacyIdentity.status==='ambiguous'){
      showLegacyPlayerWeaponRecovery(()=>{
        const preferredTargetId=sequence.primaryTargetId;
        stage[`${attackType}CombatDraft`]=null;
        state.weaponRuleResolution=null;
        state.combatState={side:'player',stage};
        save();
        showPendingPlayerAttackWizard(stage,attackType,onResolved,onCancel,preferredTargetId);
      });
      return;
    }
    const targetSide=state.weaponRuleResolution?.orderedTargets?.find(item=>item.targetId===targetId)?.targetSide||'npo';
    const target=targetSide==='player'?livePlayerOperative(targetId):activeNpos().find(n=>n.id===targetId);
    const locked=sequence?.orderedTargetIds?.length>1?lockedMultiTargetProfile(sequence,stage.playerOperativeId):null;
    if(sequence?.orderedTargetIds?.length>1&&!locked){
      showMultiTargetProfileRecovery('player',()=>{state.weaponRuleResolution=null;state.combatState={side:'player',stage:{...stage,[`${attackType}CombatDraft`]:null}};save();if(stage.sequential)cancelCurrentHumanPlayerAction();else showPlayerActivation(stage);});
      return;
    }
    const weapons=playerAttackWeapons(stage.playerOperativeId,attackType);
    const weapon=locked?.weapon||weapons[weaponIndex];
    weaponIndex=locked?locked.weaponIndex:weaponIndex;
    if(!target&&state.weaponRuleResolution?.currentTargetId===targetId){
      console.error('[Combat] Multi-target Player attack target unavailable.',{targetId,sequence:state.weaponRuleResolution});
      const skipped={targetId,targetName:targetId,skipped:true,skipReason:'Target is no longer on the battlefield.'};
      state.weaponRuleResolution=advanceMultiTargetAttackSequence(state.weaponRuleResolution,targetId,skipped);
      save();
      if(state.weaponRuleResolution.currentTargetId){
        showPlayerCombatResolution(stage,attackType,state.weaponRuleResolution.currentTargetId,weaponIndex,onResolved,onCancel,{deferRoll:false});
      }else showMultiTargetAttackSummary(state.weaponRuleResolution,'player',()=>{state.weaponRuleResolution=null;save();resolvePendingPlayerAttacks(stage);});
      return;
    }
    if(!target||!weapon){showPendingPlayerAttackWizard(stage,attackType,onResolved,onCancel);return;}
    const attackLabel=attackType==='shoot'?'Shooting':'Melee';
    const profile=locked?.profile||playerWeaponProfile(weapon,{operativeId:stage.playerOperativeId,attackType,weaponIndex,stage});
    const targetName=targetSide==='player'?playerName(targetId):npoName(target);
    if(attackType==='melee'){
      const retaliationProfile=canonicalAttackProfile(npoAttackProfiles(target,'melee')[0]);
      if(!retaliationProfile?.dice){showToast(`${targetName} has no melee weapon available to retaliate.`);showPendingPlayerAttackWizard(stage,attackType,onResolved,onCancel);return;}
      const actionIdentity=playerActionTransactionIdentity(stage,attackType);
      const transactionId=`fight:${actionIdentity.activationId}:${actionIdentity.actionId}:player:${stage.playerOperativeId}:npo:${target.id}:${profile.weaponId}:${retaliationProfile.weaponId}`;
      const attackerWithinTwo=target.type==='Canoptek Macrocyte Warrior';
      const transaction=eventTransaction(transactionId,{definitionAnswers:{}});
      transaction.definitionAnswers.attackerWithinTwo=attackerWithinTwo;
      const attacker=fightParticipantState({side:'player',id:stage.playerOperativeId,label:playerName(stage.playerOperativeId),profile,wounds:playerCurrentWounds(stage.playerOperativeId),maxWounds:playerDefinition(stage.playerOperativeId)?.wounds});
      const defender=fightParticipantState({side:'npo',id:target.id,label:targetName,profile:retaliationProfile,wounds:target.wounds,maxWounds:target.maxWounds});
      void startSharedFight({id:transactionId,attacker,defender,onComplete:onResolved,attackerWithinTwo});
      return;
    }
    const measuredTwo=reconPlayerRange(stage,attackType,targetId,2,targetSide);
    const measuredEight=reconPlayerRange(stage,attackType,targetId,8,targetSide);
    // Subsequent Blast/Torrent attacks can have a different distance from
    // the attacker. Do not reuse the primary target's manual answer.
    if(reconTrackingEnabled()&&sequence?.primaryTargetId&&sequence.primaryTargetId!==targetId&&!result&&!committedAttackDice){
      const needTwo=targetSide==='npo'&&target.type==='Canoptek Macrocyte Warrior'&&measuredTwo===null&&confirmedWithinTwo===null;
      const needEight=tombWorldEventActive('dark-of-the-tomb')&&measuredEight===null&&moreThanEight===null;
      if(needTwo||needEight){
        showModal('Confirm Attack Distance',`<p>Recon could not measure ${escapeHtml(targetName)} reliably.</p><div class="checklist">${needTwo?'<label class="check-row"><input type="checkbox" id="secondaryWithinTwo"><span>Attacker is within 2 inches of the Macrocyte.</span></label>':''}${needEight?'<label class="check-row"><input type="checkbox" id="secondaryBeyondEight"><span>Target is more than 8 inches away.</span></label>':''}</div><div class="wizard-actions"><button class="btn ghost" data-close>Close Guide</button><button class="btn primary" id="confirmSecondaryDistance">Continue</button></div>`);
        $('#confirmSecondaryDistance').onclick=()=>showPlayerCombatResolution(stage,attackType,targetId,weaponIndex,onResolved,onCancel,{animate,moreThanEight:needEight?Boolean($('#secondaryBeyondEight')?.checked):moreThanEight,attackerWithinTwo:needTwo?Boolean($('#secondaryWithinTwo')?.checked):confirmedWithinTwo,deferRoll:false});
        return;
      }
    }
    const attackerWithinTwo=result?.attackerWithinTwo??measuredTwo??confirmedWithinTwo??Boolean($('#attackerWithinTwo')?.checked);
    const screen=showSharedCombatResolutionScreen({
      title:`Resolve ${attackLabel} Attack`,attackerName:playerName(stage.playerOperativeId),defenderName:targetName,
      attackerPortrait:fightParticipantPortrait({side:'player',id:stage.playerOperativeId},'attacker'),
      defenderPortrait:fightParticipantPortrait({side:targetSide,id:targetId},'defender'),
      attackType,weaponName:weapon.name,attackLabel:attackType==='shoot'?combatAttackLabel(profile):'',
      defenseLabel:`${Math.max(0,3-profile.ap)} dice · ${target.save}+`,
      cancelId:'cancelPendingAttack',continueId:'continuePendingAttack',
      rulesHtml:tombWeaponRulesAtSelection()?'':weaponRulesHtml(profile),
      progressHtml:multiTargetAttackProgress(sequence),
      detailsHtml:multiTargetAttackProgress(sequence)?'':weaponRuleSequenceProgress(sequence,targetName,`${targetSide==='player'?playerCurrentWounds(targetId):projectedNpoWounds(targetId,stage)}/${target.maxWounds||playerDefinition(targetId)?.wounds||0} wounds`)
    });

    $('#cancelPendingAttack').onclick=()=>{
      stage[`${attackType}CombatDraft`]=null;
      if(sequence){
        const listKey=attackType==='shoot'?'pendingShootResults':'pendingMeleeResults';
        const legacyKey=attackType==='shoot'?'pendingShoot':'pendingMelee';
        stage[listKey]=[];
        stage[legacyKey]=null;
        state.weaponRuleResolution=null;
      }
      state.combatState=null;
      save();
      if(sequence){if(stage.sequential)cancelCurrentHumanPlayerAction();else showPlayerActivation(stage);}
      else showPendingPlayerAttackWizard(stage,attackType,onResolved,onCancel);
    };
    if(committedAttackDice)screen.cancelButton.disabled=true;

    if(result){
      displayPendingPlayerCombat(stage,attackType,result,onResolved,onCancel,false);
      return;
    }

    const actionIdentity=playerActionTransactionIdentity(stage,attackType);
    const transactionId=`attack:${actionIdentity.activationId}:${actionIdentity.actionId}:${stage.playerOperativeId}:${targetId}`;
    const transaction=eventTransaction(transactionId,{definitionAnswers:{}});
    if(transaction.definitionAnswers.attackerWithinTwo===undefined)transaction.definitionAnswers.attackerWithinTwo=attackerWithinTwo;
    if(result?.moreThanEight!==undefined)transaction.definitionAnswers.moreThanEight=result.moreThanEight;
    else if(transaction.definitionAnswers.moreThanEight===undefined){transaction.definitionAnswers.moreThanEight=attackType==='shoot'&&tombWorldEventActive('dark-of-the-tomb')&&(measuredEight===null?Boolean(moreThanEight):!measuredEight);}
    const rerolls=effectiveAttackRerolls({attackerSide:'player',attackType,moreThanEight:transaction.definitionAnswers.moreThanEight});
    const diceDraft={attackDice:[],defenseDice:[],attackerWithinTwo:transaction.definitionAnswers.attackerWithinTwo,moreThanEight:transaction.definitionAnswers.moreThanEight,rerolls,transactionId};
    save();
    let rollStarted=false;
    const startRoll=()=>{
      if(rollStarted)return;
      rollStarted=true;
      runAutomaticCombatRolls({container:screen.dice,profile,defenseSave:target.save,cover:attackType==='shoot'&&reconCover('player',stage.playerOperativeId,targetSide,target.id,reconPlayerActionKey(stage,attackType)),defenderWounds:targetSide==='player'?playerCurrentWounds(target.id):projectedNpoWounds(target.id,stage),attackerSide:'player',attackType,attackerLabel:playerName(stage.playerOperativeId),defenderLabel:targetName,requestKeyBase:`combat:${transactionId}`,
        rolledAttackDice:committedAttackDice,rolledDefenseDice:committedDefenseDice,rerollPolicy:rerolls,
        onAttackComplete:attackDice=>{
          diceDraft.attackDice=attackDice.map(die=>({...die}));
          stage[`${attackType}CombatDraft`]={rolling:true,attackType,targetId,targetName,weaponIndex,profile,attackDice:diceDraft.attackDice};
          state.combatState={side:'player',stage:{...stage}};
          screen.cancelButton.disabled=true;
          save();
        },onComplete:(attackDice,defenseDice)=>{
        const immediateEffects=attackDice.immediateEffects||{};
        diceDraft.attackDice=attackDice;
        diceDraft.defenseDice=defenseDice;
        Object.assign(diceDraft,immediateEffects);
        stage[`${attackType}CombatDraft`]={rolling:true,attackType,targetId,targetName,weaponIndex,profile,
          attackDice:attackDice.map(die=>({...die})),saveDice:defenseDice.map(die=>({...die})),...immediateEffects};
        state.combatState={side:'player',stage:{...stage}};
        save();
        void previewPendingPlayerAttack(stage,attackType,onResolved,onCancel,diceDraft,{targetId,weaponIndex,targetSide}).catch(error=>{rollStarted=false;console.error('[Combat] Combat-triggered dice request failed. No combat result was committed.',error);});
      },onError:()=>{rollStarted=false;}});
    };
    if(!deferRoll)startRoll();
    return {...screen,startRoll};
  }

  async function previewPendingPlayerAttack(stage,attackType,onResolved,onCancel,diceDraft,selection={}){
    const targetId=selection.targetId||$('#combatTarget')?.value;
    const targetSide=selection.targetSide||state.weaponRuleResolution?.orderedTargets?.find(item=>item.targetId===targetId)?.targetSide||'npo';
    const n=targetSide==='player'?livePlayerOperative(targetId):state.roster.find(x=>x.id===targetId);
    if(!n)return;
    const weapons=playerAttackWeapons(stage.playerOperativeId,attackType);
    const weaponIndex=Number(selection.weaponIndex??$('#playerWeaponSelect')?.value)||0;
    const weapon=weapons[weaponIndex];
    const locked=state.weaponRuleResolution?.orderedTargetIds?.length>1?lockedMultiTargetProfile(state.weaponRuleResolution,stage.playerOperativeId):null;
    const profile=locked?.profile||playerWeaponProfile(weapon,{operativeId:stage.playerOperativeId,attackType,weaponIndex,stage});
    const targetName=targetSide==='player'?playerName(n.id):npoName(n);
    const before=targetSide==='player'?playerCurrentWounds(n.id):projectedNpoWounds(n.id,stage);
    const resolution=diceDraft.devastatingIncapacitated?{normal:0,critical:0,damage:0}:resolveRetainedCombat(diceDraft.attackDice,diceDraft.defenseDice,profile);
    const devastatingDamage=Number(diceDraft.devastatingDamage??devastatingDamageForAttack(diceDraft.attackDice,profile));
    const result={
      ...recordedCombat({attackerName:playerName(stage.playerOperativeId),defenderName:targetName,attackType,attackerSide:'player',defenderSide:targetSide,profile:{...profile},before,
        normalSuccesses:resolution.normal,criticalSuccesses:resolution.critical,damage:resolution.damage+devastatingDamage}),
      targetId:n.id,targetName,side:targetSide,weaponName:weapon.name,weaponIndex,
      severeApplied:diceDraft.attackDice.some(die=>die.severeConverted),devastatingDamage,devastatingApplied:true,devastatingIncapacitated:Boolean(diceDraft.devastatingIncapacitated)
    };
    result.rolledAttackDice=diceDraft.attackDice.map(die=>({...die}));
    result.rolledDefenseDice=diceDraft.defenseDice.map(die=>({...die}));
    result.attackDice=result.rolledAttackDice;
    result.saveDice=result.rolledDefenseDice;
    result.retainedSaves=retainedDiceTotals(result.saveDice).normal+retainedDiceTotals(result.saveDice).critical;
    result.recordedOutcome=false;
    result.attackerWithinTwo=Boolean(diceDraft.attackerWithinTwo);
    result.moreThanEight=Boolean(diceDraft.moreThanEight);
    result.rerolls=diceDraft.rerolls;
    result.transactionId=diceDraft.transactionId;
    const transaction=eventTransaction(result.transactionId,{definitionAnswers:{}});
    const packets=EventEffects.damagePackets(resolution.normal,resolution.critical,profile);
    const savedCountertemporal=transaction.countertemporalRolls||[];
    const qualifyingIndexes=packets.map((packet,index)=>Number(packet.damage)>=3&&!Number.isInteger(savedCountertemporal[index])?index:-1).filter(index=>index>=0);
    const countertemporalRequestKey=diceRequestKey('combat',result.transactionId,'countertemporal-shifting',qualifyingIndexes.join('-'));
    const countertemporalValues=qualifyingIndexes.length&&tombWorldEventActive('countertemporal-shifting')
      ? await requestDiceResults({count:qualifyingIndexes.length,sides:6,title:'COUNTERTEMPORAL SHIFTING',rollerLabel:targetName,requestKey:countertemporalRequestKey,resumeKind:'combat',resumeData:{transactionId:result.transactionId,packetIndexes:qualifyingIndexes},
        instruction:`Roll ${qualifyingIndexes.length}D6 for Countertemporal Shifting and enter each result.`})
      : [];
    const suppliedRolls=[...savedCountertemporal];
    qualifyingIndexes.forEach((packetIndex,index)=>{suppliedRolls[packetIndex]=countertemporalValues[index];});
    let countertemporalIndex=0;
    result.damagePackets=EventEffects.resolveCountertemporalPackets(state,packets,{turningPoint:state.turningPoint,attackerSide:'player',defenderSide:'npo',attackType,savedRolls:suppliedRolls,rollD6:()=>countertemporalValues[countertemporalIndex++]});
    transaction.countertemporalRolls=result.damagePackets.map(packet=>Number.isInteger(packet.countertemporalRoll)?packet.countertemporalRoll:null);
    if(countertemporalValues.length){save();acknowledgeDiceRequest(countertemporalRequestKey);}
    result.eventMessages=[...(diceDraft.rerolls.messages||[])];
    if(result.damagePackets.some(packet=>Number.isInteger(packet.countertemporalRoll)))result.eventMessages.push('Countertemporal Shifting: Resolved one D6 for each qualifying attack die.');
    result.damage=result.damagePackets.reduce((total,packet)=>total+packet.finalDamage,0);
    result.after=Math.max(0,result.before-result.damage);
    result.aggressiveDefenseDamage=0;
    const resolvedResult=await requestDimensionalBanishment(result,playerName(stage.playerOperativeId));
    const stun=applyStunForAttack({profile,attackDice:diceDraft.attackDice,sourceAttackId:diceDraft.transactionId,targetId:n.id,targetName,targetSide});
    if(stun.message)resolvedResult.eventMessages.push(stun.message);
    stage[`${attackType}CombatDraft`]=resolvedResult;
    state.combatState={side:'player',stage:{...stage}};
    save();
    acknowledgeCurrentDiceRequest();
    displayPendingPlayerCombat(stage,attackType,resolvedResult,onResolved,onCancel,false);
  }

  function displayPendingPlayerCombat(stage,attackType,result,onResolved,onCancel,animate,waiting=false){
    const banishmentAnimating=result.dimensionalBanishmentTriggered&&!result.dimensionalBanishmentAnimationShown;
    let resolutionCommitted=false;
    const display=displaySharedCombatResult(result,{
      pending:true,animate,waiting:waiting||banishmentAnimating,
      onContinue:()=>{
        if(resolutionCommitted||stage[`${attackType}CombatDraft`]!==result)return;
        resolutionCommitted=true;
        onResolved(result);
      }
    });
    if(banishmentAnimating){
      result.dimensionalBanishmentAnimationShown=true;
      stage[`${attackType}CombatDraft`]=result;
      state.combatState={side:'player',stage:{...stage}};
      save();
      settleDimensionalBanishment(result,()=>{
        display?.completeWaiting();
      });
    }
  }

  function npoBehavior(n){return npoDefinition(n.type)?.behavior;}

  function npoActionId(actionName){
    const normalized=String(actionName).toLowerCase();
    return normalized.startsWith('fight')?'fight':normalized.startsWith('shoot')?'shoot':normalized.startsWith('charge')?'charge':normalized.startsWith('dash')?'dash':normalized.startsWith('fall back')?'fall-back':normalized.startsWith('reposition')?'reposition':normalized.replace(/\s+/g,'-');
  }
  const NPO_CORE_ACTION_COSTS={'reposition':1,'dash':1,'charge':1,'shoot':1,'fight':1,'fall-back':2};
  const NPO_ACTION_INQUIRIES={
    'fall-back':{
      concernsControlRange:true,
      applicabilityQuestion:'Is this NPO within the control range of any Player operative?',
      feasibilityQuestion:'Can it move away and finish outside every Player operative’s control range?',
      applicabilityHelp:'Measure between the nearest points of the models’ bases. They are in each other’s control range when within 1″ and at least one operative can see the other. Select In range only when both conditions are met. Do not move the NPO yet.',
      feasibilityHelp:n=>`Move it up to ${npoDefinition(n.type)?.move} inches. Select Yes only if its base fits at a destination outside every Player operative’s control range.`,
      selectedInstruction:'Fall Back using the shortest available route and finish outside every Player operative’s control range.'
    },
    shoot:{
      feasibilityQuestion:'Does this NPO currently have a Player operative it can Shoot without moving?',
      help:'Select Yes if it can make a shooting attack from its current position. Do not move the NPO.',
      selectedInstruction:'Shoot the first Player operative that matches the target priority.'
    },
    fight:{
      concernsControlRange:true,
      feasibilityQuestion:'Is a valid Player operative currently within this NPO’s control range?',
      help:'Select Yes if this NPO can Fight a Player operative from its current position. Do not move the NPO.',
      selectedInstruction:'Fight the first Player operative that matches the target priority.'
    },
    charge:{
      feasibilityQuestion:'Can this NPO reach a Player operative with a Charge?',
      help:'Measure the Charge. Select Yes only if its base can reach and fit next to a target. The app will choose which target to Charge.',
      selectedInstruction:'Charge the first Player operative that matches the target priority.'
    },
    'geomantic-disturbance':{
      feasibilityQuestion:'Can the Geomancer see a terrain point within 8 inches?',
      help:'Select Yes only if it has an Engage order, is outside enemy control range, and can see a terrain point within 8 inches.'
    },
    'canoptek-control':{
      feasibilityQuestion:'Can the Geomancer see a friendly Canoptek within 6 inches?',
      help:'Select Yes only if the Geomancer is outside enemy control range and is not counteracting.'
    },
    'molecular-breach':{
      feasibilityQuestion:'Can the Geomancer see a friendly Canoptek Circle NPO within 6 inches?',
      help:'Select Yes only if the Geomancer is outside enemy control range.'
    },
    overcharge:{
      feasibilityQuestion:'Can the Accelerator see another friendly Canoptek within 3 inches?',
      help:'Select Yes only if the Accelerator is outside enemy control range.'
    },
    'cranial-overload':{
      feasibilityQuestion:'Can the Accelerator see a Player operative within 3 inches?',
      help:'Select Yes only if the Accelerator is outside enemy control range.'
    },
    'nanoscarab-beam':{
      feasibilityQuestion:'Can the Reanimator see a wounded Canoptek Circle NPO within 6 inches?',
      help:'Select Yes only if the target is not incapacitated and was not saved by Reanimate this turning point.'
    }
  };
  function npoMovementFocus(n,action){
    const id=npoDefinition(n.type)?.id;
    const behavior=npoBehavior(n);
    if(behavior?.focus==='warden')return activeNpos().some(item=>npoDefinition(item.type)?.id==='royal-warden')?'warden':'fight';
    if(behavior?.focus)return behavior.focus;
    if(['geomancer','canoptek-macrocyte-accelerator','canoptek-macrocyte-reanimator'].includes(id))return 'support';
    if(String(action).includes('closest player operative'))return 'fight';
    if(String(action).includes('valid unobscured target'))return 'shoot';
    return 'mission';
  }
  const missingNpoRepositionMoveWarnings=new Set();
  function npoRepositionDistance(npo){
    const currentMove=Number(npo?.move),definitionMove=Number(npoDefinition(npo?.type)?.move);
    if(Number.isFinite(currentMove)&&currentMove>0)return currentMove;
    if(Number.isFinite(definitionMove)&&definitionMove>0)return definitionMove;
    const warningKey=npo?.type||npo?.id||'unknown';
    if(!missingNpoRepositionMoveWarnings.has(warningKey)){
      missingNpoRepositionMoveWarnings.add(warningKey);
      console.warn(`Unable to resolve Reposition distance for NPO: ${warningKey}`);
    }
    return null;
  }
  function formatMovementDistance(distance){
    if(!Number.isFinite(distance))return '';
    return `${distance} ${distance===1?'inch':'inches'}`;
  }
  function npoMovementInquiry(n,action,id){
    const activation=state.lastActivation,focus=npoMovementFocus(n,action),remainingAp=Number(activation?.remainingAp||0);
    const declined=new Set(activation?.declinedMovementIntentIds||[]);
    const shootCanFollow=remainingAp>=2&&!(activation?.completedActionIds||[]).includes('shoot');
    const fightCanFollow=remainingAp>=2&&!(activation?.completedActionIds||[]).includes('fight');
    if(id==='reposition'){
      const distance=formatMovementDistance(npoRepositionDistance(n));
      if(focus==='shoot'&&shootCanFollow&&!declined.has('reposition-enable-shoot'))return {id:'reposition-enable-shoot',purpose:'enable-shoot',followUpActionId:'shoot',guaranteesFollowUp:true,question:distance?`Can this NPO Reposition up to ${distance} and finish where it can Shoot?`:'Can this NPO Reposition to a position where it can Shoot?',help:'Select Yes only if it can finish the Reposition with a Player operative it can Shoot.'};
      if(focus==='shoot')return {id:'reposition-general-position',purpose:'general-position',followUpActionId:null,guaranteesFollowUp:false,question:distance?`Can this NPO Reposition up to ${distance} to improve its position for the next activation or the mission?`:'Can this NPO Reposition to improve its position for the next activation or the mission?',help:'Select Yes if it can move closer to a future shooting position, gain useful cover, or help complete or defend the mission.'};
      if(focus==='fight'&&fightCanFollow)return {id:'reposition-enable-fight',purpose:'enable-fight',followUpActionId:'fight',guaranteesFollowUp:false,question:distance?`Can this NPO Reposition up to ${distance} closer to its target?`:'Can this NPO Reposition closer to its target?',help:'Select Yes if it can move closer to the nearest Player operative, using cover when possible.'};
      if(focus==='fight')return {question:distance?`Can this NPO Reposition up to ${distance} closer to its target?`:'Can this NPO Reposition closer to its target?',help:'Select Yes if it can move closer to the nearest Player operative, using cover when possible.'};
      if(focus==='warden')return {id:'reposition-toward-royal-warden',purpose:'toward-royal-warden',question:STAGE3_RULE_TEXT.lychguardMovement,help:'Move toward the dynasty leader, using cover when possible. If none is in the killzone, move toward the closest Player operative.'};
      if(focus==='support')return {question:distance?`Can this NPO Reposition up to ${distance} to use a support action or help the mission?`:'Can this NPO Reposition to use a support action or help the mission?',help:'Select Yes if moving would help it use a higher-priority action or improve its mission position.'};
      return {question:distance?`Can this NPO Reposition up to ${distance} to help complete or defend the mission?`:'Can this NPO Reposition to help complete or defend the mission?',help:'Select Yes only if it can reach a clearly better mission position.'};
    }
    if(activation?.movementIntent?.movementActionCommitted&&activation.movementIntent.actionId==='dash')return {...activation.movementIntent,question:'Can this NPO use Dash to complete its Reposition movement intent?',help:npoMovementInstruction(n,action)};
    if(remainingAp===1&&npoBehavior(n)?.orderRule){
      if(focus==='warden')return {id:'dash-toward-royal-warden',purpose:'toward-royal-warden',question:STAGE3_RULE_TEXT.lychguardMovement,help:'Move toward the dynasty leader, using cover when possible. If none is in the killzone, move toward the closest Player operative.'};
      if(focus==='fight')return {id:'dash-toward-enemy',purpose:'enable-fight',question:'Can a 3-inch Dash move this NPO closer to its target?',help:'Select Yes if the Dash moves it closer to the nearest Player operative, using cover when possible.'};
      if(focus==='shoot')return {id:'dash-shooting-position',purpose:'general-position',question:'Can a 3-inch Dash improve this NPO’s shooting or mission position?',help:'Move toward a valid unobscured Shoot target if possible; otherwise improve its mission position.'};
    }
    if(remainingAp===1)return {id:'dash-final-position',purpose:'final-position',followUpActionId:null,guaranteesFollowUp:false,endsActivation:true,question:'Can this NPO use its last AP to Dash to a better position?',help:'Select Yes if the Dash improves cover, mission position, or its setup for the next Turning Point. The activation will end after the Dash.'};
    if(focus==='shoot'&&shootCanFollow&&!declined.has('dash-enable-shoot'))return {id:'dash-enable-shoot',purpose:'enable-shoot',followUpActionId:'shoot',guaranteesFollowUp:true,question:'Can a 3-inch Dash move this NPO to a position where it can Shoot?',help:'Select Yes only if it can finish the Dash with a Player operative it can Shoot.'};
    if(focus==='shoot')return {id:'dash-general-position',purpose:'general-position',followUpActionId:null,guaranteesFollowUp:false,question:'Can a 3-inch Dash improve this NPO’s position?',help:'Select Yes if it improves cover, moves it toward the mission, or sets up a better position for a later activation.'};
    if(focus==='fight'&&fightCanFollow)return {id:'dash-enable-fight',purpose:'enable-fight',followUpActionId:'fight',guaranteesFollowUp:false,question:'Can a 3-inch Dash move this NPO closer to its target?',help:'Select Yes if the Dash moves it closer to the nearest Player operative, using cover when possible.'};
    if(focus==='fight')return {question:'Can a 3-inch Dash move this NPO closer to its target?',help:'Select Yes if the Dash moves it closer to the nearest Player operative, using cover when possible.'};
    if(focus==='warden')return {id:'dash-toward-royal-warden',purpose:'toward-royal-warden',question:STAGE3_RULE_TEXT.lychguardMovement,help:'Move toward the dynasty leader, using cover when possible. If none is in the killzone, move toward the closest Player operative.'};
    if(focus==='support')return {question:'Can a 3-inch Dash help this NPO use a support action?',help:'Select Yes if the Dash helps it reach an ally, enemy, or mission position needed for a higher-priority action.'};
    return {question:'Can a 3-inch Dash put this NPO in a better position?',help:'Select Yes if the Dash moves it toward a clear shot or a better mission position.'};
  }
  function npoMovementInstruction(n,action){
    const name=npoActionId(action)==='dash'?'Dash':'Reposition';
    const distance=name==='Dash'?'3 inches':formatMovementDistance(npoRepositionDistance(n)),focus=npoMovementFocus(n,action);
    if(name==='Reposition'&&state.lastActivation?.movementIntent?.purpose==='enable-shoot')return distance?`Move this NPO up to ${distance} and finish where it can Shoot.`:'Move this NPO and finish where it can Shoot.';
    if(name==='Reposition'&&state.lastActivation?.movementIntent?.purpose==='general-position')return distance?`Move this NPO up to ${distance} to improve its cover, mission position, or setup for a later activation.`:'Move this NPO to improve its cover, mission position, or setup for a later activation.';
    if(focus==='warden')return distance?`${name==='Dash'?'Dash':'Move'} this bodyguard up to ${distance} toward the dynasty leader, using cover when possible. If none is present, move toward the closest Player operative.`:'Move this bodyguard toward the dynasty leader, or the closest Player operative if none is present.';
    if(focus==='fight')return distance?`${name==='Dash'?'Dash':'Move'} this NPO up to ${distance} toward the selected Player operative, using cover when possible.`:`Move this NPO toward the selected Player operative, using cover when possible.`;
    if(focus==='shoot')return name==='Dash'?`Dash this NPO up to 3 inches toward a clear shot or a better mission position.`:distance?`Move this NPO up to ${distance} to get a clear shot. If that is not possible, move it to help the mission.`:'Move this NPO to get a clear shot. If that is not possible, move it to help the mission.';
    if(focus==='support')return distance?`${name==='Dash'?'Dash':'Move'} this NPO up to ${distance} toward an ally, enemy, or mission position needed for its next support action.`:`Move this NPO toward an ally, enemy, or mission position needed for its next support action.`;
    return distance?`${name==='Dash'?'Dash':'Move'} this NPO up to ${distance} toward the mission objective or a position that helps defend it.`:`Move this NPO toward the mission objective or a position that helps defend it.`;
  }
  function npoActionCost(n,actionId){
    const profileAction=(npoDefinition(n?.type)?.actions||[]).find(action=>action.id===actionId);
    if(profileAction&&Number.isFinite(Number(profileAction.ap)))return Math.max(0,Number(profileAction.ap));
    if(actionId==='operate-hatch'&&npoBehavior(n)?.orderRule&&npoBehavior(n)?.operatesHatches)return 1;
    return Object.prototype.hasOwnProperty.call(NPO_CORE_ACTION_COSTS,actionId)?NPO_CORE_ACTION_COSTS[actionId]:null;
  }
  function npoActionChangesContext(actionId){
    return ['reposition','dash','charge','fall-back'].includes(actionId);
  }
  function conciseNpoActionName(action){
    if(NPO_CORE_ACTION_COSTS[action.id]===undefined)return action.name;
    const fight=action.id==='fight'?action.attackSummary||action.attackSummaries?.at(-1):null;
    if(fight)return `Fight · ${fight.targetName} · Dealt ${Number(fight.damageDealt??fight.damage??0)} · Suffered ${Number(fight.damageSuffered??0)}`;
    return action.id==='fall-back'?'Fall Back':action.id[0].toUpperCase()+action.id.slice(1);
  }
  function legalNpoActions(n,context={}){
    return filterLegalNpoActions(n,npoBehavior(n)?.actions||[],context);
  }
  function supportedHumanNpoActions(n){
    const definition=npoDefinition(n?.type);
    if(!definition)return [];
    return [
      'Reposition','Dash','Charge','Fall Back',
      ...(definition.rangedWeapons||[]).length?['Shoot']:[],
      ...(definition.meleeWeapons||[]).length?['Fight']:[],
      ...(definition.behavior?.orderRule&&definition.behavior?.operatesHatches?['Operate Hatch']:[]),
      ...(definition.actions||[]).map(action=>action.name)
    ];
  }
  function eligibleNpoSpecialActionTargets(n,action){
    if(action.target?.side==='enemy'){
      const ids=isPvpMode()?inPlayLivingPlayerOperativeIds():remainingPlayerOperatives();
      return ids.map(id=>({id,name:playerName(id),side:'enemy'})).filter(target=>!isPvpMode()||action.id!=='cranial-overload'
        ||!state.npoRuleState.aplModifiers.some(item=>item.sourceId===n.id&&item.targetId===target.id&&item.ruleId==='cranial-overload'));
    }
    return sortedNposForDisplay(activeNpos().filter(target=>(action.target?.excludeSelf!==true||target.id!==n.id)
      &&(!action.target?.keywordsAll||action.target.keywordsAll.every(keyword=>npoDefinition(target.type)?.keywords.includes(keyword)))
      &&(action.id!=='nanoscarab-beam'||target.wounds<target.maxWounds&&!state.npoRuleState.reanimatedTargetIds.includes(target.id))
      &&(!isPvpMode()||action.id!=='overcharge'||!state.npoRuleState.aplModifiers.some(item=>item.sourceId===n.id&&item.targetId===target.id&&item.ruleId==='overcharge'))
      &&(!isPvpMode()||action.id!=='molecular-breach'||!state.npoRuleState.pendingMovementEffects.some(effect=>effect.targetId===target.id&&effect.ruleId==='molecular-breach'))));
  }
  function legalHumanNpoActions(n,context={}){
    return filterLegalNpoActions(n,supportedHumanNpoActions(n),context).filter(actionName=>{
      const action=npoSpecialAction(n,actionName);
      if(!action||action.id==='geomantic-disturbance')return true;
      return eligibleNpoSpecialActionTargets(n,action).length>0;
    });
  }
  function filterLegalNpoActions(n,actionCatalog,context={}){
    const definition=npoDefinition(n?.type);
    if(!definition||n.wounds<=0||!n.ready)return [];
    const activation=state.lastActivation?.npoId===n.id?state.lastActivation:null;
    const remainingAp=Number.isFinite(context.remainingAp)?context.remainingAp:Number(activation?.remainingAp??effectiveApl(n.id,definition.apl));
    const completed=new Set(context.completedActionIds||activation?.completedActionIds||[]);
    return actionCatalog.filter(actionName=>{
      const id=npoActionId(actionName),profileAction=(definition.actions||[]).find(action=>action.id===id),cost=npoActionCost(n,id);
      if(cost===null||cost>remainingAp||completed.has(id))return false;
      if(['shoot','fight','charge'].includes(id)&&!inPlayLivingPlayerOperativeIds().length)return false;
      if(id==='shoot'&&!(definition.rangedWeapons||[]).length)return false;
      if(id==='fight'&&!(definition.meleeWeapons||[]).length)return false;
      if(id==='charge'&&['reposition','dash','fall-back'].some(done=>completed.has(done)))return false;
      if(['reposition','dash','fall-back'].includes(id)&&completed.has('charge'))return false;
      if(id==='fall-back'&&['reposition','charge'].some(done=>completed.has(done)))return false;
      if(context.inEnemyControlRange&&profileAction?.restrictions?.actorOutsideEnemyControlRange)return false;
      if(context.counteracting&&profileAction?.restrictions?.notCounteracting)return false;
      if(profileAction?.restrictions?.ordersExcluded?.includes(n.order))return false;
      if(profileAction?.oncePerTurningPoint&&state.npoRuleState.oncePerTurningPoint[id]===state.turningPoint)return false;
      return true;
    });
  }
  function rankLegalNpoActions(n,legalActions,context={}){
    const definition=npoDefinition(n.type);
    const priorities={
      'flayed-one':['Fight','Charge','Reposition','Dash'],
      'skorpekh-destroyer':['Fight','Charge','Reposition','Dash'],
      'hexmark-destroyer':['Fall Back','Shoot','Reposition','Dash','Fight'],
      'royal-warden':['Fall Back','Shoot','Reposition','Dash','Fight'],
      'lychguard':['Fight','Charge','Reposition','Dash'],
      'geomancer':['Canoptek Control','Molecular Breach','Geomantic Disturbance','Shoot','Fight','Reposition','Dash'],
      'canoptek-tomb-crawler':context.inEnemyControlRange?['Fight','Shoot','Charge','Reposition','Dash']:['Shoot','Charge','Fight','Reposition','Dash'],
      'canoptek-macrocyte-warrior':context.inEnemyControlRange?['Fight','Shoot','Charge','Reposition','Dash']:['Shoot','Charge','Fight','Reposition','Dash'],
      'canoptek-macrocyte-accelerator':['Overcharge','Cranial Overload','Shoot','Fight','Reposition','Dash'],
      'canoptek-macrocyte-reanimator':['Nanoscarab Beam','Reposition','Dash','Shoot','Fight']
    };
    const order=priorities[definition.id]||npoBehavior(n)?.actions||[];
    return [...legalActions].sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  }
  function recommendedNpoActions(n,context={}){
    return rankLegalNpoActions(n,legalNpoActions(n,context),context);
  }

  function attackAvailabilityForMovementIntent(activation,intent){
    if(intent?.followUpActionId==='shoot')return activation.currentContext.hasValidShootTarget;
    if(intent?.followUpActionId==='fight')return activation.currentContext.hasValidFightTarget;
    return undefined;
  }

  function directNpoAttackQuestion(n,action,availability=null){
    const actionId=npoActionId(action),inquiry=NPO_ACTION_INQUIRIES[actionId];
    return {key:`${actionId}-feasibility`,action,actionId,type:'feasibility',title:inquiry.feasibilityQuestion,help:inquiry.help,movementIntent:null,autoSelect:availability===true,concernsControlRange:Boolean(inquiry.concernsControlRange)};
  }

  function npoActionQuestion(n,index){
    const activation=state.lastActivation;
    const action=recommendedNpoActions(n,activation?.currentContext||{}).filter(name=>!(activation?.declinedActionIds||[]).includes(npoActionId(name)))[index];
    if(!action)return null;
    const id=npoActionId(action),inquiry=NPO_ACTION_INQUIRIES[id];
    const legalActions=legalNpoActions(n,activation?.currentContext||{});
    const directAvailability=id==='shoot'?activation.currentContext.hasValidShootTarget:id==='fight'?activation.currentContext.hasValidFightTarget:undefined;
    if(directAvailability===true)return directNpoAttackQuestion(n,action,directAvailability);
    const fightAction=legalActions.find(name=>npoActionId(name)==='fight');
    const chargeIntent=id==='charge'&&fightAction?{id:'charge-enable-fight',purpose:'enable-fight',followUpActionId:'fight',guaranteesFollowUp:activation.remainingAp>=2}:null;
    let movementInquiry=['reposition','dash'].includes(id)?npoMovementInquiry(n,action,id):chargeIntent;
    const intendedAttack=movementInquiry?.followUpActionId&&legalActions.find(name=>npoActionId(name)===movementInquiry.followUpActionId);
    if(movementInquiry?.followUpActionId&&!intendedAttack){
      movementInquiry={...movementInquiry,id:`${id}-general-position`,purpose:'general-position',followUpActionId:null,guaranteesFollowUp:false};
    }
    const availability=attackAvailabilityForMovementIntent(activation,movementInquiry);
    if(availability===null||availability===true){
      if(intendedAttack)return directNpoAttackQuestion(n,intendedAttack,availability);
    }
    const applicability=id==='fall-back'&&activation.currentContext?.inEnemyControlRange===null;
    const title=applicability?inquiry.applicabilityQuestion:(movementInquiry?.question||inquiry?.feasibilityQuestion||`Can this NPO use ${action} now?`);
    const inquiryHelp=applicability?inquiry?.applicabilityHelp:(id==='charge'&&activation.remainingAp===1
      ? 'Measure the Charge. Select Yes only if its base can reach and fit next to a target. This will spend its last AP, so it will not Fight afterward.'
      : inquiry?.feasibilityHelp??inquiry?.help);
    const help=movementInquiry?.help||(typeof inquiryHelp==='function'?inquiryHelp(n):inquiryHelp);
    return {key:movementInquiry?.id||`${id}-${applicability?'applicability':'feasibility'}`,action,actionId:id,type:applicability?'applicability':'feasibility',title,help:help||'Check the action’s target, distance, and placement. Select Yes only if the action can be completed now.',movementIntent:movementInquiry||null,concernsControlRange:Boolean(inquiry?.concernsControlRange)};
  }

  function useConciseNpoGuide(){
    // This concise solo NPO Activation design is now standard.
    return !isPvpMode()&&document.documentElement.dataset.ui==='tomb';
  }
  function conciseNpoQuestionTitle(q){
    const id=q.actionId||npoActionId(q.action);
    if(id==='fall-back')return q.type==='applicability'?'In enemy control range (1″)?':'Can Fall Back safely?';
    if(id==='shoot')return 'Valid shooting target?';
    if(id==='fight')return 'Enemy in control range?';
    if(id==='charge')return 'Can Charge a target?';
    if(id==='reposition'||id==='dash'){
      const inches=id==='dash'?'3':q.title.match(/up to (\d+(?:\.\d+)?) inches?/i)?.[1];
      const move=(id==='dash'?'Dash':'Reposition')+(inches?` ${inches}″`:'');
      const purpose=q.movementIntent?.purpose;
      if(purpose==='enable-shoot')return `Can ${move} to Shoot?`;
      if(purpose==='enable-fight')return `Can ${move} toward a target?`;
      if(purpose==='toward-royal-warden')return `Can ${move} toward the leader?`;
      return `Can ${move} improve position?`;
    }
    return q.title;
  }
  function conciseNpoChoiceLabels(q){
    const id=q.actionId||npoActionId(q.action);
    if(id==='fall-back')return q.type==='applicability'?['Out of range','In range']:['Cannot Fall Back','Can Fall Back'];
    if(id==='shoot')return ['No target','Can Shoot'];
    if(id==='fight')return ['No target','Can Fight'];
    if(id==='charge')return ['Cannot Charge','Can Charge'];
    if(id==='reposition')return ['Cannot Reposition','Can Reposition'];
    if(id==='dash')return ['Cannot Dash','Can Dash'];
    return ['Not possible','Can use'];
  }
  function renderCompletedNpoQuestions(history){
    if(useConciseNpoGuide()){
      if(!history.length)return '';
      const recent=history.slice(-5),older=history.length-recent.length;
      const chips=recent.map(item=>{
        const name=conciseNpoActionName({id:npoActionId(item.action),name:item.action});
        const answer=item.type==='selected'?'Selected':item.answer?'Yes':'No';
        const mark=item.type==='selected'||item.answer?'✓':'✕';
        return `<span class="npo-compact-history-chip ${item.answer||item.type==='selected'?'passed':'declined'}" role="listitem" aria-label="${escapeHtml(name)}: ${answer}" title="${escapeHtml(item.question||item.action)}"><span>${escapeHtml(name)}</span><strong aria-hidden="true">${mark}</strong></span>`;
      }).join('');
      return `<div class="npo-compact-history" role="list" aria-label="Previous NPO decisions">${older?`<span class="npo-compact-history-older" aria-label="${older} earlier checks">+${older} earlier</span>`:''}${chips}</div>`;
    }
    return history.map(item=>`<div class="npo-question-complete npo-question-history"><span>${escapeHtml(item.question||item.action)}</span><strong>${item.type==='selected'?'Selected':item.answer?'Yes':'No'}</strong></div>`).join('');
  }
  function renderActiveNpoQuestion(q){
    if(useConciseNpoGuide()){
      const [noLabel,yesLabel]=conciseNpoChoiceLabels(q);
      return `<section class="npo-question-active npo-question-card--active npo-active-question npo-concise-question" aria-live="polite" aria-atomic="true" aria-labelledby="activeNpoQuestion">
        <h3 id="activeNpoQuestion">${escapeHtml(conciseNpoQuestionTitle(q))}</h3>
        <details class="npo-compact-guidance"><summary>ⓘ Rules &amp; guidance</summary><p id="activeNpoQuestionHelp">${escapeHtml(q.title)} ${escapeHtml(q.help)}</p></details>
        <div class="ai-choice-grid"><button class="ai-choice no" data-answer="no"><span aria-hidden="true">✕</span><strong>${escapeHtml(noLabel)}</strong></button><button class="ai-choice yes" data-answer="yes"><span aria-hidden="true">✓</span><strong>${escapeHtml(yesLabel)}</strong></button></div>
      </section>`;
    }
    return `<section class="npo-question-active npo-question-card--active npo-active-question" aria-live="polite" aria-atomic="true" aria-labelledby="activeNpoQuestion" aria-describedby="activeNpoQuestionHelp">
      <h3 id="activeNpoQuestion">${escapeHtml(q.title)}</h3><p id="activeNpoQuestionHelp">${escapeHtml(q.help)}</p>
      <div class="ai-choice-grid"><button class="ai-choice no" data-answer="no"><strong>No</strong></button><button class="ai-choice yes" data-answer="yes"><strong>Yes</strong></button></div>
    </section>`;
  }
  function renderNpoActionProgress(activation=state.lastActivation){
    const actions=activation?.resolvedActions||[];
    if(!actions.length||activation.remainingAp<=0)return '';
    const names=actions.map(action=>escapeHtml(conciseNpoActionName(action))).join(', ');
    return `<p class="npo-action-progress" role="status" aria-live="polite">${activation.remainingAp} AP left (${names} complete)</p>`;
  }

  function titleCaseRuleId(ruleId){return String(ruleId).split('-').map(word=>word[0]?.toUpperCase()+word.slice(1)).join(' ');}

  function humanNpoDecision(n,actionName){
    const id=npoActionId(actionName),distance=id==='dash'?3:id==='charge'?npoDefinition(n.type).move+2:npoDefinition(n.type).move;
    const movementInstructions={
      reposition:`Move ${npoName(n)} up to ${distance} inches following the normal Reposition rules.`,
      dash:`Move ${npoName(n)} up to 3 inches following the normal Dash rules.`,
      charge:`Charge with ${npoName(n)} following the normal Charge rules, then confirm the move was completed legally.`,
      'fall-back':`Fall Back with ${npoName(n)} following the normal tabletop requirements, finishing outside enemy control range.`
    };
    return {action:actionName,target:[],stance:'Engage',threat:['shoot','fight'].includes(id)?1:0,reason:movementInstructions[id]||`Resolve ${actionName}.`,path:[actionName]};
  }

  function renderHumanNpoActionPicker(n){
    const activation=state.lastActivation,legal=new Set(legalHumanNpoActions(n,activation.currentContext||{}).map(npoActionId));
    const completed=new Set(activation.completedActionIds||[]),definition=npoDefinition(n.type);
    const catalog=supportedHumanNpoActions(n).map(name=>{
      const id=npoActionId(name),cost=npoActionCost(n,id),available=legal.has(id),used=completed.has(id);
      const reason=used?'Used':available?'Available':cost>activation.remainingAp?`Needs ${cost} AP`:'Unavailable';
      return {name,id,cost,group:['reposition','dash','charge','fall-back'].includes(id)?'movement':['shoot','fight'].includes(id)?'combat':id==='operate-hatch'?'mission':'operative',state:{status:used?'Used':available?'Available':cost>activation.remainingAp?'Insufficient AP':'Unavailable',disabled:!available,reason}};
    });
    const modifiers=(state.npoRuleState.aplModifiers||[]).filter(item=>item.targetId===n.id).map(item=>`${item.amount>0?'+':''}${item.amount} AP (${titleCaseRuleId(item.ruleId)})`);
    if((state.npoRuleState.pendingMovementEffects||[]).some(item=>item.targetId===n.id&&item.ruleId==='molecular-breach'))modifiers.push('Next movement uses Molecular Breach');
    if(n.wounds<n.maxWounds&&activeNpos().some(item=>npoDefinition(item.type)?.id==='royal-warden'))modifiers.push(STAGE3_RULE_TEXT.engrammatic);
    renderHumanActivationShell({title:'NECRON ACTIVATION',name:npoName(n),wounds:n.wounds,maxWounds:n.maxWounds,
      baseApl:definition.apl,effectiveAp:activation.effectiveApl,remainingAp:activation.remainingAp,startingAp:activation.startingAp,
      order:n.order,loadout:definition.loadoutOptions?.find(option=>option.id===n.weaponId)?.name||npoWeapon(definition,n.weaponId)?.name||'',effects:modifiers,
      completedActions:(activation.resolvedActions||[]).map(action=>({...action,summary:conciseNpoActionName(action)})),actions:catalog,
      onAction:actionId=>selectHumanNpoAction(n,actionId),onEnd:()=>confirmEndHumanNpoActivation(n),
      portraitMarkup:document.documentElement.dataset.ui==='tomb'?experimentalNecronPortraitSvg(n,'experimentalNecronHumanActivationTint','experimental-activation-portrait-svg'):''});
    renderOperativeStatusPanel();
  }

  function selectHumanNpoAction(n,actionId){
    const actionName=supportedHumanNpoActions(n).find(name=>npoActionId(name)===actionId);
    if(!actionName||!legalHumanNpoActions(n,state.lastActivation.currentContext||{}).some(name=>npoActionId(name)===actionId)){showToast('That action is no longer legal.');renderHumanNpoActionPicker(n);return;}
    const decision=humanNpoDecision(n,actionName),cost=npoActionCost(n,actionId);
    state.npoAttackTargetId=null;
    state.lastActivation={...state.lastActivation,...decision,answers:{action:actionName},questionHistory:[],pendingFollowUpAction:null,movementIntent:null,pendingAction:{id:actionId,name:actionName,apCost:cost,decisionPass:state.lastActivation.decisionPass},committed:false};
    save();resolveNpoAction(n,state.lastActivation.pendingAction);
  }

  function confirmEndHumanNpoActivation(n){
    const activation=state.lastActivation,remaining=activation.remainingAp;
    if(remaining<=0){completeNpoActivation();return;}
    const message=(activation.resolvedActions||[]).length
      ?`${remaining} AP remain${remaining===1?'s':''}.`
      :'This operative has not performed any actions.';
    showModal('End Activation?',`<p>${escapeHtml(message)}</p><div class="wizard-actions"><button class="btn ghost" id="continueHumanNpoActivation">Continue Activation</button><button class="btn primary" id="confirmEndHumanNpoActivation">End Activation</button></div>`);
    $('#continueHumanNpoActivation').onclick=()=>renderHumanNpoActionPicker(n);
    $('#confirmEndHumanNpoActivation').onclick=()=>completeNpoActivation();
  }


  function renderNpoActivationHeader(n){
    const definition=npoDefinition(n.type),modifiers=(state.npoRuleState.aplModifiers||[]).filter(item=>item.targetId===n.id);
    const pendingBreach=(state.npoRuleState.pendingMovementEffects||[]).some(item=>item.targetId===n.id&&item.ruleId==='molecular-breach');
    const loadout=definition.loadoutOptions?.find(option=>option.id===n.weaponId)?.name||npoWeapon(definition,n.weaponId)?.name;
    const engrammatic=n.wounds<n.maxWounds&&activeNpos().some(item=>npoDefinition(item.type)?.id==='royal-warden')?`<p class="muted">${escapeHtml(STAGE3_RULE_TEXT.engrammatic)}</p>`:'';
    if(useConciseNpoGuide()){
      const portrait=experimentalNecronPortraitSvg(n,'experimentalNecronWizardTint','experimental-necron-wizard-svg');
      const compactProfile=`<div class="activation-profile-strip npo-compact-profile" role="status" aria-live="polite" aria-label="Activation profile"><span>Wounds: ${n.wounds}/${n.maxWounds}</span><span>AP: ${state.lastActivation.remainingAp}/${state.lastActivation.startingAp}</span>${loadout?`<span>${escapeHtml(loadout)}</span>`:''}${modifiers.map(item=>`<span>${item.amount>0?'+':''}${item.amount} AP (${escapeHtml(titleCaseRuleId(item.ruleId))})</span>`).join('')}${pendingBreach?'<span>Molecular Breach next move</span>':''}</div>`;
      const specialRule=engrammatic?`<details class="npo-compact-guidance npo-header-rule"><summary>Special rule</summary>${engrammatic}</details>`:'';
      const content=`<span class="npo-compact-kicker">${escapeHtml(opponentSingularLabel())} Activation</span><h2 id="activeNpoQuestionHeading">${escapeHtml(npoName(n))}</h2>${compactProfile}${specialRule}`;
      return `<div class="experimental-necron-activation-header has-operative-portrait npo-concise-header"><div class="experimental-necron-activation-copy">${content}</div><div class="experimental-necron-activation-portrait" aria-hidden="true">${portrait}</div></div>${renderNpoActionProgress()}`;
    }
    const profile=`<div class="activation-profile-strip" role="status" aria-live="polite" aria-label="Activation profile"><span>Wounds: ${n.wounds}/${n.maxWounds}</span><span>AP remaining: ${state.lastActivation.remainingAp}/${state.lastActivation.startingAp}</span>${loadout?`<span>${escapeHtml(loadout)}</span>`:''}${modifiers.map(item=>`<span>${item.amount>0?'+':''}${item.amount} AP this activation (${escapeHtml(titleCaseRuleId(item.ruleId))})</span>`).join('')}${pendingBreach?'<span>Next movement uses Molecular Breach</span>':''}</div>`;
    const portrait=document.documentElement.dataset.ui==='tomb'?experimentalNecronPortraitSvg(n,'experimentalNecronWizardTint','experimental-necron-wizard-svg'):'';
    const header=portrait
      ? `<div class="experimental-necron-activation-header has-operative-portrait"><div class="experimental-necron-activation-copy"><h2 id="activeNpoQuestionHeading">${escapeHtml(opponentSingularLabel())} Activation: ${escapeHtml(npoName(n))}</h2>${engrammatic}${profile}</div><div class="experimental-necron-activation-portrait" aria-hidden="true">${portrait}</div></div>`
      : `<h2 id="activeNpoQuestionHeading">${escapeHtml(opponentSingularLabel())} Activation: ${escapeHtml(npoName(n))}</h2>${engrammatic}${profile}`;
    return `${header}${renderNpoActionProgress()}`;
  }

  function renderNpoGuideFooter({backDisabled=false}={}){
    return `<div class="wizard-actions npo-guide-footer"><button class="btn ghost" id="aiBack" ${backDisabled?'disabled':''}>Back</button><button class="btn ghost" data-close>Close Guide</button></div>`;
  }

  function runNpoPrompt(n,index,answers,history){
    if(applyReconRecommendation(n,answers,history))return;
    const q=npoActionQuestion(n,index);
    if(!q){renderNpoActivationEnd(n,'No useful actions remain.');return;}
    if(q.autoSelect){
      resolveNpo(n,{...answers,action:q.action},history);
      return;
    }
    const priorTop=$('.npo-question-active',modal)?.getBoundingClientRect().top;
    const wasOpen=modal.open;
    modalBody.innerHTML=`<div class="modal-inner">${renderNpoActivationHeader(n)}${state.lastActivation.autoTransitionAnnouncement?`<span class="visually-hidden" role="status" aria-live="polite">${escapeHtml(state.lastActivation.autoTransitionAnnouncement)}</span>`:''}<div class="ai-wizard">
      <div class="npo-question-flow">${renderCompletedNpoQuestions(history)}${renderActiveNpoQuestion(q)}</div>
      ${renderNpoGuideFooter({backDisabled:history.length===0})}
    </div></div>`;
    if(!modal.open)modal.showModal();
    modal.setAttribute('aria-labelledby','activeNpoQuestionHeading');
    modal.setAttribute('tabindex','-1');
    if(!wasOpen)focusInitialDialogControl(modal);
    if(state.lastActivation.autoTransitionAnnouncement){state.lastActivation.autoTransitionAnnouncement=null;save();requestAnimationFrame(()=>focusInitialDialogControl(modal));}
    $('[data-close]',modal).onclick=closeModal;
    if(priorTop!==undefined)requestAnimationFrame(()=>{const active=$('.npo-question-active',modal);if(!active)return;const delta=active.getBoundingClientRect().top-priorTop;modal.scrollBy({top:delta,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});});
    $$('[data-answer]',modal).forEach(btn=>btn.onclick=()=>{
      $$('[data-answer]',modal).forEach(choice=>choice.disabled=true);
      const answer=btn.dataset.answer==='yes';
      const nextAnswers={...answers,[q.key]:answer};
      const action=q.action;
      const contextBefore={...(state.lastActivation.currentContext||{})};
      const nextHistory=[...history,{index,answers,answer,action,type:q.type,question:q.title,contextBefore,movementIntentId:q.movementIntent?.id||null,concernsControlRange:q.concernsControlRange}];
      state.lastActivation.questionHistory=nextHistory;
      if(q.type==='applicability'){
        state.lastActivation.currentContext.inEnemyControlRange=answer;
        if(answer){save();runNpoPrompt(n,0,nextAnswers,nextHistory);}
        else{
          state.lastActivation.declinedActionIds=[...(state.lastActivation.declinedActionIds||[]),q.actionId];
          save();runNpoPrompt(n,0,nextAnswers,nextHistory);
        }
      }else if(answer){
        if(q.movementIntent&&attackAvailabilityForMovementIntent(state.lastActivation,q.movementIntent)===null){
          console.warn(`Blocked ${q.actionId} before checking current ${q.movementIntent.followUpActionId} availability.`);
          state.lastActivation.questionHistory=history;
          save();runNpoPrompt(n,0,answers,history);return;
        }
        if(q.actionId==='shoot')state.lastActivation.currentContext.hasValidShootTarget=true;
        if(q.actionId==='fight')state.lastActivation.currentContext.hasValidFightTarget=true;
        if(q.movementIntent){
          state.lastActivation.movementIntent={...q.movementIntent,actionId:q.actionId,decisionPass:state.lastActivation.decisionPass};
          state.lastActivation.pendingFollowUpAction=q.movementIntent.guaranteesFollowUp?{activationId:state.lastActivation.activationId,movementActionId:q.actionId,actionId:q.movementIntent.followUpActionId,decisionPass:state.lastActivation.decisionPass,movementCommitted:false}:null;
        }else if(q.actionId==='charge'&&state.lastActivation.remainingAp>=2&&!(state.lastActivation.completedActionIds||[]).includes('fight')){
          state.lastActivation.movementIntent={id:'charge-enable-fight',actionId:'charge',purpose:'enable-fight',followUpActionId:'fight',guaranteesFollowUp:true,decisionPass:state.lastActivation.decisionPass};
          state.lastActivation.pendingFollowUpAction={activationId:state.lastActivation.activationId,movementActionId:'charge',actionId:'fight',decisionPass:state.lastActivation.decisionPass,movementCommitted:false};
        }
        nextHistory.push({action,type:'selected',question:conciseNpoActionName({id:q.actionId,name:action})});
        resolveNpo(n,{...nextAnswers,action},nextHistory);
      }
      else{
        if(q.actionId==='shoot')state.lastActivation.currentContext.hasValidShootTarget=false;
        if(q.actionId==='fight')state.lastActivation.currentContext.hasValidFightTarget=false;
        if(q.movementIntent?.id&&['reposition','dash'].includes(q.actionId)){
          state.lastActivation.declinedMovementIntentIds=[...new Set([...(state.lastActivation.declinedMovementIntentIds||[]),q.movementIntent.id])];
          const nextIntent=npoMovementInquiry(n,action,q.actionId);
          if(!nextIntent||state.lastActivation.declinedMovementIntentIds.includes(nextIntent.id))state.lastActivation.declinedActionIds=[...(state.lastActivation.declinedActionIds||[]),q.actionId];
        }else state.lastActivation.declinedActionIds=[...(state.lastActivation.declinedActionIds||[]),npoActionId(action)];
        save();runNpoPrompt(n,0,nextAnswers,nextHistory);
      }
    });
    $('#aiBack')?.addEventListener('click',()=>{
      const previous=history[history.length-1];
      if(previous){
        state.lastActivation.declinedActionIds=(state.lastActivation.declinedActionIds||[]).filter(id=>id!==npoActionId(previous.action));
        state.lastActivation.declinedMovementIntentIds=(state.lastActivation.declinedMovementIntentIds||[]).filter(id=>id!==previous.movementIntentId);
        state.lastActivation.currentContext={...previous.contextBefore};
        state.lastActivation.questionHistory=history.slice(0,-1);save();runNpoPrompt(n,0,previous.answers,history.slice(0,-1));
      }
    });
  }

  function chooseNpoDecision(n,c){
    const action=c.action||'Pass';
    const attack=/^(Fight|Shoot)/.test(action);
    const target=action.startsWith('Fight')?['Most likely to be taken out','Most important to the mission','A Ready operative']:action.startsWith('Shoot')?['Most likely to be taken out','Most important to the mission','Clearest shot','Not in cover','Closest','A Ready operative']:[];
    const inquiry=NPO_ACTION_INQUIRIES[npoActionId(action)];
    const skippedFallBack=(state.lastActivation?.questionHistory||[]).some(item=>item.type==='applicability'&&item.action==='Fall Back'&&item.answer===false);
    const priorityReason=action==='Fall Back'?' This NPO is in a Player operative’s control range, so Fall Back is its first available action.':skippedFallBack?' Fall Back was not available, so use the next action in its priority list.':' This is the first action in its priority list that works now.';
    const movementInstruction=['reposition','dash'].includes(npoActionId(action))?npoMovementInstruction(n,action):null;
    const reason=c.action?`${movementInstruction||inquiry?.selectedInstruction||`Use ${action}.`}${priorityReason}`:'No useful actions remain.';
    const rule=npoBehavior(n)?.orderRule;
    const stance=rule==='engage-if-fight-or-charge'?(['Fight','Charge'].includes(action.split(' ')[0])?'Engage':'Conceal')
      :rule==='engage-if-shoot-or-fight'?(['Shoot','Fight'].includes(action.split(' ')[0])?'Engage':'Conceal')
      :rule==='engage-if-fight-charge-or-warden'?(['Fight','Charge'].includes(action.split(' ')[0])||state.lastActivation?.movementIntent?.purpose==='toward-royal-warden'&&activeNpos().some(item=>npoDefinition(item.type)?.id==='royal-warden'&&item.order==='Engage')?'Engage':'Conceal'):'Engage';
    if(rule)n.order=stance;
    return {action,target,stance,threat:attack?1:0,reason,path:[action]};
  }

  function continueNpoActivation(){
    if(waitForBattleRecap(continueNpoActivation))return;
    if(isPvpMode()){
      continueHumanNecronActivation();
      return;
    }
    continueSoloNpoActivation();
  }

  function continueHumanNecronActivation(){
    const activation=state.lastActivation,n=state.roster.find(item=>item.id===activation?.npoId);
    if(!activation||activation.committed)return;
    if(!n){
      state.activeNpoId=null;state.lastActivation=null;save();closeModal();render();return;
    }
    if(n.wounds<=0){completeNpoActivation();return;}
    if(n.battlefieldState!=='deployed'||n.dormant||!n.ready){
      state.activeNpoId=null;state.lastActivation=null;save();closeModal();render();return;
    }
    if(activation.awaitingActionResult){renderNpoActionResult(n,activation.awaitingActionResult,Boolean(activation.awaitingActionResult.endsActivation));return;}
    if(activation.pendingAction){resolveNpoAction(n,activation.pendingAction);return;}
    if(activation.remainingAp<=0){completeNpoActivation();return;}
    renderHumanNpoActionPicker(n);
  }

  function spectreFieldcraftCandidates(){
    if(!isSpectrePlayerTeam())return [];
    const record=spectreFieldcraftRecord();
    return inPlayLivingPlayerOperativeIds().filter(id=>id!=='vox-relay-beacon'
      &&!record.usedOperativeIds.includes(id)
      &&(!state.playerActivatedIds.includes(id)||record.issuedOperativeIds.includes(id)));
  }
  function spectreMayInterruptNpo(n,activation){
    if(isPvpMode()||!isSpectrePlayerTeam()||!n||n.order!=='Engage'||n.wounds<=0
      ||activation?.side!=='npo'||activation.committed||!activation.awaitingActionResult)return false;
    const record=spectreFieldcraftRecord(),candidates=spectreFieldcraftCandidates();
    if(record.interruptedEnemyActivationIds.includes(activation.activationId)||!candidates.length)return false;
    return record.points===null||record.points>0||!record.coolHeadedUsed&&candidates.some(id=>id.startsWith('trooper-'));
  }
  function showSpectreFieldcraftInterrupt(n,actionRecord){
    const activation=state.lastActivation;
    if(!spectreMayInterruptNpo(n,activation))return renderNpoActionResult(n,actionRecord,Boolean(actionRecord.endsActivation));
    const record=spectreFieldcraftRecord(),candidates=spectreFieldcraftCandidates();
    const vox=record.points===null?'<label class="check-row"><input type="checkbox" id="fieldcraftVoxReady"> In the Ready Step, a Vox-Operator was in the killzone and outside enemy Control Range (2 Fieldcraft points instead of 1)</label>':`<p>Remaining Fieldcraft points: ${record.points}</p>`;
    showModal('Elite Fieldcraft',`<p>${escapeHtml(npoName(n))} just completed an action with an Engage order. You can interrupt this activation once, after that action and before the next one.</p>${vox}
      <div class="field"><label for="fieldcraftOperative">Eligible friendly Spectre</label><select id="fieldcraftOperative"><option value="">Select...</option>${candidates.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(playerName(id))}</option>`).join('')}</select></div>
      <div class="field"><label for="fieldcraftAction">Free action</label><select id="fieldcraftAction"><option value="shoot">Shoot at interrupted NPO (not Guard)</option><option value="dash">Dash</option><option value="move">Reposition</option></select></div>
      <label class="check-row"><input id="fieldcraftCool" type="checkbox"> Cool-Headed Trooper (0 points, once this turning point)</label>
      <div class="field" id="fieldcraftDamage"><label for="fieldcraftWounds">NPO wounds remaining after resolving Shoot on tabletop</label><select id="fieldcraftWounds">${Array.from({length:n.wounds+1},(_,w)=>`<option value="${w}"${w===n.wounds?' selected':''}>${w}</option>`).join('')}</select></div>
      <p class="muted">Confirm ready status (or Issue Mission), Control Range, valid targets, movement, order and visibility. Shoot can change order and can only target this NPO; use point-blank Guard hit penalty if applicable. Reposition cannot be repeated this turning point. Dash and Reposition cannot finish closer to the NPO or enemy drop zone except wholly within your drop zone; ignore Wall terrain for that check and do not teleport. Resolve all shooting, incapacitation and reanimation rules on the tabletop before recording wounds.</p>
      <label class="check-row"><input id="fieldcraftConfirmed" type="checkbox"> I resolved the free action and all tabletop consequences</label>
      <div class="wizard-actions"><button class="btn ghost" id="fieldcraftBack">Back</button><button class="btn primary" id="fieldcraftCommit" disabled>Record Interruption</button></div>`);
    const actor=$('#fieldcraftOperative'),action=$('#fieldcraftAction'),cool=$('#fieldcraftCool'),btn=$('#fieldcraftCommit');
    const update=()=>{
      const canCool=actor.value.startsWith('trooper-')&&!record.coolHeadedUsed;
      cool.disabled=!canCool;if(!canCool)cool.checked=false;
      $('#fieldcraftDamage').hidden=action.value!=='shoot';
      const repositionAlreadyUsed=(record.repositionUsedIds||[]).includes(actor.value)
        ||(state.activationHistory||[]).some(item=>item.side==='player'&&item.label===playerName(actor.value)
          &&(item.actions||[]).some(performed=>performed.id==='move'));
      btn.disabled=!candidates.includes(actor.value)||!$('#fieldcraftConfirmed').checked
        ||action.value==='move'&&repositionAlreadyUsed
        ||!(cool.checked||(record.points===null?1:record.points)>0);
    };
    [actor,action,cool,$('#fieldcraftConfirmed'),$('#fieldcraftVoxReady')].filter(Boolean).forEach(control=>control.addEventListener('change',update));
    $('#fieldcraftBack').onclick=()=>renderNpoActionResult(n,actionRecord,Boolean(actionRecord.endsActivation));
    btn.onclick=()=>{
      if(btn.disabled||!spectreMayInterruptNpo(n,activation))return;
      const id=actor.value,chosen=action.value,useCool=cool.checked;
      if(!candidates.includes(id)||!['shoot','dash','move'].includes(chosen))return;
      if(record.points===null)record.points=$('#fieldcraftVoxReady')?.checked?2:1;
      if(useCool){if(record.coolHeadedUsed||!id.startsWith('trooper-'))return;record.coolHeadedUsed=true;}
      else{if(record.points<1)return;record.points--;}
      record.usedOperativeIds.push(id);
      record.interruptedEnemyActivationIds.push(activation.activationId);
      if(record.issuedOperativeIds.includes(id)){
        record.issuedOperativeIds=record.issuedOperativeIds.filter(item=>item!==id);
        record.counteractProhibitedIds=[...(record.counteractProhibitedIds||[]),id];
      }
      if(chosen==='move')record.repositionUsedIds=[...(record.repositionUsedIds||[]),id];
      if(chosen==='shoot'){
        const wounds=Math.max(0,Math.min(n.wounds,Number($('#fieldcraftWounds').value)));
        n.wounds=wounds;
        if(!wounds){n.ready=false;n.deployed=false;n.battlefieldState='out-of-action';}
      }
      reconCombatMeasurement=null;
      activation.lastFieldcraftInterrupt={operativeId:id,actionId:chosen,npoId:n.id};
      log(`${playerName(id)} interrupted ${npoName(n)} with a free ${chosen==='move'?'Reposition':chosen==='dash'?'Dash':'Shoot'} (${record.points} Fieldcraft points remain).`);
      save();
      const token=state;
      const valid=()=>state===token&&state.lastActivation===activation&&activation.lastFieldcraftInterrupt?.operativeId===id;
      const resume=()=>renderNpoActionResult(n,actionRecord,Boolean(actionRecord.endsActivation));
      if(chosen!=='shoot'&&scanCompletedMovement('player',id,valid,resume))return;
      resume();
    };
    update();
  }
  function continueSoloNpoActivation(){
    const activation=state.lastActivation,n=state.roster.find(item=>item.id===activation?.npoId);
    if(!activation||activation.committed)return;
    if(activation.pendingFollowUpAction?.movementCommitted){continueGuaranteedNpoFollowUp();return;}
    if(activation.awaitingActionResult&&ROUTINE_NPO_MOVEMENT_ACTIONS.has(activation.awaitingActionResult.id)){
      const record=activation.awaitingActionResult;
      activation.awaitingActionResult=null;
      activation.autoTransitionAnnouncement=`${conciseNpoActionName(record)} completed. ${activation.remainingAp} AP remaining. Continuing activation.`;
      save();
      if(activation.remainingAp<=0||activation.completed){completeNpoActivation();return;}
    }
    if(activation.completed)return;
    if(!n||n.wounds<=0||!n.deployed||!n.ready){completeNpoActivation();return;}
    if(activation.awaitingActionResult){renderNpoActionResult(n,activation.awaitingActionResult,Boolean(activation.awaitingActionResult.endsActivation));return;}
    if(activation.pendingAction&&normalizeUnknownAttackMovement(activation)){
      save();runNpoPrompt(n,0,{},activation.questionHistory||[]);return;
    }
    if(activation.pendingAction){resolveNpoAction(n,activation.pendingAction);return;}
    if(activation.remainingAp<=0){completeNpoActivation();return;}
    const available=recommendedNpoActions(n,activation.currentContext||{}).filter(name=>!(activation.declinedActionIds||[]).includes(npoActionId(name)));
    if(!available.length&&!reconTrackingEnabled()){renderNpoActivationEnd(n,'No useful actions remain.');return;}
    // Reassess remaining AP from a real camera capture, never a projected second move.
    if(reconTrackingEnabled()&&reconContinuation?.token===state&&reconContinuation.activationId===activation.activationId){
      reconContinuation=null;
      try{if(showReconTracking(n))return;}catch(error){recordReconLaunchError(error);}
    }
    if(reconApprovedPlan?.token===state&&reconApprovedPlan.npoId===n.id){runNpoPrompt(n,0,{},activation.questionHistory||[]);return;}
    if(tryAutoRecon(n))return;
    runNpoPrompt(n,0,{},activation.questionHistory||[]);
  }

  function normalizeUnknownAttackMovement(activation){
    if(!npoActionChangesContext(activation.pendingAction?.id))return false;
    if(attackAvailabilityForMovementIntent(activation,activation.movementIntent)!==null)return false;
    console.warn(`Restored ${activation.pendingAction.id} was blocked before its current-position attack check.`);
    const history=activation.questionHistory||[];
    let movementIndex=-1;
    for(let index=history.length-1;index>=0;index--){
      if(history[index].movementIntentId===activation.movementIntent?.id){movementIndex=index;break;}
    }
    activation.questionHistory=movementIndex<0?history:history.slice(0,movementIndex);
    activation.pendingAction=null;activation.pendingFollowUpAction=null;activation.movementIntent=null;
    return true;
  }

  function continueGuaranteedNpoFollowUp(){
    const activation=state.lastActivation,followUp=activation?.pendingFollowUpAction;
    const n=state.roster.find(item=>item.id===activation?.npoId);
    if(!activation||!followUp||followUp.activationId!==activation.activationId||followUp.movementCommitted!==true||!n)return false;
    const actionId=followUp.actionId,alreadyCompleted=(activation.completedActionIds||[]).includes(actionId);
    const actionName=recommendedNpoActions(n,activation.currentContext||{}).find(name=>npoActionId(name)===actionId);
    const apCost=npoActionCost(n,actionId);
    if(alreadyCompleted||!actionName||apCost===null||apCost>activation.remainingAp){
      activation.pendingFollowUpAction=null;activation.movementIntent=null;
      activation.autoTransitionAnnouncement=`The planned ${actionId==='fight'?'Fight':'Shoot'} is no longer available. Reevaluate the NPO’s remaining actions.`;
      save();showToast(activation.autoTransitionAnnouncement);runNpoPrompt(n,0,{},activation.questionHistory||[]);return false;
    }
    if(actionId==='shoot')activation.currentContext.hasValidShootTarget=true;
    if(actionId==='fight')activation.currentContext.hasValidFightTarget=true;
    activation.pendingAction={id:actionId,name:actionName,apCost,decisionPass:activation.decisionPass};
    activation.pendingFollowUpAction=null;activation.movementIntent=null;
    activation.answers={action:actionName};
    activation.questionHistory=[...(activation.questionHistory||[]),{action:actionName,type:'selected',question:conciseNpoActionName({id:actionId,name:actionName})}];
    save();resolveNpoAction(n,activation.pendingAction);return true;
  }

  function canCommitNpoAction(actionId,apCost){
    const activation=state.lastActivation,n=state.roster.find(item=>item.id===activation?.npoId),pending=activation?.pendingAction;
    return Boolean(activation&&n&&!activation.committed&&!activation.completed&&pending?.id===actionId
      &&pending.decisionPass===activation.decisionPass&&Number.isFinite(apCost)&&apCost>=0&&apCost<=activation.remainingAp
      &&!(activation.completedActionIds||[]).includes(actionId));
  }

  function scheduleNpoActionTransition(activation,npoId,transitionMode){
    requestAnimationFrame(()=>{
      const current=state.lastActivation;
      if(current!==activation||current.activationId!==activation.activationId||current.npoId!==npoId||state.activeNpoId!==npoId||current.committed)return;
      if(transitionMode===NPO_ACTION_TRANSITIONS.COMPLETE_ACTIVATION||current.remainingAp<=0||current.completed){completeNpoActivation();return;}
      continueNpoActivation();
    });
  }

  function commitNpoAction({actionId,actionName,apCost,result=null,changesPosition=false,endsActivation=false,attackSummary=null,attackSummaries=null,transitionMode=NPO_ACTION_TRANSITIONS.ACKNOWLEDGE}){
    const activation=state.lastActivation,n=state.roster.find(item=>item.id===activation?.npoId);
    if(!canCommitNpoAction(actionId,apCost))return false;
    if(reconDisplayPlan){reconDisplayPlan=null;window.TombWorldReconTracking?.clearPreview();}
    const before=activation.remainingAp;
    activation.remainingAp=Math.max(0,before-apCost);
    activation.completedActionIds=[...(activation.completedActionIds||[]),actionId];
    activation.actionSequence=(activation.actionSequence||0)+1;
    if(activation.reconShotIntent!==activation.actionSequence||activation.remainingAp<=0)activation.reconShotIntent=null;
    const allAttackSummaries=Array.isArray(attackSummaries)?attackSummaries:attackSummary?[attackSummary]:[];
    const record={sequence:activation.actionSequence,id:actionId,name:actionName,apCost,apBefore:before,apRemaining:activation.remainingAp,result,
      ...(allAttackSummaries.length?{attackSummary:attackSummary||allAttackSummaries.at(-1),attackSummaries:allAttackSummaries}:{})};
    activation.resolvedActions=[...(activation.resolvedActions||[]),record];
    recordBattleRecap('npo',activation,record,n.id,npoName(n),['reposition','dash','charge','fall-back','fallBack'].includes(actionId));
    activation.attackPerformed=activation.attackPerformed||actionId==='shoot'||actionId==='fight';
    activation.fightPerformed=activation.fightPerformed||actionId==='fight';
    activation.pendingAction=null;activation.combatDraft=null;activation.attackResolved=false;activation.attackRequired=false;
    activation.specialActionResolved=false;activation.specialActionResult=null;
    activation.decisionPass++;
    activation.declinedActionIds=[];
    activation.declinedMovementIntentIds=[];
    activation.questionHistory=[];
    const continuedMovementIntent=changesPosition&&actionId==='reposition'&&activation.remainingAp>0&&npoBehavior(n)?.orderRule&&!activation.pendingFollowUpAction&&activation.movementIntent
      ? {...activation.movementIntent,id:`dash-complete-${activation.movementIntent.id}`,actionId:'dash',completesMovementIntentId:activation.movementIntent.id,movementActionCommitted:true}
      : null;
    if(changesPosition)activation.currentContext={inEnemyControlRange:null,hasValidShootTarget:null,hasValidFightTarget:null};
    if(changesPosition&&activation.pendingFollowUpAction?.movementActionId===actionId)activation.pendingFollowUpAction={...activation.pendingFollowUpAction,movementCommitted:true,decisionPass:activation.decisionPass};
    else if(changesPosition)activation.movementIntent=continuedMovementIntent;
    state.npoAttackTargetId=null;state.npoAttackSummary=null;
    const journalAction=['reposition','dash'].includes(actionId)?npoMovementInstruction(n,actionName):actionName;
    log(`${npoName(n)} completed ${journalAction}. ${activation.remainingAp} AP remaining.`);
    // Record the lethal action before ending the activation, even with AP left.
    if(state.playerRoster.length&&livingPlayerOperativeCount()===0){
      activation.completed=true;
      void completeNpoActivation();
      return true;
    }
    // Pause automated NPO continuation after an Engage-order action to allow a
    // rules-legal Spectre Fieldcraft interruption without changing the NPO's
    // saved activation, remaining AP, AI target or action history.
    const offerFieldcraft=!isPvpMode()&&isSpectrePlayerTeam()&&n.order==='Engage'
      &&n.wounds>0&&spectreFieldcraftCandidates().length>0
      &&!spectreFieldcraftRecord().interruptedEnemyActivationIds.includes(activation.activationId)
      &&(spectreFieldcraftRecord().points===null||spectreFieldcraftRecord().points>0
        ||!spectreFieldcraftRecord().coolHeadedUsed&&spectreFieldcraftCandidates().some(id=>id.startsWith('trooper-')));
    if(transitionMode===NPO_ACTION_TRANSITIONS.ACKNOWLEDGE||offerFieldcraft){
      activation.awaitingActionResult={...record,endsActivation};
      if(endsActivation)activation.completed=true;
      save();renderNpoActionResult(n,record,endsActivation);
      return true;
    }
    activation.awaitingActionResult=null;
    activation.autoTransitionAnnouncement=`${conciseNpoActionName(record)} completed. ${activation.remainingAp} AP remaining. Continuing activation.`;
    if(endsActivation)activation.completed=true;
    save();
    scheduleNpoActionTransition(activation,n.id,transitionMode);
    return true;
  }

  function renderNpoActionResult(n,record,endsActivation=false){
    const activation=state.lastActivation,canContinue=!endsActivation&&n.wounds>0&&activation.remainingAp>0;
    const history=activation.resolvedActions.map(action=>escapeHtml(conciseNpoActionName(action))).join(', ');
    const fieldcraftButton=spectreMayInterruptNpo(n,activation)?'<button class="btn secondary" id="spectreFieldcraftInterrupt">Elite Fieldcraft · Interrupt</button>':'';
    modalBody.innerHTML=`<div class="modal-inner ai-result"><div class="ai-result-title"><div><h2>${escapeHtml(npoName(n))}</h2><p>${escapeHtml(n.type)}</p></div></div><div class="summary-box"><strong>${escapeHtml(conciseNpoActionName(record))} completed</strong><p>AP: ${record.apBefore} → ${record.apRemaining} · ${record.apCost} AP spent</p>${record.result?`<p>${escapeHtml(typeof record.result==='string'?record.result:record.result.summary||'Action resolved.')}</p>`:''}<p><strong>Completed actions:</strong> ${history}</p></div><div class="wizard-actions">${fieldcraftButton}<button class="btn primary" id="continueNpoActivation">${canContinue?'Continue Activation':'Complete Activation'}</button></div></div>`;
    if(!modal.open)modal.showModal();
    focusInitialDialogControl(modal);
    $('#spectreFieldcraftInterrupt')?.addEventListener('click',()=>showSpectreFieldcraftInterrupt(n,record));
    $('#continueNpoActivation').onclick=()=>{const button=$('#continueNpoActivation');button.disabled=true;activation.awaitingActionResult=null;save();if(canContinue)continueNpoActivation();else completeNpoActivation();};
  }

  function renderNpoActivationEnd(n,message){
    if(reconTrackingEnabled()){finishReconPass(n);return;}
    const remaining=state.lastActivation.remainingAp;
    modalBody.innerHTML=`<div class="modal-inner ai-result"><h2>${escapeHtml(npoName(n))}</h2><div class="summary-box"><strong>${escapeHtml(message)}</strong>${remaining?`<p>${remaining} AP remain${remaining===1?'s':''} unused.</p>`:''}</div><div class="wizard-actions"><button class="btn primary" id="finishNpoActivation">Complete Activation</button></div></div>`;
    if(!modal.open)modal.showModal();
    focusInitialDialogControl(modal);
    $('#finishNpoActivation').onclick=()=>{const button=$('#finishNpoActivation');button.disabled=true;completeNpoActivation();};
  }

  function npoSpecialAction(n,actionName){
    const id=npoActionId(actionName);
    return (npoDefinition(n.type)?.actions||[]).find(action=>action.id===id)||null;
  }
  function npoSpecialActionDescription(action){
    if(action.id==='geomantic-disturbance')return `<ol><li>Choose a terrain point the Geomancer can see within 8 inches.</li><li>Select every operative within 2 inches of that point.</li><li>The Guide automatically rolls 2D6 separately for each and resolves the damage. If the total is higher than its remaining wounds, deal damage equal to the difference.</li></ol><p>Cannot be used while the Geomancer has a Conceal order or is in enemy control range.</p>`;
    const paragraphs={
      'canoptek-control':['Choose a visible friendly Canoptek within 6 inches. It immediately performs one free 1 AP action. Any movement from that action is limited to 2 inches.','Cannot be used while the Geomancer is in enemy control range or during a counteraction.'],
      'molecular-breach':['Choose a visible friendly Canoptek Circle NPO within 6 inches. During its next movement action, remove it and set it up instead of moving normally.','Use its Move distance, or 3 inches for Dash. In close quarters it can pass through Walls. Only Charge may end in enemy control range.'],
      overcharge:['Choose another visible friendly Canoptek within 3 inches. It gets 1 extra AP in its next activation (+1 APL).','Cannot be used while the Accelerator is in enemy control range.'],
      'cranial-overload':['Choose a visible Player operative within 3 inches. It gets 1 fewer AP in its next activation, to a minimum of 1 (-1 APL).','Cannot be used while the Accelerator is in enemy control range.'],
      'nanoscarab-beam':['Choose a visible wounded Canoptek Circle NPO within 6 inches. The Guide automatically rolls 3D3 and restores that many wounds, up to its maximum.','It cannot target an incapacitated NPO or one saved by Reanimate this turning point.']
    };
    return (paragraphs[action.id]||[action.description]).map(text=>`<p>${escapeHtml(presentSideTerminology(text))}</p>`).join('');
  }
  function resolveNpoSpecialAction(n,decision,answers,questionHistory){
    const action=npoSpecialAction(n,decision.action);
    if(!action){completeNpoActivation();return;}
    const friendlies=action.target?.side==='enemy'?[]:eligibleNpoSpecialActionTargets(n,action);
    const friendlyOptions=friendlies.map(target=>`<option value="${escapeHtml(target.id)}">${escapeHtml(npoName(target))}</option>`).join('');
    const enemyOptions=(action.target?.side==='enemy'?eligibleNpoSpecialActionTargets(n,action):[]).map(target=>`<option value="${escapeHtml(target.id)}">${escapeHtml(playerTargetLabel(target.id))}</option>`).join('');
    const targetOptions=action.target?.side==='enemy'?enemyOptions:friendlyOptions;
    const targetLabel=action.target?.side==='enemy'?`${playerSideLabel()} operative`:`Friendly ${opponentSingularLabel()}`;
    if(action.id==='geomantic-disturbance'){
      const affected=[...sortedNposForDisplay(activeNpos()),...inPlayLivingPlayerOperativeIds().map(id=>({id:`player:${id}`,label:playerTargetLabel(id),ariaLabel:playerTargetAriaLabel(id)}))];
      showModal(action.name,`<p>Choose a visible terrain point within 8 inches, then select every operative within 2 inches of it.</p><div class="checklist">${affected.map(target=>`<label class="check-row"><input type="checkbox" data-disturbance-target="${escapeHtml(target.id)}"${target.ariaLabel?` aria-label="${escapeHtml(target.ariaLabel)}"`:''}><span>${escapeHtml(target.label||npoName(target))}</span></label>`).join('')}</div><div class="wizard-actions"><button class="btn ghost" id="cancelSpecialAction">Cancel</button><button class="btn primary" id="confirmSpecialAction">Roll Damage</button></div>`);
      $('#cancelSpecialAction').onclick=()=>{if(isPvpMode()){state.lastActivation.pendingAction=null;save();renderHumanNpoActionPicker(n);}else resolveNpoAction(n,state.lastActivation.pendingAction);};
      $('#confirmSpecialAction').onclick=async()=>{
        const button=$('#confirmSpecialAction');
        if(!canCommitNpoAction(action.id,npoActionCost(n,action.id)))return;
        button.disabled=true;
        const selected=$$('[data-disturbance-target]:checked').map(input=>input.dataset.disturbanceTarget);
        if(state.lastActivation?.pendingAction){state.lastActivation.pendingAction.selectedTargets=[...selected];save();}
        const restoredResolution=state.lastActivation?.pendingAction?.resolvedResult;
        if(restoredResolution){finishNpoSpecialAction(n,action,restoredResolution,decision,answers,questionHistory);return;}
        const targets=selected.map(id=>id.startsWith('player:')?livePlayerOperative(id.slice(7)):state.roster.find(item=>item.id===id)).filter(Boolean);
        let committedRolls;
        try{
          const pendingAction=state.lastActivation?.pendingAction;
          const savedRolls=pendingAction?.diceResults&&typeof pendingAction.diceResults==='object'?pendingAction.diceResults:{};
          committedRolls=[];
          for(const target of targets){
            const targetId=selected[targets.indexOf(target)],label=targetId.startsWith('player:')?playerName(target.id):npoName(target);
            let dice=savedRolls[targetId];
            if(!Array.isArray(dice)||dice.length!==2||dice.some(value=>!Number.isInteger(value)||value<1||value>6)){
              const requestKey=diceRequestKey('npo-activation',n.id,'geomantic-disturbance',targetId);
              if(state.pendingDice?.status==='committed'&&state.pendingDice.requestKey!==requestKey)acknowledgeCurrentDiceRequest();
              dice=await requestDiceResults({count:2,sides:6,title:'GEOMANTIC DISTURBANCE',instruction:'Roll 2D6 for this operative and enter both results.',rollerLabel:label,requestKey,resumeKind:'npo-special-action',resumeData:{npoId:n.id,actionId:action.id,targetId}});
              savedRolls[targetId]=dice;
              if(pendingAction)pendingAction.diceResults=savedRolls;
              save();
            }
            committedRolls.push(dice);
          }
        }catch(error){
          console.error('[Geomantic Disturbance Dice]',error);
          button.disabled=false;
          return;
        }
        const results=resolveGeomanticDisturbance(targets,operative=>committedRolls[targets.indexOf(operative)]);
        results.forEach(result=>{
          const targetId=selected[results.indexOf(result)],target=targets[results.indexOf(result)],before=target.wounds;
          if(targetId.startsWith('player:'))state.playerWounds[target.id]=Math.max(0,before-result.damage);
          else {target.wounds=Math.max(0,before-result.damage);if(!target.wounds){target.ready=false;target.deployed=false;target.battlefieldState='out-of-action';}}
          log(`${npoName(n)} used Geomantic Disturbance on ${targetId.startsWith('player:')?playerName(target.id):npoName(target)}: ${result.dice.join('+')}=${result.total}; ${result.damage} damage.`);
        });
        const resolvedResult={targets:selected,results};
        if(state.lastActivation?.pendingAction)state.lastActivation.pendingAction.resolvedResult=resolvedResult;
        save();acknowledgeCurrentDiceRequest();
        finishNpoSpecialAction(n,action,resolvedResult,decision,answers,questionHistory);
      };
      return;
    }
    const confirmation=action.id==='molecular-breach'?`I confirmed that this ${opponentSingularLabel()} can be placed as instructed.`:'I confirmed that this target is visible and within range.';
    const buttonLabels={'canoptek-control':'Use Canoptek Control','molecular-breach':'Apply Molecular Breach',overcharge:'Use Overcharge','cranial-overload':'Use Cranial Overload','nanoscarab-beam':'Roll Healing'};
    showModal(action.name,`${npoSpecialActionDescription(action)}<div class="field"><label for="specialActionTarget">${targetLabel}</label><select id="specialActionTarget"><option value="">Select operative…</option>${targetOptions}</select></div>${action.id==='canoptek-control'?'<div class="field"><label for="freeActionChoice">Choose the free 1 AP action</label><select id="freeActionChoice"><option>Reposition</option><option>Dash</option><option>Charge</option><option>Shoot</option><option>Fight</option><option>Mission action</option></select></div>':''}<label class="check-row" for="specialRangeConfirmed"><input id="specialRangeConfirmed" type="checkbox"><span>${escapeHtml(confirmation)}</span></label><div class="wizard-actions"><button class="btn ghost" id="cancelSpecialAction">Cancel</button><button class="btn primary" id="confirmSpecialAction" disabled>${escapeHtml(buttonLabels[action.id]||`Use ${action.name}`)}</button></div>`);
    const update=()=>{$('#confirmSpecialAction').disabled=!$('#specialActionTarget').value||!$('#specialRangeConfirmed').checked;};
    $('#specialActionTarget').onchange=update;$('#specialRangeConfirmed').onchange=update;
    $('#cancelSpecialAction').onclick=()=>{if(isPvpMode()){state.lastActivation.pendingAction=null;save();renderHumanNpoActionPicker(n);}else resolveNpoAction(n,state.lastActivation.pendingAction);};
    $('#confirmSpecialAction').onclick=async()=>{
      const button=$('#confirmSpecialAction');
      if(!canCommitNpoAction(action.id,npoActionCost(n,action.id)))return;
      button.disabled=true;
      const targetId=$('#specialActionTarget').value;
      const target=action.target?.side==='enemy'?{id:targetId,name:playerName(targetId),apl:playerDefinition(targetId)?.apl||2}:state.roster.find(item=>item.id===targetId);
      let result={targetId};
      if(action.id==='canoptek-control'){
        const freeAction=$('#freeActionChoice').value;
        result={...result,freeAction,maxMove:2,preservedReady:target.ready};
        if(['Reposition','Dash','Charge'].includes(freeAction))result.molecularBreach=consumeMolecularBreach(target.id,freeAction);
      }
      if(action.id==='molecular-breach')result.applied=applyMolecularBreach(n.id,target.id);
      if(action.id==='overcharge')result.applied=applyTemporaryAplModifier({sourceId:n.id,targetId:target.id,ruleId:'overcharge',amount:1});
      if(action.id==='cranial-overload')result.applied=applyTemporaryAplModifier({sourceId:n.id,targetId:target.id,ruleId:'cranial-overload',amount:-1});
      if(action.id==='nanoscarab-beam'){
        try{
          const pendingAction=state.lastActivation?.pendingAction;
          if(pendingAction){pendingAction.targetId=targetId;save();}
          if(pendingAction?.resolvedResult)result=pendingAction.resolvedResult;
          else{
            const requestKey=diceRequestKey('npo-activation',n.id,'nanoscarab-beam',targetId);
            const dice=await requestDiceResults({count:3,sides:3,title:'NANOSCARAB BEAM',instruction:'Roll 3D3 on the tabletop and enter each result.',rollerLabel:npoName(target),requestKey,resumeKind:'npo-special-action',resumeData:{npoId:n.id,actionId:action.id,targetId}});
            result=useNanoscarabBeam(target,dice);
            if(result){pendingAction.diceResults={healing:[...dice]};pendingAction.resolvedResult=result;save();acknowledgeDiceRequest(requestKey);}
          }
        }catch(error){
          console.error('[Nanoscarab Beam Dice]',error);
          button.disabled=false;
          return;
        }
      }
      if(!result){button.disabled=false;showToast('That action is no longer legal.');return;}
      if(result?.applied===false){
        button.disabled=false;
        showToast(`${action.name} could not be applied. No AP was spent.`);
        if(isPvpMode()){state.lastActivation.pendingAction=null;save();renderHumanNpoActionPicker(n);}
        return;
      }
      const targetName=action.target?.side==='enemy'?playerName(targetId):npoName(target);
      log(`${npoName(n)} used ${action.name} on ${targetName}${action.id==='canoptek-control'?` for a free ${result.freeAction} (maximum 2 inches of movement)`:''}.`);
      finishNpoSpecialAction(n,action,result,decision,answers,questionHistory);
    };
  }
  function finishNpoSpecialAction(n,action,result,decision,answers,questionHistory){
    if(action.oncePerTurningPoint)state.npoRuleState.oncePerTurningPoint[action.id]=state.turningPoint;
    commitNpoAction({actionId:action.id,actionName:action.name,apCost:npoActionCost(n,action.id),result,changesPosition:Boolean(action.changesPosition||action.materiallyChangesContext)});
  }

  function resolveNpo(n,c,questionHistory=[],reconTargetId=null,movementConfirmed=false){
    state.npoAttackTargetId=reconTargetId&&eligibleNpoAttackTargets().includes(reconTargetId)?reconTargetId:null;
    const decision=chooseNpoDecision(n,c);
    const id=npoActionId(decision.action),cost=npoActionCost(n,id);
    if(cost===null||cost>state.lastActivation.remainingAp){showToast('That action is no longer legal.');continueNpoActivation();return;}
    state.lastActivation={...state.lastActivation,npoId:n.id,name:npoName(n),...decision,answers:c,questionHistory,pendingAction:{id,name:decision.action,apCost:cost,decisionPass:state.lastActivation.decisionPass,...(['shoot','fight'].includes(id)&&reconTargetId?{reconTargetId}: {})},targetConfirmed:false,attackResolved:false,committed:false};
    save();resolveNpoAction(n,state.lastActivation.pendingAction,movementConfirmed,reconTargetId);
  }

  function backFromNpoMovementConfirmation(n){
    if(isPvpMode()){
      state.lastActivation.pendingAction=null;
      save();renderHumanNpoActionPicker(n);
      return;
    }
    const activation=state.lastActivation,history=activation?.questionHistory||[];
    const selected=history[history.length-1],previous=history[history.length-2];
    if(!activation?.pendingAction||selected?.type!=='selected'||!previous||previous.answer!==true)return;
    const earlierHistory=history.slice(0,-2);
    reconDisplayPlan=null;window.TombWorldReconTracking?.clearPreview();
    activation.pendingAction=null;
    if(!previous.movementIntentId||activation.movementIntent?.id===previous.movementIntentId)activation.movementIntent=null;
    if(activation.pendingFollowUpAction?.movementActionId===npoActionId(previous.action))activation.pendingFollowUpAction=null;
    activation.currentContext={...previous.contextBefore};
    activation.answers={...previous.answers};
    activation.questionHistory=earlierHistory;
    save();
    runNpoPrompt(n,previous.index,previous.answers,earlierHistory);
    requestAnimationFrame(()=>focusInitialDialogControl(modal));
  }

  function backFromNpoAttackSelection(n){
    if(isPvpMode()){
      state.lastActivation={...state.lastActivation,pendingAction:null,targetConfirmed:false,attackRequired:false,attackResolved:false,combatDraft:null};
      state.npoAttackTargetId=null;state.npoAttackSummary=null;
      save();renderHumanNpoActionPicker(n);
      return;
    }
    const activation=state.lastActivation,history=activation?.questionHistory||[];
    const selected=history[history.length-1],previous=history[history.length-2];
    if(!activation?.pendingAction||selected?.type!=='selected'||!previous||previous.answer!==true)return;
    reconDisplayPlan=null;window.TombWorldReconTracking?.clearPreview();
    activation.pendingAction=null;
    activation.currentContext={...previous.contextBefore};
    activation.answers={...previous.answers};
    activation.questionHistory=history.slice(0,-2);
    state.npoAttackTargetId=null;state.npoAttackSummary=null;
    save();runNpoPrompt(n,0,previous.answers,activation.questionHistory);
    requestAnimationFrame(()=>focusInitialDialogControl(modal));
  }

  function battlefieldReconMarkup(n,kind,action){
    if(!reconTrackingEnabled())return '';
    if(reconDisplayPlan?.token===state&&reconDisplayPlan.npoId===n.id&&reconDisplayPlan.id===npoActionId(action))return '<div class="recon-frame recon-approved" data-recon-plan></div>';
    return `<div data-recon-kind="${kind}" data-recon-actor="${escapeHtml(npoName(n))}" data-recon-action="${escapeHtml(action)}"></div>`;
  }

  function renderNpoMovementConfirmation(n,pendingAction,decision){
    const displayAction=conciseNpoActionName(pendingAction),headingId='activeNpoMovementHeading',instructionId='activeNpoMovementInstruction';
    if(useConciseNpoGuide()){
      const instruction=decision.reason.split('. ')[0].replace(/\.$/,'')+'.';
      const currentAp=state.lastActivation.remainingAp;
      modalBody.innerHTML=`<div class="modal-inner">${renderNpoActivationHeader(n)}<div class="ai-wizard"><div class="npo-question-flow"><section class="npo-question-active npo-question-card--active npo-movement-confirmation npo-concise-movement" aria-labelledby="${headingId}" aria-describedby="${instructionId}"><h3 id="${headingId}">${escapeHtml(displayAction)}</h3><p id="${instructionId}">${escapeHtml(instruction)}</p><div class="npo-compact-ap-cost" role="status">${currentAp} AP → ${currentAp-pendingAction.apCost} AP</div><details class="npo-compact-guidance"><summary>ⓘ Movement rules</summary><p>${escapeHtml(decision.reason)}</p></details>${battlefieldReconMarkup(n,'move',displayAction)}<div class="ai-choice-grid"><button class="ai-choice yes npo-movement-confirm" id="confirmNpoMovement"><strong>Movement Complete</strong></button></div></section></div>${renderNpoGuideFooter()}</div></div>`;
      if(!modal.open)modal.showModal();
      modal.setAttribute('aria-labelledby','activeNpoQuestionHeading');
      modal.setAttribute('tabindex','-1');
      $('[data-close]',modal).onclick=closeModal;
      $('#aiBack').onclick=()=>backFromNpoMovementConfirmation(n);
      requestAnimationFrame(()=>focusInitialDialogControl(modal));
      return;
    }
    modalBody.innerHTML=`<div class="modal-inner">${renderNpoActivationHeader(n)}<div class="ai-wizard"><div class="npo-question-flow"><section class="npo-question-active npo-question-card--active npo-movement-confirmation" aria-labelledby="${headingId}" aria-describedby="${instructionId}"><h3 id="${headingId}">${escapeHtml(displayAction)}</h3><p id="${instructionId}">${escapeHtml(decision.reason)}</p><p class="npo-movement-cost">Costs ${pendingAction.apCost} AP (${state.lastActivation.remainingAp} AP to ${state.lastActivation.remainingAp-pendingAction.apCost} AP)</p>${battlefieldReconMarkup(n,'move',displayAction)}<div class="ai-choice-grid"><button class="ai-choice yes npo-movement-confirm" id="confirmNpoMovement"><strong>Confirm ${escapeHtml(displayAction)} Complete</strong></button></div></section></div>${renderNpoGuideFooter()}</div></div>`;
    if(!modal.open)modal.showModal();
    modal.setAttribute('aria-labelledby','activeNpoQuestionHeading');
    modal.setAttribute('tabindex','-1');
    $('[data-close]',modal).onclick=closeModal;
    $('#aiBack').onclick=()=>backFromNpoMovementConfirmation(n);
    requestAnimationFrame(()=>focusInitialDialogControl(modal));
  }

  function commitConfirmedNpoMovement(n,pendingAction,decision){
    if(!canCommitNpoAction(pendingAction.id,pendingAction.apCost))return false;
    const effect=consumeMolecularBreach(n.id,pendingAction.id==='fall-back'?'Fall Back':pendingAction.name.split(' ')[0]);
    const finalApDash=pendingAction.id==='dash'&&state.lastActivation.remainingAp===pendingAction.apCost&&!state.lastActivation.pendingFollowUpAction&&!isPvpMode();
    return commitNpoAction({actionId:pendingAction.id,actionName:pendingAction.name,apCost:pendingAction.apCost,result:effect||decision.reason,changesPosition:true,endsActivation:finalApDash,transitionMode:finalApDash?NPO_ACTION_TRANSITIONS.COMPLETE_ACTIVATION:NPO_ACTION_TRANSITIONS.AUTO_CONTINUE});
  }

  // Provenance belongs to the pending attack, not to a transient photo overlay.
  // Recover v47 approvals from the matching overlay when possible; without
  // an authoritative target, a previously approved photo attack must rescan.
  function pendingReconAttack(n,pending=state.lastActivation?.pendingAction){
    const activation=state.lastActivation;
    if(!reconTrackingEnabled()||!pending||!['shoot','fight'].includes(pending.id)||activation?.npoId!==n.id||state.activeNpoId!==n.id)return null;
    if(typeof pending.reconTargetId==='string'&&pending.reconTargetId)return {targetId:pending.reconTargetId};
    const displayed=reconDisplayPlan;
    if(displayed?.token===state&&displayed.npoId===n.id&&displayed.id===pending.id&&displayed.target?.startsWith('p:'))return {targetId:displayed.target.slice(2)};
    if((activation.questionHistory||[]).some(item=>item.question==='Photo recommendation confirmed'&&npoActionId(item.action)===pending.id))return {targetId:null};
    return null;
  }

  function reassessReconAttack(n){
    const activation=state.lastActivation;
    // Do not discard an in-progress combat transaction or pending dice.
    if(activation.combatDraft||state.weaponRuleResolution||state.fightState||state.pendingDice){save();closeModal();render();return;}
    reconApprovedPlan=null;reconDisplayPlan=null;reconContinuation=null;
    window.TombWorldReconTracking?.clearPreview();
    activation.pendingAction=null;activation.targetConfirmed=false;activation.attackRequired=false;activation.attackResolved=false;
    activation.questionHistory=[];activation.answers={};
    activation.currentContext={inEnemyControlRange:null,hasValidShootTarget:null,hasValidFightTarget:null};
    state.npoAttackTargetId=null;state.npoAttackSummary=null;
    save();
    try{if(showReconTracking(n))return;}catch(error){recordReconLaunchError(error);}
    showToast('Recon is unavailable. Use the manual guide to reassess the attack.');
    runNpoPrompt(n,0,{},[]);
  }

  function resolveNpoAction(n,pendingAction,movementConfirmed=false,reconTargetId=null){
    if(!pendingAction||state.lastActivation?.pendingAction?.id!==pendingAction.id)return;
    if(!isPvpMode()&&normalizeUnknownAttackMovement(state.lastActivation)){
      save();runNpoPrompt(n,0,{},state.lastActivation.questionHistory||[]);return;
    }
    const decision=isPvpMode()?humanNpoDecision(n,pendingAction.name):chooseNpoDecision(n,{action:pendingAction.name});
    if(npoSpecialAction(n,pendingAction.name)){resolveNpoSpecialAction(n,decision,state.lastActivation.answers||{},state.lastActivation.questionHistory||[]);return;}
    if(npoActionChangesContext(pendingAction.id)){
      if(movementConfirmed&&reconTrackingEnabled()){commitConfirmedNpoMovement(n,pendingAction,decision);return;}
      renderNpoMovementConfirmation(n,pendingAction,decision);
      $('#confirmNpoMovement').onclick=()=>{const button=$('#confirmNpoMovement');if(!canCommitNpoAction(pendingAction.id,pendingAction.apCost))return;button.disabled=true;
        const token=state,activation=state.lastActivation;
        const valid=()=>state===token&&state.lastActivation===activation&&activation.pendingAction===pendingAction&&canCommitNpoAction(pendingAction.id,pendingAction.apCost);
        const complete=()=>commitConfirmedNpoMovement(n,pendingAction,decision);
        if(scanCompletedMovement('npo',n.id,valid,complete))return;
        complete();};
      return;
    }
    const activation=state.lastActivation;
    const approval=pendingReconAttack(n,pendingAction);
    if(approval&&!activation.attackResolved){
      const targetId=approval.targetId;
      // A confirmed combat with a saved transaction follows the existing
      // resume path, including multi-target weapon sequences.
      const resuming=activation.targetConfirmed&&(activation.combatDraft||state.weaponRuleResolution||state.fightState||state.pendingDice);
      if(!resuming){
        if(!targetId||!eligibleNpoAttackTargets().includes(targetId)||!canCommitNpoAction(pendingAction.id,pendingAction.apCost)){
          reassessReconAttack(n);return;
        }
        pendingAction.reconTargetId=targetId;
        state.npoAttackTargetId=targetId;
        confirmNpoAttackTarget(n,decision,targetId);return;
      }
    }
    renderNpoDecisionResult(n,decision,activation.dice||[],activation.answers||{},Boolean(activation.attackResolved),false,/^(shoot|fight)$/.test(pendingAction.id),Boolean(activation.targetConfirmed),activation.questionHistory||[]);
  }

  function initiativeSummary(dice){
    const crits=dice.filter(d=>d.kind==='crit').length;
    const hits=dice.filter(d=>d.kind==='hit').length;
    const misses=dice.filter(d=>d.kind==='miss').length;
    if(crits===0&&hits===0)return 'Attack missed. No saves or damage required.';
    return `${crits} critical · ${hits} normal · ${misses} miss`;
  }

  function experimentalNpoTargetRosterRail(eligibleTargetIds){
    const selectedId=String(state.npoAttackTargetId||'');
    const items=eligibleTargetIds.map((id,index)=>{
      const selected=id===selectedId;
      const current=Math.max(0,Number(playerCurrentWounds(id)||0));
      const maximum=Number(playerDefinition(id)?.wounds);
      const woundLabel=Number.isFinite(maximum)&&maximum>0?`${current}/${maximum} wounds`:`${current} wounds`;
      return `<button type="button" class="experimental-roster-item npo-target-roster-item${selected?' selected':''}" role="radio" aria-checked="${selected}" tabindex="${selected||(!selectedId&&index===0)?'0':'-1'}" data-npo-target-id="${escapeHtml(id)}" aria-label="${escapeHtml(playerTargetAriaLabel(id))}">
        <span class="experimental-roster-image">${playerRosterPortraitMarkup(id,'experimental-roster-tinted-svg')}</span>
        <span class="experimental-roster-name">${escapeHtml(playerName(id))}</span>
        <span class="npo-target-roster-wounds">${escapeHtml(woundLabel)}</span>
      </button>`;
    }).join('');
    return `<div class="experimental-roster-rail-shell npo-target-roster-shell"><div class="experimental-roster-rail npo-target-roster-rail" role="radiogroup" aria-label="Eligible attack targets">${items}</div></div>`;
  }
  function updateNpoTargetConfirmationAvailability(){
    const targetId=String($('#npoPriorityTarget')?.tagName==='SELECT'?$('#npoPriorityTarget').value:state.npoAttackTargetId||'');
    const button=$('#confirmNpoTarget');
    if(button)button.disabled=!eligibleNpoAttackTargets().includes(targetId||String(state.npoAttackTargetId||''));
  }

  function showNpoTargetRecovery(n,decision){
    const activation=state.lastActivation;
    console.error('[NPO Target] Target confirmation failed because the pending attack was not preserved.',{
      npoId:n.id,pendingAction:activation?.pendingAction,targetId:state.npoAttackTargetId
    });
    modalBody.innerHTML=`<div class="modal-inner"><h2>Target could not be confirmed</h2><div class="summary-box">The attack state was not preserved. No AP, dice, or damage were committed.</div><div class="wizard-actions"><button class="btn primary" id="recoverNpoActivation">Return to ${escapeHtml(opponentSingularLabel())} Activation</button></div></div>`;
    if(!modal.open)modal.showModal();
    $('#recoverNpoActivation').onclick=()=>{
      const current=state.lastActivation;
      state.npoAttackTargetId=null;state.npoAttackSummary=null;state.weaponRuleResolution=null;
      state.lastActivation={...current,pendingAction:null,targetConfirmed:false,attackRequired:false,attackResolved:false,combatDraft:null};
      save();isPvpMode()?renderHumanNpoActionPicker(n):runNpoPrompt(n,0,current?.answers||{},current?.questionHistory||[]);
    };
  }

  function confirmNpoAttackTarget(n,decision,confirmedReconTarget=null){
    const targetControl=$('#npoPriorityTarget');
    const selectedTargetId=String(confirmedReconTarget||(targetControl?.tagName==='SELECT'?targetControl.value:'')||state.npoAttackTargetId||'');
    const eligibleTargetIds=eligibleNpoAttackTargets();
    if(!selectedTargetId||!eligibleTargetIds.includes(selectedTargetId)){
      state.npoAttackTargetId=null;
      state.npoAttackSummary=null;
      save();
      renderNpoDecisionResult(n,decision,[],state.lastActivation?.answers||{},false,false,true,false,state.lastActivation?.questionHistory||[]);
      showToast(`That ${playerSideLabel()} operative is no longer an eligible target. Select another target.`);
      return false;
    }
    const activation=state.lastActivation,pendingAction=activation?.pendingAction;
    if(!pendingAction||!['shoot','fight'].includes(pendingAction.id)){
      showNpoTargetRecovery(n,decision);
      return false;
    }
    state.npoAttackTargetId=selectedTargetId;
    state.npoAttackSummary=null;
    state.lastActivation={...activation,targetConfirmed:true,attackRequired:true,attackResolved:false};
    const history=state.activationHistory.find(item=>item.side==='npo'&&item.label===npoName(n)&&!item.target);
    if(history)history.target=playerName(selectedTargetId);
    log(`${npoName(n)} confirmed ${playerName(selectedTargetId)} as the attack target.`);
    save();
    openNpoCombat(n,decision,[],state.lastActivation.answers||{});
    return true;
  }

  function openNpoCombat(n,decision,resolvedDice=[],answers=state.lastActivation?.answers||{},animate=false){
    showNpoAttackWizard(n,resolvedDice,(summary,attackSummaries=[summary])=>{
      const pending=state.lastActivation?.pendingAction;
      if(pending)commitNpoAction({actionId:pending.id,actionName:pending.name,apCost:pending.apCost,
        result:attackSummaries.map(item=>`${item.targetName} ${item.skipped?'skipped':`${item.damage} damage`}`).join(', '),
        attackSummary:summary,attackSummaries,transitionMode:NPO_ACTION_TRANSITIONS.AUTO_CONTINUE});
    },()=>{
      if(pendingReconAttack(n)){reassessReconAttack(n);return;}
      save();
      renderNpoDecisionResult(n,decision,resolvedDice,answers,false,false,true,false);
    },animate);
  }

  function renderNpoDecisionResult(n,decision,dice,answers,attackResolved,animateDice=true,attackRequired=(decision.action.includes('Fight')||decision.action.includes('Shoot')),targetConfirmed=dice.length>0,questionHistory=state.lastActivation?.questionHistory||[]){
    const eligibleTargetIds=eligibleNpoAttackTargets();
    if(state.npoAttackTargetId&&!eligibleTargetIds.includes(state.npoAttackTargetId)){
      state.npoAttackTargetId=null;
      state.npoAttackSummary=null;
      dice=[];
      attackResolved=false;
      targetConfirmed=false;
    }
    if(!isPvpMode()&&!targetConfirmed&&eligibleTargetIds.length===1)state.npoAttackTargetId=eligibleTargetIds[0];
    state.lastActivation={...state.lastActivation,name:npoName(n),...decision,dice,answers,questionHistory,attackResolved,attackRequired,targetConfirmed};save();
    if(attackRequired&&targetConfirmed&&!attackResolved){
      openNpoCombat(n,decision,dice,answers);
      return;
    }
    const targetOptions=eligibleTargetIds.map(id=>`<option value="${escapeHtml(id)}" ${state.npoAttackTargetId===id?'selected':''}>${escapeHtml(playerTargetLabel(id))}</option>`).join('');
    const targetName=state.npoAttackTargetId?playerTargetLabel(state.npoAttackTargetId):'';
    const useExperimentalTargetRail=usesPlayerPortraitRail()&&attackRequired&&!targetConfirmed&&eligibleTargetIds.length>0;
    const targetField=useExperimentalTargetRail
      ? experimentalNpoTargetRosterRail(eligibleTargetIds)
      : targetConfirmed||(!isPvpMode()&&eligibleTargetIds.length===1)
        ? `<input id="npoPriorityTarget" value="${escapeHtml(targetName)}" readonly>`
        : `<select id="npoPriorityTarget" ${attackResolved?'disabled':''}><option value="" ${state.npoAttackTargetId?'':'selected'}>${isPvpMode()?'Choose an eligible target.':'Select the first operative that matches the priority above.'}</option>${targetOptions}</select>`;
    const targetPriority=!isPvpMode()&&decision.target.length?`<p>Choose the target in this order:</p><ol>${decision.target.map(item=>`<li>${escapeHtml(item)}</li>`).join('')}</ol><p>Randomize only if still tied.</p>`:'';
    const condensedTargetGuide=useConciseNpoGuide()&&attackRequired&&!attackResolved;
    const reasonMarkup=condensedTargetGuide?'':`<p>${escapeHtml(decision.reason)}</p>`;
    const priorityMarkup=condensedTargetGuide
      ? `<p class="npo-compact-target-prompt">Select the highest-priority eligible target.</p><details class="npo-compact-guidance npo-target-priority-details"><summary>ⓘ Target priority &amp; rules</summary>${targetPriority}<p>${escapeHtml(decision.reason)}</p></details>`
      : `${isPvpMode()?'':`<small>TARGET PRIORITY</small>`}${targetPriority}`;
    const attackSummary=attackResolved&&state.npoAttackSummary?{
      ...state.npoAttackSummary,
      side:'player',
      attackType:state.npoAttackSummary.attackType||(decision.action.includes('Fight')?'melee':'shoot')
    }:null;
    const eliminationAction=newlyEliminated(attackSummary)?` Eliminated ${escapeHtml(attackSummary.targetName)}.`:'';
    modalBody.innerHTML=`<div class="modal-inner ai-result">
      <div class="ai-result-title"><div><h2 ${useExperimentalTargetRail?'tabindex="-1" data-dialog-focus':''}>${escapeHtml(npoName(n))}</h2><p>${escapeHtml(n.type)}</p></div></div>
      ${attackRequired&&questionHistory.length?`<div class="npo-question-flow">${renderCompletedNpoQuestions(questionHistory.filter(item=>item.type!=='selected'))}</div>`:''}
      <div class="npo-result-card"><div><small>${isPvpMode()?'SELECTED ACTION':'NEXT ACTION'}</small><strong>${escapeHtml(decision.action)}</strong>${reasonMarkup}<div class="npo-target-priority">${priorityMarkup}${attackRequired?`<div class="field target-selection">${useExperimentalTargetRail?'<p class="npo-target-roster-label">Select Target</p>':'<label for="npoPriorityTarget">Select Target</label>'}${targetField}</div>`:''}</div></div></div>
      ${attackRequired&&!targetConfirmed?battlefieldReconMarkup(n,'attack',decision.action):''}
      ${attackRequired&&!targetConfirmed&&(isPvpMode()||eligibleTargetIds.length>1)?`<button class="btn secondary big-action" id="confirmNpoTarget" ${state.npoAttackTargetId?'':'disabled'}>Confirm Target</button>`:''}
      ${attackRequired&&!targetConfirmed&&!isPvpMode()&&eligibleTargetIds.length===1?`<button class="btn secondary big-action" id="resolveNpoTarget">Resolve Combat</button>`:''}
      ${attackSummary?`${renderEliminationSummary(attackSummary)}<section class="card npo-attack-summary">
        <p class="eyebrow">${escapeHtml(opponentSingularLabel().toUpperCase())} ATTACK SUMMARY</p>
        ${renderAttackSummary(attackSummary)}
        <div class="combat-stage"><small>${escapeHtml(playerSideLabel().toUpperCase())} SAVE ROLL</small><div class="dice-row settled">${attackSummary.saveDice.length?attackSummary.saveDice.map(dieHtml).join(''):'<span class="muted">No save dice rolled</span>'}</div></div>
        <div class="damage-summary">
          <div><small>Unsaved normal hits</small><strong>${attackSummary.normalRemaining}</strong></div>
          <div><small>Unsaved critical hits</small><strong>${attackSummary.critRemaining}</strong></div>
        </div>
      </section><div class="summary-box"><strong>Actions:</strong> ${attackSummary.attackType==='shoot'?'Shooting':'Melee'} attack resolved.${eliminationAction}</div>`:''}
      ${!attackRequired?`<div class="wizard-actions">${isPvpMode()&&npoActionId(decision.action)==='operate-hatch'?'<button class="btn ghost" id="cancelNpoUtilityAction">Back</button>':''}<button class="btn primary" id="completeNpo">Confirm ${escapeHtml(decision.action)} Complete</button></div>`:''}
      ${attackRequired&&!targetConfirmed?renderNpoGuideFooter():''}
    </div>`;
    if(!modal.open)modal.showModal();
    focusInitialDialogControl(modal);
    $('[data-close]',modal)?.addEventListener('click',closeModal);
    $('#aiBack')?.addEventListener('click',()=>backFromNpoAttackSelection(n));
    $('#npoPriorityTarget')?.addEventListener('change',event=>{state.npoAttackTargetId=event.currentTarget.value||null;save();updateNpoTargetConfirmationAvailability();});
    const targetButtons=$$('[data-npo-target-id]',modal);
    if(targetButtons.length){
      const selectTarget=id=>{
        if(!eligibleNpoAttackTargets().includes(id)){
          state.npoAttackTargetId=null;
          save();
          renderNpoDecisionResult(n,decision,[],state.lastActivation?.answers||{},false,false,true,false,state.lastActivation?.questionHistory||[]);
          showToast(`That ${playerSideLabel()} operative is no longer an eligible target. Select another target.`);
          return;
        }
        if(reconDisplayPlan&&reconDisplayPlan.target!=='p:'+id){reconDisplayPlan=null;window.TombWorldReconTracking?.clearPreview();$('[data-recon-plan]',modal)?.remove();}
        state.npoAttackTargetId=id;
        save();
        targetButtons.forEach(button=>{
          const selected=button.dataset.npoTargetId===id;
          button.classList.toggle('selected',selected);
          button.setAttribute('aria-checked',String(selected));
          button.tabIndex=selected?0:-1;
        });
        updateNpoTargetConfirmationAvailability();
      };
      targetButtons.forEach(button=>{
        button.onclick=()=>selectTarget(button.dataset.npoTargetId);
        button.onkeydown=event=>{
          if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
          event.preventDefault();
          const current=targetButtons.indexOf(button);
          const next=event.key==='Home'?0:event.key==='End'?targetButtons.length-1:event.key==='ArrowLeft'?(current-1+targetButtons.length)%targetButtons.length:(current+1)%targetButtons.length;
          const nextButton=targetButtons[next];
          nextButton.focus();
          nextButton.scrollIntoView({block:'nearest',inline:'nearest'});
          selectTarget(nextButton.dataset.npoTargetId);
        };
      });
    }
    const resolveTargetButton=$('#resolveNpoTarget');
    if(resolveTargetButton)resolveTargetButton.onclick=()=>{
      if(resolveTargetButton.disabled)return;
      resolveTargetButton.disabled=true;
      const confirmed=confirmNpoAttackTarget(n,decision);
      if(!confirmed&&resolveTargetButton.isConnected)resolveTargetButton.disabled=false;
    };
    const confirmTargetButton=$('#confirmNpoTarget');
    if(confirmTargetButton)confirmTargetButton.onclick=()=>{
      if(confirmTargetButton.disabled)return;
      confirmTargetButton.disabled=true;
      const confirmed=confirmNpoAttackTarget(n,decision);
      if(!confirmed&&confirmTargetButton.isConnected)confirmTargetButton.disabled=false;
    };
    updateNpoTargetConfirmationAvailability();
    $('#cancelNpoUtilityAction')?.addEventListener('click',()=>backFromNpoAttackSelection(n));

    $('#completeNpo')?.addEventListener('click',()=>{
      const pending=state.lastActivation?.pendingAction;
      if(pending)commitNpoAction({actionId:pending.id,actionName:pending.name,apCost:pending.apCost,result:decision.reason});
    });
  }

  async function completeNpoActivation(){
    if(waitForBattleRecap(()=>void completeNpoActivation()))return;
    const activation=state.lastActivation;
    if(activation?.committed){
      if(!activation.completionHookPending)return;
      closeModal();
      await executeMissionLifecycleHook('onNpoActivationCompleted',{activationId:activation.activationId,operativeId:activation.npoId});
      activation.completionHookPending=false;save();
      if(!checkGameEnd())render();
      return;
    }
    const n=state.roster.find(item=>item.id===activation?.npoId);
    if(!n)return;
    state.lastActivation.committed=true;state.lastActivation.completed=true;state.lastActivation.completionHookPending=true;
    if(state.lastActivation.attackPerformed)setThreat(1,`${npoName(n)} Shoot or Fight`);
    const activationId=state.lastActivation.activationId||missionActivationId('npo',n.id);
    n.ready=false;state.npoActivated++;state.activationNumber++;
    const resolvedActions=[...(state.lastActivation.resolvedActions||[])],attackSummaries=resolvedActions.flatMap(action=>action.attackSummaries||action.attackSummary?[...(action.attackSummaries||[]),...(!action.attackSummaries&&action.attackSummary?[action.attackSummary]:[])]:[]);
    const actionNames=resolvedActions.map(conciseNpoActionName);
    state.activationHistory.unshift({side:'npo',label:npoName(n),action:actionNames.join(', ')||'Pass',actions:resolvedActions,attackSummary:attackSummaries.at(-1)||null,attackSummaries});
    expireActivationEffects(n.id);
    state.activeNpoId=null;advanceAfterActivation('npo');
    log(`${npoName(n)} completed its activation: ${actionNames.join(', ')||'Pass'}.`);
    state.npoAttackTargetId=null;
    state.npoAttackSummary=null;
    save();
    closeModal();
    await executeMissionLifecycleHook('onNpoActivationCompleted',{activationId,operativeId:n.id});
    state.lastActivation.completionHookPending=false;save();
    const gameEnded=checkGameEnd();
    if(!gameEnded)render();
  }


  function applyNpoAttackDamage(n,target,summary){
    if(summary.side==='npo'){
      const friendly=state.roster.find(operative=>operative.id===target.id);
      if(!friendly)return;
      friendly.wounds=Math.max(0,summary.after);
      if(friendly.wounds<=0){friendly.ready=false;friendly.deployed=false;friendly.battlefieldState='out-of-action';}
      log(`${npoName(n)} dealt ${summary.damage} Blast damage to ${npoName(friendly)} (${summary.before} → ${summary.after} wounds).`);
      return;
    }
    state.playerWounds=state.playerWounds||{};
    state.playerWounds[target.id]=summary.after;
    const casualties=new Set(state.playerCasualtyIds||[]);
    const newlyIncapacitated=summary.after<=0&&!casualties.has(target.id);
    if(summary.after<=0){
      casualties.add(target.id);
      if(!state.playerActivatedIds.includes(target.id))state.playerActivatedIds.push(target.id);
    }else{
      casualties.delete(target.id);
    }
    state.playerCasualtyIds=[...casualties];
    state.playerReady=playerOperativesRemaining();
    const normalAfter=summary.dimensionalBanishmentRemainingWounds??summary.after;
    log(`${npoName(n)} dealt ${summary.damage} damage to ${playerName(target.id)} (${summary.before} → ${normalAfter} wounds).`);
    if(summary.dimensionalBanishmentTriggered){
      const outcome=summary.dimensionalBanishmentIncapacitated
        ? `${summary.dimensionalBanishmentRoll} exceeded ${normalAfter} remaining wounds, so ${playerName(target.id)} was incapacitated.`
        : `${playerName(target.id)} survived with ${normalAfter} wounds.`;
      log(`${npoName(n)} rolled ${summary.dimensionalBanishmentRoll} for Dimensional Banishment against ${playerName(target.id)}. ${outcome}`);
    }
    if(newlyIncapacitated)void resolveRewardsOfAnnihilation(n,target,summary);
  }

  function resolveRewardsOfAnnihilation(n,target,summary={}){
    if(!tombWorldEventActive('rewards-of-annihilation')||!['Skorpekh Destroyer','Hexmark Destroyer'].includes(n.type))return false;
    const casualtyWounds=Number(target.maxWounds||playerDefinition(target.id)?.wounds||0),diceCount=casualtyWounds>=12?2:1;
    const identity=summary.transactionId||`${state.turningPoint}:${state.activationNumber}:${n.id}:${target.id}:${state.eventState.rewardsTriggers.length}`;
    const transaction=eventTransaction(`rewards:${identity}:${target.id}`,{definitionId:'rewards-of-annihilation',sourceTransactionId:identity,attackerId:n.id,casualtyId:target.id,casualtyWounds,diceCount,rolls:[],restored:0});
    if(transaction.committed)return false;
    if(!state.eventState.rewardsTriggers.includes(transaction.id))state.eventState.rewardsTriggers.push(transaction.id);
    save();void processRewardsOfAnnihilationQueue();return true;
  }
  async function processRewardsOfAnnihilationQueue(){
    if(rewardsQueueInProgress)return false;
    rewardsQueueInProgress=true;
    try{
      for(const transactionId of state.eventState.rewardsTriggers){
        const transaction=state.eventState.transactions?.[transactionId];
        if(!transaction||transaction.committed)continue;
        const n=state.roster.find(item=>item.id===transaction.attackerId&&item.wounds>0);if(!n)continue;
        transaction.requesting=true;save();
        const requestKey=diceRequestKey('rewards-of-annihilation',transaction.id,n.id,transaction.casualtyId);
        const rolls=await requestDiceResults({count:transaction.diceCount,sides:3,title:'REWARDS OF ANNIHILATION',instruction:`Roll ${transaction.diceCount===2?'2D3':'D3'} to restore the Destroyer’s lost wounds.`,rollerLabel:npoName(n),requestKey,resumeKind:'rewards',resumeData:{transactionId:transaction.id,npoId:n.id,casualtyId:transaction.casualtyId}});
        const before=n.wounds,total=rolls.reduce((sum,value)=>sum+value,0);n.wounds=Math.min(n.maxWounds,n.wounds+total);
        Object.assign(transaction,{rolls:[...rolls],result:total,restored:n.wounds-before,committed:true});delete transaction.requesting;
        log(`Rewards of Annihilation: ${npoName(n)} incapacitated ${playerName(transaction.casualtyId)}, rolled ${rolls.join('+')} and restored ${transaction.restored} wound${transaction.restored===1?'':'s'}.`);
        save();acknowledgeDiceRequest(requestKey);
      }
      render();return true;
    }catch(error){console.error('[Rewards of Annihilation] Dice request failed; healing was not committed.',error);return false;}
    finally{rewardsQueueInProgress=false;}
  }

  // Select only from the equipped profiles. Use mission-specific priorities
  // before comparing likely useful damage (including saves and overkill).
  function chooseNpoAttackProfile(profiles,target,secondaryTargets=[]){
    if(!profiles.length)return -1;
    const enemies=secondaryTargets.filter(item=>item.targetSide!=='npo');
    const allies=secondaryTargets.filter(item=>item.targetSide==='npo');
    const area=p=>weaponHasRule(p,'blast')||weaponHasRule(p,'torrent');
    const preferred=profiles.findIndex(p=>(p.weaponId==='twin-gauss-reapers'&&p.profileId==='sweeping'&&enemies.length>0)
      ||(p.profileId==='living-lightning'&&enemies.length>0&&!allies.length));
    if(preferred>=0)return preferred;
    const usefulDamage=(p,t)=>{
      const dice=p.dice||0,critical=Math.max(0,(7-p.critThreshold)/6),normal=Math.max(0,(p.critThreshold-p.hit)/6);
      const hit=critical+normal,miss=1-hit;
      const reroll=weaponHasRule(p,'ceaseless')?miss*.5:weaponHasRule(p,'relentless')?miss:0;
      const crits=dice*critical*(1+reroll);
      const hits=dice*normal*(1+reroll)+(weaponHasRule(p,'punishing')?(1-Math.pow(1-critical,dice))*Math.min(1,dice*miss):0);
      const piercing=Math.max(0,(p.ap||0)-(t.id==='aegis'?1:0));
      const critPiercing=weaponRuleValue(p,'piercing-crits');
      const saves=Math.max(0,3-piercing-Math.max(0,critPiercing-piercing)*(1-Math.pow(1-critical,dice)))*(7-(Number(t.save)||3))/6;
      const retained=Math.max(0,hits+crits-saves);
      const damage=retained*(hits*p.normal+crits*p.crit)/Math.max(.01,hits+crits)+crits*weaponRuleValue(p,'devastating');
      return Math.min(Number(t.wounds)||0,damage)+(weaponHasRule(p,'stun')?1-Math.pow(1-critical,dice):0);
    };
    let best=-1,score=-Infinity;
    profiles.forEach((p,i)=>{
      // A blast may never endanger an ally when a safe profile is available.
      if(weaponHasRule(p,'blast')&&allies.length&&profiles.some(other=>!area(other)))return;
      // Do not spend a multi-target attack on one target if a focused option
      // is at least as useful. Mission rules take precedence over estimates.
      const value=usefulDamage(p,target)+(area(p)?enemies.reduce((sum,t)=>sum+usefulDamage(p,t),0):0);
      if(value>score+1e-6||(Math.abs(value-score)<=1e-6&&best>=0&&area(profiles[best])&&!area(p))){best=i;score=value;}
    });
    return best>=0?best:0;
  }

  function resolveAutomaticNpoWeapon(n,target,profiles,onChosen,onCancel){
    const canonical=profiles.map(canonicalAttackProfile);
    const area=canonical.find(p=>weaponHasRule(p,'blast')||weaponHasRule(p,'torrent'));
    const choose=(secondary=[],resolution=null)=>{
      const index=chooseNpoAttackProfile(canonical,target,secondary);
      const profile=canonical[index];
      // Keep the confirmed multi-target sequence only if its profile won.
      const keep=resolution&&profile.weaponId===resolution.weaponId&&profile.profileId===resolution.profileKey;
      const finish=()=>{
        state.weaponRuleResolution=keep?{...resolution,evaluatingWeapon:false,continueConfirmed:true}:null;
        onChosen(index);
      };
      if(keep&&weaponHasRule(profile,'seek-light')&&target.order==='Conceal'){
        const resolutionKey=`npo:${state.turningPoint}:${state.activationNumber}:${n.id}:${target.id}:${profile.weaponId}:${profile.profileId}`;
        showSeekLightCheck({target,resolutionKey,onContinue:answer=>{resolution={...resolution,resolutionKey,seekLightAnswer:answer};finish();},onBack:()=>{state.weaponRuleResolution=null;save();onCancel?.();}});
      }else finish();
    };
    if(!area){choose();return;}
    const ruleId=weaponHasRule(area,'blast')?'blast':'torrent';
    const players=inPlayLivingPlayerOperativeIds().map(id=>({id,targetSide:'player',label:playerTargetLabel(id),ariaLabel:playerTargetAriaLabel(id),wounds:playerCurrentWounds(id),save:playerDefinition(id)?.save,inPlay:true}));
    const allies=ruleId==='blast'?activeNpos().map(operative=>({id:operative.id,targetSide:'npo',label:npoName(operative),wounds:operative.wounds,save:operative.save,inPlay:true})):[];
    const candidates=[...players,...allies];
    showSecondaryTargetCheck({ruleId,distance:weaponRuleValue(area,ruleId),attackerSide:'npo',attackerId:n.id,primaryTargetId:target.id,targets:candidates,weaponId:area.weaponId,weaponName:area.weaponName,profileKey:area.profileId,profileName:area.profileName,weaponRules:area.rules,evaluatingWeapon:true,
      onContinue:resolution=>choose(candidates.filter(t=>resolution.secondaryTargetIds.includes(t.id)),resolution),
      onBack:()=>{state.weaponRuleResolution=null;save();onCancel?.();}});
  }

  function showExperimentalNpoWeaponSelection(n,profiles,attackType,selectedIndex,onContinue,onCancel,automatic=false){
    const singleProfile=profiles.length===1;
    const initial=singleProfile?0:selectedIndex>=0?selectedIndex:-1;
    const readOnly=singleProfile||automatic;
    const choices=readOnly?'':profiles.map((weapon,index)=>`<option value="${index}" ${index===initial?'selected':''}>${escapeHtml(canonicalAttackProfile(weapon).name)}</option>`).join('');
    const weaponControl=readOnly
      ? `<div class="field"><label>Weapon</label><div class="readonly-select">${escapeHtml(canonicalAttackProfile(profiles[initial]).name)}</div><input type="hidden" id="experimentalNpoWeaponProfile" value="${initial}"></div>`
      : `<div class="field"><label for="experimentalNpoWeaponProfile">Weapon</label><select id="experimentalNpoWeaponProfile"><option value="" ${initial<0?'selected ':''}disabled>Choose a profile...</option>${choices}</select></div>`;
    showModal(automatic?'NPO Weapon':'Select Weapon',`<p>${automatic?'The NPO selected its weapon profile.':singleProfile?'Only one weapon profile is available for this attack.':'Choose a weapon profile before resolving the attack.'}</p>
      ${weaponControl}
      <div id="experimentalNpoWeaponGuidance" aria-live="polite"></div>
      ${tombWeaponRulesAtSelection()?'<div id="experimentalNpoWeaponRules" aria-live="polite"></div>':''}
      <div class="wizard-actions"><button class="btn ghost" id="cancelExperimentalNpoWeapon">Cancel</button><button class="btn primary" id="confirmExperimentalNpoWeapon" disabled>Continue to Combat</button></div>`);
    const select=$('#experimentalNpoWeaponProfile'),guidance=$('#experimentalNpoWeaponGuidance'),rules=$('#experimentalNpoWeaponRules'),confirm=$('#confirmExperimentalNpoWeapon');
    const updateGuidance=()=>{
      const index=select.value===''?-1:Number(select.value);
      const profile=Number.isInteger(index)&&profiles[index]?canonicalAttackProfile(profiles[index]):null;
      guidance.innerHTML=profile?npoCombatGuidanceHtml(n,{attackType,profile,matchProfile:true}):'';
      if(rules)rules.innerHTML=profile?weaponRulesHtml(profile):'';
      confirm.disabled=!profile;
    };
    if(!readOnly)select.addEventListener('change',updateGuidance);
    $('#cancelExperimentalNpoWeapon').onclick=onCancel;
    confirm.onclick=()=>{
      if(confirm.disabled)return;
      const index=Number(select.value);
      if(select.value!==''&&Number.isInteger(index)&&profiles[index])onContinue(index);
    };
    updateGuidance();
  }

  function showNpoAttackConditionCheck({willBeDone='',enforcerQuestion='',onBack,onContinue}){
    showModal('Attack conditions',`<p class="muted">Confirm the active event conditions before rolling.</p>
      ${willBeDone}${enforcerQuestion}
      <div class="wizard-actions"><button class="btn ghost" id="backNpoAttackConditions">Back</button><button class="btn primary" id="confirmNpoAttackConditions">Continue</button></div>`);
    $('#backNpoAttackConditions').onclick=onBack;
    $('#confirmNpoAttackConditions').onclick=()=>{
      const answers={};
      if(willBeDone)answers.sameRoomAsC1=Boolean($('#sameRoomAsC1')?.checked);
      if(enforcerQuestion)answers.sameRoomAsRoyalWarden=Boolean($('#sameRoomAsRoyalWarden')?.checked);
      onContinue(answers);
    };
  }

  function showNpoAttackWizard(n,attackDice,onDone,onCancel,animateCombat=false,resumeGuided=false,weaponConfirmed=false,forceWeaponSelection=false){
    const target=selectedNpoAttackTarget();
    if(!target&&state.weaponRuleResolution?.currentTargetId){
      const attackType=state.lastActivation?.action?.includes('Fight')?'melee':'shoot';
      const locked=lockedMultiTargetProfile(state.weaponRuleResolution,n);
      const targetId=state.weaponRuleResolution.currentTargetId;
      console.error('[Combat] Multi-target NPO attack target unavailable.',{targetId,sequence:state.weaponRuleResolution});
      const skipped={targetId,targetName:targetId,skipped:true,skipReason:'Target is no longer on the battlefield.'};
      state.weaponRuleResolution=advanceMultiTargetAttackSequence(state.weaponRuleResolution,targetId,skipped);
      if(state.weaponRuleResolution.currentTargetId){state.npoAttackTargetId=state.weaponRuleResolution.currentTargetId;save();showNpoAttackWizard(n,attackDice,onDone,onCancel,false);return;}
      const completed=state.weaponRuleResolution;
      save();
      const completeSequence=()=>{state.weaponRuleResolution=null;save();if(onDone)onDone(completed.sequenceResults.at(-1),completed.sequenceResults);};
      const finish=()=>showMultiTargetAttackSummary(completed,'npo',completeSequence);
      const used=completed.sequenceResults.some(result=>!result.skipped);
      const pending=state.lastActivation?.pendingAction;
      if(used&&attackType==='shoot'&&locked?.profile)completeShootingWeaponUse({attackerSide:'npo',attackerId:n.id,
        activationId:state.lastActivation?.activationId||missionActivationId('npo',n.id),actionId:state.lastActivation?.pendingAction?.id||attackType,
        profile:locked.profile,weaponName:locked.profile.weaponName||locked.profile.name,
        continuation:{result:completed.sequenceResults.map(item=>`${item.targetName} ${item.skipped?'skipped':`${item.damage} damage`}`).join(', '),
          attackSummary:completed.sequenceResults.at(-1),attackSummaries:completed.sequenceResults,pendingAction:pending}},completeSequence);
      else finish();
      return;
    }
    if(!target){showToast(`Select the targeted ${playerSideLabel()} operative first.`);if(onCancel)onCancel();return;}
    const targetSide=state.weaponRuleResolution?.orderedTargets?.find(item=>item.targetId===target.id)?.targetSide||'player';
    const targetName=targetSide==='npo'?npoName(target):playerName(target.id);
    const attackType=state.lastActivation?.action?.includes('Fight')?'melee':'shoot';
    const availableProfiles=npoAttackProfiles(n,attackType);
    const sequence=state.weaponRuleResolution;
    const locked=sequence?.orderedTargetIds?.length>1&&!sequence.evaluatingWeapon?lockedMultiTargetProfile(sequence,n):null;
    if(sequence?.orderedTargetIds?.length>1&&!sequence.evaluatingWeapon&&!locked){
      showMultiTargetProfileRecovery('npo',()=>{state.weaponRuleResolution=null;state.npoAttackTargetId=null;state.lastActivation={...state.lastActivation,combatDraft:null};save();closeModal();render();});
      return;
    }
    const saved=state.lastActivation?.combatDraft;
    const savedCombat=saved&&saved.targetId===target.id&&saved.attackType===attackType;
    const rollingCombat=savedCombat&&saved.rolling===true;
    const selectingCombat=savedCombat&&saved.selecting===true;
    const sameCombat=savedCombat&&!rollingCombat&&!selectingCombat;
    if(!availableProfiles.length){
      const weaponType=attackType==='shoot'?'shooting':'melee';
      showModal('Unable to Resolve Combat',`<div class="modal-inner"><div class="summary-box"><strong>This ${escapeHtml(opponentSingularLabel())} has no weapon it can use for this ${weaponType} attack.</strong></div><div class="wizard-actions"><button class="btn ghost" id="cancelNpoAttack">Back</button></div></div>`);
      $('#cancelNpoAttack').onclick=()=>{if(onCancel)onCancel();};
      return;
    }
    if(attackType==='melee'){
      const baseAttackerProfile=canonicalAttackProfile(availableProfiles[0]);
      const begin=async defenderProfile=>{
        const attackerProfile=await effectiveEnforcerNpoWeaponProfile(n,baseAttackerProfile,'melee');
        const transactionId=`fight:${state.lastActivation?.activationId||missionActivationId('npo',n.id)}:${state.lastActivation?.pendingAction?.decisionPass||1}:npo:${n.id}:player:${target.id}:${attackerProfile.weaponId}:${defenderProfile.weaponId}`;
        const attacker=fightParticipantState({side:'npo',id:n.id,label:npoName(n),profile:attackerProfile,wounds:n.wounds,maxWounds:n.maxWounds});
        const defender=fightParticipantState({side:'player',id:target.id,label:targetName,profile:defenderProfile,wounds:playerCurrentWounds(target.id),maxWounds:target.maxWounds||playerDefinition(target.id)?.wounds});
        void startSharedFight({id:transactionId,attacker,defender,onComplete:summary=>onDone?.(summary,[summary])});
      };
      choosePlayerRetaliationWeapon(target.id,begin,()=>onCancel?.());
      return;
    }
    const automaticWeapon=!isPvpMode();
    if(automaticWeapon&&availableProfiles.length>1&&!locked&&(!savedCombat||selectingCombat&&!availableProfiles.some(p=>canonicalAttackProfile(p).weaponId===saved.profile?.weaponId&&canonicalAttackProfile(p).profileId===saved.profile?.profileId))){
      resolveAutomaticNpoWeapon(n,target,availableProfiles,index=>{
        state.lastActivation={...state.lastActivation,combatDraft:{selecting:true,attackType,targetId:target.id,targetName,profile:canonicalAttackProfile(availableProfiles[index])}};
        save();
        showNpoAttackWizard(n,attackDice,onDone,onCancel,false,false,false);
      },onCancel);
      return;
    }
    const initialProfile=savedCombat?saved.profile:locked?.profile||(availableProfiles.length===1?canonicalAttackProfile(availableProfiles[0]):null);
    let selectedProfileIndex=initialProfile?availableProfiles.findIndex(profile=>{
      const candidate=canonicalAttackProfile(profile);
      return candidate.weaponId===initialProfile.weaponId&&candidate.profileId===initialProfile.profileId;
    }):-1;
    const experimentalWeaponSelection=document.documentElement.dataset.ui==='tomb'&&attackType==='shoot';
    // Recon already selected the action/target; automatic weapon selection
    // needs no additional read-only confirmation when the camera is enabled.
    const skipNpoWeaponReview=experimentalWeaponSelection&&automaticWeapon&&reconTrackingEnabled();
    if(experimentalWeaponSelection&&!skipNpoWeaponReview&&!weaponConfirmed&&!resumeGuided&&!locked&&!rollingCombat&&!sameCombat
      &&(forceWeaponSelection||availableProfiles.length>1||npoCombatGuidanceHtml(n,{attackType,profile:initialProfile})
        ||(tombWeaponRulesAtSelection()&&weaponRulesHtml(initialProfile)))){
      showExperimentalNpoWeaponSelection(n,availableProfiles,attackType,selectedProfileIndex,index=>{
        const profile=canonicalAttackProfile(availableProfiles[index]);
        state.lastActivation={...state.lastActivation,combatDraft:{selecting:true,attackType,targetId:target.id,targetName:targetName,profile}};
        save();
        showNpoAttackWizard(n,attackDice,onDone,onCancel,false,false,true);
      },()=>{
        state.lastActivation={...state.lastActivation,combatDraft:null};
        if(sequence){state.weaponRuleResolution=null;state.npoAttackTargetId=null;}
        save();
        onCancel?.();
      },automaticWeapon);
      return;
    }
    const profileControl=!automaticWeapon&&!experimentalWeaponSelection&&availableProfiles.length>1&&!locked&&!sameCombat&&!rollingCombat
      ? `<div class="field compact-combat-choice"><label for="npoCombatProfile">Choose Weapon Profile</label><select id="npoCombatProfile"><option value="" ${selectedProfileIndex<0?'selected ':''}disabled>Choose a profile...</option>${availableProfiles.map((profile,index)=>`<option value="${index}" ${index===selectedProfileIndex?'selected':''}>${escapeHtml(canonicalAttackProfile(profile).name)}</option>`).join('')}</select></div>`
      : '';
    const mappedRoom=reconTrackingEnabled()?window.TombWorldReconTracking.sarcophagusRoom?.(state,battlefieldNumber(),state.turningPoint,state.activationNumber,'n:'+n.id):null;
    const willBeDone=mappedRoom==null&&tombWorldEventActive('my-will-be-done')&&!sameCombat&&!rollingCombat
      ? `<label class="check-row compact-check" for="sameRoomAsC1"><input type="checkbox" id="sameRoomAsC1"><span><strong>Is this ${isPvpMode()?'Necron':'NPO'} in the same room as the sarcophagus?</strong><small>This matters only while My Will Be Done is active.</small></span></label>`
      : '';
    const enforcer=tombWorldEventActive('enforcer-of-the-phaerons')&&activeNpos().some(operative=>operative.type==='Royal Warden')&&!initialProfile?.rules?.some(rule=>/^Ceaseless$/i.test(String(rule)))&&!sameCombat&&!rollingCombat;
    const enforcerQuestion=enforcer&&n.type!=='Royal Warden'
      ? `<label class="check-row compact-check" for="sameRoomAsRoyalWarden"><input type="checkbox" id="sameRoomAsRoyalWarden"><span><strong>Is ${escapeHtml(npoName(n))} in the same room as a Royal Warden?</strong><small>This matters only while Enforcer of the Phaerons is active.</small></span></label>`:'';
    const guidance=npoCombatGuidanceHtml(n,{attackType,profile:initialProfile});
    const screen=showSharedCombatResolutionScreen({
      title:'Resolve Combat',attackerName:npoName(n),defenderName:targetName,attackType,
      attackerPortrait:fightParticipantPortrait({side:'npo',id:n.id},'attacker'),
      defenderPortrait:fightParticipantPortrait({side:targetSide,id:target.id},'defender'),
      weaponName:initialProfile?.name||'—',attackLabel:initialProfile?combatAttackLabel(initialProfile):'—',defenseLabel:`3 dice · ${target.save||3}+`,
      cancelId:'cancelNpoAttack',continueId:'completeNpoCombat',
      guidanceHtml:experimentalWeaponSelection?'':`<div id="npoCombatGuidance">${guidance}</div>`,
      rulesHtml:tombWeaponRulesAtSelection()?'':`<div id="npoCombatRules">${weaponRulesHtml(initialProfile)}</div>`,
      extraHtml:`${profileControl}${experimentalWeaponSelection?'':`${willBeDone}${enforcerQuestion}`}`,
      progressHtml:multiTargetAttackProgress(sequence),
      detailsHtml:multiTargetAttackProgress(sequence)?'':weaponRuleSequenceProgress(sequence,targetName,`${target.wounds}/${target.maxWounds||playerDefinition(target.id)?.wounds||0} wounds`)
    });
    const cancel=()=>{
      if(combatTimer)combatTimer();
      if(!sameCombat)state.lastActivation={...state.lastActivation,combatDraft:null};
      else if(sequence)state.lastActivation={...state.lastActivation,combatDraft:null};
      if(sequence){state.weaponRuleResolution=null;state.npoAttackTargetId=null;}
      save();
      if(onCancel)onCancel();
    };
    $('#cancelNpoAttack').onclick=cancel;
    if(rollingCombat)screen.cancelButton.disabled=true;

    let combatTimer=null;
    let resolutionCommitted=false;
    const commitCombat=(combat)=>{
      const pending=state.lastActivation?.pendingAction;
      if(resolutionCommitted||!pending||!canCommitNpoAction(pending.id,pending.apCost))return;
      resolutionCommitted=true;
      const complete=$('#completeNpoCombat');
      complete.disabled=true;
      const resolvedCombat=reuseCommittedDimensionalBanishment(combat);
      state.lastActivation={...state.lastActivation,combatDraft:resolvedCombat};
      save();
      let summary={...resolvedCombat,side:targetSide};
      const finishWeaponUse=(done,attackSummaries=[summary])=>attackType==='shoot'?completeShootingWeaponUse({
        attackerSide:'npo',attackerId:n.id,
        activationId:state.lastActivation?.activationId||missionActivationId('npo',n.id),
        actionId:state.lastActivation?.pendingAction?.id||attackType,
        profile:resolvedCombat.profile,weaponName:resolvedCombat.profile?.weaponName||resolvedCombat.profile?.name,
        continuation:{result:attackSummaries.map(item=>`${item.targetName} ${item.skipped?'skipped':`${item.damage} damage`}`).join(', '),
          attackSummary:summary,attackSummaries,pendingAction:state.lastActivation?.pendingAction}
      },done):done();
      const queue=state.weaponRuleResolution;
      if(queue?.currentTargetId===target.id){
        if((queue.committedTargetIds||[]).includes(target.id))return;
        applyNpoAttackDamage(n,target,summary);
        const committedTargetIds=[...new Set([...(queue.committedTargetIds||[]),target.id])];
        state.weaponRuleResolution={...advanceMultiTargetAttackSequence(queue,target.id,summary),committedTargetIds};
        if(state.weaponRuleResolution.currentTargetId){
          state.npoAttackTargetId=state.weaponRuleResolution.currentTargetId;
          state.lastActivation={...state.lastActivation,combatDraft:null};
          save();
          showNpoAttackWizard(n,attackDice,onDone,onCancel,false);
          return;
        }
        const completed=state.weaponRuleResolution;
        save();
        const completeSequence=()=>{
            state.weaponRuleResolution=null;
            save();
            const hot=state.hotResolution?.attackerId===n.id?state.hotResolution:null;
            if(hot)summary={...summary,hot:{roll:hot.roll,damage:hot.damage,woundsBefore:hot.woundsBefore,woundsAfter:hot.woundsAfter,incapacitated:hot.incapacitated}};
            if(onDone)onDone(summary,completed.sequenceResults);
        };
        if(weaponHasRule(resolvedCombat.profile,'hot'))finishWeaponUse(completeSequence,completed.sequenceResults);
        else showMultiTargetAttackSummary(completed,'npo',completeSequence);
        return;
      }
      applyNpoAttackDamage(n,target,summary);
      finishWeaponUse(()=>{
        const hot=state.hotResolution?.attackerId===n.id?state.hotResolution:null;
        if(onDone)onDone(hot?{...summary,hot:{roll:hot.roll,damage:hot.damage,woundsBefore:hot.woundsBefore,woundsAfter:hot.woundsAfter,incapacitated:hot.incapacitated}}:summary);
      });
    };
    const displayCombat=async(combat,animate=false)=>{
      let resolvedCombat;
      try{resolvedCombat=await requestDimensionalBanishment(combat,npoName(n));}
      catch(error){console.error('[Dimensional Banishment] Dice request failed. No combat result was committed.',error);return;}
      const banishmentAnimating=resolvedCombat.dimensionalBanishmentTriggered&&!resolvedCombat.dimensionalBanishmentAnimationShown;
      if(resolvedCombat!==combat){
        state.lastActivation={...state.lastActivation,combatDraft:resolvedCombat};
        save();
        acknowledgeCurrentDiceRequest();
      }
      const display=displaySharedCombatResult(resolvedCombat,{
        animate,
        waiting:banishmentAnimating,
        onContinue:()=>commitCombat(resolvedCombat)
      });
      if(banishmentAnimating){
        resolvedCombat.dimensionalBanishmentAnimationShown=true;
        state.lastActivation={...state.lastActivation,combatDraft:resolvedCombat};
        save();
        settleDimensionalBanishment(resolvedCombat,()=>{
          display?.completeWaiting();
        });
      }
    };
    const finishAutomaticCombat=async(profile,rolledAttackDice,rolledDefenseDice,immediateEffects={})=>{
      const resolution=immediateEffects.devastatingIncapacitated?{normal:0,critical:0,damage:0}:resolveRetainedCombat(rolledAttackDice,rolledDefenseDice,profile);
      const devastatingDamage=Number(immediateEffects.devastatingDamage??devastatingDamageForAttack(rolledAttackDice,profile));
      const combat={
        ...recordedCombat({attackerName:npoName(n),defenderName:targetName,attackType,attackerSide:'npo',defenderSide:targetSide,profile,before:target.wounds||10,
          normalSuccesses:resolution.normal,criticalSuccesses:resolution.critical,damage:resolution.damage+devastatingDamage}),
        attackDice:rolledAttackDice,saveDice:rolledDefenseDice,
        retainedSaves:retainedDiceTotals(rolledDefenseDice).normal+retainedDiceTotals(rolledDefenseDice).critical,
        recordedOutcome:false,targetId:target.id,targetName:targetName,
        severeApplied:rolledAttackDice.some(die=>die.severeConverted),devastatingDamage,devastatingApplied:true,devastatingIncapacitated:Boolean(immediateEffects.devastatingIncapacitated)
      };
      combat.eventMessages=[];
      let resolvedCombat;
      try{resolvedCombat=await requestDimensionalBanishment(combat,npoName(n));}
      catch(error){console.error('[Dimensional Banishment] Dice request failed. No combat result was committed.',error);rollStarted=false;return;}
      const stun=applyStunForAttack({profile,attackDice:rolledAttackDice,sourceAttackId:`attack:${state.turningPoint}:${state.activationNumber}:npo:${n.id}:${target.id}`,targetId:target.id,targetName:targetName,targetSide});
      if(stun.message)resolvedCombat.eventMessages.push(stun.message);
      state.lastActivation={...state.lastActivation,combatDraft:resolvedCombat};
      save();
      acknowledgeCurrentDiceRequest();
      void displayCombat(resolvedCombat,false);
    };
    let rollStarted=false;
    const startAutomaticCombat=(restoredRoll=null,guidedConfirmed=false)=>{
      if(rollStarted)return;
      // An already selected profile needs only rule-specific questions, not
      // another full pre-roll combat confirmation screen.
      if(experimentalWeaponSelection&&!restoredRoll&&!guidedConfirmed){
        const conditions=eventTransaction(`attack:${state.turningPoint}:${state.activationNumber}:npo:${n.id}:${target.id}`,{definitionAnswers:{}});
        const askWillBeDone=Boolean(willBeDone)&&conditions.definitionAnswers.sameRoomAsC1===undefined;
        const askEnforcer=Boolean(enforcerQuestion)&&conditions.definitionAnswers.sameRoomAsRoyalWarden===undefined;
        if(askWillBeDone||askEnforcer){
          showNpoAttackConditionCheck({
            willBeDone:askWillBeDone?willBeDone:'',
            enforcerQuestion:askEnforcer?enforcerQuestion:'',
            onBack:()=>{if(locked||skipNpoWeaponReview)cancel();else showNpoAttackWizard(n,attackDice,onDone,onCancel,false,false,false,true);},
            onContinue:answers=>{
              Object.assign(conditions.definitionAnswers,answers);
              save();
              showNpoAttackWizard(n,attackDice,onDone,onCancel,false,false,true);
            }
          });
          return;
        }
      }
      const profileIndex=restoredRoll
        ? availableProfiles.findIndex(profile=>canonicalAttackProfile(profile).weaponId===restoredRoll.profile.weaponId&&canonicalAttackProfile(profile).profileId===restoredRoll.profile.profileId)
        : locked?availableProfiles.findIndex(profile=>canonicalAttackProfile(profile).weaponId===sequence.weaponId&&canonicalAttackProfile(profile).profileId===sequence.profileKey)
        : availableProfiles.length===1?0:selectedProfileIndex;
      if(profileIndex<0||!Number.isInteger(profileIndex))return;
      const baseProfile=canonicalAttackProfile(availableProfiles[profileIndex]);
      if(!restoredRoll&&!guidedConfirmed&&!state.weaponRuleResolution?.continueConfirmed){
        const back=()=>{
          rollStarted=false;
          // The target checklist saves a provisional multi-target profile. When
          // backing out before confirmation, release that lock before reopening
          // the Experimental weapon selector. Already completed targets remain locked.
          if(experimentalWeaponSelection){
            const pendingRule=state.weaponRuleResolution;
            if(pendingRule?.primaryTargetId===target.id&&!pendingRule.continueConfirmed
              &&!(pendingRule.completedTargetIds||[]).length
              &&!(sequence?.completedTargetIds||[]).length){
              state.weaponRuleResolution=null;
              save();
            }
          }
          if(skipNpoWeaponReview){cancel();return;}
          showNpoAttackWizard(n,attackDice,onDone,onCancel,false,false,false,experimentalWeaponSelection);
        };
        const resume=()=>resumeCombatAfterWeaponRuleCheck({
          render:()=>showNpoAttackWizard(n,attackDice,onDone,onCancel,false,true),
          onMounted:mounted=>mounted.startAutomaticCombat(null,true),
          onRecovery:back
        });
        const ruleId=weaponHasRule(baseProfile,'blast')?'blast':weaponHasRule(baseProfile,'torrent')?'torrent':null;
        const resolutionKey=`npo:${state.turningPoint}:${state.activationNumber}:${n.id}:${target.id}:${baseProfile.weaponId}:${baseProfile.profileId}`;
        const selectSecondaryTargets=()=>{
          if(!ruleId){resume();return;}
          const playerTargets=inPlayLivingPlayerOperativeIds().map(id=>({id,targetSide,label:playerTargetLabel(id),ariaLabel:playerTargetAriaLabel(id),wounds:playerCurrentWounds(id),inPlay:true}));
          const npoTargets=activeNpos().map(operative=>({id:operative.id,targetSide:'npo',label:npoName(operative),wounds:operative.wounds,inPlay:true}));
          showSecondaryTargetCheck({ruleId,distance:weaponRuleValue(baseProfile,ruleId),attackerSide:'npo',attackerId:n.id,primaryTargetId:target.id,targets:ruleId==='blast'?[...playerTargets,...npoTargets]:playerTargets,weaponId:baseProfile.weaponId,weaponName:baseProfile.weaponName,profileKey:baseProfile.profileId,profileName:baseProfile.profileName,weaponRules:baseProfile.rules,onContinue:resume,onBack:back});return;
        };
        if(weaponHasRule(baseProfile,'seek-light')&&target.order==='Conceal'){showSeekLightCheck({target,resolutionKey,onContinue:selectSecondaryTargets,onBack:back});return;}
        selectSecondaryTargets();return;
      }
      rollStarted=true;
      if(combatTimer)combatTimer();
      const transaction=eventTransaction(`attack:${state.turningPoint}:${state.activationNumber}:npo:${n.id}:${target.id}`,{definitionAnswers:{}});
      if(transaction.definitionAnswers.sameRoomAsC1===undefined)transaction.definitionAnswers.sameRoomAsC1=mappedRoom??Boolean($('#sameRoomAsC1')?.checked);
      if(transaction.definitionAnswers.sameRoomAsRoyalWarden===undefined)transaction.definitionAnswers.sameRoomAsRoyalWarden=n.type==='Royal Warden'||Boolean($('#sameRoomAsRoyalWarden')?.checked);
      let profile=effectiveWeaponProfile(baseProfile,{attackerSide:'npo',attackType,sameRoomAsC1:transaction.definitionAnswers.sameRoomAsC1,sameRoomAsRoyalWarden:transaction.definitionAnswers.sameRoomAsRoyalWarden});
      // The Aegis storm shield worsens Piercing (but not Piercing Crits) by 1.
      // Apply it to the profile BEFORE defense dice are requested, including
      // when an interrupted NPO attack is resumed.
      if(attackType==='shoot'&&targetSide==='player'&&isDeathwatchPlayerTeam()&&target.id==='aegis'){
        const reduced=Math.max(0,Number(profile.ap||0)-1);
        const rules=(profile.rules||[]).flatMap(rule=>{
          const match=String(rule).match(/^Piercing (\d+)$/i);
          if(!match)return [rule];
          const amount=Math.max(0,Number(match[1])-1);
          return amount?[`Piercing ${amount}`]:[];
        });
        profile={...profile,ap:reduced,rules};
      }
      const profileSelect=$('#npoCombatProfile');
      if(profileSelect)profileSelect.disabled=true;
      const weapon=$('.compact-combat-profile div:nth-child(4) strong');
      if(weapon)weapon.textContent=profile.name;
      const attack=$('.compact-combat-profile div:nth-child(5) strong');
      if(attack)attack.textContent=combatAttackLabel(profile);
      const rules=$('#npoCombatRules');
      if(rules)rules.innerHTML=weaponRulesHtml(profile);
      const guidance=$('#npoCombatGuidance');
      if(guidance)guidance.innerHTML=npoCombatGuidanceHtml(n,{attackType,profile});
      const combatResults=$('#combatResults');
      const completeButton=$('#completeNpoCombat');
      if(!combatResults||!completeButton||!screen?.dice?.isConnected){
        showCombatResumeRecovery(()=>showNpoAttackWizard(n,attackDice,onDone,onCancel,false));
        return;
      }
      combatResults.replaceChildren();
      completeButton.disabled=true;
      completeButton.textContent='Rolling…';
      const restoredAttackDice=restoredRoll?.attackDice||null;
      const restoredDefenseDice=restoredRoll?.saveDice||null;
      combatTimer=runAutomaticCombatRolls({container:screen.dice,profile,defenseSave:target.save,cover:attackType==='shoot'&&reconCover('npo',n.id,targetSide,target.id),defenderWounds:target.wounds,attackerSide:'npo',attackType,
        attackerLabel:npoName(n),defenderLabel:targetName,requestKeyBase:`combat:attack:${state.turningPoint}:${state.activationNumber}:${attackType}:npo:${n.id}:${target.id}:${profile.weaponId}:${profile.profileId}`,
        rolledAttackDice:restoredAttackDice,rolledDefenseDice:restoredDefenseDice,
        onAttackComplete:completedAttackDice=>{
          state.lastActivation={...state.lastActivation,dice:attackDice.map(d=>({...d})),targetConfirmed:true,combatDraft:{
            rolling:true,attackType,targetId:target.id,targetName:targetName,profile,attackDice:completedAttackDice.map(die=>({...die})),
            severeApplied:completedAttackDice.some(die=>die.severeConverted)
          }};
          screen.cancelButton.disabled=true;
          save();
        },
        onComplete:(completedAttackDice,completedDefenseDice)=>{
        const immediateEffects=completedAttackDice.immediateEffects||{};
        state.lastActivation={...state.lastActivation,dice:attackDice.map(d=>({...d})),targetConfirmed:true,combatDraft:{
          rolling:true,attackType,targetId:target.id,targetName:targetName,profile,attackDice:completedAttackDice,saveDice:completedDefenseDice,
          severeApplied:completedAttackDice.some(die=>die.severeConverted),...immediateEffects
        }};
        save();
        combatTimer=null;
        void finishAutomaticCombat(profile,completedAttackDice,completedDefenseDice,immediateEffects);
      },onError:()=>{rollStarted=false;}});
    };
    $('#npoCombatProfile')?.addEventListener('change',event=>{
      const profileIndex=Number(event.currentTarget.value);
      if(event.currentTarget.value===''||!Number.isInteger(profileIndex)||!availableProfiles[profileIndex])return;
      const profile=canonicalAttackProfile(availableProfiles[profileIndex]);
      selectedProfileIndex=profileIndex;
      state.lastActivation={...state.lastActivation,combatDraft:{selecting:true,attackType,targetId:target.id,targetName:targetName,profile}};
      save();
      const weapon=$('.compact-combat-profile div:nth-child(4) strong');
      if(weapon)weapon.textContent=profile.name;
      const attack=$('.compact-combat-profile div:nth-child(5) strong');
      if(attack)attack.textContent=combatAttackLabel(profile);
      const rules=$('#npoCombatRules');
      if(rules)rules.innerHTML=weaponRulesHtml(profile);
      const guidance=$('#npoCombatGuidance');
      if(guidance)guidance.innerHTML=npoCombatGuidanceHtml(n,{attackType,profile});
      screen.continueButton.disabled=false;
      screen.continueButton.onclick=()=>startAutomaticCombat();
    });
    if(sameCombat)void displayCombat(saved,animateCombat);
    else if(rollingCombat)startAutomaticCombat(saved);
    else if(experimentalWeaponSelection&&!resumeGuided&&(selectingCombat||availableProfiles.length===1))startAutomaticCombat();
    else if(availableProfiles.length===1&&willBeDone){
      screen.continueButton.disabled=false;
      screen.continueButton.textContent='Roll Attack';
      screen.continueButton.onclick=()=>startAutomaticCombat();
    }
    else if(isPvpMode()&&!resumeGuided&&(availableProfiles.length===1||locked)){
      screen.continueButton.disabled=false;
      screen.continueButton.textContent='Roll Attack';
      screen.continueButton.onclick=()=>startAutomaticCombat();
    }
    else if(availableProfiles.length===1&&!resumeGuided)startAutomaticCombat();
    else if(locked&&!resumeGuided)startAutomaticCombat();
    else if(selectingCombat){
      if(!resumeGuided){
        screen.continueButton.disabled=false;
        screen.continueButton.onclick=()=>startAutomaticCombat();
      }
    }
    return {...screen,startAutomaticCombat};
  }

  function spinnerField(id,label,value,min,max){return `<div class="field spinner-field"><label>${label}</label><div class="spinner"><input id="${id}" type="number" value="${value}" min="${min}" max="${max}" inputmode="numeric"><button type="button" data-spin="${id}" data-delta="-1" aria-label="Decrease ${label}">−</button><button type="button" data-spin="${id}" data-delta="1" aria-label="Increase ${label}">+</button></div></div>`;}
  function bindSpinners(root){$$('[data-spin]',root).forEach(b=>b.onclick=()=>{const input=$(`#${b.dataset.spin}`);const min=Number(input.min||0),max=Number(input.max||99);input.value=Math.max(min,Math.min(max,(Number(input.value)||0)+Number(b.dataset.delta)));});}
  function num(id){return Number($(`#${id}`)?.value)||0;}

  function rollingDieHtml(){
    const value=roll();
    return `<div class="die hit rolling" aria-label="Rolling die">${pipPositions[value].map(p=>`<span class="pip" style="grid-area:${Math.ceil(p/3)}/${((p-1)%3)+1}"></span>`).join('')}</div>`;
  }

  const pipPositions={1:[5],2:[1,9],3:[1,5,9],4:[1,3,7,9],5:[1,3,5,7,9],6:[1,3,4,6,7,9]};
  function dieHtml(d){if(d.cover)return '<div class="die hit" aria-label="Normal save retained from cover"><span style="grid-area:1/1/4/4;font-size:10px;align-self:center">Cover</span></div>';const kind=d.kind||'';const label=d.ariaLabel|| (d.severeConverted?`Critical success, converted from a normal success by Severe. Rolled value ${d.value}.`:`${d.value}${kind?` ${kind}`:''}`);return `<div class="die ${kind}" aria-label="${label}">${pipPositions[d.value].map(p=>`<span class="pip" style="grid-area:${Math.ceil(p/3)}/${((p-1)%3)+1}"></span>`).join('')}</div>`;}

  function renderMission(){
    const m=mission();
    const rules=(m.rules||[]).map(rule=>`<div class="mission-rule"><strong>${escapeHtml(presentSideTerminology(rule.name))}</strong>${rule.timing?`<small>${escapeHtml(presentSideTerminology(rule.timing))}</small>`:''}<p>${escapeHtml(presentSideTerminology(rule.summary))}</p></div>`).join('');
    app.innerHTML=`<div class="panel-title"><div><p class="eyebrow">MISSION</p><h2>${m.number} · ${m.name}</h2><p>${escapeHtml(presentSideTerminology(m.brief))}</p></div></div>
      <section class="card"><h3>Objective</h3><p>${escapeHtml(presentSideTerminology(m.objective))}</p><div class="stat-grid"><div class="stat"><small>Starting ${escapeHtml(opponentPluralLabel())}</small><strong>${missionSetup(m)}</strong></div><div class="stat"><small>TP1 Initiative</small><strong>${escapeHtml(missionFirstInitiative(m)==='npo'?opponentPluralLabel():playerSideLabel())}</strong></div><div class="stat"><small>Objective</small><strong>${escapeHtml(presentSideTerminology(m.missionEngine?.progressLabel||missionTracker(m)))}</strong></div></div><p><strong>${escapeHtml(opponentSingularLabel())} deployment:</strong> ${escapeHtml(presentSideTerminology(m.startingNpos?.deployment||'Use the mission rules.'))}</p></section>
      ${boardSvg(m.id)}
      <section class="card"><h3>Battle settings</h3>${difficultySummary()}<p><strong>Restless Tomb:</strong> ${state.restlessTombEnabled?'On':'Off'} (Official Expansion - White Dwarf 521)</p>${isPvpMode()?'':`<p><strong>Deadly Encounters:</strong> ${deadlyEncountersStatusLabel()} (Official Expansion - White Dwarf 521)</p>`}</section>
      <section class="card"><h3>Mission rules</h3><div class="mission-rules">${rules}</div></section>
      <section class="card"><h3>Victory</h3><p><strong>Win:</strong> ${escapeHtml(presentSideTerminology(m.victory?.win||'See mission rules.'))}</p><p><strong>Lose:</strong> ${escapeHtml(presentSideTerminology(m.victory?.lose||'See mission rules.'))}</p></section>${missionProgressHtml()}`;
  }
  function renderRoster(){const available=Object.values(npoInventory(state.roster,{reuseEliminated:experimentalNpoMiniatureReuseEnabled()})).reduce((sum,item)=>sum+item.remaining,0);app.innerHTML=`<div class="panel-title"><div><p class="eyebrow">${escapeHtml(opponentSingularLabel().toUpperCase())} ROSTER</p><h2>${activeNpos().length} active ${escapeHtml(opponentPluralLabel())}</h2><p>${available} of ${MAX_PHYSICAL_NPOS} physical models remain available. Activation status is tracked automatically.</p></div><button class="btn secondary" id="addNpo" ${available?'':'disabled'}>Add ${escapeHtml(opponentSingularLabel())}</button></div><div class="player-roster-grid npo-roster-grid">${state.roster.length?sortedNposForDisplay(state.roster).map(n=>npoRosterCard(n,n.battlefieldState==='deployed'||n.wounds<=0)).join(''):`<div class="card empty">No ${escapeHtml(opponentPluralLabel())} are currently on the battlefield.</div>`}</div>`;$('#addNpo').onclick=showAddNpo;$$('[data-wound]').forEach(b=>b.onclick=()=>adjustWounds(b.dataset.wound,-1));$$('[data-heal]').forEach(b=>b.onclick=()=>adjustWounds(b.dataset.heal,1));$$('[data-delete]').forEach(b=>b.onclick=()=>deleteNpo(b.dataset.delete));$$('[data-npo-loadout]').forEach(select=>select.onchange=()=>changeNpoLoadout(select.dataset.npoLoadout,select.value));}
  function renderPlayerRoster(){
    const casualties=new Set(state.playerCasualtyIds||[]);
    const activated=new Set(state.playerActivatedIds||[]);
    const cards=(state.playerRoster||[]).map(id=>{
      const operative=livePlayerOperative(id);
      if(!operative)return '';
      const eliminated=casualties.has(id);
      const operativeState=playerOperativeState(id);
      const status=operativeState.inPlay===false?(operativeState.offBoardReason==='escaped'?'ESCAPED':'OFF BOARD'):eliminated?'ELIMINATED':activated.has(id)?'ACTIVATED':'READY';
      const weaponNames=(operative.weapons||[]).map(w=>escapeHtml(w.name)).join(' · ');
      const abilities=(operative.abilities||[]).map(ability=>typeof ability==='string'?{name:ability,text:''}:ability);
      const abilityGuidance=abilities.length?`<details class="operative-guidance"><summary>Operative abilities (${abilities.length})</summary>${abilities.map(ability=>`<div><strong>${escapeHtml(ability.name)}</strong>${ability.text?`<p>${escapeHtml(ability.text)}</p>`:''}</div>`).join('')}<small>Resolve these abilities on the tabletop unless the Guide explicitly prompts you.</small></details>`:'';
      const wounds=playerCurrentWounds(id), maxWounds=Number(playerDefinition(id)?.wounds??operative.wounds);
      return `<article class="operative-card roster-operative-card ${eliminated?'dead':''}"><div class="operative-card-header"><div class="operative-identity"><h4>${escapeHtml(playerName(id))}</h4><p>${escapeHtml(operative.role||'Operative')}</p></div><span class="operative-status-badge ${status.toLowerCase().replace(' ','-')}">${status}</span></div><div class="operative-stat-line"><span><small>APL</small><b>${operative.apl??'—'}</b></span><span><small>MOVE</small><b>${operative.move??'—'}"</b></span><span><small>SAVE</small><b>${operative.save??'—'}+</b></span><span><small>WOUNDS</small><b class="${wounds===0?'zero-wounds':''}">${wounds}/${maxWounds}</b></span></div>${weaponNames?`<p class="player-roster-weapons"><strong>Weapons:</strong> ${weaponNames}</p>`:''}${abilityGuidance}<div class="wound-controls"><button class="btn ghost" data-player-wound="${id}" ${wounds<=0||operativeState.inPlay===false?'disabled':''}>− Wound</button><button class="btn ghost" data-player-heal="${id}" ${wounds>=maxWounds||operativeState.inPlay===false?'disabled':''}>+ Heal</button></div></article>`;
    }).join('');
    const teamName=selectedPlayerTeamName(isPvpMode()?'Kill Team':'Player');
    app.innerHTML=`<div class="panel-title"><div><p class="eyebrow">${escapeHtml(playerSideLabel().toUpperCase())} ROSTER</p><h2>${escapeHtml(teamName)}</h2><p>${inPlayPlayerOperativeIds().filter(id=>!casualties.has(id)).length} active on the battlefield of ${(state.playerRoster||[]).length} selected operatives.</p></div></div>${factionGuidanceHtml()}<div class="roster-grid player-full-roster-grid">${cards||'<div class="card empty">No Player operatives were selected for this game.</div>'}</div>`;
    $$('[data-player-wound]').forEach(button=>button.onclick=()=>adjustPlayerWounds(button.dataset.playerWound,-1));
    $$('[data-player-heal]').forEach(button=>button.onclick=()=>adjustPlayerWounds(button.dataset.playerHeal,1));
  }
  function npoProfileWeaponHtml(weapon){
    return weaponProfiles(weapon).map(profile=>{const label=profile.name===weapon.name?weapon.name:`${weapon.name} (${profile.name.toLowerCase()})`;return `<li><strong>${escapeHtml(label)}</strong><span>${profile.attacks}A · ${profile.hit}+ · ${profile.damage.normal}/${profile.damage.critical}${profile.rules?.length?` · ${escapeHtml(profile.rules.join(', '))}`:''}</span></li>`;}).join('');
  }
  function npoProfileDetailsHtml(n,definition){
    const ranged=(definition.rangedWeapons||[]).filter(weapon=>!definition.loadoutOptions||weapon.id===n.weaponId);
    const melee=definition.meleeWeapons||[];
    const selectedLoadout=definition.loadoutOptions?.find(option=>option.id===n.weaponId)?.name||'Fixed weapons';
    const actionItems=(definition.actions||[]).map(action=>`<div><strong>${escapeHtml(action.name)} · ${action.ap} AP</strong><p>${escapeHtml(action.description)}</p>${action.oncePerTurningPoint?`<small>${state.npoRuleState.oncePerTurningPoint[action.id]===state.turningPoint?'Used this turning point':'Available this turning point'}</small>`:''}</div>`).join('');
    const passiveItems=(definition.passiveRules||[]).map(rule=>`<div><strong>${escapeHtml(rule.name)}</strong><p>${escapeHtml(rule.description)}</p>${rule.oncePerTurningPoint?`<small>${state.npoRuleState.oncePerTurningPoint[rule.id]===state.turningPoint?'Used this turning point':'Available this turning point'}</small>`:''}</div>`).join('');
    return `<details class="operative-guidance npo-profile-details"><summary>Gameplay profile</summary><p><strong>Selected loadout:</strong> ${escapeHtml(selectedLoadout)}</p>${ranged.length?`<strong>Ranged weapons</strong><ul class="npo-weapon-list">${ranged.map(npoProfileWeaponHtml).join('')}</ul>`:''}${melee.length?`<strong>Melee weapons</strong><ul class="npo-weapon-list">${melee.map(npoProfileWeaponHtml).join('')}</ul>`:''}${actionItems?`<strong>Operative actions</strong>${actionItems}`:''}${passiveItems?`<strong>Passive rules</strong>${passiveItems}`:''}</details>`;
  }
  function npoRosterCard(n,controls){
    const hasProfile=Number.isFinite(n.maxWounds)&&n.maxWounds>0;
    const eliminated=hasProfile&&n.wounds<=0;
    const status=n.battlefieldState==='reserve'?'RESERVE':!hasProfile?'PROFILE PENDING':eliminated?'ELIMINATED':n.dormant?'DORMANT':n.ready?'READY':'ACTIVATED';
    const save=Number.isFinite(n.save)?`${n.save}+`:'—';
    const wounds=hasProfile?`${n.wounds}/${n.maxWounds}`:'—';
    const definition=npoDefinition(n.type),isolatorUsed=state.roster.some(other=>other.id!==n.id&&other.type===TOMB_CRAWLER_TYPE&&other.weaponId===ISOLATOR_LOADOUT);
    const loadout=definition?.loadoutOptions&&state.turningPoint===0?`<div class="field"><label for="loadout-${escapeHtml(n.id)}">Loadout</label><select id="loadout-${escapeHtml(n.id)}" data-npo-loadout="${escapeHtml(n.id)}">${definition.loadoutOptions.map(option=>`<option value="${option.id}" ${option.id===n.weaponId?'selected':''} ${option.id===ISOLATOR_LOADOUT&&isolatorUsed?'disabled':''}>${escapeHtml(option.name)}</option>`).join('')}</select></div>`:'';
    return `<article class="player-roster-card npo-roster-card ${eliminated?'dead':''}">
      <div class="operative-card-header"><div class="operative-identity"><strong>${escapeHtml(npoName(n))}</strong><small>${escapeHtml(n.type)}</small></div><span class="operative-status-badge ${status.toLowerCase().replace(' ','-')}">${status}</span></div>
      <div class="operative-stat-line"><span><small>APL</small><b>${effectiveApl(n.id,n.apl)||'—'}</b></span><span><small>MOVE</small><b>${Number.isFinite(n.move)?`${n.move}&quot;`:'—'}</b></span><span><small>SAVE</small><b>${save}</b></span><span><small>WOUNDS</small><b class="${eliminated?'zero-wounds':''}">${wounds}</b></span></div>
      ${loadout}${npoProfileDetailsHtml(n,definition)}<div class="npo-card-actions">${controls?`<div class="wound-controls"><button class="btn ghost" data-wound="${n.id}" ${!hasProfile||n.wounds<=0?'disabled':''}>− Wound</button><button class="btn ghost" data-heal="${n.id}" ${!hasProfile||n.wounds>=n.maxWounds?'disabled':''}>+ Heal</button></div>`:''}<div class="quick-actions"><button class="btn danger" data-delete="${n.id}" ${state.turningPoint>0?'disabled':''}>Remove ${escapeHtml(opponentSingularLabel())}</button></div></div>
    </article>`;
  }
  function operativeCard(n,controls){return npoRosterCard(n,controls);}
  function renderJournal(){app.innerHTML=`<div class="panel-title"><div><p class="eyebrow">JOURNAL</p><h2>Battle Record</h2><p>Automatic game-state and Threat history.</p></div><button class="btn ghost" id="clearJournal">Clear</button></div><section class="card"><ol class="activity-log">${state.journal.length?state.journal.map(j=>`<li><time>${new Date(j.time).toLocaleString()}</time>${escapeHtml(presentSideTerminology(j.text))}</li>`).join(''):'<li>No events recorded.</li>'}</ol></section>`;$('#clearJournal').onclick=()=>{state.journal=[];save();render();};}
  function renderHelp(){app.innerHTML=`<div class="panel-title"><div><p class="eyebrow">FIELD HELP</p><h2>Instructions & quick reference</h2><p>${isPvpMode()?'Review player responsibilities and common gameplay terms.':`Review the ${escapeHtml(opponentSingularLabel())} decision process and common gameplay terms.`} This reference does not change the current game.</p></div></div>${guideInstructionsHtml(false)}<section class="card help-list">
    <details><summary>Tombs Beyond Counting</summary><p>The Guide supports the official White Dwarf 517 expansion through three mutually exclusive Tomb World variants: Flayer Curse Infected Tomb, Destroyer Cult Tomb, and Crownworld of the Dynasty Tomb. A selected variant can substitute additional Necron NPOs, add its corresponding Tomb World event, and apply variant-specific rules. Select the variant before NPO deployment. The manual Add NPO tool remains limited to the Standard inventory; expansion operatives enter play only through their rules-driven replacement flows. Consult the official publication for authoritative wording.</p></details>
    ${isPvpMode()?'':'<details><summary>Deadly Encounters: Tomb Worlds</summary><p>This is the official optional expansion from White Dwarf 521, February 2026. The Guide implements only its PvE solo method. Player operatives reveal persistent features; NPOs never reveal them, although revealed features can affect NPOs. Rooms and eligible markers use separate D33 tables, and every feature rule is unique across the battle. Deadly Encounters is independent from Restless Tomb. Consult the official publication for authoritative wording.</p></details>'}
    <details><summary>What does ${escapeHtml(playerSideLabel())} mean?</summary><p>${isPvpMode()?'The operatives from the selected player-controlled Kill Team.':'Your solo player-controlled Kill Team operatives.'}</p></details>
    <details><summary>What is a ${escapeHtml(opponentSingularLabel())}?</summary><p>${isPvpMode()?'A Necron operative controlled by the second player. The Guide validates choices and tracks the battle, but does not choose its actions or targets.':'A non-player operative controlled by the Guide’s decision tree.'}</p></details>
    <details><summary>What is Threat Level?</summary><p>A 0–15 alert meter that rises from loud or destructive actions. Higher Threat produces higher grades, more reinforcements, and eventually Tomb World events.</p></details>
    <details><summary>What is Threat Grade?</summary><p>Grade 0 at Threat 0, Grade 1 at 1–5, Grade 2 at 6–10, and Grade 3 at 11–15. Reinforcements normally equal the current grade after Turning Point 1.</p></details>
    <details><summary>How does alternating activation work?</summary><p>The side with initiative activates first. The Guide then alternates ${escapeHtml(playerSideLabel())} and ${escapeHtml(opponentSingularLabel())} activations whenever both sides still have ready operatives. If one side runs out, the other finishes its remaining activations.</p></details>
    <details><summary>What happens during the Strategy Phase?</summary><p>The Guide readies operatives, applies mission Ready rules, determines initiative, then processes Tomb World events and reinforcements.</p></details>
    <details><summary>How are saves and damage handled?</summary><p>${isPvpMode()?'Roll physical dice and enter each result when prompted.':'The Guide rolls gameplay dice automatically.'} Resolve retained successes with the current Core rules. The Guide shows the canonical profile and records the resulting damage; the resulting damage is committed with the completed combat action.</p></details>
  </section>`;}


  function battlefieldLabel(number){return Number(number)>6?'2025 Map 0'+(Number(number)-6):'Map '+number;}
  function battlefieldNumber(){return state.battlefieldNumber||mission()?.number;}
  function canChooseBattlefield(){return experimentalFeaturesEnabled()&&['solo','pvp'].includes(state.gameMode);}
  function battlefieldImage(number){
    const markers=window.TombWorldReconTracking.searchSites(number);
    const showSites=mission().number==='03';
    const overlay=showSites||number==='03'?markers.map(([x,y],i)=>
      `<circle cx="${x}" cy="${y}" r="30" fill="#101b18"/>`+(showSites?
        `<circle cx="${x}" cy="${y}" r="26" fill="#06251b" stroke="#5cffac" stroke-width="5"/><text x="${x}" y="${y+13}" text-anchor="middle" fill="white" font-size="39" font-weight="bold">${i+1}</text>`:'' )).join(''):'';
    return `<span class="battlefield-image"><img class="official-map-image" width="1070" height="930" src="Assets/Maps/mission-${number}.png?v=${APP_VERSION}" alt="${battlefieldLabel(number)}">${overlay?`<svg viewBox="0 0 1070 930" aria-hidden="true">${overlay}</svg>`:''}</span>`;
  }
  function battlefieldPicker(){
    const selected=battlefieldNumber();
    return `<h3>${escapeHtml(mission().name)}</h3>
      <div class="battlefield-tools"><button class="btn secondary" id="randomMap">Random Map</button></div>
      <div class="battlefield-grid">${window.TombWorldReconTracking.battlefields.map(number=>`
        ${number==='07'?'</div><h4>Approved Ops 2025</h4><div class="battlefield-grid">':''}
        <div class="battlefield-tile">
          <button type="button" data-battlefield="${number}" aria-pressed="${number===selected}">
            ${battlefieldImage(number)}<strong>${battlefieldLabel(number)}</strong>
            ${number===mission().number?'<small>Recommended</small>':''}
          </button>
          ${number===selected?`<button type="button" id="previewMap" aria-label="Expand ${battlefieldLabel(number)}" aria-haspopup="dialog">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6"/>
            </svg>
          </button>`:''}
        </div>`).join('')}</div>
      <div class="wizard-actions"><button class="btn ghost" id="setupBack">Back</button><button class="btn primary" id="setupNext">Use ${battlefieldLabel(selected)}</button></div>`;
  }
  function chooseBattlefield(number){
    if(number!==battlefieldNumber()){
      state.battlefieldNumber=number;
      state.setupChecks={};state.reconTerrain=null;
      invalidateStartingNpoSetup();
      window.TombWorldReconTracking.resetSession();
    }
    save();
  }

  function boardSvg(id){
    const currentMission=mission();
    const missionNumber=battlefieldNumber();
    return `<figure class="official-map-card">
      <div class="official-map-heading">
        <div><span>MISSION MAP</span><strong>${escapeHtml(currentMission.number)} · ${escapeHtml(currentMission.name)}</strong></div>
        <small>${battlefieldLabel(missionNumber)}</small>
      </div>
      ${battlefieldImage(missionNumber)}
    </figure>`;
  }

  function renderGuideMapMarker(marker){
    const [x,y,rawLabel]=marker;
    const label=escapeHtml(rawLabel);
    if(rawLabel==='SARCOPHAGUS') return `<g class="guide-map-marker guide-map-sarcophagus" transform="translate(${x} ${y})"><rect x="-58" y="-22" width="116" height="44" rx="12"/><path d="M-38 0H38"/><text y="5" text-anchor="middle">S</text><text class="guide-map-marker-caption" y="42" text-anchor="middle">SARCOPHAGUS</text></g>`;
    if(rawLabel==='ESCAPE') return `<g class="guide-map-marker guide-map-exit" transform="translate(${x-12} ${y})"><path d="M-36 -21H-8V-35L23 0-8 35V21H-36Z"/><text class="guide-map-marker-caption" x="-46" y="5" text-anchor="end">ESCAPE</text></g>`;
    if(rawLabel==='BREACH') return `<g class="guide-map-marker guide-map-breach" transform="translate(${x} ${y})"><circle r="17"/><path d="M-8 8 8-8M-8-8 8 8"/><text class="guide-map-marker-caption" y="38" text-anchor="middle">BREACH</text></g>`;
    if(rawLabel==='REGROUP') return `<g class="guide-map-marker guide-map-regroup" transform="translate(${x} ${y})"><circle r="27"/><path d="M-12 0H12M0-12V12"/><text class="guide-map-marker-caption" y="46" text-anchor="middle">REGROUP</text></g>`;
    return `<g class="guide-map-marker guide-map-objective" transform="translate(${x} ${y})"><path d="M0-18 18 0 0 18-18 0Z"/><text y="5" text-anchor="middle">${label}</text></g>`;
  }
  function rosterBreakdown(){const counts={};state.roster.forEach(n=>counts[n.type]=(counts[n.type]||0)+1);return Object.entries(counts).sort(([a],[b])=>compareNpoDisplayNames(a,b)).map(([k,v])=>`${v} ${k}${v>1?'s':''}`).join(' · ')||'No starting NPOs';}
  function showAddNpo(){
    const inventory=npoInventory(),types=sortedNposForDisplay(Object.keys(npoDefinitions));
    showModal(`Add ${opponentSingularLabel()}`,`<div class="field"><label>${escapeHtml(opponentSingularLabel())} type</label><select id="newNpoType">${types.map(type=>`<option value="${escapeHtml(type)}" ${inventory[type].remaining?'':'disabled'}>${escapeHtml(type)} — ${inventory[type].remaining} remaining</option>`).join('')}</select></div><div id="newNpoLoadout"></div><div class="wizard-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="confirmAdd">Add ${escapeHtml(opponentSingularLabel())}</button></div>`);
    const renderLoadout=()=>{const type=$('#newNpoType').value,definition=npoDefinition(type),isolatorUsed=state.roster.some(npo=>npo.type===TOMB_CRAWLER_TYPE&&npo.weaponId===ISOLATOR_LOADOUT);$('#newNpoLoadout').innerHTML=definition?.loadoutOptions?`<div class="field"><label>Loadout</label><select id="newNpoWeapon">${definition.loadoutOptions.map(option=>`<option value="${option.id}" ${option.id===ISOLATOR_LOADOUT&&isolatorUsed?'disabled':''}>${escapeHtml(option.name)}</option>`).join('')}</select></div>`:'';};
    $('#newNpoType').onchange=renderLoadout;renderLoadout();
    $('#confirmAdd').onclick=()=>{const type=$('#newNpoType').value;if(!type||!npoInventory()[type]?.remaining){showToast(`No ${type||'NPO'} model remains available.`);return;}const npo=createNpo(type,undefined,{weaponId:$('#newNpoWeapon')?.value});if(!commitNpoRoster([...state.roster,npo],'add that NPO'))return;if(state.startingNpoGeneration)selectStartingNpos(state.startingNpoGeneration);log(`${npoName(npo)} added to the battlefield.`);closeModal();save();render();};
  }
  function changeNpoLoadout(id,weaponId){
    if(state.turningPoint>0)return;
    const candidate=state.roster.map(npo=>npo.id===id?{...npo,weaponId,attack:canonicalAttackProfile(npoAttackProfiles({...npo,weaponId},'shoot')[0]||npoAttackProfiles({...npo,weaponId},'melee')[0])}:npo);
    if(!commitNpoRoster(candidate,'change that loadout')){render();return;}
    save();render();
  }
  function adjustPlayerWounds(id,d,{activationBookkeeping=false}={}){
    const definition=playerDefinition(id);
    if(!definition||!isPlayerOperativeInPlay(id))return;
    const maxWounds=Number(definition.wounds||0), before=playerCurrentWounds(id);
    const wounds=Math.max(0,Math.min(maxWounds,before+d));
    if(wounds===before)return before;
    state.playerWounds=state.playerWounds||{};
    state.playerWounds[id]=wounds;
    const casualties=new Set(state.playerCasualtyIds||[]);
    if(wounds===0){
      casualties.add(id);
      if(!state.playerActivatedIds.includes(id))state.playerActivatedIds.push(id);
    }else if(before===0)casualties.delete(id);
    state.playerCasualtyIds=[...casualties];
    state.playerReady=playerOperativesRemaining();
    const preservingCurrentActivation=activationBookkeeping&&activePlayerActivation()?.operativeId===id;
    if(preservingCurrentActivation){save();render();return wounds;}
    if(checkGameEnd())return wounds;
    setNextActivation(state.nextSide||'npo');
    save();render();
    return wounds;
  }
  function adjustWounds(id,d){
    const n=state.roster.find(x=>x.id===id);
    if(!n)return;
    const wasOut=n.battlefieldState==='out-of-action';
    const wounds=Math.max(0,Math.min(n.maxWounds,n.wounds+d));
    if(wasOut&&wounds>0&&activeNpos().length>=MAX_NPOS){
      showToast(`Only ${MAX_NPOS} active NPOs can be on the battlefield.`);
      return;
    }
    n.wounds=wounds;
    if(n.wounds===0){
      n.ready=false;
      n.deployed=false;
      n.battlefieldState='out-of-action';
    }else if(wasOut){
      n.deployed=true;
      n.battlefieldState='deployed';
      n.dormant=true;
      n.ready=false;
    }
    if(checkGameEnd())return;
    save();render();
  }
  function deleteNpo(id){
    if(state.turningPoint>0){showToast('NPOs remain allocated after gameplay begins.');return;}
    state.roster=state.roster.filter(x=>x.id!==id);
    if(state.startingNpoGeneration)selectStartingNpos(state.startingNpoGeneration);
    save();render();
  }

  async function animateMissionDice(operation,context={}){
    const supplied=context.missionDice;
    const requestKey=diceRequestKey('mission',state.missionId,context.activationId||context.operativeId||state.missionActionContext?.operativeId,context.siteId||context.roomId||state.missionActionContext?.siteId||state.missionActionContext?.roomId,operation.id);
    const previousPending=state.pendingDice;
    if(previousPending?.status==='committed'&&previousPending.requestKey!==requestKey&&state.missionRuntime?.pendingDiceResults?.[previousPending.requestKey]){
      acknowledgeDiceRequest(previousPending.requestKey);
    }
    const saved=state.missionRuntime?.pendingDiceResults?.[requestKey];
    const candidate=Array.isArray(supplied)?supplied:saved;
    const suppliedDice=Array.isArray(candidate)&&candidate.length===operation.dice.count
      &&candidate.every(value=>Number.isInteger(value)&&value>=1&&value<=operation.dice.sides)?candidate.slice():null;
    const dice=suppliedDice||await requestDiceResults({
      count:operation.dice.count,
      sides:operation.dice.sides,
      title:operation.label||'MISSION ROLL',
      instruction:`Roll ${operation.dice.count}D${operation.dice.sides} on the tabletop and enter each result.`,requestKey,resumeKind:'mission',resumeData:{missionId:state.missionId,operationId:operation.id,activationId:context.activationId||'',operativeId:context.operativeId||state.missionActionContext?.operativeId||'',siteId:context.siteId||state.missionActionContext?.siteId||'',roomId:context.roomId||state.missionActionContext?.roomId||''}
    });
    const result={dice,total:dice.reduce((sum,value)=>sum+value,0)};
    if(isPvpMode()){
      state.missionRuntime=state.missionRuntime||{};
      state.missionRuntime.pendingDiceResults={...(state.missionRuntime.pendingDiceResults||{}),[requestKey]:[...dice]};
      save();
    }
    if(isPvpMode())return result;
    return new Promise((resolve,reject)=>{
      let settled=false;
      showModal(operation.label||'Mission Roll',`<div class="dice-row animated-roll" id="missionDiceRoll">${dice.map(()=>rollingDieHtml()).join('')}</div><p>Rolling ${operation.dice.count}D${operation.dice.sides}…</p>`,()=>{if(!settled)reject(new TombWorldMissionEngine.MissionEngineError('DICE_CANCELLED','Mission dice roll was cancelled.'));});
      if(dice.length)void TombWorldDiceSfx.play();
      missionDialogLocked=true;
      setTimeout(()=>{
        if(!modal.open)return;
        settled=true;
        $('#missionDiceRoll').className='dice-row settled';
        $('#missionDiceRoll').innerHTML=dice.map(value=>dieHtml({value})).join('');
        modalBody.querySelector('p').textContent=`Dice: ${dice.join(' + ')} · Total: ${dice.reduce((sum,value)=>sum+value,0)}`;
        setTimeout(()=>{missionDialogLocked=false;closeModal();resolve(result);},450);
      },DICE_ROLL_ANIMATION_MS);
    });
  }

  function requestMissionNumber(operation){
    if(operation.id==='controllingPlayerOperatives'&&state.missionReadyContext?.turningPoint===state.turningPoint){
      return Promise.resolve(state.missionReadyContext.sarcophagusControllers);
    }
    return new Promise((resolve,reject)=>{
      let submitted=false;
      const minimum=operation.minimum??0;
      const maximum=Math.min(operation.maximum??20,Math.max(minimum,inPlayLivingPlayerOperativeCount()));
      const label=operation.label||'Mission value';
      const initial=Math.max(minimum,Math.min(operation.default??minimum,maximum));
      showModal(operation.title||'Mission Input',`<div class="field"><label for="missionNumericInput">${escapeHtml(label)}</label><input id="missionNumericInput" type="number" inputmode="numeric" step="1" min="${minimum}" max="${maximum}" value="${initial}" aria-describedby="missionNumericError"><small class="field-error" id="missionNumericError" aria-live="polite"></small></div><div class="wizard-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="confirmMissionNumber">Continue</button></div>`,()=>{if(!submitted)reject(new TombWorldMissionEngine.MissionEngineError('INPUT_CANCELLED','Mission input was cancelled.'));});
      const input=$('#missionNumericInput'),confirm=$('#confirmMissionNumber'),error=$('#missionNumericError');
      const validate=()=>{
        const value=Number(input.value),valid=input.value.trim()!==''&&Number.isInteger(value)&&value>=minimum&&value<=maximum;
        error.textContent=valid?'':`Enter a whole number from ${minimum} to ${maximum}.`;
        confirm.disabled=!valid;
        input.setAttribute('aria-invalid',String(!valid));
        return valid;
      };
      input.addEventListener('input',validate);
      input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!confirm.disabled){event.preventDefault();confirm.click();}});
      confirm.onclick=()=>{
        if(!validate())return;
        const value=Number(input.value);
        if(operation.id==='controllingPlayerOperatives'){
          state.missionReadyContext={turningPoint:state.turningPoint,sarcophagusControllers:value};save();
        }
        submitted=true;closeModal();resolve(value);
      };
      validate();
    });
  }

  async function runMissionEvent(execute){
    if(missionOperationResolving||!objectiveEngine)return null;
    missionOperationResolving=true;
    try{return await execute();}
    catch(error){
      if(!['INPUT_CANCELLED','DICE_CANCELLED'].includes(error.code)){console.error('[MissionEngine]',error);showToast('The mission action could not be completed. Please try again.');}
      return null;
    }finally{missionOperationResolving=false;}
  }

  function missionLifecycleContext(overrides={}){
    return {
      turningPoint:state.turningPoint,
      phase:state.phase,
      activationId:overrides.activationId??null,
      gameplay:{
        turningPoint:state.turningPoint,
        phase:state.phase,
        activationNumber:state.activationNumber,
        activeSide:state.nextSide,
        playerOperativeCount:Array.isArray(state.playerRoster)?state.playerRoster.length:0,
        escapedOperativeCount:state.missionState?.escapedIds?.length||0
      },
      ...overrides
    };
  }

  function activationIdFromState(sourceState,side,operativeId){
    const turningPoint=Number(sourceState?.turningPoint||0);
    const activationNumber=Number(sourceState?.activationNumber||0);
    return `${turningPoint}:${activationNumber+1}:${side}:${operativeId}`;
  }

  function missionActivationId(side,operativeId){
    return activationIdFromState(state,side,operativeId);
  }

  function notifyMissionActivationStarted(side,operativeId){
    const activationId=missionActivationId(side,operativeId);
    if(missionActivationStarts.has(activationId))return;
    missionActivationStarts.add(activationId);
    const hookName=side==='player'?'onPlayerActivationStarted':'onNpoActivationStarted';
    void executeMissionLifecycleHook(hookName,{activationId,operativeId});
  }

  async function executeMissionLifecycleHook(hookName,overrides={}){
    if(!objectiveEngine)return [];
    const events=objectiveDefinition?.hooks?.[hookName]||[];
    const outcomes=await runMissionEvent(()=>objectiveEngine.executeMissionHook(hookName,missionLifecycleContext(overrides)));
    if(!outcomes)return null;
    for(let index=0;index<outcomes.length;index++){
      const outcome=outcomes[index];
      if(outcome.status!=='completed')continue;
      const event=events[index]||{};
      const change=outcome.changes?.[0];
      if(change)log(`${event.label||event.id||'Mission event'}: progress changed from ${change.before} to ${change.after}.`);
      save();
      if(change)showMissionResult(String(event.label||event.id||'Mission event').toUpperCase(),outcome);
    }
    return outcomes;
  }

  function missionHistoryText(entry){
    const change=entry.changes?.[0];
    if(['mission-feature-opened','mission-feature-corrected','transponder-search','transponder-carrier','transponder-drop','transponder-escape'].includes(entry.type))return entry.summary||entry.title;
    if(entry.operativeId)return `${entry.title||'Mission activity'}: ${playerName(entry.operativeId)}`;
    if(!change)return entry.summary||entry.title||'Mission activity recorded.';
    const delta=change.after-change.before;
    return `${entry.title||'Mission activity'}: ${delta>0?'+':''}${delta}`;
  }

  function missionOperation(operationId){
    const actions=objectiveDefinition?.actions||[];
    const hooks=Object.values(objectiveDefinition?.hooks||{}).flat();
    return [...actions,...hooks].flatMap(event=>event.operations||[]).find(operation=>operation.id===operationId)||null;
  }

  function missionDetailsContentFallback(){
    const selected=mission();
    return `<div class="mission-details"><h3>${escapeHtml(selected?.name||'Selected Mission')}</h3><section><h4>Objective</h4><p>${escapeHtml(presentSideTerminology(selected?.objective||'Review the mission rules and track progress on the tabletop.'))}</p></section><section><h4>Battle settings</h4>${difficultySummary()}<p>Restless Tomb: ${state.restlessTombEnabled?'On':'Off'} (Official Expansion - White Dwarf 521)</p>${isPvpMode()?'':`<p>Deadly Encounters: ${deadlyEncountersStatusLabel()} (Official Expansion - White Dwarf 521)</p>`}</section><p class="muted">Automated mission progress is not available for this mission.</p></div><div class="wizard-actions"><button class="btn primary" data-close>Close</button></div>`;
  }

  function missionDetailsContent(){
    if(!objectiveEngine)return missionDetailsContentFallback();
    const model=objectiveEngine.getMissionDetailsModel();
    const objective=model.objectives[0];
    const history=model.history.slice(0,objectiveDefinition.presentation.historyDisplayCount||5);
    if(missionEngine()?.type==='transponder'){
      const activity=history.length?`<ul class="mission-history">${history.map(entry=>`<li><span>${escapeHtml(missionHistoryText(entry))}</span>${entry.turningPoint?`<small>Turning Point ${entry.turningPoint}</small>`:''}</li>`).join('')}</ul>`:'<p class="muted mission-history-empty">No mission activity yet.</p>';
      return `<div class="mission-details"><h3>RECOVER TRANSPONDER</h3>${missionProgressRenderers.transponder(missionEngine(),state.missionState||freshMissionState())}<section><h4>Recent Activity</h4>${activity}</section></div><div class="wizard-actions"><button class="btn primary" data-close>Close</button></div>`;
    }
    if(missionEngine()?.type==='escape'){
      const activity=history.length?`<ul class="mission-history">${history.map(entry=>`<li><span>${escapeHtml(missionHistoryText(entry))}</span>${entry.turningPoint?`<small>Turning Point ${entry.turningPoint}</small>`:''}</li>`).join('')}</ul>`:'<p class="muted mission-history-empty">No mission activity yet.</p>';
      return `<div class="mission-details"><h3>${escapeHtml(model.name)}</h3>${objective.completed?'<p class="mission-complete-status">✓ Mission Objective Achieved</p>':`<section><h4>Objective</h4><p>${escapeHtml(presentSideTerminology(model.objectiveSummary))}</p></section>`}${missionProgressRenderers.escape(missionEngine(),state.missionState||freshMissionState())}<section><h4>Recent Activity</h4>${activity}</section></div><div class="wizard-actions"><button class="btn primary" data-close>Close</button></div>`;
    }
    if(!objective)return `<div class="mission-details"><h3>${escapeHtml(model.name)}</h3><section><h4>Battle settings</h4>${difficultySummary()}<p>Restless Tomb: ${state.restlessTombEnabled?'On':'Off'} (Official Expansion - White Dwarf 521)</p>${isPvpMode()?'':`<p>Deadly Encounters: ${deadlyEncountersStatusLabel()} (Official Expansion - White Dwarf 521)</p>`}</section><section><h4>Objective</h4><p>${escapeHtml(presentSideTerminology(model.objectiveSummary))}</p></section><section><h4>Recent Activity</h4>${history.length?`<ul class="mission-history">${history.map(entry=>`<li><span>${escapeHtml(presentSideTerminology(missionHistoryText(entry)))}</span></li>`).join('')}</ul>`:'<p class="muted mission-history-empty">No mission activity yet.</p>'}</section></div><div class="wizard-actions"><button class="btn primary" data-close>Close</button></div>`;
    const completedDuring=objective.completedTurningPoint?`<section><h4>Completed during</h4><p>Turning Point ${objective.completedTurningPoint}</p></section>`:'';
    const activity=history.length?`<ul class="mission-history">${history.map(entry=>`<li><span>${escapeHtml(presentSideTerminology(missionHistoryText(entry)))}</span>${entry.turningPoint?`<small>Turning Point ${entry.turningPoint}</small>`:''}</li>`).join('')}</ul>`:'<p class="muted mission-history-empty">No mission activity yet.</p>';
    return `<div class="mission-details"><h3>${escapeHtml(model.name)}</h3><section><h4>Battle settings</h4>${difficultySummary()}<p>Restless Tomb: ${state.restlessTombEnabled?'On':'Off'} (Official Expansion - White Dwarf 521)</p>${isPvpMode()?'':`<p>Deadly Encounters: ${deadlyEncountersStatusLabel()} (Official Expansion - White Dwarf 521)</p>`}</section>${objective.completed?'<p class="mission-complete-status">✓ Objective Complete</p>':`<section><h4>Objective</h4><p>${escapeHtml(presentSideTerminology(model.objectiveSummary))}</p></section>`}${completedDuring}<section><h4>${objective.completed?'Final Progress':'Progress'}</h4><p class="mission-progress">${objective.value} / ${objective.target}</p></section><section><h4>Recent Activity</h4>${activity}</section></div><div class="wizard-actions"><button class="btn primary" data-close>Close</button></div>`;
  }

  function showMissionDetails(){
    let completed=false;
    let content;
    try{completed=Boolean(objectiveEngine?.getMissionHudModel().completed);content=missionDetailsContent();}
    catch(error){console.warn('[MissionEngine] Mission details unavailable.',error);content=missionDetailsContentFallback();}
    showModal(completed?'MISSION STATUS':'MISSION DETAILS',content);
    bindMissionProgressControls();
  }

  function showMissionResult(title,outcome){
    if(!objectiveEngine||!objectiveDefinition||!outcome){console.warn('[MissionEngine] Mission result dialog skipped because result data is unavailable.');return;}
    const change=outcome.changes?.[0],dice=Object.values(outcome.results||{})[0]?.dice||[],model=objectiveEngine.getMissionHudModel();
    const objective=objectiveDefinition.objectives.find(item=>item.id===change?.objectiveId);
    const delta=change?Math.abs(change.after-change.before):0;
    const decreased=change&&change.after<=change.before;
    const detail=objective?(decreased?(delta?`${objective.label} repaired: ${delta}`:`No ${objective.label} repaired.`):`${objective.label} added: ${delta}`):'Mission result recorded.';
    const completed=Boolean(model.completed&&change&&change.before<model.target);
    const completionDialog=objectiveDefinition.dialogs?.[objectiveDefinition.completion?.dialogId]||{};
    const total=dice.reduce((sum,value)=>sum+value,0);
    const inputs=Object.entries(outcome.inputs||{}).map(([id,value])=>`<p>${escapeHtml(missionOperation(id)?.label||id)}: <strong>${value}</strong></p>`).join('');
    const diceResult=dice.length?`<div class="dice-row settled">${dice.map(value=>dieHtml({value})).join('')}</div><p>Dice: ${dice.join(' + ')}${dice.length>1?` · Total: ${total}`:''}</p>`:'';
    const progress=objective?`<div class="summary-box"><strong>Progress: ${model.value} / ${model.target} ${escapeHtml(objective.label)}</strong></div>`:'';
    showModal(completed?(completionDialog.title||'MISSION OBJECTIVE COMPLETE'):title,`<div class="mission-roll-result">${completed?`<h3>${escapeHtml(objectiveDefinition.name)}</h3><p class="mission-complete-status">✓ ${escapeHtml(objective.label)}</p>`:''}${diceResult}${inputs}<p>${detail}</p>${progress}${completed?`<p>${escapeHtml(completionDialog.message||'Continue the battle.')}</p>`:''}</div><div class="wizard-actions"><button class="btn primary" data-close>${completed?'Continue the battle':'Continue'}</button></div>`);
  }

  function showEscapeTargetMet(){
    const progress=escapeMissionProgress();
    const completionDialog=objectiveDefinition?.dialogs?.[objectiveDefinition.completion?.dialogId]||{};
    showModal(completionDialog.title||'ESCAPE TARGET MET',`<div class="mission-roll-result"><h3>${escapeHtml(objectiveDefinition?.name||mission()?.name)}</h3><p class="mission-complete-status">✓ Mission Objective Achieved</p><div class="summary-box"><strong>Escape Requirement: ${Math.min(progress.escapedCount,progress.escapeRequirement)} / ${progress.escapeRequirement}</strong><br>Total Escaped: ${progress.escapedCount} / ${progress.total}<br>Operatives Remaining: ${progress.remaining}</div><p><strong>You have achieved the mission objective. Continue the battle to extract your remaining operatives.</strong></p></div><div class="wizard-actions"><button class="btn primary" id="continueExtraction">Continue Extraction</button></div>`);
    $('#continueExtraction').onclick=()=>{
      state.missionState.objectiveAcknowledged=true;
      save();closeModal();render();
    };
  }

  function showMissionConfirmation(options,onConfirm){
    options=options&&typeof options==='object'?options:{};
    showModal(options.title||'Confirm Mission Activity',`<p>${escapeHtml(options.description||'')}</p><p>${escapeHtml(options.message||'')}</p><div class="wizard-actions"><button class="btn ghost" data-close>${escapeHtml(options.cancelLabel||'Cancel')}</button><button class="btn primary" id="confirmMissionDialog">${escapeHtml(options.confirmLabel||'Confirm')}</button></div>`);
    $('#confirmMissionDialog').onclick=typeof onConfirm==='function'?onConfirm:closeModal;
  }

  function clearPendingBreach(stage){
    if(stage.sequential){cancelCurrentHumanPlayerAction();return;}
    state.missionActionContext=null;
    state.combatState={side:'player',stage:{...stage}};
    save();
    showPlayerActivation(stage);
  }

  function beginBreachSarcophagus(stage){
    const operativeId=stage.playerOperativeId;
    const activationId=missionActivationId('player',operativeId);
    const activation=activePlayerActivation();
    const apCost=Number(activation?.pendingAction?.cost??breachSarcophagusApCost(operativeId));
    const remainingAp=Number(activation?.remainingAp??stage.apl??3);
    if(!canOfferBreachSarcophagus(stage,operativeId)){if(stage.sequential)cancelCurrentHumanPlayerAction();return;}
    if(remainingAp<apCost){showToast('Not enough AP to Breach the sarcophagus.');if(stage.sequential)cancelCurrentHumanPlayerAction();return;}
    if(apCost===1&&(stage.shoot||stage.charge)){showToast('The Breach reduction cannot be combined with Shoot or Charge in this activation.');if(stage.sequential)cancelCurrentHumanPlayerAction();return;}
    state.combatState={side:'player',stage:{...stage}};
    state.missionActionContext={missionId:state.missionId,actionId:'breachSarcophagus',side:'player',operativeId,activationId,apCost,remainingAp,step:'control-range',controlRangeConfirmed:null,enemyControlRangeConfirmed:null,committed:false,diceRolled:false,dice:[],previousTotal:null,newTotal:null,victoryCommitted:false};
    save();renderBreachSarcophagusStep(stage);
  }

  function checkBreachEnemyRange(stage,context){
    if(!reconTrackingEnabled()||state.phase!=='firefight')return false;
    const token=state,turn=state.turningPoint,activationNumber=state.activationNumber,id=context.operativeId,actorKey='p:'+id;
    const valid=()=>state===token&&state.turningPoint===turn&&state.activationNumber===activationNumber&&state.missionActionContext===context&&context.step==='enemy-control-range'&&context.activationId===missionActivationId('player',id);
    const resolve=within=>{
      if(!valid()||typeof within!=='boolean')return false;
      if(within){clearPendingBreach(stage);showToast('Breach unavailable: operative is within NPO control range. No AP spent.');return true;}
      context.enemyControlRangeConfirmed=true;context.enemyControlRangeSource='recon';context.step='confirmation';save();renderBreachSarcophagusStep(stage);return true;
    };
    const enemies=activeNpos();
    if(!enemies.length)return resolve(false);
    if(reconBreachChecks.has(context))return resolve(reconBreachChecks.get(context));
    const models=[{key:actorKey,side:'player',base:Number(playerDefinition(id)?.baseSize)},...enemies.map(n=>({key:'n:'+n.id,side:'npo',base:Number(npoDefinition(n.type)?.baseSize)}))];
    const known=window.TombWorldReconTracking.confirmedEnemyControlRange?.({token,turn,activationNumber,missionNumber:battlefieldNumber(),models,actorKey});
    if(typeof known==='boolean'){reconBreachChecks.set(context,known);return resolve(known);}
    reconBreachChecks.set(context,null);
    const resume=(_snapshot,within)=>{if(!valid())return;reconBreachChecks.set(context,typeof within==='boolean'?within:null);if(!resolve(within))renderBreachSarcophagusStep(stage);};
    try{if(showReconTracking(null,false,false,{id,valid,controlCheck:actorKey,complete:resume,manual:()=>resume(null,null),closed:()=>resume(null,null)}))return true;}
    catch(error){recordReconLaunchError(error);}
    return false;
  }

  function renderBreachSarcophagusStep(stage){
    const context=state.missionActionContext;
    if(!context||context.missionId!==state.missionId||context.actionId!=='breachSarcophagus')return stage.sequential?cancelCurrentHumanPlayerAction():showPlayerActivation(stage);
    if(context.operativeId!==stage.playerOperativeId||context.activationId!==missionActivationId('player',stage.playerOperativeId)){
      state.missionActionContext=null;save();showToast('The active operative changed. Breach was not performed.');if(stage.sequential)cancelCurrentHumanPlayerAction();else showPlayerActivation(stage);return;
    }
    if(context.committed&&context.diceRolled&&!context.newTotal){performBreachSarcophagus(stage,true);return;}
    if(context.step==='control-range'){
      showModal('Breach Sarcophagus',`<h3 id="breachControlQuestion">Is this operative within the sarcophagus’s control range?</h3><p>Select Yes only if the operative is close enough to control the sarcophagus objective marker.</p><div class="wizard-actions"><button class="btn ghost" id="breachControlNo">No</button><button class="btn primary" id="breachControlYes">Yes</button></div><div class="wizard-actions breach-navigation"><button class="btn ghost" id="cancelBreach" aria-label="Cancel and abandon Breach Sarcophagus">Cancel</button></div>`,undefined,'breach-control-range');
      $('#breachControlNo').onclick=()=>clearPendingBreach(stage);
      $('#breachControlYes').onclick=()=>{context.controlRangeConfirmed=true;context.step='enemy-control-range';save();renderBreachSarcophagusStep(stage);};
      $('#cancelBreach').onclick=()=>clearPendingBreach(stage);
      return;
    }
    if(context.step==='enemy-control-range'){
      if(checkBreachEnemyRange(stage,context))return;
      showModal('Breach Sarcophagus',`<h3 id="breachEnemyQuestion">Is this operative outside the control range of every NPO?</h3><p>An operative cannot perform Breach while it is within an enemy operative’s control range.</p><div class="wizard-actions"><button class="btn ghost" id="breachEnemyNo">No</button><button class="btn primary" id="breachEnemyYes">Yes</button></div><div class="wizard-actions breach-navigation"><button class="btn ghost" id="breachBackToControl" aria-label="Back to the sarcophagus control-range question">Back</button></div>`,undefined,'breach-enemy-range');
      $('#breachEnemyNo').onclick=()=>clearPendingBreach(stage);
      $('#breachEnemyYes').onclick=()=>{context.enemyControlRangeConfirmed=true;context.enemyControlRangeSource='manual';context.step='confirmation';save();renderBreachSarcophagusStep(stage);};
      $('#breachBackToControl').onclick=()=>{context.enemyControlRangeConfirmed=null;context.step='control-range';save();renderBreachSarcophagusStep(stage);};
      return;
    }
    const total=Number(objectiveEngine?.getObjectiveValue('destructionPoints')||state.missionState?.destruction||0);
    showModal('Breach Sarcophagus',`<div class="summary-box"><strong>${escapeHtml(playerName(context.operativeId))}</strong><br>AP available: ${context.remainingAp}<br>Breach AP cost: ${context.apCost}<br>Destruction Points: ${total} / 20${context.enemyControlRangeSource==='recon'?'<br>Camera: outside NPO control range':''}</div><p>Spend ${context.apCost} AP. The Guide automatically rolls 2D6 and adds the total to the sarcophagus’s Destruction Points.</p><div class="wizard-actions breach-navigation"><button class="btn primary" id="performBreach">Perform Breach</button></div><div class="wizard-actions breach-navigation"><button class="btn ghost" id="breachBackToEnemy" aria-label="Back to the previous Breach question">Back</button></div>`,undefined,'breach-confirmation');
    $('#breachBackToEnemy').onclick=()=>{const automated=context.enemyControlRangeSource==='recon';context.enemyControlRangeConfirmed=null;context.enemyControlRangeSource=null;context.step=automated?'control-range':'enemy-control-range';if(automated)context.controlRangeConfirmed=null;save();renderBreachSarcophagusStep(stage);};
    $('#performBreach').onclick=()=>performBreachSarcophagus(stage);
  }

  async function performBreachSarcophagus(stage,resume=false){
    const context=state.missionActionContext,button=$('#performBreach');
    if(button)button.disabled=true;
    if(!context||context.newTotal!=null||context.operativeId!==stage.playerOperativeId||context.activationId!==missionActivationId('player',stage.playerOperativeId))return;
    if(!context.controlRangeConfirmed||!context.enemyControlRangeConfirmed)return clearPendingBreach(stage);
    if(!context.committed){
      if(Number(activePlayerActivation()?.remainingAp??stage.apl??3)<context.apCost){showToast('Not enough AP to Breach the sarcophagus.');return clearPendingBreach(stage);}
      try{
        const requestKey=diceRequestKey('mission','04',context.activationId,'breach-sarcophagus',context.operativeId);
        context.dice=await requestDiceResults({count:2,sides:6,title:'BREACH SARCOPHAGUS',instruction:'Roll 2D6 on the tabletop and enter each result.',rollerLabel:playerName(context.operativeId),requestKey,resumeKind:'breach-sarcophagus',resumeData:{missionId:state.missionId,activationId:context.activationId,operativeId:context.operativeId}});
        context.committed=true;context.diceRolled=true;context.step='result';
        stage.missionBreachCommitted=true;stage.missionBreachCost=context.apCost;
        state.combatState={side:'player',stage:{...stage}};save();acknowledgeDiceRequest(requestKey);
      }catch(error){
        if(button)button.disabled=false;
        console.error('[Breach Sarcophagus Dice]',error);
        return;
      }
    }
    const outcome=await runMissionEvent(()=>objectiveEngine.executeMissionAction('breachSarcophagus',{...missionLifecycleContext({activationId:context.activationId,operativeId:context.operativeId}),side:'player',remainingAp:context.remainingAp,apCost:context.apCost,controlRangeConfirmed:true,enemyControlRangeConfirmed:true,missionDice:context.dice}));
    if(!outcome)return;
    const change=outcome.changes[0];context.previousTotal=change.before;context.newTotal=change.after;
    state.missionState.destruction=change.after;
    stage.missionBreachRecord={operativeId:context.operativeId,activationId:context.activationId,apCost:context.apCost,dice:[...context.dice],previousTotal:change.before,newTotal:change.after};
    state.combatState={side:'player',stage:{...stage}};
    log(`${playerName(context.operativeId)} performed Breach Sarcophagus for ${context.apCost} AP. Rolled ${context.dice.join(' and ')} and added ${change.after-change.before} Destruction Points: ${change.before} to ${change.after}.`);
    save();
    const won=change.after>=20;
    if(won&&!state.gameEnd){
      context.previousPhase=state.phase;
      context.victoryCommitted=true;
      state.gameEnd='victory';state.completed=true;state.phase='end';
      state.finalResolution=state.finalResolution||{};
      save();
    }
    showModal(won?'MISSION OBJECTIVE COMPLETE':'BREACH SARCOPHAGUS',`<div class="mission-roll-result"><div class="dice-row settled">${context.dice.map(value=>dieHtml({value})).join('')}</div><p>Dice: ${context.dice.join(' + ')} · Total: ${context.dice.reduce((sum,value)=>sum+value,0)}</p><p>Destruction Points added: ${change.after-change.before}</p><div class="summary-box"><strong>Progress: ${change.after} / 20 Destruction Points</strong></div>${won?'<p>The sarcophagus has been destroyed. The Player team is victorious.</p>':''}</div><div class="wizard-actions"><button class="btn primary" id="breachResultContinue">${won?'View Victory':'Return to Activation'}</button></div>`);
    $('#breachResultContinue').onclick=async()=>{
      if(won){
        if(stage.sequential){commitHumanPlayerAction(stage);await completeHumanPlayerActivation();}
        void finalizeMissionCompletion('victory',context.previousPhase||'firefight');
      }
      else if(stage.sequential){completePlayerActivation(stage);}
      else {state.missionActionContext=null;save();showPlayerActivation(stage);}
    };
  }

  function confirmMissionAction(){
    const action=objectiveDefinition?.actions?.[0];
    if(!action){console.warn('[MissionEngine] No mission action is available.');return;}
    const dice=action.operations.find(operation=>operation.type==='requestDiceRoll')?.dice;
    const diceLabel=dice?`${dice.count}D${dice.sides}`:'Dice';
    showMissionConfirmation({...action.confirmation,description:action.description,confirmLabel:`Roll ${diceLabel}`},async()=>{
      closeModal();
      const outcome=await runMissionEvent(()=>objectiveEngine.executeMissionAction(action.id,{turningPoint:state.turningPoint,phase:state.phase}));
      if(!outcome)return;
      save();log(`${action.label}: progress changed from ${outcome.changes[0].before} to ${outcome.changes[0].after}.`);render();showMissionResult(action.label.toUpperCase(),outcome);
    });
  }

  function isUsableFocusTarget(element){
    if(!element||element.hidden||element.disabled||element.getAttribute('aria-hidden')==='true')return false;
    if(element.closest('[hidden],[inert],[aria-hidden="true"]'))return false;
    const collapsedDetails=element.closest('details:not([open])');
    if(collapsedDetails&&!collapsedDetails.querySelector(':scope > summary')?.contains(element))return false;
    const style=getComputedStyle(element);
    return style.display!=='none'&&style.visibility!=='hidden';
  }

  let modalFocusGeneration=0;
  function focusInitialDialogControl(dialog,focusContainerOnTouch=false,focusGeneration=modalFocusGeneration){
    if(!dialog)return;
    const selectors='select:not([disabled]),input:not([disabled]),textarea:not([disabled]),button:not([disabled]),a[href],[role="button"][tabindex="0"]';
    const preferred=$$('[data-dialog-focus]:not([disabled])',dialog).find(isUsableFocusTarget);
    const firstInteractive=$$(selectors,dialog).find(isUsableFocusTarget);
    const coarsePointer=window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    const target=focusContainerOnTouch&&coarsePointer?dialog:preferred||firstInteractive||dialog;
    requestAnimationFrame(()=>{
      if(focusGeneration!==modalFocusGeneration||!target?.isConnected)return;
      try{target.focus({preventScroll:true});}catch{target.focus();}
    });
  }

  function restoreDialogControlFocus(dialog,controlId,focusGeneration=modalFocusGeneration){
    if(!controlId)return;
    requestAnimationFrame(()=>{
      if(focusGeneration!==modalFocusGeneration)return;
      const target=document.getElementById(controlId);
      if(!dialog.contains(target)||!isUsableFocusTarget(target))return;
      try{target.focus({preventScroll:true});}catch{target.focus();}
    });
  }

  function closeTouchSelectAfterCommit(select,onComplete){
    const coarsePointer=window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    if(!coarsePointer){onComplete();return;}
    const focusGeneration=modalFocusGeneration;
    requestAnimationFrame(()=>{
      if(focusGeneration!==modalFocusGeneration||!modal.open)return;
      if(document.activeElement===select)select.blur();
      onComplete();
    });
  }

  let modalFocusSequence=0;
  function showModal(title,content,onClose,focusKey=null){
    const focusGeneration=++modalFocusGeneration;
    const active=document.activeElement;
    if(active&&!modal.contains(active))modal._returnFocus=active;
    const activeControlId=modal.contains(active)?active.id:null;
    const nextFocusKey=focusKey??++modalFocusSequence;
    const shouldFocus=!modal.open||modal._focusKey!==nextFocusKey;
    const shouldRestoreFocus=modal._skipFocusRestoreId!==activeControlId;
    modal._skipFocusRestoreId=null;

    modal.classList.remove('combat-resolution-modal','experimental-roster-rail-modal');
    modalBody.innerHTML=`<div class="modal-inner"><h2 id="modalTitle">${escapeHtml(title)}</h2>${content}</div>`;
    // Scroll the long human activation within its own dialog on iOS, not the page.
    modal.classList.toggle('human-activation-modal',Boolean(modalBody.querySelector('.human-activation-shell')));
    modal.setAttribute('aria-labelledby','modalTitle');
    modal.setAttribute('tabindex','-1');
    if(!modal.open)modal.showModal();
    if(!toast.hidden&&toast.parentElement!==modal)modal.append(toast);
    // Trim transparent portrait margins in shared Aggressive Defence and Hot result cards.
    window.TombWorldFightPortraitScale?.mountSpecialResult(modalBody);
    modal._focusKey=nextFocusKey;
    modal._onClose=onClose;
    $$('[data-close]',modal).forEach(b=>b.onclick=closeModal);
    renderOperativeStatusPanel();

    modal.scrollTop=0;
    modalBody.scrollTop=0;
    if(shouldFocus){
      if(modal.querySelector('[data-touch-dialog-focus-container]'))focusInitialDialogControl(modal,true,focusGeneration);
      else focusInitialDialogControl(modal);
    }
    else if(shouldRestoreFocus)restoreDialogControlFocus(modal,activeControlId);
  }
  function closeModal(){
    const focusGeneration=++modalFocusGeneration;
    missionDialogLocked=false;
    if(modal.open)modal.close();
    if(toast.parentElement===modal)toastHome.append(toast);
    const cb=modal._onClose;
    const returnFocus=modal._returnFocus;
    const returnFocusId=returnFocus?.id;
    modal._onClose=null;
    modal._returnFocus=null;
    modal._focusKey=null;
    modal._skipFocusRestoreId=null;
    if(cb)cb();
    if(returnFocus?.isConnected||returnFocusId)requestAnimationFrame(()=>{
      if(focusGeneration!==modalFocusGeneration||modal.open)return;
      const target=returnFocus.isConnected?returnFocus:document.getElementById(returnFocusId);
      if(target?.isConnected)target.focus({preventScroll:true});
    });
  }
  modal.addEventListener('cancel',e=>{e.preventDefault();if(!missionDialogLocked)closeModal();});
  modal.addEventListener('keydown',event=>{
    if(event.key!=='Tab')return;
    const controls=$$('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[href],[role="button"][tabindex="0"]',modal).filter(isUsableFocusTarget);
    if(!controls.length){event.preventDefault();modal.focus();return;}
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  });

  function hideToast(){clearTimeout(showToast.t);toast.hidden=true;}
  function showToast(text){
    const container=modal.open?modal:toastHome;
    if(toast.parentElement!==container)container.append(toast);
    toastMessage.textContent=text;toast.hidden=false;
    clearTimeout(showToast.t);showToast.t=setTimeout(hideToast,6500);
  }
  function deadlyFeatureNames(ids){return (ids||[]).map(id=>DeadlyEncounters.features.find(feature=>feature.id===id)?.name).filter(Boolean);}
  function deadlyStableId(prefix){return `${prefix}-${globalThis.crypto?.randomUUID?.()||`${Date.now().toString(36)}-${state.deadlyEncountersState.resolutionHistory.length.toString(36)}`}`;}
  function deadlyEntityList(records,emptyText){
    const entries=Object.values(records||{});
    if(!entries.length)return `<p class="muted">${escapeHtml(emptyText)}</p>`;
    return `<ul class="deadly-entity-list">${entries.map(entity=>{const names=deadlyFeatureNames(entity.featureIds);return `<li><strong>${escapeHtml(entity.label)}</strong><span class="feature-status">${names.length?`Active — ${names.map(escapeHtml).join(' + ')}`:`${entity.eligible?'Eligible':'Not unexplored'} — unresolved`}</span>${names.length?`<small>Revealed in Turning Point ${entity.turningPoint||'—'}. ${escapeHtml(entity.featureIds.map(id=>DeadlyEncounters.features.find(feature=>feature.id===id)?.summary).filter(Boolean).join(' '))}</small>`:''}</li>`;}).join('')}</ul>`;
  }
  function deadlyOperativeOptions(){
    const players=selectedPlayerOperatives().filter(operative=>playerCurrentWounds(operative.id)>0).map(operative=>({id:operative.id,label:`Player — ${playerName(operative.id)}`}));
    const npos=activeNpos().map(operative=>({id:operative.id,label:`NPO — ${npoName(operative)}`}));
    return [...players,...npos];
  }
  function showDeadlyEncountersPanel(){
    if(isPvpMode())return;
    const de=state.deadlyEncountersState,locations=Object.entries(de.operativeLocations).filter(([,roomId])=>roomId);
    showModal('Deadly Encounters: Tomb Worlds',`<p><strong>Status:</strong> ${deadlyEncountersStatusLabel()} · <span class="rule-classification official">Official Expansion - White Dwarf 521</span></p>${deadlyEncountersActive()?`<section class="deadly-section"><h3>Rooms</h3>${deadlyEntityList(de.rooms,'No rooms registered.')}</section><section class="deadly-section"><h3>Eligible markers</h3>${deadlyEntityList(de.objectives,'No markers registered.')}${Object.keys(de.objectives).length>3?'<p class="nonblocking-note">More than three markers are registered. Three is an official recommendation, not a limit.</p>':''}</section><section class="deadly-section"><h3>Operative room locations</h3>${locations.length?`<ul>${locations.map(([operativeId,roomId])=>`<li>${escapeHtml(deadlyOperativeOptions().find(item=>item.id===operativeId)?.label||operativeId)} — ${escapeHtml(de.rooms[roomId]?.label||'Outside registered rooms')}</li>`).join('')}</ul>`:'<p class="muted">No battlefield room locations recorded.</p>'}</section><section class="deadly-section"><h3>Active and pending effects</h3><p>${de.temporaryEffects.length?`${de.temporaryEffects.length} temporary effect(s) active.`:'No temporary effects.'}</p><p>${de.pendingResolution?'A mandatory resolution is pending.':'No resolution pending.'}</p></section><div class="game-menu-grid"><button class="btn primary" id="recordDeadlyEncounter">Record Deadly Encounter</button><button class="btn secondary" id="registerDeadlyRoom">Register Room</button><button class="btn secondary" id="registerDeadlyObjective">Register Marker</button><button class="btn secondary" id="updateDeadlyLocation">Update Room Location</button><button class="btn secondary" id="updateDeadlyCarrier">Update Carried Marker</button><button class="btn ghost" id="correctDeadlyRecord">Correct Location or Encounter</button></div>`:'<p>Deadly Encounters is disabled for this battle. No feature prompts or effects apply.</p>'}<p class="source-note">Concise play aid based on White Dwarf 521, February 2026. Consult the official publication for authoritative wording.</p><div class="wizard-actions"><button class="btn primary" data-close>Close</button></div>`);
    if(!deadlyEncountersActive())return;
    $('#registerDeadlyRoom').onclick=showRegisterDeadlyRoom;
    $('#registerDeadlyObjective').onclick=showRegisterDeadlyObjective;
    $('#recordDeadlyEncounter').onclick=showRecordDeadlyEncounter;
    $('#updateDeadlyLocation').onclick=showUpdateDeadlyLocation;
    $('#updateDeadlyCarrier').onclick=showUpdateDeadlyCarrier;
    $('#correctDeadlyRecord').onclick=showCorrectDeadlyRecord;
  }
  function showRegisterDeadlyRoom(){
    showModal('Register Unexplored Room',`<div class="field"><label for="deadlyRoomLabel">Room label</label><input id="deadlyRoomLabel" maxlength="60" placeholder="Northern Chamber"></div><div class="field"><label for="deadlyDropZone">Drop-zone classification</label><select id="deadlyDropZone"><option value="none">No drop zone</option><option value="player">Player drop zone</option><option value="npo">NPO drop zone</option><option value="both">Both drop zones</option></select></div><p class="muted">Rooms with no drop zone, an NPO drop zone, or both drop zones are unexplored. A Player-only drop-zone room is not.</p><div class="wizard-actions"><button class="btn ghost" id="backDeadlyPanel">Cancel</button><button class="btn primary" id="confirmDeadlyRoom">Register Room</button></div>`);
    $('#backDeadlyPanel').onclick=showDeadlyEncountersPanel;$('#confirmDeadlyRoom').onclick=()=>{const label=$('#deadlyRoomLabel').value.trim();if(!label){showToast('Enter a room label.');return;}const id=deadlyStableId('room');state.deadlyEncountersState=DeadlyEncounters.registerRoom(state.deadlyEncountersState,{id,label,missionId:state.missionId,dropZone:$('#deadlyDropZone').value});log(`Deadly Encounters: registered room ${label}.`);save();showDeadlyEncountersPanel();};
  }
  function showRegisterDeadlyObjective(){
    showModal('Register Eligible Marker',`<div class="field"><label for="deadlyObjectiveLabel">Objective or mission marker label</label><input id="deadlyObjectiveLabel" maxlength="60" placeholder="Objective A"></div><p>Register only markers the player declares eligible. The recommendation of three markers is not a hard limit.</p><div class="wizard-actions"><button class="btn ghost" id="backDeadlyPanel">Cancel</button><button class="btn primary" id="confirmDeadlyObjective">Register Marker</button></div>`);
    $('#backDeadlyPanel').onclick=showDeadlyEncountersPanel;$('#confirmDeadlyObjective').onclick=()=>{const label=$('#deadlyObjectiveLabel').value.trim();if(!label){showToast('Enter a marker label.');return;}const id=deadlyStableId('marker');state.deadlyEncountersState=DeadlyEncounters.registerObjective(state.deadlyEncountersState,{id,label,missionId:state.missionId,eligible:true});log(`Deadly Encounters: registered eligible marker ${label}.`);save();showDeadlyEncountersPanel();};
  }
  function showRecordDeadlyEncounter(){
    const de=state.deadlyEncountersState,roomOptions=Object.values(de.rooms).filter(room=>room.eligible&&!room.featureIds.length),objectiveOptions=Object.values(de.objectives).filter(marker=>marker.eligible&&!marker.featureIds.length),operatives=deadlyOperativeOptions();
    showModal('Record Deadly Encounter',`<p>Only a Player operative can reveal a feature. Room entry interrupts movement; resolve the feature before completing affected movement.</p><div class="field"><label for="deadlyTrigger">Discovery trigger</label><select id="deadlyTrigger"><option value="opened">Opened an unexplored room</option><option value="entered">Entered an unexplored room</option><option value="contested">First contested an eligible marker</option><option value="controlled">First controlled an eligible marker</option></select></div><div class="field"><label for="deadlyEntity">Room or marker</label><select id="deadlyEntity"></select></div><div class="field"><label for="deadlyOperative">Triggering Player operative</label><select id="deadlyOperative"><option value="">Select operative</option>${operatives.filter(item=>item.label.startsWith('Player')).map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join('')}</select></div><div class="wizard-actions"><button class="btn ghost" id="backDeadlyPanel">Cancel</button><button class="btn primary" id="confirmDeadlyDiscovery">Roll official D33</button></div>`);
    const refresh=()=>{const room=['opened','entered'].includes($('#deadlyTrigger').value),items=room?roomOptions:objectiveOptions;$('#deadlyEntity').innerHTML=items.length?items.map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join(''):'<option value="">No unresolved eligible record</option>';};refresh();$('#deadlyTrigger').onchange=refresh;$('#backDeadlyPanel').onclick=showDeadlyEncountersPanel;
    $('#confirmDeadlyDiscovery').onclick=()=>{const triggerType=$('#deadlyTrigger').value,entityId=$('#deadlyEntity').value,operativeId=$('#deadlyOperative').value;if(!entityId||!operativeId){showToast('Select an unresolved record and Player operative.');return;}const room=['opened','entered'].includes(triggerType),actionId=`manual-${Date.now().toString(36)}`,context={missionId:state.missionId,turningPoint:state.turningPoint,activationId:`tp${state.turningPoint}-a${state.activationNumber}`,actionId,actionType:'manual-record',actingSide:'player',operativeId,triggerType,...(room?{roomId:entityId,entityType:'room',entityId}:{objectiveId:entityId,entityType:'objective',entityId})};const result=DeadlyEncounters.discover(state.deadlyEncountersState,true,context);state.deadlyEncountersState=result.state;result.attempts?.forEach(attempt=>log(`Deadly Encounters D33 ${attempt.result}: ${attempt.status}${attempt.reason?` — ${attempt.reason}`:''}`));const names=deadlyFeatureNames(result.featureIds);log(`Deadly Encounters: ${room?'room':'marker'} ${result.entity?.label||entityId} revealed ${names.join(' and ')||result.message}.`);save();if(result.entity&&!result.duplicate&&result.featureIds.length){try{void TombWorldNarration.playDeadlyEncounter(result.featureIds,DeadlyEncounters.transactionId(context));}catch{/* Narration is optional and must never affect discovery. */}}showDeadlyResult(result,room,triggerType);};
  }
  function showDeadlyResult(result,isRoom,triggerType){
    const names=deadlyFeatureNames(result.featureIds),features=result.featureIds.map(id=>DeadlyEncounters.features.find(feature=>feature.id===id)).filter(Boolean);
    showModal(result.exhausted?'Official Table Exhausted':'Deadly Encounter Revealed',`<p class="d33-result" aria-label="D33 results ${result.attempts.map(attempt=>attempt.result).join(', ')}"><strong>D33:</strong> ${result.attempts.map(attempt=>`<span>${attempt.result}</span>`).join(' ')}</p>${names.length?`<h3>${names.map(escapeHtml).join(' + ')}</h3><ol class="resolution-steps">${features.map(feature=>`<li><strong>${escapeHtml(feature.automation)}</strong>: ${escapeHtml(feature.summary)}</li>`).join('')}</ol>`:`<p>${escapeHtml(result.message)}</p>`}${isRoom&&triggerType==='entered'?'<p><strong>Resume movement now</strong>, applying the revealed rule to the remaining action.</p>':''}<p class="source-note">Consult White Dwarf 521 for authoritative wording.</p><div class="wizard-actions"><button class="btn primary" id="ackDeadlyResult">Acknowledge and Continue</button></div>`);$('#ackDeadlyResult').onclick=showDeadlyEncountersPanel;
  }
  function showUpdateDeadlyLocation(){
    const rooms=Object.values(state.deadlyEncountersState.rooms),operatives=deadlyOperativeOptions();showModal('Update Operative Room Location',`<div class="field"><label for="deadlyLocationOperative">Deployed living operative</label><select id="deadlyLocationOperative">${operatives.map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join('')}</select></div><div class="field"><label for="deadlyLocationRoom">Current room</label><select id="deadlyLocationRoom"><option value="">Outside registered rooms</option>${rooms.map(room=>`<option value="${escapeHtml(room.id)}">${escapeHtml(room.label)}</option>`).join('')}</select></div><p class="muted">Use after Reposition, Dash, Charge, Fall Back, teleportation, or NPO movement. Pause first if a Player operative enters an unexplored room.</p><div class="wizard-actions"><button class="btn ghost" id="backDeadlyPanel">Cancel</button><button class="btn primary" id="confirmDeadlyLocation">Save Location</button></div>`);$('#backDeadlyPanel').onclick=showDeadlyEncountersPanel;$('#confirmDeadlyLocation').onclick=()=>{const operativeId=$('#deadlyLocationOperative').value,roomId=$('#deadlyLocationRoom').value||null;if(!operativeId)return;state.deadlyEncountersState.operativeLocations[operativeId]=roomId;log(`Deadly Encounters: corrected room location for ${deadlyOperativeOptions().find(item=>item.id===operativeId)?.label||operativeId}.`);save();showDeadlyEncountersPanel();};
  }
  function showUpdateDeadlyCarrier(){
    const markers=Object.values(state.deadlyEncountersState.objectives),operatives=deadlyOperativeOptions();showModal('Update Carried Marker',`<div class="field"><label for="deadlyCarrierMarker">Objective or mission marker</label><select id="deadlyCarrierMarker">${markers.map(marker=>`<option value="${escapeHtml(marker.id)}">${escapeHtml(marker.label)}</option>`).join('')}</select></div><div class="field"><label for="deadlyCarrierOperative">Current carrier</label><select id="deadlyCarrierOperative"><option value="">Not carried</option>${operatives.map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)}</option>`).join('')}</select></div><p class="muted">The feature remains attached when the marker is picked up, dropped, or transferred. Measure from the carrier while carried.</p><div class="wizard-actions"><button class="btn ghost" id="backDeadlyPanel">Cancel</button><button class="btn primary" id="confirmDeadlyCarrier">Save Carrier</button></div>`);$('#backDeadlyPanel').onclick=showDeadlyEncountersPanel;$('#confirmDeadlyCarrier').onclick=()=>{const marker=state.deadlyEncountersState.objectives[$('#deadlyCarrierMarker').value];if(!marker)return;marker.carrierId=$('#deadlyCarrierOperative').value||null;log(`Deadly Encounters: ${marker.label} is ${marker.carrierId?'now carried':'no longer carried'}.`);save();showDeadlyEncountersPanel();};
  }
  function showCorrectDeadlyRecord(){showModal('Correct Location or Encounter',`<p>Location corrections can be recorded directly. To correct a committed encounter, record a note; damage, movement, dice, and model placement are not silently reversed.</p><div class="field"><label for="deadlyCorrection">Correction note</label><textarea id="deadlyCorrection" rows="4" maxlength="300"></textarea></div><label class="check-row"><input id="confirmPhysicalCorrection" type="checkbox"><span>I understand physical tabletop effects may require manual reversal.</span></label><div class="wizard-actions"><button class="btn ghost" id="backDeadlyPanel">Cancel</button><button class="btn danger" id="confirmDeadlyCorrection">Record Correction</button></div>`);$('#backDeadlyPanel').onclick=showDeadlyEncountersPanel;$('#confirmDeadlyCorrection').onclick=()=>{const note=$('#deadlyCorrection').value.trim();if(!note||!$('#confirmPhysicalCorrection').checked){showToast('Enter a note and confirm the tabletop warning.');return;}state.deadlyEncountersState.resolutionHistory.push({type:'correction',note,time:new Date().toISOString()});log(`Deadly Encounters correction: ${note}`);save();showDeadlyEncountersPanel();};}
  function isNewGameSetupActive(){return state.screen==='setup';}
  function isBattleComplete(){return state.screen==='game'&&Boolean(state.gameEnd);}
  function isGuidedPlayActive(){return state.screen==='game'&&!isBattleComplete();}
  function canOpenHelp(){return isNewGameSetupActive()||isGuidedPlayActive()||isBattleComplete();}
  function openHelpFromGameMenu(){
    closeModal();
    renderHelp();
    app.insertAdjacentHTML('afterbegin',`<div class="reference-return"><button class="btn primary" id="returnToGameMenu">Return to Game Menu</button><small>Reference screens do not change setup or guided play.</small></div>`);
    $('#returnToGameMenu').onclick=()=>{
      showGameMenu();
      requestAnimationFrame(()=>$('#menuHelp')?.focus({preventScroll:true}));
    };
  }
  function showGameMenu(){
    const inGame=state.screen==='game';
    const homeSettings=state.screen==='home';
    const content=`${homeSettings?'':'<p>Open a reference screen without changing the guided play sequence, or begin a completely new game.</p>'}
      <div class="game-menu-grid">
        ${homeSettings?'':`<button class="btn primary" data-game-view="play">Return to Guided Play</button>
        ${inGame?`${deadlyEncountersActive()?'<button class="btn secondary" id="menuDeadlyEncounters">Deadly Encounters</button>':''}
        <button class="btn secondary" data-game-view="mission">Mission & Map</button>
        <button class="btn secondary" data-game-view="roster">${escapeHtml(opponentSingularLabel())} Roster</button>
        <button class="btn secondary" data-game-view="player-roster">${escapeHtml(playerSideLabel())} Roster</button>
        <button class="btn secondary" data-game-view="journal">Battle Journal</button>`:''}
        ${canOpenHelp()?'<button class="btn secondary" id="menuHelp" type="button">Help</button>':''}
        <button class="btn secondary" id="menuAbout" type="button">About</button>
        <button class="btn secondary" id="menuRecoverRecap" type="button">Recover Last Battle Recap</button>`}
        <div class="ambient-toggle-row">
          <span id="narrationLabel">Narration</span>
          <button class="ambient-toggle" id="narrationToggle" type="button" role="switch" aria-labelledby="narrationLabel" aria-checked="${TombWorldNarration.isPreferenceEnabled()}">
            <span class="ambient-toggle-state">${TombWorldNarration.isPreferenceEnabled()?'On':'Off'}</span><span class="ambient-toggle-track" aria-hidden="true"><span></span></span>
          </button>
        </div>
        <div class="ambient-toggle-row">
          <span id="ambientNoiseLabel">Ambient Noise</span>
          <button class="ambient-toggle" id="ambientNoiseToggle" type="button" role="switch" aria-labelledby="ambientNoiseLabel" aria-checked="${ambientEnabled}">
            <span class="ambient-toggle-state">${ambientEnabled?'On':'Off'}</span><span class="ambient-toggle-track" aria-hidden="true"><span></span></span>
          </button>
        </div>
        <div class="ambient-toggle-row">
          <span id="diceRollLabel">Dice Roll</span>
          <button class="ambient-toggle" id="diceRollToggle" type="button" role="switch" aria-labelledby="diceRollLabel" aria-checked="${TombWorldDiceSfx.isPreferenceEnabled()}">
            <span class="ambient-toggle-state">${TombWorldDiceSfx.isPreferenceEnabled()?'On':'Off'}</span><span class="ambient-toggle-track" aria-hidden="true"><span></span></span>
          </button>
        </div>
        ${homeSettings||!isPvpMode()?`<div class="ambient-toggle-row">
          <span id="cameraEnabledLabel">Battlefield Camera</span>
          <button class="ambient-toggle" id="cameraEnabledToggle" type="button" role="switch" aria-labelledby="cameraEnabledLabel" aria-checked="${cameraEnabled}">
            <span class="ambient-toggle-state">${cameraEnabled?'On':'Off'}</span><span class="ambient-toggle-track" aria-hidden="true"><span></span></span>
          </button>
        </div>`:''}
        ${supportsInAppVolumeControl()?`<div class="game-volume-row">
          <label for="gameVolume">Volume</label>
          <div class="game-volume-control">
            <svg class="game-volume-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16 9 L21 15 M21 9 L16 15"></path></svg>
            <input id="gameVolume" type="range" min="0" max="100" step="1" value="${TombWorldNarration.isMasterEnabled()?Math.round(preferredGameVolume*100):0}" aria-valuetext="${TombWorldNarration.isMasterEnabled()?`${Math.round(preferredGameVolume*100)} percent`:'Muted'}" style="--volume-percent:${TombWorldNarration.isMasterEnabled()?Math.round(preferredGameVolume*100):0}%">
            <svg class="game-volume-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16 8.5c1.3 1.8 1.3 5.2 0 7M19 6c2.7 3.2 2.7 8.8 0 12"></path></svg>
          </div>
        </div>`:''}
      </div>
      ${checkForUpdates?`<button class="btn secondary" id="checkForUpdates">${updateNotice.hidden?'Check for Updates':'Update App'}</button>`:''}
      ${homeSettings?'<button class="btn primary big-action" data-close>Done</button>':`<div class="game-menu-session">
        <button class="btn ghost" id="menuExportSave">Export Save</button>
        <button class="btn ghost" id="menuImportSave">Import Save</button>
        <button class="btn danger" id="menuNewGame">Start New Game</button>
      </div>`}`;
    if(homeSettings)showModal('Settings',content);
    else showModal('Game Menu',content);
    $('#checkForUpdates')?.addEventListener('click',event=>checkForUpdates(event.currentTarget));
    $$('[data-game-view]',modal).forEach(button=>button.onclick=()=>{
      if(inGame){state.tab=button.dataset.gameView;save();}
      closeModal();
      render();
    });
    if(inGame&&deadlyEncountersActive())$('#menuDeadlyEncounters').onclick=showDeadlyEncountersPanel;
    if(!homeSettings&&canOpenHelp())$('#menuHelp').onclick=openHelpFromGameMenu;
    $('#narrationToggle').onclick=()=>{
      TombWorldNarration.setPreferenceEnabled(!TombWorldNarration.isPreferenceEnabled());
      syncNarrationControls();
    };
    $('#ambientNoiseToggle').onclick=()=>{
      ambientEnabled=!ambientEnabled;
      localStorage.setItem(AMBIENT_ENABLED_PREFERENCE_KEY,String(ambientEnabled));
      appliedAmbientEnabled=ambientEnabled;
      if(ambientEnabled){
        reconcileAmbientActiveState();
        if(shouldAmbientBeActive())void TombWorldAmbient.playFromGesture();
      }else TombWorldAmbient.stop();
      syncNarrationControls();
    };
    $('#diceRollToggle').onclick=()=>{
      const enabled=!TombWorldDiceSfx.isPreferenceEnabled();
      TombWorldDiceSfx.setPreferenceEnabled(enabled);
      if(enabled){
        if(TombWorldNarration.isMasterEnabled())void TombWorldDiceSfx.activateFromGesture();
      }else{
        diceGestureRecoveryRequired=false;
        TombWorldDiceSfx.stop();
        if(!narrationGestureRecoveryRequired)removeAudioGestureRecovery();
      }
      syncNarrationControls();
    };
    const cameraToggle=$('#cameraEnabledToggle');
    if(cameraToggle)cameraToggle.onclick=()=>{
      if(inGame){confirmNewGame({nextCameraSetting:!cameraEnabled});return;}
      setCameraEnabled(!cameraEnabled);
      cameraToggle.setAttribute('aria-checked',String(cameraEnabled));
      cameraToggle.querySelector('.ambient-toggle-state').textContent=cameraEnabled?'On':'Off';
      const setupCamera=$('#setupCameraEnabled');
      if(setupCamera)setupCamera.checked=cameraEnabled;
    };
    const gameVolume=$('#gameVolume');
    if(gameVolume)gameVolume.oninput=event=>{
      const percentage=Number(event.currentTarget.value);
      if(percentage===0){
        if(TombWorldNarration.isMasterEnabled())void setGameAudioEnabled(false);
        else syncNarrationControls();
        return;
      }
      preferredGameVolume=percentage/100;
      TombWorldNarration.setVolumeMultiplier(preferredGameVolume);
      TombWorldAmbient.setVolumeMultiplier(preferredGameVolume);
      TombWorldDiceSfx.setVolumeMultiplier(preferredGameVolume);
      writePreferredGameVolume();
      if(!TombWorldNarration.isMasterEnabled())void setGameAudioEnabled(true);
      else syncNarrationControls();
    };
    if(!homeSettings){
      $('#menuAbout').onclick=showAbout;
      $('#menuRecoverRecap').onclick=showRecoveredBattleRecap;
      $('#menuExportSave').onclick=exportSave;
      $('#menuImportSave').onclick=()=>importInput.click();
      $('#menuNewGame').onclick=confirmNewGame;
    }
  }

  function showAbout(){
    showModal('About',`<div class="about-intro">
        <p class="about-app-name">Tomb World Battle Guide</p>
        <p class="screen-version">Version ${APP_VERSION}</p>
        <p><strong>Created by J.R. Benning</strong></p>
        <p>Tomb World Battle Guide is a free, unofficial, fan-created companion for managing solo and two-player tabletop play. It is not a replacement for the official rules, publications, miniatures, terrain, cards, or other materials required to play.</p>
      </div>
      <div class="about-content">
        <section><h3>Project Status</h3><p>This project is provided without charge and is not operated for commercial gain.</p></section>
        <section><h3>Games Workshop Notice</h3><p>Tomb World Battle Guide is an unofficial fan-created project. It is not affiliated with, endorsed by, sponsored by, licensed by, or approved by Games Workshop Limited or any of its affiliates.</p><p>Games Workshop, Warhammer, Warhammer 40,000, Kill Team, Necron, Tomb World, and all associated names, logos, characters, factions, settings, artwork, and distinctive likenesses are trademarks, copyrights, or other intellectual property of Games Workshop Limited and/or its licensors.</p><p>All such intellectual property remains the property of its respective owners. No challenge to any ownership, trademark, copyright, or other proprietary right is intended.</p></section>
        <section><h3>Official Rules and Materials</h3><p>This application is intended only as an organizational and gameplay aid for players who own or otherwise have lawful access to the required official products and rules.</p><p>It does not grant access to, replace, or authorize reproduction of any Games Workshop rulebook, publication, data card, mission pack, image, artwork, model, terrain component, or other official material.</p><p>Players are responsible for consulting the current official rules, errata, balance updates, and publications. If this application conflicts with an official Games Workshop source, the official source controls.</p><p>No part of this application should be interpreted as legal permission to copy, distribute, publish, or commercially exploit Games Workshop intellectual property.</p></section>
        <section><h3>Project Content</h3><p>Original application code, interface design, and original project content are created by J.R. Benning except where otherwise stated.</p><p>Third-party names and references are used solely to identify the games, products, rules, and fictional elements with which this unofficial companion is intended to be used.</p><p>Any third-party material remains subject to the rights and terms of its respective owner.</p></section>
        <section><h3>Miniature Photography</h3><p>Miniature photographs featured in this application depict models from the creator’s personal collection, photographed independently for this unofficial, non-commercial tabletop companion. They are not official Games Workshop promotional product photographs.</p><p>Ownership of the physical miniatures and the independently produced photographs does not imply ownership of the underlying miniature designs, characters, faction names, distinctive likenesses, trademarks, or other intellectual property, which remain with Games Workshop Limited and/or their respective rights holders.</p><p>No ownership of, affiliation with, or permission to reproduce Games Workshop intellectual property is claimed or implied. This photography notice does not apply to separately sourced game materials, mission maps, or other artwork.</p></section>
        <section><h3>Software Disclaimer</h3><p>This application is provided &quot;as is&quot; and &quot;as available,&quot; without warranties of any kind, express or implied, including warranties of accuracy, completeness, reliability, merchantability, fitness for a particular purpose, availability, compatibility, or non-infringement.</p><p>Use of this application is at the user’s own risk. The author does not guarantee that the application is error-free, that its interpretation of any rule is correct, or that saved data will always remain available or compatible.</p><p>To the fullest extent permitted by applicable law, the author will not be liable for any direct, indirect, incidental, consequential, special, exemplary, or other damages arising from use of, inability to use, or reliance on this application.</p><p>Nothing in this notice excludes or limits liability where doing so would be prohibited by applicable law.</p></section>
        <section><h3>User Responsibility</h3><p>Users are responsible for verifying gameplay decisions against the official rules and for ensuring that their use of this application and any related materials complies with applicable laws and the terms imposed by the relevant rights holders.</p></section>
        <section><h3>Privacy</h3><p>Game state and preferences are stored locally in the user’s browser unless the user explicitly exports or shares them.</p><p><strong>Usage Analytics:</strong> This Guide uses Cloudflare Web Analytics to understand aggregate site traffic such as visits, device type, and referral source. Gameplay state, rosters, dice results, combat results, and saved battles are not intentionally sent to analytics. Offline use is not reported.</p><p class="muted">The app is hosted on GitHub Pages, whose server request logs are governed by GitHub’s own practices.</p></section>
        <section><h3>Contact</h3><p>Questions, corrections, attribution concerns, or rights-holder requests may be submitted through the project’s GitHub repository.</p><p>The author intends to address good-faith attribution, ownership, or rights-holder concerns promptly.</p><a class="btn secondary external-link" href="https://github.com/ImTheKeyMaster/TombWorldSoloGuide" target="_blank" rel="noopener noreferrer">Open Project Repository <span aria-hidden="true">↗</span><span class="sr-only"> (opens in a new tab)</span></a></section>
      </div>
      <div class="wizard-actions about-footer"><button class="btn primary" id="aboutBack" type="button">Back</button></div>`);
    $('#aboutBack').onclick=()=>{
      showGameMenu();
      requestAnimationFrame(()=>$('#menuAbout')?.focus({preventScroll:true}));
    };
  }

  function startNewGameSetup(){
    window.TombWorldRecap?.reset();
    try{localStorage.removeItem(RECAP_METADATA_KEY);}catch{}
    discardActiveManualDiceRequest();
    TombWorldNarration.stop();
    TombWorldAmbient.reset();
    TombWorldDiceSfx.stop();
    clearPendingBoardSetupMissionIntro();
    document.documentElement.classList.remove('desktop-game-background');
    gameBackground.style.backgroundImage='none';
    loadedBackgroundFilename=null;
    loadingBackgroundFilename=null;
    localStorage.removeItem(STORAGE_KEY);
    state=initialState();
    state.screen='setup';
    state.setupStep=0;
    ensureGameBackgroundSelection();
    objectiveEngine=null;
    objectiveDefinition=null;
    missionActivationStarts.clear();
    expandedRosterCategories=null;
    optionalRulesExpanded=false;
    lastRenderedSetupStepId=null;
    save();
    updateGameBackground();
    render();
  }
  function confirmNewGame({nextCameraSetting=null}={}){
    const cameraChange=typeof nextCameraSetting==='boolean';
    let confirmed=false;
    const warning=cameraChange?`<p>Turning the Battlefield Camera ${nextCameraSetting?'on':'off'} will start a new game.</p>`:'';
    showModal('Start New Game?',`${warning}<p>This will replace the current mission, roster, Threat, Turning Point, and Journal. Any locally recorded battle recap photos will also be deleted. Download the video first if you want to keep it.</p><div class="wizard-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn danger" id="confirmNewGame">Start New Game</button></div>`,cameraChange?()=>{
      if(!confirmed)showGameMenu();
    }:undefined);
    $('#confirmNewGame').onclick=()=>{
      confirmed=true;
      closeModal();
      if(cameraChange)setCameraEnabled(nextCameraSetting);
      startNewGameSetup();
    };
  }
  function exportSave(){
    if(objectiveEngine){
      const pendingDiceResults=state.missionRuntime?.pendingDiceResults;
      state.missionRuntime=objectiveEngine.getMissionRuntime();
      if(pendingDiceResults)state.missionRuntime.pendingDiceResults=pendingDiceResults;
    }
    const blob=new Blob([JSON.stringify(createPersistedSave(state),null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='tomb-world-battle-guide-save.json';a.click();URL.revokeObjectURL(a.href);
  }
  function migrationDetails(report){
    const details=[];
    if(report.aliasesApplied.length)details.push(`${report.aliasesApplied.length} legacy NPO ${report.aliasesApplied.length===1?'name was':'names were'} updated.`);
    if(report.instanceNamesRepaired.length)details.push(`${report.instanceNamesRepaired.length} missing NPO instance ${report.instanceNamesRepaired.length===1?'name was':'names were'} repaired.`);
    if(report.loadoutsNormalized.length)details.push(`${report.loadoutsNormalized.length} missing or legacy ${report.loadoutsNormalized.length===1?'loadout was':'loadouts were'} assigned a supported value.`);
    if(report.woundsClamped.length)details.push(`${report.woundsClamped.length} invalid wound ${report.woundsClamped.length===1?'value was':'values were'} corrected.`);
    if(report.pendingStateCleared.length)details.push('An unresolved action was returned to a stable game screen; committed wounds and effects were preserved.');
    return details.map(detail=>`<li>${escapeHtml(detail)}</li>`).join('');
  }
  function showMigrationNotice(report){
    showModal('NPO roster updated for v7',`<p>This save was updated to the current Tomb World NPO system. Known legacy names and loadouts were normalized, and obsolete NPO portrait and Obelisk Node Matrix fields were removed where present.</p>${migrationDetails(report)?`<ul>${migrationDetails(report)}</ul>`:''}<p>The game can continue.</p><div class="wizard-actions"><button class="btn primary" data-close>Continue</button></div>`);
  }
  function hasMeaningfulMigrationChanges(report){
    return report?.outcome==='migrated'&&Boolean(report.aliasesApplied.length||report.instanceNamesRepaired.length||report.instanceIdsCreated.length||report.instanceIdsRepaired.length||report.loadoutsNormalized.length||report.woundsClamped.length||report.portraitFieldsRemoved||report.matrixFieldsRemoved||report.temporaryEffectsRemoved||report.pendingStateCleared.length);
  }
  async function commitImported(candidate,report){
    const previous=state;
    try{
      discardActiveManualDiceRequest();
      state=normalizeState(candidate);state.screen=report.requiresRegeneration?'setup':'game';await loadObjectiveMission();ensureGameBackgroundSelection();if(!save())throw new Error('Browser storage rejected the migrated save.');
      render();
      if(state.pendingDice)await resumePendingDiceWorkflow();
      else await resumeCheckpointedGameplayContext();
      return true;
    }
    catch(error){
      state=previous;await loadObjectiveMission();render();
      if(state.pendingDice)await resumePendingDiceWorkflow();
      else await resumeCheckpointedGameplayContext();
      console.warn('[Persistence] Migrated import was not committed.',error);showToast('The imported save could not be committed; the current game is unchanged.');return false;
    }
  }
  function showRegenerationNotice(migration,source){
    const causes=[...migration.report.unsupportedRetiredTypes,...(migration.report.invalidVariantNpos||[]),...migration.report.invalidPhysicalLimits,...migration.report.errors];
    showModal('Current battle cannot be resumed',`<p>The current battle uses retired or invalid NPO data and cannot be resumed safely.</p>${causes.length?`<p><strong>Cause:</strong> ${causes.map(escapeHtml).join('; ')}</p>`:''}<p>The battle will return to setup and a new legal NPO roster must be generated. The selected mission, player team and roster choices, completed battle history, settings, and preferences will be preserved where possible.</p><div class="wizard-actions"><button class="btn ghost" data-close>Cancel</button>${source==='storage'?'<button class="btn secondary" id="migrationRecoverRecap">Recover Last Battle Recap</button>':''}<button class="btn danger" id="confirmLegacyReset">Return to Setup</button></div>`);
    if($('#migrationRecoverRecap'))$('#migrationRecoverRecap').onclick=showRecoveredBattleRecap;
    $('#confirmLegacyReset').onclick=async()=>{
      const reset=resetActiveBattle(migration.state);closeModal();
      if(await commitImported(reset,{...migration.report,requiresRegeneration:true}))showToast(source==='import'?'Imported battle could not be resumed. Your setup choices were preserved.':'Previous battle could not be resumed. Your setup choices were preserved.');
    };
  }
  importInput.addEventListener('change',async()=>{
    const f=importInput.files?.[0];if(!f)return;
    try{
      const data=JSON.parse(await f.text()),migration=migrateSupportedSave(data);
      if(migration.report.requiresRegeneration){showRegenerationNotice(migration,'import');return;}
      if(await commitImported(migration.state,migration.report)){
        if(hasMeaningfulMigrationChanges(migration.report))showMigrationNotice(migration.report);else showToast('Save imported.');
      }
    }catch(error){console.warn('[Persistence] Imported save could not be migrated; browser progress was left unchanged.',error);showToast(error.message?.includes('newer than supported')?'That save was created by a newer unsupported version.':'That file is not a valid Tomb World Battle Guide save.');}
    finally{importInput.value='';}
  });

  function bindCommon(){
    const versionBadge=$('.version');
    if(versionBadge) versionBadge.textContent=`v${APP_VERSION}`;
    gameMenuBtn.onclick=showGameMenu;
    settingsBtn.onclick=showGameMenu;
    syncNarrationControls();
    void TombWorldNarration.init();
  }

  // The Tomb UI is standard. Future trials use an independent, opt-in feature flag.
  function experimentalFeaturesEnabled(){
    return document.documentElement.dataset.experimental==='on';
  }
  function setExperimentalFeatures(enabled){
    document.documentElement.dataset.experimental=enabled?'on':'off';
    try{
      if(enabled)localStorage.setItem(EXPERIMENTAL_FEATURES_KEY,'on');
      else localStorage.removeItem(EXPERIMENTAL_FEATURES_KEY);
    }catch{
      // Preview mode still works for this session if preferences cannot be saved.
    }
    if(state.screen==='setup'){
      if(!enabled)state.choosingBattlefield=false;
      save();render();
    }
    else if(state.screen==='game'&&state.phase==='firefight'&&!modal.open)render();
  }
  function showExperimentalUiPanel(){
    experimentalUiToggle.checked=experimentalFeaturesEnabled();
    experimentalUiDialog.showModal();
  }
  let versionTapTimes=[];
  document.addEventListener('pointerup',event=>{
    if(!event.target.closest('.version,.screen-version'))return;
    const now=Date.now();
    versionTapTimes=versionTapTimes.filter(timestamp=>now-timestamp<=5000);
    versionTapTimes.push(now);
    if(versionTapTimes.length<7)return;
    versionTapTimes=[];
    showExperimentalUiPanel();
  });
  experimentalUiToggle.addEventListener('change',()=>setExperimentalFeatures(experimentalUiToggle.checked));
  experimentalUiClose.addEventListener('click',()=>experimentalUiDialog.close());

  function renderStartupRecovery(error){
    console.error('[Startup] Application restoration could not continue.',error);
    const explanation=String(error?.message||error||'Unknown startup error');
    app.innerHTML=`<section class="card startup-recovery" role="alert"><p class="eyebrow">RECOVERY</p><h2>The Guide could not finish loading</h2><p>Your stored save has not been deleted. This may be a loading or game-state error. Export your save before troubleshooting.</p><p class="startup-recovery-error"><strong>Error:</strong> <span>${escapeHtml(explanation)}</span></p><div class="wizard-actions"><button class="btn primary" id="retryStartup">Retry Loading</button><button class="btn secondary" id="exportStoredSave">Export Save</button></div></section>`;
    $('#retryStartup').onclick=()=>window.location.reload();
    $('#exportStoredSave').onclick=()=>{
      let stored;
      try{stored=localStorage.getItem(STORAGE_KEY);}
      catch(storageError){showToast('Save storage could not be accessed.');return;}
      if(!stored){showToast('No stored save is available to export.');return;}
      const blob=new Blob([stored],{type:'application/json'});
      const link=document.createElement('a');
      const downloadUrl=URL.createObjectURL(blob);
      link.href=downloadUrl;
      link.download='tomb-world-battle-guide-recovery-save.json';
      link.hidden=true;
      document.body.appendChild(link);
      link.click();
      setTimeout(()=>{link.remove();URL.revokeObjectURL(downloadUrl);},15000);
    };
    bindCommon();
  }

  if(startupInitializationError)renderStartupRecovery(startupInitializationError);
  else Promise.all([loadMissionPack(),loadPlayerManifest(),loadBackgroundManifest()])
    .then(async ([,manifest])=>{
      await loadObjectiveMission();
      recoverInvalidMission();
      if(['setup','game'].includes(state.screen)){
        const previousBackground=state.backgroundSelection?.landscape;
        ensureGameBackgroundSelection();
        if(state.backgroundSelection?.landscape!==previousBackground)save();
      }
      const teams=manifest.teams||[];
      if(teams.length===1){
        state.playerTeamId=teams[0].id;
        try{await loadPlayerTeamData(teams[0].id);}catch(error){console.error(error);}
      }else if(state.playerTeamId&&teams.some(team=>team.id===state.playerTeamId)){
        try{await loadPlayerTeamData(state.playerTeamId);}catch(error){console.error(error);}
      }else{
        state.playerTeamId='';
        state.playerTeamFile='';
        playerTeamData=null;
      }
      state.missionState=normalizeMissionState(state.missionState,missionDefinition(state.missionId),state.tracker);
      render();
      if(state.pendingDice)await resumePendingDiceWorkflow();
      else await resumeCheckpointedGameplayContext();
      if(pendingStoredMigration)showRegenerationNotice(pendingStoredMigration,'storage');
      else if(!storedMigrationNoticeShown&&hasMeaningfulMigrationChanges(loadedSave?.report)){
        if(save()){storedMigrationNoticeShown=true;showMigrationNotice(loadedSave.report);}
      }
    })
    .catch(error=>{
      renderStartupRecovery(error);
    });
})();
