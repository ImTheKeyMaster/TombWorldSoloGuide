'use strict';
const B=require('../betrayal.js'),a=require('node:assert/strict');
const maps=require('../battlefield-tracking.js').maps;
const team=[{id:'s',name:'Sergeant',wounds:15,apl:3,move:6,baseSize:32}];
const g=B.create(team);
a.equal(B.warriors(g).length,7);
a.equal(g.pool,1);
const map=maps.geometry(13,{x0:0,y0:0,x1:440,y1:600,width:22,height:30},0,[],undefined,undefined,13);
a.equal(map.doors.length,10);
a.equal(map.terrain.length,5);
a.deepEqual(maps.accessFeatures(13).flatMap((d,i)=>d.id.startsWith('breach')?[i]:[]),B.breaches);
const random=Math.random;
try{
  Math.random=()=>0;
  for(let i=1;i<=5;i++){
    a.equal(g.turn,i);
    a.equal(g.hostile,i===5);
    a.equal(new Set(g.deck).size,13);
    if(i===2)a.equal(g.arrivals.length,2);
    if(i>2)a.equal(B.warriors(g).length,10);
    let steps=0;
    while(!['round','score'].includes(g.phase)){
      a(++steps<100);
      switch(g.phase){
        case 'player': B.start(g,B.available(g).at(-1));break;
        case 'warrior': B.start(g,B.warriors(g)[0]);break;
        case 'draw': B.draw(g);break;
        case 'active':
          if(g.active==='A'&&!g.hostile){
            if(g.activations===1){
              B.spend(g,'Reposition',1,6);
              a(!B.available(g).includes(B.boss(g)));
            }else{
              a.equal(g.ap,4);
              B.spend(g,'Reposition',1,6);
              a.equal(g.bossMoves,12);
            }
          }
          B.finish(g);break;
        default:a.fail(g.phase);
      }
    }
    a.equal(g.activations,2);
    if(i<5){B.round(g,false);B.next(g,true);}
  }
  a.equal(g.phase,'score');
  B.score(g,false,false);a.equal(g.result,'defeat');
  B.score(g,true,true);a.equal(g.result,'defeat');
  B.score(g,true,false);a.equal(g.result,'draw');
  g.carrier='p:s';B.score(g,true,true);a.equal(g.result,'victory');
  B.wound(g,B.unit(g,'p:s'),15);a(g.dropped&&!g.carrier);
  const early=B.create(team);
  early.carrier='p:s';
  Math.random=()=>0.99;
  B.round(early,false);
  a(early.hostile);
  for(const [card,ap] of [[10,2],[13,3]]){
    early.deck.push(card);B.draw(early);a.equal(early.ap,ap);B.finish(early);
  }
  early.deck.push(12);B.draw(early);a.equal(early.active,null);
}finally{Math.random=random;}
a.equal(map.objectives.length,1);
a.equal(map.objectives[0].label,'Vault');
a.deepEqual(maps.imagePoint(map,{x0:0,y0:0,x1:440,y1:600},{x:220,y:300}),{x:540,y:465});
