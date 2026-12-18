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
  console.log('Recon setup recovery and automatic activation completion regression checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
