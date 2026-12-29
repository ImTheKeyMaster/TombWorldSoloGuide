const assert=require('node:assert/strict');
const {timeline,sortFrames,ACTION_SECONDS,battleDate,localDateKey,paintIntro}=require('../battle-recap');
const setup={actionId:'setup',key:'initial',order:0};
const actions=Array.from({length:180},(_,i)=>({actionId:i%2?'shoot':'move',key:'action-'+i,order:i+1}));
const long=timeline([setup,...actions],24,19);
assert.equal(long.slides.length,181);
assert.ok(long.slides.slice(1).every(s=>s.duration===ACTION_SECONDS),'every AP action gets two seconds');
assert.equal(long.endStart,364);
assert.equal(long.total,383.5);
assert.equal(long.slides[0].frame,setup);
assert.equal(long.slides[180].frame,actions[179]);
const short=timeline([setup,actions[0]],24,19);
assert.equal(short.endStart,24,'never truncate intro narration');
assert.equal(short.slides[1].duration,2);
assert.equal(short.total,43.5);
assert.equal(long.introDuration,2);
assert.equal(short.introDuration,2,'intro card must never be lengthened to fit narration');
assert.equal(short.slides[0].start,2);
assert.equal(short.slides[0].duration,20,'hold deployment to fit the remaining narration');
assert.equal(battleDate([{actionId:'setup',recordedDate:'2026-12-24',order:1},{recordedDate:'2026-12-25'}]),'December 24, 2026');
assert.equal(battleDate([{order:new Date(2026,11,24,12).getTime()*1000}]),'December 24, 2026');
assert.equal(battleDate([{recordedDate:'2026-02-30',order:1}]),'Date unavailable');
assert.equal(localDateKey(new Date(2026,11,24,23,59)),'2026-12-24');
const introCalls=[];
const introArt={width:1536,height:1024};
const introCtx=new Proxy({canvas:{width:1920,height:1280},measureText(t){return {width:t.length*12};},strokeText(t,x,y){introCalls.push(['stroke',t,x,y,this.strokeStyle,this.lineWidth]);},fillText(t,x,y){introCalls.push(['fill',t,x,y,this.fillStyle]);}},{
  get(obj,k){return k in obj?obj[k]:(...args)=>introCalls.push([k,...args]);}
});
paintIntro(introCtx,introArt,'Destroy Sarcophagus','December 24, 2026');
assert.deepEqual(introCalls.find(c=>c[0]==='drawImage'),['drawImage',introArt,0,0,1200,800]);
assert.deepEqual(introCalls.filter(c=>c[0]==='stroke'),[['stroke','Destroy Sarcophagus',600,704,'#000',5],['stroke','December 24, 2026',600,746,'#000',5]]);
assert.deepEqual(introCalls.filter(c=>c[0]==='fill'),[['fill','Destroy Sarcophagus',600,704,'#d6ad65'],['fill','December 24, 2026',600,746,'#d6ad65']]);
assert.deepEqual(sortFrames([actions[1],setup,actions[0]]),[setup,actions[0],actions[1]]);
console.log('Battle recap timeline tests passed');

const prior={...setup,photo:'prior.jpg',status:'confirmed'};
const moved={...actions[0],photo:'after.jpg',status:'confirmed',origin:{x:.1,y:.2},actor:{x:.4,y:.2}};
const legacy=timeline([prior,moved],.5,.5);
assert.deepEqual(legacy.slides.slice(1).map(s=>[s.phase,s.duration,s.photo,s.approximate]),[
  ['origin',.75,'prior.jpg',true],['route',.75,'prior.jpg',true],['arrival',.75,'after.jpg',undefined]
]);
const exact=timeline([prior,{...moved,beforePhoto:'exact.jpg'}],.5,.5);
assert.deepEqual(exact.slides.slice(1).map(s=>s.photo),['exact.jpg','exact.jpg','after.jpg']);
assert.equal(exact.endStart,6.25);
assert.equal(exact.total,9.25);
assert.equal(timeline([{...prior,status:'unaligned'},moved],.5,.5).slides.length,2,'do not use unaligned prior frame');
assert.equal(timeline([prior,{...moved,status:'last-known'}],.5,.5).slides.length,2,'do not present stale movement as confirmed');
console.log('Exact and legacy three-stage movement timeline passed');

