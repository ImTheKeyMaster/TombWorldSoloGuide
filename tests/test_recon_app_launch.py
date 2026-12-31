"""Actual application startup and Recon launch from a deployed solo roster.
Only the test server exposes a fixture hook; production app contains no test API."""
from pathlib import Path
import json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
# Every supported player-team operative must carry its actual base diameter.
manifest=json.loads((ROOT/'Player_Operatives/manifest.json').read_text())
for team in manifest['teams']:
    data=json.loads((ROOT/'Player_Operatives'/team['file']).read_text())
    for operative in data['operatives']:
        assert isinstance(operative.get('baseSize'),(int,float)) and operative['baseSize']>0, (team['id'],operative['id'])
source=(ROOT/"app.js").read_text()
hook=r"""
  window.__reconFixture={
    ready:()=>Boolean(window.__reconStartupDone&&playerManifest?.teams?.length&&missions?.length),
    prepare:async()=>{
      state=initialState();
      Object.assign(state,{gameMode:'solo',screen:'game',tab:'play',phase:'between',turningPoint:0,missionId:'shifting-labyrinth',playerTeamId:'deathwatch',playerTeamFile:'DeathWatch.json'});
      await loadPlayerTeamData('deathwatch');
      state.playerRoster=playerTeamData.operatives.slice(0,5).map(o=>o.id);
      state.playerCount=state.playerReady=state.playerRoster.length;
      initializePlayerWounds();
      state.roster.push(createNpo('Canoptek Macrocyte Warrior',undefined,{ready:false}));
      state.roster.push(createNpo('Canoptek Scarab Swarm',undefined,{ready:false}));
      state.roster.push(createNpo('Geomancer',undefined,{ready:false}));
      render();
    },
    // Strategy fixture avoids dice and narration, exercising retry without advancing game state.
    strategy:()=>{Object.assign(state,{turningPoint:1,phase:'strategy',strategyStage:'summary',strategyData:{viewStep:'actions',reinforcements:[],grade:0},strategyPipeline:{current:'complete',completed:['ready','initiative','event','reinforcement']}});render();},
    state:()=>({phase:state.phase,turn:state.turningPoint,players:state.playerRoster.length,npos:state.roster.length}),
    pvpCamera:()=>{
      const initial=window.TombWorldReconTracking.open;
      const seen=[];
      window.TombWorldReconTracking.open=(host,config)=>{seen.push([config.missionNumber,config.scenarioNumber,config.guidePlacement]);initial(host,config);};
      try{
        state.battlefieldNumber='02';
        showReconTracking(null,true);
        const planned=tryAutoRecon();
        return {seen,planned};
      }finally{
        state.battlefieldNumber=null;
        window.TombWorldReconTracking.open=initial;
        closeModal();
      }
    },
    launch:()=>showReconTracking(null,true),
    setExperimental:setExperimentalFeatures,
    setCamera:setCameraEnabled,
    toast:showToast,
    newGame:startNewGameSetup,
    saveGame:save,
    fullGameState:()=>JSON.stringify(state),
    options:(mode='solo')=>{closeModal();state.gameMode=mode;state.screen='setup';state.setupStep=activeSetupSteps().indexOf('options');render();},
    cameraEnabled:()=>reconTrackingEnabled(),
    prepareMovement:(auto=false)=>{
      closeModal();
      state.phase='firefight';state.nextSide='npo';state.turningPoint=1;
      // A genuine rule question pauses auto shooting without the removed weapon review.
      state.eventState.active=[{definitionId:'my-will-be-done',startedTurningPoint:1,expiresAfterTurningPoint:1,title:'My Will Be Done'}];
      state.eventState.transactions={};
      const n=createNpo('Necron Warrior',undefined,{ready:true});
      n.ready=true;n.deployed=true;n.battlefieldState='deployed';n.dormant=false;
      state.roster=[n];state.activeNpoId=null;state.lastActivation=null;
      state.fightState=null;state.weaponRuleResolution=null;state.pendingDice=null;
      reconAutoAttempt=null;reconManualActivation=null;state.combatState=null;
      const original=window.TombWorldReconTracking.open;
      window.TombWorldReconTracking.open=(host,config)=>{window.__reconConfig=config;original(host,config);};
      render();
      if(!auto)showReconTracking();
      return n.id;
    },
    prepareReinforcements:()=>{
      closeModal();
      Object.assign(state,{phase:'strategy',turningPoint:2,strategyStage:'summary',strategyData:{viewStep:'review',events:[],reinforcements:[],grade:1,suggestedInitiative:'player'},strategyPipeline:{current:'complete',completed:['ready','initiative','event','reinforcement']},threat:3});
      state.missionState=freshMissionState(mission());
      state.missionState.auspexCalibrations[2]={instruction:'Fixture calibration complete'};
      state.roster=[];
      const existing=createNpo('Necron Warrior',undefined,{ready:true});
      state.roster.push(existing);
      for(let i=0;i<2;i++)state.roster.push(createNpo(i?'Canoptek Tomb Crawler':'Canoptek Macrocyte Warrior',undefined,{ready:false,deployed:false,reinforcement:{turningPoint:2,placementConfirmed:false}}));
      const ids=state.roster.map(n=>n.id);
      state.reinforcementState={turningPoint:2,status:'placement',operativeIds:ids.slice(1),blocked:0,blockedByCapacity:0,blockedByInventory:0,blockedOperativeIds:[]};
      reconReinforcementReview=null;
      const original=window.TombWorldReconTracking.open;
      window.__reinforcementScans=[];window.TombWorldReconTracking.open=(host,config)=>{if(config.identifyAll&&!config.targeting)window.__reinforcementScans.push(config);original(host,config);};
      window.__arrivalCaptures=[];
      const originalCapture=window.TombWorldReconTracking.prepareRecapCapture;
      window.TombWorldReconTracking.prepareRecapCapture=args=>{
        if(!args.arrivalKeys?.length)return originalCapture(args);
        window.__arrivalCaptures.push([...args.arrivalKeys]);
        return async()=>({status:'confirmed',photo:new Blob(['fixture'],{type:'image/jpeg'}),arrivals:args.arrivalKeys.map((_,i)=>({x:.2+i*.1,y:.4,r:.025}))});
      };
      render();return ids;
    },
    npoBases:()=>Object.fromEntries(Object.values({...npoDefinitions,...tombsBeyondCountingNpoDefinitions}).map(d=>[d.id,d.baseSize])),
    recoverBase:(type,baseSize)=>normalizeNpo({type,wounds:npoDefinition(type).wounds,baseSize}).baseSize,
    simulateRosterReload:()=>{
      state.playerRoster=['bombard','disruptor','headtaker','marksman','sergeant'];initializePlayerWounds();
      // Reproduce the render during a saved team's asynchronous data load.
      playerTeamData=null;loadedPlayerTeamId=null;playerTeamLoadStatus='loading';
      window.__reconFixture.prepareMovement(true);
    },
    loadCurrentRoster:()=>loadPlayerTeamData(state.playerTeamId),
    confirmAttack:(kind='shoot')=>{
      const c=window.__reconConfig,m=c.models.find(m=>m.side==='npo'),target=c.models.filter(m=>m.side==='player')[1];
      const action=c.actionOrder(m,kind==='fight').find(x=>npoActionId(x)===kind);
      if(!action||!target)throw Error('Missing attack fixture');
      c.accept({actor:m.key,action,id:kind,target:target.key,inControl:kind==='fight',shootable:kind==='shoot',fightable:kind==='fight'});
      return target.key.slice(2);
    },
    attack:()=>({target:state.npoAttackTargetId,confirmed:state.lastActivation?.targetConfirmed,pending:state.lastActivation?.pendingAction?.id,remaining:state.lastActivation?.remainingAp,completed:state.lastActivation?.completedActionIds}),
    resumeAttack:(stale=false)=>{
      closeModal();
      reconApprovedPlan=null;reconDisplayPlan=null;reconContinuation=null;
      state.lastActivation={...state.lastActivation,pendingAction:{...state.lastActivation.pendingAction},targetConfirmed:false,combatDraft:null};
      const target=state.lastActivation.pendingAction.reconTargetId;
      if(stale)state.playerOperativeStates[target]={...state.playerOperativeStates[target],inPlay:false};
      state.npoAttackTargetId=null;
      save();continueNpoActivation();
      if(stale)state.playerOperativeStates[target]={...state.playerOperativeStates[target],inPlay:true};
    },
    confirmMove:(kind='dash',followKind=null)=>{
      const c=window.__reconConfig,m=c.models.find(m=>m.side==='npo');
      const action=c.actionOrder(m,false).find(x=>npoActionId(x)===kind);
      if(!action)throw Error('No action '+kind);
      const next=followKind?c.actionOrder({...m,ap:m.ap-1},false,[kind]).find(x=>npoActionId(x)===followKind):null;
      if(followKind&&!next)throw Error('Missing follow-up '+followKind);
      const target=c.models.filter(m=>m.side==='player')[1];
      c.accept({actor:m.key,action,id:kind,inControl:false,shootable:false,fightable:false,movementConfirmed:true,confirmedFollowUp:next?{actor:m.key,id:followKind,action:next,inControl:followKind==='fight',shootable:followKind==='shoot',fightable:followKind==='fight',target:['shoot','fight'].includes(followKind)?target.key:null}:null});
      return target.key.slice(2);
    },
    rerender:()=>render(),
    prepareConsecutive:()=>{
      window.__reconFixture.prepareMovement(true);
      state.playerActivatedIds=[...state.playerRoster];state.playerActivated=state.playerRoster.length;state.playerReady=0;
      const second=createNpo('Necron Warrior',undefined,{ready:true});
      Object.assign(second,{ready:true,deployed:true,battlefieldState:'deployed',dormant:false});state.roster.push(second);
      render();return second.id;
    },
    preparePlayerMove:kind=>{
      window.__reconFixture.prepareMovement();
      closeModal();state.nextSide='player';state.playerActivatedIds=[];state.lastActivation=null;
      state.playerReady=state.playerRoster.length;
      const id=remainingPlayerOperatives()[0];
      if(!beginPlayerActivation(id))throw Error('Player not available');
      selectHumanPlayerAction(kind);
      return {id,ap:state.lastActivation.remainingAp};
    },
    playerMove:()=>({ap:state.lastActivation.remainingAp,pending:state.lastActivation.pendingAction?.actionId||null,done:state.lastActivation.completedActionIds}),
    playerAttack:(mode)=>{
      closeModal();
      Object.assign(state,{phase:'firefight',nextSide:'player',activeNpoId:null,lastActivation:null,weaponRuleResolution:null,combatState:null,fightState:null,pendingDice:null});
      state.activationNumber++;
      const n=createNpo('Canoptek Macrocyte Warrior',undefined,{ready:true});
      n.ready=true;n.deployed=true;n.battlefieldState='deployed';n.dormant=false;
      state.roster=[n];
      state.eventState.active=[{definitionId:'dark-of-the-tomb',startedTurningPoint:state.turningPoint,expiresAfterTurningPoint:state.turningPoint,title:'Dark of the Tomb',text:''}];
      reconPlayerScanAttempt=null;reconCombatMeasurement=null;
      const id=state.playerRoster.find(id=>playerAttackWeapons(id,'shoot').length);
      const stage={playerOperativeId:id};
      showPendingPlayerAttackWizard(stage,'shoot',()=>{},()=>{});
      if(mode==='manual'){window.__reconConfig.manual();return;}
      const snapshot={[('p:'+id)]:{x:1,y:1,r:.63},[('n:'+n.id)]:{x:mode==='near'?3:mode==='far'?12:4.26,y:1,r:.63}};
      window.__reconConfig.complete(snapshot);
    },
    prepareTargetMap:()=>{
      closeModal();
      Object.assign(state,{phase:'firefight',nextSide:'player',activeNpoId:null,lastActivation:null,weaponRuleResolution:null,combatState:null,fightState:null,pendingDice:null});
      state.activationNumber++;state.eventState.active=[];reconPlayerScanAttempt=null;reconCombatMeasurement=null;
      state.roster=[];for(let i=0;i<3;i++){const n=createNpo('Necron Warrior',undefined,{ready:true});Object.assign(n,{ready:true,deployed:true,battlefieldState:'deployed',dormant:false});state.roster.push(n);}const roster=state.roster;
      state.playerRoster=['breacher','aegis',...state.playerRoster.filter(id=>!['breacher','aegis'].includes(id)).slice(0,3)];
      state.playerCasualtyIds=[];state.playerOperativeStates={};state.playerCount=state.playerReady=state.playerRoster.length;initializePlayerWounds();
      const id='breacher',stage={playerOperativeId:id};
      showPendingPlayerAttackWizard(stage,'shoot',()=>{},()=>{});
      const config=window.__reconConfig,board={x0:0,y0:0,x1:600,y1:440,width:30,height:22};
      if(!config.targeting)throw Error('Targeting scan not configured');
      const frame=document.createElement('canvas');frame.width=600;frame.height=440;const ctx=frame.getContext('2d');ctx.fillStyle='#8e8476';ctx.fillRect(0,0,600,440);
      const positions={['p:'+id]:{x:100,y:100,r:15},['n:'+roster[0].id]:{x:150,y:100,r:13},['n:'+roster[1].id]:{x:250,y:100,r:13},['n:'+roster[2].id]:{x:450,y:100,r:13}};
      const snapshot={};for(const m of config.models){const pos=positions[m.key];if(pos)snapshot[m.key]={x:pos.x/20,y:pos.y/20,r:m.base/50.8};}
      config.complete(snapshot,null,{frame,board,positions,models:config.models,mapped:true,walls:[]});
      return {near:roster[0].id,mid:roster[1].id,far:roster[2].id};
    },
    numberedMelee:()=>{showPendingPlayerAttackWizard({playerOperativeId:'aegis'},'melee',()=>{},()=>{});},
    wipeout:()=>{
      closeModal();
      state.missionId='destroy-sarcophagus';state.missionState=freshMissionState(mission());
      state.playerCasualtyIds=[...state.playerRoster];
      state.playerRoster.forEach(id=>state.playerWounds[id]=0);
      return commitNpoAction({actionId:'shoot',actionName:'Shoot',apCost:1});
    },
    mazeEvent:async()=>{
      window.__reconFixture.prepareReinforcements();
      state.reconTerrain={missionId:state.missionId,openDoors:[0,1,2,3,4,7]};
      const card=eventRecord({instanceId:'maze-reforms-1',definitionId:'maze-reforms'});
      state.strategyData={viewStep:'events',eventIndex:0,events:[card],eventPending:true,eventRequirementTurningPoint:2,requiredEventCount:1,grade:1,reinforcements:[]};
      eventTransaction('event:maze-reforms-1:2').rolls=[2];
      await beginCurrentEvent();render();
    },
    warriorEvent:()=>{
      const f=window.__reconFixture;
      f.prepareReinforcements();
      state.roster=[];
      for(let i=0;i<10;i++)state.roster.push(createNpo('Necron Warrior'));
      for(const n of state.roster.slice(0,2))Object.assign(n,{wounds:0,ready:false,battlefieldState:'out-of-action',deployed:false});
      const type='awakened-warrior';
      state.strategyData={viewStep:'events',eventIndex:0,events:[{...eventDefinitions[type],type:'tomb-world-event',definitionId:type,instanceId:type+'-1',status:'drawn'}],eventPending:true,eventRequirementTurningPoint:2,requiredEventCount:1,grade:1,reinforcements:[]};
      render();
    },
    prepareEnd:()=>{
      const n=state.roster.find(n=>n.id===state.activeNpoId),a=state.lastActivation;
      if(!n||a.pendingAction)throw Error('Expected paused activation');
      a.remainingAp=1;a.completedActionIds=['shoot'];a.resolvedActions=[{id:'shoot',name:'Shoot',apCost:1}];
      a.attackPerformed=true;a.decisionPass++;
      showReconTracking(n);
    },
    endTwice:()=>{const c=window.__reconConfig,end=c.endActivation;
      if(end({actor:c.actorKey,code:'special'}))throw Error('Uncertain assessment must not pass');
      if(!end({actor:c.actorKey,code:'exhausted'}))throw Error('Conclusive assessment did not pass');
      if(end({actor:c.actorKey,code:'exhausted'}))throw Error('Duplicate pass accepted');},
    clearAttackConditions:()=>{state.eventState.active=[];},
    activationCount:()=>state.activationNumber,
    activationFinished:()=>Boolean(state.lastActivation?.committed&&!state.lastActivation.completionHookPending),
    ap:()=>({id:state.activeNpoId,remaining:state.lastActivation?.remainingAp,completed:state.lastActivation?.completedActionIds,committed:state.lastActivation?.committed})
  };
"""
# The manifests can be ready before the async startup chain finishes loading a
# saved team's roster. Wait for that chain so it cannot race fixture preparation.
startup_end="    .catch(error=>{\n      renderStartupRecovery(error);\n    });\n})();"
assert source.rstrip().endswith(startup_end)
patched=source.rstrip()[:-len(startup_end)]+startup_end.replace(
    "    });\n})();","    }).finally(()=>window.__reconStartupDone=true);\n"+hook+"})();\n")
