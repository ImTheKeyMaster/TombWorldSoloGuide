'use strict';
const c=require('../battlefield-tracking.js'),a=require('node:assert/strict');
const board={x0:0,y0:0,x1:300,y1:300,width:30,height:30},models=[{key:'n:a',side:'npo',ready:true,base:32,move:6,ap:2,canShoot:true,range:12,focus:'shoot',wounds:9},{key:'p:b',side:'player',ready:true,base:32,order:'Engage',wounds:5}];
const positions={'n:a':{x:100,y:100},'p:b':{x:150,y:100}};
const args={board,positions,models,mapped:true,actionOrder:()=>['Shoot','Reposition']};
a.equal(c.segmentDistance({x:1,y:1},{x:0,y:0},{x:2,y:0}),1);
a.equal(c.plan(args).id,'shoot');
a.equal(c.plan({...args,positions:{...positions,'p:b':{x:119,y:100}},actionOrder:()=>['Fight','Shoot']}).id,'fight');
a.equal(c.plan({...args,mapped:false}),null);
a.equal(c.plan({...args,walls:[[{x:125,y:0},{x:125,y:300}]],actionOrder:()=>['Shoot']}),null);
a.equal(c.plan({...args,models:[models[0],{...models[1],order:'Conceal'}]}),null);
a.equal(c.plan({...args,actionOrder:()=>['Overcharge','Shoot']}),null);
a.equal(c.plan({...args,positions:{'n:a':positions['n:a']}}),null);
a.equal(c.plan({...args,models:[{...models[0],base:null},models[1]]}),null);
const w=100,h=100,old=new Uint8ClampedArray(w*h*4),next=new Uint8ClampedArray(w*h*4);
function paint(data,cx,cy){for(let y=-7;y<=7;y++)for(let x=-7;x<=7;x++){const i=((cy+y)*w+cx+x)*4;data[i]=100+x*9;data[i+1]=100+y*8;data[i+2]=190;data[i+3]=255;}}
paint(old,25,25);paint(next,51,40);
const prior={x:25,y:25,r:7,template:c.patch(old,w,h,{x:25,y:25},7)};
const res=c.track({'n:a':prior},next,w,h,{x0:0,y0:0,x1:99,y1:99},[models[0]],new Set(['n:a']));
a(res['n:a']&&c.dist(res['n:a'],{x:51,y:40})<4);
a.equal(c.track({'n:a':prior},new Uint8ClampedArray(w*h*4),w,h,{x0:0,y0:0,x1:99,y1:99},[models[0]],new Set(['n:a']))['n:a'],null);
a.equal(c.plan({...args,positions:{...positions,'p:b':{x:123,y:100}},actionOrder:()=>['Fight','Shoot']}),null);
console.log('Tracking and tactical geometry checks passed.');

// A denser identity template resolves detail between the old sample points,
// including a rotated miniature with a small metallic-red weapon pattern.
{
  const w=150,h=120,r=12,origin={x:24,y:24},actual={x:75,y:54},decoy={x:108,y:87};
  const previous=new Uint8ClampedArray(w*h*4).fill(40),current=previous.slice();
  function draw(data,center,correct,turned=false){
    for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){
      const xx=turned?y:x,yy=turned?-x:y;
      if(Math.hypot(xx,yy)>r)continue;
      let rgb=[85+(xx+12)*4,70+(yy+12)*3,85];
      // The two miniatures agree at every old 7×7 sample but differ at the
      // interleaved samples that resolve the weapon's fine color detail.
      if((xx%4!==0||yy%4!==0)&&xx>0&&yy>-7&&yy<7)rgb=correct?[220,39,58]:[55,173,150];
      data.set([...rgb,255],((center.y+y)*w+center.x+x)*4);
    }
  }
  draw(previous,origin,true);draw(current,actual,true,true);draw(current,decoy,false,true);
  const prior={...origin,r,template:c.patch(previous,w,h,origin,r)};
  a.equal(prior.template.length/3,169);
  const coarse=c.patch(previous,w,h,origin,r,0,7);
  a.equal(c.matchScore(coarse,c.patch(current,w,h,actual,r,Math.PI/2,7)),0);
  a.equal(c.matchScore(coarse,c.patch(current,w,h,decoy,r,Math.PI/2,7)),0);
  a.equal(c.matchScore(prior.template,coarse),Infinity,'different template sizes cannot be matched');
  const scan=()=>c.track({a:prior},current,w,h,{x0:0,y0:0,x1:w,y1:h},[{key:'a'}],new Set(['a']),previous).a;
  const found=scan();a(found&&c.dist(found,actual)<=1,'dense verification distinguishes the correct rotated miniature');
  a.equal(found.template.length/3,169);
  draw(current,decoy,true,true);
  a.equal(scan(),null,'two truly indistinguishable models still require confirmation');
}
console.log('Dense 13×13 miniature identity and ambiguity regressions passed.');

// Actual high-resolution pixels, not an interpolated or denser sample of the
// same raster, distinguish two miniatures that look identical after downsampling.
{
  const w=150,h=120,r=12,hw=w*2,hh=h*2,origin={x:24,y:24},actual={x:75,y:54},decoy={x:108,y:87};
  const prior=new Uint8ClampedArray(w*h*4).fill(40),current=prior.slice(),hiPrior=new Uint8ClampedArray(hw*hh*4).fill(40),hiCurrent=hiPrior.slice();
  function draw(lo,hi,center,correct){
    for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){
      if(Math.hypot(x,y)>r)continue;
      const weapon=x>0&&y>-8&&y<8,rgb=weapon?[135,100,100]:[100+(x+12)*3,85+(y+12)*3,95];
      lo.set([...rgb,255],((center.y+y)*w+center.x+x)*4);
      for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
        // Same exact average RGB in each 2×2 pixel block, different fine detail.
        const sub=weapon?((dx===dy)===correct?[235,30,45]:[35,170,155]):rgb;
        hi.set([...sub,255],((2*(center.y+y)+dy)*hw+2*(center.x+x)+dx)*4);
      }
    }
  }
  draw(prior,hiPrior,origin,true);draw(current,hiCurrent,actual,true);draw(current,hiCurrent,decoy,false);
  const old={a:{...origin,r,template:c.patch(prior,w,h,origin,r)}},board={x0:0,y0:0,x1:w,y1:h};
  const detail={previous:{width:hw,height:hh,data:hiPrior},current:{width:hw,height:hh,data:hiCurrent}};
  const scan=d=>c.track(old,current,w,h,board,[{key:'a'}],new Set(['a']),prior,()=>false,null,null,d).a;
  a.equal(scan(null),null,'downsampled photograph cannot distinguish these two candidates');
  a.equal(scan({current:detail.current}),null,'without prior native pixels retain safe low-resolution behavior');
  const found=scan(detail);a(found&&c.dist(found,actual)<=1,'native detail identifies the correct miniature in logical coordinates');
  draw(current,hiCurrent,decoy,true);
  a.equal(scan(detail),null,'identical native evidence still requires player review');
}
console.log('Native-resolution miniature identity and safe fallback checks passed.');

// A completed movement already identifies the actor. Even with no detectable
// circular rim or useful appearance template, a unique base-sized pixel
// change can suggest the destination for the existing move review.
{
  const w=160,h=120,r=10,origin={x:32,y:32},destination={x:105,y:74},extra={x:125,y:28};
  const board={x0:0,y0:0,x1:w,y1:h},roster=[{key:'a'},{key:'b'}],stationary={x:60,y:90,r};
  const blank=new Uint8ClampedArray(w*h*4).fill(100);
  function draw(data,p,colour,scale=1){
    const W=w*scale;
    // Square, red, low-contrast patch with no circular base rim. The base is
    // camouflaged against the board; the painted model occupies its middle.
    for(let y=-7*scale;y<7*scale;y++)for(let x=-7*scale;x<7*scale;x++){
      const rgb=typeof colour==='function'?colour(x,y):colour;
      data.set([...rgb,255],((p.y*scale+y)*W+p.x*scale+x)*4);
    }
  }
  const previous=blank.slice(),current=blank.slice();
  draw(previous,origin,[150,78,78]);draw(current,destination,[80,150,78]);
  const old={a:{...origin,r,template:c.patch(previous,w,h,origin,r)},b:{...stationary,template:c.patch(previous,w,h,stationary,r)}};
  const scan=(before,after,detail=null,blocked=()=>false)=>c.track(old,after,w,h,board,roster,new Set(['a']),before,blocked,'a',null,detail);
  a.equal(c.snapping.snap(current,w,h,destination,r),null,'rim fitting cannot identify this patch');
  a(c.matchScore(old.a.template,c.patch(current,w,h,destination,r))>9,'old appearance does not match');
  const found=scan(previous,current);a(found.a&&c.dist(found.a,destination)<=2,JSON.stringify(found.a));
  a.deepEqual(found.b,old.b,'other confirmed identities are left alone');
  a.equal(scan(previous,blank).a,null,'disappearance alone is not movement');
  a.equal(scan(previous,current,null,()=>true).a,null,'blocking terrain cannot be a destination');
  const two=current.slice();draw(two,extra,[80,150,78]);a.equal(scan(previous,two).a,null,'two distinct change regions are ambiguous');
  const shadow=current.slice();for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(x>76&&y<40)shadow.fill(180,(y*w+x)*4,(y*w+x)*4+3);
  a(scan(previous,shadow).a&&c.dist(scan(previous,shadow).a,destination)<=2,'large diffuse change is not a base-sized destination');
  // Detail is visible in the real source but averaged away at logical scale.
  const scale=2,highBlank=new Uint8ClampedArray(w*h*4*scale*scale).fill(100),highBefore=highBlank.slice(),highAfter=highBlank.slice();
  const pattern=(x,y)=>(x+y)%2===0?[174,40,86]:[26,160,114];
  draw(highBefore,origin,pattern,scale);draw(highAfter,destination,pattern,scale);
  const native={previous:{width:w*scale,height:h*scale,data:highBefore},current:{width:w*scale,height:h*scale,data:highAfter}};
  a.equal(scan(blank,blank).a,null,'no apparent movement in the reduced image');
  const high=scan(blank,blank,native);a(high.a&&c.dist(high.a,destination)<=2,JSON.stringify(high.a));
  const weakPattern=(x,y)=>(x+y)%2===0?[111,91,100]:[89,109,100];
  const weakBefore=highBlank.slice(),weakAfter=highBlank.slice();
  draw(weakBefore,origin,weakPattern,scale);draw(weakAfter,destination,weakPattern,scale);
  const weakNative={previous:{...native.previous,data:weakBefore},current:{...native.current,data:weakAfter}};
  const weakHigh=scan(blank,blank,weakNative);a(weakHigh.a&&c.dist(weakHigh.a,destination)<=3,'recover faint changes in genuine camera pixels');
  const highTwo=highAfter.slice();draw(highTwo,extra,pattern,scale);
  a.equal(scan(blank,blank,{...native,current:{...native.current,data:highTwo}}).a,null,'ambiguous native change still requires correction');
}
console.log('Movement from pixel changes without identifiable rims, genuine native pixels, and ambiguity passed.');