// Existing archives can reuse the registered last-known photo from a prior
// non-movement action; they must never reuse a stale move as the origin.
const lastCombat={actionId:'shoot',photo:'last.jpg',status:'last-known'};
assert.deepEqual(timeline([prior,lastCombat,moved],.5,.5).slides.slice(-3).map(s=>s.photo),['last.jpg','last.jpg','after.jpg']);
assert.equal(timeline([prior,{...lastCombat,actionId:'dash'},moved],.5,.5).slides.at(-1).phase,'arrival');
assert.equal(timeline([{...prior,status:undefined},{...moved,status:undefined}],.5,.5).slides.length,4);
assert.equal(timeline([{...prior,status:'unaligned'},moved],.5,.5).slides.at(-1).missingBefore,true);

const {casualtyKeys,paint}=require('../battle-recap');
assert.deepEqual(casualtyKeys('player','a',[{targetId:'b',before:7,after:0},{targetId:'c',damage:10}]),['n:b']);
assert.deepEqual(casualtyKeys('npo','a',[{targetId:'b',before:8,after:2,attackerIncapacitated:true}]),['n:a']);
assert.deepEqual(casualtyKeys('npo','a',[{targetId:'b',defenderIncapacitated:true,attackerIncapacitated:true}]),['p:b','n:a']);
assert.deepEqual(casualtyKeys('player','a',[{targetId:'b',before:0,after:0},{targetId:'c',skipped:true,defenderIncapacitated:true}]),[]);
const casualty={actionId:'shoot',photo:'removed.jpg',beforePhoto:'alive.jpg',status:'captured',actor:{x:.2,y:.3},targets:[{x:.4,y:.3}],casualties:[{x:.4,y:.3}]};
assert.deepEqual(timeline([prior,casualty],.5,.5).slides.slice(1).map(s=>[s.phase,s.photo||s.frame.photo,s.duration]),[['activation','alive.jpg',.75],['target-lock','alive.jpg',.5],['fire','alive.jpg',.75],['impact','alive.jpg',.75],['incapacitated','alive.jpg',.75],['aftermath','removed.jpg',.75]]);
assert.equal(timeline([prior,{...casualty,casualties:[],summary:'11 damage'}],.5,.5).slides.length,5);
assert.equal(timeline([prior,{...casualty,status:'unaligned'}],.5,.5).slides.at(-1).phase,'incapacitated');

// Test the actual drawing instructions, including ring positions/colours.
function trace(slide,progress=.45){
  const rings=[],segments=[],labels=[],polygons=[],labelColors=[];let arc=null,segment=null;
  const ctx=new Proxy({canvas:{width:1200,height:800},beginPath(){arc=null;segment=null;},arc(x,y,r){arc=[x,y,r];},moveTo(x,y){segment=[x,y];},lineTo(x,y){segment?.push(x,y);},stroke(){if(arc)rings.push([...arc,this.strokeStyle]);if(segment)segments.push([...segment,this.strokeStyle]);},fill(){if(segment)polygons.push([...segment,this.fillStyle]);},measureText(t){return {width:t.length*10};},fillText(t,x,y){labels.push(t);labelColors.push([t,this.fillStyle,x,y]);}},{
    get(obj,k){return k in obj?obj[k]:()=>{};}
  });
  paint(ctx,slide,{width:600,height:440},{missionName:'Test'},progress);
  return {rings:rings.filter(r=>r[3]!=='#101512'),segments,labels,polygons,labelColors};
}
const stages=timeline([prior,{...moved,side:'player'}],.5,.5).slides.slice(1);
assert.ok(stages.every(stage=>trace(stage).labels.every(t=>!/(PRIOR PHOTO|BEFORE MOVE|^MOVEMENT$|^ARRIVAL$)/.test(t))),'no upper-right phase labels');
assert.ok(trace(stages[1]).labels.some(t=>t.startsWith('TURNING POINT')));
// The HD renderer draws the original logical layout at a 1.6x transform,
// so the photo, destination rings and captions preserve relative positions.
const hdCalls=[];
const hdCtx=new Proxy({canvas:{width:1920,height:1280},measureText(t){return {width:t.length*10};}},{
  get(obj,k){return k in obj?obj[k]:(...args)=>hdCalls.push([k,...args]);}
});
paint(hdCtx,stages[1],{width:1600,height:1173},{missionName:'Test'},.45);
assert.deepEqual(hdCalls.find(c=>c[0]==='scale'),['scale',1.6,1.6]);
assert.deepEqual(hdCalls.find(c=>c[0]==='fillRect'),['fillRect',0,0,1200,800]);
assert.ok(hdCalls.some(c=>c[0]==='drawImage'&&c[1].width===1600),'draw directly from native-detail photographs');
assert.equal(hdCalls.at(-1)[0],'restore');

