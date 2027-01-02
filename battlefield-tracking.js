'use strict';
function trackingCore(){
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const bounded=(v,a,b)=>Math.max(a,Math.min(b,v));
  const inside=(p,b)=>p.x>=b.x0&&p.x<=b.x1&&p.y>=b.y0&&p.y<=b.y1;
  const trackingGrid=13,searchGrid=7;
  // Normalize modest global auto-exposure and white-balance changes before
  // comparing pixels. A local motion limit prevents a moving model being
  // hidden by the much larger area of stationary background.
  function stableImage(a,b,w,h){
    if(!a||!b||a.length!==b.length||a.length!==w*h*4||!w||!h)return false;
    const hist=()=>Array.from({length:3},()=>new Uint32Array(256)),ha=hist(),hb=hist(),count=w*h;
    for(let i=0;i<a.length;i+=4)for(let c=0;c<3;c++){ha[c][a[i+c]]++;hb[c][b[i+c]]++;}
    function percentile(h,f){
      let n=0;for(let v=0;v<256;v++){n+=h[v];if(n>=count*f)return v;}return 255;
    }
    const gains=[],offsets=[];
    for(let c=0;c<3;c++){
      const am=percentile(ha[c],.5),bm=percentile(hb[c],.5);
      const ar=percentile(ha[c],.8)-percentile(ha[c],.2),br=percentile(hb[c],.8)-percentile(hb[c],.2);
      const gain=ar>=25&&br>=25?bounded(br/ar,.8,1.25):1;
      gains.push(gain);offsets.push(bounded(bm-am*gain,-32,32));
    }
    let sum=0,changed=0;
    const tiles=12,area=new Uint32Array(tiles*tiles),motion=new Uint32Array(tiles*tiles);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4,t=Math.floor(y*tiles/h)*tiles+Math.floor(x*tiles/w);
      let d=0;for(let c=0;c<3;c++)d+=Math.abs(b[i+c]-bounded(a[i+c]*gains[c]+offsets[c],0,255))/3;
      sum+=d;area[t]++;
      if(d>30){changed++;motion[t]++;}
    }
    return sum/count<8&&changed/count<.012&&motion.every((n,t)=>n<=Math.max(3,area[t]*.12));
  }
  function physical(p,b){return {x:(p.x-b.x0)/(b.x1-b.x0)*b.width,y:(p.y-b.y0)/(b.y1-b.y0)*b.height};}
  // A small uncertainty band avoids deciding measurements at the exact threshold.
  function rangeSnapshot(board,positions,models){
    if(!board)return null;
    const result={};
    for(const m of models){
      const p=positions[m.key];
      if(p&&Number.isFinite(m.base)&&m.base>0)result[m.key]={...physical(p,board),r:m.base/50.8};
    }
    return result;
  }
  function withinRange(snapshot,a,b,inches){
    const first=snapshot?.[a],second=snapshot?.[b];
    if(!first||!second||a===b||!Number.isFinite(inches)||inches<0)return null;
    const edge=Math.max(0,dist(first,second)-first.r-second.r);
    if(!Number.isFinite(edge)||Math.abs(edge-inches)<=.10)return null;
    return edge<inches;
  }
  function imagePoint(p,b){return {x:b.x0+p.x/b.width*(b.x1-b.x0),y:b.y0+p.y/b.height*(b.y1-b.y0)};}
  function segmentDistance(p,a,b){
    const dx=b.x-a.x,dy=b.y-a.y,d=dx*dx+dy*dy;
    const t=d?bounded(((p.x-a.x)*dx+(p.y-a.y)*dy)/d,0,1):0;
    return dist(p,{x:a.x+t*dx,y:a.y+t*dy});
  }
  function centerTemplate(out){
    let mean=0;for(let i=0;i<out.length;i+=3)mean+=out[i];
    mean/=out.length/3;
    for(let i=0;i<out.length;i+=3)out[i]-=mean;
    return out;
  }
  function patch(data,w,h,p,r,angle=0,grid=trackingGrid){
    const out=[],cos=Math.cos(angle),sin=Math.sin(angle),half=(grid-1)/2,scale=r/half;
    for(let y=-half;y<=half;y++)for(let x=-half;x<=half;x++){
      const xx=Math.round(p.x+(x*cos-y*sin)*scale),yy=Math.round(p.y+(x*sin+y*cos)*scale);
      if(xx<0||yy<0||xx>=w||yy>=h)return null;
      const i=(yy*w+xx)*4;
      out.push((data[i]+data[i+1]+data[i+2])/3,data[i]-data[i+1],data[i+2]-data[i+1]);
    }
    return centerTemplate(out);
  }
  function searchTemplate(template){
    if(!template)return null;
    // The 13×13 template contains the old 7×7 sample points exactly.
    // Recenter the subsampled luminance for the fast first-pass search.
    const out=[],stride=(trackingGrid-1)/(searchGrid-1);
    for(let y=0;y<trackingGrid;y+=stride)for(let x=0;x<trackingGrid;x+=stride){
      const i=(y*trackingGrid+x)*3;out.push(template[i],template[i+1],template[i+2]);
    }
    return centerTemplate(out);
  }
  function matchScore(a,b){
    if(!a||!b||a.length!==b.length)return Infinity;
    let s=0;for(let i=0;i<a.length;i+=3)s+=Math.abs(a[i]-b[i])+.45*(Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]));
    return s/a.length;
  }
  // Use the previous photograph, not just activation bookkeeping: a model
  // can move during a reaction or an event, and a rotated base can look different.
  function motionMap(before,data,w,h,local=false,chromatic=false,adaptive=false){
    if(!before||before.length!==data.length)return null;
    const offsets=[],gains=[],sampleStep=adaptive?Math.max(19,Math.ceil(w*h/20000)):19;
    const percentile=(values,p)=>values[Math.floor((values.length-1)*p)];
    for(let c=0;c<3;c++){
      let gain=1;
      if(adaptive){
        const a=[],b=[];for(let i=c;i<data.length;i+=4*sampleStep){a.push(before[i]);b.push(data[i]);}
        a.sort((x,y)=>x-y);b.sort((x,y)=>x-y);
        const ar=percentile(a,.8)-percentile(a,.2),br=percentile(b,.8)-percentile(b,.2);
        if(ar>=20&&br>=20)gain=bounded(br/ar,.8,1.25);
      }
      const samples=[];for(let i=c;i<data.length;i+=4*sampleStep)samples.push(data[i]-before[i]*gain);
      samples.sort((a,b)=>a-b);offsets.push(samples[Math.floor(samples.length/2)]);gains.push(gain);
    }
    const difference=adaptive?(i,j)=>Math.max(
      Math.abs(data[i]-bounded(before[j]*gains[0]+offsets[0],0,255)),
      Math.abs(data[i+1]-bounded(before[j+1]*gains[1]+offsets[1],0,255)),
      Math.abs(data[i+2]-bounded(before[j+2]*gains[2]+offsets[2],0,255))
    ):(i,j)=>{
      const a=Math.abs(data[i]-before[j]-offsets[0]),b=Math.abs(data[i+1]-before[j+1]-offsets[1]),c=Math.abs(data[i+2]-before[j+2]-offsets[2]);
      return chromatic?Math.max(a,b,c):(a+b+c)/3;
    };
    let threshold=chromatic?22:local?15:24,shiftX=0,shiftY=0;
    if(adaptive){
      // Small calibration/camera jitter moves the entire photograph, not a
      // single miniature. Register the before image against the stationary
      // board before looking for weak changes. Ignore large local outliers.
      const limit=Math.max(1,Math.min(3,Math.round(Math.max(w,h)/600))),spacing=Math.max(5,Math.round(Math.sqrt(w*h/2500)));
      const registration=(dx,dy)=>{
        let sum=0,count=0;
        for(let y=limit;y<h-limit;y+=spacing)for(let x=limit;x<w-limit;x+=spacing){
          sum+=Math.min(30,difference((y*w+x)*4,((y+dy)*w+x+dx)*4));count++;
        }
        return sum/Math.max(1,count);
      };
      const zero=registration(0,0);let best=zero;
      if(zero>1){
        for(let dy=-limit;dy<=limit;dy++)for(let dx=-limit;dx<=limit;dx++){
          if(!dx&&!dy)continue;
          const score=registration(dx,dy);
          if(score<best){best=score;shiftX=dx;shiftY=dy;}
        }
        if(zero-best<Math.max(.5,zero*.18))shiftX=shiftY=0;
      }
      const noise=[];
      for(let i=0;i<data.length;i+=4*sampleStep){
        const x=i/4%w+shiftX,y=Math.floor(i/4/w)+shiftY;
        if(x>=0&&x<w&&y>=0&&y<h)noise.push(difference(i,(y*w+x)*4));
      }
      noise.sort((a,b)=>a-b);threshold=Math.max(6,percentile(noise,.85)*1.35+4);
    }
    const stride=w+1,integral=new Uint32Array(stride*(h+1));
    for(let y=0;y<h;y++){
      let row=0;
      for(let x=0;x<w;x++){
        const i=(y*w+x)*4,xx=x+shiftX,yy=y+shiftY;
        if(xx<0||xx>=w||yy<0||yy>=h){integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+row;continue;}
        const j=(yy*w+xx)*4,direct=difference(i,j);let delta=direct;
        // Ignore a one-pixel mismatch along printed tile and wall edges. A
        // moved base changes an area, not just the edge of a stationary tile.
        if(local&&delta>(adaptive?threshold:15)){for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          if(xx+dx>=0&&xx+dx<w&&yy+dy>=0&&yy+dy<h)delta=Math.min(delta,difference(i,j+(dy*w+dx)*4));
        }}
        if(adaptive)delta=.4*direct+.6*delta;
        row+=delta>threshold?1:0;integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+row;
      }
    }
    return (p,r)=>{
      const x0=bounded(Math.floor(p.x-r),0,w),y0=bounded(Math.floor(p.y-r),0,h),x1=bounded(Math.ceil(p.x+r+1),0,w),y1=bounded(Math.ceil(p.y+r+1),0,h);
      return (integral[y1*stride+x1]-integral[y0*stride+x1]-integral[y1*stride+x0]+integral[y0*stride+x0])/Math.max(1,(x1-x0)*(y1-y0));
    };
  }
  function rotatedTemplates(template,grid=trackingGrid){
    if(!template)return [];
    const variants=[template];
    for(let turn=1;turn<4;turn++){
      const last=variants.at(-1),rotated=[];
      for(let y=0;y<grid;y++)for(let x=0;x<grid;x++){const i=((grid-1-x)*grid+y)*3;rotated.push(last[i],last[i+1],last[i+2]);}
      variants.push(rotated);
    }
    return variants;
  }
  function nativeGrid(detail,w,h){
    // Match detail only when both calibrated photographs have genuine
    // additional resolution. The lower-resolution capture sets the limit.
    const images=[detail?.previous,detail?.current];
    if(images.some(im=>!im||im.width<=w||im.height<=h||im.data?.length!==im.width*im.height*4||Math.abs(im.width/w-im.height/h)>.02))return trackingGrid;
    const scale=Math.min(...images.flatMap(im=>[im.width/w,im.height/h]));
    return Math.min(31,2*Math.floor(6*scale)+1);
  }
  function nativePatch(im,w,h,p,r,angle,grid){
    const sx=im.width/w,sy=im.height/h;
    return patch(im.data,im.width,im.height,{x:p.x*sx,y:p.y*sy},r*sx,angle,grid);
  }
  // Compare actual camera pixels before downsampling. A metallic/red detail
  // can change a channel substantially while its averaged luminance barely
  // changes. Only use matching native rasters, never interpolated evidence.
  function nativeMotion(detail,w,h,adaptive=false){
    const a=detail?.previous,b=detail?.current;
    if(!a||!b||a.data?.length!==a.width*a.height*4||b.data?.length!==b.width*b.height*4||a.width!==b.width||a.height!==b.height||a.width<=w||a.height<=h||
      Math.abs(a.width/w-a.height/h)>.02)return null;
    const motion=motionMap(a.data,b.data,b.width,b.height,true,true,adaptive);
    return motion?(p,r)=>motion({x:p.x*b.width/w,y:p.y*b.height/h},r*b.width/w):null;
  }
  // If the base rim blends into the tabletop, use the spatial extent of the
  // changed pixels instead. Cluster the change into separate regions and
  // estimate the centre of a compact base-sized region, excluding the old
  // position and stationary models. Always require review of a detected move.
  function pixelDestination(motion,board,prior,r,claimed,blocked){
    if(!motion||motion(prior,r)<.09)return null;
    const step=Math.max(1,Math.round(r/6)),cols=Math.ceil((board.x1-board.x0)/step),rows=Math.ceil((board.y1-board.y0)/step);
    const weights=new Float32Array(cols*rows),visited=new Uint8Array(cols*rows),regions=[];
    const point=i=>({x:board.x0+(i%cols+.5)*step,y:board.y0+(Math.floor(i/cols)+.5)*step});
    for(let i=0;i<weights.length;i++){
      const p=point(i);
      if(dist(p,prior)<r*1.45||claimed.some(c=>dist(p,c)<c.r))continue;
      const change=motion(p,step*.65);
      if(change>=.30)weights[i]=change;
    }
    for(let i=0;i<weights.length;i++){
      if(!weights[i]||visited[i])continue;
      const queue=[i];visited[i]=1;
      let mass=0,sx=0,sy=0,minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
      for(let k=0;k<queue.length;k++){
        const index=queue[k],p=point(index),weight=weights[index];
        mass+=weight;sx+=p.x*weight;sy+=p.y*weight;
        minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);
        const x=index%cols,y=Math.floor(index/cols);
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const xx=x+dx,yy=y+dy,n=yy*cols+xx;
          if(xx>=0&&xx<cols&&yy>=0&&yy<rows&&weights[n]&&!visited[n]){visited[n]=1;queue.push(n);}
        }
      }
      const p={x:sx/mass,y:sy/mass},width=maxX-minX+step,height=maxY-minY+step,area=queue.length*step*step;
      // Exclude thin wall edges, tiny reflections, diffuse hand shadows and
      // the old model's disappearance. A distant compact change still needs
      // evidence around its centre, not merely a predicted waypoint.
      if(area<Math.PI*r*r*.28||area>Math.PI*r*r*2.6||Math.min(width,height)<r*.75||Math.max(width,height)>r*3.2||
        Math.max(width,height)>Math.min(width,height)*2.3||dist(p,prior)<r*1.9||
        p.x<board.x0+r||p.x>board.x1-r||p.y<board.y0+r||p.y>board.y1-r||
        claimed.some(c=>dist(p,c)<(c.r+r)*.85)||blocked(p,r))continue;
      const near=motion(p,r),center=motion(p,r*.55),wide=motion(p,r*1.8);
      if(near>=.16&&center>=.14&&near-wide>=.045)regions.push(p);
    }
    // Do not turn two plausible changed regions into a confident identity.
    return regions.length===1?{position:regions[0]}:regions.length>1?{ambiguous:true}:null;
  }
  function pixelMove(before,data,w,h,board,prior,r,claimed,blocked,detail){
    // Never resolve an ambiguous coarse change simply by lowering the
    // threshold or falling back to a different raster.
    const coarse=pixelDestination(motionMap(before,data,w,h,true,true),board,prior,r,claimed,blocked);
    return coarse||pixelDestination(nativeMotion(detail,w,h),board,prior,r,claimed,blocked);
  }
  // Recovery for weak, fragmented or overlapping before/after changes.
  // This uses the footprint of the difference, not a miniature template.
  function recoverPixelMotion(motion,board,prior,r,claimed,blocked){
    if(!motion||motion(prior,r)<.035)return null;
    const step=Math.max(1,Math.round(r/8)),cols=Math.ceil((board.x1-board.x0)/step),rows=Math.ceil((board.y1-board.y0)/step);
    const weights=new Float32Array(cols*rows),visited=new Uint8Array(cols*rows),clusters=[];
    const point=i=>({x:board.x0+(i%cols+.5)*step,y:board.y0+(Math.floor(i/cols)+.5)*step});
    const legal=p=>p.x>=board.x0+r&&p.x<=board.x1-r&&p.y>=board.y0+r&&p.y<=board.y1-r&&
      !claimed.some(c=>dist(c,p)<(c.r+r)*.85)&&!blocked(p,r);
    // Join nearby pieces of a single change even when the base and a weapon
    // are separated by unchanged floor-coloured pixels. Do not join across
    // an entire base diameter.
    const link=Math.max(1,Math.min(3,Math.ceil(r*.23/step)));
    for(let i=0;i<weights.length;i++){
      const p=point(i);
      if(claimed.some(c=>dist(p,c)<c.r))continue;
      const change=motion(p,step*.65);if(change>=.20)weights[i]=Math.min(1,change+.2);
    }
    for(let i=0;i<weights.length;i++){
      if(!weights[i]||visited[i])continue;
      const queue=[i];visited[i]=1;
      let mass=0,sx=0,sy=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,nearOld=false;
      for(let k=0;k<queue.length;k++){
        const index=queue[k],p=point(index),weight=weights[index];
        mass+=weight;sx+=p.x*weight;sy+=p.y*weight;
        minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);
        if(dist(prior,p)<r*1.05)nearOld=true;
        const x=index%cols,y=Math.floor(index/cols);
        for(let dy=-link;dy<=link;dy++)for(let dx=-link;dx<=link;dx++){
          const xx=x+dx,yy=y+dy,n=yy*cols+xx;
          if(xx>=0&&xx<cols&&yy>=0&&yy<rows&&weights[n]&&!visited[n]){visited[n]=1;queue.push(n);}
        }
      }
      const center={x:sx/mass,y:sy/mass},width=maxX-minX+step,height=maxY-minY+step,area=mass*step*step;
      if(area>=Math.PI*r*r*.045)clusters.push({center,width,height,area,queue,nearOld});
    }
    const compact=c=>c.area>=Math.PI*r*r*.12&&c.area<=Math.PI*r*r*2.8&&Math.min(c.width,c.height)>=r*.45&&
      Math.max(c.width,c.height)<=r*3.25&&Math.max(c.width,c.height)<=Math.min(c.width,c.height)*3;
    const distant=clusters.filter(c=>!c.nearOld&&compact(c)&&legal(c.center)&&dist(c.center,prior)>r*1.25&&
      motion(c.center,r)>=.065&&motion(c.center,r)-motion(c.center,r*1.8)>=.025);
    if(distant.length>1)return {ambiguous:true};
    // Overlapping old/new bases share one change footprint. For a translated
    // footprint, its change centroid lies midway between the two positions.
    // Require real departure and arrival evidence on opposite sides before
    // proposing the reflection of the old centre across that centroid.
    const related=clusters.filter(c=>c.nearOld||dist(c.center,prior)<r*1.65);
    let mass=0,sx=0,sy=0,short=null;
    const cells=related.flatMap(c=>c.queue);
    if(cells.length&&related.every(c=>c.width<=r*4&&c.height<=r*4)){
      for(const i of cells){const p=point(i),v=weights[i];mass+=v;sx+=p.x*v;sy+=p.y*v;}
      const p={x:2*sx/mass-prior.x,y:2*sy/mass-prior.y},d=dist(p,prior);
      if(d>=Math.max(2,r*.25)&&d<=r*2.15&&legal(p)&&mass*step*step>=Math.PI*r*r*.13&&mass*step*step<=Math.PI*r*r*3){
        const ux=(p.x-prior.x)/d,uy=(p.y-prior.y)/d;
        let departed=0,arrived=0,outside=0;
        for(const i of cells){const q=point(i),dx=q.x-prior.x,dy=q.y-prior.y,v=weights[i]*step*step;
          const along=dx*ux+dy*uy,across=Math.abs(dx*uy-dy*ux);
          if(across>r*.95||along < -r*1.3||along>d+r*1.3){outside+=v;continue;}
          if(along < -r*.30)departed+=v;
          if(along > Math.max(r*.65,d+r*.22))arrived+=v;
        }
        const minimum=Math.PI*r*r*.025;
        if(departed>=minimum&&arrived>=minimum&&Math.min(departed,arrived)>=Math.max(departed,arrived)*.16&&outside<mass*step*step*.25)short=p;
      }
    }
    if(distant.length&&short&&dist(distant[0].center,short)>r)return {ambiguous:true};
    const position=distant[0]?.center||short;
    return position?{position}:null;
  }
  // With one known mover, the old appearance is not its identity. Rotation,
  // lighting and a different printed tile change the appearance template.
  // Use the actual new base rim plus localized before/after evidence instead.
  function locateMovement(before,data,w,h,board,prior,claimed,blocked,expected=null,detail=null){
    const r=Math.max(5,Math.round(prior.r||7)),motion=motionMap(before,data,w,h,true);
    if(!motion||motion(prior,r)<.09)return null;
    const legal=p=>p.x>=board.x0+r&&p.x<=board.x1-r&&p.y>=board.y0+r&&p.y<=board.y1-r&&
      dist(prior,p)>r*.55&&!claimed.some(c=>dist(c,p)<(c.r+r)*.85)&&!blocked(p,r);
    // Demand concentrated changed pixels at the new base, not a lighting
    // shift, a wall edge, or an unchanged miniature already at the waypoint.
    function evidence(p){
      const near=motion(p,r),center=motion(p,r*.55),wide=motion(p,r*1.8);
      return near>=.13&&center>=.10&&near-wide>=.045&&legal(p)?near+center*.35:0;
    }
    const snapping=snapCore();
    function fitted(seed,guided=false){
      const coarse=snapping.snap(data,w,h,seed,r);
      // Refine a plausible changed base at the camera's actual resolution;
      // if the coarse image missed its rim, try native detail near the seed.
      const fine=(coarse&&evidence(coarse)||evidence(seed))?snapping.snapDetail(detail,w,h,coarse||seed,r):null;
      const hit=fine&&evidence(fine)&&(!coarse||dist(fine,coarse)<=r*.7)?fine:coarse;
      // In a board-wide search the disappearance blob is not a destination.
      // Short planned moves may overlap the old base, but require the hint.
      if(!hit||!evidence(hit)||(!guided&&dist(hit,prior)<r*1.45))return null;
      return {x:hit.x,y:hit.y,r,template:patch(data,w,h,hit,r)};
    }
    // The app already supplied the NPO's intended destination. Start there,
    // but fit the photographed base; never project the waypoint as a position.
    if(expected&&Number.isFinite(expected.x)&&Number.isFinite(expected.y)){
      const hit=fitted(expected,true);
      if(hit&&dist(hit,expected)<=r*1.3)return hit;
    }
    // A player has no predicted destination, and a tabletop NPO can finish
    // somewhere other than the suggested point. Search distinctive new
    // motion regions; reject when two separate photographed bases qualify.
    const candidates=[],step=Math.max(2,Math.round(r/3));
    for(let y=Math.ceil(board.y0+r);y<=board.y1-r;y+=step)
      for(let x=Math.ceil(board.x0+r);x<=board.x1-r;x+=step){
        const p={x,y},score=evidence(p);
        if(score&&dist(p,prior)>=r*1.45)candidates.push({...p,score});
      }
    candidates.sort((a,b)=>b.score-a.score);
    const seeds=[];
    for(const c of candidates){
      if(seeds.every(p=>dist(p,c)>r*1.6))seeds.push(c);
      if(seeds.length>=6)break;
    }
    const hits=[];
    for(const seed of seeds){
      const hit=fitted(seed);
      if(hit&&hits.every(p=>dist(p,hit)>r*1.3))hits.push(hit);
      if(hits.length>1)return null;
    }
    return hits[0]||null;
  }
  // Ignore only the recorded panel changes in the difference image. Keep
  // original photos for terrain checks, base fitting and the recap.
  function maskPanels(before,after,w,h,board,doors,scale=1){
    if(!before||before.length!==after.length||!doors.length)return before;
    const out=before.slice(),pad=.42*(board.x1-board.x0)/board.width*scale;
    for(const door of doors){
      const [a,b]=door.access.map(p=>({x:p.x*scale,y:p.y*scale}));
      const x0=Math.max(0,Math.floor(Math.min(a.x,b.x)-pad)),x1=Math.min(w-1,Math.ceil(Math.max(a.x,b.x)+pad));
      for(let y=Math.max(0,Math.floor(Math.min(a.y,b.y)-pad));y<=Math.min(h-1,Math.ceil(Math.max(a.y,b.y)+pad));y++)
        for(let x=x0;x<=x1;x++)if(segmentDistance({x,y},a,b)<=pad){
          const i=(y*w+x)*4;out.set(after.subarray(i,i+4),i);
        }
    }
    return out;
  }
  // A changed circle can be uncovered floor. Reject a bright, nearly
  // uniform interior where strong detail just disappeared.
  function exposedFloor(before,data,w,h,p,r){
    const step=Math.max(1,Math.floor(r/5)),span=Math.floor(r*.5);
    let count=0,sum=0,squares=0,old=0,oldSquares=0;
    for(let y=Math.round(p.y)-span;y<=Math.round(p.y)+span;y+=step)
      for(let x=Math.round(p.x)-span;x<=Math.round(p.x)+span;x+=step){
        if(x<0||x>=w||y<0||y>=h)continue;
        const i=4*(y*w+x),a=(before[i]+before[i+1]+before[i+2])/3,b=(data[i]+data[i+1]+data[i+2])/3;
        count++;sum+=b;squares+=b*b;old+=a;oldSquares+=a*a;
      }
    return sum-old>count*30&&squares/count-(sum/count)**2<64&&oldSquares/count-(old/count)**2>324;
  }
  function track(old,data,w,h,board,roster,changed,before=null,blocked=()=>false,onlyKey=null,expected=null,detail=null,doors=[]){
    if(onlyKey&&before){
      before=maskPanels(before,data,w,h,board,doors);
      const a=detail?.previous,b=detail?.current;
      if(doors.length&&a&&b&&a.width===b.width&&a.height===b.height)
        detail={...detail,previous:{...a,data:maskPanels(a.data,b.data,a.width,a.height,board,doors,a.width/w)}};
      const terrainBlocked=blocked;
      blocked=(p,r)=>terrainBlocked(p,r)||(old[onlyKey]&&dist(p,old[onlyKey])>r*1.45&&exposedFloor(before,data,w,h,p,r));
    }
    const results={},claimed=[],motion=motionMap(before,data,w,h);
    const fineGrid=nativeGrid(detail,w,h),hasDetail=fineGrid>trackingGrid;
    const live=roster.filter(m=>old[m.key]);
    const moved=m=>Boolean(motion&&motion(old[m.key],old[m.key].r||7)>.15);
    // Lock unchanged identities before searching for a moved miniature. This
    // prevents an identical-looking model from stealing a stationary model's base.
    // A completed movement identifies exactly which operative can have moved.
    // Reserve every other confirmed location before searching the changed pixels.
    // For ordinary aligned scans, reserve stationary bases before *any*
    // appearance searches. A confirmed location remains valid even when
    // the terrain mask overlaps it or a nearby model changes the outer patch.
    const registered=onlyKey?null:motionMap(before,data,w,h,true,true,true);
    let fineMotion;
    function stationary(prior){
      if(!registered)return false;
      const r=Math.max(4,prior.r||7);
      if(registered(prior,r*.55)>.10||registered(prior,r)>.20)return false;
      // Changes averaged away in the tactical raster still count when real
      // native pixels differ. Avoid constructing a native motion map unless
      // the high-resolution appearance actually changed.
      if(hasDetail){
        const a=nativePatch(detail.previous,w,h,prior,r,0,fineGrid),b=nativePatch(detail.current,w,h,prior,r,0,fineGrid);
        if(a&&b&&matchScore(a,b)>9){
          if(fineMotion===undefined)fineMotion=nativeMotion(detail,w,h,true);
          if(fineMotion&&(fineMotion(prior,r*.55)>.10||fineMotion(prior,r)>.20))return false;
        }
      }
      return true;
    }
    for(const m of live){
      const prior=old[m.key];
      if(onlyKey?m.key===onlyKey:!stationary(prior))continue;
      results[m.key]=onlyKey?{...prior}:{...prior,template:patch(data,w,h,prior,prior.r||7)||prior.template};
      claimed.push(results[m.key]);
    }
    const ordered=live.filter(m=>!results[m.key]&&(!onlyKey||m.key===onlyKey)).sort((a,b)=>Number(motion?moved(a):changed.has(a.key))-Number(motion?moved(b):changed.has(b.key)));
    for(const m of ordered){
      const prior=old[m.key],radius=Math.max(4,Math.round(prior.r||7)),hasMotion=moved(m);
      if(onlyKey){
        const hit=locateMovement(before,data,w,h,board,prior,claimed,blocked,expected,detail?.current);
        if(hit){results[m.key]=hit;claimed.push(hit);continue;}
        // The actor's identity is already known. If rim fitting fails, the
        // difference between the two photographs can identify its destination.
        const r=Math.max(5,radius),change=pixelMove(before,data,w,h,board,prior,r,claimed,blocked,detail);
        if(change?.ambiguous){results[m.key]=null;continue;}
        let p=change?.position;
        if(!p){
          const recovered=recoverPixelMotion(motionMap(before,data,w,h,true,true,true),board,prior,r,claimed,blocked)||
            recoverPixelMotion(nativeMotion(detail,w,h,true),board,prior,r,claimed,blocked);
          if(recovered?.ambiguous){results[m.key]=null;continue;}
          p=recovered?.position;
          if(p){
            const snapping=snapCore(),fit=snapping.snapDetail(detail?.current,w,h,p,r)||snapping.snap(data,w,h,p,r);
            if(fit&&dist(fit,p)<=r*.35&&dist(fit,prior)>=Math.max(2,r*.25)&&!blocked(fit,r)&&!claimed.some(c=>dist(c,fit)<(c.r+r)*.85))p=fit;
          }
        }
        if(p){results[m.key]={x:p.x,y:p.y,r,template:patch(data,w,h,p,r)};claimed.push(results[m.key]);continue;}
        // A known actor must have genuine departure/arrival evidence. Never
        // substitute an appearance match on unrelated scenery or a lookalike.
        results[m.key]=null;continue;
      }
      const broad=changed.has(m.key)||hasMotion,step=broad?3:1;
      const max=broad?(motion?Math.max(w,h):Math.max(w,h)*.42):Math.max(8,radius*1.5);
      const templates=broad?rotatedTemplates(prior.template):[prior.template];
      const fastTemplates=broad?templates.map(searchTemplate):templates;
      const finePrior=hasDetail?nativePatch(detail.previous,w,h,prior,radius,0,fineGrid):null;
      const fineTemplates=finePrior?(broad?rotatedTemplates(finePrior,fineGrid):[finePrior]):[];
      const eligible=p=>p.x>=board.x0+radius&&p.x<=board.x1-radius&&p.y>=board.y0+radius&&p.y<=board.y1-radius&&
        !claimed.some(c=>dist(c,p)<(c.r+radius)*.75)&&(!hasMotion||motion(p,radius)>.10)&&!blocked(p,radius);
      function score(p,fast=false){
        const grid=fast?searchGrid:trackingGrid,variants=fast?fastTemplates:templates;
        const sample=patch(data,w,h,p,radius,0,grid);
        let best=Infinity;
        for(const template of variants)best=Math.min(best,matchScore(template,sample));
        // Also sample diagonal orientations when the photograph indicates motion.
        // Real tabletop rotations need not be exact quarter-turns.
        if(hasMotion){
          const diagonal=patch(data,w,h,p,radius,Math.PI/4,grid);
          for(const template of variants)best=Math.min(best,matchScore(template,diagonal));
        }
        if(!fast&&fineTemplates.length){
          const sample=nativePatch(detail.current,w,h,p,radius,0,fineGrid);
          let fine=Infinity;
          for(const template of fineTemplates)fine=Math.min(fine,matchScore(template,sample));
          if(hasMotion){
            const diagonal=nativePatch(detail.current,w,h,p,radius,Math.PI/4,fineGrid);
            for(const template of fineTemplates)fine=Math.min(fine,matchScore(template,diagonal));
          }
          // High-resolution evidence dominates the final identity decision;
          // retain a little downsampled evidence to reduce sensitivity to glare.
          best=.2*best+.8*fine;
        }
        return best+(broad?0:dist(p,prior)*.28);
      }
      let candidates=[];
      for(let y=Math.max(board.y0+radius,prior.y-max);y<=Math.min(board.y1-radius,prior.y+max);y+=step)
        for(let x=Math.max(board.x0+radius,prior.x-max);x<=Math.min(board.x1-radius,prior.x+max);x+=step){
          const p={x,y};if(!eligible(p))continue;
          const value=score(p,broad);if(Number.isFinite(value))candidates.push({x,y,score:value});
        }
      candidates.sort((a,b)=>a.score-b.score);
      if(step>1){
        const seeds=[];
        for(const c of candidates){if(seeds.every(p=>dist(p,c)>radius*.8))seeds.push(c);if(seeds.length>=12)break;}
        // Only shortlisted locations use the denser grid. Never mix coarse
        // and dense scores when deciding identity or rejecting lookalikes.
        candidates=[];
        const visited=new Set();
        for(const c of seeds)for(let dy=-step;dy<=step;dy++)for(let dx=-step;dx<=step;dx++){
          const p={x:c.x+dx,y:c.y+dy};if(!eligible(p))continue;
          const key=p.x+','+p.y;if(visited.has(key))continue;visited.add(key);
          const value=score(p);if(Number.isFinite(value))candidates.push({...p,score:value});
        }
        candidates.sort((a,b)=>a.score-b.score);
      }
      const best=candidates[0],second=best&&candidates.find(c=>dist(c,best)>radius*1.65);
      const confident=Boolean(best&&best.score<=9&&(!second||second.score-best.score>=1.1));
      if(confident){results[m.key]={x:best.x,y:best.y,r:radius,template:patch(data,w,h,best,radius)};claimed.push(results[m.key]);}
      else results[m.key]=null;
    }
    return results;
  }
  // Compare the confirmed board to a newly normalized photo. Local hatchway
  // changes invalidate terrain even if the overall board still matches.
  function compareBoard(before,after,w,h,positions={},doors=[],movingBases=[]){
    const offsets=[[],[],[]];
    for(let y=12;y<h-12;y+=13)for(let x=12;x<w-12;x+=13){
      if(Object.values(positions).some(p=>dist(p,{x,y})<(p.r||8)*2))continue;
      const i=(y*w+x)*4;for(let c=0;c<3;c++)offsets[c].push(after[i+c]-before[i+c]);
    }
    const correction=offsets.map(values=>bounded(values.sort((a,b)=>a-b)[Math.floor(values.length/2)]||0,-24,24));
    const pixelDelta=(x,y)=>{const i=(y*w+x)*4;return correction.reduce((sum,offset,c)=>sum+Math.abs(after[i+c]-before[i+c]-offset),0)/3;};
    let delta=0,count=0;
    for(let y=12;y<h-12;y+=13)for(let x=12;x<w-12;x+=13){
      if(Object.values(positions).some(p=>dist(p,{x,y})<(p.r||8)*2))continue;
      delta+=pixelDelta(x,y);count++;
    }
    const aligned=count>0&&delta/count<16;
    const changedDoors=doors.filter(d=>{
      let sum=0,n=0,changed=0;
      for(let y=Math.max(0,Math.round(d.y)-12);y<=Math.min(h-1,Math.round(d.y)+12);y+=2)
        for(let x=Math.max(0,Math.round(d.x)-12);x<=Math.min(w-1,Math.round(d.x)+12);x+=2){
          // A miniature entering/leaving a doorway is not itself a hatchway change.
          if(movingBases.some(p=>dist(p,{x,y})<=(p.r||8)*1.4))continue;
          const diff=pixelDelta(x,y);sum+=diff;n++;if(diff>35)changed++;
        }
      return n>0&&(sum/n>18||changed/n>.2);
    });
    return {aligned,terrainStable:aligned&&!changedDoors.length};
  }
  // Segment clearance checks keep both the grid edges and the simplified
  // movement overlay outside walls and the other models' bases.
  function segmentGap(a,b,c,d){
    const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
    if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)return 0;
    return Math.min(segmentDistance(a,c,d),segmentDistance(b,c,d),segmentDistance(c,a,b),segmentDistance(d,a,b));
  }
  function routeGrid(board,start,legal,strategic,max){
    const step=.5,cols=Math.ceil(board.width/step),rows=Math.ceil(board.height/step),nodes=[];
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)nodes.push({x:(x+.5)*step,y:(y+.5)*step});
    const edges=nodes.map(()=>[]),seeds=[];
    for(let i=0;i<nodes.length;i++){
      const p=nodes[i],x=i%cols,y=Math.floor(i/cols);
      if(dist(start,p)<=.9&&legal(start,p))seeds.push([i,dist(start,p)]);
      if(!strategic(p,p))continue;
      for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1]]){
        const nx=x+dx,ny=y+dy;if(nx<0||nx>=cols||ny>=rows)continue;
        const j=ny*cols+nx,q=nodes[j];if(!strategic(p,q))continue;
        const cost=dist(p,q),open=legal(p,q);
        // Closed hatchways may be future routes, never part of the current move.
        const edge={to:j,cost,open},back={...edge,to:i};edges[i].push(edge);edges[j].push(back);
      }
    }
    function search(initial,future,limit=Infinity){
      const distance=new Float64Array(nodes.length).fill(Infinity),prev=new Int32Array(nodes.length).fill(-1),heap=[];
      function push(item){let i=heap.length;heap.push(item);while(i){const j=(i-1)>>1;if(heap[j][1]<=item[1])break;heap[i]=heap[j];i=j;}heap[i]=item;}
      function pop(){const first=heap[0],last=heap.pop();if(heap.length){let i=0;while(2*i+1<heap.length){let j=2*i+1;if(j+1<heap.length&&heap[j+1][1]<heap[j][1])j++;if(heap[j][1]>=last[1])break;heap[i]=heap[j];i=j;}heap[i]=last;}return first;}
      for(const [i,d] of initial)if(d<distance[i]){distance[i]=d;push([i,d]);}
      while(heap.length){const [i,d]=pop();if(d!==distance[i]||d>limit)continue;
        for(const e of edges[i]){
          if(!e.open&&!future)continue;
          const v=d+e.cost+(e.open?0:1.5);
          if(v<=limit&&v<distance[e.to]-1e-8){distance[e.to]=v;prev[e.to]=i;push([e.to,v]);}
        }
      }
      return {distance,prev};
    }
    const reach=search(seeds,false,max);
    function path(i){
      const raw=[];for(let j=i;j>=0;j=reach.prev[j])raw.push(nodes[j]);raw.reverse();raw.unshift(start);
      const out=[start];let k=0;while(k<raw.length-1){let j=raw.length-1;while(j>k+1&&!legal(raw[k],raw[j]))j--;out.push(raw[j]);k=j;}return out;
    }
    return {nodes,seeds,reach,path,field:goals=>search(goals.map(i=>[i,0]),true)};
  }
  // Infer the path in inches using the confirmed board, never future openings.
  // Only the intermediate bends are stored. Photos supply both endpoints.
  function recapRoute({board,origin,end,base,walls,terrain,planned,turn,actionId}){
    const start=physical(origin,board),goal=physical(end,board),radius=(base||32)/50.8;
    const barriers=walls.map(w=>w.map(p=>physical(p,board)));
    const pieces=terrain.map(t=>({...physical(t,board),kind:t.kind,r:t.r*board.width/(board.x1-board.x0)}));
    const pads=pieces.filter(p=>p.kind==='teleport');
    if(turn>=2&&actionId!=='dash'&&pads.length===2&&pads.some((p,i)=>
      dist(start,p)<=p.r&&dist(goal,pads[1-i])<=pads[1-i].r))return {teleport:true};
    const obstacles=pieces.filter(t=>t.kind!=='teleport');
    // Allow for the measured base being flush against a wall in either photo.
    const clearance=(gap,margin)=>Math.max(.12,Math.min(margin,gap(start),gap(goal))-.01);
    const segments=barriers.map(([a,b])=>({a,b,r:clearance(p=>segmentDistance(p,a,b),radius+.06)}));
    for(const t of obstacles)t.limit=clearance(p=>dist(p,t),t.r*.65+radius);
    const clear=(a,b)=>b.x>=radius&&b.y>=radius&&b.x<=board.width-radius&&b.y<=board.height-radius&&
      !segments.some(w=>segmentGap(a,b,w.a,w.b)<w.r)&&!obstacles.some(t=>segmentDistance(t,a,b)<t.limit);
    const save=path=>({bends:path.slice(1,-1).map(p=>imagePoint(p,board))});
    if(planned?.length>1&&dist(physical(planned.at(-1),board),goal)<.5){
      const path=[start,...planned.slice(1,-1).map(p=>physical(p,board)),goal];
      if(path.slice(1).every((p,i)=>clear(path[i],p)))return save(path);
    }
    if(clear(start,goal))return {bends:[]};
    const grid=routeGrid(board,start,clear,clear,Infinity);
    let best=-1,length=Infinity;
    grid.nodes.forEach((p,i)=>{
      const tail=dist(p,goal),total=grid.reach.distance[i]+tail;
      if(tail<=.9&&total<length&&clear(p,goal)){best=i;length=total;}
    });
    if(best<0)return {blocked:true};
    const path=grid.path(best);
    while(path.length>1&&clear(path.at(-2),goal))path.pop();
    return save([...path,goal]);
  }
  function featureInReach(board,position,base,door){
    if(!board||!position||!Number.isFinite(base)||base<=0)return false;
    const p=physical(position,board),access=(door.access||[door,door]).map(q=>physical(q,board));
    return segmentDistance(p,...access)<=base/50.8+.93;
  }
  function inferTerrainFeature(board,position,base,doors,kind){
    const reachable=doors.filter(d=>(d.kind||'hatch')===kind&&(kind!=='breach'||!d.open)&&featureInReach(board,position,base,d));
    return reachable.length===1?reachable[0]:null;
  }
  // A rules check is deliberately three-valued: true, false, or uncertain.
  // A centre-to-centre distance alone cannot establish Control Range through a wall.
  function enemyControlRange({board,positions,models,walls=[],terrain=[],mapped=false,actorKey}){
    const actor=models.find(m=>m.key===actorKey),enemies=models.filter(m=>m.side!==actor?.side);
    if(!actor)return null;
    if(!enemies.length)return false;
    if(!board||!mapped)return null;
    const snapshot=rangeSnapshot(board,positions,models),a=snapshot[actorKey];
    if(!a)return null;
    const barriers=walls.map(w=>w.map(p=>physical(p,board)));
    const pads=terrain.filter(t=>t.kind==='teleport').map(t=>({...physical(t,board),r:t.r/(board.x1-board.x0)*board.width}));
    const tolerance=.15;
    // A continuous wall spanning both base projections separates every
    // possible top-down sight line. Door ends and corner cases stay manual.
    function separated(b,[p,q]){
      const dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy);
      if(!len)return false;
      const projection=u=>((u.x-p.x)*dx+(u.y-p.y)*dy)/len;
      const side=u=>((u.x-p.x)*dy-(u.y-p.y)*dx)/len;
      const sa=side(a),sb=side(b),pa=projection(a),pb=projection(b);
      return sa*sb<0&&Math.abs(sa)>=a.r-tolerance&&Math.abs(sb)>=b.r-tolerance
        &&Math.min(pa-a.r,pb-b.r)>tolerance&&Math.max(pa+a.r,pb+b.r)<len-tolerance;
    }
    let uncertain=false;
    for(const enemy of enemies){
      const b=snapshot[enemy.key];
      if(!b){uncertain=true;continue;}
      const edge=dist(a,b)-a.r-b.r;
      if(edge<-.15){uncertain=true;continue;}
      if(barriers.some(w=>separated(b,w)))continue;
      // Pad-edge contact is a special Control Range rule. Leave the
      // tolerance band around pad occupancy and contact to tabletop review.
      const padContact=pads.some(t=>dist(a,t)+a.r<=t.r+.05&&Math.abs(dist(b,t)-t.r-b.r)<=.12
        ||dist(b,t)+b.r<=t.r+.05&&Math.abs(dist(a,t)-t.r-a.r)<=.12);
      const padPossible=pads.some(t=>dist(a,t)<=t.r+.15&&Math.abs(dist(b,t)-t.r-b.r)<=.28
        ||dist(b,t)<=t.r+.15&&Math.abs(dist(a,t)-t.r-a.r)<=.28);
      if(edge>1+tolerance&&!padPossible)continue;
      if((edge<1-tolerance||padContact)&&!barriers.some(([p,q])=>segmentGap(a,b,p,q)<.12))return true;
      uncertain=true;
    }
    return uncertain?null:false;
  }
  function controlContacts(scene,actorKey){
    const actor=scene.models.find(m=>m.key===actorKey);
    if(!actor)return [];
    const snapshot=rangeSnapshot(scene.board,scene.positions,scene.models),a=snapshot?.[actorKey];
    if(!a)return [];
    return scene.models.filter(m=>m.side!==actor.side&&snapshot[m.key]).map(m=>{
      const b=snapshot[m.key],status=enemyControlRange({...scene,models:[actor,m],actorKey});
      return {key:m.key,status,distance:Math.max(0,dist(a,b)-a.r-b.r)};
    }).filter(m=>m.status!==false).sort((b,c)=>Number(c.status===true)-Number(b.status===true)||b.distance-c.distance);
  }
  // Range is measured from base edges. A borderline reading or a wall
  // obstructing the centre ray requires tabletop confirmation, not a guess.
  function targetingAssessment({board,positions,models,walls=[],mapped=false},actorKey,targetKey,range){
    const snapshot=rangeSnapshot(board,positions,models),a=snapshot?.[actorKey],b=snapshot?.[targetKey];
    if(!a||!b)return {status:'uncertain',distance:null,reason:'Position unconfirmed'};
    const distance=Math.max(0,dist(a,b)-a.r-b.r);
    if(Number.isFinite(range)&&distance>range+.10)return {status:'out',distance,reason:'Out of range'};
    if(Number.isFinite(range)&&Math.abs(distance-range)<=.10)return {status:'uncertain',distance,reason:'Verify range on tabletop'};
    if(mapped&&walls.some(w=>{const [p,q]=w.map(point=>physical(point,board));return segmentGap(a,b,p,q)<.12;}))
      return {status:'uncertain',distance,reason:'Verify visibility around terrain'};
    return {status:'eligible',distance,reason:'In range'};
  }
  // All coordinates and radii here are in inches. Only a wall end or
  // corner, or intervening light terrain, can protect the defender.
  function inCover(a,b,walls,terrain){
    const d=dist(a,b);
    if(d-a.r-b.r<=2)return false;
    const ux=(b.x-a.x)/d,uy=(b.y-a.y)/d;
    function intervenes(p,r){
      const x=p.x-a.x,y=p.y-a.y,along=x*ux+y*uy;
      if(along<=a.r||along>=d||dist(p,b)>b.r+1+r)return false;
      // Trace the fan from the shooter's nearest base edge to the target base.
      return Math.abs(x*uy-y*ux)<r+b.r*(along-a.r)/(d-a.r);
    }
    return walls.some(pair=>pair.some(p=>intervenes(p,0)))||
      terrain.some(t=>t.kind!=='teleport'&&intervenes(t,t.r));
  }
  // Compare available attacks against the actual target, including range,
  // armour and wounds. This estimate never changes combat dice or damage.
  function attackThreat(a,b,melee,cover){
    const profiles=melee?a.melee:a.ranged;
    let best=0;
    for(const p of profiles||[]){
      if(!melee&&dist(a.p,b.p)-a.r-b.r>p.range)continue;
      const critical=(7-p.critThreshold)/6,normal=Math.max(0,p.critThreshold-p.hit)/6;
      const hits=p.dice*(normal+critical);
      const defense=melee?0:Math.max(0,3-Math.max(0,p.ap-(b.id==='aegis'?1:0)));
      const retained=cover&&defense&&!p.ruleIds.includes('saturate')?1:0;
      const saves=retained+(defense-retained)*(7-(b.save||3))/6;
      const damage=Math.max(.1,hits-saves)*(normal*p.normal+critical*p.crit)/Math.max(.01,normal+critical);
      best=Math.max(best,damage/Math.max(1,b.wounds));
    }
    return best;
  }
  function plan({board,positions,models,walls=[],objectives=[],doors=[],futureWalls=null,terrain=[],mapped=false,actorKey=null,actionOrder,diagnostics=[],ignoreOrders=false,turn=1,controlRuling=null,preferShot=false}){
    const report=(code,message,actor=null,extra={})=>{diagnostics.push({code,message,actor:actor?.key||null,...extra});return null;};
    if(!board)return report('board','The playable board has not been calibrated.');
    if(!mapped)return report('terrain','Confirm the mission layout and hatchway states.');
    if(!models.length)return report('roster','No deployed operatives were supplied.');
    const missing=models.filter(m=>!positions[m.key]);
    if(missing.length)return report('positions','Missing positions: '+missing.map(m=>m.name||m.key).join(', ')+'.');
    const sizes=models.filter(m=>!Number.isFinite(m.base)||m.base<=0);
    if(sizes.length)return report('base','Base diameter needed: '+sizes.map(m=>m.name||m.key).join(', ')+'.');
    const units=models.map(m=>({...m,p:physical(positions[m.key],board),r:m.base/50.8}));
    const players=units.filter(m=>m.side==='player'),npos=units.filter(m=>m.side==='npo'),ready=npos.filter(m=>m.ready&&(!actorKey||m.key===actorKey));
    if(!players.length)return report('enemies','No living player operatives on the board.');
    if(!ready.length)return report('ready','No ready NPO is available for this activation.');
    const barriers=walls.map(w=>w.map(p=>physical(p,board)));
    const obj=objectives.map(p=>({...physical(p,board),label:p.label||'mission objective'}));
    const futureBarriers=(futureWalls||walls).map(w=>w.map(p=>physical(p,board)));
    const obstacles=terrain.map(t=>({...physical(t,board),kind:t.kind,r:t.r/(board.x1-board.x0)*board.width*(t.kind==='teleport'?1:.65)}));
    const closedDoors=doors.filter(d=>!d.open&&d.kind!=='breach').map(d=>({...physical(d,board),id:d.id,raw:d}));
    const pads=obstacles.filter(t=>t.kind==='teleport');
    const onPad=(u,t)=>dist(u.p,t)<=t.r;
    const edge=(a,b)=>Math.max(0,dist(a.p,b.p)-a.r-b.r);
    function clear(a,b,r=0,segments=barriers){
      return !segments.some(([s,t])=>segmentGap(a,b,s,t)<r+.12);
    }
    const visible=(a,b)=>clear(a.p,b.p,0);
    const padContact=(a,b)=>pads.some(t=>(onPad(a,t)&&Math.abs(dist(b.p,t)-t.r-b.r)<=.18||onPad(b,t)&&Math.abs(dist(a.p,t)-t.r-a.r)<=.18));
    const control=(a,b)=>(edge(a,b)<=.93||padContact(a,b))&&visible(a,b);
    const shooting=(a,b,from=a.p)=>a.canShoot&&(ignoreOrders||b.order==='Engage')&&clear(from,b.p,0)&&(!Number.isFinite(a.range)||Math.max(0,dist(from,b.p)-a.r-b.r)<=a.range-.12);
    function targets(a,kind,from=a.p){
      return players.filter(b=>kind==='fight'?control(a,b):shooting(a,b,from)).sort((b,c)=>b.wounds-c.wounds||dist(from,b.p)-dist(from,c.p)||Number(c.ready)-Number(b.ready));
    }
    const ranking=ready.map(a=>{
      const melee=targets(a,'fight'),enemies=melee.length?melee:targets(a,'shoot');
      const threatened=enemies[0],fight=melee.length>0;
      const covered=Boolean(threatened&&!fight&&inCover({...a.p,r:a.r},{...threatened.p,r:threatened.r},barriers,obstacles));
      const actions=threatened&&ready.length>1?actionOrder(a,fight):null;
      const allowed=!actions||Array.isArray(actions)&&actions.some(name=>String(name).toLowerCase().split(' ')[0]===(fight?'fight':'shoot'));
      const threat=threatened&&allowed?1+attackThreat(a,threatened,fight,covered):0;
      const exposed=players.some(b=>visible(a,b)&&!inCover({...b.p,r:b.r},{...a.p,r:a.r},barriers,obstacles));
      return {a,threat,exposed,distance:Math.min(...players.map(b=>edge(a,b))),objective:obj.length?Math.min(...obj.map(p=>dist(a.p,p))):Infinity};
    }).sort((b,c)=>c.threat-b.threat||Number(c.exposed)-Number(b.exposed)||b.distance-c.distance||b.objective-c.objective);
    // A candidate that requires a tabletop ruling must not prevent another ready NPO from acting.
    function evaluate(a){
    const skipped=[];
    // An operative may stand on a teleport pad and move off it normally.
    // Keep other pads out of automatic route suggestions until pad-specific
    // movement and teleportation are supported by the tactical planner.
    const startingPads=pads.filter(t=>onPad(a,t));
    const blockingTerrain=obstacles.filter(t=>!startingPads.includes(t));
    const clearOfStartingPad=p=>startingPads.every(t=>dist(p,t)>=t.r+a.r+.08);
    const ruling=controlRuling?.actor===a.key?controlRuling:null;
    const confirmedTarget=ruling?.target&&players.find(b=>b.key===ruling.target);
    const fightTargets=ruling?.outside?[]:confirmedTarget?[confirmedTarget]:targets(a,'fight');
    const inControl=Boolean(fightTargets.length);
    // Ask for an actual tabletop ruling instead of blocking the activation.
    const borderline=players.filter(b=>Math.abs(edge(a,b)-1)<.15&&visible(a,b));
    if(!ruling&&borderline.length&&!players.some(b=>control(a,b)&&!borderline.includes(b)))return report('control','Verify which enemy is within control range.',a,{targets:borderline.map(b=>b.key)});
    const priorities=actionOrder(a,inControl),order=Array.isArray(priorities)?[...priorities]:priorities;
    // A firing-position move reserved an AP for a shot. Recheck the real board
    // and prefer a legal shot, rather than spending that AP on another move.
    if(preferShot&&a.key===actorKey&&!inControl&&Array.isArray(order)){
      const index=order.findIndex(name=>String(name).toLowerCase().split(' ')[0]==='shoot');
      if(index>0)order.unshift(...order.splice(index,1));
    }
    const fightName=Array.isArray(order)&&order.find(name=>String(name).toLowerCase().split(' ')[0]==='fight');
    if(confirmedTarget&&fightName)return {actor:a.key,action:fightName,id:'fight',target:confirmedTarget.key,inControl:true,shootable:false,fightable:true,skipped};
    const canFollow=id=>a.ap>=2&&Array.isArray(order)&&order.some(name=>String(name).toLowerCase().split(' ')[0]===id);
    function legalSegment(from,to,chargeTarget=null,segments=barriers,allowedPad=null){
      if(to.x<a.r+.1||to.y<a.r+.1||to.x>board.width-a.r-.1||to.y>board.height-a.r-.1||!clear(from,to,a.r,segments))return false;
      if(blockingTerrain.some(t=>t!==allowedPad&&segmentDistance(t,from,to)<a.r+t.r+.08&&!(t.kind==='teleport'&&dist(from,t)>=a.r+t.r-.04&&dist(to,t)>=a.r+t.r+.08&&segmentDistance(t,from,to)>=dist(from,t)-.01)))return false;
      for(const b of units.filter(b=>b.key!==a.key)){
        if(segmentDistance(b.p,from,to)<a.r+b.r+.08)return false;
        if(b.side==='player'&&b.key!==chargeTarget?.key&&segmentDistance(b.p,from,to)<a.r+b.r+1.04)return false;
      }
      return true;
    }
    function result(grid,i,extra){
      const path=grid.path(i),distance=path.slice(1).reduce((v,p,j)=>v+dist(path[j],p),0);
      return {destination:imagePoint(path.at(-1),board),path:path.map(p=>imagePoint(p,board)),distance,...extra};
    }
    const canHatch=a.operatesHatches&&a.canOperateHatch!==false&&a.ap>=1&&!inControl;
    const hatchReach=(p,h)=>featureInReach(board,imagePoint(p,board),a.base,h.raw);
    function hatchAction(h){return {id:'operate-hatch',action:'Operate Hatch',terrainTarget:imagePoint(h,board),doorId:h.id,intent:'Open the highlighted hatchway. Confirm when it is open.'};}
    const holdingPad=pads.find(t=>!onPad(a,t)&&Math.abs(dist(a.p,t)-t.r-a.r)<=.18&&pads.some(other=>other!==t&&players.some(b=>onPad(b,other))));
    function teleport(kind){
      if(turn<2||pads.length!==2||!startingPads.length||!['reposition','charge','fall'].includes(kind))return null;
      const dest=pads.find(t=>!startingPads.includes(t));
      if(!dest||a.r>dest.r||units.some(b=>b.key!==a.key&&(onPad(b,dest)||dist(b.p,dest)<b.r+a.r+.08))||!clear(dest,dest,a.r))return null;
      const arrival={...a,p:dest},enemies=players.filter(b=>control(arrival,b));
      if(kind==='charge'?(inControl||!enemies.length):enemies.length||kind==='fall'&&!inControl||kind==='reposition'&&inControl)return null;
      const gap=u=>Math.min(...players.map(b=>edge(u,b)));
      if(kind==='reposition'&&!players.some(b=>shooting(a,b,dest)&&!shooting(a,b))&&gap(a)-gap(arrival)<3)return null;
      return {destination:imagePoint(dest,board),path:[],distance:null,teleport:true,target:kind==='charge'?enemies[0].key:null,intent:'Teleport directly to the highlighted empty pad. Do not trace a walking route.'};
    }
    function movement(kind){
      if(inControl||!Number.isFinite(a.move))return null;
      const max=Math.min(a.movementLimit??Infinity,kind==='dash'?3:kind==='charge'?a.move+2:a.move)-.12;
      if(kind==='charge'){
        let best=null;
        for(const target of players){
          if(a.focus==='archivist'&&target.wounds>=10)continue;
          const legal=(p,q)=>legalSegment(p,q,target),grid=routeGrid(board,a.p,legal,legal,max);
          grid.nodes.forEach((p,i)=>{
            const d=grid.reach.distance[i],gap=dist(p,target.p)-a.r-target.r;
            if(!Number.isFinite(d)||!clearOfStartingPad(p)||gap<.1||gap>.85||!clear(p,target.p))return;
            const score=(a.focus==='archivist'?edge(a,target):target.wounds)*100+d;
            if(!best||score<best.score)best={score,move:result(grid,i,{target:target.key,intent:'Reach '+(target.name||'the enemy')+' in control range.',followUp:canFollow('fight')?'fight':null})};
          });
        }
        return best?.move||null;
      }
      const legal=(p,q)=>legalSegment(p,q),strategic=(p,q)=>legalSegment(p,q,null,canHatch&&closedDoors.length?futureBarriers:barriers);
      const grid=routeGrid(board,a.p,legal,strategic,max);
      const focus=a.focus,shootFocus=focus==='shoot'&&a.canShoot;
      const firing=(p,b)=>clear(p,b.p)&&(!Number.isFinite(a.range)||Math.max(0,dist(p,b.p)-a.r-b.r)<=a.range-.12);
      // Use actual firing positions as goals, rather than the enemy's centre.
      // Future routes may use an opened hatch, but the movement itself cannot.
      const known=ignoreOrders?players:players.filter(b=>b.order==='Engage'),potential=ignoreOrders?[]:players.filter(b=>b.order!=='Engage');
      const shootingGoals=list=>grid.nodes.flatMap((p,i)=>strategic(p,p)&&list.some(b=>firing(p,b))?[i]:[]);
      const groups=[];
      if(shootFocus){
        const goals=shootingGoals(known);if(goals.length)groups.push({goals,type:'shoot',targets:known});
      }
      if(focus==='archivist'){
        const carrier=players.find(t=>t.artifact);
        const marker=carrier?.p||a.dropPosition||obj[0];
        if(marker){
          const goals=grid.nodes.flatMap((p,i)=>strategic(p,p)&&dist(p,marker)<=a.r+(carrier?.r||0)+1.85?[i]:[]);
          if(goals.length)groups.push({goals,type:'artifact'});
        }
        const preferred=players.filter(t=>t.key.startsWith('p:')).sort((b,c)=>edge(a,b)-edge(a,c))[0];
        if(preferred){
          const goals=grid.nodes.flatMap((p,i)=>strategic(p,p)&&dist(p,preferred.p)-a.r-preferred.r<=1.85&&clear(p,preferred.p)?[i]:[]);
          if(goals.length)groups.push({goals,type:'fight',targets:[preferred]});
        }
      }
      if(focus==='fight'){
        const nearest=[...players].sort((b,c)=>edge(a,b)-edge(a,c))[0];
        const goals=grid.nodes.flatMap((p,i)=>strategic(p,p)&&dist(p,nearest.p)-a.r-nearest.r<=1.85&&clear(p,nearest.p)?[i]:[]);
        if(goals.length)groups.push({goals,type:'fight',targets:[nearest]});
      }
      if(focus==='warden'){
        const leader=npos.find(n=>n.type==='Royal Warden');
        if(leader){const goals=grid.nodes.flatMap((p,i)=>strategic(p,p)&&dist(p,leader.p)-a.r-leader.r<=2?[i]:[]);if(goals.length)groups.push({goals,type:'warden',targets:[leader]});}
      }
      if(obj.length){
        const goals=grid.nodes.flatMap((p,i)=>strategic(p,p)&&obj.some(o=>dist(p,o)<=2)?[i]:[]);
        if(goals.length)groups.push({goals,type:'mission'});
      }
      if(shootFocus&&potential.length){const goals=shootingGoals(potential);if(goals.length)groups.push({goals,type:'potential',targets:potential});}
      // An immediately attainable shot outranks longer-term positioning.
      if(shootFocus&&canFollow('shoot')){
        let best=null;
        grid.nodes.forEach((p,i)=>{const d=grid.reach.distance[i];if(!Number.isFinite(d)||d<.25||!clearOfStartingPad(p)||players.some(b=>dist(p,b.p)-a.r-b.r<1.30&&clear(p,b.p)))return;const t=targets(a,'shoot',p)[0];if(!t)return;const gap=Math.max(0,dist(p,t.p)-a.r-t.r);
          const clearance=barriers.reduce((minimum,[u,v])=>Math.min(minimum,segmentGap(p,t.p,u,v)),Infinity);
          // Prefer a robust shot and useful closing progress, rather than a
          // tiny nudge that only just clears a wall or weapon-range boundary.
          const desired=Number.isFinite(a.range)?Math.max(1.2,a.range-.65):Math.max(3,Math.min(8,edge(a,t)-2));
          const score=t.wounds*100+Math.max(0,gap-desired)*3+Math.max(0,.6-clearance)*8+d*.15+(d<.65?1:0);
          if(!best||score<best.score)best={i,t,score,gap};});
        if(best){
          const move=result(grid,best.i,{target:best.t.key,intent:'Establish a firing position against '+(best.t.name||'the enemy')+'.',followUp:'shoot',shotDistance:best.gap,shotRange:Number.isFinite(a.range)?a.range:null});
          return move;
        }
      }
      // Guard the arrival pad from the floor. A Charge may still be legal.
      if(pads.length===2){
        for(const pad of pads){
          const other=pads.find(t=>t!==pad),enemy=players.find(b=>onPad(b,other));
          if(!enemy||units.some(b=>b.key!==a.key&&(onPad(b,pad)||Math.abs(dist(b.p,pad)-pad.r-b.r)<=.18)))continue;
          if(holdingPad===pad)return null;
          let guard=null;
          grid.nodes.forEach((p,i)=>{
            const d=grid.reach.distance[i],len=dist(p,pad);
            if(!Number.isFinite(d)||!len||len<pad.r+a.r||len>pad.r+a.r+1.2)return;
            const radius=pad.r+a.r+.03,q={x:pad.x+(p.x-pad.x)*radius/len,y:pad.y+(p.y-pad.y)*radius/len};
            if(d+dist(p,q)>max||!legalSegment(p,q,null,barriers,pad)||!clear(q,q,a.r))return;
            const score=d+dist(p,q);
            if(!guard||score<guard.score)guard={i,q,score};
          });
          const supported=npos.some(b=>b.key!==a.key&&dist(b.p,pad)<4);
          if(guard&&(!enemy.ready||enemy.wounds<=a.wounds*1.5||supported||a.focus==='fight')){
            const move=result(grid,guard.i,{guardPad:true,intent:'Guard the destination teleport pad. Place the base touching the pad edge; an enemy Charge can still be legal.'});
            move.path.push(imagePoint(guard.q,board));move.distance+=dist(grid.nodes[guard.i],guard.q);move.destination=imagePoint(guard.q,board);
            if(move.distance>=.25)return move;
          }
        }
      }
      if(turn>=2&&pads.length===2&&!startingPads.length&&!holdingPad){
        let approach=null;
        for(const pad of pads){
          const other=pads.find(t=>t!==pad);
          if(a.r>Math.min(pad.r,other.r)||units.some(b=>b.key!==a.key&&[pad,other].some(t=>onPad(b,t)||dist(b.p,t)<b.r+a.r+.08))||players.some(b=>control({...a,p:other},b))||!clear(other,other,a.r))continue;
          const benefit=Math.min(...players.map(b=>edge(a,b)))-Math.min(...players.map(b=>edge({...a,p:other},b)));
          if(benefit<4&&!players.some(b=>shooting(a,b,other)&&!shooting(a,b)))continue;
          grid.nodes.forEach((p,i)=>{
            const d=grid.reach.distance[i],last=dist(p,pad);
            if(!Number.isFinite(d)||last>pad.r+a.r+1||d+last>max||!legalSegment(p,pad,null,barriers,pad))return;
            const score=d+last;
            if(!approach||score<approach.score)approach={i,pad,score};
          });
        }
        if(approach){
          const move=result(grid,approach.i,{approachPad:true,intent:'Move onto the highlighted teleport pad for a later teleport using an eligible action.'});
          move.path.push(imagePoint(approach.pad,board));move.distance+=dist(grid.nodes[approach.i],approach.pad);move.destination=imagePoint(approach.pad,board);
          return move;
        }
      }
      for(const group of groups){
        const field=grid.field(group.goals),baseline=Math.min(...grid.seeds.map(([i,d])=>field.distance[i]+d));
        if(!Number.isFinite(baseline)||baseline<.4)continue;
        let best=null;
        const seed=[...grid.seeds].sort((b,c)=>(field.distance[b[0]]+b[1])-(field.distance[c[0]]+c[1]))[0];
        let hatch=null;
        if(seed&&canHatch){
          let i=seed[0];
          while(field.prev[i]>=0){
            const j=field.prev[i],p=grid.nodes[i],q=grid.nodes[j];
            if(!legal(p,q)){
              hatch=closedDoors.filter(h=>segmentDistance(h,p,q)<=1.8).sort((b,c)=>segmentDistance(b,p,q)-segmentDistance(c,p,q))[0]||null;
              if(hatch)break;
            }
            i=j;
          }
        }
        if(hatch&&hatchReach(a.p,hatch))return hatchAction(hatch);
        if(hatch){
          grid.nodes.forEach((p,i)=>{
            const d=grid.reach.distance[i];
            if(!Number.isFinite(d)||d<.25||!hatchReach(p,hatch)||!clearOfStartingPad(p)||!Number.isFinite(field.distance[i]))return;
            const access=(hatch.raw.access||[hatch.raw,hatch.raw]).map(q=>physical(q,board));
            const score=field.distance[i]+segmentDistance(p,...access)+d*.05;
            if(!best||score<best.score)best={i,score};
          });
          if(best)return result(grid,best.i,{hatchway:imagePoint(hatch,board),intent:'Approach the hatchway so it can be opened with 1 AP.'});
        }
        grid.nodes.forEach((p,i)=>{
          const d=grid.reach.distance[i],remaining=field.distance[i];
          if(!Number.isFinite(d)||!Number.isFinite(remaining)||d<.25||baseline-remaining<.45||!clearOfStartingPad(p))return;
          const score=remaining+d*.03;
          if(!best||score<best.score)best={i,score};
        });
        if(!best)continue;
        let end=best.i,prior=end;
        while(field.prev[end]>=0){
          const next=field.prev[end],p=grid.nodes[end],q=grid.nodes[next];
          if(!legal(p,q)&&canHatch&&!hatch)hatch=closedDoors.filter(h=>segmentDistance(h,p,q)<=1.8).sort((b,c)=>segmentDistance(b,p,q)-segmentDistance(c,p,q))[0]||null;
          prior=end;end=next;
        }
        const goal=grid.nodes[end],target=group.targets?.filter(b=>group.type!=='shoot'&&group.type!=='potential'||firing(goal,b)).sort((b,c)=>dist(goal,b.p)-dist(goal,c.p))[0];
        const objective=group.type==='mission'?[...obj].sort((b,c)=>dist(goal,b)-dist(goal,c))[0]:null;
        const intent=group.type==='artifact'?'Move toward the artifact.':group.type==='shoot'?'Advance along a reachable route toward a firing position against '+(target?.name||'the enemy')+'.':
          group.type==='potential'?'Advance toward a potential firing position; verify the enemy order and cover before shooting.':
          group.type==='fight'?'Close the distance along a reachable route to '+(target?.name||'the enemy')+'.':
          group.type==='warden'?'Move toward the Royal Warden.':'Move to help contest or defend '+(objective?.label||'the mission objective')+'.';
        return result(grid,best.i,{goalTarget:target?.key||null,goal:imagePoint(goal,board),intent,hatchway:hatch?imagePoint(hatch,board):null,followUp:null});
      }
      return null;
    }
    if(!Array.isArray(order))return report('rules','The operative’s available actions could not be evaluated.',a);
    if(!order.length&&!canHatch)return report('actions','No legal actions are available in the current activation.',a);
    for(const name of order){
      const id=String(name).toLowerCase().split(' ')[0];
      if(id==='fight'){
        const target=fightTargets[0];if(target)return {actor:a.key,action:name,id,target:target.key,inControl,shootable:targets(a,'shoot').length>0,fightable:true,skipped};
      }else if(id==='shoot'){
        if(inControl)continue;
        const candidates=targets(a,'shoot');
        const target=a.focus==='archivist'?candidates.filter(t=>t.key.startsWith(name==='Shoot Warriors'?'n:':'p:')).sort((b,c)=>edge(a,b)-edge(a,c))[0]:candidates[0];
        if(target)return {actor:a.key,action:name,id,target:target.key,inControl,shootable:true,fightable:false,skipped,
          closestValidTarget:candidates.every(other=>edge(a,other)>=edge(a,target)-.01)};
        // Do not forfeit AP when a range measurement could change eligibility.
        if(a.canShoot&&Number.isFinite(a.range)&&players.some(b=>visible(a,b)&&Math.abs(edge(a,b)-a.range)<.15))return report('range','A shooting target is too close to the weapon’s range limit to measure reliably.',a);
        // Conceal/cover and unknown orders cannot be treated as proof no target exists.
        if(!ignoreOrders&&a.canShoot&&players.some(b=>b.order!=='Engage'&&visible(a,b)&&(!Number.isFinite(a.range)||edge(a,b)<=a.range)))return report('orders','A visible enemy has an unknown or Conceal order; shooting eligibility needs a tabletop check.',a);
      }else if(['charge','reposition','dash'].includes(id)){
        if(inControl)continue;
        if(!Number.isFinite(a.move))return report('move-stat','Movement allowance is missing.',a);
        const move=teleport(id)||movement(id);
        if(move)return {actor:a.key,action:name,id,...move,inControl,shootable:targets(a,'shoot').length>0,fightable:false,skipped};
        // Search lower-priority movement options, but explicitly flag that curved
        // routes for the higher-priority action have not been ruled out.
        skipped.push({action:name,reason:'No supported route within the movement allowance found.'});
      }else if(id==='fall'){
        if(inControl){const move=teleport(id);if(move)return {actor:a.key,action:name,id:'fall-back',...move,inControl,shootable:false,fightable:true,skipped};return report('fall-back','Fall Back requires a tabletop route check.',a);}
      }else return report('special',name+' requires a tabletop rules check.',a);
    }
    if(canHatch&&!inControl&&!order.some(name=>/^(Reposition|Dash)/i.test(name))){
      const opening=movement('reposition');
      if(opening?.id==='operate-hatch')return {actor:a.key,...opening,inControl,shootable:targets(a,'shoot').length>0,fightable:false,skipped};
    }
    // An apparently impossible base placement is evidence of an alignment or
    // identity problem, not evidence that the operative cannot act. Allow for
    // small measurement errors when a miniature is close to a wall.
    if(skipped.length&&(a.p.x<a.r-.2||a.p.y<a.r-.2||a.p.x>board.width-a.r+.2||a.p.y>board.height-a.r+.2
      ||barriers.some(([p,q])=>segmentDistance(a.p,p,q)<a.r-.2)
      ||blockingTerrain.some(t=>dist(a.p,t)<a.r+t.r-.2)
      ||units.some(b=>b.key!==a.key&&dist(a.p,b.p)<a.r+b.r-.2))){
      return report('placement','The acting miniature overlaps the board edge, terrain or another base. Verify its position and the terrain alignment.',a);
    }
    // The known rules and confirmed board have been assessed. A legal move
    // that serves no tactical purpose is not required simply to spend AP.
    return report('exhausted','No eligible attack or useful legal movement was found on the confirmed battlefield.',a);
    }
    for(const {a} of ranking){const result=evaluate(a);if(result)return result;}
    return null;
  }
  function passAssessment(diagnostics,actorKey=null){
    // Never convert missing data, unsupported rules or borderline estimates
    // into a Pass. Before an activation, only pick a ranked actor if all ready
    // candidates were conclusively assessed and none has a useful action.
    const terminal=d=>Boolean(d?.actor)&&['actions','exhausted'].includes(d.code);
    if(actorKey){const results=diagnostics.filter(d=>d.actor===actorKey);return results.length&&results.every(terminal)?results[0]:null;}
    return diagnostics.length&&diagnostics.every(terminal)?diagnostics[0]:null;
  }
  // Score compact changes relative to the empty board. Nearby walls and
  // printed circles must not pull a placement onto an unchanged feature.
  function placementMatches(before,data,w,h,targets,positions={},walls=[]){
    const motion=motionMap(before,data,w,h,true,true,true),found={};
    if(!motion)return found;
    const occupied=Object.entries(positions).filter(([key])=>!targets[key]).map(([,p])=>p);
    const candidates=[];
    for(const [key,target] of Object.entries(targets)){
      const {r}=target,reach=2.6*r,step=Math.max(1,Math.round(r/6));
      let best=null;
      for(let dy=-Math.floor(reach);dy<=reach;dy+=step){
        for(let dx=-Math.floor(reach);dx<=reach;dx+=step){
          const p={x:target.x+dx,y:target.y+dy},gap=Math.hypot(dx,dy);
          if(gap>reach||p.x<r||p.y<r||p.x>w-r||p.y>h-r)continue;
          const inner=motion(p,.78*r),outer=motion(p,1.45*r);
          if(inner<.17||inner-outer<.075)continue;
          const score=inner-.85*outer-.045*gap/r;
          if(!best||score>best.score)best={p,score};
        }
      }
      if(!best)continue;
      // Centre on the changed footprint, including low-contrast bases.
      let sx=0,sy=0,n=0;
      for(let j=-Math.ceil(r);j<=r;j++)for(let i=-Math.ceil(r);i<=r;i++){
        if(i*i+j*j>r*r)continue;
        const p={x:Math.round(best.p.x+i),y:Math.round(best.p.y+j)};
        if(motion(p,0)){sx+=p.x;sy+=p.y;n++;}
      }
      if(n<.4*r*r)continue;
      const hit={x:sx/n,y:sy/n,r};
      if(walls.some(([a,b])=>segmentGap(target,hit,a,b)===0))continue;
      candidates.push({key,hit,gap:dist(hit,target)});
    }
    // If two targets see the same miniature, the nearer one owns it.
    for(const {key,hit} of candidates.sort((a,b)=>a.gap-b.gap)){
      if(occupied.some(q=>dist(hit,q)<hit.r+q.r-1))continue;
      found[key]={...hit,template:patch(data,w,h,hit,hit.r)};
      occupied.push(hit);
    }
    return found;
  }
  function placementStatus(p,target,board){
    if(!p)return 'pending';
    const inch=(board.x1-board.x0)/board.width;
    return dist(p,target)<=Math.max(1.15*inch,1.5*target.r)?'matched':'offset';
  }
  return {inCover,placementMatches,placementStatus,dist,inside,stableImage,physical,rangeSnapshot,withinRange,imagePoint,segmentDistance,segmentGap,routeGrid,recapRoute,patch,matchScore,track,compareBoard,plan,passAssessment,featureInReach,inferTerrainFeature,enemyControlRange,controlContacts,targetingAssessment};
}
function calibrationCore(){
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const ratio=(w,h)=>w>=h?30/22:22/30;
  function fit(w,h,margin=.06){
    const r=ratio(w,h),width=Math.min(w*(1-2*margin),h*(1-2*margin)*r),height=width/r;
    return {x:(w-width)/2,y:(h-height)/2,w:width,h:height};
  }
  function drag(rect,handle,dx,dy,w,h){
    if(handle==='move')return {...rect,x:clamp(rect.x+dx,0,w-rect.w),y:clamp(rect.y+dy,0,h-rect.h)};
    const r=rect.w/rect.h,sx=handle.includes('e')?1:-1,sy=handle.includes('s')?1:-1;
    const ax=sx===1?rect.x:rect.x+rect.w,ay=sy===1?rect.y:rect.y+rect.h;
    const wanted=rect.w+(sx*dx+sy*dy/r)/(1+1/(r*r));
    const max=Math.min(sx===1?w-ax:ax,(sy===1?h-ay:ay)*r);
    const width=clamp(wanted,Math.min(max,Math.min(w,h)*.22),max),height=width/r;
    return {x:sx===1?ax:ax-width,y:sy===1?ay:ay-height,w:width,h:height};
  }
  const median=a=>{const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)];};
  // Find a long, consistent luminance transition on each side of a darker
  // central playing surface. A suggestion only: no automatic acceptance.
  function detect(data,w,h){
    if(w<80||h<80||data.length!==w*h*4)return null;
    const gray=new Float32Array(w*h);
    // Warm wooden surrounds remain distinguishable even under uneven lighting.
    for(let i=0;i<gray.length;i++)gray[i]=.299*data[4*i]+.587*data[4*i+1]+.114*data[4*i+2]+1.6*(data[4*i]-data[4*i+2]);
    function line(vertical,far){
      const across=vertical?w:h,along=vertical?h:w,window=Math.max(3,Math.round(across*.012)),rows=[];
      const pixel=(a,b)=>vertical?gray[b*w+a]:gray[a*w+b];
      const start=Math.max(window,Math.round(across*(far?.60:.025))),end=Math.min(across-window,Math.round(across*(far?.975:.40)));
      for(let b=Math.round(along*.23);b<along*.78;b+=Math.max(2,Math.round(along*.018))){
        const scores=new Float32Array(across);
        for(let a=start;a<end;a++){
          let outside=0,inside=0;
          for(let k=1;k<=window;k++){outside+=pixel(a+(far?k:-k),b);inside+=pixel(a+(far?-k:k),b);}
          scores[a]=(outside-inside)/window;
        }
        rows.push({b,scores});
      }
      if(rows.length<12)return null;
      // Score continuous edge hypotheses across all sampled rows instead of
      // choosing the strongest individual reflection or terrain feature.
      let best=null;
      for(let step=-25;step<=25;step++){
        const m=step/100;
        for(let mid=start;mid<end;mid++){
          let support=0,total=0;
          for(const {b,scores} of rows){
            const a=Math.round(mid+m*(b-along/2));
            if(a<start+2||a>=end-2)continue;
            const score=Math.max(scores[a-2],scores[a-1],scores[a],scores[a+1],scores[a+2]);
            if(score>22)support++;
            total+=clamp(score,0,55);
          }
          if(support/rows.length<.78)continue;
          const rank=total/rows.length+180*(far?1-mid/across:mid/across);
          if(!best||rank>best.rank)best={m,mid,rank};
        }
      }
      if(!best)return null;
      // Refine the actual edge within the tolerance band, avoiding a systematic
      // inward bias from the hypothesis scoring.
      const hits=[];
      for(const {b,scores} of rows){
        const center=Math.round(best.mid+best.m*(b-along/2));
        let a=center,score=-Infinity;
        for(let x=Math.max(start,center-3);x<Math.min(end,center+4);x++)if(scores[x]>score){a=x;score=scores[x];}
        if(score>22)hits.push({a,b});
      }
      if(hits.length<10)return null;
      const mb=hits.reduce((v,p)=>v+p.b,0)/hits.length,ma=hits.reduce((v,p)=>v+p.a,0)/hits.length;
      const m=hits.reduce((v,p)=>v+(p.b-mb)*(p.a-ma),0)/hits.reduce((v,p)=>v+(p.b-mb)**2,0);
      return {m,c:ma-m*mb};
    }
    const l=line(true,false),r=line(true,true),t=line(false,false),b=line(false,true);
    if(!l||!r||!t||!b)return null;
    function intersection(v,horizontal){const y=(horizontal.m*v.c+horizontal.c)/(1-horizontal.m*v.m);return {x:v.m*y+v.c,y};}
    const q=[intersection(l,t),intersection(r,t),intersection(r,b),intersection(l,b)];
    if(q.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.y<0||p.x>=w||p.y>=h))return null;
    const len=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),width=(len(q[0],q[1])+len(q[2],q[3]))/2,height=(len(q[0],q[3])+len(q[1],q[2]))/2;
    if(width<w*.58||height<h*.58||width/height<.48||width/height>2.1)return null;
    if((w/h<.87&&width>height)||(w/h>1.15&&height>width))return null;
    return q;
  }
  // AprilTag tag16h5 IDs 0..3 in any corner order. Decode the 4x4 payload
  // inside a black border and a white quiet zone; reject duplicate IDs.
  const codes=[0x231b,0x2ea5,0x346a,0x45b9];
  function markers(data,w,h){
    if(w<80||h<80||data.length!==w*h*4)return null;
    const gray=new Uint8Array(w*h),seen=new Uint8Array(w*h),found=[[],[],[],[]];
    for(let i=0;i<gray.length;i++)gray[i]=.299*data[i*4]+.587*data[i*4+1]+.114*data[i*4+2];
    const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    const length=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    function hull(points){
      points.sort((a,b)=>a.x-b.x||a.y-b.y);
      const half=ps=>{const h=[];for(const p of ps){while(h.length>=2&&cross(h[h.length-2],h[h.length-1],p)<=0)h.pop();h.push(p);}return h;};
      const a=half(points),b=half([...points].reverse());return [...a.slice(0,-1),...b.slice(0,-1)];
    }
    function decode(q){
      // Hull coordinates are pixel centers. Sampling cell centers avoids edge aliasing.
      const sample=(u,v)=>{const p=project(q,u,v);if(!p||p.x<0||p.y<0||p.x>=w-1||p.y>=h-1)return null;return gray[Math.round(p.y)*w+Math.round(p.x)];};
      const border=[],quiet=[],inside=[];
      for(let y=-1;y<=6;y++)for(let x=-1;x<=6;x++){
        const value=sample((x+.5)/6,(y+.5)/6);
        if(value===null)return null;
        if(x<0||y<0||x===6||y===6)quiet.push(value);
        else if(x===0||y===0||x===5||y===5)border.push(value);
        else inside.push(value);
      }
      const black=median(border),white=median(quiet);
      if(white-black<65)return null;
      const threshold=(white+black)/2;
      if(border.some(v=>v>threshold)||quiet.filter(v=>v<threshold).length>2)return null;
      let bits=inside.map(v=>v>threshold?1:0),matches=[];
      for(let r=0;r<4;r++){
        const number=bits.reduce((v,b)=>(v<<1)|b,0),id=codes.indexOf(number);
        if(id>=0)matches.push(id);
        bits=bits.map((_,i)=>bits[(3-i%4)*4+Math.floor(i/4)]);
      }
      return matches.length===1?matches[0]:null;
    }
    // Keep the fast path for ordinary black-and-white tags, then retry with
    // different segmentation levels. Under bright or uneven tabletop lighting,
    // a printed black border can be considerably lighter than the fixed 125
    // cutoff. Decoding still requires exact IDs, a dark border and quiet zone.
    const maxSize=Math.min(w,h)*.14;
    function findAt(cutoff){
      seen.fill(0);const pass=[[],[],[],[]];
      // The white quiet zone separates each dark tag from surrounding terrain.
      for(let i=0;i<gray.length;i++){
        if(seen[i]||gray[i]>=cutoff)continue;
        const queue=[i],rows=new Map();seen[i]=1;let minX=w,maxX=0,minY=h,maxY=0;
        for(let j=0;j<queue.length;j++){
          const k=queue[j],x=k%w,y=Math.floor(k/w);
          minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
          const row=rows.get(y);if(row){row[0]=Math.min(row[0],x);row[1]=Math.max(row[1],x);}else rows.set(y,[x,x]);
          for(const n of [x>0?k-1:-1,x<w-1?k+1:-1,y>0?k-w:-1,y<h-1?k+w:-1])
            if(n>=0&&!seen[n]&&gray[n]<cutoff){seen[n]=1;queue.push(n);}
        }
        const bw=maxX-minX+1,bh=maxY-minY+1;
        if(bw<12||bh<12||Math.max(bw,bh)>maxSize||bw/bh<.5||bw/bh>2||queue.length<bw*bh*.3)continue;
        const points=[];for(const [y,[l,r]] of rows)points.push({x:l,y},{x:r,y});
        const q=hull(points);
        while(q.length>4){
          let best=0,area=Infinity;
          for(let j=0;j<q.length;j++){const a=Math.abs(cross(q[(j+q.length-1)%q.length],q[j],q[(j+1)%q.length]));if(a<area){area=a;best=j;}}
          q.splice(best,1);
        }
        if(q.length!==4||q.some((p,j)=>length(p,q[(j+1)%4])<10))continue;
        const id=decode(q);
        if(id!==null){const center=project(q,.5,.5);if(center)pass[id].push({...center,id,quad:q});}
      }
      return pass;
    }
    let complete=null;
    for(const cutoff of [125,185,155,95,205]){
      const pass=findAt(cutoff);
      // Same ID from multiple thresholds is evidence for the same physical
      // tag, not a duplicate. Reject a genuinely separate decoded location.
      for(let id=0;id<4;id++){
        for(const p of pass[id]){
          const prior=found[id][0];
          if(!prior)found[id].push(p);
          else if(length(prior,p)>Math.max(3,Math.min(length(prior.quad[0],prior.quad[1]),length(p.quad[0],p.quad[1]))*.35))return null;
        }
      }
      // Prefer four consistently segmented tags when a single exposure level
      // works. Mixed illumination may need the accumulated per-tag detections.
      if(pass.every(items=>items.length===1)){
        if(!complete)complete=pass;
        if(cutoff===125)break;
      }
    }
    if(complete)for(let i=0;i<4;i++)found[i]=complete[i];
    if(found.some(a=>a.length!==1))return null;
    const corners=found.map(a=>a[0]),mid={x:corners.reduce((v,p)=>v+p.x,0)/4,y:corners.reduce((v,p)=>v+p.y,0)/4};
    // Image y increases downwards, so increasing angle is clockwise.
    const q=corners.sort((a,b)=>Math.atan2(a.y-mid.y,a.x-mid.x)-Math.atan2(b.y-mid.y,b.x-mid.x));
    const lengths=q.map((p,i)=>length(p,q[(i+1)%4])),span=Math.min(w,h);
    if(q.some((p,i)=>cross(p,q[(i+1)%4],q[(i+2)%4])<=0)||Math.min((lengths[0]+lengths[2])/2,(lengths[1]+lengths[3])/2)<span*.45||
       Math.max((lengths[0]+lengths[2])/2,(lengths[1]+lengths[3])/2)<span*.55)return null;
    // The board's projected edges can be misleading under tilt. Map each
    // equal-sided tag through the local inverse board transform. The ratio of
    // its normalized axis extents gives the physical board aspect, independent
    // of each tag's own rotation and the camera's perspective.
    const ratios=[];
    for(let i=0;i<4;i++){
      const u=i===1||i===2?1:0,v=i>=2?1:0,step=.001;
      const p=q[i],x=project(q,u+step,v),y=project(q,u,v+step);
      if(!x||!y)return null;
      const ax=(x.x-p.x)/step,ay=(x.y-p.y)/step,bx=(y.x-p.x)/step,by=(y.y-p.y)/step,det=ax*by-ay*bx;
      if(!Number.isFinite(det)||Math.abs(det)<1e-6)return null;
      let uu=0,vv=0;
      for(let j=0;j<4;j++){
        const a=p.quad[j],b=p.quad[(j+1)%4],dx=b.x-a.x,dy=b.y-a.y;
        const du=(dx*by-dy*bx)/det,dv=(ax*dy-ay*dx)/det;
        uu+=du*du;vv+=dv*dv;
      }
      ratios.push(Math.sqrt(vv/uu));
    }
    ratios.sort((a,b)=>a-b);
    const aspect=(ratios[1]+ratios[2])/2,wide=aspect>1;
    // Reject near-square, inconsistent or implausible geometry rather than
    // silently guessing which edge is 30 inches.
    const expected=wide?30/22:22/30;
    if(!Number.isFinite(aspect)||aspect/expected<.84||aspect/expected>1.19||
       ratios.some(r=>!Number.isFinite(r)||r/aspect<.75||r/aspect>1.33))return null;
    // Two clockwise origins have the long edge first. Choose the lower tag ID
    // deterministically, so a moved/rotated camera cannot flip the board.
    const starts=wide?[0,2]:[1,3],start=q[starts[0]].id<q[starts[1]].id?starts[0]:starts[1];
    return Array.from({length:4},(_,i)=>{const {x,y,id}=q[(start+i)%4];return {x,y,id};});
  }
  function project(q,u,v){
    const [a,b,c,d]=q,dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x,dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y,det=dx1*dy2-dx2*dy1;
    if(Math.abs(det)<1e-6)return null;
    const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det,z=g*u+h*v+1;
    if(Math.abs(z)<1e-8)return null;
    return {x:((b.x-a.x+g*b.x)*u+(d.x-a.x+h*d.x)*v+a.x)/z,y:((b.y-a.y+g*b.y)*u+(d.y-a.y+h*d.y)*v+a.y)/z};
  }
  function warp(data,w,h,q,outW,outH,pad){
    const out=new Uint8ClampedArray(outW*outH*4),bw=outW-2*pad,bh=outH-2*pad;
    for(let y=0;y<outH;y++)for(let x=0;x<outW;x++){
      const p=project(q,(x-pad)/bw,(y-pad)/bh),i=(y*outW+x)*4;
      if(!p||p.x<0||p.y<0||p.x>w-1||p.y>h-1){out[i]=8;out[i+1]=20;out[i+2]=15;out[i+3]=255;continue;}
      const x0=Math.floor(p.x),y0=Math.floor(p.y),x1=Math.min(w-1,x0+1),y1=Math.min(h-1,y0+1),fx=p.x-x0,fy=p.y-y0;
      for(let k=0;k<3;k++)out[i+k]=(data[(y0*w+x0)*4+k]*(1-fx)+data[(y0*w+x1)*4+k]*fx)*(1-fy)+(data[(y1*w+x0)*4+k]*(1-fx)+data[(y1*w+x1)*4+k]*fx)*fy;
      out[i+3]=255;
    }
    return out;
  }
  return {fit,drag,detect,markers,project,warp};
}
function mapCore(){
  // Digitized from Assets/Maps/mission-01..06.png, not the legacy schematic JSON.
  // Coordinates are in the map image's playable area (45,45)-(1035,885).
  const layouts={
    '01':{walls:[[178,62,178,331],[178,331,716,331],[312,331,312,870],[444,196,444,331],[580,196,580,331],[716,62,716,601],[312,601,851,601],[851,601,851,870],[447,736,716,736]],doors:[[178,130],[242,331,'breach'],[380,331],[648,331,'breach'],[716,130],[716,533,'breach'],[380,601,'breach'],[650,601],[312,805],[851,805]],terrain:[[282,162,27],[511,89,27],[853,200,27],[408,469,27],[599,460,51],[511,263,40,'teleport'],[578,811,40,'teleport']]},
    '02':{walls:[[446,62,446,331],[850,62,850,601],[178,331,850,331],[178,331,178,601],[178,601,850,601],[312,601,312,870],[578,331,578,870]],doors:[[446,130,'breach'],[850,265],[381,331,'breach'],[514,331],[178,537],[578,403],[850,536,'breach'],[650,601],[312,668,'breach'],[578,806]],terrain:[[607,79,27],[756,233,27],[311,467,27],[659,466,51],[448,737,27],[510,535,40,'teleport'],[510,668,40,'teleport']]},
    '03':{walls:[[66,185,1011,185],[336,185,336,726],[738,185,738,726],[738,455,1011,455],[67,591,336,591],[336,726,1011,726]],doors:[[533,185],[945,185],[336,257],[336,525,'breach'],[267,591],[738,523,'breach'],[945,455],[679,726],[945,726,'breach']],terrain:[[211,461,27],[462,322,27],[535,454,51],[613,592,27],[942,322,27],[810,247,40,'teleport'],[810,665,40,'teleport']]},
    '04':{walls:[[607,51,607,185],[470,185,1011,185],[470,185,470,455],[740,185,740,726],[67,455,1011,455],[202,455,202,727],[202,727,740,727]],doors:[[607,118,'breach'],[675,185],[945,185],[470,385],[135,455,'breach'],[675,455],[945,455],[202,525,'breach'],[740,525,'breach'],[406,727]],terrain:[[272,266,27],[401,271,40,'teleport'],[655,323,51],[882,289,27],[809,392,40,'teleport'],[406,589,27],[598,588,27]]},
    '05':{walls:[[66,185,470,185],[470,185,470,725],[740,78,740,322],[470,322,877,322],[877,322,877,592],[877,458,1011,458],[470,592,877,592],[202,318,202,585],[202,585,338,585],[67,725,470,725]],doors:[[268,185],[470,254,'breach'],[740,148],[673,322,'breach'],[812,322],[877,391,'breach'],[945,458,'breach'],[810,592],[470,391],[272,725]],terrain:[[605,201,27],[607,450,27],[742,454,27],[718,710,27],[285,385,51],[134,385,40,'teleport'],[943,532,40,'teleport']]},
    '06':{walls:[[312,62,312,466],[588,62,588,604],[312,332,998,332],[178,466,178,870],[178,604,998,604],[451,466,451,870]],doors:[[312,264,'breach'],[588,128],[648,332],[588,401],[451,533,'breach'],[524,604],[657,604,'breach'],[928,604],[178,804],[451,806,'breach']],terrain:[[454,131,27],[727,196,27],[510,261,40,'teleport'],[649,539,40,'teleport'],[727,472,27],[312,730,27],[671,740,51]]}
  };
  // Joint Ops marker positions (mission pack pp. 17-19), in schematic pixels.
  const sites={
    1:[[607,77],[500,465],[540,665]],2:[[540,195],[742,465],[471,735]],
    3:[[134,525],[467,455],[807,391]],4:[[270,390],[540,320],[945,320]],
    5:[[245,465],[541,531],[811,391]],6:[[448,195],[515,465],[587,735]]
  };
  // Approved Ops 2025. Each run starts at a grid intersection and travels
  // right or down. < and > locate the opening in the first or second half.
  // Minus flips the printed label. Positions are C1 through C5, then pads.
  const panels={},rooms={};
  const gridPoint=([x,y])=>[62+135*x,60+135*y];
  function approved(key,runs,pieces,objectives){
    const walls=[],doors=[];
    panels[key]=[];
    for(const run of runs){
      const [axis,u,v,...parts]=run.split(' ');
      const point=d=>gridPoint([+u+(axis==='h'?d:0),+v+(axis==='v'?d:0)]);
      let cursor=0;
      for(const code of parts){
        const [,part,end]=code.match(/^-?([AB][1-4])([<>]?)$/);
        if(['A1','A3','A4','B2','B3'].includes(part)){
          doors.push([...point(cursor+(end==='>'?1.5:.5)),part==='A1'||part==='B2'?'breach':'hatch']);
        }
        cursor+=part[0]==='A'?2:1;
      }
      walls.push([...point(0),...point(cursor)]);
      panels[key].push(parts.map(p=>p.replace(/[<>]/,'')));
    }
    const terrain=[3,2,1,4,0,5,6].filter(i=>pieces[i]).map(i=>[...gridPoint(pieces[i]),...(i>=5?[40,'teleport']:[i===0?51:27])]);
    layouts[key]={walls,doors,terrain};
    sites[+key]=objectives.map(gridPoint);
    // Flood half-grid cells with all thresholds closed. Start at C1 so
    // its room is always zero, including layouts with freestanding walls.
    const ids=Array(168).fill(-1);
    const cell=(x,y)=>Math.max(0,Math.min(13,Math.floor((x-62)/67.5)))+
      14*Math.max(0,Math.min(11,Math.floor((y-60)/67.5)));
    let room=0;
    for(const start of [cell(...gridPoint(pieces[0])),...ids.keys()]){
      if(ids[start]!==-1)continue;
      const queue=[start];
      ids[start]=room;
      for(const i of queue){
        const x=i%14,y=Math.floor(i/14);
        for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]){
          if(x+dx<0||x+dx>=14||y+dy<0||y+dy>=12)continue;
          const j=i+dx+14*dy;
          if(ids[j]!==-1)continue;
          const [a,b]=gridPoint([(2*x+1+dx)/4,(2*y+1+dy)/4]);
          if(walls.some(([l,t,r,bottom])=>a>=l&&a<=r&&b>=t&&b<=bottom))continue;
          ids[j]=room;queue.push(j);
        }
      }
      room++;
    }
    rooms[+key]=(x,y)=>ids[cell(x,y)];
  }
  approved('07',['v 3 0 B4 -A3<','v 4 0 -A1< -B2','v 6 1 A3> A1< B3','h 1 3 -B4 B3 -A4> B1','v 1 3 B1 A4<','h 2.5 5 A2'],
    [[1.3125,1.625],[5,4],[5,.125],[2,4],[2.1875,1.1875],[3.5,2.5],[3.5,5.5]],[[2.5,.5],[4.5,1.5],[3.5,4]]);
  approved('08',['v 2 0 B2','h 1 1 B1 A1>','v 4 0 B3 A1> B4','v 1 1 -A3<','v 3 2 B2 -A2 B3','h 1 3 -A4>','h 4 3 -A2','v 6 2 B1 -A4>','h 3 5 A3> B4'],
    [[1.3125,5],[5,2],[1.75,2],[5.75,1],[4,5.9375],[2.5,2],[4.5,3.5]],[[3,.5],[3.5,3],[4,5.45]]);
  approved('09',['v 2 0 A3>','v 6 0 -A3<','h 3 1 B1','h 1 2 B1 -B2 A2 -B3','v 1 2 A4< A1>','v 5 2 A1> -A4>','h 1 4 B3 -A2 -B2','h 3 5 B4'],
    [[5,1],[2.25,3],[1.25,.75],[6,5],[2,5],[2.5625,1],[4.4375,5]],[[4.3125,1],[3.5,3],[2.6875,5]]);
  approved('10',['h 0 1 B3 B1 B4 -A3<','v 2 1 A4< -A2','v 5 1 A2 -A4>','h 0 3 -A1< -B2','h 4 3 -B2 A3>','h 0 5 B3 B1 A1> B4'],
    [[6.3125,1.625],[6,4],[4.25,2],[1,2],[2.8125,4],[1.5,3.5],[5.5,2.5]],[[1.45,2],[3.5,3],[5.5,4]]);
  approved('11',['h 1 1 -A1<','v 3 1 -B3 A2 B2','h 3 2 -A3< A3>','v 5 2 -B1 B2 B1','h 0 3 -A4>','v 2 3 -A2','h 5 3 -B4','h 0 5 A4<','h 3 5 B3 -B4 -A1<'],
    [[2,2.0625],[4,4],[5,1],[1,4],[4.1875,3],[.5,3.5],[5.5,2.5]],[[1.45,2],[3.8125,3],[6,4]]);
  approved('12',['h 0 1 -B3 A2 A1> -A4>','v 1.5 2 -B4','v 3 1 -A1< B2 B3','h 3 3 -B2 -B4 -B1','v 5 3 -A3<','h 0 4 -A4> -B1','h 3 5 A2 A3>'],
    [[6.75,4],[.1875,2.75],[6,2],[4,2],[4.3125,4],[2,2.5],[5.5,4.5]],[[.7,3],[5,2],[3.925,4]]);
  // Betrayal has a fixed path and vault. Keep it out of the random pool.
  const battlefields=Object.freeze(Object.keys(layouts).sort());
  approved('13',['v 1 0 -A3>','h 1 2 B1 -A4<','v 2 2 -A1>','h 1 4 B4 B4 -B2',
    'v 1 4 -B3 -B1','v 4 0 A4> B2 B3 A3>','h 5 2 A2','v 5 2 A1>','h 5 4 -A2'],
    [[5.9,5.5],[5.2,.79],[2.78,4.93],[2.8,1.06],[3,3]],[[5.9,3]]);
  const searchSites=number=>sites[Number(number)];
  function accessFeatures(number){
    const counts={breach:0,hatchway:0};
    return layouts[String(number).padStart(2,'0')].doors.map(([, ,kind])=>{
      const type=kind==='breach'?'breach':'hatchway',index=++counts[type];
      return {id:type+'-'+index,label:(type==='breach'?'Breach point ':'Hatchway ')+index};
    });
  }
  const leftDrop=number=>[1,2,6,7,8,9,13].includes(Number(number));
  function missionObjectives(number,scenario,l){
    const left=leftDrop(number);
    if(Number(number)===13)return searchSites(13).map(([x,y])=>[x,y,'Vault']);
    switch(Number(scenario)){
      case 1:return [left?[1035,465,'Escape']:[540,45,'Escape']];
      case 3:return searchSites(number).map(([x,y])=>[x,y,'Search site']);
      case 4:{
        const [x,y]=l.terrain.find(t=>t[2]===51);
        return [[x,y,'Sarcophagus']];
      }
      case 6:return [left?[965,465,'Regroup zone']:[540,115,'Regroup zone']];
      default:return [];
    }
  }
  // Room 0 contains C1. Closed panels and open thresholds bound the same rooms.
  function roomAt(number,x,y){
    if(rooms[number])return rooms[number](x,y);
    switch(Number(number)){
      case 1:return x>716&&y<601?1:y<331&&x>178?2:x<312?3:y>601?(x<851?4:1):0;
      case 2:return x>850?1:y<331?(x<446?2:3):x<178?2:y<601?(x<578?4:0):x<312?2:x<578?5:6;
      case 3:return y<185?1:x<336?(y<591?2:3):y>726?3:x<738?0:y<455?4:5;
      case 4:return y<185&&x>607?5:y<185||x<470&&y<455?1:y>455?(x<202||y>727?3:x<740?2:4):x<740?0:4;
      case 5:return x<470?(y<185?1:y>725?2:0):y<322?(x<740?1:3):y>592?2:x<877?4:y<458?3:2;
      case 6:return y>604?(x<178?1:x<451?2:0):x<312&&y<466||x<178?1:x>588?(y<332?3:4):y>466&&x<451?5:6;
    }
  }
  function imagePoint(layout,board,p){
    const {fit,rotation}=layout;
    let u=((p.x-board.x0)/(board.x1-board.x0)-.5-fit.dx)/fit.sx+.5;
    let v=((p.y-board.y0)/(board.y1-board.y0)-.5-fit.dy)/fit.sy+.5;
    for(let i=0;i<rotation;i++)[u,v]=[v,1-u];
    return {x:45+990*u,y:45+840*v};
  }
  // A connected room network is fixed; disconnected wall components can
  // move as a unit. Determine connections in the original mission coordinates.
  const distanceToSegment=(x,y,[a,b,c,d])=>{
    const dx=c-a,dy=d-b,len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/len)):0;
    return Math.hypot(x-a-dx*t,y-b-dy*t);
  };
  function wallGroups(layout){
    const walls=layout.walls,groups=[],seen=new Set(),touch=(a,b)=>
      Math.max(Math.min(a[0],a[2]),Math.min(b[0],b[2]))<=Math.min(Math.max(a[0],a[2]),Math.max(b[0],b[2]))+4&&
      Math.max(Math.min(a[1],a[3]),Math.min(b[1],b[3]))<=Math.min(Math.max(a[1],a[3]),Math.max(b[1],b[3]))+4;
    for(let i=0;i<walls.length;i++){
      if(seen.has(i))continue;
      const members=[i];seen.add(i);
      for(let j=0;j<members.length;j++)for(let k=0;k<walls.length;k++)if(!seen.has(k)&&touch(walls[members[j]],walls[k])){seen.add(k);members.push(k);}
      groups.push({id:i,members,length:members.reduce((v,k)=>v+Math.hypot(walls[k][2]-walls[k][0],walls[k][3]-walls[k][1]),0)});
    }
    const fixed=groups.reduce((a,b)=>a.length>=b.length?a:b);
    return walls.map((_,i)=>{const group=groups.find(g=>g.members.includes(i));return {group:group.id,floating:group!==fixed};});
  }
  const wallMetadata=Object.fromEntries(Object.entries(layouts).map(([key,l])=>[key,wallGroups(l)]));
  const rotateDelta=(u,v,rotation)=>{for(let k=0;k<(rotation%4+4)%4;k++)[u,v]=[-v,u];return {u,v};};
  function geometry(number,board,rotation=0,open=[],fit={sx:1,sy:1,dx:0,dy:0},edits={},scenario=number){
    const key=String(number).padStart(2,'0'),l=layouts[key];if(!l||!board)return null;
    const W=board.x1-board.x0,H=board.y1-board.y0,meta=wallMetadata[key];
    // Per-piece translation is stored in unrotated, unfitted mission space.
    // A global rotation, scale or translation therefore carries the edits.
    const point=(x,y,offset)=>{
      let u=(x-45)/990+(offset?.u||0),v=(y-45)/840+(offset?.v||0);
      for(let k=0;k<(rotation%4+4)%4;k++)[u,v]=[1-v,u];
      return {x:board.x0+W*(.5+(u-.5)*fit.sx+fit.dx),y:board.y0+H*(.5+(v-.5)*fit.sy+fit.dy)};
    };
    const wallOffset=i=>meta[i]?.floating?edits.walls?.[meta[i].group]:null;
    const wallPieces=l.walls.map(([x,y,xx,yy],id)=>({id,...meta[id],a:point(x,y,wallOffset(id)),b:point(xx,yy,wallOffset(id))}));
    const doors=l.doors.map(([x,y,kind='hatch'],id)=>{
      // Bind each hatchway to its original wall, so the same gap moves with
      // a floating wall and cannot migrate onto another nearby wall.
      const wallIds=l.walls.map((w,i)=>distanceToSegment(x,y,w)<=5?i:null).filter(i=>i!==null);
      const center=point(x,y,wallOffset(wallIds[0])),wall=wallPieces[wallIds[0]];
      const access=wall?(()=>{const dx=wall.b.x-wall.a.x,dy=wall.b.y-wall.a.y,len=Math.hypot(dx,dy),half=1.05*W/board.width;return [-1,1].map(sign=>({x:center.x+dx/len*half*sign,y:center.y+dy/len*half*sign}));})():[center,center];
      return {...center,id,kind,wallIds,access,open:open.includes(id)};
    });
    const walls=[];
    for(const {a,b,id} of wallPieces){
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      const gaps=doors.filter(d=>d.open&&d.wallIds.includes(id)&&Math.abs((d.x-a.x)*dy-(d.y-a.y)*dx)/len<3).map(d=>((d.x-a.x)*dx+(d.y-a.y)*dy)/len).filter(t=>t>0&&t<len).sort((a,b)=>a-b);
      let start=0;const half=1.05*W/board.width;
      for(const t of [...gaps,len+half]){const end=Math.min(len,t-half);if(end>start)walls.push([{x:a.x+dx*start/len,y:a.y+dy*start/len},{x:a.x+dx*end/len,y:a.y+dy*end/len}]);start=Math.max(start,t+half);}
    }
    const terrain=l.terrain.map(([x,y,r,kind='obstacle'],id)=>({...point(x,y,edits.terrain?.[id]),id,r:r/990*W,kind}));
    const objectives=missionObjectives(number,scenario,l).map(([x,y,label])=>{
      const id=l.terrain.findIndex(([tx,ty])=>Math.hypot(x-tx,y-ty)<=3);
      return {...point(x,y,id>=0?edits.terrain?.[id]:null),label};
    });
    return {number:Number(number),scenario:Number(scenario),walls,wallPieces,doors,terrain,objectives,rotation,fit};
  }
  function dragPiece(board,layout,edits,kind,id,dx,dy){
    let points;
    if(kind==='walls')points=layout.wallPieces.filter(p=>p.floating&&p.group===id).flatMap(p=>[p.a,p.b]);
    else if(kind==='terrain'){
      const t=layout.terrain.find(p=>p.id===id);
      if(t){const r=t.r*.65;points=[{x:t.x-r,y:t.y-r},{x:t.x+r,y:t.y+r}];}
    }
    if(!points?.length)return edits;
    const clamp=(v,min,max)=>min>max?0:Math.max(min,Math.min(max,v));
    dx=clamp(dx,board.x0-Math.min(...points.map(p=>p.x)),board.x1-Math.max(...points.map(p=>p.x)));
    dy=clamp(dy,board.y0-Math.min(...points.map(p=>p.y)),board.y1-Math.max(...points.map(p=>p.y)));
    const {u,v}=rotateDelta(dx/((board.x1-board.x0)*layout.fit.sx),dy/((board.y1-board.y0)*layout.fit.sy),-layout.rotation);
    const old=edits[kind]?.[id]||{u:0,v:0};
    return {...edits,[kind]:{...edits[kind],[id]:{u:old.u+u,v:old.v+v}}};
  }
  function alignment(number,board,data,w,h,forcedRotation=null){
    const key=String(number).padStart(2,'0'),l=layouts[key];if(!l||data.length!==w*h*4)return null;
    const gray=new Float32Array(w*h);for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]+data[i*4+1]+data[i*4+2])/3;
    // Pair edges on opposite sides of a wall instead of locking onto one
    // bright edge or glare patch. Cache scores to keep the wider search cheap.
    const sample=(x,y)=>gray[Math.max(0,Math.min(h-1,y))*w+Math.max(0,Math.min(w-1,x))];
    const evidence=(x,y,nx,ny)=>{
      let best=0;
      for(let rad=3;rad<=11;rad+=2){
        const a=Math.abs(sample(x-nx*(rad+1),y-ny*(rad+1))-sample(x-nx*(rad-1),y-ny*(rad-1)));
        const b=Math.abs(sample(x+nx*(rad+1),y+ny*(rad+1))-sample(x+nx*(rad-1),y+ny*(rad-1)));
        best=Math.max(best,Math.min(65,Math.min(a,b))+.32*Math.min(75,Math.max(a,b)));
      }
      return best;
    };
    const edges=[new Float32Array(w*h),new Float32Array(w*h)];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){edges[0][y*w+x]=evidence(x,y,1,0);edges[1][y*w+x]=evidence(x,y,0,1);}
    const W=board.x1-board.x0,H=board.y1-board.y0;
    const fixed=l.walls.filter((_,i)=>!wallMetadata[key][i].floating);
    let best=null;
    const rotations=forcedRotation===null?[0,1,2,3]:[(forcedRotation%4+4)%4];
    for(const rotation of rotations){
      // Normalized fixed segments only: movable walls and scatter cannot
      // bias the global fit, even when their physical positions differ.
      const point=(x,y)=>{let u=(x-45)/990,v=(y-45)/840;for(let k=0;k<rotation;k++)[u,v]=[1-v,u];return {u:u-.5,v:v-.5};};
      const segments=fixed.map(([x,y,xx,yy])=>[point(x,y),point(xx,yy)]);
      let local=null;
      function evaluate(fit){
        if(fit.sx<.65||fit.sx>1.65||fit.sy<.65||fit.sy>1.65||Math.abs(fit.dx)>.25||Math.abs(fit.dy)>.25)return;
        const p=q=>({x:board.x0+W*(.5+q.u*fit.sx+fit.dx),y:board.y0+H*(.5+q.v*fit.sy+fit.dy)});
        let sum=0,count=0;
        for(const [u,v] of segments){
          const a=p(u),b=p(v),len=Math.hypot(b.x-a.x,b.y-a.y),vertical=Math.abs(b.x-a.x)<1,field=edges[vertical?0:1];
          let val=0,n=0,possible=0;
          for(let t=10;t<len-10;t+=9){
            possible++;const x=Math.round(a.x+(b.x-a.x)*t/len),y=Math.round(a.y+(b.y-a.y)*t/len);
            if(x<4||x>w-5||y<4||y>h-5)continue;
            val+=field[y*w+x];n++;
          }
          if(possible){sum+=val/Math.max(n,possible*.75);count++;}
        }
        const score=(count?sum/count:0)-1.5*(Math.abs(fit.sx-1)+Math.abs(fit.sy-1))-2*(Math.abs(fit.dx)+Math.abs(fit.dy));
        if(!local||score>local.score)local={rotation,fit,score};
      }
      const scales=[.7,.85,1,1.15,1.3,1.45,1.6],shifts=[-.12,-.06,0,.06,.12];
      for(const sx of scales)for(const sy of scales)for(const dx of shifts)for(const dy of shifts)evaluate({sx,sy,dx,dy});
      for(const [step,shift] of [[.06,.024],[.025,.01],[.01,.004]]){
        const f={...local.fit};
        for(const sx of [-1,0,1])for(const sy of [-1,0,1])for(const dx of [-1,0,1])for(const dy of [-1,0,1])evaluate({sx:f.sx+sx*step,sy:f.sy+sy*step,dx:f.dx+dx*shift,dy:f.dy+dy*shift});
      }
      if(!best||local.score>best.score)best=local;
    }
    // No visible structural evidence is not permission to distort the map.
    return best.score<6?{rotation:forcedRotation===null?0:rotations[0],fit:{sx:1,sy:1,dx:0,dy:0},score:best.score}:best;
  }
  // Legacy recap captures have no mission-overlay transform. Register Mission
  // 04 against the pictured wall network using dark wall interiors rather
  // than miniature edges. The committed Breach action also constrains the
  // objective to the acting model's possible control range.
  function recapSarcophagus(data,w,h,actor){
    if(!actor||!Number.isFinite(actor.x)||!Number.isFinite(actor.y)||data.length!==w*h*4||w<250||h<180)return null;
    const board={x0:0,y0:0,x1:w,y1:h,width:30,height:22};
    const gray=new Float32Array(w*h),smooth=new Float32Array(w*h);
    for(let i=0;i<gray.length;i++)gray[i]=.299*data[i*4]+.587*data[i*4+1]+.114*data[i*4+2];
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      let sum=0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)sum+=gray[(y+dy)*w+x+dx];
      smooth[y*w+x]=sum/9;
    }
    const edges=[new Float32Array(w*h),new Float32Array(w*h)],distances=[7,10,13].map(d=>Math.max(3,Math.round(d*w/600))),margin=distances.at(-1)+2;
    for(let y=margin;y<h-margin;y++)for(let x=margin;x<w-margin;x++){
      const i=y*w+x;
      for(let axis=0;axis<2;axis++){
        const stride=axis===0?1:w;
        let best=0;
        for(const d of distances)best=Math.max(best,Math.min(smooth[i-d*stride],smooth[i+d*stride])-smooth[i]);
        edges[axis][i]=Math.min(80,best);
      }
    }
    const candidates=[],actorRadius=(actor.r||.024)*30;
    for(let rotation=0;rotation<4;rotation++){
      const layout=geometry('04',board,rotation),objective=layout.objectives.find(p=>p.label==='Sarcophagus');
      const terrain=layout.terrain.find(p=>Math.hypot(p.x-objective.x,p.y-objective.y)<.01);
      const pieces=layout.wallPieces.filter(p=>!p.floating);
      let local=null;
      const evaluate=fit=>{
        if(fit.sx<.65||fit.sx>1.4||fit.sy<.65||fit.sy>1.4||Math.abs(fit.dx)>.2||Math.abs(fit.dy)>.2)return;
        const point=q=>({x:w*(.5+(q.x/w-.5)*fit.sx+fit.dx),y:h*(.5+(q.y/h-.5)*fit.sy+fit.dy)});
        const target=point(objective),distance=Math.hypot((target.x/w-actor.x)*30,(target.y/h-actor.y)*22);
        if(target.x<margin||target.x>w-margin||target.y<margin||target.y>h-margin||
          distance<Math.max(.65,actorRadius+.2)||distance>1.15+actorRadius+terrain.r/w*30)return;
        let sum=0,count=0;
        for(const {a,b} of pieces){
          const p=point(a),q=point(b),dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy),field=edges[Math.abs(dx)<1?0:1];
          for(let t=8;t<len-8;t+=6){
            const x=Math.round(p.x+dx*t/len),y=Math.round(p.y+dy*t/len);
            if(x<margin||y<margin||x>=w-margin||y>=h-margin)continue;
            sum+=field[y*w+x];count++;
          }
        }
        if(count<50)return;
        const score=sum/count-3*(Math.abs(fit.sx-1)+Math.abs(fit.sy-1))-4*(Math.abs(fit.dx)+Math.abs(fit.dy));
        if(!local||score>local.score)local={fit,score,target};
      };
      for(const sx of [.7,.85,1,1.15,1.3])for(const sy of [.7,.85,1,1.15,1.3])
        for(const dx of [-.12,-.06,0,.06,.12])for(const dy of [-.12,-.06,0,.06,.12])evaluate({sx,sy,dx,dy});
      if(local){
        for(const [step,shift] of [[.06,.025],[.025,.01],[.01,.004]]){
          const f={...local.fit};
          for(const sx of [-1,0,1])for(const sy of [-1,0,1])for(const dx of [-1,0,1])for(const dy of [-1,0,1])
            evaluate({sx:f.sx+sx*step,sy:f.sy+sy*step,dx:f.dx+dx*shift,dy:f.dy+dy*shift});
        }
        candidates.push({score:local.score,x:local.target.x/w,y:local.target.y/h,r:terrain.r/w});
      }
    }
    candidates.sort((a,b)=>b.score-a.score);
    const best=candidates[0];
    // Do not place an objective on an unsupported wall alignment or when
    // substantially different orientations have comparable visual evidence.
    if(!best||best.score<10||candidates.slice(1).some(p=>Math.hypot(p.x-best.x,p.y-best.y)>.05&&p.score>=best.score-2.5))return null;
    return {x:best.x,y:best.y,r:best.r};
  }
  // Use fixed reference bounds from the unscaled terrain, independent of
  // hatchway state. The mission overlay can stretch independently in X/Y;
  // this never changes the calibrated physical killzone or model positions.
  function fitBounds(number,board,rotation){
    const g=geometry(number,board,rotation);
    if(!g)return null;
    const pts=[...g.walls.flat(),...g.terrain,...g.doors];
    const W=board.x1-board.x0,H=board.y1-board.y0;
    return {l:Math.min(...pts.map(p=>(p.x-board.x0)/W)),r:Math.max(...pts.map(p=>(p.x-board.x0)/W)),
      t:Math.min(...pts.map(p=>(p.y-board.y0)/H)),b:Math.max(...pts.map(p=>(p.y-board.y0)/H))};
  }
  function fitRect(board,bounds,fit){
    const W=board.x1-board.x0,H=board.y1-board.y0;
    return {x:board.x0+W*(.5+(bounds.l-.5)*fit.sx+fit.dx),y:board.y0+H*(.5+(bounds.t-.5)*fit.sy+fit.dy),
      w:W*(bounds.r-bounds.l)*fit.sx,h:H*(bounds.b-bounds.t)*fit.sy};
  }
  function dragFit(board,bounds,fit,handle,dx,dy){
    const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)),W=board.x1-board.x0,H=board.y1-board.y0;
    if(handle==='move')return {...fit,dx:clamp(fit.dx+dx/W,-.25,.25),dy:clamp(fit.dy+dy/H,-.25,.25)};
    function axis(lo,hi,s,d,delta,lower){
      const anchor=(lower?hi:lo)-.5;
      let min=.65,max=1.65;
      if(Math.abs(anchor)>1e-9){
        const a=s+(d-.25)/anchor,b=s+(d+.25)/anchor;
        min=Math.max(min,Math.min(a,b));max=Math.min(max,Math.max(a,b));
      }
      const scale=clamp(s+(lower?-1:1)*delta/(hi-lo),min,max);
      return [scale,clamp(d-anchor*(scale-s),-.25,.25)];
    }
    const [sx,x]=axis(bounds.l,bounds.r,fit.sx,fit.dx,dx/W,handle.includes('w'));
    const [sy,y]=axis(bounds.t,bounds.b,fit.sy,fit.dy,dy/H,handle.includes('n'));
    return {sx,sy,dx:x,dy:y};
  }
  // Work in the same fitted, rotated coordinate system as the mission walls.
  function placementTargets(number,board,layout,models,positions,wave=null,random=Math.random,hatchRolls={}){
    const mission=layout?.scenario??Number(number),targets={},occupied=[],players=[];
    if(!layout||!mission||(!wave&&mission===5))return targets;
    const px=(board.x1-board.x0)/board.width;
    const incoming=models.filter(m=>wave?wave.includes(m.key):m.side==='npo');
    // Betrayal reserves deploy in the same territory as the starting force.
    if(mission===13)wave=null;
    for(const m of models){
      const p=positions[m.key];
      if(!p||incoming.includes(m))continue;
      const base={...p,r:m.base/50.8*px};
      occupied.push(base);
      if(m.side==='player')players.push(base);
    }
    const {fit,rotation,walls,terrain}=layout;
    // A reinforcement phases through its rolled hatch even when closed.
    // Wall ends are exposed endpoints, never joints or open hatch edges.
    const {segmentDistance:distance,segmentGap}=trackingCore();
    const ends=layout.wallPieces.flatMap(w=>[w.a,w.b].filter(p=>!layout.wallPieces.some(other=>
      other!==w&&distance(p,other.a,other.b)<.25*px)));
    const access=layout.doors.filter(d=>d.kind==='hatch');
    const horizontal=leftDrop(number);
    const searchRooms=searchSites(number).map(([x,y])=>roomAt(Number(number),x,y));
    function zone(p,r){
      const {x,y}=imagePoint(layout,board,p);
      const rx=990*r/(rotation%2?(board.y1-board.y0)*fit.sy:(board.x1-board.x0)*fit.sx);
      const ry=840*r/(rotation%2?(board.x1-board.x0)*fit.sx:(board.y1-board.y0)*fit.sy);
      if(horizontal?x-rx<(number>6?197:178):y+ry>(number>6?735:725))return -1;
      const room=roomAt(Number(number),x,y);
      // Betrayal's dashed centre line is at x=535. Objective 1 is inside the vault.
      if(mission===13)return x-rx<535||searchRooms.includes(room)?-1:0;
      if(mission===3)return searchRooms.indexOf(room);
      if(mission===4)return room;
      return 0;
    }
    const drop=horizontal?{x:110,y:465}:{x:540,y:805};
    let u=(drop.x-45)/990,v=(drop.y-45)/840;
    for(let i=0;i<rotation;i++)[u,v]=[1-v,u];
    const source={x:board.x0+(board.x1-board.x0)*(.5+(u-.5)*fit.sx+fit.dx),y:board.y0+(board.y1-board.y0)*(.5+(v-.5)*fit.sy+fit.dy)};
    const counts=Array(7).fill(0),half=Math.floor(incoming.length/2);
    for(const [i,m] of incoming.entries()){
      const awakened=wave&&hatchRolls[m.key]==='wall-end';
      const r=m.base/50.8*px,door=wave&&!awakened&&access[hatchRolls[m.key]?hatchRolls[m.key]-1:Math.floor(random()*access.length)];
      if(wave&&!door&&!awakened)break;
      let best=null,score=-Infinity,bestGap=Infinity;
      const step=wave?px/8:mission===4&&i<half?px/6:px/3;
      // Keep full bases clear of the board rim and the physical width of
      // wall panels and pillars, even with small alignment errors.
      const edge=r+.5*px;
      // Search the full board when a crowded hatch forces a fallback.
      for(let x=board.x0+edge;x<board.x1-edge;x+=step){
        for(let y=board.y0+edge;y<board.y1-edge;y+=step){
          const p={x,y,r},room=wave?0:zone(p,r);
          if(room<0)continue;
          if(!wave&&mission===4&&(room===0)!==(i<half))continue;
          if(awakened&&!ends.some(e=>Math.hypot(x-e.x,y-e.y)<=r+px&&
            walls.every(([a,b])=>distance(e,a,b)<.25*px||segmentGap(p,e,a,b)>0)))continue;
          const excess=door?Math.max(0,distance(p,...door.access)-r-px):0;
          if(excess>bestGap)continue;
          if(occupied.some(q=>Math.hypot(x-q.x,y-q.y)<r+q.r+2))continue;
          const clearance=Math.min(...walls.map(([a,b])=>distance(p,a,b)))-r;
          if(clearance<.65*px||terrain.some(t=>t.kind!=='teleport'&&Math.hypot(x-t.x,y-t.y)<r+t.r+.2*px))continue;
          const engaged=wave&&players.some(q=>Math.hypot(x-q.x,y-q.y)<=r+q.r+px&&walls.every(([a,b])=>segmentGap(p,q,a,b)>0));
          const enemy=Math.min(...(players.length?players:[source]).map(q=>Math.hypot(x-q.x,y-q.y)));
          const spread=Math.min(12*px,...occupied.map(q=>Math.hypot(x-q.x,y-q.y)));
          const cover=walls.some(([a,b])=>distance(p,a,b)<=r+px&&segmentGap(p,source,a,b)===0)
            ||terrain.some(t=>t.kind!=='teleport'&&Math.hypot(x-t.x,y-t.y)<=r+t.r+px&&distance(t,p,source)<t.r);
          if(!wave&&mission!==4&&!cover)continue;
          const space=Math.min(clearance,1.25*px);
          const value=space+(wave?-enemy+(cover?px:0)-(engaged?100*px:0):spread-enemy*.1-counts[room]*40*px);
          // Prefer access within control range, otherwise the closest legal space.
          if(excess<bestGap||excess===bestGap&&value>score){
            bestGap=excess;score=value;best={...p,room,door:door?.id};
          }
        }
      }
      if(best){targets[m.key]=best;occupied.push(best);if(!wave)counts[best.room]++;}
    }
    return targets;
  }
  function insideSarcophagusRoom(layout,board,p){
    const {x,y}=imagePoint(layout,board,p);
    const inRoom=(u,v)=>roomAt(layout.number,u,v)===0;
    const inside=inRoom(x,y);
    const dx=.12*990/board.width,dy=.12*840/board.height;
    if([[dx,0],[-dx,0],[0,dy],[0,-dy]].some(([a,b])=>inRoom(x+a,y+b)!==inside))return null;
    return inside;
  }
  function mazeClosures(number,open,limit,random=Math.random){
    const layout=layouts[String(number).padStart(2,'0')];
    if(!layout||!Array.isArray(open)||!Number.isInteger(limit)||limit<1||limit>3)return null;
    const choices={breach:[],hatch:[]},counts={breach:0,hatch:0};
    layout.doors.forEach(([_x,_y,kind='hatch'],id)=>{
      const label=(kind==='breach'?'B':'H')+(++counts[kind]);
      if(open.includes(id))choices[kind].push({id,label});
    });
    const selected=[];
    for(const kind of ['breach','hatch']){
      const pool=choices[kind],count=Math.min(pool.length,kind==='breach'?1:limit);
      for(let i=0;i<count;i++)selected.push(pool.splice(Math.floor(random()*pool.length),1)[0]);
    }
    return selected;
  }
  return {imagePoint,panels:key=>panels[key],leftDrop,battlefields,accessFeatures,searchSites,mazeClosures,insideSarcophagusRoom,placementTargets,geometry,alignment,recapSarcophagus,fitBounds,fitRect,dragFit,dragPiece};
}
function snapCore(){
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const rays=Array.from({length:32},(_,k)=>[Math.cos(k*Math.PI/16),Math.sin(k*Math.PI/16)]);
  // Reject blocking terrain and wall caps, but allow photographed bases
  // to occupy teleport pads. A fitted base still needs image evidence.
  function terrainBlocked(point,r,walls=[],terrain=[]){
    const nearWall=([a,b])=>{
      const dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy;
      const t=den?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/den)):0;
      return dist(point,{x:a.x+t*dx,y:a.y+t*dy})<Math.max(3,r*.6);
    };
    return walls.some(nearWall)||terrain.some(t=>t.kind!=='teleport'&&dist(point,t)<Math.max(5,t.r*.75)+r*.2);
  }
  function snap(data,w,h,tap,r,blocked=()=>false){
    if(data.length!==w*h*4||!Number.isFinite(tap.x)||!Number.isFinite(tap.y)||!Number.isFinite(r))return null;
    r=Math.max(5,r);
    if(blocked({...tap,r}))return null;
    // Fit first, then hit-test: never pull the centre toward an empty-floor tap.
    const search=r*1.4,step=r>22?2:1,radiusStep=Math.max(.75,r/14),candidates=[],partial=[];
    const sample=(x,y)=>{x=Math.round(x);y=Math.round(y);return x<0||y<0||x>=w||y>=h?-1:(y*w+x)*4;};
    for(let y=Math.max(0,Math.round(tap.y-search));y<=Math.min(h-1,tap.y+search);y+=step)
      for(let x=Math.max(0,Math.round(tap.x-search));x<=Math.min(w-1,tap.x+search);x+=step){
        const offset=dist({x,y},tap);if(offset>search)continue;
        for(let rad=r*.78;rad<=r*1.42;rad+=radiusStep){
          let total=0,hits=0,octants=Array(8).fill(0),opposed=0,sign=[0,0],support=[],soft=[],softOctants=Array(8).fill(0),softSign=[0,0],radial=0,radialOctants=Array(8).fill(0);
          const band=Math.max(1.1,rad*.085);
          for(let k=0;k<rays.length;k++){
            const [dx,dy]=rays[k],i=sample(x+dx*(rad-band),y+dy*(rad-band)),j=sample(x+dx*(rad+band),y+dy*(rad+band));
            if(i<0||j<0){support.push(false);soft.push(false);continue;}
            const diffs=[data[i]-data[j],data[i+1]-data[j+1],data[i+2]-data[j+2]];
            const delta=diffs.reduce((a,b)=>Math.abs(a)>=Math.abs(b)?a:b,0),edge=Math.abs(delta);
            total+=Math.min(edge,65);const hit=edge>=16;support.push(hit);
            if(hit){hits++;octants[k>>2]++;sign[delta>0?0:1]++;}
            // A dim or interrupted base rim can still have real radial
            // contrast even when the strict full-rim test is not satisfied.
            const weak=edge>=10;soft.push(weak);
            if(weak){
              softOctants[k>>2]++;softSign[delta>0?0:1]++;
              const channel=diffs.findIndex(v=>v===delta),px=x+dx*rad,py=y+dy*rad;
              const l=sample(px-dy*band,py+dx*band),v=sample(px+dy*band,py-dx*band);
              // Tangential contrast from a wall, weapon or corner should
              // not count as evidence for a circular base perimeter.
              if(l>=0&&v>=0&&Math.abs(data[l+channel]-data[v+channel])<=edge*.9+3){
                radial++;radialOctants[k>>2]++;
              }
            }
          }
          for(let k=0;k<16;k++)if(support[k]&&support[k+16])opposed++;
          const score=total/32+hits*.65+opposed*.4-Math.abs(rad-r)*.7;
          const candidate={x,y,r:rad,detectedRadius:rad,score,offset};
          if(hits>=21&&octants.filter(n=>n>=2).length>=7&&opposed>=9&&Math.max(...sign)>=hits*.68&&score>=34)candidates.push(candidate);
          // Fallback for obscured / low contrast bases. Keep the same
          // geometric centre fit and require distributed, radial evidence.
          const weakHits=softSign[0]+softSign[1];
          let weakOpposed=0;for(let k=0;k<16;k++)if(soft[k]&&soft[k+16])weakOpposed++;
          if(weakHits-hits>=5&&total/Math.max(1,weakHits)<35&&rad>=r*.85&&rad<=r*1.30&&weakHits>=19&&softOctants.filter(n=>n>=2).length>=6&&weakOpposed>=6&&Math.max(...softSign)>=weakHits*.65&&radial>=15&&radialOctants.filter(n=>n>=2).length>=6){
            const weakScore=total/32+weakHits*.65+weakOpposed*.4+radial*.25-Math.abs(rad-r)*1.2;
            if(weakScore>=26)partial.push({...candidate,score:weakScore});
          }
        }
      }
    const ranked=(list)=>list.sort((a,b)=>b.score-a.score||a.offset-b.offset);
    // Preserve the proven strict fit whenever one exists. A weaker fit
    // must not turn a near-base miss into an assignment.
    const pool=candidates.length?ranked(candidates):ranked(partial);
    let best=pool[0];if(!best)return null;
    // Prefer a supported outer rim near the calibrated base size over the inner bevel.
    const outer=pool.filter(c=>dist(c,best)<=Math.max(1.5,r*.14)&&c.r>best.r&&c.score>=best.score*.62&&Math.abs(c.r-r)<Math.abs(best.r-r));
    if(outer.length)best=outer.sort((a,b)=>Math.abs(a.r-r)-Math.abs(b.r-r)||b.score-a.score)[0];
    if(blocked(best))return null;
    if(best.offset<=best.r*(candidates.length?.95:.9))return best;
    // A tap on a weapon/body protruding past a confidently fitted base is
    // still a tap on the miniature, not a new centre. Demand real connected
    // foreground at the tap; never simply enlarge the circular hit area.
    if(!candidates.length||best.offset>best.r*1.45)return null;
    const colour=p=>[data[p],data[p+1],data[p+2]];
    const contrast=(p,q)=>Math.max(...p.map((v,i)=>Math.abs(v-q[i])));
    const ux=(tap.x-best.x)/best.offset,uy=(tap.y-best.y)/best.offset;
    const background=[];
    for(const [dx,dy] of rays){
      if(dx*ux+dy*uy>.65)continue;
      const i=sample(best.x+dx*best.r*1.75,best.y+dy*best.r*1.75);
      if(i>=0)background.push(colour(i));
    }
    if(background.length<12)return null;
    const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
    const bg=[0,1,2].map(i=>median(background.map(p=>p[i])));
    const foreground=(x,y)=>{
      const i=sample(x,y);return i>=0&&contrast(colour(i),bg)>=30;
    };
    // Require a patch, not a single noisy pixel or soft halo.
    let around=0;
    for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)if(foreground(tap.x+x,tap.y+y))around++;
    if(around<7||!foreground(tap.x,tap.y))return null;
    // A visible protrusion must connect the tapped region to the fitted base.
    for(let d=best.r*.85;d<=best.offset;d+=1){
      const x=best.x+ux*d,y=best.y+uy*d;
      if(!foreground(x,y)&&!foreground(x-uy,y+ux)&&!foreground(x+uy,y-ux))return null;
    }
    return best;
  }
  // If a circular fit fails, a locally distinct foreground patch can still
  // support an explicitly confirmed placement. A blank floor tap cannot.
  function visibleForeground(data,w,h,tap,r){
    const sample=(x,y)=>{x=Math.round(x);y=Math.round(y);return x<0||y<0||x>=w||y>=h?null:(y*w+x)*4;};
    const bg=rays.flatMap(([dx,dy])=>[1.4,1.75].map(d=>sample(tap.x+dx*r*d,tap.y+dy*r*d))).filter(i=>i!==null);
    if(bg.length<24)return false;
    const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
    const background=[0,1,2].map(channel=>median(bg.map(i=>data[i+channel])));
    const foreground=(x,y)=>{
      const i=sample(x,y);return i!==null&&Math.max(...background.map((v,k)=>Math.abs(v-data[i+k])))>=18;
    };
    let hits=0,total=0,center=0;
    for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++)if(foreground(tap.x+x,tap.y+y))center++;
    const radius=Math.max(2,r*.45);
    for(let y=Math.ceil(-radius);y<=radius;y++)for(let x=Math.ceil(-radius);x<=radius;x++){
      if(x*x+y*y>radius*radius)continue;
      total++;if(foreground(tap.x+x,tap.y+y))hits++;
    }
    return center>=15&&hits>=total*.6;
  }
  // Fit the actual image independently of the estimated mission overlay.
  // Never silently accept a mask conflict; let the player verify the fit.
  // Retry at the higher display resolution when the analysis image misses.
  function snapDetail(detail,w,h,tap,r){
    if(!detail||detail.width<=w||detail.height<=h)return null;
    const sx=detail.width/w,sy=detail.height/h;
    if(Math.abs(sx-sy)>.02)return null;
    const full=typeof detail.data==='function'?detail.data():detail.data;
    const fitted=snap(full,detail.width,detail.height,{x:tap.x*sx,y:tap.y*sy},r*sx);
    return fitted?{...fitted,x:fitted.x/sx,y:fitted.y/sy,r:fitted.r/sx,detectedRadius:fitted.detectedRadius/sx,offset:fitted.offset/sx}:null;
  }
  function identify(data,w,h,tap,r,blocked=()=>false,detail=null){
    // Prefer a base fit on real camera detail rather than the downsampled board.
    const native=detail?.width>w&&detail.height>h?{...detail,data:typeof detail.data==='function'?detail.data():detail.data}:null;
    let hit=snapDetail(native,w,h,tap,r)||snap(data,w,h,tap,r),detailForeground=false;
    if(!hit&&native){
      const sx=native.width/w,sy=native.height/h;
      detailForeground=visibleForeground(native.data,native.width,native.height,{x:tap.x*sx,y:tap.y*sy},r*sx);
    }
    if(hit)return {hit,reason:blocked({...tap,r})||blocked(hit)?'terrain':null};
    if(detailForeground||visibleForeground(data,w,h,tap,r))return {hit:{x:tap.x,y:tap.y,r},reason:'uncertain'};
    return null;
  }
  return {snap,snapDetail,terrainBlocked,identify,visibleForeground};
}
function trackingUI(){
  const core=trackingCore(),calibration=calibrationCore(),maps=mapCore(),snapping=snapCore();
  let session=null,preview=null;
  // Keep tactical coordinates and the fast motion search on the established
  // 600 × 440 board. Retain genuine camera pixels for precise matching.
  const detailFrames=new WeakMap(),recapSources=new WeakMap();
  const detailFor=frame=>detailFrames.get(frame)||frame;
  const detailScale=(w,h,bw,bh)=>Math.max(1,Math.min(3,Math.floor(4*Math.min(w/bw,h/bh))/4));
  function trackingDetail(frame){
    const detail=detailFor(frame);
    if(detail===frame)return null;
    return {width:detail.width,height:detail.height,data:detail.getContext('2d').getImageData(0,0,detail.width,detail.height).data};
  }
  // One local checkpoint, separate from exported game saves and recap photos.
  // IndexedDB preserves typed identity patches without filling localStorage.
  let pendingWrite=Promise.resolve();
  function checkpointStore(value){
    // Storage can stall in a suspended tab. Never block a camera action or update indefinitely.
    let timer,expired=false;
    return new Promise((resolve,reject)=>{
      timer=setTimeout(()=>{expired=true;reject(Error('Board storage timed out'));},4000);
      const request=indexedDB.open('tombWorldRecon',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('board');
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(Error('Board storage unavailable'));
      request.onsuccess=()=>{
        const db=request.result;
        if(expired){db.close();return;}
        try{
          const tx=db.transaction('board',value?'readwrite':'readonly');
          const store=tx.objectStore('board');
          const op=value?store.put(value,'latest'):store.get('latest');
          tx.oncomplete=()=>resolve(op.result);
          tx.onabort=()=>reject(tx.error);
        }catch(error){reject(error);}
        finally{db.close();}
      };
    }).finally(()=>clearTimeout(timer));
  }
  function rememberBoard(s,config){
    if(!config.persistBoard||!s.mapped||!s.mapFit||!s.capture||!s.frame)return;
    try{
      if(!s.token.reconId){
        s.token.reconId=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
        config.persistBoard();
      }
      const {board,positions,capture,mapFit,mapEdits,mapRotation,turn,ready,activated,openDoors}=s;
      const record={version:1,id:s.token.reconId,mission:config.missionNumber,scenario:config.scenarioNumber,
        board,positions,capture,mapFit,mapEdits,mapRotation,turn,ready,activated,openDoors,
        bases:config.models.map(m=>[m.key,m.base]),
        image:s.frame.getContext('2d').getImageData(0,0,s.frame.width,s.frame.height),detail:trackingDetail(s.frame)};
      pendingWrite=checkpointStore(record).catch(()=>config.storageWarning?.());
    }catch{config.storageWarning?.();}
  }
  async function restoreBoard(s,config){
    const id=s.token.reconId;
    if(!config.persistBoard||!id||config.setup||config.rescan||s.frame)return;
    try{
      const row=await pendingWrite.then(()=>checkpointStore());
      if(!row||row.version!==1||row.id!==id||row.mission!==config.missionNumber||row.scenario!==config.scenarioNumber||
         session!==s||s.token.reconId!==id||s.frame||!config.valid())return;
      const {image,detail,board,positions,capture,mapFit,mapEdits,mapRotation,turn,ready,activated}=row;
      const bases=new Map(row.bases);
      if(!capture.rect||!mapFit||!positions||!(ready instanceof Set)||!(activated instanceof Set)||
         ![600,440].includes(image.width)||image.width+image.height!==1040||
         board.x1!==image.width||board.y1!==image.height||
         config.models.some(m=>bases.has(m.key)&&bases.get(m.key)!==m.base))return;
      function canvasFor(pixels){
        const c=document.createElement('canvas');c.width=pixels.width;c.height=pixels.height;
        c.getContext('2d').putImageData(pixels,0,0);return c;
      }
      const frame=canvasFor(image);
      if(detail)detailFrames.set(frame,canvasFor(new ImageData(detail.data,detail.width,detail.height)));
      const openDoors=[...(config.openDoors??row.openDoors)];
      const expectedDoorChanges=[...new Set([...row.openDoors,...openDoors])].filter(i=>row.openDoors.includes(i)!==openDoors.includes(i));
      const layout=maps.geometry(config.missionNumber,board,mapRotation,openDoors,mapFit,mapEdits,config.scenarioNumber);
      // A restored photo is only a comparison reference until a fresh scan passes.
      Object.assign(s,{frame,board,positions,capture,mapFit,mapEdits,mapRotation,turn,ready,activated,
        openDoors,expectedDoorChanges,walls:layout.walls,objectives:layout.objectives,mapped:true,unverified:true});
    }catch{ /* A missing or unreadable checkpoint never prevents normal setup. */ }
  }
  function resized(source,w,h){
    const out=document.createElement('canvas');out.width=w;out.height=h;
    out.getContext('2d').drawImage(source,0,0,w,h);return out;
  }
  function rectified(data,w,h,q,width,height,pad){
    const out=document.createElement('canvas');out.width=width+2*pad;out.height=height+2*pad;
    const ctx=out.getContext('2d'),im=ctx.createImageData(out.width,out.height);
    im.data.set(calibration.warp(data,w,h,q,out.width,out.height,pad));ctx.putImageData(im,0,0);return out;
  }
  function rotatedPhoto(source){
    const out=document.createElement('canvas');out.width=source.height;out.height=source.width;
    const ctx=out.getContext('2d');ctx.translate(out.width,0);ctx.rotate(Math.PI/2);ctx.drawImage(source,0,0);return out;
  }
  // Record the calibrated board using the source pixels, independently of
  // the logical analysis grid and its capped tracking-detail resolution.
  function registeredRecapPhoto(source,cal,frame){
    let corrected=source;
    if(cal.rectified){
      const q=cal.rawQuad.map(p=>({x:p.x*source.width,y:p.y*source.height,id:p.id}));
      const edge=(a,b)=>Math.hypot(q[a].x-q[b].x,q[a].y-q[b].y);
      const scale=Math.min((edge(0,1)+edge(2,3))/1200,(edge(1,2)+edge(3,0))/880);
      const w=Math.max(1,Math.round(600*scale)),h=Math.max(1,Math.round(440*scale)),pad=Math.max(1,Math.round(24*scale));
      const data=source.getContext('2d').getImageData(0,0,source.width,source.height).data;
      corrected=rectified(data,source.width,source.height,q,w,h,pad);
    }
    for(let i=0;i<(cal.perspective||0);i++)corrected=rotatedPhoto(corrected);
    const r=cal.rect,sw=r.w*corrected.width,sh=r.h*corrected.height;
    const scale=Math.min(sw/frame.width,sh/frame.height),out=document.createElement('canvas');
    out.width=Math.max(1,Math.round(frame.width*scale));out.height=Math.max(1,Math.round(frame.height*scale));
    const ctx=out.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.drawImage(corrected,r.x*corrected.width,r.y*corrected.height,sw,sh,0,0,out.width,out.height);
    return out;
  }
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function draw(canvas,frame,positions,models,board,walls,objectives,plan,showLabels,projected=false,selectedKey=null){
    const ctx=canvas.getContext('2d');
    const detail=detailFor(frame);
    canvas.width=detail.width;canvas.height=detail.height;
    ctx.setTransform(canvas.width/frame.width,0,0,canvas.height/frame.height,0,0);
    ctx.drawImage(detail,0,0,frame.width,frame.height);
    const ring=(p,color,r=11,dash=false)=>{ctx.save();ctx.setLineDash(dash?[5,4]:[]);ctx.strokeStyle='#06100c';ctx.lineWidth=5;ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.stroke();ctx.strokeStyle=color;ctx.lineWidth=2.5;ctx.stroke();ctx.restore();};
    const line=(a,b,c,dash=false,arrow=false)=>{ctx.save();ctx.setLineDash(dash?[7,5]:[]);ctx.strokeStyle='#06100c';ctx.lineWidth=6;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.strokeStyle=c;ctx.lineWidth=3;ctx.stroke();ctx.setLineDash([]);if(arrow){const t=Math.atan2(b.y-a.y,b.x-a.x);ctx.fillStyle=c;ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(b.x-12*Math.cos(t-.5),b.y-12*Math.sin(t-.5));ctx.lineTo(b.x-12*Math.cos(t+.5),b.y-12*Math.sin(t+.5));ctx.fill();}ctx.restore();};
    if(board&&showLabels){ctx.strokeStyle='#81b8ae';ctx.lineWidth=2;ctx.strokeRect(board.x0,board.y0,board.x1-board.x0,board.y1-board.y0);}
    if(showLabels){walls.forEach(([a,b])=>line(a,b,'#f0c66a'));objectives.forEach(p=>ring(p,'#f0c66a',8,true));}
    if(showLabels)models.forEach((m,i)=>{const p=positions[m.key];if(!p)return;const c=m.side==='npo'?'#76f5a8':'#91caff';const radius=Math.max(5,p.r||10);ring(p,c,radius+1);if(m.key===selectedKey)ring(p,'#f0c66a',radius+5,true);ctx.font='bold 11px system-ui';ctx.fillStyle='#06100c';ctx.fillRect(p.x-9,p.y-radius-10,19,13);ctx.fillStyle=c;ctx.textAlign='center';ctx.fillText(String(i+1),p.x,p.y-radius);});
    if(plan){
      const origin=positions[plan.actor];
      if(origin){
        const green='#76f5a8',red='#ff7f83',labels=[],marks=[];
        let marker=1;
        const tag=(p,text,color,radius=13)=>{
          ctx.save();ctx.font='bold 12px system-ui';ctx.textAlign='left';ctx.textBaseline='middle';
          const w=ctx.measureText(text).width+12,h=19;
          const candidates=[[p.x-w/2,p.y-radius-h-4],[p.x-w/2,p.y+radius+4],[p.x+radius+5,p.y-h/2],[p.x-radius-w-5,p.y-h/2]].map(([x,y])=>({x:Math.max(2,Math.min(frame.width-w-2,x)),y:Math.max(2,Math.min(frame.height-h-2,y)),w,h}));
          const overlaps=(a,b)=>a.x<b.x+b.w+3&&a.x+a.w+3>b.x&&a.y<b.y+b.h+3&&a.y+a.h+3>b.y;
          const centers=[origin,...marks.map(([point])=>point)];
          const avoidsPoints=c=>centers.every(point=>!overlaps(c,{x:point.x-10,y:point.y-10,w:20,h:20}));
          const rect=candidates.find(c=>avoidsPoints(c)&&labels.every(l=>!overlaps(c,l)))||candidates.find(c=>labels.every(l=>!overlaps(c,l)))||candidates[0];labels.push(rect);
          const end={x:Math.max(rect.x,Math.min(rect.x+w,p.x)),y:Math.max(rect.y,Math.min(rect.y+h,p.y))};
          const angle=Math.atan2(end.y-p.y,end.x-p.x);
          line({x:p.x+Math.cos(angle)*radius,y:p.y+Math.sin(angle)*radius},end,color);
          ctx.fillStyle='#06100c';ctx.fillRect(rect.x,rect.y,w,h);ctx.strokeStyle=color;ctx.lineWidth=1;ctx.strokeRect(rect.x,rect.y,w,h);ctx.fillStyle=color;ctx.fillText(text,rect.x+6,rect.y+h/2);ctx.restore();
        };
        function action(p,start){
          const d=p.destination,t=positions[p.target];
          if(d){
            const route=p.path||[start,d];
            for(let i=1;i<route.length;i++)line(route[i-1],route[i],green,false,i===route.length-1);
            ring(d,green,Math.max(12,origin.r||10),true);
            marks.push([d,(marker++)+' '+(p.teleport?'TELEPORT HERE':p.guardPad?'GUARD PAD':p.approachPad?'ENTER PAD':p.id==='dash'?'DASH HERE':'MOVE HERE'),green]);
          }
          if(p.terrainTarget){ring(p.terrainTarget,green,12,true);marks.push([p.terrainTarget,(marker++)+' '+(p.terrainLabel||'OPEN HATCH'),green]);}
          if(t){
            const attack=p.id==='shoot'||p.id==='fight',charge=p.id==='charge';
            if(attack||charge){
              line(d||start,t,red,true,true);ring(t,red,Math.max(12,t.r||10));
              marks.push([t,(marker++)+' '+(charge?'CHARGE TARGET':'ATTACK TARGET'),red]);
            }
          }
        }
        ring(origin,green,Math.max(12,origin.r||10),projected);
        action(plan,origin);
        // Draw labels last so routes cannot obscure the numbered instructions.
        tag(origin,'1 '+(plan.actorLabel||(projected?'CONFIRMED NPO':'ACTING NPO')),green,Math.max(12,origin.r||10));
        // Number 1 is reserved for the actor; destination and target follow.
        for(const [point,label,color] of marks)tag(point,label.replace(/^\d+/,n=>String(Number(n)+1)),color);
        // The number is anchored to each route endpoint even when its text
        // label has to move to avoid another label or the edge of the image.
        [[origin,'1',green],...marks.map(([p,label,color])=>[p,String(Number(label.split(' ')[0])+1),color])].forEach(([p,n,color])=>{
          ctx.save();ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
          ctx.beginPath();ctx.arc(p.x,p.y,9,0,Math.PI*2);ctx.fillStyle='#06100c';ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.stroke();ctx.fillStyle=color;ctx.fillText(n,p.x,p.y);ctx.restore();
        });
      }
    }
  }
  function open(host,config){
    if(!host||!config||document.documentElement.dataset.camera!=='on')return;
    if(config.models.some(m=>!Number.isFinite(m.base)||m.base<=0))throw Error('Operative base dimensions are unavailable.');
    if(!session||session.token!==config.token){session={token:config.token,board:null,positions:{},walls:[],objectives:[],mapped:false,frame:null,turn:null,activated:new Set(),ready:new Set(),mapRotation:0,mapFit:null,mapEdits:{},openDoors:[...(config.openDoors||[])],capture:null,expectedDoorChanges:[]};}
    if(config.missionNumber==='13')session.openDoors=[...config.openDoors];
    preview=null;
    const s=session,models=config.models.map(m=>({...m}));
    let frame=null,positions={},board=null,walls=[],objectives=[],mapped=false,stage='photo',wallStart=null,selected='',plan=null,seq=0,raw=null,crop=null,dragging=null,autoRectified=false,markerOrder=null,mapLayout=null,rotation=0,mapFit=null,openDoors=[],diagnostics=[],capture=null,reused=false,suppressCanvasClick=false,pendingPlacement=null;
    let pendingMove=null,postMoveComparison=null,moveReviewed=false,contactReview=null,correctionActor=null;
    const movingKey=()=>pendingMove?.actor||config.movingKey||correctionActor||null;
    function outsideMoveRadius(p){
      const prior=s.positions[config.movingKey];
      if(!prior||!board||!config.moveRadius)return false;
      // Include the same quarter-inch centering tolerance as the path measurement.
      return core.dist(core.physical(prior,board),core.physical(p,board))>config.moveRadius+.25;
    }
    const activationScope=()=>config.turn+':'+String(config.scanKey||'').split(':')[1];
    const scene=()=>({board,positions,models,walls,terrain:mapLayout?.terrain||[],mapped});
    const actionsFor=(actor,inside,planned=[])=>config.actionOrder(actor,inside,planned)||[];
    const hasAction=(actor,id,inside,planned=[])=>actionsFor(actor,inside,planned).some(x=>String(x).toLowerCase().split(' ')[0]===id);
    function validRuling(){
      const decision=s.controlRuling;
      if(!decision||decision.scope!==activationScope()||decision.walls!==JSON.stringify(walls))return null;
      // The ruling belongs to the measured board positions, not a future
      // move, a changed opponent or a different activation.
      const keys=models.filter(m=>m.key===decision.actor||m.side==='player').map(m=>m.key);
      if(keys.some(key=>!positions[key]||!decision.positions[key]||core.dist(positions[key],decision.positions[key])>Math.max(1,(board.x1-board.x0)/board.width*.10)))return null;
      if(decision.target&&!models.some(m=>m.key===decision.target))return null;
      return decision;
    }
    function recordControlRuling(actor,outside,target=null){
      s.controlRuling={actor,outside,target,scope:activationScope(),walls:JSON.stringify(walls),positions:Object.fromEntries(Object.entries(positions).map(([key,p])=>[key,{x:p.x,y:p.y}]))};
    }
    function offerControlReview(actor,contacts,canCorrect=false){
      if(!contacts.length)return false;
      contactReview={actor,contacts,canCorrect};
      plan=null;stage='control-review';update();return true;
    }
    const fullIdentification=Boolean(config.identifyAll||config.targeting);
    const perspectiveKey='tombWorldSolo.reconPerspective.v1';
    const validRotation=value=>Number.isInteger(value)&&value>=0&&value<4;
    function savedPerspectives(){
      try{return JSON.parse(localStorage.getItem(perspectiveKey))||{};}catch{return {};}
    }
    function preferredPerspective(mode){
      const saved=savedPerspectives()[mode];
      // AprilTags already establish a stable board orientation. In particular,
      // marker 0 at the player's far-left corner needs no extra flip. Only the
      // unrectified camera feed defaults to the opposite-side (180°) view.
      return validRotation(config.defaultPerspective)?config.defaultPerspective:validRotation(saved)?saved:mode==='tagged'?0:2;
    }
    function savePerspective(){
      try{localStorage.setItem(perspectiveKey,JSON.stringify({...savedPerspectives(),[orientationMode]:photoRotation}));}catch{}
    }
    let orientationMode=s.capture?(s.capture.rectified?'tagged':'raw'):null;
    let mapEdits=s.mapEdits||{},layoutEdited=false,terrainLocked=false,photoRotation=s.capture?.perspective??preferredPerspective('raw'),rawQuad=null,forceRecalibration=Boolean(config.rescan);
    host.innerHTML='<section class="recon-tracking"><p class="rt-status" role="status" aria-live="polite"></p><p class="rt-metadata rt-ap-progress" hidden></p><div class="rt-camera"><p class="rt-camera-state rt-metadata" role="status">Connecting to overhead camera…</p><button type="button" class="btn secondary rt-refresh">Refresh Camera</button><div class="rt-capture-preview" hidden><div class="rt-capture-loading" role="status" hidden>Preparing battlefield image…</div><img alt="Latest camera image" hidden><button type="button" class="btn secondary rt-use-photo" hidden>Use This Photo</button></div><div class="rt-work" hidden><div class="rt-recommendation" hidden></div><div class="recon-frame"><canvas aria-label="Battlefield photograph and tactical overlays"></canvas></div><div class="rt-controls"></div></div></div>'+(config.setup?'':'<div class="wizard-actions"><button type="button" class="btn ghost rt-manual">Use Manual Guide</button></div>')+'</section>';
    const get=q=>host.querySelector(q),status=get('.rt-status'),canvas=get('canvas'),controls=get('.rt-controls'),work=get('.rt-work'),recommendation=get('.rt-recommendation');
    const loupe=document.createElement('canvas');
    loupe.className='rt-drag-loupe';loupe.hidden=true;loupe.setAttribute('aria-hidden','true');work.append(loupe);
    const hideLoupe=()=>{loupe.hidden=true;};
    const tell=t=>status.textContent=t;
    // The numbered portrait is the current identification prompt. Previous
    // and next let the player skip an unclear model or revisit an assignment.
    const identity=document.createElement('div');identity.className='rt-identify';identity.hidden=true;
    identity.setAttribute('role','group');identity.setAttribute('aria-label','Miniature to identify');
    identity.innerHTML='<div class="rt-identify-portrait"><img alt="" hidden><span>No portrait</span></div><div class="rt-identify-info"><strong class="rt-identify-name" aria-live="polite"></strong><div class="rt-identify-footer"><span class="rt-identify-progress" role="status"></span><div class="rt-identify-nav"><button type="button" class="btn ghost rt-prev-model" aria-label="Previous miniature" title="Previous miniature">‹</button><button type="button" class="btn ghost rt-next-model" aria-label="Next miniature" title="Next miniature">›</button></div></div></div>';
    status.before(identity);
    const portrait=identity.querySelector('img'),portraitFallback=identity.querySelector('.rt-identify-portrait span'),identityName=identity.querySelector('.rt-identify-name'),identityProgress=identity.querySelector('.rt-identify-progress'),prevModel=identity.querySelector('.rt-prev-model'),nextModel=identity.querySelector('.rt-next-model');
    portrait.onerror=()=>{portrait.hidden=true;portraitFallback.hidden=false;};
    let setupSide=null,updatingPhoto=false;
    const identityRoster=()=>setupSide?models.filter(m=>m.side===setupSide):models;
    const stepTitle=document.createElement('strong');
    stepTitle.hidden=true;identity.before(stepTitle);
    function selectAdjacentModel(step){
      const roster=identityRoster();
      const index=roster.findIndex(m=>m.key===selected),next=roster[index+step];
      if(stage!=='identify'||!next||updatingPhoto)return;
      selected=next.key;pendingPlacement=null;update();
    }
    prevModel.onclick=()=>selectAdjacentModel(-1);nextModel.onclick=()=>selectAdjacentModel(1);
    function showIdentity(current,missing){
      if(!current){identity.hidden=true;return;}
      const roster=identityRoster(),index=roster.indexOf(current);
      identity.hidden=false;identity.dataset.modelKey=current.key;
      identityName.textContent=(models.indexOf(current)+1)+'. '+current.name;
      identityProgress.textContent=(roster.length-missing.length)+'/'+roster.length+(guidedKeys?' identified on the battlefield':' identified');
      prevModel.disabled=index<=0;nextModel.disabled=index>=roster.length-1;
      identity.querySelector('.rt-identify-nav').hidden=roster.length<=1;
      if(current.portrait){
        if(portrait.getAttribute('src')!==current.portrait){
          portraitFallback.hidden=true;portrait.hidden=false;
          portrait.alt=current.name;portrait.src=current.portrait;
        }else portrait.alt=current.name;
      }else{portrait.removeAttribute('src');portrait.hidden=true;portraitFallback.hidden=false;}
    }
    const cameraState=get('.rt-camera-state'),refresh=get('.rt-refresh'),capturePreview=get('.rt-capture-preview'),previewImage=capturePreview.querySelector('img'),loading=capturePreview.querySelector('.rt-capture-loading'),usePhoto=get('.rt-use-photo');
    const tracking=get('.recon-tracking'),cameraTools=get('.rt-camera'),photoFrame=get('.recon-frame');
    const connection=window.TombWorldCamera.settings(cameraTools,()=>void captureCamera());
    const resolution=document.createElement('p');resolution.className='rt-camera-resolution';resolution.hidden=true;
    connection.querySelector('.rt-camera-config-status')?.after(resolution);
    let sourceResolution='',positioning=null;
    const canPosition=()=>stage==='crop'||(config.setup&&['terrain','identify'].includes(stage)&&!Object.keys(positions).length);
    function setRefreshAction(label,primary=false){refresh.textContent=label;refresh.classList.toggle('primary',primary);refresh.classList.toggle('secondary',!primary);}
    function reportResolution(){
      resolution.hidden=!sourceResolution;
      const detail=frame?detailFor(frame):null;
      resolution.textContent='Camera source: '+sourceResolution+(detail?' · Display: '+detail.width+' × '+detail.height+' px':'')+(board&&detail?' · Tracking detail: '+detail.width+' × '+detail.height+' px':'');
    }
    // Maintenance is normally unnecessary during a confirmed tactical plan.
    // Keep the same live camera controls accessible without crowding the action.
    const maintenance=document.createElement('details');maintenance.className='rt-camera-tools';maintenance.hidden=true;
    const maintenanceSummary=document.createElement('summary');maintenanceSummary.textContent='Camera Tools';maintenance.append(maintenanceSummary);
    cameraTools.after(maintenance);
    const recalibrate=document.createElement('button');recalibrate.type='button';recalibrate.className='btn ghost rt-recalibrate';recalibrate.textContent='Recalibrate Camera';
    recalibrate.onclick=()=>{forceRecalibration=true;resetCalibration(false);};
    let planLayout=false;
    // Keep the collapsed connection control beside Refresh, but show the
    // photograph and its confirmation controls before an expanded settings panel.
    function placeConnection(){
      const previous=connection.open?(planLayout?capturePreview:work):refresh;
      if(previous.nextElementSibling===connection)return;
      const focused=connection.contains(document.activeElement)?document.activeElement:null;
      previous.after(connection);
      focused?.focus({preventScroll:true});
    }
    connection.addEventListener('toggle',placeConnection);
    placeConnection();
    // Decision screens lead with the full photograph; calibration retains its
    // existing camera-first controls. Reparent rather than duplicate the canvas.
    function setPlanLayout(enabled){
      if(planLayout===enabled)return false;
      planLayout=enabled;
      tracking.classList.toggle('rt-plan-screen',enabled);
      if(enabled){
        maintenance.before(work);maintenance.append(cameraTools);maintenance.hidden=false;cameraTools.append(recalibrate);
        photoFrame.after(recommendation);
      }else{
        maintenance.before(cameraTools);capturePreview.after(work);work.prepend(recommendation);
        maintenance.open=false;maintenance.hidden=true;recalibrate.remove();
      }
      placeConnection();
      return true;
    }
    function cancelCapture(){seq++;positioning=null;controller?.abort();preview=null;dragging=null;hideLoupe();}
    if(config.setup&&config.settings){
      const menu=document.createElement('button');menu.type='button';menu.className='btn ghost';menu.textContent='Game Menu';
      menu.onclick=()=>{cancelCapture();config.settings();};
      connection.append(menu);
    }
    const progress=get('.rt-ap-progress'),active=models.find(m=>m.key===config.actorKey);
    if(active&&!config.setup){
      progress.hidden=false;
      progress.textContent=active.name+' · '+active.ap+' AP remaining'+(config.completedActions?.length?' · Completed: '+config.completedActions.join(', '):'');
    }
    const actionLabel=id=>id==='operate-hatch'?'Operate Hatch':id==='fall-back'?'Fall Back':id[0].toUpperCase()+id.slice(1);
    const isMove=p=>['reposition','dash','charge','fall-back'].includes(p.id);
    const cost=p=>p.id==='fall-back'?2:1;
    // Never batch physical movements: every move needs its own photograph.
    function finishMove(snapshot){
      const completed=pendingMove;pendingMove=null;
      if(!completed)return;
      if(!snapshot)delete s.positions[completed.actor];
      config.accept({...completed,movementConfirmed:true,confirmedFollowUp:null},snapshot);
    }
    function confirmPlan(button){
      if(!live()||button.disabled)return;
      button.disabled=true;
      preview={frame,positions,models,board,walls,objectives,plan};
      if(isMove(plan)){
        s.controlRuling=null;pendingMove=plan;
        void captureCamera();
        return;
      }
      if(plan.id==='operate-hatch'){
        const door=mapLayout?.doors.find(d=>d.id===plan.doorId&&!d.open&&d.kind==='hatch');
        if(!door){button.disabled=false;return;}
        openDoors=[...new Set([...openDoors,door.id])];refreshMap();mapped=true;
        s.openDoors=[...openDoors];s.walls=walls;s.mapped=true;
        s.expectedDoorChanges=[...new Set([...(s.expectedDoorChanges||[]),door.id])];
        config.terrainChanged?.(s.openDoors);
      }
      config.accept({...plan,movementConfirmed:false,confirmedFollowUp:null},core.rangeSnapshot(board,positions,models));
    }
    const button=(label,fn,kind='secondary')=>{const b=document.createElement('button');b.type='button';b.className='btn '+kind;b.textContent=label;b.onclick=fn;return b;};
    const live=()=>session===s&&host.isConnected&&document.documentElement.dataset.camera==='on'&&config.valid();
    // Clamp handles to the visible photo so even a misaligned overlay can
    // be grabbed and brought back into view.
    function alignmentHandles(){
      if(stage!=='terrain'||terrainLocked||!mapLayout||!mapFit||!board)return null;
      const bounds=maps.fitBounds(config.missionNumber,board,rotation);
      if(!bounds)return null;
      const rect=maps.fitRect(board,bounds,mapFit),pad=Math.max(12,frame.width/45);
      const x=v=>Math.max(pad,Math.min(frame.width-pad,v)),y=v=>Math.max(pad,Math.min(frame.height-pad,v));
      const left=x(rect.x),right=x(rect.x+rect.w),top=y(rect.y),bottom=y(rect.y+rect.h);
      return {bounds,left,right,top,bottom,corners:[['nw',left,top],['ne',right,top],['se',right,bottom],['sw',left,bottom]]};
    }
    function invalidateAlignment(){
      layoutEdited=true;refreshMap();
    }
    function reviewTerrain(){
      stopGuide();
      pendingPlacement=null;plan=null;terrainLocked=true;stage='terrain';update();
    }
    // A board correction fixes the camera record, without starting another action.
    const canCorrectMarkers=()=>stage==='terrain'&&terrainLocked&&mapLayout&&!reused&&
      !config.setup&&!guide&&models.every(m=>positions[m.key]);
    function markerAt(p){
      if(!canCorrectMarkers())return null;
      const reach=14*frame.width/canvas.getBoundingClientRect().width;
      return models.filter(m=>core.dist(p,positions[m.key])<=Math.max(positions[m.key].r,reach))
        .sort((a,b)=>core.dist(p,positions[a.key])-core.dist(p,positions[b.key]))[0];
    }
    function movableAt(p){
      // Use a touch-sized hit region in displayed pixels, regardless of capture resolution.
      const reach=Math.max(10,22*frame.width/canvas.getBoundingClientRect().width),candidates=[];
      for(const t of mapLayout.terrain){
        const d=core.dist(p,t),r=Math.max(reach,t.r*.65+reach*.5);
        if(d<=r)candidates.push({kind:'terrain',id:t.id,rank:d/r});
      }
      for(const w of mapLayout.wallPieces.filter(w=>w.floating)){
        const d=core.segmentDistance(p,w.a,w.b);
        if(d<=reach)candidates.push({kind:'walls',id:w.group,wallId:w.id,rank:d/reach});
      }
      return candidates.sort((a,b)=>a.rank-b.rank)[0]||null;
    }
    function loupeAnchor(piece,p){
      if(piece.kind==='terrain')return null;
      const w=mapLayout.wallPieces.find(w=>w.id===piece.wallId);
      if(!w)return null;
      const dx=w.b.x-w.a.x,dy=w.b.y-w.a.y,len=dx*dx+dy*dy;
      return {id:w.id,t:len?Math.max(0,Math.min(1,((p.x-w.a.x)*dx+(p.y-w.a.y)*dy)/len)):0};
    }
    function showLoupe(e){
      let center=null;
      if(dragging?.kind==='identify'&&stage==='identify'&&selected===dragging.key){
        // Aim at the finger's current position; selection happens only on release.
        const p=canvasPoint(e);
        if(board&&core.inside(p,board))center=p;
      }else if((dragging?.kind==='move-review'&&stage==='move-review')||(dragging?.kind==='marker'&&stage==='terrain')){
        center=positions[dragging.key];
      }else if(dragging?.kind==='piece'&&terrainLocked&&stage==='terrain'&&mapLayout){
        const piece=dragging.piece;
        // Magnify the actual edited marker, including an off-center grab or a
        // piece constrained by the edge of the board, not just the fingertip.
        center=piece.kind==='terrain'?mapLayout.terrain.find(t=>t.id===piece.id):null;
        if(piece.kind==='walls'){
          const anchor=dragging.anchor,w=mapLayout.wallPieces.find(w=>w.id===anchor?.id);
          if(w)center={x:w.a.x+(w.b.x-w.a.x)*anchor.t,y:w.a.y+(w.b.y-w.a.y)*anchor.t};
        }
      }
      if(!center){hideLoupe();return;}
      const viewport=window.visualViewport,
        left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,
        vw=viewport?.width||document.documentElement.clientWidth,vh=viewport?.height||window.innerHeight,
        margin=8,gap=36,size=Math.min(132,vw-2*margin,vh-2*margin);
      if(size<64){hideLoupe();return;}
      const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
      let x=e.clientX-size/2,y=e.clientY-gap-size;
      // Prefer above the hand; choose a clear side when close to the top.
      if(y<top+margin){
        y=e.clientY-size/2;
        if(e.clientX-left>left+vw-e.clientX&&e.clientX-gap-size>=left+margin)x=e.clientX-gap-size;
        else if(e.clientX+gap+size<=left+vw-margin)x=e.clientX+gap;
        else if(e.clientX-gap-size>=left+margin)x=e.clientX-gap-size;
        else{x=e.clientX-size/2;y=e.clientY+gap;}
      }
      x=clamp(x,left+margin,left+vw-size-margin);y=clamp(y,top+margin,top+vh-size-margin);
      loupe.style.left=x+'px';loupe.style.top=y+'px';
      loupe.style.width=size+'px';loupe.style.height=size+'px';
      const pixels=Math.round(size*Math.min(3,window.devicePixelRatio||1));
      if(loupe.width!==pixels||loupe.height!==pixels){loupe.width=pixels;loupe.height=pixels;}
      const ctx=loupe.getContext('2d'),rect=canvas.getBoundingClientRect(),zoom=2.5;
      // Crop the already rendered high-resolution photograph and overlays.
      // The preview is independent of the main canvas and cannot affect input.
      const sw=canvas.width/rect.width*size/zoom,sh=canvas.height/rect.height*size/zoom;
      const sx=center.x/frame.width*canvas.width-sw/2,sy=center.y/frame.height*canvas.height-sh/2;
      // Leave the center fixed at the piece even at an edge of the board.
      const cx=Math.max(0,sx),cy=Math.max(0,sy),cw=Math.min(canvas.width,sx+sw)-cx,ch=Math.min(canvas.height,sy+sh)-cy;
      ctx.fillStyle='#07140f';ctx.fillRect(0,0,pixels,pixels);
      if(cw>0&&ch>0)ctx.drawImage(canvas,cx,cy,cw,ch,(cx-sx)/sw*pixels,(cy-sy)/sh*pixels,cw/sw*pixels,ch/sh*pixels);
      // Short aiming ticks on the edges leave the center of the photo clear.
      const mid=pixels/2,tick=pixels*.18,edge=pixels*.045;
      ctx.beginPath();
      ctx.moveTo(mid,edge);ctx.lineTo(mid,edge+tick);ctx.moveTo(mid,pixels-edge);ctx.lineTo(mid,pixels-edge-tick);
      ctx.moveTo(edge,mid);ctx.lineTo(edge+tick,mid);ctx.moveTo(pixels-edge,mid);ctx.lineTo(pixels-edge-tick,mid);
      ctx.lineCap='round';ctx.strokeStyle='#06100c';ctx.lineWidth=pixels/22;ctx.stroke();
      ctx.strokeStyle='#f2fff7';ctx.lineWidth=pixels/44;ctx.stroke();
      loupe.dataset.centerX=String(center.x);loupe.dataset.centerY=String(center.y);
      loupe.hidden=false;
    }
    let guide=null,guideTimer=null,guideUnavailable=false;
    const guidedKeys=config.guidedWave||null;
    function beginGuide(){
      if(setupSide==='player'||!config.guidePlacement||!mapLayout||guide||(!config.setup&&!guidedKeys))return;
      const targets=maps.placementTargets(config.missionNumber,board,mapLayout,models,positions,guidedKeys,Math.random,config.hatchRolls);
      if(!Object.keys(targets).length){
        guideUnavailable=true;
        return;
      }
      if(config.setup&&models.some(m=>m.side==='player'))setupSide='npo';
      guide={targets,baseline:frame,review:false};
      selected=Object.keys(targets)[0];
      guideTimer=setTimeout(scanGuide,1200);
    }
    function stopGuide(){
      clearTimeout(guideTimer);
      guide=null;guideUnavailable=false;
    }
    function guideStatus(key){
      const p=positions[key],target=guide.targets[key];
      return core.placementStatus(p,target,board);
    }
    function paintGuide(){
      const ctx=canvas.getContext('2d');
      ctx.save();
      ctx.setTransform(canvas.width/frame.width,0,0,canvas.height/frame.height,0,0);
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 15px system-ui';
      function circle(p,r,color,label,dashed){
        ctx.setLineDash(dashed?[6,4]:[]);
        ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);
        ctx.lineWidth=5;ctx.strokeStyle='#06100c';ctx.stroke();
        ctx.lineWidth=2.5;ctx.strokeStyle=color;ctx.stroke();
        ctx.setLineDash([]);ctx.strokeStyle='#06100c';ctx.lineWidth=4;
        ctx.strokeText(label,p.x,p.y);ctx.fillStyle=color;ctx.fillText(label,p.x,p.y);
      }
      models.forEach((m,i)=>{
        const target=guide.targets[m.key];if(!target)return;
        const status=guideStatus(m.key);
        if(status!=='matched')circle(target,target.r,'#ffdc58',String(i+1),true);
        if(status!=='pending')circle(positions[m.key],target.r,status==='matched'?'#76f5a8':'#ff7676',String(i+1),false);
      });
      ctx.restore();
    }
    function resumeGuide(){
      if(!guide||!live())return;
      pendingPlacement=null;guide.review=false;guide.previous=null;update();void scanGuide();
    }
    async function scanGuide(){
      clearTimeout(guideTimer);
      const run=guide;
      if(!run||!live()||stage!=='identify'||run.busy||run.review)return;
      run.busy=true;
      const request=new AbortController(),timeout=setTimeout(()=>request.abort(),12000);
      try{
        const photo=await cameraFrame(request.signal);
        if(!live()||guide!==run||stage!=='identify'||run.review)return;
        if(Math.abs(photo.width/photo.height-capture.rawAspect)>.025)throw Error('Camera framing changed');
        const detail=registeredRecapPhoto(photo,capture,frame);
        const {width:w,height:h}=frame,out=resized(detail,w,h);
        const pixels=c=>c.getContext('2d').getImageData(0,0,w,h).data;
        const data=pixels(out),before=pixels(run.baseline);
        const stable=run.previous&&core.stableImage(run.previous,data,w,h);
        run.previous=data;
        if(!stable||dragging)return;
        const found=core.placementMatches(before,data,w,h,run.targets,positions,walls);
        for(const key in run.targets){
          // A slight shift in the measured centre near the threshold should
          // not turn an accepted base red while other models are being placed.
          if(found[key]&&guideStatus(key)==='matched'&&core.dist(found[key],positions[key])<.4*found[key].r&&
             core.placementStatus(found[key],run.targets[key],board)==='offset')found[key]=positions[key];
          delete positions[key];
        }
        Object.assign(positions,found);
        frame=out;if(detail.width>w)detailFrames.set(out,detail);
        recapSources.set(out,{source:photo,cal:capture});
        // Freeze the first complete wave. Offsets need review, not another
        // automatic scan while the player is trying to correct a marker.
        run.review=Object.keys(run.targets).every(key=>positions[key]);
        const roster=identityRoster();
        selected=roster.find(m=>!positions[m.key])?.key||roster.find(m=>run.targets[m.key]&&guideStatus(m.key)==='offset')?.key||selected;
        update();
      }catch(error){
        if(live()&&guide===run){run.review=true;update();tell('Camera scan failed. Retry or correct positions manually.');}
      }finally{
        clearTimeout(timeout);run.busy=false;
        if(live()&&guide===run&&!run.review&&stage==='identify')guideTimer=setTimeout(scanGuide,1100);
      }
    }
    function moveReviewError(){
      if(!positions[selected])return 'Select the miniature’s new position on the photo.';
      if(outsideMoveRadius(positions[selected])){
        const origin=s.positions[config.movingKey];
        const distance=core.dist(core.physical(origin,board),core.physical(positions[selected],board));
        return 'Marker is '+distance.toFixed(1)+'″ from the start. Check the marker and miniature against the dashed '+config.moveRadius+'″ circle.';
      }
      if(config.validateMove&&mapLayout)return config.validateMove(maps.imagePoint(mapLayout,board,positions[selected]));
    }
    function showMoveFeedback(error){
      const note=recommendation.querySelector('.rt-move-feedback');
      if(!note)return;
      const text=error||'Drag the highlighted marker to adjust it if needed.';
      if(note.textContent!==text)note.textContent=text;
      note.classList.toggle('rt-move-warning',Boolean(error));
    }
    function paintMoveReview(){
      showMoveFeedback(moveReviewError());
      if(!positions[selected]||!outsideMoveRadius(positions[selected]))return;
      const origin=s.positions[config.movingKey],ctx=canvas.getContext('2d');
      const rx=config.moveRadius*(board.x1-board.x0)/board.width;
      const ry=config.moveRadius*(board.y1-board.y0)/board.height;
      ctx.save();ctx.setLineDash([7,5]);ctx.beginPath();
      ctx.ellipse(origin.x,origin.y,rx,ry,0,0,Math.PI*2);
      ctx.strokeStyle='#06100c';ctx.lineWidth=5;ctx.stroke();
      ctx.strokeStyle='#ffd077';ctx.lineWidth=2.5;ctx.stroke();ctx.restore();
    }
    const repaint=()=>{
      canvas.classList.toggle('rt-crop-mode',stage==='crop');
      canvas.classList.toggle('rt-map-mode',stage==='terrain'&&Boolean(mapLayout));
      canvas.classList.toggle('rt-identify-mode',stage==='identify'||stage==='move-review');
      if(!frame)return;
      // Guided bases already have a single numbered ring at the measured centre.
      const visible=guide&&stage==='identify'?Object.fromEntries(Object.entries(positions).filter(([k])=>!guide.targets[k])):positions;
      draw(canvas,frame,visible,models,board,['identify','move-review'].includes(stage)&&mapLayout?[]:walls,['identify','move-review'].includes(stage)&&mapLayout?[]:objectives,plan,stage!=='plan'||!plan,reused,['identify','move-review'].includes(stage)?selected:null);
      if(stage==='move-review')paintMoveReview();
      if(['control-review','correct-shot'].includes(stage)&&contactReview){
        const ctx=canvas.getContext('2d');
        for(const key of [contactReview.actor.key,...contactReview.contacts.map(c=>c.key)]){
          const p=positions[key];if(!p)continue;
          ctx.save();ctx.lineWidth=6;ctx.strokeStyle='#06100c';ctx.beginPath();ctx.arc(p.x,p.y,(p.r||10)+5,0,Math.PI*2);ctx.stroke();
          ctx.lineWidth=3;ctx.strokeStyle='#ffd077';ctx.stroke();ctx.restore();
        }
      }
      if(stage==='identify'&&guide)paintGuide();
      if(stage==='identify'&&pendingPlacement){
        const ctx=canvas.getContext('2d'),p=pendingPlacement.hit;
        ctx.save();ctx.setLineDash([4,3]);ctx.strokeStyle='#06100c';ctx.lineWidth=5;ctx.beginPath();ctx.arc(p.x,p.y,p.r+1,0,Math.PI*2);ctx.stroke();ctx.strokeStyle='#f0c66a';ctx.lineWidth=2.5;ctx.stroke();ctx.restore();
      }
      if(mapLayout&&stage==='terrain'){
        const c=canvas.getContext('2d');c.font='bold 11px system-ui';c.textAlign='center';
        for(const w of mapLayout.wallPieces.filter(w=>terrainLocked&&w.floating)){
          const x=(w.a.x+w.b.x)/2,y=(w.a.y+w.b.y)/2;
          c.fillStyle='#f0c66a';c.strokeStyle='#06100c';c.lineWidth=1.5;c.beginPath();c.arc(x,y,Math.max(5,frame.width/90),0,Math.PI*2);c.fill();c.stroke();
        }
        for(const p of mapLayout.terrain){c.strokeStyle='#eacb83';c.lineWidth=terrainLocked?2:1.3;c.setLineDash(terrainLocked?[]:[3,3]);c.beginPath();c.arc(p.x,p.y,Math.max(5,p.r*.65),0,Math.PI*2);c.stroke();}c.setLineDash([]);
        for(const p of mapLayout.doors){c.fillStyle=p.open?'#76f5a8':'#f0c66a';if(p.kind==='breach'){c.beginPath();c.arc(p.x,p.y,5,0,Math.PI*2);c.fill();}else c.fillRect(p.x-4,p.y-4,8,8);}
        canvas.dataset.terrainLocked=String(terrainLocked);
        canvas.dataset.terrainPieces=JSON.stringify({walls:mapLayout.wallPieces,terrain:mapLayout.terrain,doors:mapLayout.doors,fit:mapLayout.fit,rotation:mapLayout.rotation});
        const h=alignmentHandles();
        if(h){
          c.save();c.strokeStyle='#8ff5ca';c.lineWidth=1.5;c.setLineDash([6,5]);c.strokeRect(h.left,h.top,h.right-h.left,h.bottom-h.top);c.setLineDash([]);
          const radius=Math.max(7,frame.width/48);
          for(const [,x,y] of h.corners){
            c.beginPath();c.arc(x,y,radius+2,0,Math.PI*2);c.fillStyle='#07140f';c.fill();
            c.beginPath();c.arc(x,y,radius,0,Math.PI*2);c.fillStyle='#8ff5ca';c.fill();
          }
          c.restore();
          canvas.dataset.alignmentHandles=JSON.stringify(h.corners);
        }else delete canvas.dataset.alignmentHandles;
      }else{delete canvas.dataset.alignmentHandles;delete canvas.dataset.terrainPieces;delete canvas.dataset.terrainLocked;}
      if(stage!=='crop'||!crop)return;
      const ctx=canvas.getContext('2d'),{x,y,w,h}=crop;
      ctx.fillStyle='rgba(3,12,8,.45)';ctx.beginPath();ctx.rect(0,0,frame.width,frame.height);ctx.rect(x,y,w,h);ctx.fill('evenodd');
      ctx.strokeStyle='#8ff5ca';ctx.lineWidth=2.5;ctx.strokeRect(x,y,w,h);
      const radius=Math.max(7,frame.width/48);
      for(const [px,py] of [[x,y],[x+w,y],[x+w,y+h],[x,y+h]]){
        ctx.beginPath();ctx.arc(px,py,radius+2,0,Math.PI*2);ctx.fillStyle='#07140f';ctx.fill();
        ctx.beginPath();ctx.arc(px,py,radius,0,Math.PI*2);ctx.fillStyle='#8ff5ca';ctx.fill();
      }
    };
    function refreshMap(realign=false,forcedRotation=null){
      if(!config.missionNumber||!frame||!board)return;
      if(realign||!mapFit){const data=frame.getContext('2d').getImageData(0,0,frame.width,frame.height).data;const found=maps.alignment(config.missionNumber,board,data,frame.width,frame.height,forcedRotation);if(!found)return;rotation=found.rotation;mapFit=found.fit;}
      mapLayout=maps.geometry(config.missionNumber,board,rotation,openDoors,mapFit,mapEdits,config.scenarioNumber);
      if(mapLayout){walls=mapLayout.walls;objectives=mapLayout.objectives;mapped=false;}
    }
    function update(){
      hideLoupe();
      setRefreshAction(!guide&&canPosition()?'Live Preview':'Refresh Camera');
      const layoutChanged=setPlanLayout(['move-review','control-review','correct-shot'].includes(stage)||stage==='plan'&&Boolean(plan));
      if(planLayout){if(stage==='plan'&&plan)photoFrame.before(recommendation);else photoFrame.after(recommendation);}
      controls.replaceChildren();recommendation.replaceChildren();recommendation.hidden=true;
      identity.hidden=stage!=='identify';
      stepTitle.hidden=stage!=='identify'||!setupSide;
      stepTitle.textContent=setupSide==='player'?'Identify Your Operatives':'Review NPO Positions';
      if(stage==='recovery'){
        tell(config.measure&&!movingKey()&&!fullIdentification?'The current photograph could not be reliably aligned with the saved battlefield. Use manual range checks or refresh the camera.':'The current photograph could not be reliably aligned with the saved battlefield. Refresh the camera, or recalibrate only if the physical board or camera moved.');
        if(config.refreshOnly&&!s.frame)tell('No saved board is available in this browser. Rescan Battlefield to confirm the board and miniature positions once.');
        setRefreshAction('Refresh Camera',true);
        if(config.refreshOnly)controls.append(button('Rescan Battlefield',config.requestRescan,'ghost'));
        else if(!config.measure||movingKey()||fullIdentification)controls.append(button('Recalibrate Camera',()=>{forceRecalibration=true;resetCalibration(false);},'ghost'));
      }else if(stage==='crop'){
        tell(autoRectified?'Adjust the frame to fit the playable area. Flip the perspective if needed.':'Perspective not corrected. Retry Live Preview with all four AprilTags visible, or confirm a manual crop if the board is square.');
        controls.append(button('Confirm Board Area',confirmCrop,'primary'));
        const adjustments=document.createElement('div');adjustments.className='rt-crop-actions';
        adjustments.append(button('Rotate 90°',()=>rotatePhoto(1),'ghost'));
        if(autoRectified)adjustments.append(button('Original View',()=>{frame=raw;autoRectified=false;markerOrder=null;rawQuad=null;orientationMode='raw';photoRotation=0;crop=calibration.fit(frame.width,frame.height);cameraState.textContent='Camera connected · Original view';update();},'ghost'));
        controls.append(adjustments,button('Flip Perspective 180°',()=>rotatePhoto(2),'ghost'));
      }else if(stage==='move-review'){
        const m=models.find(m=>m.key===selected);
        tell('Confirm the new miniature position.');
        const info=document.createElement('div');info.className='rt-plan';
        info.innerHTML='<strong>'+esc(m.name)+' · New Position</strong><p class="rt-move-feedback" role="status"></p>';
        recommendation.hidden=false;recommendation.append(info);
        const confirm=button('Confirm New Position',()=>{
          if(!live())return showMoveFeedback('Camera tracking is no longer active. Reopen the movement guide.');
          if(dragging)return showMoveFeedback('Lift your finger from the map before confirming.');
          const error=moveReviewError();
          if(error)return showMoveFeedback(error);
          const p=positions[selected],data=frame.getContext('2d').getImageData(0,0,frame.width,frame.height).data;
          p.template=core.patch(data,frame.width,frame.height,p,p.r);
          moveReviewed=true;confirm.disabled=true;assess();
        },'primary');
        controls.append(confirm);
      }else if(stage==='control-review'){
        const {actor,contacts,canCorrect}=contactReview;
        const info=document.createElement('div');info.className='rt-plan';
        info.innerHTML='<strong>'+esc(actor.name)+' · Control Range</strong><p>'+esc(contacts.map(c=>models.find(m=>m.key===c.key)?.name+' · '+c.distance.toFixed(1)+'″').join(' / '))+'</p>'+
          '<p>Measure from base edge to base edge and check visibility. '+(canCorrect?'A Reposition or Dash must end outside enemy control range. Correcting the placement does not spend another AP.':'Confirm the actual tabletop control range.')+'</p>';
        recommendation.hidden=false;recommendation.append(info);
        tell('Check the highlighted miniatures.');
        if(contacts.every(c=>c.status===null))controls.append(button('Outside Control Range',()=>{if(!live())return;recordControlRuling(actor.key,true);contactReview=null;assess();},'primary'));
        if(canCorrect)controls.append(button('Correct Placement',()=>{
          if(!live())return;stage='correct-shot';update();
        },contacts.every(c=>c.status===null)?'secondary':'primary'));
        // A Reposition or Dash into control range must be corrected. Otherwise
        // ask only for the uncertain measurement; the planner selects the action.
        if(!canCorrect)for(const c of contacts){
          const name=models.find(m=>m.key===c.key)?.name;
          controls.append(button('Within Control Range of '+name,()=>{if(!live())return;recordControlRuling(actor.key,false,c.key);contactReview=null;assess();},'secondary'));
        }
        controls.append(button('Review Operative Positions',()=>{contactReview=null;selected=actor.key;stage='identify';update();},'ghost'));
      }else if(stage==='correct-shot'){
        const {actor}=contactReview;
        const info=document.createElement('div');info.className='rt-plan';
        info.innerHTML='<strong>'+esc(actor.name)+' · Correct Placement</strong><p>Adjust the miniature outside 1″ of every enemy operative, keeping within its original movement allowance and retaining a legal shot. No additional AP is spent.</p>';
        recommendation.hidden=false;recommendation.append(info);
        tell('Correct the miniature on the tabletop, then capture its new position.');
        controls.append(button('Placement Corrected',()=>{if(live()){correctionActor=actor.key;s.controlRuling=null;void captureCamera();}},'primary'),
          button('Back',()=>{stage='control-review';update();},'ghost'));
      }else if(stage==='identify'){
        const roster=identityRoster(),missing=roster.filter(m=>!positions[m.key]);
        if(!selected||!roster.some(m=>m.key===selected))selected=missing[0]?.key||roster[0]?.key||'';
        const current=models.find(m=>m.key===selected);
        showIdentity(current,missing);
        tell(!missing.length?'Review the markers or tap a new position to correct the selected miniature.':positions[selected]?'Tap a new position to correct this miniature.':s.frame?'Only uncertain or new miniatures need correction. Tap or slide to select this miniature.':'Tap or slide to select this miniature.');
        if(setupSide==='player'){
          tell(missing.length?'Tap or slide to identify '+current.name+'. If your team is missing from the photo, refresh the camera.':'All operatives identified. Review the markers and confirm.');
        }
        if(setupSide==='npo'&&!missing.length&&!pendingPlacement&&(!guide||guide.review)){
          const offsets=guide&&Object.keys(guide.targets).some(k=>guideStatus(k)==='offset');
          tell(offsets?'Check the red markers. Accept to keep the actual positions, or tap to correct them.':'All NPOs identified. Accept their positions to identify your operatives.');
          controls.append(button('Accept NPO Positions',()=>{
            if(!live()||setupSide!=='npo'||dragging)return;
            stopGuide();setupSide='player';selected='';update();
          },'primary'));
          repaint();reportResolution();return;
        }
        if(guideUnavailable){
          tell('No safe camera targets. Check the terrain or place manually using the mission rules.');
          controls.append(button('Review Terrain',reviewTerrain,'ghost'));
        }
        if(guide){
          const keys=Object.keys(guide.targets);
          const matched=keys.filter(key=>guideStatus(key)==='matched').length;
          const offset=keys.filter(key=>guideStatus(key)==='offset').length;
          const note=!guide.review?'Scanning automatically. Keep hands clear.':missing.length?'Tap or slide to identify '+current.name+'.':'Review the positions. Tap or slide to correct a miniature.';
          const count=matched+'/'+keys.length+(guidedKeys?(keys.length===1?' reinforcement':' reinforcements'):'')+' placed';
          if(guidedKeys&&!guide.review&&matched===keys.length)tell('Checking reinforcement positions. '+note);
          else if(guidedKeys&&guide.review&&matched===keys.length&&missing.length){
            const names=missing.map(m=>'#'+(models.indexOf(m)+1)+' '+m.name).join(', ');
            const action=positions[selected]?'Use the arrows to select an unidentified model.':'Tap or slide to the base of #'+(models.indexOf(current)+1)+'.';
            tell(count+'. The camera couldn’t confirm the positions of '+names+'. '+action);
          }else tell(count+(offset?' · '+offset+' to review':'')+'. '+(matched<keys.length?'Place near the yellow rings. ':'')+note);
          if(!guide.review){
            controls.append(button('Review Placement',()=>{guide.review=true;clearTimeout(guideTimer);update();},'primary'));
          }
          if(!setupSide&&guide.review&&offset)controls.append(button('Accept Actual Positions',()=>{stopGuide();update();},'primary'));
          controls.append(button('Use Manual Positions',()=>{stopGuide();update();},'ghost'));
          if(!guide.review||(offset&&!pendingPlacement)){repaint();reportResolution();return;}
        }
        if(pendingPlacement?.key===selected){
          tell(pendingPlacement.reason==='manual'?'Base unclear. Check the amber centre and confirm only if it marks the miniature.':pendingPlacement.reason==='terrain'?'Miniature found, but the mission overlay overlaps it. Confirm the amber marker if correct.':'Base fit uncertain. Tap its centre to adjust, then confirm the amber marker.');
          controls.append(button('Confirm Miniature Position',()=>{
            if(!live()||pendingPlacement?.key!==selected)return;
            commitPlacement(pendingPlacement.hit);
          },'primary'));
          if(pendingPlacement.reason==='terrain'&&mapLayout)controls.append(button('Adjust Terrain',reviewTerrain,'ghost'));
        }
        if(!missing.length&&!pendingPlacement&&(!guide||Object.keys(guide.targets).every(k=>guideStatus(k)==='matched')))controls.append(button('Confirm Operative Positions',()=>{if(mapped||postMoveComparison||(config.measure&&!movingKey()&&!fullIdentification))assess();else{stage='terrain';update();}},'primary'));
      }else if(stage==='terrain'){
        if(mapLayout){
          if(!terrainLocked){
            tell('Align the connected walls using the frame or corners, then lock them.');
            controls.append(button('Lock Connected Walls',()=>{terrainLocked=true;dragging=null;update();},'primary'));
            const adjustments=document.createElement('div');adjustments.className='rt-crop-actions';
            adjustments.append(button('Rotate Mission Layout 90°',()=>{rotation=(rotation+1)%4;layoutEdited=true;refreshMap(true,rotation);update();},'ghost'),button(reused?'Refresh Camera':'Recalibrate Camera',reused?()=>void captureCamera():()=>{forceRecalibration=true;resetCalibration(false);},'ghost'));
            controls.append(adjustments);
            repaint();reportResolution();return;
          }
          if(canCorrectMarkers())tell('Drag numbered circles onto the miniatures. Tap a hatchway or breach point to change its state.');
          else tell('Connected walls locked. Drag amber wall dots or scatter circles. Tap a hatchway or breach point to mark it open or closed.');
        }else{
          tell(config.setup?'No verified mission layout is available. Mark blocking terrain.':'No verified mission layout is available. Use the manual guide or mark blocking terrain.');
          const group=document.createElement('div');group.className='rt-actions';
          group.append(button('Mark Wall',()=>{stage='wall';wallStart=null;update();}),button('Mark Objective',()=>{stage='objective';update();}),button('Undo Wall',()=>{walls.pop();repaint();update();},'ghost'),button('Undo Objective',()=>{objectives.pop();repaint();update();},'ghost'));
          controls.append(group);
        }
        // A verified mission's primary button is the confirmation itself.
        // Manual terrain marking still requires explicit completeness review.
        if(!mapLayout){
          const check=document.createElement('label');check.className='rt-check';const input=document.createElement('input');input.type='checkbox';input.checked=mapped;input.onchange=()=>{mapped=input.checked;};check.append(input,document.createTextNode(' All blocking terrain is marked; verify physical board and open hatchways.'));controls.append(check);
        }
        const missing=models.some(m=>!positions[m.key]);
        controls.append(button(missing?'Confirm Mission Layout':config.setup?'Finish Recon Setup':config.measure?'Confirm Positions':'Assess Battlefield',()=>{if(!live()||dragging)return;if(mapLayout)mapped=true;if(!mapped){tell('Confirm the marked terrain first.');return;}if(missing){stage='identify';beginGuide();update();return;}assess();},'primary'));
        if(mapLayout)controls.append(button('Unlock Connected Walls',()=>{terrainLocked=false;dragging=null;update();},'ghost'));
      }else if(stage==='wall'){tell(wallStart?'Tap the other end of this wall.':'Tap the first end of the wall.');controls.append(button('Cancel Wall',()=>{wallStart=null;stage='terrain';update();},'ghost'));}
      else if(stage==='objective'){tell('Tap the centre of an objective.');controls.append(button('Cancel Objective',()=>{stage='terrain';update();},'ghost'));}
      else if(stage==='plan'){
        if(!plan){
          tell('Recon needs more information to determine the next action. Review the specific issue below.');
          const reasons=document.createElement('div');reasons.className='rt-plan';
          const heading=document.createElement('strong');heading.textContent='Assessment results';reasons.append(heading);
          for(const reason of diagnostics){const p=document.createElement('p');const model=models.find(m=>m.key===reason.actor);p.textContent=(model?model.name+': ':'')+reason.message;reasons.append(p);}
          controls.append(reasons);
          if(!reused)controls.append(button('Review Operative Positions',()=>{selected='';stage='identify';update();}));
          else controls.append(button('Position differs? Refresh Camera',()=>void captureCamera(),'ghost'));
          if(mapLayout&&!reused)controls.append(button('Adjust Terrain',reviewTerrain,'ghost'));
        }
        else{
          const a=models.find(m=>m.key===plan.actor),target=models.find(m=>m.key===plan.target);
          tell(isMove(plan)?'Move the indicated operative, then confirm to scan its new position.':'Resolve the indicated action.');
          const remaining=Math.max(0,a.ap-cost(plan)),starting=config.startingAp??a.ap;
          const apSummary=starting-a.ap>0?'AP spent: '+(starting-a.ap)+' of '+starting+' · ':'';
          const buttonLabel=plan.id==='operate-hatch'?'Hatch Opened':isMove(plan)?'Move Complete':plan.id==='shoot'?'Resolve Shoot':plan.id==='fight'?'Resolve Fight':'Resolve '+actionLabel(plan.id);
          const info=document.createElement('div');info.className='rt-plan';
          const intent=plan.intent||(plan.id==='shoot'?'Shoot a priority eligible enemy.':plan.id==='fight'?'Fight a priority enemy in control range.':'Improve the tactical position.');
          const movement=plan.teleport?'Teleport to the highlighted pad':plan.destination?`${plan.distance.toFixed(1)}″${target?` toward ${target.name}`:''}`:target?`Target: ${target.name}`:'';
          info.innerHTML='<strong>'+esc(a?.name)+' · '+esc(actionLabel(plan.id))+'</strong>'+
            (movement?'<p>'+esc(movement)+'</p>':'')+
            '<p class="rt-ap-summary"><b>'+esc(a.ap+' AP · '+remaining+' after '+actionLabel(plan.id))+'</b></p>'+
            (config.preferShot&&plan.id!=='shoot'?'<p>Planned shot unavailable from the confirmed position. '+(plan.inControl?'The NPO is in enemy control range.':'No legal shot was established; check range and visibility.')+'</p>':'')+
            (plan.hatchway?'<p>Approach the hatchway; it must be opened before crossing.</p>':'')+
            ((plan.id==='operate-hatch'||plan.guardPad||plan.teleport||plan.approachPad)?'<p>'+esc(intent)+'</p>':'')+
            (reused?'<p>Previous photo · positions reflect confirmed actions.</p>':'');
          recommendation.hidden=false;recommendation.append(info);
          const confirm=button(buttonLabel,()=>confirmPlan(confirm),'primary');controls.append(confirm);
          if(!reused){
            const adjustments=document.createElement('div');adjustments.className='rt-actions rt-plan-actions';
            adjustments.append(button('Review / Correct Models',()=>{stage='identify';plan=null;selected='';update();},'ghost'));
            controls.append(adjustments);
          }else controls.append(button('Position differs? Refresh Camera',()=>void captureCamera(),'ghost'));
          const details=document.createElement('details');details.className='rt-tactical-details';
          const summary=document.createElement('summary');summary.textContent='Tactical Details';details.append(summary);
          const explanations=document.createElement('div');explanations.className='rt-plan';
          explanations.innerHTML='<p><b>Tactical Intent:</b> '+esc(intent)+'</p>'+
            '<p>'+esc(apSummary+a.ap+' AP available · '+cost(plan)+' AP for '+actionLabel(plan.id)+' · '+remaining+' AP remaining after')+'</p>'+
            (remaining?'<p>Remaining AP will be assessed after this action is resolved.</p>':'')+
            (config.completedActions?.length?'<p>Completed: '+esc(config.completedActions.join(', '))+'</p>':'')+
            '<small>Green shows movement. Red marks the current target.</small>';
          const skipped=plan.skipped||[];
          if(skipped.length){
            const note=document.createElement('p');note.textContent='Higher-priority routes not found: '+skipped.map(s=>s.action+' ('+s.reason+')').join('; ');explanations.append(note);
          }
          details.append(explanations);if(mapLayout&&!reused)details.append(button('Adjust Terrain',reviewTerrain,'ghost'));controls.append(details);
        }
      }
      repaint();reportResolution();
      if(layoutChanged&&planLayout){const dialog=host.closest('dialog');if(dialog)dialog.scrollTop=0;}
    }
    function prepareCalibration(useSaved){
      frame=raw;autoRectified=false;markerOrder=null;rawQuad=null;
      const data=raw.getContext('2d').getImageData(0,0,raw.width,raw.height).data;
      const markers=calibration.markers(data,raw.width,raw.height);
      const prior=useSaved?s.capture:null;
      let q=markers;
      if(prior){
        if(!prior.rectified)q=null;
        else if(!markers){
          // Temporary tag occlusion or glare is not a new board. The previous
          // perspective transform is safe to try only at the same source aspect.
          if(!prior.rawQuad||Math.abs(raw.width/raw.height-prior.rawAspect)>.015)return false;
          q=prior.rawQuad.map(p=>({x:p.x*raw.width,y:p.y*raw.height,id:p.id}));
        }
      }
      if(q){
        markerOrder=q.map(p=>p.id).join(',');
        rawQuad=q.map(p=>({x:p.x/raw.width,y:p.y/raw.height,id:p.id}));
        const w=600,h=440,pad=24;
        const corrected=rectified(data,raw.width,raw.height,q,w,h,pad);
        const source=detailFor(raw),hq=q.map(p=>({x:p.x*source.width/raw.width,y:p.y*source.height/raw.height}));
        const edge=(a,b)=>Math.hypot(hq[a].x-hq[b].x,hq[a].y-hq[b].y);
        const scale=detailScale((edge(0,1)+edge(2,3))/2,(edge(1,2)+edge(3,0))/2,w,h);
        if(scale>1){
          const pixels=source===raw?data:source.getContext('2d').getImageData(0,0,source.width,source.height).data;
          detailFrames.set(corrected,rectified(pixels,source.width,source.height,hq,w*scale,h*scale,pad*scale));
        }
        frame=corrected;crop={x:pad,y:pad,w,h};autoRectified=true;
      }else crop=calibration.fit(frame.width,frame.height);
      const mode=autoRectified?'tagged':'raw';
      if(prior){
        photoRotation=prior.perspective??preferredPerspective(mode);
        orientationMode=mode;
      }else if(orientationMode!==mode){
        photoRotation=preferredPerspective(mode);
        orientationMode=mode;
      }
      for(let i=0;i<photoRotation;i++)rotateFrame();
      if(prior){
        if(prior.rectified!==autoRectified||(prior.markerOrder||null)!==markerOrder||(prior.perspective||0)!==photoRotation||Math.abs(frame.width/frame.height-prior.aspect)>.015)return false;
        const c=prior.rect;crop={x:c.x*frame.width,y:c.y*frame.height,w:c.w*frame.width,h:c.h*frame.height};
      }
      return true;
    }
    function showScanRecovery(){
      // Keep the session's last confirmed calibration and identities intact.
      // Never show an unaligned raw image as a tactical photograph.
      frame=null;board=null;crop=null;capture=null;stage='recovery';identity.hidden=true;
      work.hidden=false;photoFrame.hidden=true;
      cameraState.textContent='Camera connected · Battlefield alignment uncertain';
      update();
    }
    function resetCalibration(attemptAutomatic=false){
      setupSide=null;
      stopGuide();
      if(!raw)return;
      hideLoupe();
      postMoveComparison=null;moveReviewed=false;positions={};board=null;walls=[];objectives=[];mapped=false;mapLayout=null;mapFit=null;terrainLocked=false;plan=null;dragging=null;pendingPlacement=null;
      const reuse=attemptAutomatic===true&&!config.setup&&Boolean(s.frame&&s.board&&s.capture)&&!forceRecalibration;
      if(config.refreshOnly&&!reuse&&!forceRecalibration){showScanRecovery();return;}
      if(config.measure&&!reuse&&!movingKey()&&!fullIdentification){showScanRecovery();return;}
      if(!prepareCalibration(reuse)){showScanRecovery();return;}
      photoFrame.hidden=false;stage='crop';
      if(reuse){
        if(!confirmCrop(true))showScanRecovery();
        return;
      }
      cameraState.textContent=autoRectified?'Camera connected · 4 AprilTags detected · Perspective corrected':'Camera connected · AprilTags not fully detected · Manual crop';
      update();
    }
    function rotateFrame(){
      if(!frame)return;
      const rotated=rotatedPhoto(frame),detail=detailFor(frame);
      if(detail!==frame)detailFrames.set(rotated,rotatedPhoto(detail));
      crop={x:frame.height-crop.y-crop.h,y:crop.x,w:crop.h,h:crop.w};frame=rotated;
      if(markerOrder){const ids=markerOrder.split(',');markerOrder=[ids[3],...ids.slice(0,3)].join(',');}
    }
    function rotatePhoto(turns){
      for(let i=0;i<turns;i++)rotateFrame();
      photoRotation=(photoRotation+turns)%4;update();
    }
    function confirmCrop(automatic=false){
      if(!live()||!crop)return false;
      automatic=automatic===true;
      // Save an intentional board-area confirmation, not a transient preview.
      if(!automatic)savePerspective();
      const previousFrame=frame,previousCrop={...crop};
      capture={rectified:autoRectified,markerOrder,rawQuad,rawAspect:raw.width/raw.height,perspective:photoRotation,aspect:frame.width/frame.height,rect:{x:crop.x/frame.width,y:crop.y/frame.height,w:crop.w/frame.width,h:crop.h/frame.height}};
      const out=document.createElement('canvas'),landscape=crop.w>crop.h;
      out.width=landscape?600:440;out.height=landscape?440:600;
      out.getContext('2d').drawImage(frame,crop.x,crop.y,crop.w,crop.h,0,0,out.width,out.height);
      const source=detailFor(frame),sx=source.width/frame.width,sy=source.height/frame.height;
      const scale=detailScale(crop.w*sx,crop.h*sy,out.width,out.height);
      if(scale>1){
        const detail=document.createElement('canvas');detail.width=out.width*scale;detail.height=out.height*scale;
        detail.getContext('2d').drawImage(source,crop.x*sx,crop.y*sy,crop.w*sx,crop.h*sy,0,0,detail.width,detail.height);
        detailFrames.set(out,detail);
      }
      // Keep the original accepted camera frame for the photographic archive.
      recapSources.set(out,{source:detailFor(raw),cal:capture});
      frame=out;crop=null;board={x0:0,y0:0,x1:out.width,y1:out.height,width:landscape?30:22,height:landscape?22:30};
      if(!forceRecalibration&&s.frame&&s.board&&(s.capture?.markerOrder||null)===markerOrder&&(s.capture?.perspective||0)===photoRotation&&s.frame.width===out.width&&s.frame.height===out.height){
        const data=out.getContext('2d').getImageData(0,0,out.width,out.height).data,before=s.frame.getContext('2d').getImageData(0,0,out.width,out.height).data;
        const priorLayout=config.missionNumber&&s.mapFit?maps.geometry(config.missionNumber,board,s.mapRotation,s.openDoors,s.mapFit,s.mapEdits):null;
        const key=movingKey();
        // Terrain may need a separate review after a hatch changes. That
        // does not remove an already identified moving miniature's identity.
        // Missing reinforcements or previously untracked models must not
        // cause the other known identities to be searched again.
        const single=key||null;
        let comparison=core.compareBoard(before,data,out.width,out.height,s.positions,(priorLayout?.doors||[]).filter(d=>!s.expectedDoorChanges?.includes(d.id)));
        if(comparison.aligned){
          walls=s.walls.map(w=>w.map(p=>({...p})));objectives=s.objectives.map(p=>({...p}));
          if(config.missionNumber){rotation=s.mapRotation;mapFit=s.mapFit;openDoors=[...s.openDoors];refreshMap();terrainLocked=Boolean(priorLayout&&mapLayout);}
          mapped=Boolean(s.mapped&&!layoutEdited&&comparison.terrainStable&&(!config.missionNumber||priorLayout&&mapLayout));
          const changed=new Set(models.filter(m=>m.side==='player'&&(!s.activated.has(m.key)&&config.activated.includes(m.key)||s.turn!==config.turn)||m.side==='npo'&&(s.ready.has(m.key)&&!config.ready.includes(m.key)||m.key===config.actorKey||s.turn!==config.turn)).map(m=>m.key));
          for(const key of config.changedKeys||[])changed.add(key);
          const expected=pendingMove?.actor===single?pendingMove.destination:null;
          const detail={previous:trackingDetail(s.frame),current:trackingDetail(out)};
          const matches=core.track(s.positions,data,out.width,out.height,board,models,changed,before,(p,r)=>outsideMoveRadius(p)||(s.mapped&&snapping.terrainBlocked(p,r,walls,mapLayout?.terrain||[])),single,expected,detail,
            (priorLayout?.doors||[]).filter(d=>s.expectedDoorChanges?.includes(d.id)));
          if(single){
            // Judge hatchway changes only outside the known moving base(s).
            postMoveComparison={before,data,priorLayout,old:s.positions[single],key:single};
            if(matches[single])comparison=core.compareBoard(before,data,out.width,out.height,s.positions,(priorLayout?.doors||[]).filter(d=>!s.expectedDoorChanges?.includes(d.id)),[s.positions[single],matches[single]].filter(Boolean));
            mapped=Boolean(s.mapped&&!layoutEdited&&comparison.terrainStable&&(!config.missionNumber||priorLayout&&mapLayout));
          }
          if(!single&&s.mapped&&!comparison.terrainStable&&priorLayout&&mapLayout&&!layoutEdited){
            // Exclude known miniatures from hatch checks, including casualties
            // removed since the previous frame. Keep checking exposed terrain.
            const bases=[...Object.values(s.positions),...Object.values(matches).filter(Boolean)];
            comparison=core.compareBoard(before,data,out.width,out.height,s.positions,priorLayout.doors.filter(d=>!s.expectedDoorChanges?.includes(d.id)),bases);
            mapped=comparison.terrainStable;
          }
          positions=Object.fromEntries(Object.entries(matches).filter(([,p])=>p));
          if(guidedKeys&&mapLayout){
            guidedKeys.forEach(key=>delete positions[key]);
            stage=mapped?'identify':'terrain';terrainLocked=true;
            if(mapped)beginGuide();
            update();return true;
          }
          const missing=models.filter(m=>!positions[m.key]);
          const matched=Object.entries(positions),moves=matched.filter(([key,p])=>s.positions[key]&&core.dist(p,s.positions[key])>Math.max(4,p.r*.5)).length;
          cameraState.textContent='Camera connected · '+matched.length+'/'+models.length+' tracked · '+moves+' moved'+(missing.length?' · Correct uncertain models':'')+(!autoRectified?' · Manual crop':'');
          if(config.measure&&!key&&!fullIdentification){
            // Range questions only need verified model coordinates. If a model
            // is uncertain, leave that individual distance to manual confirmation.
            // Preserve the prior full tracking baseline when any identity is missing.
            if(missing.length){if(!comparison.terrainStable)s.mapped=false;completeMeasurement();return true;}
            assess();return true;
          }
          if(!missing.length&&(mapped||postMoveComparison)&&!config.setup){assess();return true;}
          selected=missing[0]?.key||'';
          stage=(mapped||key||fullIdentification)&&missing.length?'identify':!mapped?'terrain':missing.length?'identify':'terrain';update();
          if(stage==='terrain'&&!mapped&&priorLayout&&!comparison.terrainStable)tell('The photo changed near a hatchway. Check the hatchways and drag any misplaced numbered circles onto the miniatures.');
          return true;
        }
      }
      if(automatic){frame=previousFrame;crop=previousCrop;board=null;capture=null;stage='crop';return false;}
      positions={};walls=[];objectives=[];mapped=false;selected='';openDoors=[...s.openDoors];terrainLocked=false;mapEdits={};refreshMap(true);stage=mapLayout?'terrain':'identify';update();return true;
    }
    function completeMeasurement(){
      const snapshot=core.rangeSnapshot(board,positions,models);
      const control=config.controlCheck?core.enemyControlRange({board,positions,models,walls,terrain:mapLayout?.terrain||[],mapped,actorKey:config.controlCheck}):null;
      const targeting=config.targeting&&frame&&board?{frame,board:{...board},positions:{...positions},models:[...models],walls:[...walls],mapped}:null;
      if(config.missionNumber==='13'&&mapLayout){
        // Measure territory in the same rotated and adjusted frame as the walls.
        const projected=Object.fromEntries(Object.entries(positions).map(([k,p])=>[k,maps.imagePoint(mapLayout,board,p)]));
        const blocked=[];
        for(const from of models)for(const to of models){
          if(from!==to&&core.targetingAssessment({board,positions,models,walls,mapped},from.key,to.key,Infinity).status!=='eligible')
            blocked.push(from.key+'|'+to.key);
        }
        config.complete(snapshot,control,targeting,projected,blocked);
      }else config.complete(snapshot,control,targeting);
    }
    function assess(){
      if(!live()||!board||models.some(m=>!positions[m.key]))return;
      if(movingKey()&&!moveReviewed&&positions[movingKey()]){
        selected=movingKey();plan=null;stage='move-review';update();return;
      }
      if(postMoveComparison&&!layoutEdited){
        const {before,data,priorLayout,old,key}=postMoveComparison;
        const comparison=core.compareBoard(before,data,frame.width,frame.height,s.positions,(priorLayout?.doors||[]).filter(d=>!s.expectedDoorChanges?.includes(d.id)),[old,positions[key]].filter(Boolean));
        postMoveComparison=null;
        if(!comparison.terrainStable){mapped=false;stage='terrain';update();tell('The photo changed near a hatchway. Check the hatchways and drag any misplaced numbered circles onto the miniatures.');return;}
        mapped=Boolean(s.mapped);
      }
      if(!mapped&&(!config.measure||movingKey()||fullIdentification)){stage='terrain';update();return;}
      const movedActor=models.find(m=>m.key===(pendingMove?.actor||correctionActor));
      const planned=pendingMove?[pendingMove.id]:[];
      if(movedActor&&(!pendingMove||['reposition','dash'].includes(pendingMove.id))&&
        movedActor.ap-(pendingMove?cost(pendingMove):0)>=1&&hasAction({...movedActor,ap:movedActor.ap-(pendingMove?cost(pendingMove):0)},'shoot',false,planned)&&
        validRuling()?.actor!==movedActor.key){
        const contacts=core.controlContacts(scene(),movedActor.key);
        if(offerControlReview(movedActor,contacts,true))return;
      }
      // Preserve the confirmed move's actual origin and destination for the
      // optional local recap. Never use a proposed waypoint as a final position.
      const recapMovingKey=movingKey();
      if(!reused&&recapMovingKey&&positions[recapMovingKey]){
        const sameGeometry=s.frame?.width===frame.width&&s.frame?.height===frame.height&&s.board&&['x0','x1','y0','y1'].every(k=>Math.abs(s.board[k]-board[k])<.01);
        s.recapMove={key:recapMovingKey,planned:pendingMove?.path,origin:s.positions[recapMovingKey]?{...s.positions[recapMovingKey]}:null,frame,beforeFrame:sameGeometry?s.frame:null};
      }
      // With a previous confirmed full roster, identify newly present NPOs
      // from their game identities, not from pixel changes or model likeness.
      // The explicit reinforcement review handles its own complete wave.
      const priorKeys=new Set((s.recapModels||[]).map(m=>m.key));
      const newNpos=!reused&&s.frame&&priorKeys.size?models.filter(m=>m.side==='npo'&&!priorKeys.has(m.key)&&!(config.reinforcementKeys||[]).includes(m.key)).map(m=>m.key):[];
      if(!reused)s.recapModels=models.map(m=>({key:m.key,base:m.base}));
      // A completed correction is part of the original action and costs no AP.
      correctionActor=null;contactReview=null;
      s.models=models;
      if(!reused){s.frame=frame;s.board={...board};s.positions={...positions};s.walls=walls.map(w=>w.map(p=>({...p})));s.objectives=objectives.map(p=>({...p}));s.mapped=mapped;s.turn=config.turn;s.activated=new Set(config.activated);s.ready=new Set(config.ready);s.scanKey=config.scanKey;s.mapRotation=rotation;s.mapFit=mapFit;s.mapEdits=mapEdits;s.openDoors=[...openDoors];s.expectedDoorChanges=[];config.terrainChanged?.(s.openDoors);s.capture=capture;layoutEdited=false;}
      if(!reused){
        s.unverified=false;
        rememberBoard(s,config);
      }
      if(newNpos.length)config.onNewNpos?.(newNpos);
      forceRecalibration=false;
      if(pendingMove){finishMove(core.rangeSnapshot(board,positions,models));return;}
      if(config.setup||config.measure){completeMeasurement();return;}
      const future=mapLayout&&maps.geometry(config.missionNumber,board,rotation,mapLayout.doors.filter(d=>d.open||d.kind==='hatch').map(d=>d.id),mapFit,mapEdits);
      const input={board,positions,models,walls,objectives,doors:mapLayout?.doors||[],terrain:mapLayout?.terrain||[],futureWalls:future?.walls||null,mapped,actorKey:config.actorKey,actionOrder:config.actionOrder,ignoreOrders:true,turn:config.turn,controlRuling:validRuling(),preferShot:config.preferShot};
      const last=config.completedActionIds?.at(-1),activeActor=models.find(m=>m.key===config.actorKey);
      if(activeActor&&['reposition','dash'].includes(last)&&hasAction(activeActor,'shoot',false)&&input.controlRuling?.actor!==activeActor.key){
        if(offerControlReview(activeActor,core.controlContacts(scene(),activeActor.key),true))return;
      }
      diagnostics=[];plan=core.plan({...input,diagnostics});
      if(!plan){
        const reason=diagnostics.find(d=>d.code==='control'&&(!config.actorKey||d.actor===config.actorKey));
        const actor=models.find(m=>m.key===reason?.actor);
        if(actor){
          const contacts=core.controlContacts(scene(),actor.key).filter(c=>reason.targets.includes(c.key));
          const last=config.completedActionIds?.at(-1);
          const canCorrect=Boolean(config.actorKey===actor.key&&['reposition','dash'].includes(last)&&hasAction(actor,'shoot',false));
          if(offerControlReview(actor,contacts,canCorrect))return;
        }
      }
      stage='plan';
      const pass=!plan&&core.passAssessment(diagnostics,config.actorKey);
      if(pass&&config.endActivation&&live()){
        // Only the real assessment (not a projected follow-up) may end an
        // activation. The app validates the actor and commits the normal turn.
        if(config.endActivation(pass)){cancelCapture();return;}
      }
      update();
    }
    function cameraFrame(signal){return window.TombWorldCamera.frame(signal,2400);}
    function thumbnail(source){
      const small=document.createElement('canvas'),scale=Math.min(1,480/Math.max(source.width,source.height));
      small.width=Math.max(1,Math.round(source.width*scale));small.height=Math.max(1,Math.round(source.height*scale));
      small.getContext('2d').drawImage(source,0,0,small.width,small.height);
      return small;
    }
    function orientedThumbnail(source){
      let small=thumbnail(source);
      // The live preview is a raw camera image, not the rectified tag view.
      // Match the selected tagged orientation when its source transform is known.
      let turns=orientationMode==='raw'?photoRotation:preferredPerspective('raw');
      if(orientationMode==='tagged'&&rawQuad){
        const dx=(rawQuad[1].x-rawQuad[0].x)*raw.width,dy=(rawQuad[1].y-rawQuad[0].y)*raw.height;
        turns=(photoRotation-Math.round(Math.atan2(dy,dx)/(Math.PI/2))+4)%4;
      }
      for(let i=0;i<turns;i++)small=rotatedPhoto(small);
      return small;
    }
    function showCapturePreview(small){
      loading.hidden=true;previewImage.hidden=false;previewImage.src=small.toDataURL('image/jpeg',.8);
      capturePreview.hidden=false;
    }
    function hideCapturePreview(){
      capturePreview.hidden=true;loading.hidden=true;previewImage.hidden=true;usePhoto.hidden=true;usePhoto.onclick=null;previewImage.removeAttribute('src');
    }
    function acceptCapture(photo,automatic,quick=false){
      hideCapturePreview();
      sourceResolution=(photo.sourceWidth||photo.width)+' × '+(photo.sourceHeight||photo.height)+' px';
      const scale=Math.min(1,1200/Math.max(photo.width,photo.height));
      raw=scale===1?photo:resized(photo,Math.round(photo.width*scale),Math.round(photo.height*scale));
      if(raw!==photo)detailFrames.set(raw,photo);
      work.hidden=false;reused=false;
      const message=quick?'Fresh photo captured':automatic?'Stable frame captured':'Photo selected for review';
      cameraState.textContent='Camera connected · '+message;
      connection.reportCamera('Camera connected. '+(automatic&&!quick?'Stable image captured':message)+'.','success');
      resetCalibration(true);
    }
    let controller=null;
    async function startPositioningPreview(){
      if(!canPosition()||!live()||document.hidden||positioning||refresh.disabled)return;
      const ticket=++seq;controller?.abort();controller=new AbortController();
      const request=controller,signal=request.signal,run={capture:false,paused:false};positioning=run;
      const current=()=>ticket===seq&&live()&&tracking.isConnected;
      // No continuous video connection: request one JPEG at a time over the
      // existing camera path, capped at two updates per second. Stop on
      // backgrounding or after two minutes so a forgotten preview stays idle.
      const pause=()=>{run.paused=true;request.abort();};
      const visibility=()=>{if(document.hidden)pause();};
      const limit=setTimeout(pause,120000),dialog=host.closest('dialog');
      document.addEventListener('visibilitychange',visibility);
      window.addEventListener('pagehide',pause);dialog?.addEventListener('close',pause);
      setPlanLayout(false);stage='positioning';pendingPlacement=null;dragging=null;hideLoupe();
      identity.hidden=true;work.hidden=true;resolution.hidden=true;hideCapturePreview();
      if(raw)showCapturePreview(orientedThumbnail(raw));
      setRefreshAction('Capture Board',true);
      cameraState.textContent='Connecting live preview…';
      connection.reportCamera('Connecting live positioning preview…','busy');
      tell('Position the camera, then tap Capture Board.');
      let error=null,received=false;
      try{
        while(current()&&!run.capture&&!signal.aborted&&!document.hidden){
          const started=performance.now(),frameTimeout=setTimeout(()=>{run.timedOut=true;request.abort();},window.TombWorldCamera.isWebRTC?.()?30000:12000);
          let photo;try{photo=await window.TombWorldCamera.frame(signal,720);}finally{clearTimeout(frameTimeout);}
          if(!current()||signal.aborted||run.capture)break;
          showCapturePreview(orientedThumbnail(photo));
          if(!received){
            received=true;cameraState.textContent='Camera connected · Live preview';
            connection.reportCamera('Live positioning preview.','success');
          }
          // Wait only after the in-flight request completes; never queue
          // overlapping requests or force the relay to reconnect on capture.
          const remaining=500-(performance.now()-started);
          if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
        }
      }catch(e){if(!signal.aborted)error=e;}
      finally{
        clearTimeout(limit);
        document.removeEventListener('visibilitychange',visibility);
        window.removeEventListener('pagehide',pause);dialog?.removeEventListener('close',pause);
        if(positioning===run)positioning=null;
      }
      if(!current())return;
      if(run.timedOut&&!run.paused)error=Error('Live preview timed out. Check the camera connection.');
      if(run.capture&&!signal.aborted&&!error&&!document.hidden){
        void captureCamera();return;
      }
      refresh.disabled=false;
      if(error&&!run.paused){
        stage='photo';hideCapturePreview();setRefreshAction('Refresh Camera');
        cameraState.textContent=error.message;connection.reportCamera(cameraState.textContent,'error');
        tell('Refresh the camera to try again.');return;
      }
      stage='preview-paused';setRefreshAction('Capture Board',true);
      cameraState.textContent='Live preview paused';connection.reportCamera('Live preview paused. Camera idle.','idle');
      tell('Tap Capture Board to capture a fresh image.');
    }
    async function refreshTeamPhoto(){
      if(updatingPhoto||!live())return;
      updatingPhoto=true;refresh.disabled=true;pendingPlacement=null;
      controls.replaceChildren();tell('Updating the photo. Accepted NPO positions are locked.');
      const request=new AbortController(),timeout=setTimeout(()=>request.abort(),15000);
      try{
        const photo=await cameraFrame(request.signal);
        if(!live()||setupSide!=='player'||stage!=='identify')return;
        if(Math.abs(photo.width/photo.height-capture.rawAspect)>.025)throw Error('Camera framing changed');
        const detail=registeredRecapPhoto(photo,capture,frame);
        const next=resized(detail,frame.width,frame.height);
        if(detail.width>next.width)detailFrames.set(next,detail);
        recapSources.set(next,{source:photo,cal:capture});
        frame=next;update();
      }catch{
        if(live()){update();tell('Could not update the photo. Positions preserved. Retry Refresh Camera.');}
      }finally{clearTimeout(timeout);updatingPhoto=false;refresh.disabled=false;}
    }
    let waitingForCamera=false;
    async function captureCamera(){
      if(stage==='identify'&&setupSide==='player')return refreshTeamPhoto();
      if(!live()){connection.reportCamera('Camera scan is no longer active. Reopen Battlefield Recon and retry.','error');return;}
      const ticket=++seq;positioning=null;controller?.abort();controller=new AbortController();
      const request=controller,signal=request.signal,normalLimit=window.TombWorldCamera.isWebRTC?.()?60000:18000;
      let timeout=setTimeout(()=>request.abort(),normalLimit),countdown=null,lastFailure='';
      waitingForCamera=false;
      // The relay can be online before the camera serves its first JPEG.
      // Keep pairing failures and all subsequent gameplay captures on the normal path.
      async function firstFrame(){
        if(s.cameraReady||s.frame&&!s.unverified)return cameraFrame(signal);
        const deadline=Date.now()+120000;
        const current=()=>live()&&ticket===seq&&tracking.isConnected;
        const unavailable=/^(?:WebRTC snapshot timed out|PC relay: (?:Camera unreachable or identity mismatch|Camera MAC not found|Camera found at .*iZiggi snapshot failed|Another camera request is active))/;
        function tick(){
          if(!current()){request.abort();return;}
          const seconds=Math.ceil((deadline-Date.now())/1000);
          if(seconds<=0){request.abort();return;}
          cameraState.textContent='Waiting for camera to become available… '+seconds+'s remaining';
        }
        try{
          while(!signal.aborted&&current()&&Date.now()<deadline){
            const started=Date.now();
            try{
              const photo=await cameraFrame(signal);
              if(signal.aborted||!current()||Date.now()>=deadline)break;
              s.cameraReady=true;
              if(countdown!==null){
                clearTimeout(timeout);
                timeout=setTimeout(()=>request.abort(),normalLimit);
              }
              return photo;
            }catch(error){
              if(signal.aborted||!current()||!unavailable.test(error.message))throw error;
              lastFailure=error.message;
              if(countdown===null){
                clearTimeout(timeout);
                timeout=setTimeout(()=>request.abort(),Math.max(0,deadline-Date.now()));
                countdown=setInterval(tick,1000);
                waitingForCamera=true;setRefreshAction('Cancel');refresh.disabled=false;
                hideCapturePreview();tell('Retrying automatically every 5 seconds.');
                connection.reportCamera(lastFailure,'busy');
              }
              tick();
              if(signal.aborted)break;
              await new Promise(resolve=>{
                const timer=setTimeout(done,Math.max(0,started+5000-Date.now()));
                function done(){clearTimeout(timer);signal.removeEventListener('abort',done);resolve();}
                signal.addEventListener('abort',done,{once:true});
              });
            }
          }
          throw Error('Camera startup timed out. '+lastFailure);
        }finally{
          clearInterval(countdown);
          if(countdown!==null&&ticket===seq){
            waitingForCamera=false;setRefreshAction('Refresh Camera');refresh.disabled=true;
            if(s.cameraReady)tell('Capturing the battlefield. Keep hands and dice clear of the board.');
          }
        }
      }
      setRefreshAction('Refresh Camera');refresh.disabled=true;stage='photo';cameraState.textContent='Connecting to overhead camera…';connection.reportCamera('Connecting to overhead camera…','busy');tell(movingKey()?'Scanning the moved miniature.':'Capturing the battlefield. Keep hands and dice clear of the board.');
      // Do not allow confirmation against a stale frame while acquiring a fresh one.
      setPlanLayout(false);if(movingKey())get('.rt-manual').textContent='Continue Without Tracking';pendingPlacement=null;dragging=null;hideLoupe();identity.hidden=true;work.hidden=true;resolution.hidden=true;hideCapturePreview();loading.hidden=false;capturePreview.hidden=false;
      try{
        // A recap may be taking the just-completed action's photograph.
        // Do not issue a concurrent relay request or overwrite that moment.
        await window.TombWorldRecap?.settle();
        if(!s.frame&&config.persistBoard&&s.token.reconId){
          await restoreBoard(s,config);
          if(s.unverified){mapEdits=s.mapEdits;tell('Checking the saved board against a fresh photo…');}
        }
        if(!live()||ticket!==seq||signal.aborted)return;
        if(movingKey()||(!config.setup&&s.frame&&s.capture&&!forceRecalibration)){
          // The calibrated overhead camera is stationary during play. A
          // completed move is reviewed by the player; other scans still check
          // board alignment and model identity. Stability polling is setup-only.
          const next=await firstFrame();
          if(!live()||ticket!==seq)return;
          if(signal.aborted)throw Error('Camera timed out');
          acceptCapture(next,true,true);return;
        }
        let previous=null,stable=null,consecutive=0,latest=null,small=null;
        for(let i=0;i<12&&live()&&ticket===seq;i++){
          const next=i===0?await firstFrame():await cameraFrame(signal);
          if(!live()||ticket!==seq)return;
          if(signal.aborted)throw Error('Camera timed out');
          latest=next;small=thumbnail(next);
          const sample=small.getContext('2d').getImageData(0,0,small.width,small.height);
          if(i===0){
            cameraState.textContent='Camera connected · Waiting for the battlefield to settle…';
            connection.reportCamera('Camera connected. Waiting for a stable image…','busy');
          }
          if(previous&&previous.width===sample.width&&previous.height===sample.height&&core.stableImage(previous.data,sample.data,sample.width,sample.height)){
            if(++consecutive>=2){stable=next;break;}
          }else consecutive=0;
          previous=sample;
          await new Promise(resolve=>setTimeout(resolve,500));
        }
        if(!live()||ticket!==seq)return;
        if(signal.aborted)throw Error('Camera timed out');
        if(stable){acceptCapture(stable,true);return;}
        // A connected camera may still have unstable exposure or genuine motion.
        // Let the player inspect the actual latest frame; never auto-confirm it.
        cameraState.textContent='Camera connected · Stability not confirmed';
        connection.reportCamera(cameraState.textContent,'error');
        const scale=Math.min(1,1200/Math.max(latest.width,latest.height));
        raw=scale===1?latest:resized(latest,Math.round(latest.width*scale),Math.round(latest.height*scale));
        if(raw!==latest)detailFrames.set(raw,latest);
        const reuse=!config.setup&&Boolean(s.frame&&s.capture)&&!forceRecalibration;
        if(!prepareCalibration(reuse)){hideCapturePreview();work.hidden=false;showScanRecovery();return;}
        const adjusted=document.createElement('canvas');
        adjusted.width=Math.round(crop.w);adjusted.height=Math.round(crop.h);
        adjusted.getContext('2d').drawImage(frame,crop.x,crop.y,crop.w,crop.h,0,0,adjusted.width,adjusted.height);
        tell('Review the adjusted image. If the board is clear and sharp, use this photo or refresh.');
        showCapturePreview(thumbnail(adjusted));usePhoto.hidden=false;
        usePhoto.onclick=()=>{if(live()&&ticket===seq&&!refresh.disabled){acceptCapture(latest,false);}};
      }catch(e){
        if(ticket===seq&&live()){
          hideCapturePreview();
          cameraState.textContent=signal.aborted&&lastFailure&&!s.cameraReady?'Camera startup timed out. '+lastFailure:
            signal.aborted?'Camera timed out. Check connection and feed URL.':e.message;
          connection.reportCamera(cameraState.textContent,'error');
          if(e.message?.includes('code 1008'))tell('The signaling service closed the connection. Check the Windows relay version.');
          else tell(config.setup?'Refresh to retry, or open the Game Menu under Camera Connection to turn the camera off.':movingKey()?'Refresh to retry, or continue without tracking.':'Refresh the camera to try again, or use the manual guide.');
        }
      }finally{clearTimeout(timeout);if(ticket===seq&&live())refresh.disabled=false;}
    }
    refresh.onclick=()=>{
      if(waitingForCamera){
        waitingForCamera=false;cancelCapture();setRefreshAction('Refresh Camera');
        cameraState.textContent='Camera startup cancelled.';connection.reportCamera(cameraState.textContent);
        tell('Tap Refresh Camera to try again.');return;
      }
      if(guide&&stage==='identify'){resumeGuide();return;}
      if(positioning){
        positioning.capture=true;refresh.disabled=true;
        cameraState.textContent='Preparing stable capture…';
      }else if(canPosition())void startPositioningPreview();
      else void captureCamera();
    };
    if(!config.setup)get('.rt-manual').onclick=()=>{
      cancelCapture();
      if(pendingMove){finishMove(null);return;}
      const key=movingKey();if(key)delete s.positions[key];
      config.manual();
    };
    function canvasPoint(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*frame.width/r.width,y:(e.clientY-r.top)*frame.height/r.height};}
    // Identification commits on pointer release and can immediately resize the
    // dialog. Cancel the compatibility click at touchstart so it cannot act on
    // a different control after the layout changes. Pointer events still run.
    canvas.addEventListener('touchstart',e=>{if(['identify','move-review'].includes(stage)&&frame&&live()&&e.cancelable)e.preventDefault();},{passive:false});
    canvas.addEventListener('pointerdown',e=>{
      if(!frame||!live()||dragging||e.button!==0)return;
      suppressCanvasClick=false;
      const p=canvasPoint(e),radius=Math.max(15,frame.width/23);
      if(stage==='crop'&&crop){
        const corners=[['nw',crop.x,crop.y],['ne',crop.x+crop.w,crop.y],['se',crop.x+crop.w,crop.y+crop.h],['sw',crop.x,crop.y+crop.h]];
        const handle=corners.find(([,x,y])=>Math.hypot(p.x-x,p.y-y)<=radius)?.[0]||(p.x>=crop.x&&p.x<=crop.x+crop.w&&p.y>=crop.y&&p.y<=crop.y+crop.h?'move':null);
        if(!handle)return;
        e.preventDefault();dragging={kind:'crop',handle,p,rect:{...crop},id:e.pointerId};
      }else if(stage==='move-review'&&positions[selected]&&board&&core.inside(p,board)){
        const start=positions[selected],grab=core.dist(p,start)<=Math.max(start.r,18*frame.width/canvas.getBoundingClientRect().width);
        e.preventDefault();dragging={kind:'move-review',key:selected,p,start:{...start},grab,id:e.pointerId};
        if(!grab)adjustMovedMarker(p);
      }else if(stage==='identify'&&selected&&board&&core.inside(p,board)){
        dragging={kind:'identify',key:selected,p,id:e.pointerId};
      }else if(stage==='terrain'&&mapLayout){
        if(terrainLocked){
          const model=markerAt(p),piece=model?null:movableAt(p);
          // A miss must never fall back to global alignment. Track empty
          // gestures only to distinguish a hatchway tap from a drag.
          dragging=model?{kind:'marker',key:model.key,name:model.name,start:positions[model.key],p,id:e.pointerId,moved:false}:
            piece?{kind:'piece',piece,p,anchor:loupeAnchor(piece,p),layout:mapLayout,edits:mapEdits,id:e.pointerId,moved:false}:{kind:'terrain-tap',p,id:e.pointerId,moved:false};
        }else{
          const h=alignmentHandles();if(!h)return;
          const corner=h.corners.find(([,x,y])=>Math.hypot(p.x-x,p.y-y)<=radius)?.[0];
          const handle=corner||(p.x>=h.left&&p.x<=h.right&&p.y>=h.top&&p.y<=h.bottom?'move':null);
          if(!handle)return;
          dragging={kind:'map',handle,p,bounds:h.bounds,fit:{...mapFit},id:e.pointerId,moved:false};
        }
      }else return;
      canvas.setPointerCapture(e.pointerId);
      if(['piece','identify','move-review'].includes(dragging.kind))showLoupe(e);
    });
    canvas.addEventListener('pointermove',e=>{
      if(dragging?.id!==e.pointerId||!live())return;
      const p=canvasPoint(e),dx=p.x-dragging.p.x,dy=p.y-dragging.p.y;
      if(dragging.kind==='move-review'){
        adjustMovedMarker(dragging.grab?{x:dragging.start.x+dx,y:dragging.start.y+dy}:p);
        showLoupe(e);
      }else if(dragging.kind==='identify'){
        showLoupe(e);
      }else if(dragging.kind==='crop'&&stage==='crop'){
        crop=calibration.drag(dragging.rect,dragging.handle,dx,dy,frame.width,frame.height);repaint();
      }else if(stage==='terrain'&&['map','piece','terrain-tap','marker'].includes(dragging.kind)){
        // Keep a tap distinct from dragging, including taps directly on doors.
        if(!dragging.moved&&Math.hypot(dx,dy)<5*frame.width/canvas.getBoundingClientRect().width){if(dragging.kind==='piece')showLoupe(e);return;}
        dragging.moved=true;suppressCanvasClick=true;
        if(dragging.kind==='terrain-tap')return;
        if(dragging.kind==='marker'){
          adjustMovedMarker({x:dragging.start.x+dx,y:dragging.start.y+dy},dragging.key);
          showLoupe(e);return;
        }
        if(dragging.kind==='piece')mapEdits=maps.dragPiece(board,dragging.layout,dragging.edits,dragging.piece.kind,dragging.piece.id,dx,dy);
        else mapFit=maps.dragFit(board,dragging.bounds,dragging.fit,dragging.handle,dx,dy);
        invalidateAlignment();repaint();
        if(dragging.kind==='piece')showLoupe(e);
      }
    });
    const endDrag=e=>{
      if(dragging?.id!==e.pointerId)return;
      const gesture=dragging;dragging=null;hideLoupe();
      if(gesture.kind==='marker'&&gesture.moved){
        const {key,start,name}=gesture;
        if(e.type!=='pointerup'||!live()||!canCorrectMarkers()){
          positions[key]=start;repaint();return;
        }
        const p=canvasPoint(e);
        adjustMovedMarker({x:start.x+p.x-gesture.p.x,y:start.y+p.y-gesture.p.y},key);
        const hit=positions[key];
        const error=alreadyAssigned(hit,key)?'That position is already occupied.':
          key===config.movingKey&&config.validateMove?config.validateMove(maps.imagePoint(mapLayout,board,hit)):null;
        if(error){
          positions[key]=start;repaint();tell(error);return;
        }
        const data=frame.getContext('2d').getImageData(0,0,frame.width,frame.height).data;
        hit.template=core.patch(data,frame.width,frame.height,hit,hit.r);
        tell(name+' marker adjusted. Check the hatchways and confirm the positions.');
      }else if(gesture.kind==='move-review'){
        suppressCanvasClick=true;
        if(stage==='move-review'&&selected===gesture.key){
          if(e.type==='pointerup'&&live()){
            const p=canvasPoint(e);
            adjustMovedMarker(gesture.grab?{x:gesture.start.x+p.x-gesture.p.x,y:gesture.start.y+p.y-gesture.p.y}:p);
            if(alreadyAssigned(positions[selected]))positions[selected]=gesture.start;
          }else positions[selected]=gesture.start;
          repaint();
        }
      }else if(gesture.kind==='identify'){
        // Pointer capture delivers the final position even outside the photo.
        // Ignore cancelled gestures, stale selections, and the following click.
        suppressCanvasClick=true;
        if(e.type==='pointerup'&&frame&&live()&&stage==='identify'&&selected===gesture.key&&board){
          const p=canvasPoint(e);if(core.inside(p,board))identifyAt(p);
        }
      }else if(gesture.kind!=='crop'&&gesture.moved)suppressCanvasClick=true;
    };
    canvas.addEventListener('pointerup',endDrag);canvas.addEventListener('pointercancel',endDrag);canvas.addEventListener('lostpointercapture',endDrag);
    function adjustMovedMarker(p,key=selected){
      const old=positions[key],r=old.r;
      positions[key]={...old,x:Math.max(board.x0+r,Math.min(board.x1-r,p.x)),y:Math.max(board.y0+r,Math.min(board.y1-r,p.y))};
      repaint();
    }
    const alreadyAssigned=(hit,key=selected)=>Object.entries(positions).some(([k,v])=>k!==key&&core.dist(hit,v)<Math.max(5,(hit.r+(v.r||hit.r))*.75));
    function commitPlacement(hit){
      pendingPlacement=null;
      const m=models.find(m=>m.key===selected);if(!m)return;
      if(alreadyAssigned(hit)){update();tell('That miniature is already identified. Use the arrows to revisit it.');return;}
      const data=frame.getContext('2d').getImageData(0,0,frame.width,frame.height).data;
      positions[selected]={x:hit.x,y:hit.y,r:hit.r,template:core.patch(data,frame.width,frame.height,hit,hit.r)};
      const roster=identityRoster(),index=roster.indexOf(m);
      selected=[...roster.slice(index+1),...roster.slice(0,index)].find(item=>!positions[item.key])?.key||selected;
      if(movingKey()&&models.every(m=>positions[m.key]))assess();else update();
    }
    function identifyAt(p){
      if(updatingPhoto)return;
      if(guide&&!guide.review){guide.review=true;clearTimeout(guideTimer);update();}
      const m=models.find(m=>m.key===selected);if(!m)return;
      const r=Math.max(5,Math.round((m.base||32)/50.8*(board.x1-board.x0)/board.width));
      const data=frame.getContext('2d').getImageData(0,0,frame.width,frame.height).data;
      const blocked=q=>mapped&&snapping.terrainBlocked(q,r,walls,mapLayout?.terrain||[]);
      const detail=detailFor(frame),hi=detail!==frame?{width:detail.width,height:detail.height,data:()=>detail.getContext('2d').getImageData(0,0,detail.width,detail.height).data}:null;
      const result=snapping.identify(data,frame.width,frame.height,p,r,blocked,hi);
      const hadPending=Boolean(pendingPlacement);pendingPlacement=null;
      if(!result&&setupSide==='player'){
        // A cropped rim near the drop-zone edge may not fit. Keep the tap
        // provisional until the player explicitly confirms the centre.
        pendingPlacement={key:selected,hit:{x:p.x,y:p.y,r},reason:'manual'};
        update();return;
      }
      if(!result){if(hadPending)update();tell('No miniature detected at that spot. Tap the visible base or miniature body and try again.');return;}
      const {hit,reason}=result;
      if(alreadyAssigned(hit)){if(hadPending)update();tell('That miniature is already identified. Use the arrows to revisit it.');return;}
      if(reason){pendingPlacement={key:selected,hit,reason};update();return;}
      commitPlacement(hit);
    }
    canvas.onclick=e=>{
      if(!frame||!live())return;
      if(suppressCanvasClick){suppressCanvasClick=false;return;}
      const p=canvasPoint(e);
      if(stage==='crop')return;
      if(!board||!core.inside(p,board))return;
      if(stage==='identify')identifyAt(p);
      else if(stage==='terrain'&&mapLayout&&terrainLocked){const door=mapLayout.doors.reduce((best,d)=>core.dist(d,p)<12&&(!best||core.dist(d,p)<core.dist(best,p))?d:best,null);if(door){openDoors=door.open?openDoors.filter(id=>id!==door.id):[...openDoors,door.id];refreshMap();update();}}
      else if(stage==='wall'){if(!wallStart){wallStart=p;update();}else{if(core.dist(wallStart,p)<4)return;walls.push([wallStart,p]);mapped=false;wallStart=null;stage='terrain';update();}}
      else if(stage==='objective'){objectives.push(p);stage='terrain';update();}
    };
    // Every new scan acquires a current stable camera frame. The existing
    // identity templates are matched against it before making recommendations.
    void captureCamera();
  }
  function renderPreview(host){
    if(!preview||!host||host.dataset.rtMounted)return;
    host.dataset.rtMounted='1';const canvas=document.createElement('canvas');canvas.setAttribute('aria-label','Approved tactical movement or attack overlay');host.append(canvas);
    const {frame,positions,models,board,walls,objectives,plan}=preview;draw(canvas,frame,positions,models,board,walls,objectives,plan,false);
  }
  function renderTargetMap(host,scene,{actorKey,targets,range,selected,assessments,onSelect}){
    if(!host||!scene?.frame||!scene.positions[actorKey])return;
    let canvas=host.querySelector('canvas');
    if(!canvas){canvas=document.createElement('canvas');canvas.setAttribute('aria-label','Battlefield target map. Tap a highlighted NPO to select it.');host.append(canvas);}
    const {frame,board,positions,models}=scene,detail=detailFor(frame),ctx=canvas.getContext('2d');
    canvas.width=detail.width;canvas.height=detail.height;
    ctx.setTransform(canvas.width/frame.width,0,0,canvas.height/frame.height,0,0);
    ctx.drawImage(detail,0,0,frame.width,frame.height);
    const actor=positions[actorKey],actorModel=models.find(m=>m.key===actorKey);
    if(!actorModel||!Number.isFinite(actorModel.base)||actorModel.base<=0)return;
    const px=(board.x1-board.x0)/board.width,py=(board.y1-board.y0)/board.height;
    const actorRadius=actorModel.base/50.8;
    const radius=(range+actorRadius);
    if(Number.isFinite(range)){
      ctx.beginPath();ctx.ellipse(actor.x,actor.y,radius*px,radius*py,0,0,2*Math.PI);
      ctx.fillStyle='#76f5a820';ctx.fill();ctx.strokeStyle='#06100c';ctx.lineWidth=5;ctx.stroke();
      ctx.strokeStyle='#76f5a8';ctx.lineWidth=2.5;ctx.stroke();
    }
    function mark(p,r,color,label,chosen=false){
      ctx.beginPath();ctx.arc(p.x,p.y,r+(chosen?3:0),0,Math.PI*2);ctx.strokeStyle='#06100c';ctx.lineWidth=5;ctx.stroke();
      ctx.strokeStyle=color;ctx.lineWidth=chosen?4:2.5;ctx.stroke();
      ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
      const w=ctx.measureText(label).width+8,y=Math.max(8,p.y-r-9);
      ctx.fillStyle='#06100c';ctx.fillRect(Math.max(0,Math.min(frame.width-w,p.x-w/2)),y-7,w,14);
      ctx.fillStyle=color;ctx.fillText(label,Math.max(w/2,Math.min(frame.width-w/2,p.x)),y);
    }
    mark(actor,actorRadius*px,'#91caff','YOU');
    for(const target of targets){
      const p=positions[target.key];if(!p)continue;
      const m=models.find(m=>m.key===target.key),r=(m?.base||32)/50.8*px;
      const status=assessments[target.key]?.status;
      mark(p,r,status==='out'?'#ff8c8c':status==='uncertain'?'#ffd077':'#76f5a8',String(target.number),selected===target.key);
    }
    canvas.onclick=e=>{
      const rect=canvas.getBoundingClientRect(),p={x:(e.clientX-rect.left)*frame.width/rect.width,y:(e.clientY-rect.top)*frame.height/rect.height};
      // Resolve close bases by nearest centre, then check that specific target.
      // Never choose a nearby eligible model when the player tapped a grey/red one.
      const hit=targets.filter(t=>positions[t.key]).map(t=>({t,d:core.dist(p,positions[t.key]),r:(models.find(m=>m.key===t.key)?.base||32)/50.8*px}))
        .filter(x=>x.d<=x.r+6).sort((a,b)=>a.d-b.d)[0];
      if(hit&&range!==null)onSelect(assessments[hit.t.key]?.status==='out'?'':hit.t.key);
    };
  }
  function sarcophagusRoom(token,number,turn,activation,key){
    const s=session,p=s?.positions?.[key];
    if(!p||s.token!==token||!s.mapped||!s.board||s.turn!==turn||Number(s.scanKey?.split(':')[1])!==activation)return null;
    const layout=maps.geometry(number,s.board,s.mapRotation,[],s.mapFit||undefined,s.mapEdits);
    return maps.insideSarcophagusRoom(layout,s.board,p);
  }
  function confirmedCover(token,missionNumber,snapshot,from,to){
    const s=session,a=snapshot?.[from],b=snapshot?.[to];
    if(!s||s.token!==token||s.unverified||!s.mapped||!s.board||!a||!b)return false;
    const board=s.board,point=p=>core.physical(p,board);
    const layout=maps.geometry(missionNumber,board,s.mapRotation,s.openDoors,s.mapFit||undefined,s.mapEdits);
    const terrain=(layout?.terrain||[]).map(t=>({...point(t),kind:t.kind,r:t.r*board.width/(board.x1-board.x0)*.65}));
    return core.inCover(a,b,s.walls.map(pair=>pair.map(point)),terrain);
  }
  function confirmedEnemyControlRange({token,turn,activationNumber,missionNumber,models,actorKey}){
    const s=session;
    if(!s||s.token!==token||s.turn!==turn||Number(s.scanKey?.split(':')[1])!==activationNumber||!s.mapped||!s.board||!s.mapFit)return null;
    const layout=maps.geometry(missionNumber,s.board,s.mapRotation,s.openDoors,s.mapFit,s.mapEdits);
    if(!layout)return null;
    return core.enemyControlRange({board:s.board,positions:s.positions,models,walls:s.walls,terrain:layout.terrain,mapped:true,actorKey});
  }
  function invalidatePosition(token,key){if(session?.token===token){delete session.positions[key];if(session.recapMove?.key===key)session.recapMove=null;}}
  // Return a capture closure bound to the current session at AP commit. The
  // archive never mutates the tracking frame or its identity/terrain state.
  function prepareRecapCapture({token,actorKey,targetKeys=[],casualtyKeys=[],movement=false,actionId=null,setup=false,activationStart=false,shotDetails=null,breachDetails=null,missionNumber=null,arrivalKeys=[]}){
    const s=session?.token===token&&!session.unverified?session:null;
    const frame=s?.frame||null,board=s?.board,positions={...s?.positions},cal=s?.capture;
    const move=movement&&s?.recapMove?.key===actorKey&&s.recapMove.frame===frame?s.recapMove:null;
    if(s&&s.recapMove?.key===actorKey)s.recapMove=null;
    const models=s?.recapModels||[];
    const point=(p,key)=>{
      if(!p||!frame||!board)return null;
      return {x:p.x/frame.width,y:p.y/frame.height,r:(models.find(m=>m.key===key)?.base||32)/50.8/board.width};
    };
    let breach=null;
    if(breachDetails){
      let target=breachDetails.target;
      if(breachDetails.kind==='sarcophagus'&&s?.mapped&&board&&s.mapFit){
        const layout=maps.geometry(missionNumber,board,s.mapRotation,s.openDoors,s.mapFit,s.mapEdits,4);
        const objective=layout?.objectives.find(p=>p.label==='Sarcophagus');
        if(objective){
          const terrain=layout.terrain.find(p=>core.dist(p,objective)<.01);
          target={...objective,r:terrain?.r};
        }
      }
      const registered=target&&frame&&board?{x:target.x/frame.width,y:target.y/frame.height,r:target.r?target.r/frame.width:.034}:null;
      breach={kind:breachDetails.kind,before:breachDetails.before,after:breachDetails.after,target:registered};
    }
    const overlay={...(arrivalKeys.length?{arrivals:arrivalKeys.map(key=>point(positions[key],key)).filter(Boolean)}:{}),actor:point(positions[actorKey],actorKey),origin:point(move?.origin,actorKey),targets:targetKeys.map(key=>point(positions[key],key)).filter(Boolean),casualties:casualtyKeys.map(key=>point(positions[key],key)).filter(Boolean),
      ...(Array.isArray(shotDetails)?{shots:shotDetails.map(({key,damage,weapon,eliminated})=>({target:point(positions[key],key),damage,weapon,...(typeof eliminated==='boolean'?{eliminated}:{})})).filter(shot=>shot.target)}:{}),...(breach?{breach}:{})};
    if(move?.origin&&move.beforeFrame&&overlay.actor&&s.mapped&&board){
      const layout=maps.geometry(missionNumber,board,s.mapRotation,s.openDoors,s.mapFit||undefined,s.mapEdits);
      if(layout){
        const route=core.recapRoute({board,origin:move.origin,end:positions[actorKey],base:models.find(m=>m.key===actorKey)?.base,
          walls:layout.walls,terrain:layout.terrain,planned:move.planned,turn:s.turn,actionId});
        if(route.bends)route.bends=route.bends.map(p=>({x:p.x/frame.width,y:p.y/frame.height}));
        overlay.route=route;
      }
    }
    const encode=async(source,status,points)=>{
      if(!source)return {status:'unavailable'};
      const registered=recapSources.get(source);
      const detail=registered?registeredRecapPhoto(registered.source,registered.cal,source):detailFor(source);
      const photo=await new Promise(resolve=>detail.toBlob(resolve,'image/jpeg',.98));
      return photo?{photo,status,...points}:{status:'unavailable'};
    };
    return async signal=>{
      if(signal.aborted)return {status:'unavailable'};
      // Arrivals are recorded from the exact confirmed identification photo,
      // never a new request or a stale/unregistered camera image.
      if(arrivalKeys.length){
        if(!frame||overlay.arrivals.length!==arrivalKeys.length)return {status:'unavailable'};
        return encode(frame,'confirmed',overlay);
      }
      if((setup||move)&&frame){
        const captured=await encode(frame,'confirmed',overlay);
        if(captured.photo&&move?.beforeFrame&&overlay.origin&&!signal.aborted){
          const before=await encode(move.beforeFrame,'confirmed',{});
          if(before.photo)captured.beforePhoto=before.photo;
        }
        return captured;
      }
      // Preserve a registered pre-action photograph for a first-action
      // highlight, shooting animation or casualty even if a target is removed.
      const beforeAction=frame&&(overlay.casualties.length||overlay.actor&&!movement&&(activationStart||overlay.shots?.length||breach))?await encode(frame,'confirmed',{}):null;
      const withBefore=points=>beforeAction?.photo?{...overlay,...points,beforePhoto:beforeAction.photo}:points;
      const controller=new AbortController(),abort=()=>controller.abort();
      signal.addEventListener('abort',abort,{once:true});
      const timeout=setTimeout(abort,5000);
      try{
        const raw=await window.TombWorldCamera.frame(controller.signal,2400);
        if(signal.aborted)return {status:'unavailable'};
        if(!frame||!cal||Math.abs(raw.width/raw.height-cal.rawAspect)>.015)return encode(raw,'unaligned',withBefore({}));
        if(cal.rectified){
          const scale=Math.min(1,1200/Math.max(raw.width,raw.height));
          const search=scale===1?raw:resized(raw,Math.round(raw.width*scale),Math.round(raw.height*scale));
          const corners=calibration.markers(search.getContext('2d').getImageData(0,0,search.width,search.height).data,search.width,search.height);
          if(!cal.rawQuad)return encode(raw,'unaligned',withBefore({}));
          const q=cal.rawQuad.map(p=>({x:p.x*raw.width,y:p.y*raw.height,id:p.id}));
          // If newly visible tags disagree with the confirmed geometry, never
          // mislabel the fresh shot using the old coordinates.
          if(corners&&corners.some((p,i)=>p.id!==q[i].id||Math.hypot(p.x/search.width-q[i].x/raw.width,p.y/search.height-q[i].y/raw.height)>.01))return encode(raw,'unaligned',withBefore({}));
        }
        const out=registeredRecapPhoto(raw,cal,frame);
        return encode(out,'captured',withBefore(movement?{...overlay,origin:null}:overlay));
      }catch(error){
        if(signal.aborted)return {status:'unavailable'};
        // Explicitly label a stale image rather than imply it shows the action.
        return encode(frame,'last-known',withBefore(movement?{...overlay,origin:null}:overlay));
      }finally{clearTimeout(timeout);signal.removeEventListener('abort',abort);}
    };
  }
  function drawMazeClosures(canvas,token,number,targets){
    const s=session?.token===token&&!session.unverified&&session.mapped&&session.frame&&session.board?session:null;
    const board=s?.board||{x0:45,y0:45,x1:1035,y1:885,width:30,height:22};
    const layout=maps.geometry(number,board,s?.mapRotation||0,[],s?.mapFit||undefined,s?.mapEdits);
    if(!layout)return;
    canvas.width=s?.frame.width||1070;canvas.height=s?.frame.height||930;
    const ctx=canvas.getContext('2d');
    if(s)ctx.drawImage(s.frame,0,0);
    else canvas.style.background='center / 100% 100% no-repeat url("Assets/Maps/mission-'+String(number).padStart(2,'0')+'.png")';
    const r=canvas.width*.052;
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold '+r*.95+'px system-ui';
    for(const {id,label} of targets){
      const door=layout.doors[id];if(!door)continue;
      const x=Math.max(r+3,Math.min(canvas.width-r-3,door.x)),y=Math.max(r+3,Math.min(canvas.height-r-3,door.y));
      ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle='#06150f';ctx.fill();
      ctx.lineWidth=r*.1;ctx.strokeStyle=label.startsWith('B')?'#ffd07a':'#74ffac';ctx.stroke();
      ctx.fillStyle=ctx.strokeStyle;ctx.fillText(label,x,y);
    }
  }
  function closeMazeDoors(token,number,open,ids){
    const remaining=open.filter(id=>!ids.includes(id));
    const s=session;
    if(s?.token===token){
      s.openDoors=[...remaining];
      if(s.board)s.walls=maps.geometry(number,s.board,s.mapRotation,remaining,s.mapFit||undefined,s.mapEdits).walls;
      s.expectedDoorChanges=[...new Set([...(s.expectedDoorChanges||[]),...ids])];
      preview=null;
    }
    return remaining;
  }
  function currentScene(token){
    const s=session;
    if(!s||s.token!==token||s.unverified||!s.mapped||!s.board||!s.mapFit)return null;
    return {frame:s.frame,board:s.board,positions:s.positions,models:s.models,walls:s.walls,mapped:true};
  }
  function reachableDoors(token,number,key,base){
    const s=session;
    if(!currentScene(token)||!s.positions[key])return null;
    const layout=maps.geometry(number,s.board,s.mapRotation,s.openDoors,s.mapFit,s.mapEdits);
    return layout?.doors.filter(d=>core.featureInReach(s.board,s.positions[key],base,d)).map(d=>d.id)??null;
  }
  function setAccessState(token,number,open,id){
    const s=session;
    if(!currentScene(token))return;
    s.openDoors=[...open];
    s.walls=maps.geometry(number,s.board,s.mapRotation,s.openDoors,s.mapFit,s.mapEdits).walls;
    s.expectedDoorChanges=[...new Set([...s.expectedDoorChanges,id])];
  }
  function recordTerrainAction(token,missionNumber,key,base,kind,onFeature=null){
    const s=session;
    if(!currentScene(token)||!s.positions[key])return null;
    const layout=maps.geometry(missionNumber,s.board,s.mapRotation,s.openDoors,s.mapFit,s.mapEdits);
    if(!layout)return null;
    const door=core.inferTerrainFeature(s.board,s.positions[key],base,layout.doors,kind);
    if(!door){s.mapped=false;return null;}
    if(typeof onFeature==='function')onFeature(door);
    s.openDoors=door.open?s.openDoors.filter(id=>id!==door.id):[...s.openDoors,door.id];
    s.walls=maps.geometry(missionNumber,s.board,s.mapRotation,s.openDoors,s.mapFit,s.mapEdits).walls;
    s.expectedDoorChanges=[...new Set([...(s.expectedDoorChanges||[]),door.id])];
    return [...s.openDoors];
  }
  function recoverRecapSarcophagus(image,actor){
    if(!image||!actor)return null;
    const aspect=image.width/image.height;
    if(Math.abs(aspect-30/22)>.04)return null;
    const canvas=document.createElement('canvas');
    canvas.width=600;canvas.height=Math.round(600/aspect);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return maps.recapSarcophagus(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height,actor);
  }
  function clearPreview(){preview=null;}
  function resetSession(){session=null;preview=null;}
  new MutationObserver(()=>{if(document.documentElement.dataset.camera==='on')document.querySelectorAll('[data-recon-plan]').forEach(renderPreview);}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['data-camera']});
  // Invert imagePoint using the confirmed board rotation and alignment.
  function archivistOverlay(token){
    const s=session;
    if(!currentScene(token)||!s.positions.A)return null;
    const {board:b,mapFit:f,mapRotation:r}=s;
    const scale={x:(r%2?b.height*f.sy:b.width*f.sx)/990,y:(r%2?b.width*f.sx:b.height*f.sy)/840};
    function point(p){
      let u=(p.x-45)/990,v=(p.y-45)/840;
      for(let i=0;i<r;i++)[u,v]=[1-v,u];
      return {x:b.x0+(b.x1-b.x0)*(.5+(u-.5)*f.sx+f.dx),y:b.y0+(b.y1-b.y0)*(.5+(v-.5)*f.sy+f.dy)};
    }
    return {scale,origin:maps.imagePoint({rotation:r,fit:f},b,s.positions.A),render(canvas,points,gate){
      const path=points.map(point);
      path[0]=s.positions.A;
      draw(canvas,s.frame,s.positions,s.models,b,s.walls,s.objectives,{
        actor:'A',actorLabel:'ARCHIVIST',path,destination:points.length>1?path.at(-1):null,
        terrainTarget:gate?point(gate):null,terrainLabel:gate?.label
      },false);
    }};
  }
  function accessMapPoints(number){
    return maps.geometry(number,{x0:45,y0:45,x1:1035,y1:885,width:30,height:22}).doors;
  }
  return {settleBoard:()=>pendingWrite,battlefields:maps.battlefields,archivistOverlay,accessMapPoints,accessFeatures:maps.accessFeatures,searchSites:maps.searchSites,open,currentScene,reachableDoors,setAccessState,clearPreview,resetSession,withinRange:core.withinRange,mazeClosures:maps.mazeClosures,drawMazeClosures,closeMazeDoors,recordTerrainAction,sarcophagusRoom,confirmedCover,confirmedEnemyControlRange,invalidatePosition,targetingAssessment:core.targetingAssessment,renderTargetMap,prepareRecapCapture,recoverRecapSarcophagus};
}
if(typeof document!=='undefined')window.TombWorldReconTracking=trackingUI();
if(typeof module!=='undefined')module.exports={...trackingCore(),calibration:calibrationCore(),maps:mapCore(),snapping:snapCore()};