// Stress the single-mover path: below-base-width translations, diagonal moves,
// interrupted colour patches, weak contrast, and camera exposure changes.
// The previous tracker missed or mislocated many of these clear differences.
{
  const w=180,h=130,r=12,origin={x:55,y:65},bounds={x0:0,y0:0,x1:w,y1:h},roster=[{key:'a'}];
  function fixture(p,kind,turned=false,exposure=0,extra=null,dx=0,dy=0,noise=0){
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const X=x-dx,Y=y-dy,v=80+Math.floor(X/22)*14+Math.floor(Y/26)*10+(X%7+7)%7+(Y%3+3)%3;
      let rgb=[v+10,v,v-7];
      for(const center of [p,extra]){
        if(!center)continue;
        const xx=X-center.x,yy=Y-center.y,inside=Math.max(Math.abs(xx),Math.abs(yy))<8;
        const paint=turned?[v-20,v+55,v-25]:[v+55,v-20,v-25];
        if(kind==='square'&&inside)rgb=paint;
        if(kind==='weak'&&inside)rgb=turned?[v-9,v+19,v-9]:[v+19,v-9,v-9];
        if(kind==='fragment'&&Math.abs(xx)<9&&Math.abs(yy)<8&&((Math.abs(xx)>=4&&Math.abs(yy)>=3)||Math.abs(xx)<2))rgb=paint;
        if(kind==='rim'&&Math.hypot(xx,yy)<=r)rgb=Math.hypot(xx,yy)>r-2?[v-60,v-60,v-60]:paint;
      }
      const n=noise*((x*31+y*17)%7-3)/3;
      data.set([...rgb.map(v=>Math.round(v*(1+exposure)+exposure*20+n)),255],(y*w+x)*4);
    }
    return data;
  }
  let detected=0,precise=0;
  for(const kind of ['square','weak','fragment','rim']){
    const before=fixture(origin,kind),old={a:{...origin,r,template:c.patch(before,w,h,origin,r)}};
    const scan=after=>c.track(old,after,w,h,bounds,roster,new Set(['a']),before,()=>false,'a').a;
    for(const exposure of [0,.08,-.08])for(const [dx,dy] of [[3,3],[5,-6],[9,8],[15,-10],[21,5],[30,25],[70,25]]){
      const expected={x:origin.x+dx,y:origin.y+dy},found=scan(fixture(expected,kind,true,exposure));
      a(found&&c.dist(found,expected)<=r*.5+.01,JSON.stringify({kind,exposure,dx,dy,found:found&&[found.x,found.y]}));
      detected++;if(c.dist(found,expected)<=4)precise++;
    }
    a.equal(scan(before),null,'unchanged board');
    a.equal(scan(fixture(origin,kind,false,.08)),null,'exposure-only change');
    a.equal(scan(fixture(null,kind,true)),null,'disappearance without an arrival');
    a.equal(scan(fixture(origin,kind,true)),null,'in-place appearance change');
    a.equal(scan(fixture({x:105,y:45},kind,true,0,{x:145,y:88})),null,'multiple candidates require review');
    if(kind==='rim')for(const [dx,dy,n,exposure] of [[1,0,0,0],[1,1,0,0],[0,0,5,0],[0,0,5,.12],[1,0,3,.10]]){
      a.equal(scan(fixture(origin,kind,false,exposure,null,dx,dy,n)),null,'board-wide jitter/noise is not a miniature move');
    }
  }
  a.equal(detected,84);a(precise>=82);
  console.log(`Movement stress matrix: ${detected}/84 located, ${precise}/84 within four logical pixels; ambiguity, noise and exposure negatives passed.`);
}

const cal=c.calibration,rect=cal.fit(400,600);
a(Math.abs(rect.w/rect.h-22/30)<1e-10);
const resized=cal.drag(rect,'se',-50,-80,400,600);
a(resized.w<rect.w&&Math.abs(resized.w/resized.h-22/30)<1e-10);
const moved=cal.drag(resized,'move',-1000,1000,400,600);
a.equal(moved.x,0);a(Math.abs(moved.y+moved.h-600)<1e-8);
for(const handle of ['nw','ne','sw','se']){const r=cal.drag(rect,handle,10000,-10000,400,600);a(r.x>=-1e-8&&r.y>=-1e-8&&r.x+r.w<=400+1e-8&&r.y+r.h<=600+1e-8);a(Math.abs(r.w/r.h-22/30)<1e-10);}
const W=240,H=320,d=new Uint8ClampedArray(W*H*4);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){const val=x>25+y*.025&&x<216-y*.018&&y>30+x*.025&&y<294-x*.025?40:190,i=(y*W+x)*4;d[i]=d[i+1]=d[i+2]=val;d[i+3]=255;}
const q=cal.detect(d,W,H);a(q&&Math.abs(q[0].x-26)<8);a(Math.abs(cal.project(q,1,1).x-q[2].x)<1e-8);
a.equal(cal.detect(new Uint8ClampedArray(W*H*4),W,H),null);
const warped=cal.warp(d,W,H,q,120,160,10);a.equal(warped.length,120*160*4);a(warped[(80*120+60)*4]<60);
console.log('Board calibration checks passed.');

const mb={x0:0,y0:0,x1:440,y1:600,width:22,height:30};
for(let i=1;i<=6;i++){const g=c.maps.geometry(i,mb);a(g.walls.length&&g.doors.length&&g.terrain.length);}
const closed=c.maps.geometry(1,mb),opened=c.maps.geometry(1,mb,0,[0]);a(opened.walls.length>closed.walls.length);a(opened.doors[0].open);a.notDeepEqual(c.maps.geometry(1,mb,1).walls,closed.walls);
a.equal(c.maps.geometry(99,mb),null);
const img=new Uint8ClampedArray(100*100*4);for(let y=0;y<100;y++)for(let x=0;x<100;x++){const v=Math.hypot(x-50,y-50)<=9?180:40;img.fill(v,(y*100+x)*4,(y*100+x)*4+3);}
a(Math.abs(c.snapping.snap(img,100,100,{x:55,y:52},9).x-50)<=2);a.equal(c.snapping.snap(img,100,100,{x:15,y:15},9),null);a.equal(c.snapping.snap(img,100,100,{x:55,y:52},9,()=>true),null);
console.log('Mission layouts and miniature snapping checks passed.');

// A dim base, protruding weapon, gradient floor and nearby wall must not displace the selected base.
const ww=120,hh=120,photo=new Uint8ClampedArray(ww*hh*4);
for(let y=0;y<hh;y++)for(let x=0;x<ww;x++){let v=70+Math.round(x/10);const rr=Math.hypot(x-55,y-60);if(rr<=12)v=rr>9?112:48;if(x>=55&&x<=77&&Math.abs(y-57)<=2)v=175;if(x>=90&&x<=97)v=180;photo.fill(v,(y*ww+x)*4,(y*ww+x)*4+3);}
const picked=c.snapping.snap(photo,ww,hh,{x:60,y:62},12);a(picked&&Math.hypot(picked.x-55,picked.y-60)<=4);a.equal(c.snapping.snap(photo,ww,hh,{x:25,y:85},12),null);a.equal(c.snapping.snap(photo,ww,hh,{x:93,y:60},12),null);a.equal(c.snapping.snap(photo,ww,hh,{x:55,y:60},12,()=>true),null);
console.log('Partial rim, wall, weapon and empty floor selection regressions passed.');

const reasons=[];
a.equal(c.plan({...args,models:[{...models[0],base:null},models[1]],diagnostics:reasons}),null);
a.equal(reasons[0].code,'base');
const second={...models[0],key:'n:c',name:'Warrior 2',wounds:9};
const all={...args,models:[{...models[0],name:'Support'},second,models[1]],positions:{...positions,'n:c':{x:100,y:140}},actionOrder:m=>m.key==='n:a'?['Overcharge','Shoot']:['Shoot','Reposition']};
a.equal(c.plan(all).actor,'n:c');
const route=c.plan({...args,models:[{...models[0],move:3,canShoot:false,focus:'fight'},models[1]],positions:{...positions,'p:b':{x:220,y:100}},actionOrder:()=>['Fight','Charge','Reposition','Dash']});
a(route&&route.id==='reposition');a.equal(route.skipped[0].action,'Charge');
const blockedReasons=[];a.equal(c.plan({...args,actionOrder:()=>['Overcharge'],diagnostics:blockedReasons}),null);a.equal(blockedReasons[0].code,'special');
console.log('Multi-candidate and diagnostic regressions passed.');
// The active Warrior already shot and has no useful move: pass the remaining AP,
// rather than asking the player to choose. An actual movement opportunity still wins.
const afterShoot={...args,models:[{...models[0],ap:1},models[1]],actorKey:'n:a',actionOrder:()=>['Reposition','Dash']};
function assessment(input){const diagnostics=[];const plan=c.plan({...input,diagnostics});return {plan,diagnostics,pass:plan?null:c.passAssessment(diagnostics,input.actorKey)};}
const stopped=assessment(afterShoot);
a.equal(stopped.plan,null);a.equal(stopped.pass.code,'exhausted');a.equal(stopped.pass.actor,'n:a');
a.equal(assessment({...afterShoot,positions:{...positions,'p:b':{x:270,y:100}},models:[{...models[0],range:8,ap:1},models[1]]}).plan.id,'reposition');
a.equal(assessment({...afterShoot,actionOrder:()=>[]}).pass.code,'actions');
for(const incomplete of [
  {mapped:false},{positions:{'n:a':positions['n:a']}},{actionOrder:()=>null},{actionOrder:()=>['Overcharge']},
  {positions:{...positions,'p:b':{x:123,y:100}}},{walls:[[{x:100,y:0},{x:100,y:300}]]},
  {actionOrder:()=>['Shoot'],models:[{...models[0],range:4,ap:1},models[1]],positions:{...positions,'p:b':{x:152.6,y:100}}}
]){
  const outcome=assessment({...afterShoot,...incomplete});a.equal(outcome.pass,null,JSON.stringify(outcome.diagnostics));
}
// Before choosing an NPO, pass only when every ready candidate is conclusive.
a.equal(c.passAssessment([{actor:'n:a',code:'exhausted'},{actor:'n:c',code:'actions'}]).actor,'n:a');
a.equal(c.passAssessment([{actor:'n:a',code:'exhausted'},{actor:'n:c',code:'special'}]),null);
a.equal(c.passAssessment([{actor:'n:a',code:'special'}],'n:a'),null);
console.log('Automatic pass, legal movement and uncertain-assessment regressions passed.');