const origin=trace(stages[0]),route=trace(stages[1]),arrival=trace(stages[2]);
assert.deepEqual(origin.rings.map(r=>r[3]),['#86ceff']);
assert.deepEqual(route.rings.map(r=>r[3]),['#86ceff','#ffdf72']);
assert.deepEqual(route.rings[0],origin.rings[0]);
assert.deepEqual(arrival.rings.map(r=>r[3]),['#86ceff']);
assert.deepEqual(arrival.rings[0].slice(0,3),route.rings[1].slice(0,3));
assert.equal(arrival.segments.length,0);
assert.equal(trace({...stages[1],frame:{...moved,side:'npo'}}).rings[0][3],'#77f4aa');
assert.equal(trace({...stages[2],frame:{...moved,side:'npo'}}).rings[0][3],'#77f4aa');
assert.ok(route.segments.some(s=>s.at(-1)==='#86ceff'&&s[2]<arrival.rings[0][0]-arrival.rings[0][2]),'arrow ends outside empty destination ring');
// The death marker scales at small base sizes and is drawn as a skull
// with two eye sockets and paired knuckles, independent of emoji fonts.
const skullCalls=[];
const skullCtx=new Proxy({canvas:{width:1200,height:800},measureText(t){return {width:t.length*10};}},{
  get(obj,k){return k in obj?obj[k]:(...args)=>skullCalls.push([k,...args]);}
});
const skullSlide=timeline([prior,casualty],.5,.5).slides.find(s=>s.phase==='incapacitated');
paint(skullCtx,skullSlide,{width:600,height:440},{missionName:'Test'},.45);
assert.equal(skullCalls.filter(c=>c[0]==='arc'&&c[3]===2.6).length,8,'two rounded knuckles per bone end');
assert.deepEqual(skullCalls.filter(c=>c[0]==='ellipse').map(c=>c.slice(1,5)),[[-5.6,-7.5,4.2,3.6],[5.6,-7.5,4.2,3.6]],'two symmetrical eye sockets');
assert.ok(skullCalls.some(c=>c[0]==='scale'&&c[1]>=1&&c[1]===c[2]),'minimum icon size and uniform scaling');
assert.ok(skullCalls.some(c=>c[0]==='arc'&&c[3]===24),'dark backdrop surrounds the skull');
assert.equal(skullCalls.filter(c=>c[0]==='fillRect'&&c[3]===1.4).length,3,'distinct teeth');
console.log('Movement overlay, legacy archive and casualty regressions passed');


// Legacy event IDs identify separate activations even when the same model acts
// consecutively, and a first combat/mission action gets a standalone ring.
const pFirst={id:'1:1:player:activation:p:1',side:'player',actorName:'P',turn:1,actionId:'shoot',photo:'shot.jpg',status:'captured',actor:{x:.4,y:.2},targets:[{x:.6,y:.2}],apBefore:3,apRemaining:2};
const pAgain={...pFirst,id:'1:1:player:activation:p:2',actionId:'hatch',apBefore:2,apRemaining:1};
const nFirst={...pFirst,id:'1:2:npo:activation:n:1',side:'npo',actorName:'N',actionId:'fight',beforePhoto:'n-before.jpg'};
const nNext={...nFirst,id:'1:3:npo:activation:n:1',actionId:'operate-hatch'};
const activationSlides=timeline([prior,pFirst,pAgain,nFirst,nNext],.5,.5).slides.filter(s=>s.phase==='activation');
assert.deepEqual(activationSlides.map(s=>s.frame.id),[pFirst.id,nFirst.id,nNext.id]);
assert.deepEqual(activationSlides.map(s=>trace(s).rings.map(r=>r[3])),[['#86ceff'],['#77f4aa'],['#77f4aa']]);
assert.ok(activationSlides.every(s=>s.duration===.75&&trace(s).segments.length===0));
assert.equal(activationSlides[1].photo,'n-before.jpg');
const enemyMove=timeline([prior,{...moved,side:'npo'}],.5,.5).slides.slice(1);
assert.deepEqual(enemyMove.map(s=>s.phase),['origin','route','arrival']);
assert.deepEqual(enemyMove.map(s=>trace(s).rings.map(r=>r[3])),[['#77f4aa'],['#77f4aa','#ffdf72'],['#77f4aa']]);
console.log('Both factions receive a standalone first-action or movement-origin highlight');


