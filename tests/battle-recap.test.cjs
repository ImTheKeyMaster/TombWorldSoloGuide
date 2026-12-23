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
