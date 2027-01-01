// Sample the unobstructed floor between the lower walls and the frame.
// Blend samples four columns and two rows apart to keep grout lines sharp.
function floorPattern(ctx){
  const left=654,top=641,width=270,height=135,overlapX=45,overlapY=63;
  const sample=ctx.getImageData(left,top,width+overlapX,height+overlapY);
  const floor=document.createElement('canvas');
  floor.width=width;floor.height=height;
  const target=floor.getContext('2d'),pixels=target.createImageData(width,height);
  const mix=(a,b,t)=>a+(b-a)*t;
  for(let y=0;y<height;y++){
    const v=Math.min(1,y/overlapY);
    for(let x=0;x<width;x++){
      const u=Math.min(1,x/overlapX);
      const offset=4*(y*width+x);
      for(let c=0;c<3;c++){
        const row=j=>{
          const i=4*(j*sample.width+x)+c;
          return u===1?sample.data[i]:mix(sample.data[i+4*width],sample.data[i],u);
        };
        pixels.data[offset+c]=v===1?row(y):mix(row(y+height),row(y),v);
      }
      pixels.data[offset+3]=255;
    }
  }
  target.putImageData(pixels,0,0);
  const pattern=ctx.createPattern(floor,'repeat');
  pattern.setTransform(new DOMMatrix().translate(left,top));
  return pattern;
}

/*
 * Render a 1070 × 930 setup diagram from the same geometry used by Recon.
 * Run in a local browser with battlefield-tracking.js loaded. The source
 * image is the project's mission-02.png. No external art or fonts are used.
 */