// Shooting is always a four-stage sequence, even after a prior move or shot.
const {shootingDetails,recapShots,firingStyle}=require('../battle-recap');
const shot={...pFirst,summary:'Enemy · 6 damage',beforePhoto:'before-shot.jpg'};
const shotStages=timeline([prior,moved,shot],.5,.5).slides.slice(-4);
assert.deepEqual(shotStages.map(s=>[s.phase,s.duration,s.photo]),[
  ['activation',.75,'before-shot.jpg'],['target-lock',.5,'before-shot.jpg'],
  ['fire',.75,'before-shot.jpg'],['impact',.75,'before-shot.jpg']]);
assert.equal(recapShots(shot)[0].damage,6);
assert.equal(recapShots({...shot,summary:'Enemy · 6 damage / Enemy · 1 damage'})[0].damage,null);
assert.deepEqual(recapShots({...shot,targets:[{x:.6,y:.2},{x:.7,y:.2}]}).map(s=>s.damage),[null,null]);
assert.equal(recapShots({...shot,shots:[]}).length,0);
assert.deepEqual(shootingDetails([{targetId:'b',damage:6,before:4,after:0,weaponName:'Bolt pistol'},{targetId:'c',damage:0,profile:{name:'Plasma pistol'}},{targetId:'d',skipped:true}],'n:'),[
  {key:'n:b',damage:6,weapon:'Bolt pistol',eliminated:true},{key:'n:c',damage:0,weapon:'Plasma pistol'}]);
assert.deepEqual(shootingDetails([],'n:',['n:b']),[{key:'n:b',damage:null,weapon:''}]);
assert.equal(firingStyle('Gauss flayer').kind,'beam');
assert.equal(firingStyle('Plasma pistol').kind,'pulse');
assert.equal(firingStyle('Flamer').kind,'flame');
assert.equal(firingStyle('').kind,'tracer');
assert.deepEqual(trace(shotStages[0]).rings.map(r=>r[3]),['#86ceff']);
assert.ok(trace(shotStages[1]).segments.some(s=>s.at(-1)==='#ff4545'));
assert.ok(trace(shotStages[3]).labels.includes('−6'));
assert.ok(trace({...shotStages[3],shots:[{target:{x:.6,y:.2},damage:0}]}).labels.includes('NO DAMAGE'));
for(const [side,actor,target,direction] of [['player',{x:.2,y:.4},{x:.8,y:.4},1],['npo',{x:.8,y:.4},{x:.2,y:.4},-1]]){
  const rendered=trace({...shotStages[2],frame:{...shot,side,actor},shots:[{target,weapon:'Gauss flayer',damage:6}]});
  const arrow=rendered.polygons.find(p=>p.at(-1)==='#ff4545');
  assert.ok(arrow,'red arrowhead must be drawn');
  assert.ok(direction*(arrow[0]-arrow[2])>0&&direction*(arrow[0]-arrow[4])>0,'arrowhead points at target, not attacker');
  assert.ok(rendered.segments.some(s=>s.at(-1)==='#ff4545'&&direction*(s[2]-s[0])>0));
}
assert.deepEqual(timeline([prior,{...shot,actionId:'fight'}],.5,.5).slides.slice(1).map(s=>s.phase),['activation',undefined]);
console.log('Four-stage shooting animation, exact damage, red arrow direction and melee isolation passed');


