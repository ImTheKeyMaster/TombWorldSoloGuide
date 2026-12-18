'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('app.js','utf8');
const block=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+a.length);assert(start>=0&&end>start);return source.slice(start,end);};
const definitions=block('  const tombsBeyondCountingNpoDefinitions =','  const npoGenerationTable =');
const profiles=block('  function npoWeapon(', '  function normalizeNpo(');
const rules=block('  function weaponHasRule(', '  function effectiveDefenseDiceCount(');
const chooser=block('  function chooseNpoAttackProfile(', '  function showNpoAttackConditionCheck(');
const ctx={state:{turningPoint:1,activationNumber:2},save:()=>{},playerDefinition:id=>({save:3}),playerCurrentWounds:()=>10,
  playerTargetLabel:id=>id,playerTargetAriaLabel:id=>id,npoName:n=>n.type,activeNpos:()=>[{id:'ally',type:'Warrior',wounds:9,save:3}],
  inPlayLivingPlayerOperativeIds:()=>['primary','secondary'],showSecondaryTargetCheck:options=>ctx.options=options,
  showSeekLightCheck:()=>assert.fail('Engaged target requires no Seek Light check'),canonicalAttackProfile:null};
const api=new Function('ctx','with(ctx){'+definitions+profiles+rules+chooser+
  '\nfunction npoDefinition(type){return npoDefinitions[type]||tombsBeyondCountingNpoDefinitions[type];} return {npoAttackProfiles,canonicalAttackProfile,chooseNpoAttackProfile,resolveAutomaticNpoWeapon,showExperimentalNpoWeaponSelection};}')(ctx);
// Read actual profile definitions, not duplicated test versions.
const target={id:'primary',wounds:15,save:3,order:'Engage'},enemy={id:'secondary',targetSide:'player',wounds:15,save:3},ally={id:'ally',targetSide:'npo',wounds:9,save:3};
function get(type,weaponId){return api.npoAttackProfiles({id:'actor',type,weaponId},'shoot');}
function pick(raw,targets){const p=raw.map(api.canonicalAttackProfile);return p[api.chooseNpoAttackProfile(p,target,targets)].profileId;}
const crawler=get('Canoptek Tomb Crawler','twin-gauss-reapers'),tesla=get('Canoptek Macrocyte Warrior','tesla-caster'),hexmark=get('Hexmark Destroyer','enmitic-disintegrator-pistols'),geomancer=get('Geomancer','tremorglaive');
assert.equal(pick(crawler,[]),'focused');
assert.equal(pick(crawler,[enemy]),'sweeping');
assert.equal(pick(tesla,[]),'focused');
assert.equal(pick(tesla,[enemy]),'living-lightning');
assert.equal(pick(tesla,[enemy,ally]),'focused','friendly fire is avoided');
assert.equal(pick(hexmark,[]),'focused');
assert.equal(pick(hexmark,[enemy]),'sweeping');
assert.equal(pick(geomancer,[]),'part-matter');
assert.equal(pick(geomancer,[enemy,ally]),'part-matter');
assert.equal(get('Canoptek Tomb Crawler','transdimensional-isolator').length,1);
assert.equal(get('Canoptek Macrocyte Warrior','gauss-scalpel').length,1);
function evaluate(raw,type,selected){
  let result;
  api.resolveAutomaticNpoWeapon({id:'actor',type},target,raw,index=>result=index,()=>assert.fail('unexpected cancel'));
  assert.equal(ctx.options.evaluatingWeapon,true);
  ctx.options.onContinue({weaponId:ctx.options.weaponId,profileKey:ctx.options.profileKey,secondaryTargetIds:selected,orderedTargetIds:['primary',...selected],continueConfirmed:true});
  assert(Number.isInteger(result));
  return api.canonicalAttackProfile(raw[result]).profileId;
}
assert.equal(evaluate(tesla,'Canoptek Macrocyte Warrior',['secondary','ally']),'focused');
assert.equal(ctx.state.weaponRuleResolution,null);
assert.equal(evaluate(crawler,'Canoptek Tomb Crawler',['secondary']),'sweeping');
assert.deepEqual(ctx.state.weaponRuleResolution.orderedTargetIds,['primary','secondary']);
assert.equal(ctx.state.weaponRuleResolution.evaluatingWeapon,false);
assert.equal(ctx.state.weaponRuleResolution.continueConfirmed,true);
console.log('Automatic NPO equipped profile, mission priority, friendly fire and sequence checks passed.');