server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(ROOT)))
Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch()
        page=browser.new_page(viewport={"width":390,"height":844},has_touch=True,service_workers="block")
        page.route("**/app.js?*",lambda route:route.fulfill(status=200,content_type="application/javascript",body=patched))
        page.route("**/analytics.js?*",lambda route:route.fulfill(status=200,content_type="application/javascript",body=""))
        errors=[]
        page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto(f"http://127.0.0.1:{server.server_port}/index.html",wait_until="domcontentloaded")
        page.wait_for_function("window.__reconFixture?.ready()")
        # The welcome screen exposes device preferences without starting a game.
        settings=page.get_by_role("button",name="Settings",exact=True)
        dialog=page.locator("#modal")
        toggle=page.locator("#cameraEnabledToggle")
        assert settings.is_visible() and not page.locator("#gameMenuBtn").is_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        settings.click()
        assert page.locator("#modalTitle").inner_text()=="Settings"
        assert dialog.get_by_role("button",name="Done",exact=True).is_visible()
        assert dialog.get_by_role("button",name="Start New Game",exact=True).count()==0
        for label in ("Narration","Ambient Noise","Dice Roll","Battlefield Camera"):
            assert dialog.get_by_role("switch",name=label,exact=True).is_visible()
        assert page.locator("#gameVolume").is_visible()
        assert page.evaluate("""()=>{const d=document.querySelector('#modal').getBoundingClientRect();return d.left>=0&&d.right<=innerWidth&&d.top>=0&&d.bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth}""")
        assert toggle.get_attribute("aria-checked")=="false"
        initial_audio={}
        for id in ("narrationToggle","ambientNoiseToggle","diceRollToggle"):
            control=page.locator("#"+id)
            initial_audio[id]=control.get_attribute("aria-checked")
            control.click()
            assert control.get_attribute("aria-checked")!=initial_audio[id]
        toggle.click()
        assert page.locator("#modalTitle").inner_text()=="Settings"
        assert toggle.get_attribute("aria-checked")=="true"
        assert page.evaluate("localStorage.getItem('tombWorldBattleGuide.v1')") is None
        dialog.get_by_role("button",name="Done",exact=True).click()
        assert not dialog.is_visible()
        assert page.get_by_role("heading",name="Enter the Tomb").is_visible()
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("window.__reconFixture?.ready()")
        settings.click()
        assert toggle.get_attribute("aria-checked")=="true"
        for id,original in initial_audio.items():
            control=page.locator("#"+id)
            assert control.get_attribute("aria-checked")!=original
            control.click()
            assert control.get_attribute("aria-checked")==original
        toggle.click()
        assert toggle.get_attribute("aria-checked")=="false"
        page.keyboard.press("Escape")
        assert not dialog.is_visible()
        # Apple mobile browsers keep their hardware volume controls.
        page.evaluate("Object.defineProperty(navigator,'userAgent',{configurable:true,value:'iPhone Mobile Safari'})")
        settings.click()
        assert page.locator("#gameVolume").count()==0
        dialog.get_by_role("button",name="Done",exact=True).click()
        page.evaluate("delete navigator.userAgent")
        page.evaluate("__reconFixture.prepare()")
        assert not settings.is_visible() and page.locator("#gameMenuBtn").is_visible()
        bases=page.evaluate("__reconFixture.npoBases()")
        assert all(isinstance(v,(int,float)) and v>0 for v in bases.values()),bases
        for id,size in [('geomancer',50),('canoptek-macrocyte-accelerator',28),('canoptek-macrocyte-reanimator',28)]:
            assert bases[id]==size
        for type,size in [('Geomancer',50),('Canoptek Macrocyte Accelerator',28),('Canoptek Macrocyte Reanimator',28)]:
            for old in (None,0):
                assert page.evaluate('([type,base])=>__reconFixture.recoverBase(type,base)',[type,old])==size
        # Camera is independently opt-in, even when Experimental is enabled.
        page.evaluate("__reconFixture.setExperimental(false)")
        assert not page.evaluate("__reconFixture.cameraEnabled()")
        page.locator("#gameMenuBtn").click()
        toggle=page.locator("#cameraEnabledToggle")
        assert toggle.get_attribute("aria-checked")=="false"
        page.keyboard.press("Escape")
        page.evaluate("__reconFixture.setExperimental(true)")
        assert not page.evaluate("__reconFixture.cameraEnabled()")
        page.evaluate("__reconFixture.options()")
        checkbox=page.locator("#setupCameraEnabled")
        assert not checkbox.is_checked()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        checkbox.check()
        assert page.evaluate("__reconFixture.cameraEnabled()")
        page.evaluate("__reconFixture.setExperimental(false)")
        assert page.evaluate("__reconFixture.cameraEnabled()")
        page.evaluate("__reconFixture.options('pvp')")
        assert checkbox.count()==0
        assert not page.evaluate("__reconFixture.cameraEnabled()")
        page.evaluate("__reconFixture.setExperimental(true)")
        assert checkbox.is_checked()
        assert page.evaluate("__reconFixture.cameraEnabled()")
        assert page.evaluate("__reconFixture.pvpCamera()")==dict(seen=[['02','01',False]],planned=False)
        page.evaluate("__reconFixture.setExperimental(false)")
        page.evaluate("__reconFixture.options()")
        assert checkbox.is_checked()
        # Game Menu camera settings during setup also change in place.
        page.locator("#gameMenuBtn").click()
        assert not settings.is_visible()
        before=page.evaluate("__reconFixture.fullGameState()")
        toggle.click()
        assert page.locator("#modalTitle").inner_text()=="Game Menu"
        assert not checkbox.is_checked()
        toggle.click()
        assert checkbox.is_checked()
        assert page.evaluate("__reconFixture.fullGameState()")==before
        page.keyboard.press("Escape")
        # New games must not reset the independent camera preference.
        page.evaluate("__reconFixture.newGame()")
        page.evaluate("__reconFixture.prepare()")
        page.evaluate("__reconFixture.options()")
        assert checkbox.is_checked()
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("window.__reconFixture?.ready()")
        page.evaluate("__reconFixture.prepare()")
        assert page.evaluate("__reconFixture.cameraEnabled()")
        page.locator("#gameMenuBtn").click()
        assert toggle.get_attribute("aria-checked")=="true"
        # Camera changes must leave the preference, game and recap untouched
        # until confirmed. Cancel returns to the original switch.
        page.evaluate("""async()=>{
          __reconFixture.saveGame();
          const c=document.createElement('canvas');c.width=30;c.height=22;
          const photo=await new Promise(r=>c.toBlob(r,'image/jpeg'));
          TombWorldRecap.record('camera-confirmation',{id:'setup',actionId:'setup'},async()=>({status:'confirmed',photo}));
          await TombWorldRecap.settle();
        }""")
        before=page.evaluate("__reconFixture.fullGameState()")
        saved=page.evaluate("localStorage.getItem('tombWorldBattleGuide.v1')")
        toggle.click()
        assert page.locator("#modalTitle").inner_text()=="Start New Game?"
        dialog=page.locator("#modal")
        assert "Turning the Battlefield Camera off will start a new game." in dialog.inner_text()
        assert "recap photos will also be deleted" in dialog.inner_text()
        cancel=dialog.get_by_role("button",name="Cancel",exact=True)
        confirm=dialog.get_by_role("button",name="Start New Game",exact=True)
        assert cancel.is_visible() and confirm.is_visible()
        assert page.evaluate("""()=>{const dialog=document.querySelector('#modal').getBoundingClientRect();return dialog.left>=0&&dialog.right<=innerWidth&&dialog.top>=0&&dialog.bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth}""")
        assert page.evaluate("localStorage.getItem('tombWorldSolo.cameraEnabled.v1')")=="true"
        cancel.click()
        assert page.locator("#modalTitle").inner_text()=="Game Menu"
        assert toggle.get_attribute("aria-checked")=="true"
        assert page.evaluate("__reconFixture.fullGameState()")==before
        assert page.evaluate("localStorage.getItem('tombWorldBattleGuide.v1')")==saved
        assert page.evaluate("async()=> (await TombWorldRecap.listArchives()).some(a=>a.id==='camera-confirmation'&&a.photos===1)")
        toggle.click()
        page.keyboard.press("Escape")
        assert page.locator("#modalTitle").inner_text()=="Game Menu"
        assert toggle.get_attribute("aria-checked")=="true"
        toggle.click()
        confirm.click()
        assert not dialog.is_visible()
        assert page.evaluate("localStorage.getItem('tombWorldSolo.cameraEnabled.v1')")=="false"
        assert page.evaluate("__reconFixture.state()")=={"phase":"setup","turn":0,"players":0,"npos":0}
        assert page.evaluate("async()=> (await TombWorldRecap.listArchives()).length===0")
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("window.__reconFixture?.ready()")
        page.evaluate("__reconFixture.prepare()")
        assert not page.evaluate("__reconFixture.cameraEnabled()")
        assert page.evaluate("__reconFixture.launch()") is None
        assert page.locator(".recon-tracking").count()==0
        page.locator("#startTp").click()
        page.wait_for_function("__reconFixture.state().turn===1")
        assert page.locator(".recon-tracking").count()==0
        page.evaluate("__reconFixture.prepare()")
        page.keyboard.press("Escape")
        page.locator("#gameMenuBtn").click()
        assert toggle.get_attribute("aria-checked")=="false"
        before=page.evaluate("__reconFixture.fullGameState()")
        toggle.click()
        assert "Turning the Battlefield Camera on will start a new game." in dialog.inner_text()
        cancel.click()
        assert toggle.get_attribute("aria-checked")=="false"
        assert page.evaluate("__reconFixture.fullGameState()")==before
        assert page.evaluate("localStorage.getItem('tombWorldSolo.cameraEnabled.v1')")=="false"
        toggle.click()
        confirm.click()
        assert page.evaluate("localStorage.getItem('tombWorldSolo.cameraEnabled.v1')")=="true"
        assert page.evaluate("__reconFixture.state()")=={"phase":"setup","turn":0,"players":0,"npos":0}
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("window.__reconFixture?.ready()")
        page.evaluate("__reconFixture.prepare()")
        # Exercise the real launch, not a mocked showReconTracking.
        assert page.locator("#startTpWithoutRecon").count()==0
        page.locator("#startTp").click()
        page.locator(".recon-tracking").wait_for(state="visible",timeout=8000)
        assert page.locator("#modalTitle").inner_text()=="Capture Battlefield"
        assert page.evaluate("__reconFixture.state()")=={"phase":"between","turn":0,"players":5,"npos":3}
        page.keyboard.press("Escape")
        page.evaluate("__reconFixture.strategy()")
        before=page.evaluate("__reconFixture.state()")
        page.locator("#retryReconSetup").click()
        page.locator(".recon-tracking").wait_for(state="visible")
        assert page.get_by_text("Skip Recon Setup",exact=True).count()==0
        # Even when the camera is unavailable, settings remain accessible.
        connection=page.locator(".rt-camera-settings")
        connection.locator(".rt-camera-config-status[data-state=error]").wait_for(state="attached")
        assert connection.get_attribute("open") is None
        assert page.locator(".rt-camera-state").is_visible()
        connection.get_by_text("Camera Connection",exact=True).click()
        assert connection.locator(".rt-camera-config-status[data-state=error]").is_visible()
        connection.get_by_role("button",name="Game Menu",exact=True).click()
        assert page.locator("#modalTitle").inner_text()=="Game Menu"
        toggle.click()
        cancel.click()
        assert toggle.get_attribute("aria-checked")=="true"
        assert page.evaluate("__reconFixture.cameraEnabled()")
        page.keyboard.press("Escape")
        assert page.evaluate("__reconFixture.state()")==before
        # The completed deployment batch must open an identification-only scan.
        existing,first,second=page.evaluate("__reconFixture.prepareReinforcements()")
        assert page.get_by_text('Get reinforcements ready',exact=True).is_visible()
        assert page.evaluate("document.querySelector('#guideWave').getBoundingClientRect().top-document.querySelector('.reinforcement-pending ul').getBoundingClientRect().bottom>=12")
        assert page.evaluate("window.__reinforcementScans.length")==0
        page.locator('#guideWave').click()
        page.locator(".recon-tracking").wait_for(state="visible")
        assert page.evaluate("window.__reinforcementScans.length")==1
        assert set(page.evaluate("window.__reinforcementScans[0].changedKeys"))=={'n:'+first,'n:'+second}
        assert set(page.evaluate("window.__reinforcementScans[0].models.filter(m=>m.side==='npo').map(m=>m.id)"))=={existing,first,second}
        assert page.evaluate("__reconFixture.state().phase")=="strategy"
        assert page.evaluate("window.__reinforcementScans[0].measure && !window.__reinforcementScans[0].actorKey")
        page.evaluate("window.__reinforcementScans[0].complete({})")
        assert set(page.evaluate("window.__arrivalCaptures[0]"))=={'n:'+first,'n:'+second}
        assert page.evaluate("""async()=>{const archives=await TombWorldRecap.listArchives(),frames=(await Promise.all(archives.map(a=>TombWorldRecap.load(a.id)))).flat();const wave=frames.filter(f=>f.id==='2:reinforcements');return wave.length===1&&wave[0].arrivals.length===2&&wave[0].turn===2&&wave[0].actionName==='Reinforcements Arrived'&&wave[0].apBefore===undefined}""")

        page.locator("#modal").wait_for(state="hidden")
        page.evaluate("__reconFixture.rerender()")
        page.wait_for_timeout(100)
        assert page.evaluate("window.__reinforcementScans.length")==1
        assert 'Roll a D6 to select' not in page.locator('body').inner_text()
        # An edited placement invalidates only that miniature.
        page.locator(f'[data-reinforcement-placement="{first}"]').click()
        page.locator('#guideWave').click()
        page.locator(".recon-tracking").wait_for(state="visible")
        assert page.evaluate("window.__reinforcementScans[1].changedKeys")==['n:'+first]
        page.get_by_text("Use Manual Guide",exact=True).click()
        page.locator("#modal").wait_for(state="hidden")
        assert page.evaluate("__reconFixture.state().phase")=="strategy"
        assert page.evaluate("window.__arrivalCaptures.length")==1, "Manual review must not record unconfirmed positions"
        page.evaluate("__reconFixture.prepare()")
        actor=page.evaluate("__reconFixture.prepareMovement()")
        assert page.evaluate("window.__reconConfig.models.filter(m=>m.side==='npo').every(m=>m.portrait.includes('NecronActivation/necron-warrior'))")
        assert page.evaluate("window.__reconConfig.models.filter(m=>m.side==='player').every(m=>m.portrait.includes('TombUI/Deathwatch/'))")
        page.evaluate("__reconFixture.confirmMove('dash')")
        page.wait_for_function("window.__reconConfig.actorKey!==null")
        assert page.evaluate("__reconFixture.ap()")=={"id":actor,"remaining":1,"completed":["dash"],"committed":False}
        assert page.locator('#confirmNpoMovement').count()==0
        assert '1 AP remaining' in page.locator('.rt-ap-progress').inner_text()
        assert page.evaluate("window.__reconConfig.reusePrevious===false")
        assert page.evaluate("window.__reconConfig.completedActionIds")==["dash"]
        page.evaluate("__reconFixture.confirmMove('reposition')")
        page.wait_for_function("__reconFixture.ap().committed===true")
        assert page.evaluate("__reconFixture.ap().remaining")==0
        assert page.evaluate("__reconFixture.ap().completed")==["dash","reposition"]
        # A stale projected follow-up cannot commit a second movement without another camera assessment.
        actor=page.evaluate("__reconFixture.prepareMovement()")
        page.evaluate("__reconFixture.confirmMove('dash','reposition')")
        page.wait_for_function("window.__reconConfig.actorKey!==null")
        assert page.evaluate("__reconFixture.ap().remaining")==1
        page.evaluate("__reconFixture.confirmMove('reposition')")
        page.wait_for_function("__reconFixture.ap().committed===true")
        assert page.evaluate("__reconFixture.ap().remaining")==0
        assert page.evaluate("__reconFixture.ap().completed")==["dash","reposition"]
        assert page.locator('#confirmNpoMovement').count()==0
        # Recon attack targets are already confirmed by the photo plan.
        for kind in ['shoot','fight']:
            actor=page.evaluate("__reconFixture.prepareMovement()")
            target=page.evaluate("(kind)=>__reconFixture.confirmAttack(kind)",kind)
            page.wait_for_function("__reconFixture.attack().confirmed===true")
            assert page.evaluate("__reconFixture.attack()")=={"target":target,"confirmed":True,"pending":kind,"remaining":2,"completed":[]}
            assert page.locator('#confirmNpoTarget').count()==0
            assert page.locator('[data-npo-target-id]').count()==0
            if kind=='shoot':
                page.locator('#backNpoAttackConditions').wait_for(state='visible')
                assert page.locator('#confirmExperimentalNpoWeapon').count()==0
        # Reopen an approved pending attack after the transient photo plan is gone.
        actor=page.evaluate("__reconFixture.prepareMovement()")
        target=page.evaluate("__reconFixture.confirmAttack('shoot')")
        page.wait_for_function("__reconFixture.attack().confirmed===true")
        page.evaluate("__reconFixture.resumeAttack()")
        page.wait_for_function("__reconFixture.attack().confirmed===true")
        assert page.evaluate("__reconFixture.attack()")=={"target":target,"confirmed":True,"pending":"shoot","remaining":2,"completed":[]}
        assert page.locator('#confirmNpoTarget').count()==0
        assert page.locator('[data-npo-target-id]').count()==0
        # Back out of the actual weapon/combat screen: return to Recon,
        # not the redundant target carousel. AP remains unspent.
        back=page.locator('#backNpoAttackConditions')
        back.wait_for(state='visible')
        assert page.locator('#cancelExperimentalNpoWeapon').count()==0
        back.click()
        page.locator('.recon-tracking').wait_for(state="visible")
        assert page.evaluate("__reconFixture.ap().remaining")==2
        assert page.locator('#confirmNpoTarget').count()==0
        # Passing the remaining AP must commit the already-resolved action exactly once.
        page.evaluate('__reconFixture.prepareEnd()')
        before_end=page.evaluate('__reconFixture.activationCount()')
        assert page.evaluate('__reconFixture.ap().remaining')==1
        page.evaluate('__reconFixture.endTwice()')
        page.wait_for_function('__reconFixture.ap().committed===true')
        assert page.evaluate('__reconFixture.activationCount()')==before_end+1
        assert page.evaluate('__reconFixture.ap().completed')==['shoot']
        assert page.evaluate('__reconFixture.ap().remaining')==1
        # Wait for the normal activation completion hook before starting a new fixture.
        page.wait_for_function('__reconFixture.activationFinished()')
        # An eliminated/unavailable approved target triggers reassessment.
        actor=page.evaluate("__reconFixture.prepareMovement()")
        page.evaluate("__reconFixture.confirmAttack('shoot')")
        page.wait_for_function("__reconFixture.attack().confirmed===true")
        page.evaluate("__reconFixture.resumeAttack(true)")
        page.locator('.recon-tracking').wait_for(state="visible")
        assert page.evaluate("__reconFixture.ap().remaining")==2
        assert page.locator('#confirmNpoTarget').count()==0
        assert page.locator('[data-npo-target-id]').count()==0
        # A projected Shoot requires reassessment after movement; then enter combat as usual.
        actor=page.evaluate("__reconFixture.prepareMovement()")
        page.evaluate("__reconFixture.confirmMove('reposition','shoot')")
        page.wait_for_function("window.__reconConfig.actorKey!==null")
        assert page.evaluate("__reconFixture.ap().remaining")==1
        target=page.evaluate("__reconFixture.confirmAttack('shoot')")
        page.wait_for_function("__reconFixture.attack().confirmed===true")
        assert page.evaluate("__reconFixture.attack()")=={"target":target,"confirmed":True,"pending":"shoot","remaining":1,"completed":["reposition"]}
        assert page.locator('#confirmNpoTarget').count()==0
        assert page.locator('[data-npo-target-id]').count()==0
        # Enter a new NPO turn without a manual scan button.
        page.evaluate("__reconFixture.prepareMovement(true)")
        page.locator('.recon-tracking').wait_for(state="visible")
        assert page.locator('#startReconTracking, #rescanReconTracking').count()==0
        assert page.evaluate("window.__reconConfig.actorKey===null")
        page.get_by_text('Use Manual Guide',exact=True).click()
        page.evaluate("__reconFixture.rerender()")
        page.wait_for_timeout(200)
        assert not page.locator('#modal').evaluate("(el)=>el.open")
        # A restored game must not consume the automatic scan while the team
        # metadata is still loading. Loading completion opens a correctly named
        # and sized roster without asking the player to enter any dimensions.
        page.evaluate("__reconFixture.simulateRosterReload()")
        page.wait_for_timeout(250)
        assert not page.locator('#modal').evaluate("(el)=>el.open")
        page.evaluate("__reconFixture.loadCurrentRoster()")
        page.locator('.recon-tracking').wait_for(state='visible')
        assert page.evaluate("Object.fromEntries(__reconConfig.models.filter(m=>m.side==='player').map(m=>[m.name,m.base]))")=={'Bombard':40,'Disruptor':32,'Headtaker':32,'Marksman':32,'Sergeant':32}
        assert page.get_by_text('Set Missing Base Sizes',exact=True).count()==0
        page.get_by_text('Use Manual Guide',exact=True).click()
        # If no Player operatives remain ready, the next NPO still gets its
        # own automatic scan after the previous confirmed activation closes.
        next_actor=page.evaluate("__reconFixture.prepareConsecutive()")
        page.locator('.recon-tracking').wait_for(state="visible")
        initial_scan=page.evaluate("window.__reconConfig.scanKey")
        page.evaluate("__reconFixture.confirmMove('dash','reposition')")
        page.wait_for_function("window.__reconConfig.actorKey!==null")
        page.evaluate("__reconFixture.confirmMove('reposition')")
        page.wait_for_function("(key)=>window.__reconConfig.scanKey!==key&&window.__reconConfig.actorKey===null",arg=initial_scan)
        assert page.evaluate("(id)=>window.__reconConfig.models.some(m=>m.id===id&&m.ready)",next_actor)
        page.get_by_text('Use Manual Guide',exact=True).click()
        page.evaluate("__reconFixture.setCamera(false)")
        page.evaluate("__reconFixture.prepareMovement(true)")
        page.wait_for_timeout(250)
        assert not page.locator('#modal').evaluate("(el)=>el.open")
        page.evaluate("__reconFixture.setCamera(true)")
        # Every ordinary movement opens the camera before committing its AP.
        # The fixture starts new activations directly, bypassing the UI wait.
        page.evaluate("TombWorldRecap.settle()")
        for kind in ('move','dash','charge'):
            before=page.evaluate("(kind)=>__reconFixture.preparePlayerMove(kind)",kind)
            page.locator('#commitHumanPlayerAction').click()
            page.locator('.recon-tracking').wait_for(state='visible')
            assert page.evaluate("window.__reconConfig.movingKey")=='p:'+before['id']
            assert page.evaluate("__reconFixture.playerMove()")=={'ap':before['ap'],'pending':kind,'done':[]}
            # Simulate camera success and a duplicate async callback; AP is committed once.
            page.evaluate("()=>{const complete=window.__reconConfig.complete;complete({});complete({})}")
            page.wait_for_function("window.__reconFixture.playerMove().pending===null")
            assert page.evaluate("__reconFixture.playerMove()")=={'ap':before['ap']-1,'pending':None,'done':[kind]}
            page.evaluate("TombWorldRecap.settle()")
            assert page.locator('#recapPhotoPending').count()==0
        # A fresh Player scan supplies true/false distances. An exact boundary
        # or explicit manual fallback preserves the manual input.
        for mode in ('near','far','borderline','manual'):
            page.evaluate("(mode)=>__reconFixture.playerAttack(mode)",mode)
            page.locator('#openCombatResolution').wait_for(state="visible")
            assert page.locator('#attackerWithinTwo').count()==(1 if mode in ('borderline','manual') else 0)
            assert page.locator('#darkOfTombDistance').count()==(1 if mode=='manual' else 0)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        # Simulated photo acquisition drives the actual weapon-dependent map.
        ids=page.evaluate("__reconFixture.prepareTargetMap()")
        map_canvas=page.locator("#reconTargetMap canvas")
        assert map_canvas.is_visible()
        weapon=page.locator("#playerWeaponSelect")
        target=page.locator("#combatTarget")
        weapon.select_option(label="Melta bomb")
        assert "3″" in page.locator("#reconTargetHint").inner_text()
        assert not target.locator(f'option[value="{ids["near"]}"]').is_disabled()
        assert target.locator(f'option[value="{ids["mid"]}"]').is_disabled()
        assert target.locator(f'option[value="{ids["far"]}"]').is_disabled()
        def tap_model(x,y):
            box=map_canvas.bounding_box()
            map_canvas.click(position={"x":box["width"]*x/600,"y":box["height"]*y/440})
        tap_model(150,100)
        assert target.input_value()==ids["near"]
        assert page.locator("#openCombatResolution").is_enabled()
        tap_model(450,100)
        assert target.input_value()=="" and page.locator("#openCombatResolution").is_disabled()
        weapon.select_option(label="Hellstorm bolt rifle")
        assert "No maximum range" in page.locator("#reconTargetHint").inner_text()
        tap_model(450,100)
        assert target.input_value()==ids["far"] and page.locator("#openCombatResolution").is_enabled()
        weapon.select_option(label="Melta bomb")
        assert target.input_value()=="" and page.locator("#openCombatResolution").is_disabled()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.evaluate("__reconFixture.numberedMelee()")
        assert page.locator(".player-combat-target-number").all_text_contents()==["#1","#2","#3"]
        assert page.locator(".player-combat-target-number").first.is_visible()
        page.evaluate("__reconFixture.prepareMovement()")
        page.evaluate("__reconFixture.clearAttackConditions()")
        page.evaluate("__reconFixture.confirmAttack('shoot')")
        page.locator('#completeNpoCombat').wait_for(state='visible')
        assert page.locator('#confirmExperimentalNpoWeapon').count()==0
        # A real blocked saved-game migration must not make its archived photos
        # inaccessible. Use a retired/unknown NPO to trigger that exact path.
        page.evaluate("""async()=>{
          await TombWorldRecap.reset();
          const c=document.createElement('canvas');c.width=600;c.height=440;
          const photo=await new Promise(r=>c.toBlob(r,'image/jpeg'));
          TombWorldRecap.record('recovery-battle',{id:'setup',actionId:'setup'},async()=>({status:'confirmed',photo}));
          TombWorldRecap.record('recovery-battle',{id:'1',actionId:'move',actionName:'Reposition'},async()=>({status:'confirmed',photo}));
          await TombWorldRecap.settle();
          localStorage.setItem('tombWorldBattleGuide.v1',JSON.stringify({version:'10.3.1',saveVersion:3,screen:'game',gameMode:'solo',missionId:'shifting-labyrinth',gameEnd:'victory',completed:true,recapId:'recovery-battle',roster:[{id:'retired',type:'Unknown Retired NPO'}]}));
        }""")
        page.reload()
        page.wait_for_function("window.__reconFixture?.ready()")
        page.locator('#migrationRecoverRecap').wait_for()
        assert page.locator('#continueBtn').is_disabled()
        raw_save=page.evaluate("localStorage.getItem('tombWorldBattleGuide.v1')")
        page.locator('#migrationRecoverRecap').click()
        page.locator('#createRecapVideo').wait_for()
        page.wait_for_function("!document.querySelector('#createRecapVideo').disabled")
        assert '1 recorded action · 2 photographs' in page.locator('#recapStatus').inner_text()
        assert page.evaluate("localStorage.getItem('tombWorldBattleGuide.v1')")==raw_save
        page.locator('#closeRecapVideo').click()
        # A camera setting change on the home screen must not erase either
        # the existing saved game data or its recorded recap.
        settings.click()
        assert page.locator("#modalTitle").inner_text()=="Settings"
        original_camera=toggle.get_attribute("aria-checked")
        toggle.click()
        assert toggle.get_attribute("aria-checked")!=original_camera
        assert page.evaluate("localStorage.getItem('tombWorldBattleGuide.v1')")==raw_save
        assert page.evaluate("async()=> (await TombWorldRecap.listArchives())[0].photos===2")
        toggle.click()
        assert toggle.get_attribute("aria-checked")==original_camera
        dialog.get_by_role("button",name="Done",exact=True).click()
        # An old archive with no usable save still allows explicit metadata.
        page.evaluate("localStorage.removeItem('tombWorldBattleGuide.v1')")
        page.reload()
        page.wait_for_function("window.__reconFixture?.ready()")
        assert page.locator('#continueBtn').is_disabled()
        page.locator('#recoverLastRecap').click()
        page.locator('#recoveredMission').wait_for()
        assert page.locator('#openRecoveredRecap').is_disabled()
        page.locator('#recoveredMission').select_option('shifting-labyrinth')
        page.locator('#recoveredOutcome').select_option('victory')
        page.locator('#openRecoveredRecap').click()
        page.wait_for_function("!document.querySelector('#createRecapVideo').disabled")
        assert page.evaluate("async()=> (await TombWorldRecap.listArchives())[0].photos===2")
        # Recap playback stays local. Upload is disabled until a download is
        # initiated, and the handoff requires explicit confirmation.
        for selector in ('#recapPreview','#downloadRecapVideo','#uploadRecapYouTube','#recapYouTubeHelp'):
            assert not page.locator(selector).is_visible()
        page.evaluate("""()=>{
          const originalRelease=TombWorldRecap.release;
          window.__releasedRecap=[];
          TombWorldRecap.release=url=>{window.__releasedRecap.push(url);originalRelease(url);URL.revokeObjectURL(url);};
          let fail=true;
          TombWorldRecap.createVideo=async()=>{
            if(fail){fail=false;throw Error('Test video creation error');}
            const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;
            const ctx=canvas.getContext('2d');ctx.fillStyle='#77f4aa';ctx.fillRect(0,0,96,64);
            const stream=canvas.captureStream(24),chunks=[];
            const recorder=new MediaRecorder(stream,{mimeType:'video/webm'});
            recorder.ondataavailable=e=>chunks.push(e.data);
            const stopped=new Promise(r=>recorder.onstop=r);
            recorder.start();
            await new Promise(r=>setTimeout(()=>{ctx.fillStyle='#173a28';ctx.fillRect(0,0,96,64);r();},250));
            await new Promise(r=>setTimeout(r,250));
            recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop());
            const blob=new Blob(chunks,{type:'video/webm'});
            return {url:URL.createObjectURL(blob),blob,extension:'webm',duration:0.5,missing:0};
          };
        }""")
        page.locator('#createRecapVideo').click()
        page.wait_for_function("document.querySelector('#recapStatus').textContent==='Test video creation error'")
        assert not page.locator('#uploadRecapYouTube').is_visible()
        assert not page.locator('#recapPreview').is_visible()
        page.locator('#createRecapVideo').click()
        preview=page.locator('#recapPreview')
        preview.wait_for(state='visible')
        page.wait_for_function("document.querySelector('#recapPreview').readyState>=1")
        assert preview.evaluate("(v)=>v.controls&&v.playsInline&&v.paused&&!v.autoplay")
        url=preview.get_attribute('src')
        assert url.startswith('blob:')
        download=page.locator('#downloadRecapVideo')
        upload=page.locator('#uploadRecapYouTube')
        assert download.is_visible() and upload.is_visible()
        assert download.get_attribute('href')==url
        assert download.get_attribute('download')=='tomb-world-battle-recap.webm'
        assert upload.is_disabled() and upload.get_attribute('href') is None
        assert upload.get_attribute('target')=='_blank'
        assert 'noopener' in upload.get_attribute('rel')
        assert 'download the video first' in page.locator('#recapYouTubeHelp').inner_text().lower()
        # Even a programmatic click cannot open YouTube before downloading.
        upload.evaluate("(el)=>el.click()")
        assert len(page.context.pages)==1
        # Toast dismissal works while a native game dialog is open as well.
        page.evaluate("__reconFixture.toast('Recap test message')")
        toast=page.locator('#toast')
        dismiss=page.locator('#dismissToast')
        assert toast.is_visible() and dismiss.is_visible()
        assert toast.locator('#toastMessage').inner_text()=='Recap test message'
        assert toast.evaluate("(el)=>el.parentElement.id==='modal'")
        assert dismiss.bounding_box()['width']>=44
        dismiss.click()
        assert not toast.is_visible() and preview.is_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert page.locator('#modal').evaluate("(el)=>el.scrollWidth<=el.clientWidth+1")
        for control in (preview,download,upload,page.locator('#closeRecapVideo')):
            control.scroll_into_view_if_needed()
            box=control.bounding_box()
            assert box['x']>=0 and box['x']+box['width']<=391,box
        # Exercise playback and the external handoff without contacting YouTube.
        preview.evaluate("(v)=>v.play()")
        page.wait_for_function("document.querySelector('#recapPreview').currentTime>0")
        preview.evaluate("(v)=>v.pause()")
        page.context.route("https://www.youtube.com/upload",lambda route:route.fulfill(status=200,content_type="text/html",body="<title>Uploader</title>"))
        with page.expect_download() as download_info:
            download.click()
        assert download_info.value.suggested_filename=='tomb-world-battle-recap.webm'
        assert download_info.value.failure() is None
        assert upload.is_enabled()
        assert upload.get_attribute('href')=='https://www.youtube.com/upload'
        messages=[]
        def cancel_upload(dialog):
            messages.append(dialog.message)
            dialog.dismiss()
        page.once('dialog',cancel_upload)
        upload.click()
        assert len(messages)==1 and 'Private' in messages[0] and 'Browse or Files' in messages[0]
        assert 'tomb-world-battle-recap.webm' in messages[0] and 'file has been saved' in messages[0]
        assert len(page.context.pages)==1 and preview.is_visible()
        page.once('dialog',lambda dialog:dialog.accept())
        with page.expect_popup() as popup_info:
            upload.click()
        popup=popup_info.value
        popup.wait_for_url("https://www.youtube.com/upload")
        popup.close()
        assert preview.is_visible() and download.get_attribute('href')==url
        page.locator('#closeRecapVideo').click()
        assert page.evaluate("window.__releasedRecap")==[url]
        assert preview.get_attribute('src') is None
        page.evaluate("__reconFixture.toast('Dismiss this message')")
        assert toast.is_visible() and dismiss.is_visible()
        assert toast.evaluate("(el)=>el.parentElement===document.body")
        dismiss.click()
        assert not toast.is_visible()
        page.evaluate("__reconFixture.toast('Automatically dismissed')")
        assert toast.is_visible() and dismiss.is_visible()
        toast.wait_for(state='hidden',timeout=8500)
        page.locator('#newGameBtn').click()
        page.locator('#confirmNewGame').wait_for(state='visible')
        assert 'recap photos will also be deleted' in page.locator('#modal').inner_text()
        page.get_by_role('button',name='Cancel',exact=True).click()
        assert page.evaluate("async()=> (await TombWorldRecap.listArchives())[0].photos===2")
        page.evaluate('__reconFixture.prepare()')
        page.evaluate('__reconFixture.setCamera(true)')
        page.evaluate('__reconFixture.mazeEvent()')
        page.evaluate("document.querySelector('#narrationTranscriptDialog')?.close()")
        assert page.locator('#mazeMap').is_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        saved=json.loads(page.evaluate('__reconFixture.fullGameState()'))
        targets=saved['strategyData']['events'][0]['mazePlan']['targets']
        assert len(targets)==3 and sum(t['label'].startswith('B') for t in targets)==1
        assert saved['reconTerrain']['openDoors']==[0,1,2,3,4,7]
        page.evaluate('__reconFixture.rerender()')
        assert json.loads(page.evaluate('__reconFixture.fullGameState()'))['strategyData']['events'][0]['mazePlan']['targets']==targets
        page.locator('#resolveStrategyEvent').click(timeout=3000)
        after=json.loads(page.evaluate('__reconFixture.fullGameState()'))
        assert after['reconTerrain']['openDoors']==[i for i in saved['reconTerrain']['openDoors'] if i not in {t['id'] for t in targets}]
        assert after['strategyData']['events'][0]['status']=='resolved'
        page.evaluate('__reconFixture.prepare()')
        page.evaluate('__reconFixture.warriorEvent()')
        page.evaluate("document.querySelector('#narrationTranscriptDialog')?.close()")
        page.locator('#resolveStrategyEvent').click(timeout=3000)
        assert page.evaluate('__reconFixture.state().npos')==10
        assert page.evaluate("Object.values(__reinforcementScans[0].hatchRolls)[0]")== 'wall-end'
        page.evaluate('__reinforcementScans[0].complete({})')
        assert page.evaluate('__reconFixture.state().npos')==11
        assert page.evaluate("JSON.parse(__reconFixture.fullGameState()).roster.some(n=>n.physicalReuse&&n.displayNumber===1&&n.ready)")
        page.evaluate('__reconFixture.prepare()')
        page.evaluate('__reconFixture.prepareMovement()')
        page.evaluate('__reconFixture.confirmAttack()')
        assert page.evaluate('__reconFixture.wipeout()')
        page.wait_for_function("JSON.parse(__reconFixture.fullGameState()).gameEnd==='defeat'",timeout=4000)
        assert not page.locator('.recon-tracking').is_visible()
        assert not errors,errors
        browser.close()
finally:
    server.shutdown()
print("Actual app Recon setup and Strategy retry passed.")

# Run the solo difficulty checks in the same browser regression job.
if __name__ == '__main__':
    from test_experimental_difficulty import test_difficulty
    test_difficulty()