// A localized hatchway change must invalidate terrain even if the overall board matches.
const bw=120,bh=120,priorBoard=new Uint8ClampedArray(bw*bh*4).fill(40),nextBoard=priorBoard.slice();
a.deepEqual(c.compareBoard(priorBoard,nextBoard,bw,bh,{},[{x:60,y:60}]),{aligned:true,terrainStable:true});
for(let y=50;y<=70;y++)for(let x=50;x<=70;x++)nextBoard.fill(200,(y*bw+x)*4,(y*bw+x)*4+3);
a.deepEqual(c.compareBoard(priorBoard,nextBoard,bw,bh,{},[{x:60,y:60}]),{aligned:true,terrainStable:false});
a.equal(c.compareBoard(priorBoard,new Uint8ClampedArray(bw*bh*4).fill(200),bw,bh).aligned,false);
console.log('Repeat scan and hatchway change checks passed.');

// A Marksman must not blindly move toward an enemy behind a solid wall.
const marksman={...models[0],move:5,focus:'shoot',operatesHatches:true,name:'Warrior'},enemy={...models[1],name:'Gunner'};
const tactical={...args,models:[marksman,enemy],positions:{'n:a':{x:200,y:100},'p:b':{x:100,y:100}},actionOrder:()=>['Shoot','Reposition']};
const solid=[[{x:150,y:0},{x:150,y:300}]];
a.equal(c.plan({...tactical,walls:solid}),null);
const detour=c.plan({...tactical,walls:[[{x:150,y:0},{x:150,y:225}]]});
a(detour&&detour.id==='reposition'&&detour.destination.y>120&&detour.distance<=5&&detour.intent.includes('firing position'));
const around=c.plan({...tactical,models:[{...marksman,move:9,range:20},enemy],positions:{'n:a':{x:180,y:120},'p:b':{x:100,y:120}},walls:[[{x:150,y:0},{x:150,y:145}]]});
a(around&&around.path.length>=2&&around.distance<=9);
const door={x:150,y:160,id:1,open:false};
const hatch=c.plan({...tactical,walls:solid,doors:[door],futureWalls:[[{x:150,y:0},{x:150,y:149.5}],[{x:150,y:170.5},{x:150,y:300}]]});
a(hatch&&hatch.hatchway&&hatch.destination.x>150&&hatch.distance<=5);
for(let i=1;i<hatch.path.length;i++)a(c.segmentGap(hatch.path[i-1],hatch.path[i],...solid[0])>6);
console.log('Tactical intent, obstacle detour and closed hatchway regressions passed.');

// Mission alignment drag changes only the fitted terrain; opposite corner stays anchored.
for(let rotation=0;rotation<4;rotation++)for(let mission=1;mission<=6;mission++){
  const bounds=c.maps.fitBounds(mission,mb,rotation),initial={sx:1,sy:1,dx:0,dy:0},rect=c.maps.fitRect(mb,bounds,initial);
  const moved=c.maps.dragFit(mb,bounds,initial,'move',22,-30);
  a(Math.abs(moved.dx-.05)<1e-9&&Math.abs(moved.dy+.05)<1e-9);a.equal(moved.sx,1);a.equal(moved.sy,1);
  for(const corner of ['nw','ne','se','sw']){
    const fit=c.maps.dragFit(mb,bounds,initial,corner,12,20),after=c.maps.fitRect(mb,bounds,fit);
    a(Math.abs((corner.includes('w')?after.x+after.w-rect.x-rect.w:after.x-rect.x))<1e-8);
    a(Math.abs((corner.includes('n')?after.y+after.h-rect.y-rect.h:after.y-rect.y))<1e-8);
    const limited=c.maps.dragFit(mb,bounds,initial,corner,10000,-10000);
    a(limited.sx>=.65&&limited.sx<=1.65&&limited.sy>=.65&&limited.sy<=1.65&&Math.abs(limited.dx)<=.25&&Math.abs(limited.dy)<=.25);
  }
  const before=c.maps.geometry(mission,mb,rotation,[0]),after=c.maps.geometry(mission,mb,rotation,[0],moved);
  a(after.doors[0].open);a(Math.abs(after.doors[0].x-before.doors[0].x-22)<1e-8);
}
console.log('Mission overlay handle movement, independent scaling and hatchway preservation passed.');

// Individual terrain edits live in mission coordinates, survive global
// alignment/rotation, and change the same geometry the tactical engine uses.
const landscape={x0:0,y0:0,x1:600,y1:440,width:30,height:22},identityFit={sx:1,sy:1,dx:0,dy:0};
const beforeTerrain=c.maps.geometry(1,landscape,0,[],identityFit);
const floating=beforeTerrain.wallPieces.find(p=>p.floating);
a(floating&&floating.id===8);
const editWall=c.maps.dragPiece(landscape,beforeTerrain,{},'walls',floating.group,50,-25);
const movedWall=c.maps.geometry(1,landscape,0,[],identityFit,editWall);
for(const p of movedWall.wallPieces){
  const old=beforeTerrain.wallPieces[p.id];
  a(Math.abs(p.a.x-old.a.x-(p.floating?50:0))<1e-7);
  a(Math.abs(p.a.y-old.a.y-(p.floating?-25:0))<1e-7);
}
a.deepEqual(c.maps.dragPiece(landscape,beforeTerrain,{},'walls',0,20,20),{});
const movedScatter=c.maps.dragPiece(landscape,movedWall,editWall,'terrain',0,30,20);
const afterTerrain=c.maps.geometry(1,landscape,0,[0],identityFit,movedScatter);
a(afterTerrain.doors[0].open);
a(Math.abs(afterTerrain.terrain[0].x-beforeTerrain.terrain[0].x-30)<1e-7);
a(Math.abs(afterTerrain.terrain[0].y-beforeTerrain.terrain[0].y-20)<1e-7);
a.deepEqual(afterTerrain.wallPieces,movedWall.wallPieces);
const rotatedOriginal=c.maps.geometry(1,landscape,1),rotatedEdited=c.maps.geometry(1,landscape,1,[],identityFit,movedScatter);
a(Math.abs(rotatedEdited.wallPieces[8].a.x-rotatedOriginal.wallPieces[8].a.x-25*600/440)<1e-7);
a(Math.abs(rotatedEdited.wallPieces[8].a.y-rotatedOriginal.wallPieces[8].a.y-50*440/600)<1e-7);
const globallyMoved=c.maps.geometry(1,landscape,0,[],{...identityFit,dx:.05,dy:.04},movedScatter);
a(Math.abs(globallyMoved.terrain[0].x-afterTerrain.terrain[0].x-30)<1e-7);
a(Math.abs(globallyMoved.wallPieces[8].a.y-afterTerrain.wallPieces[8].a.y-17.6)<1e-7);
const lShape=c.maps.geometry(5,landscape),group=lShape.wallPieces.filter(p=>p.floating);
a.equal(group.length,2);a.equal(group[0].group,group[1].group);
const draggedL=c.maps.geometry(5,landscape,0,[],identityFit,c.maps.dragPiece(landscape,lShape,{},'walls',group[0].group,10,10));
for(const p of group)a(Math.abs(draggedL.wallPieces[p.id].a.x-p.a.x-10)<1e-7);
const sarcophagus=c.maps.geometry(4,landscape),linked=sarcophagus.terrain.find(p=>Math.hypot(p.x-sarcophagus.objectives[0].x,p.y-sarcophagus.objectives[0].y)<1);
const movedSarcophagus=c.maps.geometry(4,landscape,0,[],identityFit,c.maps.dragPiece(landscape,sarcophagus,{},'terrain',linked.id,20,15));
a(Math.abs(movedSarcophagus.objectives[0].x-sarcophagus.objectives[0].x-20)<1e-7);
a(Math.abs(movedSarcophagus.objectives[0].y-sarcophagus.objectives[0].y-15)<1e-7);
// A shifted floating wall really changes line of sight, not only its overlay.
const wallA=floating.a,wallB=floating.b,middle={x:(wallA.x+wallB.x)/2,y:(wallA.y+wallB.y)/2};
const shotPositions={'n:a':{x:middle.x,y:middle.y-30,r:10},'p:b':{x:middle.x,y:middle.y+30,r:10}};
const shotModels=[{key:'n:a',side:'npo',ready:true,ap:2,base:32,canShoot:true,range:12,wounds:9},{key:'p:b',side:'player',base:32,order:'Engage',wounds:5}];
const shot={board:landscape,positions:shotPositions,models:shotModels,mapped:true,actionOrder:()=>['Shoot']};
a.equal(c.plan({...shot,walls:beforeTerrain.walls}),null);
const cleared=c.maps.geometry(1,landscape,0,[],identityFit,c.maps.dragPiece(landscape,beforeTerrain,{},'walls',floating.group,0,-75));
a.equal(c.plan({...shot,walls:cleared.walls})?.id,'shoot');
// A 39% vertical stretch plus a moved float must align using fixed walls.
// Render a camera-like raster with thick wall edges and a separate glare patch.
const trueFit={sx:.865,sy:1.39,dx:0,dy:.004};
const expected=c.maps.geometry(1,landscape,1,[],trueFit),movedFloat=expected.wallPieces.find(p=>p.floating);
const real=c.maps.geometry(1,landscape,1,[],trueFit,c.maps.dragPiece(landscape,expected,{},'walls',movedFloat.group,-90,0));
const raster=new Uint8ClampedArray(600*440*4).fill(55);
for(let y=0;y<440;y++)for(let x=0;x<600;x++){
 const pixel={x,y},wall=real.wallPieces.some(p=>c.segmentDistance(pixel,p.a,p.b)<=5);
 const scatter=real.terrain.some(p=>Math.hypot(x-p.x,y-p.y)<=p.r*.6);
 const v=wall?190:scatter?120:55;
 raster.fill(v,(y*600+x)*4,(y*600+x)*4+3);
}
// Glare should not make alignment lock onto one bright edge.
for(let y=275;y<440;y++)for(let x=515;x<600;x++)raster.fill(245,(y*600+x)*4,(y*600+x)*4+3);
const fit=c.maps.alignment(1,landscape,raster,600,440);
a.equal(fit.rotation,1,JSON.stringify(fit));a(Math.abs(fit.fit.sy-trueFit.sy)<.07,JSON.stringify(fit));
a(Math.abs(fit.fit.sx-trueFit.sx)<.07,JSON.stringify(fit));
a(Math.abs(fit.fit.dy-trueFit.dy)<.04,JSON.stringify(fit));
const forced=c.maps.alignment(1,landscape,raster,600,440,1);
a.equal(forced.rotation,1);a(Math.abs(forced.fit.sy-trueFit.sy)<.07);
console.log('Fixed-wall auto-alignment and persistent individual wall/scatter geometry passed.');