// Older multi-target archives retained the ordered summaries, not individual
// shot metadata. Recover only matched values, including zero and Dealt syntax.
const twoTargets=[{x:.6,y:.2},{x:.65,y:.25}];
assert.deepEqual(recapShots({...shot,targets:twoTargets,summary:'Warrior 1 · 6 damage / Warrior 2 · 0 damage'}).map(s=>s.damage),[6,0]);
assert.deepEqual(recapShots({...shot,targets:twoTargets,summary:'Warrior 1 · Dealt 5 · Suffered 0 / Warrior 2 · No damage'}).map(s=>s.damage),[5,0]);
assert.deepEqual(recapShots({...shot,targets:twoTargets,summary:'Warrior 1 4 damage, Warrior 2 2 damage',shots:[{target:twoTargets[0],damage:null},{target:twoTargets[1],damage:8}]}).map(s=>s.damage),[4,8]);
assert.deepEqual(recapShots({...shot,targets:twoTargets,summary:'Warrior 1 · 4 damage / Warrior 2 · Skipped'}).map(s=>s.damage),[4,null]);
assert.deepEqual(shootingDetails([{targetId:'b',damageDealt:4},{targetId:'c',before:7,after:7}],'n:').map(s=>s.damage),[4,0]);
assert.ok(trace({...shotStages[3],shots:[{target:twoTargets[0],damage:null}]}).labels.includes('DAMAGE NOT RECORDED'));
assert.ok(trace({...shotStages[3],shots:twoTargets.map((target,i)=>({target,damage:i+2}))}).labels.includes('−3'));
const wall={...shot,actionId:'breach',actionName:'Breach',photo:'opened.jpg',beforePhoto:'closed.jpg',breach:{kind:'wall',target:{x:.4,y:.4}}};
const wallStages=timeline([prior,wall],.5,.5).slides.slice(1);
assert.deepEqual(wallStages.map(s=>[s.phase,s.duration,s.photo]),[
  ['activation',.75,'closed.jpg'],['breach-target',.5,'closed.jpg'],['breach-impact',.75,'closed.jpg'],['breach-result',.75,'opened.jpg']]);
assert.ok(trace(wallStages[1]).rings.some(r=>r[3]==='#ffdf72'),'wall target marked amber');
assert.ok(trace(wallStages[2]).rings.some(r=>r[3]==='#ffae52'),'blast shockwave drawn');
assert.ok(trace(wallStages[3]).labels.includes('WALL BREACHED'));
assert.ok(trace(wallStages[3]).rings.some(r=>r[3]==='#77f4aa'));
const sarc={...wall,actionName:'Breach Sarcophagus',breach:{kind:'sarcophagus',before:14,after:20,target:{x:.5,y:.3,r:.05}}};
const sarcStages=timeline([prior,sarc],.5,.5).slides.slice(1);
assert.deepEqual(trace(sarcStages[1]).rings.map(r=>r[3]),['#ff4545','#86ceff'],'sarcophagus target red, attacker blue');
assert.equal(trace(sarcStages[1]).segments.length,0,'no arrow for sarcophagus attack');
assert.ok(trace(wallStages[1]).segments.length>0,'wall breach retains arrow');
assert.ok(trace(sarcStages[3]).labels.includes('+6 DP · 20/20'));
assert.ok(trace(sarcStages[3]).labels.includes('DESTROYED'));
const legacyBreach=timeline([prior,{...wall,breach:undefined,beforePhoto:undefined}],.5,.5).slides.slice(1);
assert.equal(legacyBreach[1].photo,'prior.jpg');
assert.equal(legacyBreach[1].breach.target,undefined);
assert.ok(trace(legacyBreach[1]).labels.some(t=>t.includes('LOCATION NOT RECORDED')));
assert.equal(timeline([prior,{...wall,status:'unaligned'}],.5,.5).slides.at(-1).photo,'closed.jpg');
assert.equal(timeline([prior,{...wall,actionId:'molecular-breach'}],.5,.5).slides.at(-1).phase,undefined);
console.log('Legacy multi-target damage, unknown damage and wall/sarcophagus breach animations passed');
// A reinforcement wave is one scene, not one scene per miniature or AP action.
const wave={actionId:'reinforcements',actionName:'Reinforcements Arrived',turn:2,status:'confirmed',photo:'wave.jpg',arrivals:[{x:.2,y:.3},{x:.6,y:.5,r:.03},{x:.8,y:.4}],summary:'3 NPOs added to the battlefield'};
const wavePlan=timeline([prior,wave,{...moved,turn:2}],.5,.5);
assert.equal(wavePlan.slides[1].phase,'reinforcements');
assert.equal(wavePlan.slides[1].duration,2);
assert.equal(wavePlan.slides[1].frame.photo,'wave.jpg');
assert.equal(wavePlan.slides[2].photo,'wave.jpg','first action uses the post-arrival board');
const waveDraw=trace(wavePlan.slides[1]);
assert.deepEqual(waveDraw.rings.map(r=>r[3]),['#77f4aa','#77f4aa','#77f4aa']);
assert.equal(waveDraw.segments.length,0);
const reinforcementLabels=draw=>draw.labelColors.filter(([t,c])=>t==='Reinforcement'&&c==='#f1fff7');
assert.equal(reinforcementLabels(waveDraw).length,3);
for(const [x,y,r] of waveDraw.rings){
  assert.ok(reinforcementLabels(waveDraw).some(([,,lx,ly])=>lx===x&&ly<y-r&&ly>y-r-24));
}
const closeWave=trace({...wavePlan.slides[1],frame:{...wave,arrivals:[{x:.2,y:.03},{x:.26,y:.03},{x:.98,y:.95}]}});
const nearby=reinforcementLabels(closeWave);
assert.equal(nearby.length,3);
assert.ok(Math.abs(nearby[0][3]-nearby[1][3])>=29);
for(const [,,x,y] of nearby){
  assert.ok(y>=88&&y<=682);
  assert.ok(closeWave.rings.every(([rx,ry,r])=>Math.abs(rx-x)>69+r||Math.abs(ry-y)>r+11));
}
assert.ok(waveDraw.labels.includes('Reinforcements Arrived'));
assert.deepEqual(trace({...wavePlan.slides[1],frame:{...wave,status:'last-known'}}).rings,[],'stale photo must not identify new NPOs');
assert.ok(trace({...wavePlan.slides[1],frame:{...wave,actionId:'npo-arrivals',actionName:'New NPOs Arrived'}}).labels.includes('New NPOs'));
console.log('Confirmed group reinforcement and other NPO arrival scenes passed');


