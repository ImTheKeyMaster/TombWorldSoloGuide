// Dedicated mission state. Faction changes never remap a model's camera ID.
'use strict';
const Betrayal=(()=>{
  const mission={id:'betrayal',number:'13',name:'Betrayal',
    brief:'Escort the Archivist to the vault, then bring the artifact home before it turns on you.',
    objective:'At the end of turning point 5, have a player operative carrying the marker in your territory.'};
  const die=(sides=6)=>1+Math.floor(Math.random()*sides);
  function deck(){
    const cards=Array.from({length:13},(_,i)=>i+1);
    for(let i=12;i>0;i--){
      const j=die(i+1)-1;
      [cards[i],cards[j]]=[cards[j],cards[i]];
    }
    return cards;
  }
  const alive=g=>g.units.filter(u=>u.hp>0);
  const unit=(g,id)=>g.units.find(u=>u.id===id);
  const log=(g,msg)=>g.history.unshift('TP '+g.turn+' · '+msg);
  const side=(g,u)=>u.id==='A'?(g.hostile?'boss':'player'):u.side;
  const fighters=g=>alive(g).filter(u=>u.side==='player');
  const boss=g=>unit(g,'A');
  const access=['West A3','West A4','West A1','South B2','South B3','North A4','East B2','Central B3','South A3','Vault A1'];
  const breaches=[2,3,6,9];
  // Mission image coordinates. Measure each leg separately, including turns.
  const path=[{x:134,y:263},{x:401,y:263},{x:401,y:533},{x:858.5,y:533},{x:858.5,y:465}];
  function route(g,limit,scale={x:30/990,y:22/840},tracked){
    const length=(a,b)=>Math.hypot((a.x-b.x)*scale.x,(a.y-b.y)*scale.y);
    const legs=[0];
    for(let i=1;i<path.length;i++)legs.push(legs[i-1]+length(path[i-1],path[i]));
    const total=legs.at(-1);
    function at(d){
      const i=legs.findIndex((end,i)=>i>0&&end>=d);
      if(i<0)return path.at(-1);
      const a=path[i-1],b=path[i],t=Math.max(0,(d-legs[i-1])/(legs[i]-legs[i-1]));
      return {x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)};
    }
    function locate(p){
      let best={gap:Infinity};
      for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i];
        const d=legs[i-1]+(b.x===a.x?(p.y-a.y)*scale.y*Math.sign(b.y-a.y):(p.x-a.x)*scale.x);
        const offset=Math.min(legs[i],Math.max(legs[i-1],d)),gap=length(p,at(offset));
        if(gap<best.gap)best={offset,gap};
      }
      return best;
    }
    const origin=tracked||g.projected.A||g.pathPoint||path[0],start=locate(origin).offset;
    const gate=[[0,197,263],[1,401,330],[7,602,533],[9,737,533]]
      .map(([id,x,y])=>({id,x,y,offset:locate({x,y}).offset}))
      .find(p=>p.offset>start&&!g.open.includes(p.id));
    const stop=gate?gate.offset-50/50.8-.1:total;
    const max=Math.max(0,Math.min(limit,12-g.bossMoves,stop-start));
    const distance=Math.floor((max+.00001)*100)/100;
    const points=d=>[at(start),...path.filter((p,i)=>legs[i]>start&&legs[i]<start+d),at(start+d)];
    // Allow small camera and base-centering errors, but never spend beyond the limit.
    const measure=p=>{
      const {offset,gap}=locate(p),moved=offset-start;
      if(gap>.65||moved<=.01||moved>distance+.25||offset>stop+.15)return null;
      return Math.min(moved,distance);
    };
    return {points,measure,distance,gate,arrived:total-start<.15,near:gate&&gate.offset-start<=50/50.8+.93};
  }
  function create(team,reaper=false){
    const units=team.map(o=>({id:'p:'+o.id,name:o.name,max:o.wounds,hp:o.wounds,base:Number(o.baseSize),apl:o.apl,move:o.move,save:o.save,side:'player'}));
    units.push({id:'A',name:'Archivist',base:50,hp:35,max:35,save:4,move:6,side:'archivist'});
    for(let n=1;n<=10;n++)units.push({id:'n:'+n,name:'Warrior '+n,base:32,hp:n<=7?9:0,max:9,apl:2,move:5,save:4,side:'warrior'});
    const g={units,reaper,turn:1,hostile:false,phase:'player',cp:2,pool:1,deck:deck(),discard:[],history:[],
      carrier:null,dropped:false,open:[],positions:{},projected:{},active:null,used:[],bossAP:0,bossMoves:0,activations:0};
    log(g,'Seven Warriors deployed. One reinforcement point banked. Player has initiative.');
    return g;
  }
  function available(g){
    const players=fighters(g).filter(u=>!u.spent);
    if(!g.hostile&&boss(g).hp&&g.activations<2&&(!g.activations||!players.length)&&g.bossAP<5)players.push(boss(g));
    return players;
  }
  const warriors=g=>alive(g).filter(u=>u.side==='warrior'&&!u.spent);
  const pending=g=>warriors(g).length||g.hostile&&boss(g).hp&&g.activations<2&&
    (!g.deck.length||g.deck.some(card=>card>=10));
  function next(g,player){
    if(!available(g).length&&!pending(g))g.phase=g.turn===5?'score':'round';
    else g.phase=player&&available(g).length?'player':'draw';
  }
  function start(g,u,ap){
    g.active=u.id;g.phase='active';g.used=[];g.records=[];
    if(u.id==='A')g.activations++;
    else u.spent=true;
    g.ap=ap??(u.id==='A'?5-g.bossAP:Math.max(1,u.apl-(u.stun?1:0)));
    g.startingAp=g.ap;
    u.stun=false;
    log(g,u.name+' activates with '+g.ap+' AP available.');
  }
  function finish(g){
    const player=side(g,unit(g,g.active))==='player';
    g.completedCount=(g.completedCount||0)+1;
    g.active=null;g.ap=0;g.used=[];g.records=[];
    next(g,!player);
  }
  function draw(g){
    if(!g.deck.length){g.deck=deck();g.discard=[];}
    const card=g.deck.pop();
    g.discard.push(card);
    if(card<=9&&warriors(g).length){
      g.phase='warrior';log(g,'Card '+card+' · Activate a ready Warrior.');
    }else if(card>=10&&g.hostile&&boss(g).hp&&g.activations<2){
      log(g,'Card '+card+' · Archivist');
      start(g,boss(g),card<12?2:3);
    }else{
      log(g,'Card '+card+' · No eligible activation. Discarded.');
      next(g,true);
    }
  }
  const modifier=(g,behind)=>Number(behind)+Number([3,4].includes(g.turn+1))+(g.carrier?2:0);
  function round(g,behind){
    const bonus=modifier(g,behind);
    g.completedCount=0;g.turn++;g.deck=deck();g.discard=[];g.activations=0;g.bossAP=0;g.bossMoves=0;
    for(const u of g.units)u.spent=false;
    if(!g.hostile&&boss(g).hp){
      const roll=die();
      g.hostile=g.turn===5||roll+bonus>=7;
      if(g.hostile&&g.carrier==='A'){g.dropPosition=g.positions[g.carrier]||null;g.carrier=null;g.dropped=true;}
      log(g,(g.turn===5?'Automatic betrayal':'Betrayal check '+roll+' + '+bonus)+' · '+(g.hostile?'Hostile to both sides':'Still allied'));
    }
    const points=die(3)+2;
    g.pool+=points;
    g.arrivals=[];
    for(const u of g.units.filter(u=>u.side==='warrior'&&!u.hp)){
      if(g.pool<2)break;
      g.pool-=2;u.hp=u.max;u.stun=false;g.arrivals.push(u.name);
    }
    g.phase='strategy';
    log(g,'Reinforcements +'+points+' points · '+g.arrivals.length+' deployed · '+g.pool+' banked.');
  }
  function wound(g,u,damage){
    u.hp=Math.max(0,Math.min(u.max,u.hp-damage));
    if(!u.hp){
      if(g.carrier===u.id){g.dropPosition=g.positions[g.carrier]||null;g.carrier=null;g.dropped=true;}
      delete g.positions[u.id];delete g.projected[u.id];
    }
  }
  function score(g,home,contested){
    g.phase='end';
    g.result=home&&g.carrier?'victory':home&&!(contested&&boss(g).hp&&g.hostile)?'draw':'defeat';
    log(g,'Battle ended · '+g.result);
  }
  function distance(g,a,b){
    const p=g.positions[a.id],q=g.positions[b.id];
    return p&&q?Math.max(0,Math.hypot(p.x-q.x,p.y-q.y)-p.r-q.r):Infinity;
  }
  function enemies(g,u){
    return alive(g).filter(v=>side(g,u)!==side(g,v)).sort((a,b)=>distance(g,u,a)-distance(g,u,b));
  }
  function advice(g,u){
    const targets=enemies(g,u);
    const clear=targets.filter(t=>!g.blocked?.includes(u.id+'|'+t.id));
    const closest=clear[0]||targets[0],player=targets.find(t=>t.side==='player');
    if(!closest)return 'No enemies remain.';
    const within=(t,n)=>t&&distance(g,u,t)<=n+.01;
    if(side(g,u)==='player')return u.id==='A'?'Follow the orange path toward the vault when moving. No faction bonus.':'Choose an action.';
    if(clear.length&&within(closest,1)&&!g.used.includes('Fight'))return 'Fight '+closest.name+'.';
    if(u.id==='A'){
      const shot=clear.find(t=>t.side==='player');
      if(!g.used.includes('Shoot')&&within(shot,8))return 'Shoot '+shot.name+' if visible.';
      const weak=targets.find(t=>t.hp<10);
      if(weak&&!g.used.includes('Charge')&&within(weak,Math.min(8,9-g.bossMoves)+1))return 'Charge '+weak.name+' if reachable.';
      if(player&&!g.used.includes('Reposition')&&g.bossMoves<9)return 'Reposition toward '+player.name+' in cover, prioritizing the artifact.';
      const other=clear.find(t=>t.side==='warrior');
      if(!g.used.includes('Shoot')&&within(other,8))return 'Shoot '+other.name+' if visible.';
      return 'Dash toward the nearest player and the marker if possible.';
    }
    return clear.length&&!g.used.includes('Shoot')&&(!g.reaper||within(closest,8))?'Shoot '+closest.name+' if visible. Otherwise move to a firing position.':'Seek cover and a firing line toward '+closest.name+'.';
  }
  function spend(g,action,cost=1,inches=0){
    if(g.active==='A'){
      if(!g.hostile)g.bossAP+=cost;
      g.bossMoves+=inches;
    }
    g.used.push(action);g.ap-=cost;
    log(g,unit(g,g.active).name+' · '+action+(inches?' '+Number(inches.toFixed(1))+'″':''));
    if(!g.ap||!unit(g,g.active).hp)finish(g);
  }
  return {mission,route,access,breaches,alive,unit,log,side,fighters,boss,create,available,warriors,start,finish,draw,next,modifier,round,wound,score,distance,enemies,advice,spend,die};
})();
if(typeof module!=='undefined')module.exports=Betrayal;