// Experimental Recon ignores orders, but does not ignore walls or range.
for(const order of ['Unknown','Conceal','Engage']){
  const input={...args,ignoreOrders:true,models:[models[0],{...models[1],order}]};
  a.equal(c.plan(input).id,'shoot');
  a.equal(c.plan({...input,walls:[[{x:125,y:0},{x:125,y:300}]],actionOrder:()=>['Shoot']}),null);
}
console.log('Order-independent Recon target selection passed.');

// Off-base taps, square terrain, wall junctions and fitted outer rims.
const sn=c.snapping;
for(const tap of [{x:60,y:50},{x:61,y:52},{x:50,y:61}])a.equal(sn.snap(img,100,100,tap,9),null);
for(const tap of [{x:46,y:50},{x:54,y:53},{x:50,y:45}]){
 const fit=sn.snap(img,100,100,tap,9);a(fit&&Math.hypot(fit.x-50,fit.y-50)<=1.5&&Math.abs(fit.r-9)<=1.5);
}
a(Math.abs(picked.r-12)<=2);
const cap=new Uint8ClampedArray(100*100*4),square=cap.slice();
for(let y=0;y<100;y++)for(let x=0;x<100;x++){
 const i=(y*100+x)*4,block=Math.abs(x-50)<=9&&Math.abs(y-50)<=9;
 square.fill(block?180:45,i,i+3);
 cap.fill(block||(Math.abs(x-50)<4&&y>20)?180:45,i,i+3);
}
a.equal(sn.snap(square,100,100,{x:50,y:50},10),null);
const wall=[[{x:50,y:20},{x:50,y:99}]];
for(const tap of [{x:50,y:50},{x:54,y:50},{x:47,y:47}])a.equal(sn.snap(cap,100,100,tap,10,p=>sn.terrainBlocked(p,10,wall)),null);
a(sn.terrainBlocked({x:52,y:50},10,wall));a(!sn.terrainBlocked({x:65,y:50},10,wall));
console.log('Strict base hit testing, concentric rim fit and wall cap rejection passed.');

// Touch-friendly fitting: dim, partly obscured rims still select at their true centre.
const dim=new Uint8ClampedArray(100*100*4);
for(let y=0;y<100;y++)for(let x=0;x<100;x++){
 const rr=Math.hypot(x-50,y-50),theta=Math.atan2(y-50,x-50),v=rr<=12&&!(theta>-.5&&theta<.5)?62:50;
 dim.fill(v,(y*100+x)*4,(y*100+x)*4+3);
}
for(const tap of [{x:50,y:50},{x:54,y:55},{x:42,y:50}]){
 const fit=sn.snap(dim,100,100,tap,12);a(fit&&Math.hypot(fit.x-50,fit.y-50)<=2&&Math.abs(fit.r-12)<=2);
}
a.equal(sn.snap(dim,100,100,{x:65,y:50},12),null);
a.equal(sn.snap(new Uint8ClampedArray(100*100*4).fill(50),100,100,{x:50,y:50},12),null);
console.log('Touch-friendly dim and partially obscured base selection passed.');

// A body or weapon can overhang a base. A real connected foreground tap
// must keep the fitted base centre; taps on adjacent floor must still fail.
const overhang=new Uint8ClampedArray(100*100*4);
for(let y=0;y<100;y++)for(let x=0;x<100;x++){
 const rr=Math.hypot(x-50,y-50);let v=175+Math.round(x/12);
 if(rr<=11)v=rr>8?85:120;
 if(x>=50&&x<=65&&Math.abs(y-49)<=3)v=65;
 overhang.fill(v,(y*100+x)*4,(y*100+x)*4+3);
}
for(const tap of [{x:50,y:50},{x:63,y:49},{x:64,y:49}]){
 const fit=sn.snap(overhang,100,100,tap,11);
 a(fit&&Math.hypot(fit.x-50,fit.y-50)<=2&&Math.abs(fit.r-11)<=2);
}
for(const tap of [{x:63,y:55},{x:66,y:49},{x:68,y:49}])a.equal(sn.snap(overhang,100,100,tap,11),null);
a.equal(sn.snap(overhang,100,100,{x:63,y:49},11,()=>true),null);
console.log('Connected miniature silhouette taps and adjacent floor rejection passed.');

// A successful fit is not lost merely because the mission-overlay mask
// disagrees. It remains an explicit review, never an automatic assignment.
const masked=sn.identify(img,100,100,{x:50,y:50},9,()=>true);
a(masked&&masked.reason==='terrain'&&Math.hypot(masked.hit.x-50,masked.hit.y-50)<=1.5);
const normal=sn.identify(img,100,100,{x:50,y:50},9);
a(normal&&normal.reason===null);
const uncertain=sn.identify(square,100,100,{x:50,y:50},10);
a(uncertain&&uncertain.reason==='uncertain'&&uncertain.hit.x===50&&uncertain.hit.y===50);
const blank=new Uint8ClampedArray(100*100*4).fill(50);
a.equal(sn.identify(blank,100,100,{x:50,y:50},9,()=>true),null);
a.equal(sn.identify(img,100,100,{x:61,y:52},9),null);
// Existing source detail can recover a fit lost in the analysis raster;
// normalize the centre and radius back to the 600 × 440 logical grid.
const full=new Uint8ClampedArray(200*200*4);
for(let y=0;y<200;y++)for(let x=0;x<200;x++)full.fill(Math.hypot(x-100,y-100)<=18?180:50,(y*200+x)*4,(y*200+x)*4+3);
let reads=0;
const detail={width:200,height:200,data:()=>{reads++;return full;}};
const recovered=sn.identify(blank,100,100,{x:53,y:51},9,()=>false,detail);
a(recovered&&recovered.reason===null&&Math.hypot(recovered.hit.x-50,recovered.hit.y-50)<=1.5&&Math.abs(recovered.hit.r-9)<=1.5);
a.equal(reads,1);
sn.identify(img,100,100,{x:50,y:50},9,()=>false,detail);a.equal(reads,2,'prefer the native fit even when the coarse fit succeeds');
a.equal(sn.identify(blank,100,100,{x:20,y:20},9,()=>false,detail),null);
console.log('High-detail recovery, terrain conflict review, uncertain foreground and blank floor passed.');

// Marker order is arbitrary; geometry and tag IDs establish a stable orientation.
{
  const {markers}=require('../battlefield-tracking.js').calibration;
  const w=800,h=650,rgba=new Uint8ClampedArray(w*h*4).fill(45);
  const points=[[65,55],[735,75],[715,555],[75,575]],codes=[0x231b,0x2ea5,0x346a,0x45b9];
  function paint(cx,cy,id,angle=0,scaleX=1,black=15,whiteValue=230){
    const c=Math.cos(angle),s=Math.sin(angle);
    for(let y=cy-45;y<=cy+45;y++)for(let x=cx-45;x<=cx+45;x++){
      const u=Math.floor(((x-cx)/scaleX*c+(y-cy)*s)/6+4),v=Math.floor((-(x-cx)/scaleX*s+(y-cy)*c)/6+4);
      if(u<0||u>7||v<0||v>7)continue;
      const white=u===0||v===0||u===7||v===7||(u>=2&&u<=5&&v>=2&&v<=5&&(codes[id]>>(15-((v-2)*4+u-2)))&1);
      const value=white?whiteValue:black;rgba.set([value,value,value,255],(y*w+x)*4);
    }
  }
  function check(points,ids,scaleX=1){
    rgba.fill(45);
    points.forEach(([x,y],i)=>paint(x,y,ids[i],i*Math.PI/2+.12,scaleX));
    const result=markers(rgba,w,h);
    a(result,'all four tags detected: '+ids);
    const start=ids[0]<ids[2]?0:2,expected=Array.from({length:4},(_,i)=>(start+i)%4);
    a.deepEqual(result.map(p=>p.id),expected.map(i=>ids[i]));
    result.forEach((p,i)=>a(Math.hypot(p.x-points[expected[i]][0],p.y-points[expected[i]][1])<2));
    return result;
  }
  function permutations(ids){return ids.length===1?[ids]:ids.flatMap((id,i)=>permutations(ids.filter((_,j)=>i!==j)).map(t=>[id,...t]));}
  for(const ids of permutations([0,1,2,3]))check(points,ids);
  // Brightly illuminated dark borders can exceed the legacy 125 threshold.
  // Uneven illumination can also require a different threshold at each corner.
  for(const tones of [[[150,238],[150,238],[150,238],[150,238]],[[20,115],[155,240],[80,230],[145,240]]]){
    rgba.fill(45);
    points.forEach(([x,y],i)=>paint(x,y,i,.12+i*Math.PI/2,1,...tones[i]));
    const result=markers(rgba,w,h);
    a(result,'bright or mixed-exposure four-tag set detected');
    a.deepEqual(result.map(p=>p.id),[0,1,2,3]);
    result.forEach((p,i)=>a(Math.hypot(p.x-points[i][0],p.y-points[i][1])<2));
    // A duplicated ID only visible at a different exposure must remain unsafe.
    paint(400,320,0,0,1,20,115);
    a.equal(markers(rgba,w,h),null,'duplicate across illumination levels rejected');
  }
  // A camera rotation must not change the normalized physical corner sequence.
  const original=check(points,[2,0,1,3]);
  const rotated=new Uint8ClampedArray(rgba.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)
    rotated.set(rgba.subarray((y*w+x)*4,(y*w+x)*4+4),(x*h+h-1-y)*4);
  const after=markers(rotated,h,w);
  a(after,'rotated camera image recognized');
  a.deepEqual(after.map(p=>p.id),original.map(p=>p.id));
  after.forEach((p,i)=>a(Math.hypot(p.x-(h-1-original[i].y),p.y-original[i].x)<2));
  // Foreshortened long edges are visibly shorter in the image. Square tag
  // geometry still identifies the physical long edges correctly.
  check(points.map(([x,y])=>[Math.round(400+(x-400)*.65),y]),[3,1,0,2],.65);
  check(points,[0,1,2,3]);
  paint(400,320,0);
  a.equal(markers(rgba,w,h),null,'duplicate ID must be rejected');
  check(points,[0,1,2,3]);
  // Remove one tag and ensure the decoder never guesses a missing corner.
  for(let y=10;y<100;y++)rgba.fill(45,(y*w+20)*4,(y*w+110)*4);
  a.equal(markers(rgba,w,h),null,'missing ID must be rejected');
  rgba.fill(45);
  [[150,75],[650,75],[650,575],[150,575]].forEach(([x,y],i)=>paint(x,y,i));
  a.equal(markers(rgba,w,h),null,'square board has ambiguous aspect');
}
console.log('All 24 AprilTag permutations, independent rotations, rotated camera, foreshortening and ambiguity rejection passed.');