// An incapacitating shot replaces (rather than supplements) its damage
// number with a white label; other targets in the same volley are unaffected.
const fatalImpact=timeline([prior,{...shot,casualties:[shot.targets[0]]}],.5,.5).slides.find(s=>s.phase==='impact');
assert.ok(trace(fatalImpact).labelColors.some(([t,c])=>t==='Eliminated'&&c==='#e8f7ef'));
assert.ok(!trace(fatalImpact).labels.includes('−6'));
const mixed={...fatalImpact,shots:[{target:shot.targets[0],damage:6,eliminated:true},{target:{x:.8,y:.4},damage:3}]};
assert.ok(trace(mixed).labels.includes('Eliminated')&&trace(mixed).labels.includes('−3'));
assert.ok(trace({...shotStages[3],shots:[{target:shot.targets[0],damage:null,eliminated:true}]}).labels.includes('Eliminated'));
assert.ok(trace(shotStages[3]).labelColors.some(([t,c])=>t==='−6'&&c==='#ff6969'));
const oldSarc=timeline([prior,{...sarc,breach:undefined,beforePhoto:undefined}],.5,.5).slides.slice(1);
assert.ok(trace(oldSarc[3]).labels.includes('Sarcophagus Damaged'));
assert.ok(!trace(oldSarc[2]).rings.some(r=>r[3]==='#ffae52'),'never draw a blast on a miniature when the terrain location is missing');
const recovered={...oldSarc[2],breach:{...oldSarc[2].breach,target:{x:.6,y:.34,r:.05},recovered:true}};
const recoveredRender=trace(recovered),blast=recoveredRender.rings.find(r=>r[3]==='#ffae52'),actorRing=recoveredRender.rings.find(r=>r[3]==='#86ceff');
assert.ok(blast&&actorRing&&Math.hypot(blast[0]-actorRing[0],blast[1]-actorRing[1])>50,'recovered blast is centered on the objective, not the attacker');
assert.ok(recoveredRender.labels.some(t=>t.includes('OBJECTIVE POSITION ESTIMATED')));
console.log('White elimination label, sarcophagus damage wording and correct/missing impact centre passed');