// List panel IDs along each wall, from a to b. A prefix "-" puts the
// label on the other side of the wall. Art never defines the collision mesh.
const betrayalAccessSides = ["left","top","right","top","left","left","left","left","left","right"];
async function renderBattlefield(maps,number,source,panels=maps.panels(number)){
  await source.decode();
  const board={x0:45,y0:45,x1:1035,y1:885,width:30,height:22};
  const layout=maps.geometry(number,board);
  if(!layout||source.naturalWidth!==1070||source.naturalHeight!==930)throw Error('Invalid layout or tile source');
  const canvas=document.createElement('canvas');
  canvas.width=1070;canvas.height=930;
  const ctx=canvas.getContext('2d');
  const tile=(x,y,w,h,dx,dy,dw=w,dh=h)=>ctx.drawImage(source,x,y,w,h,dx,dy,dw,dh);
  ctx.drawImage(source,0,0);
  ctx.save();
  ctx.beginPath();ctx.roundRect(49,46,972,834,23);ctx.clip();
  ctx.fillStyle=floorPattern(ctx);ctx.fillRect(0,0,1070,930);
  if(maps.leftDrop(number)){
    ctx.fillStyle='rgba(0,34,69,.55)';ctx.fillRect(59,64,138,797);
    ctx.strokeStyle='#154261';ctx.lineWidth=4;ctx.strokeRect(59,64,138,797);
  }else{
    ctx.fillStyle='rgba(0,34,69,.55)';ctx.fillRect(64,735,943,126);
    ctx.strokeStyle='#154261';ctx.lineWidth=4;ctx.strokeRect(64,735,943,126);
    ctx.font='bold 34px Arial';ctx.fillStyle='#8cdcff';ctx.textAlign='center';
    ctx.fillText('PLAYER A DROP ZONE',535,810);
  }
  const shade=ctx.createRadialGradient(535,465,240,535,465,610);
  shade.addColorStop(0,'transparent');shade.addColorStop(1,'rgba(0,0,0,.53)');
  ctx.fillStyle=shade;ctx.fillRect(0,0,1070,930);
  ctx.restore();
  const joints=new Map();
  for(const {id,a,b} of layout.wallPieces){
    const vertical=a.x===b.x;
    if(!vertical&&a.y!==b.y)throw Error('Wall must follow the grid');
    const length=Math.hypot(b.x-a.x,b.y-a.y);
    const parts=panels[id];
    const units=parts.map(code=>code.includes('A')?2:1);
    const count=units.reduce((a,b)=>a+b,0);
    if(Math.abs(length-135*count)>22)throw Error('Check wall '+id+' against its panel list');
    const group=layout.doors.filter(d=>d.wallIds.includes(id));
    ctx.save();ctx.translate(a.x,a.y);ctx.rotate(Math.atan2(b.y-a.y,b.x-a.x));
    for(let j=0;j<count;j++)tile(194,323,101,17,j*length/count,-9,length/count,18);
    for(const d of group){
      const offset=Math.hypot(d.x-a.x,d.y-a.y);
      let end=0;
      const part=parts.find((_,i)=>(end+=units[i]*length/count)>offset);
      ctx.save();
      // Betrayal card sides follow the access list, independent of label placement.
      const side=number==='13'?betrayalAccessSides[layout.doors.indexOf(d)]:null;
      const flip=side ? (side==='right'||side==='top') : part.startsWith('-');
      if(flip===(d.kind==='breach'))ctx.scale(1,-1);
      if(d.kind==='breach')tile(355,330,54,23,offset-27,0);
      else tile(487,310,54,22,offset-27,-21);
      ctx.restore();
    }
    ctx.restore();
    const point=i=>[Math.round(a.x+(b.x-a.x)*i/count),Math.round(a.y+(b.y-a.y)*i/count)];
    const joint=i=>{const pos=point(i);joints.set(pos.join(','),pos);};
    let cursor=0;
    joint(0);
    for(const [i,code] of parts.entries()){
      if(!/^-?[AB][1-4]$/.test(code))throw Error('Unknown panel '+code);
      const [x,y]=point(cursor+units[i]/2);
      const side=number==='07'&&code==='-B2'?1:code.startsWith('-')?-1:1;
      const part=code.replace('-','');
      ctx.font='14px Arial';ctx.textAlign='center';ctx.fillStyle='#23ffbf';
      const opening=group.find(d=>Math.hypot(d.x-x,d.y-y)<80);
      const shift=units[i]===2&&opening?Math.sign(vertical?y-opening.y:x-opening.x)*54:0;
      ctx.fillText((part[0]==='A'?'Alpha ':'Beta ')+part[1],vertical?x+side*42:x+shift,vertical?y+5+shift+(number==='13'&&x===602&&part==='B3'?27:0):y+5-side*19);
      if(units[i]===2&&part!=='A2')joint(cursor+1);
      cursor+=units[i];joint(cursor);
    }
  }
  for(const [x,y] of joints.values())tile(427,312,38,38,x-19,y-19);
  // Clip in source-local pixels so the floor, frame shadows and adjacent
  // grid lines from Map 02 never travel with a terrain piece.
  const masked=(path,sx,sy,w,h,x,y)=>{
    ctx.save();
    ctx.translate(x,y);
    ctx.clip(path);
    tile(sx,sy,w,h,0,0);
    ctx.restore();
  };
  const diamond=new Path2D('M39 1 L70 32 L39 63 L8 32 Z');
  const coffin=new Path2D('M21 2 H103 L121 20 V56 L105 74 H20 L4 58 V19 Z');
  const padMask=new Path2D();
  padMask.arc(42,42,42,0,Math.PI*2);
  const plaque=(left,top,right,bottom)=>new Path2D(
    `M${left+7} ${top} H${right-7} l7 7 V${bottom-7} l-7 7 H${left+7} l-7 -7 V${top+7} Z`);
  const c1Label=plaque(5,1,80,26);
  // Each label has a slightly different horizontal offset in the source.
  const details=[[607,79,2],[756,233,3],[311,467,3],[448,737,1]];
  let scatter=0,pad=0;
  for(const {x,y,kind,r} of layout.terrain){
    if(kind==='teleport'){
      masked(padMask,467,[493,626][pad++],86,85,x-43,y-42);
    }else if(r===51){
      const upright=number>6&&number<11||number==='13';
      ctx.save();ctx.translate(x,y);
      if(upright)ctx.rotate(Math.PI/2);
      masked(coffin,597,427,124,79,-62,-39);
      ctx.restore();
      masked(c1Label,618,504,82,27,Math.min(x-41,937),y+(upright?61:38));
    }else{
      const [sx,sy,left]=details[scatter++];
      const label=plaque(left,57,left+75,83);
      if(y>830){
        // Place the name beside the marker at the bottom rim.
        masked(label,sx-39,sy-31,78,84,x+29,y-72);
      }else{
        masked(label,sx-39,sy-31,78,84,x-39,y-31);
      }
      masked(diamond,sx-39,sy-31,78,64,x-39,y-31);
    }
  }
  if(number==='13'){
    const {x,y}=layout.objectives[0];
    ctx.fillStyle='rgba(72,182,148,.12)';ctx.fillRect(750,343,248,244);
    ctx.strokeStyle='#ffae57';ctx.lineWidth=3;ctx.setLineDash([9,7]);
    ctx.beginPath();ctx.moveTo(134,263);ctx.lineTo(401,263);ctx.lineTo(401,533);
    ctx.lineTo(x,533);ctx.lineTo(x,y);ctx.stroke();ctx.setLineDash([]);
    ctx.textAlign='center';ctx.font='bold 27px Arial';
    for(const [a,b,label] of [[134,263,'A'],[x,y,'1']]){
      ctx.fillStyle='#171510';ctx.beginPath();ctx.arc(a,b,25,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.fillStyle='#ffd194';ctx.fillText(label,a,b+9);
    }
    ctx.font='bold 21px Arial';ctx.fillText('VAULT',x,411);
    ctx.strokeStyle='#c6dedc';ctx.lineWidth=1.5;ctx.setLineDash([5,8]);
    ctx.beginPath();ctx.moveTo(535,60);ctx.lineTo(535,870);ctx.stroke();
  }
  return canvas;
}
