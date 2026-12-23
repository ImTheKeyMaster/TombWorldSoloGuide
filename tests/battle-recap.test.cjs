const assert=require('node:assert/strict');
const {timeline,sortFrames,ACTION_SECONDS}=require('../battle-recap');
const setup={actionId:'setup',key:'initial',order:0};
const actions=Array.from({length:180},(_,i)=>({actionId:i%2?'shoot':'move',key:'action-'+i,order:i+1}));
const long=timeline([setup,...actions],24,19);
assert.equal(long.slides.length,181);
assert.ok(long.slides.slice(1).every(s=>s.duration===ACTION_SECONDS),'every AP action gets two seconds');
assert.equal(long.endStart,362);
assert.equal(long.total,381.5);
assert.equal(long.slides[0].frame,setup);
assert.equal(long.slides[180].frame,actions[179]);
const short=timeline([setup,actions[0]],24,19);
assert.equal(short.endStart,24,'never truncate intro narration');
assert.equal(short.slides[1].duration,2);
assert.equal(short.total,43.5);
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
assert.equal(exact.endStart,4.25);
assert.equal(exact.total,7.25);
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
assert.deepEqual(timeline([prior,casualty],.5,.5).slides.slice(1).map(s=>[s.phase,s.photo||s.frame.photo,s.duration]),[['activation','alive.jpg',.75],['combat','alive.jpg',2],['incapacitated','alive.jpg',.75],['aftermath','removed.jpg',.75]]);
assert.equal(timeline([prior,{...casualty,casualties:[],summary:'11 damage'}],.5,.5).slides.length,3);
assert.equal(timeline([prior,{...casualty,status:'unaligned'}],.5,.5).slides.at(-1).phase,'incapacitated');

// Test the actual drawing instructions, including ring positions/colours.
function trace(slide){
  const rings=[],segments=[],labels=[];let arc=null,segment=null;
  const ctx=new Proxy({canvas:{width:1200,height:800},beginPath(){arc=null;segment=null;},arc(x,y,r){arc=[x,y,r];},moveTo(x,y){segment=[x,y];},lineTo(x,y){segment?.push(x,y);},stroke(){if(arc)rings.push([...arc,this.strokeStyle]);if(segment)segments.push([...segment,this.strokeStyle]);},measureText(t){return {width:t.length*10};},fillText(t){labels.push(t);}},{
    get(obj,k){return k in obj?obj[k]:()=>{};}
  });
  paint(ctx,slide,{width:600,height:440},{missionName:'Test'});
  return {rings:rings.filter(r=>r[3]!=='#101512'),segments,labels};
}
const stages=timeline([prior,{...moved,side:'player'}],.5,.5).slides.slice(1);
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