// A legacy shot can have no recorded casualties, even when the target was
// removed from the immediately following registered photograph.
(async()=>{
  const {recoverLegacyEliminations,removalEvidence}=require('../battle-recap');
  const target={x:.5,y:.42,r:.034};
  const photo=(background,models=[],exposure=0)=>{
    const width=600,height=440,data=new Uint8ClampedArray(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const model=models.find(m=>Math.hypot(x-m.x*width,y-m.y*height)<m.r*width);
      const shade=(model?.shade??background)+(x%11+y%7-8)+exposure;
      const i=(y*width+x)*4;
      data[i]=data[i+1]=data[i+2]=shade;data[i+3]=255;
    }
    return {width,height,data};
  };
  const alive=photo(170,[{...target,shade:55}]),empty=photo(170),
    movedModel=photo(170,[{...target,x:target.x+.065,shade:55}]);
  const legacyShot={actionId:'shoot',side:'player',actorName:'Marksman',actor:{x:.5,y:.84},targets:[target],
    summary:'Canoptek Tomb Crawler · 11 damage',status:'captured',photo:'after',casualties:[]};
  const before={actionId:'reposition',status:'confirmed',photo:'before'};
  const resolve=async(after,changes={},extra=[])=>recoverLegacyEliminations([...extra,before,{...legacyShot,...changes}],async key=>key==='before'?alive:key==='after'?after:null);
  const recovered=await resolve(empty),original=[before,legacyShot];
  const slides=timeline(recovered,.5,.5).slides;
  assert.deepEqual(slides.slice(-6).map(s=>s.phase),['activation','target-lock','fire','impact','incapacitated','aftermath']);
  assert.ok(trace(slides.find(s=>s.phase==='impact')).labelColors.some(([t,c])=>t==='Eliminated'&&c==='#e8f7ef'));
  assert.ok(!trace(slides.find(s=>s.phase==='impact')).labels.includes('−11'));
  assert.equal(slides.at(-1).frame.photo,'after');
  assert.equal(original[1].casualties.length,0,'recovery must not overwrite source archive');
  assert.ok(removalEvidence(alive,movedModel,target).shifted);
  for(const [after,changes] of [[alive,{}],[movedModel,{}],[photo(170,[{...target,shade:55}],12),{}],
    [empty,{status:'unaligned'}],[empty,{status:'last-known'}],[empty,{summary:'No damage'}],
    [empty,{shots:[{target,damage:11,eliminated:false}]}]]){
    const frames=await resolve(after,changes);
    assert.ok(!frames.at(-1).eliminationInferred,'do not infer a casualty from stationary, moved, stale, no-damage or explicitly surviving targets');
  }
  // A light miniature on a dark floor needs a matching earlier background.
  const light=photo(55,[{...target,shade:180}]),dark=photo(55);
  const darkArchive=[{...setup,photo:'empty',status:'confirmed'},before,legacyShot];
  const darkRecovered=await recoverLegacyEliminations(darkArchive,async key=>key==='before'?light:dark);
  assert.equal(darkRecovered.at(-1).shots[0].eliminated,true);
  assert.equal((await recoverLegacyEliminations([before,legacyShot],async key=>key==='before'?light:dark)).at(-1).eliminationInferred,undefined);
  assert.deepEqual(shootingDetails([{targetId:'x',before:12,after:1,damage:11}],'n:'),[{key:'n:x',damage:11,weapon:'',eliminated:false}]);
  const explicit=timeline([before,{...legacyShot,shots:[{target,damage:11,eliminated:true}]}],.5,.5);
  assert.ok(explicit.slides.some(s=>s.phase==='incapacitated'),'explicit outcome must restore skull without casualty array');
  console.log('Legacy photo removal, stationary and nudged targets, exposure, confirmed outcomes and skull stages passed');
})().catch(error=>{console.error(error);process.exitCode=1;});

