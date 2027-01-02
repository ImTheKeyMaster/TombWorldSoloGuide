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

// The same physical threshold remains reachable after board rotation and alignment.
const tracking=require('../battlefield-tracking.js');
for(let rotation=0;rotation<4;rotation++){
  const board={x0:0,y0:0,x1:600,y1:440,width:30,height:22};
  const layout=maps.geometry(13,board,rotation,[],{dx:.01,dy:-.01,sx:.98,sy:.97});
  for(const door of layout.doors){
    const [p,q]=door.access;
    const length=Math.hypot(p.x-q.x,p.y-q.y);
    const near={x:door.x+22*(p.y-q.y)/length,y:door.y-22*(p.x-q.x)/length};
    a.equal(tracking.inferTerrainFeature(board,near,32,layout.doors,door.kind)?.id,door.id);
    a.equal(tracking.featureInReach(board,{x:door.x+100,y:door.y+100},32,door),false);
  }
  const wave=[{key:'n:9',side:'npo',base:32},{key:'n:10',side:'npo',base:32}];
  const targets=maps.placementTargets(13,board,layout,wave,{},wave.map(u=>u.key));
  a.equal(Object.keys(targets).length,2);
  for(const p of Object.values(targets)){
    const {x,y}=maps.imagePoint(layout,board,p);
    a(x>535&&(x<737||y<330||y>600));
  }
}

// Route distances are along the marked path, never a shortcut across a corner.
const escort=B.create(team);
B.start(escort,B.boss(escort));
const first=B.route(escort,6);
a.equal(first.gate.id,0);
a(first.near&&first.distance>0&&first.distance<1);
a.equal(first.measure({x:230,y:263}),null);
escort.open=[0];
escort.projected.A={x:330,y:263};
const turn=B.route(escort,6);
a.equal(turn.gate.id,1);
a.deepEqual(turn.points(turn.distance)[1],{x:401,y:263});
a(turn.distance>2.7&&turn.distance<3);
a.equal(turn.measure({x:330,y:400}),null);
a.equal(turn.measure({x:320,y:263}),null);
a.equal(turn.measure({x:401,y:350}),null);
a(Math.abs(turn.measure(turn.points(turn.distance).at(-1))-turn.distance)<.001);
escort.open.push(1);
a.equal(B.route(escort,6).gate.id,7);
escort.open.push(7);
a.equal(B.route(escort,6).gate.id,9);
escort.open.push(9);
escort.bossMoves=11;
a.equal(B.route(escort,6).distance,1);
escort.projected.A={x:858.5,y:465};
a(B.route(escort,6).arrived);

// A hostile Archivist sees both forces. The artifact can be in the vault,
// on the ground or moving with its carrier, irrespective of the orange path.
const input={
  board:{x0:0,y0:0,x1:600,y1:440,width:30,height:22},mapped:true,ignoreOrders:true,
  models:[{key:'A',side:'npo',base:50,ap:2,move:6,focus:'archivist',ready:true,wounds:35,range:8,canShoot:true},
    {key:'p:s',side:'player',base:32,wounds:14},{key:'n:1',side:'player',base:32,wounds:9}],
  positions:{A:{x:300,y:220},'p:s':{x:60,y:220},'n:1':{x:300,y:50}},
  objectives:[{x:540,y:220}],actorKey:'A',actionOrder:()=>['Reposition']
};
a(tracking.plan(input).destination.x>300);
input.models[0].dropPosition={x:15,y:19.5};
a(tracking.plan(input).destination.y>220);
input.models[1].artifact=true;
a(tracking.plan(input).destination.x<300);
input.actionOrder=()=>['Fight','Shoot','Shoot Warriors'];
a.equal(tracking.plan(input).target,'n:1');
input.positions['p:s'].x=180;
a.equal(tracking.plan(input).target,'p:s');

// A more vulnerable target is not necessarily the closest legal shot.
input.models[0].focus='shoot';
input.positions['n:1']={x:300,y:140};
input.models[2].wounds=20;
a.equal(tracking.plan(input).closestValidTarget,false);
input.walls=[[{x:270,y:180},{x:330,y:180}]];
a.equal(tracking.plan(input).closestValidTarget,true);