// Camera exposure and white-balance jitter must not be interpreted as motion;
// localized miniature movement and larger occlusions must still be rejected.
{
  const w=240,h=176;
  function fixture(modelX=80,hand=false,exposed=false){
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const model=Math.hypot(x-modelX,y-70)<6;
      const covered=hand&&x>40&&x<110&&y>30&&y<105;
      const texture=55+((Math.floor(x/12)+Math.floor(y/9))%3)*42+(x+y)%11;
      const rgb=covered?[220,160,140]:model?[200,210,45]:[texture,texture+9,texture+3];
      const i=(y*w+x)*4;
      rgb.forEach((v,ch)=>data[i+ch]=exposed?1.12*v+[12,5,-4][ch]+((x*7+y*13)%9-4):v);
      data[i+3]=255;
    }
    return data;
  }
  const original=fixture(),exposed=fixture(80,false,true);
  a(c.stableImage(original,exposed,w,h),'global exposure with noise is not movement');
  a(c.stableImage(exposed,original,w,h),'reverse exposure adjustment is stable');
  a(!c.stableImage(original,fixture(96,false,true),w,h),'moving a small miniature is local motion');
  a(!c.stableImage(original,fixture(80,true,true),w,h),'hand occlusion rejected');
  a(!c.stableImage(original,new Uint8ClampedArray(w*h*4),w,h),'blackout rejected');
  a(!c.stableImage(original,new Uint8ClampedArray(4),w,h),'dimension mismatch rejected');
  console.log('Exposure and white balance stability, local movement and hand occlusion passed.');
}

// Physical edge-to-edge measurements use both known base radii, not center distance.
const rangeBoard={x0:0,y0:0,x1:600,y1:440,width:30,height:22};
const rangeModels=[{key:'p:a',base:32},{key:'n:b',base:40},{key:'n:c',base:32},{key:'n:d',base:32},{key:'n:e',base:null}];
const snapshot=c.rangeSnapshot(rangeBoard,{'p:a':{x:100,y:100},'n:b':{x:155,y:100},'n:c':{x:300,y:100},'n:d':{x:165.2,y:100},'n:e':{x:120,y:120}},rangeModels);
a.equal(c.withinRange(snapshot,'p:a','n:b',2),true);
a.equal(c.withinRange(snapshot,'p:a','n:c',8),false);
a.equal(c.withinRange(snapshot,'p:a','n:d',2),null);
a.equal(c.withinRange(snapshot,'p:a','n:e',2),null);
a.equal(c.withinRange(snapshot,'p:a','n:missing',2),null);

// Frame differencing finds unannounced movement across the board, including
// a rotated miniature. A stationary lookalike remains at its known position.
{
  const W=220,H=150,priorPhoto=new Uint8ClampedArray(W*H*4).fill(40),afterPhoto=priorPhoto.slice();
  const render=(data,cx,cy,turn=0)=>{
    for(let y=-7;y<=7;y++)for(let x=-7;x<=7;x++){
      if(x*x+y*y>49)continue;
      const xx=turn?y:x,yy=turn?-x:y,i=((cy+y)*W+cx+x)*4;
      data[i]=100+xx*9;data[i+1]=110+yy*8;data[i+2]=190;data[i+3]=255;
    }
  };
  render(priorPhoto,25,25);render(priorPhoto,65,70);
  render(afterPhoto,185,110,1);render(afterPhoto,65,70);
  const before={a:{x:25,y:25,r:7,template:c.patch(priorPhoto,W,H,{x:25,y:25},7)},b:{x:65,y:70,r:7,template:c.patch(priorPhoto,W,H,{x:65,y:70},7)}};
  const roster=[{key:'a'},{key:'b'}],bounds={x0:0,y0:0,x1:W,y1:H};
  const tracked=c.track(before,afterPhoto,W,H,bounds,roster,new Set(),priorPhoto);
  a(tracked.a&&c.dist(tracked.a,{x:185,y:110})<2);
  a.deepEqual([tracked.b.x,tracked.b.y],[65,70]);
  const single=c.track(before,afterPhoto,W,H,bounds,roster,new Set(['a']),priorPhoto,()=>false,'a');
  a(single.a&&c.dist(single.a,{x:185,y:110})<2);
  a.deepEqual(single.b,before.b,'stationary identity and template remain locked');
  a.equal(c.track(before,priorPhoto,W,H,bounds,roster,new Set(['a']),priorPhoto,()=>false,'a').a,null,'no changed pixels requires correction');
  // Two indistinguishable new candidates must not be assigned with high confidence.
  render(afterPhoto,140,35,1);
  a.equal(c.track(before,afterPhoto,W,H,bounds,roster,new Set(),priorPhoto).a,null);
  a.equal(c.track(before,afterPhoto,W,H,bounds,roster,new Set(['a']),priorPhoto,()=>false,'a').a,null);
}
console.log('Automatic unexpected movement, rotation, stationary identity and ambiguity checks passed.');

// Previously confirmed bases survive an ordinary refresh even when their
// terrain overlay, neighboring model, lighting or roster has changed.
{
  const w=220,h=160,r=10,bounds={x0:0,y0:0,x1:w,y1:h},actor={x:52,y:66},stationary={x:105,y:90},arrival={x:127,y:90},gone={x:175,y:120};
  function scene(centers,exposure=false){
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const X=x-(exposure?1:0),Y=y-(exposure?1:0);
      const v=65+(Math.floor(X/19)+Math.floor(Y/23))*5+(X%5+5)%5;
      let rgb=[v+12,v,v-8];
      for(const p of centers){
        const dx=X-p.x,dy=Y-p.y;
        if(dx*dx+dy*dy<=r*r)rgb=[155+dx*5,100+dy*6,160+(dx+dy)*2];
      }
      if(exposure)rgb=rgb.map((v,i)=>v*1.09+[7,-4,11][i]);
      data.set([...rgb,255],(y*w+x)*4);
    }
    return data;
  }
  const previous=scene([actor,stationary,gone]),current=scene([arrival,stationary],true);
  const old=Object.fromEntries(Object.entries({a:actor,b:stationary,gone}).map(([key,p])=>[key,{...p,r,template:c.patch(previous,w,h,p,r)}]));
  const roster=[{key:'a'},{key:'b'},{key:'new'}];
  const blocked=p=>c.dist(p,stationary)<r*.6;
  const changed=new Set(roster.map(m=>m.key));
  const refresh=c.track(old,current,w,h,bounds,roster,changed,previous,blocked);
  a.deepEqual([refresh.b.x,refresh.b.y],[stationary.x,stationary.y],'ordinary refresh retains confirmed stationary base despite terrain overlap, exposure and nearby arrival');
  a(!refresh.new&&!refresh.gone,'unidentified reinforcement stays unassigned; eliminated identity is not reused');
  const next=c.track(old,current,w,h,bounds,roster,changed,previous,blocked,'a');
  a.deepEqual(next.b,old.b,'missing reinforcement cannot unlock the stationary base');
  // A removal and an arrival can both be changes, so the moving identity may
  // need review; never substitute either of them for a stationary model.
  a(!next.new&&!next.gone);
  const isolated=scene([arrival,stationary,gone],true);
  const moved=c.track(old,isolated,w,h,bounds,[{key:'a'},{key:'b'},{key:'gone'},{key:'new'}],changed,previous,blocked,'a');
  a(moved.a&&c.dist(moved.a,arrival)<=3,'move alongside another base with an unknown reinforcement');
  a.deepEqual(moved.b,old.b);
  // A previously untracked actor is corrected independently of every other
  // confirmed marker, even if the image contains substantial changes.
  const unknownActor=c.track({b:old.b},current,w,h,bounds,roster,changed,previous,blocked,'a');
  a.deepEqual(unknownActor.b,old.b);a(!unknownActor.a&&!unknownActor.new);
  const removed=c.track({b:old.b},scene([]),w,h,bounds,[{key:'b'}],new Set(),previous,blocked);
  a.equal(removed.b,null,'actual disappearance is not retained as stationary');
}
console.log('Stationary identity memory, terrain overlap, adjacent movement, roster changes and missing actor checks passed.');


// A model entering the door's observation window must not trigger a fake hatch change.
{
  const w=100,h=100,before=new Uint8ClampedArray(w*h*4).fill(40),after=before.slice();
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(Math.hypot(x-50,y-50)<=7)after.fill(190,(y*w+x)*4,(y*w+x)*4+3);
  a.equal(c.compareBoard(before,after,w,h,{},[{x:50,y:50}],[{x:50,y:50,r:7}]).terrainStable,true);
  for(let y=38;y<=62;y++)for(let x=38;x<=62;x++)if(Math.hypot(x-50,y-50)>10)after.fill(190,(y*w+x)*4,(y*w+x)*4+3);
  a.equal(c.compareBoard(before,after,w,h,{},[{x:50,y:50}],[{x:50,y:50,r:7}]).terrainStable,false);
}

// A known planned NPO move must not depend on matching an old appearance
// template against a differently textured, rotated miniature on a tomb tile.
{
  const w=240,h=176,r=11,origin={x:62,y:46},intended={x:144,y:93},actual={x:148,y:97};
  const board={x0:0,y0:0,x1:w,y1:h,width:30,height:22};
  const stationary={x:196,y:127,r};
  function scene(point,rotated=false,extra=null){
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const tile=(Math.floor(x/28)+Math.floor(y/28))%3,edge=x%28<2||y%28<2;
      let rgb=edge?[100,96,89]:[170+tile*15+(x*3+y*5)%13,154+tile*12+(x+y)%11,148+tile*14];
      // Stationary circular scatter at another possible waypoint.
      if(Math.hypot(x-188,y-44)<r)rgb=[73,66,55];
      for(const [center,turn] of [[point,rotated],[stationary,false],[extra,true]]){
        if(!center)continue;
        const dx=x-center.x,dy=y-center.y,d=Math.hypot(dx,dy);
        if(d>r)continue;
        if(d>=r-2)rgb=[87,78,68];
        else if(turn)rgb=[70+(dx+11)*8,118+(dy+11)*3,103+((dx+dy+22)%5)*12];
        else rgb=[146+(dy+11)*3,70+(dx+11)*3,62+(dy+11)*2];
      }
      const i=(y*w+x)*4;data.set([...rgb,255],i);
    }
    return data;
  }
  const before=scene(origin),after=scene(actual,true);
  const prior={...origin,r,template:c.patch(before,w,h,origin,r)},other={...stationary,template:c.patch(before,w,h,stationary,r)};
  const old={a:prior,b:other},roster=[{key:'a'},{key:'b'}];
  const scan=(next,expected=null)=>c.track(old,next,w,h,board,roster,new Set(['a']),before,()=>false,'a',expected);
  a(c.matchScore(prior.template,c.patch(after,w,h,actual,r))>9,'old appearance is unreliable');
  const guided=scan(after,intended);
  a(guided.a&&c.dist(guided.a,actual)<=3,JSON.stringify(guided.a));
  a(c.dist(guided.a,intended)>2,'actual base center, not planned waypoint');
  a.deepEqual(guided.b,other,'stationary model retained');
  // The expected waypoint is static terrain. The real miniature is elsewhere.
  const offPlan={x:107,y:132},off=scan(scene(offPlan,true),{x:188,y:44});
  a(off.a&&c.dist(off.a,offPlan)<=3,JSON.stringify(off.a));
  // Unplanned player movement can use the unique new base without a matching template.
  const unplanned=scan(after);
  a(unplanned.a&&c.dist(unplanned.a,actual)<=3,JSON.stringify(unplanned.a));
  a.equal(scan(before,intended).a,null,'no genuine movement: no projection');
  a.equal(scan(scene(null),intended).a,null,'no miniature at the waypoint: no projection');
  a.equal(scan(scene(actual,true,offPlan)).a,null,'multiple new bases: correction required');
  console.log('Destination-guided and unplanned movement on textured terrain passed.');
}