{
  const {effectsFor}=require('../battle-recap');
  const effects=(phase,actionId,props={})=>effectsFor({phase,frame:{actionId},...props}).map(c=>c.name);
  for(const [weapon,sound] of [['Bolt pistol','Bolter-Single'],['Bolt rifle','Bolter-Burst'],['Plasma gun','plasma'],['Gauss flayer','gauss']]){
    assert.deepEqual(effects('fire','shoot',{shots:[{weapon}]}),[sound]);
  }
  assert.deepEqual(effects('impact','shoot',{shots:[{damage:0}]}),[]);
  assert.deepEqual(effects('impact','shoot',{shots:[{damage:4}]}),['hit']);
  assert.deepEqual(effects('activation','fight'),[]);
  assert.deepEqual(effects('combat','fight',{frame:{actionId:'fight',exchanges:['block','strike']}}),['Blade-Parry','Armor-Clash']);
  for(const phase of ['route','arrival',undefined]){
    for(const action of ['move','reposition','dash','charge','fall-back','fallBack']){
      assert.deepEqual(effects(phase,action,{duration:2}),[]);
    }
  }
  assert.deepEqual(effects('reinforcements','reinforcements'),['spawn']);
  for(const phase of ['breach-impact',undefined])assert.deepEqual(effects(phase,'breach'),['B1-Breach-charge']);
  assert.deepEqual(effects('breach-result','breach'),[]);
  for(const [frame,expected] of [
    [{...pAgain,hatchOpen:true},['O2-Energy-open']],
    [{...pAgain,hatchOpen:false},['C2-Energy-close']],
    [pAgain,[]],
    [{...nNext,summary:'Hatchway opened.'},['O2-Energy-open']]
  ]){
    const slides=timeline([prior,frame],.5,.5).slides.filter(s=>s.frame?.id===frame.id);
    assert.deepEqual(slides.flatMap(s=>effectsFor(s).map(c=>c.name)),expected);
  }
  assert.deepEqual(effects('incapacitated','fight'),['fall']);
}

{
  const render=(route,progress)=>{
    const calls=[];
    const ctx=new Proxy({canvas:{width:1200,height:800},measureText:t=>({width:t.length*10})},{
      get:(obj,k)=>k in obj?obj[k]:(...args)=>calls.push([k,...args])
    });
    paint(ctx,{...stages[1],frame:{...stages[1].frame,route}},{width:600,height:440},{},progress);
    return calls;
  };
  const turn={bends:[{x:.1,y:.45},{x:.4,y:.45}]};
  const bends=calls=>calls.filter(([k])=>k==='quadraticCurveTo');
  assert.equal(bends(render(turn,.1)).length,0);
  assert.equal(bends(render(turn,1)).length,4,'two rounded turns with outline');
  assert.ok(render({teleport:true},1).some(([k,d])=>k==='setLineDash'&&d.length));
  assert.ok(!render({blocked:true},1).some(([k])=>k==='lineTo'));
}

for(const side of ['player','npo']){
  const dash=trace({...stages[1],frame:{...moved,side,actionId:'dash',origin:{x:.59,y:.805,r:.027},actor:{x:.605,y:.687,r:.027}}});
  const [shaft,inner]=dash.segments,tip=dash.polygons[0];
  assert.deepEqual(shaft.slice(0,4),inner.slice(0,4));
  const inset=Math.hypot(tip[0]-shaft[2],tip[1]-shaft[3]);
  const head=Math.hypot(tip[0]-tip[2],tip[1]-tip[3]);
  assert.ok(inset>head*.6&&inset<head*.85,'shaft ends inside the arrowhead');
}

// At the last firing frame the tracer, glow and flame must stay behind the tip.
for(const weapon of ['Bolt rifle','Gauss flayer','Plasma pistol','Flamer']){
  for(const [side,actor,target] of [['player',{x:.2,y:.4},{x:.8,y:.4}],['npo',{x:.8,y:.4},{x:.2,y:.4}]]){
    const {segments,polygons}=trace({...shotStages[2],frame:{...shot,side,actor},shots:[{target,weapon}]},1);
    const arrow=polygons.find(p=>p.at(-1)==='#ff4545');
    const direction=Math.sign(target.x-actor.x);
    const behind=x=>direction*(arrow[0]-x)>0;
    const shaft=segments.find(s=>s.at(-1)==='#ff4545'&&s.length===5);
    assert.ok(behind(shaft[2])&&direction*(shaft[2]-arrow[2])>0,'red shaft ends inside head');
    // Exclude the three-point target brackets and the arrowhead itself.
    for(const shape of [...segments.filter(s=>s.length===5),...polygons]){
      if(shape[0]===arrow[0]&&shape[1]===arrow[1])continue;
      for(let i=0;i<shape.length-1;i+=2)assert.ok(behind(shape[i]),weapon+' stays behind arrow tip');
    }
  }
}
