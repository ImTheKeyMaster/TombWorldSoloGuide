'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync('app.js','utf8');
const block=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
const start=block('let reconSetupFinishedFor=null;','async function continueTurningPointStart()');
const card=block('function nextStepCard(){','function missionStrategyPending()');
const make=new Function('ctx',`
const {state,save,render,showReconTracking,reconTrackingEnabled,playerTeamLoadStatus,modal,closeModal,showToast,missionEngine,threatGrade,destroyedNpoCount,processReadyStep,applyMissionReadyHooks,finishTurningPointStart,console}=ctx;
${start}
${card}
return {startTurningPoint,nextStepCard};
`);
function fixture({experimental=true,scan='ok',turn=0,playerTeamLoadStatus='loaded'}={}){
  const state={turningPoint:turn,phase:'between',npoRuleState:{},playerCount:5,playerCasualtyIds:[],threat:0};
  const calls={scan:0,ready:0,finish:0,notices:0,close:0,warn:0};
  const modal={open:false};
  const api=make({state,save:()=>{},render:()=>{},reconTrackingEnabled:()=>experimental,playerTeamLoadStatus,modal,
    showReconTracking:()=>{calls.scan++;if(scan==='throw'){modal.open=true;throw Error('fixture failure');}return scan==='ok';},
    closeModal:()=>{calls.close++;modal.open=false;},showToast:()=>calls.notices++,console:{warn:()=>calls.warn++},
    missionEngine:()=>null,threatGrade:()=>0,destroyedNpoCount:()=>0,
    processReadyStep:()=>calls.ready++,applyMissionReadyHooks:async()=>true,finishTurningPointStart:async()=>{calls.finish++;state.phase='strategy';}});
  return {state,calls,...api};
}
(async()=>{
  let t=fixture();assert(!t.nextStepCard().includes('startTpWithoutRecon'));
  await t.startTurningPoint();assert.equal(t.state.turningPoint,0);assert.equal(t.calls.scan,1);assert.equal(t.calls.ready,0);
  await t.startTurningPoint({skipRecon:true});assert.equal(t.state.turningPoint,1);assert.equal(t.calls.finish,1);assert.equal(t.calls.scan,1);
  for(const scan of ['throw','missing']){
    t=fixture({scan});await t.startTurningPoint();assert.equal(t.state.turningPoint,1);assert.equal(t.calls.notices,1);assert.equal(t.calls.ready,1);assert.equal(t.calls.finish,1);assert.equal(t.calls.warn,1);assert.equal(t.calls.close,scan==='throw'?1:0);
  }
  t=fixture({playerTeamLoadStatus:'loading'});await t.startTurningPoint();assert.equal(t.state.turningPoint,0);assert.equal(t.calls.scan,0);assert.equal(t.calls.ready,0);assert.equal(t.calls.notices,1);
  t=fixture({experimental:false});assert(!t.nextStepCard().includes('startTpWithoutRecon'));await t.startTurningPoint();assert.equal(t.state.turningPoint,1);assert.equal(t.calls.scan,0);
  t=fixture({turn:1});assert(!t.nextStepCard().includes('startTpWithoutRecon'));await t.startTurningPoint();assert.equal(t.state.turningPoint,2);assert.equal(t.calls.scan,0);
  t=fixture();await Promise.all([t.startTurningPoint({skipRecon:true}),t.startTurningPoint({skipRecon:true})]);assert.equal(t.state.turningPoint,1);assert.equal(t.calls.finish,1);
  // Only a conclusive, current assessment may close the current activation.
  const endSource=block('      endActivation:!setup&&!measurement?', '      manual:');
  const makeEnd=new Function('ctx',`with(ctx){return {${endSource}}.endActivation;}`);
  const verdict={code:'exhausted',actor:'n:n1'};
  function endFixture(overrides={}){
    const activation={remainingAp:1,completedActionIds:['shoot'],...overrides.activation};
    const state={lastActivation:activation,activeNpoId:'n1',...overrides.state};
    const calls={completed:0,begun:0};
    const ctx={actor:{id:'n1'},setup:false,measurement:null,activation,state,accepted:false,
      valid:()=>true,readyNpos:()=>[{id:'n1'}],reconApprovedPlan:{},reconDisplayPlan:{},reconContinuation:{},reconCombatMeasurement:{},
      finishReconPass:()=>{calls.completed++;activation.committed=true;},
      beginNpoActivation:(n,opts)=>{assert.equal(n.id,'n1');assert.equal(opts.reconPass,true);calls.begun++;},...overrides.ctx};
    return {ctx,calls,end:makeEnd(ctx)};
  }
  for(const ctx of [{setup:true},{measurement:{}}])assert.equal(endFixture({ctx}).end,null);
  for(const activation of [{committed:true},{completed:true},{pendingAction:{}},{awaitingActionResult:{}},{pendingFollowUpAction:{}},{remainingAp:0}]){
    const f=endFixture({activation});assert.equal(f.end(verdict),false);assert.equal(f.calls.completed,0);
  }
  for(const code of ['control','range','placement','special','orders','terrain','route']){
    const f=endFixture();assert.equal(f.end({...verdict,code}),false);assert.equal(f.calls.completed,0);
  }
  const stale=endFixture();stale.ctx.state.lastActivation={};assert.equal(stale.end(verdict),false);
  const invalid=endFixture({ctx:{valid:()=>false}});assert.equal(invalid.end(verdict),false);
  const other=endFixture();assert.equal(other.end({...verdict,actor:'n:n2'}),false);
  const pass=endFixture();assert.equal(pass.calls.completed,0);assert.equal(pass.end(verdict),true);assert.equal(pass.end(verdict),false);
  assert.equal(pass.calls.completed,1);assert.equal(pass.ctx.activation.remainingAp,1);
  assert.deepEqual(pass.ctx.activation.completedActionIds,['shoot']);
  assert.equal(pass.ctx.reconApprovedPlan,null);assert.equal(pass.ctx.reconCombatMeasurement,null);
  const unassigned=endFixture({ctx:{actor:null},state:{activeNpoId:null}});
  assert.equal(unassigned.end(verdict),true);assert.equal(unassigned.end(verdict),false);
  assert.equal(unassigned.calls.begun,1);assert.equal(unassigned.calls.completed,0);
  const alreadyActive=endFixture({ctx:{actor:null}});assert.equal(alreadyActive.end(verdict),false);

  const breachSource=block('  function checkBreachEnemyRange(', '  function renderBreachSarcophagusStep(');
  const makeBreach=new Function('ctx',`with(ctx){${breachSource};return checkBreachEnemyRange;}`);
  function breachFixture({experimental=true,known=null,enemies=true,scan=true}={}){
    const context={operativeId:'p1',activationId:'2:5:player:p1',step:'enemy-control-range',remainingAp:2};
    const state={phase:'firefight',turningPoint:2,activationNumber:4,missionActionContext:context};
    const stage={playerOperativeId:'p1'},calls={scan:0,clear:0,save:0,render:0,toast:0};
    const ctx={state,reconTrackingEnabled:()=>experimental,reconBreachChecks:new WeakMap(),
      activeNpos:()=>enemies?[{id:'n1',type:'Warrior'}]:[],playerDefinition:()=>({baseSize:32}),npoDefinition:()=>({baseSize:32}),
      battlefieldNumber:()=>'02',mission:()=>({number:'04'}),missionActivationId:()=>context.activationId,
      window:{TombWorldReconTracking:{confirmedEnemyControlRange:(input)=>{assert.equal(input.missionNumber,'02');assert.equal(input.token,state);assert.equal(input.actorKey,'p:p1');assert.equal(input.activationNumber,4);assert.equal(input.models.length,2);return known;}}},
      clearPendingBreach:()=>{calls.clear++;state.missionActionContext=null;},showToast:()=>calls.toast++,
      save:()=>calls.save++,renderBreachSarcophagusStep:()=>calls.render++,
      showReconTracking:(_a,_b,_c,measurement)=>{calls.scan++;calls.measurement=measurement;return scan;},recordReconLaunchError:()=>{}};
    const fn=makeBreach(ctx);
    return {state,context,calls,check:()=>fn(stage,context)};
  }
  let b=breachFixture({known:false});assert.equal(b.check(),true);assert.equal(b.context.step,'confirmation');assert.equal(b.context.enemyControlRangeSource,'recon');assert.equal(b.calls.scan,0);assert.equal(b.context.remainingAp,2);
  b=breachFixture({known:true});assert.equal(b.check(),true);assert.equal(b.calls.clear,1);assert.equal(b.calls.toast,1);assert.equal(b.context.remainingAp,2);assert.equal(b.calls.scan,0);
  b=breachFixture({enemies:false});assert.equal(b.check(),true);assert.equal(b.context.step,'confirmation');assert.equal(b.calls.scan,0);
  b=breachFixture();assert.equal(b.check(),true);assert.equal(b.calls.measurement.controlCheck,'p:p1');b.calls.measurement.complete({},false);assert.equal(b.context.step,'confirmation');assert.equal(b.calls.render,1);
  b=breachFixture();assert.equal(b.check(),true);b.calls.measurement.complete({},true);assert.equal(b.calls.clear,1);assert.equal(b.context.remainingAp,2);
  for(const mode of ['manual','closed','complete']){
    b=breachFixture();assert.equal(b.check(),true);b.calls.measurement[mode]({},null);assert.equal(b.context.step,'enemy-control-range');assert.equal(b.calls.render,1);assert.equal(b.check(),false);assert.equal(b.calls.scan,1);
  }
  b=breachFixture({scan:false});assert.equal(b.check(),false);assert.equal(b.check(),false);assert.equal(b.calls.scan,1);
  b=breachFixture({experimental:false,known:false});assert.equal(b.check(),false);assert.equal(b.calls.scan,0);assert.equal(b.context.step,'enemy-control-range');
  b=breachFixture();assert.equal(b.check(),true);b.state.activationNumber++;b.calls.measurement.complete({},false);assert.equal(b.calls.render,0);assert.equal(b.context.step,'enemy-control-range');
  console.log('Camera Breach Sarcophagus automatic control-range and safe fallback checks passed.');
  console.log('Recon setup recovery and automatic activation completion regression checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