// Teleport pads remain individually adjustable, but unlike other scatter
// they are legal miniature locations in every orientation and mission.
{
  const board={x0:0,y0:0,x1:600,y1:440,width:30,height:22};
  const expectedPadIds=[[5,6],[5,6],[5,6],[1,4],[5,6],[2,3]];
  for(let mission=1;mission<=6;mission++)for(let rotation=0;rotation<4;rotation++){
    const layout=c.maps.geometry(mission,board,rotation);
    const pads=layout.terrain.filter(t=>t.kind==='teleport');
    a.deepEqual(pads.map(p=>p.id),expectedPadIds[mission-1]);
    a.equal(layout.terrain.filter(t=>t.kind==='obstacle').length,5);
    for(const pad of pads){
      a.equal(c.snapping.terrainBlocked(pad,12,[],layout.terrain),false);
      const edits=c.maps.dragPiece(board,layout,{},'terrain',pad.id,8,5);
      const moved=c.maps.geometry(mission,board,rotation,[],layout.fit,edits);
      const after=moved.terrain[pad.id];
      a.equal(after.kind,'teleport');
      a.equal(c.snapping.terrainBlocked(after,12,[],[after]),false);
    }
    for(const obstacle of layout.terrain.filter(t=>t.kind==='obstacle')){
      a(c.snapping.terrainBlocked(obstacle,12,[],layout.terrain));
    }
  }
  // Synthetic overhead photo: the miniature's rim is distinct from the
  // larger pad underneath. Neither manual selection nor frame tracking
  // should reject it just because its base is on the pad.
  const w=240,h=176,r=10,pad={x:143,y:94,r:23,kind:'teleport'},origin={x:60,y:46};
  const bounds={x0:0,y0:0,x1:w,y1:h,width:30,height:22};
  const obstacle={x:185,y:38,r:23,kind:'obstacle'};
  const blocked=(p,radius=r)=>c.snapping.terrainBlocked(p,radius,[],[pad,obstacle]);
  function scene(model){
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p={x,y},d=c.dist(p,pad),m=model?c.dist(p,model):Infinity;
      const value=m<=r?(m>=r-2?48:120+(x+y)%40):d<=pad.r?(d>pad.r-3?56:96):165+(x+y)%9;
      data.set([value,value,value,255],(y*w+x)*4);
    }
    return data;
  }
  const before=scene(origin),after=scene(pad);
  const hit=c.snapping.identify(after,w,h,pad,r,blocked);
  a(hit&&hit.reason===null&&c.dist(hit.hit,pad)<=2);
  a.equal(c.snapping.identify(after,w,h,pad,r,p=>c.snapping.terrainBlocked(p,r,[],[{...pad,kind:'obstacle'}])).reason,'terrain');
  const prior={...origin,r,template:c.patch(before,w,h,origin,r)};
  const old={a:prior},roster=[{key:'a'}];
  for(const expected of [null,pad]){
    const tracked=c.track(old,after,w,h,bounds,roster,new Set(['a']),before,blocked,'a',expected);
    a(tracked.a&&c.dist(tracked.a,pad)<=2,JSON.stringify(tracked));
    const stationary=c.track(tracked,after,w,h,bounds,roster,new Set(),after,blocked);
    a(stationary.a&&c.dist(stationary.a,pad)<=2);
    const movedOff=c.track(tracked,before,w,h,bounds,roster,new Set(['a']),after,blocked,'a',origin);
    a(movedOff.a&&c.dist(movedOff.a,origin)<=2);
  }
  a.equal(c.track(old,before,w,h,bounds,roster,new Set(['a']),before,blocked,'a',pad).a,null,'empty unchanged pad is not a move');
  a(c.snapping.terrainBlocked(pad,r,[[{x:pad.x,y:0},{x:pad.x,y:h}]],[pad]),'a pad must not hide a wall overlap');

  // A model on a pad can move away without a false placement error. Other
  // terrain remains blocked and the destination is clear of the pad edge.
  const actorPad={x:100,y:100,r:12,kind:'teleport'};
  const moveArgs={...args,positions:{'n:a':actorPad,'p:b':{x:220,y:100}},models:[{...models[0],canShoot:false,focus:'fight'},models[1]],actionOrder:()=>['Reposition']};
  const plan=c.plan({...moveArgs,terrain:[actorPad]});
  a(plan&&plan.id==='reposition');
  a(c.dist(plan.destination,actorPad)>=actorPad.r+models[0].base/50.8*10);
  const diagnostics=[];
  a.equal(c.plan({...moveArgs,terrain:[{...actorPad,kind:'obstacle'}],diagnostics}),null);
  a.equal(diagnostics[0].code,'placement');
  console.log('Teleport pad identification, movement tracking, all mission layouts and blocking terrain regressions passed.');
}

// Spending the final AP on the hatch is better than a tiny second move.
{
  const opening={...door,kind:'hatch',access:[{x:150,y:150},{x:150,y:170}]};
  const gap=[[{x:150,y:0},{x:150,y:149.5}],[{x:150,y:170.5},{x:150,y:300}]];
  const near={...tactical,models:[{...marksman,ap:1},enemy],positions:{'n:a':{x:163,y:160},'p:b':{x:100,y:100}},walls:solid,futureWalls:gap,doors:[opening],actionOrder:()=>['Dash']};
  const open=c.plan(near);
  a.equal(open?.id,'operate-hatch',JSON.stringify(open));a.equal(open.doorId,opening.id);
  a.equal(c.plan({...near,actionOrder:()=>[]})?.id,'operate-hatch');
  a.equal(c.plan({...near,models:[{...near.models[0],canOperateHatch:false},enemy]}),null);
  a.equal(c.plan({...near,doors:[{...opening,kind:'breach'}]}),null,'closed breach is never assumed open');
  const traverse=c.plan({...near,walls:gap,futureWalls:gap,doors:[{...opening,kind:'breach',open:true}],models:[marksman,enemy],actionOrder:()=>['Reposition']});
  a(traverse?.id==='reposition',JSON.stringify(traverse));
  a.equal(c.inferTerrainFeature(board,near.positions['n:a'],32,[opening],'hatch')?.id,1);
  a.equal(c.inferTerrainFeature(board,near.positions['n:a'],32,[opening,{...opening,id:2}],'hatch'),null);
  a.equal(c.inferTerrainFeature(board,near.positions['n:a'],32,[opening],'breach'),null);
  for(let mission=1;mission<=6;mission++){
    const layout=c.maps.geometry(mission,mb);
    a(layout.doors.some(d=>d.kind==='hatch')&&layout.doors.some(d=>d.kind==='breach'));
    const opened=c.maps.geometry(mission,mb,0,layout.doors.filter(d=>d.kind==='hatch').map(d=>d.id));
    a(opened.doors.filter(d=>d.kind==='breach').every(d=>!d.open));
  }
  console.log('Hatch AP prioritization, closed/open breach routes and feature inference passed.');
}
{
  const pads=[{x:100,y:100,r:12,kind:'teleport'},{x:230,y:100,r:12,kind:'teleport'}];
  const guard={...args,turn:2,terrain:pads,positions:{'n:a':{x:100,y:140},'p:b':{x:230,y:100}},models:[{...models[0],canShoot:false,focus:'fight'},models[1]],actionOrder:()=>['Reposition']};
  const protect=c.plan(guard);a(protect?.guardPad,JSON.stringify(protect));
  a(Math.abs(c.dist(protect.destination,pads[0])-pads[0].r-models[0].base/50.8*10)<1);
  a.equal(c.plan({...guard,positions:{...guard.positions,'n:a':protect.destination}}),null,'hold rather than dash away');
  const jump={...guard,positions:{'n:a':pads[0],'p:b':{x:280,y:100}}};
  a(c.plan(jump)?.teleport);
  a(!c.plan({...jump,turn:1})?.teleport);
  a(!c.plan({...jump,actionOrder:()=>['Dash']})?.teleport);
  a(!c.plan({...jump,positions:{...jump.positions,'p:b':pads[1]}})?.teleport,'do not assume occupied pad swap');
  console.log('Teleport guard, hold, empty arrival, Turning Point and Dash restrictions passed.');
}

// A tracked mission action must distinguish actual control from distance alone.
{
  const actor={key:'p:a',side:'player',base:32},enemy={key:'n:b',side:'npo',base:32};
  const check={board,mapped:true,models:[actor,enemy],actorKey:actor.key,positions:{'p:a':{x:100,y:100},'n:b':{x:118,y:100}}};
  a.equal(c.enemyControlRange(check),true);
  a.equal(c.enemyControlRange({...check,positions:{...check.positions,'n:b':{x:140,y:100}}}),false);
  a.equal(c.enemyControlRange({...check,positions:{...check.positions,'n:b':{x:123,y:100}}}),null,'borderline base distance needs review');
  a.equal(c.enemyControlRange({...check,walls:[[{x:109,y:0},{x:109,y:300}]]}),false,'full closed wall separates nearby bases');
  a.equal(c.enemyControlRange({...check,walls:[[{x:109,y:0},{x:109,y:94}],[{x:109,y:106},{x:109,y:300}]]}),true,'open hatch allows control');
  a.equal(c.enemyControlRange({...check,walls:[[{x:109,y:0},{x:109,y:102}]]}),null,'near a wall end visibility is uncertain');
  a.equal(c.enemyControlRange({...check,mapped:false}),null);
  a.equal(c.enemyControlRange({...check,positions:{'p:a':check.positions['p:a']}}),null);
  a.equal(c.enemyControlRange({...check,models:[actor]}),false,'no living NPOs cannot prevent the action');
  const pad={x:100,y:100,r:15,kind:'teleport'};
  a.equal(c.enemyControlRange({...check,terrain:[pad],positions:{...check.positions,'n:b':{x:121.3,y:100}},models:[{...actor,base:25},enemy]}),true,'touching an occupied pad gives control');
  console.log('Mission action control-range checks: close, far, wall, hatch, teleport, and uncertain identity passed.');
}


// Short-range and unlimited weapon movement use the actual equipped profile,
// and a useful unobstructed firing position rather than a 0.3-inch nudge.
{
  const board={x0:0,y0:0,x1:300,y1:220,width:30,height:22};
  const actor={key:'n:a',side:'npo',ready:true,base:28,move:7,ap:2,canShoot:true,focus:'shoot',wounds:7};
  const enemy={key:'p:b',side:'player',ready:true,base:40,order:'Engage',wounds:5};
  const walls=[[{x:100,y:0},{x:100,y:105}]],positions={'n:a':{x:70,y:100},'p:b':{x:180,y:100}};
  for(const range of [4,6,8,Infinity]){
    const models=[{...actor,range},enemy];
    const result=c.plan({board,models,positions,walls,mapped:true,actionOrder:()=>['Shoot','Reposition']});
    a.equal(result.id,'reposition');a.equal(result.followUp,'shoot');a(result.distance>1&&result.distance<=7);
    a(result.shotDistance<=range);a(c.segmentGap(result.destination,positions['p:b'],...walls[0])>1.2);
    a.equal(result.shotRange,Number.isFinite(range)?range:null);
  }
  const models=[actor,enemy],scene={board,models,positions,mapped:true,walls:[]};
  a.equal(c.targetingAssessment(scene,'p:b','n:a',8).status,'out');
  a.equal(c.targetingAssessment(scene,'p:b','n:a',Infinity).status,'eligible');
  a.equal(c.targetingAssessment({...scene,walls},'p:b','n:a',Infinity).status,'uncertain');
  const r=(actor.base+enemy.base)/50.8,at={...positions,'n:a':{x:180-(6+r)*10,y:100}};
  a.equal(c.targetingAssessment({...scene,positions:at},'p:b','n:a',6).status,'uncertain');
  a.equal(c.targetingAssessment({...scene,positions:{'p:b':positions['p:b']}},'p:b','n:a',6).status,'uncertain');
  a.equal(c.targetingAssessment({...scene,positions:{...positions,'n:a':{x:135,y:100}}},'p:b','n:a',6).status,'eligible');
}
console.log('Profile-aware robust NPO firing positions and player targeting measurements passed.');

// Use the mapped shot if legal, otherwise show only the necessary move.
{
  const board={x0:0,y0:0,x1:300,y1:220,width:30,height:22};
  const actor={key:'n:a',side:'npo',ready:true,base:28,move:5,ap:2,canShoot:true,range:8,focus:'shoot',wounds:21};
  const enemy={key:'p:b',side:'player',ready:true,base:32,order:'Engage',wounds:10};
  const scene={board,models:[actor,enemy],positions:{'n:a':{x:100,y:100},'p:b':{x:150,y:100}},mapped:true,actionOrder:()=>['Shoot','Reposition','Fight']};
  a.equal(c.plan(scene).id,'shoot','do not spend AP moving when a shot is valid');
  const p=c.plan({...scene,walls:[[{x:110,y:0},{x:110,y:100}]]});
  a.equal(p.id,'reposition');a(p.distance<=1);a.equal(p.checkCurrentShot,undefined);a.equal(p.followUp,'shoot');
  // A movement with a shot follow-up must leave a practical margin above
  // the 1-inch control range; no tiny near-enemy placement recommendation.
  a(p.shotDistance>=1.30);
  const borderline={...scene,models:[{...actor,ap:1},enemy],positions:{...scene.positions,'p:b':{x:122,y:100}},diagnostics:[]};
  a.equal(c.controlContacts(borderline,'n:a')[0].status,null);
  a.equal(c.plan(borderline),null);a.equal(borderline.diagnostics[0].code,'control');
  a.deepEqual(borderline.diagnostics[0].targets,['p:b']);
  const fight=c.plan({...borderline,controlRuling:{actor:'n:a',target:'p:b',outside:false}});
  a.equal(fight.id,'fight');a.equal(fight.target,'p:b');a.equal(fight.inControl,true);a.equal(fight.shootable,false);
  const shoot=c.plan({...borderline,controlRuling:{actor:'n:a',outside:true}});
  a.equal(shoot.id,'shoot');a.equal(shoot.inControl,false);
  a.equal(c.controlContacts({...borderline,positions:{...scene.positions,'p:b':{x:118,y:100}}},'n:a')[0].status,true);
  a.equal(c.controlContacts({...borderline,walls:[[{x:111,y:0},{x:111,y:220}]]},'n:a').length,0,'a wall separating both bases is not control range');
}
console.log('Direct shooting, short firing-position check, control-range rulings and safe placement passed.');

// After a confirmed firing-position movement, honor a legal shot before Dash,
// but never bypass the actual confirmed position, range, or control rules.
{
  const board={x0:0,y0:0,x1:300,y1:220,width:30,height:22};
  const actor={key:'n:a',side:'npo',ready:true,base:28,move:5,ap:1,canShoot:true,range:6,focus:'shoot',wounds:7};
  const enemy={key:'p:b',side:'player',ready:true,base:32,order:'Engage',wounds:10};
  const input={board,models:[actor,enemy],positions:{'n:a':{x:100,y:100},'p:b':{x:150,y:100}},mapped:true,actionOrder:()=>['Dash','Shoot','Fight'],actorKey:'n:a',preferShot:true};
  a.equal(c.plan(input).id,'shoot');
  a.notEqual(c.plan({...input,positions:{...input.positions,'p:b':{x:270,y:100}}})?.id,'shoot');
  a.notEqual(c.plan({...input,walls:[[{x:125,y:0},{x:125,y:220}]]})?.id,'shoot');
  a.equal(c.plan({...input,positions:{...input.positions,'p:b':{x:118,y:100}}}).id,'fight');
  a.notEqual(c.plan({...input,actionOrder:()=>['Dash']})?.id,'shoot');
}
console.log('Confirmed firing-position follow-up legality passed');


// Legacy Mission 04 registration is based on the pictured fixed walls,
// and supports rotated, scaled and translated board photos.
{
  const w=600,h=440,board={x0:0,y0:0,x1:w,y1:h,width:30,height:22};
  for(const rotation of [0,1,2,3]){
    const layout=c.maps.geometry('04',board,rotation,[],{sx:.98,sy:1.08,dx:-.02,dy:.025});
    const data=new Uint8ClampedArray(w*h*4).fill(200);
    for(const wall of layout.wallPieces){
      const {a:from,b:to}=wall;
      for(let y=Math.max(0,Math.floor(Math.min(from.y,to.y)-4));y<=Math.min(h-1,Math.ceil(Math.max(from.y,to.y)+4));y++)
        for(let x=Math.max(0,Math.floor(Math.min(from.x,to.x)-4));x<=Math.min(w-1,Math.ceil(Math.max(from.x,to.x)+4));x++){
          const i=4*(y*w+x);data[i]=data[i+1]=data[i+2]=35;data[i+3]=255;
        }
    }
    const p=layout.objectives.find(p=>p.label==='Sarcophagus'),actor={x:p.x/w-.018,y:p.y/h+.095,r:.022};
    const recovered=c.maps.recapSarcophagus(data,w,h,actor);
    a(recovered&&Math.hypot(recovered.x-p.x/w,recovered.y-p.y/h)<.04,'recover objective inside its terrain footprint for rotation '+rotation);
    const blank=new Uint8ClampedArray(w*h*4).fill(200);
    a.equal(c.maps.recapSarcophagus(blank,w,h,actor),null,'no terrain fit without wall evidence');
  }
}
console.log('Legacy sarcophagus registration and missing-evidence fallback passed.');

{
  const b={x0:0,y0:0,x1:600,y1:440,width:30,height:22};
  const roster=Array.from({length:9},(_,i)=>({key:'n:'+i,side:'npo',base:i%2?32:40}));
  for(const rotation of [0,1,2,3])for(const mission of [1,2,3,4,5,6]){
    const layout=c.maps.geometry(mission,b,rotation);
    const targets=Object.values(c.maps.placementTargets(mission,b,layout,roster,{}));
    a.equal(targets.length,mission===5?0:9,'mission '+mission+' rotation '+rotation);
    if(mission===4)a.equal(targets.filter(t=>!t.room).length,4);
    if(mission===3)for(const i of [0,1,2])a.equal(targets.filter(t=>t.room===i).length,3);
    targets.forEach((p,i)=>{
      a.ok(p.x>=p.r&&p.y>=p.r&&p.x+p.r<=600&&p.y+p.r<=440);
      for(const q of targets.slice(i+1))a.ok(c.dist(p,q)>=p.r+q.r);
    });
  }
  const wave=['n:1'];
  const reinforcement=open=>c.maps.placementTargets(4,b,c.maps.geometry(4,b,0,open),roster,{},wave,()=>0);
  a.equal(reinforcement([])['n:1'].door,1);
  a.equal(reinforcement([0])['n:1'].door,1,'an open breach never replaces a closed hatch');
  for(let mission=1;mission<=6;mission++){
    const layout=c.maps.geometry(mission,b,0,[]),doors=layout.doors.filter(d=>d.kind==='hatch');
    a.equal(doors.length,6);
    for(let i=0;i<6;i++){
      const hit=c.maps.placementTargets(mission,b,layout,roster,{},wave,()=>{throw Error('reroll')},{'n:1':i+1})['n:1'];
      a.equal(hit?.door,doors[i].id,'mission '+mission+' hatch '+(i+1));
      a(layout.walls.every(seg=>c.segmentDistance(hit,...seg)>hit.r));
    }
  }
  const crowded=c.maps.geometry(4,b,0,[]);
  const blockedDoor=crowded.doors[1];
  crowded.terrain.push({...blockedDoor,r:90,kind:'obstacle'});
  const fallback=c.maps.placementTargets(4,b,crowded,roster,{},wave,()=>0)['n:1'];
  a.equal(fallback.door,1);
  a(c.dist(fallback,blockedDoor)>90+fallback.r);
  const target=reinforcement([1])['n:1'];
  a.equal(target.door,1);
  a.ok(c.segmentDistance(target,...c.maps.geometry(4,b,0,[1]).doors[1].access)<target.r+20);
}

// Destroy Sarcophagus: slightly offset placements, including a pale ninth
// model and a global exposure shift. Save observed centres, never the hints.
{
  const w=600,h=440,b={x0:0,y0:0,x1:w,y1:h,width:30,height:22};
  const layout=c.maps.geometry(4,b);
  const roster=Array.from({length:9},(_,i)=>({key:'n:'+(i+1),side:'npo',base:i<7?32:28.5}));
  const targets=c.maps.placementTargets(4,b,layout,roster,{});
  const before=new Uint8ClampedArray(w*h*4).fill(120),after=new Uint8ClampedArray(w*h*4).fill(131);
  a.equal(Object.keys(targets).length,9);
  a.deepEqual(c.placementMatches(before,after,w,h,targets),{});
  const actual={};
  for(const [key,p] of Object.entries(targets)){
    a.ok(layout.walls.every(wall=>c.segmentDistance(p,...wall)>=p.r+13));
    const q=actual[key]={x:p.x+(p.x>300?-10:10),y:p.y-3};
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(Math.hypot(x-q.x,y-q.y)<p.r){
      after.fill(key==='n:9'?115:35,(y*w+x)*4,(y*w+x)*4+3);
    }
  }
  const found=c.placementMatches(before,after,w,h,targets,{},layout.walls);
  for(const [key,p] of Object.entries(targets)){
    a.equal(c.placementStatus(found[key],p,b),'matched',key);
    a.ok(c.dist(found[key],actual[key])<3,key+' follows the physical miniature');
  }
  const p=targets['n:9'];
  a.equal(c.placementStatus({...p,x:p.x+20},p,b),'matched');
  a.equal(c.placementStatus({...p,x:p.x+30},p,b),'offset');
  a.equal(c.placementStatus(null,p,b),'pending');
  a.equal(Object.keys(c.placementMatches(before,after,w,h,{a:p,b:p})).length,1);
}

// Known mover crosses a changed hatch or reveals a bright floor tile near another operative.
{
  const w=200,h=160,r=12,prior={x:70,y:142,r},goal={x:93,y:78},tile={x:134,y:107};
  const bounds={x0:0,y0:0,x1:w,y1:h,width:10,height:8};
  const hatch={access:[{x:49,y:118},{x:91,y:118}]};
  function frame(actor,door,shadow){
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      let v=165;
      if(door&&Math.abs(y-118)<8&&Math.abs(x-70)<12)v=45;
      if(Math.hypot(x-tile.x,y-tile.y)<r)v=shadow?70+(x%5)*20:218;
      if(actor&&Math.hypot(x-actor.x,y-actor.y)<r-2)v=48+((x+y)%5)*9;
      data.set([v,v,v,255],4*(y*w+x));
    }
    return data;
  }
  const scan=(door,shadow,to)=>c.track({a:prior},frame(to,false,false),w,h,bounds,[{key:'a'}],new Set(['a']),
    frame(prior,door,shadow),()=>false,'a',null,null,door?[hatch]:[]).a;
  for(const [door,shadow] of [[false,true],[true,false]]){
    const found=scan(door,shadow,goal);
    a(found&&c.dist(found,goal)<4,JSON.stringify({door,shadow,x:found?.x,y:found?.y}));
    a(!scan(door,shadow,null),'neither the open hatch nor bare floor is an arrival');
  }
}

// A more distant equipped Crawler can threaten more damage than a nearer Warrior.
{
  const gun={normal:3,crit:4,dice:4,hit:4,critThreshold:6,range:Infinity,ap:1,ruleIds:[]};
  const warrior={...models[0],ranged:[gun]},crawler={...warrior,key:'n:c',base:50,ranged:[{...gun,dice:5,normal:4,crit:5}]};
  const scenario={...args,models:[warrior,crawler,models[1]],positions:{...positions,'n:c':{x:150,y:20}}};
  a.equal(c.plan(scenario).actor,'n:c');
  crawler.ranged[0].range=2;crawler.range=2;
  a.equal(c.plan(scenario).actor,'n:a');
  const from={x:0,y:0,r:.5},to={x:6,y:0,r:.5},debris={x:5,y:.4,r:.4};
  a(c.inCover(from,to,[],[debris]));
  a(!c.inCover(from,to,[],[{...debris,kind:'teleport'}]));
  a(!c.inCover({...from,x:3},to,[],[debris]));
  a(c.inCover(from,to,[[{x:5,y:.2},{x:5,y:3}]],[]));
  a(!c.inCover(from,to,[[{x:5,y:2},{x:5,y:3}]],[]));
}

for(let rotation=0;rotation<4;rotation++){
  const layout=c.maps.geometry('04',landscape,rotation,[1,4],{sx:.94,sy:.91,dx:.01,dy:-.02});
  const inside=p=>c.maps.insideSarcophagusRoom(layout,landscape,p);
  a.equal(inside(layout.objectives[0]),true);
  a.equal(inside(layout.terrain.find(t=>t.kind==='teleport')),false);
  a.equal(inside(layout.doors[1]),null,'defer a boundary reading');
}
for(let number=1;number<=6;number++){
  const layout=c.maps.geometry(number,landscape);
  const target=c.maps.placementTargets(number,landscape,layout,models,{},['n:a'],Math.random,{'n:a':'wall-end'})['n:a'];
  a(target&&!target.door);
  a(layout.wallPieces.some(w=>[w.a,w.b].some(p=>c.dist(p,target)<=target.r+20&&
    !layout.wallPieces.some(other=>other!==w&&c.segmentDistance(p,other.a,other.b)<5))));
}
console.log('Rotated sarcophagus rooms and Awakened Warrior placements passed.');

for(let number=1;number<=6;number++){
  const doors=c.maps.geometry(number,landscape).doors;
  const all=doors.map(d=>d.id),hatches=doors.filter(d=>d.kind==='hatch').map(d=>d.id);
  const breaches=doors.filter(d=>d.kind==='breach').map(d=>d.id);
  a.deepEqual(c.maps.mazeClosures(number,[],2),[]);
  for(let limit=1;limit<=3;limit++){
    const chosen=c.maps.mazeClosures(number,all,limit,()=>0);
    a.deepEqual(chosen.map(t=>t.id),[breaches[0],...hatches.slice(0,limit)]);
    a.equal(c.maps.mazeClosures(number,hatches,limit).length,limit);
    a.equal(c.maps.mazeClosures(number,breaches,limit).length,1);
    a.deepEqual(c.maps.mazeClosures(number,[hatches[2]],limit),[{id:hatches[2],label:'H3'}]);
  }
}
console.log('The Maze Reforms selects distinct open features across all six missions.');

{
  const board={x0:0,y0:0,x1:600,y1:440,width:30,height:22};
  const move={board,origin:{x:120,y:125},end:{x:120,y:180},base:32,turn:2};
  const through=id=>c.recapRoute({...move,...c.maps.geometry(1,board,0,[id])});
  const hatch=through(0);
  a(hatch.bends.length>=2);
  const layout=c.maps.geometry(1,board,0,[0]);
  const path=[move.origin,...hatch.bends,move.end];
  for(let i=1;i<path.length;i++)for(const [p,q] of layout.walls)
    a(c.segmentGap(path[i-1],path[i],p,q)>0,'no wall crossings');
  a.deepEqual(through(1),{bends:[]},'open breach straight ahead');
  const walls=[[{x:0,y:150},{x:600,y:150}]];
  a.deepEqual(c.recapRoute({...move,walls,terrain:[]}),{blocked:true});
  const terrain=[move.origin,move.end].map(p=>({...p,r:20,kind:'teleport'}));
  a.deepEqual(c.recapRoute({...move,walls,terrain}),{teleport:true});
  a.deepEqual(c.recapRoute({...move,walls,terrain,actionId:'dash'}),{blocked:true});
  const bend={x:150,y:150};
  a.deepEqual(c.recapRoute({...move,walls:[],terrain:[],planned:[move.origin,bend,move.end]}).bends,[bend]);
  a.deepEqual(c.recapRoute({...move,walls:[],terrain:[],planned:[move.origin,bend,{x:300,y:350}]}).bends,[]);
  a(c.recapRoute({...move,walls:[],terrain:[{x:120,y:150,r:12}]}).bends.length);
}

for(let map=1;map<=12;map++){
  const original=c.maps.geometry(map,landscape);
  if(map>6){
    const parts=c.maps.panels(String(map).padStart(2,"0")).flat();
    a.equal(parts.length,[14,16,15,16,16,16][map-7]);
    a.equal(original.doors.filter(d=>d.kind==="hatch").length,6);
    a.equal(original.doors.filter(d=>d.kind==="breach").length,map===7?3:4);
    a(original.doors.every(d=>d.wallIds.length===1));
    a.equal(original.terrain.length,7);
  }
  a.equal(c.maps.accessFeatures(map).length,original.doors.length);
  for(let scenario=1;scenario<=6;scenario++){
    const layout=c.maps.geometry(map,landscape,0,[],identityFit,{},scenario);
    a.deepEqual(layout.walls,original.walls);
    a.deepEqual(layout.doors,original.doors);
    a.equal(layout.objectives.length,[0,1,0,3,1,0,1][scenario]);
    if(scenario===4){
      a(c.maps.insideSarcophagusRoom(layout,landscape,layout.objectives[0]));
      const roster=Array.from({length:10},(_,i)=>({key:'n:'+i,side:'npo',base:i%2?32:40}));
      const targets=Object.values(c.maps.placementTargets(map,landscape,layout,roster,{}));
      a.equal(targets.length,10);
      a.equal(targets.filter(p=>c.maps.insideSarcophagusRoom(layout,landscape,p)).length,5);
    }
    if(scenario===5)a.deepEqual(c.maps.placementTargets(map,landscape,layout,models,{}),{});
  }
}
console.log('All 72 mission and battlefield pairings passed.');

// Betrayal starts with seven Warriors wholly in the right territory, outside the vault.
{
  const b={x0:0,y0:0,x1:900,y1:660,width:30,height:22};
  const roster=Array.from({length:7},(_,i)=>({key:'n:'+(i+1),side:'npo',base:32}));
  for(let rotation=0;rotation<4;rotation++){
    const layout=c.maps.geometry('13',b,rotation);
    const targets=c.maps.placementTargets('13',b,layout,roster,{});
    a.equal(Object.keys(targets).length,7);
    for(const p of Object.values(targets)){
      const {x,y}=c.maps.imagePoint(layout,b,p);
      a(x-p.r*990/(rotation%2?660:900)>=535);
      a(x<737||y<330||y>600);
    }
  }
}
