import type { NeedlePoint } from './embroidery-plan';

type Row = [NeedlePoint, NeedlePoint];
type Stroke = { pixels: number[]; closed: boolean; freeStart: boolean; freeEnd: boolean };
const diagonal = Math.SQRT2;
const lerp = (a: NeedlePoint, b: NeedlePoint, t: number): NeedlePoint => ({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
const length = (a:NeedlePoint,b:NeedlePoint) => Math.hypot(a.x-b.x,a.y-b.y);

function padded(mask:Uint8Array,width:number,height:number) {
  const stride=width+2,grid=new Uint8Array(stride*(height+2));
  for(let y=0;y<height;y++)grid.set(mask.subarray(y*width,(y+1)*width),(y+1)*stride+1);
  return {grid,stride};
}

function distanceToEdge(grid:Uint8Array,stride:number) {
  const distance=Float32Array.from(grid,filled=>filled?1e5:0);
  for(let i=stride+1;i<grid.length-stride-1;i++)if(grid[i]){
    distance[i]=Math.min(distance[i],distance[i-1]+1,distance[i-stride]+1,
      distance[i-stride-1]+diagonal,distance[i-stride+1]+diagonal);
  }
  for(let i=grid.length-stride-2;i>stride;i--)if(grid[i]){
    distance[i]=Math.min(distance[i],distance[i+1]+1,distance[i+stride]+1,
      distance[i+stride-1]+diagonal,distance[i+stride+1]+diagonal);
  }
  return distance;
}

export function filterSatinDetail(mask:Uint8Array,width:number,height:number,mmPerPixel:number,minimumMm:number) {
  if(minimumMm<=mmPerPixel*1.25)return mask;
  const {grid,stride}=padded(mask,width,height),distance=distanceToEdge(grid,stride);
  const radius=minimumMm/(2*mmPerPixel),limit=Math.ceil(radius+.55);
  const offsets:NeedlePoint[]=[];
  for(let y=-limit;y<=limit;y++)for(let x=-limit;x<=limit;x++)if(Math.hypot(x,y)<=radius+.55)offsets.push({x,y});
  const result=new Uint8Array(mask.length);
  let area=0,retained=0;
  for(let i=0;i<mask.length;i++)if(mask[i]){
    area++;
    const x=i%width,y=Math.floor(i/width);
    if(distance[(y+1)*stride+x+1]<radius+.42)continue;
    // The opened silhouette removes thin borders without growing outside the artwork.
    for(const offset of offsets){
      const col=x+offset.x,row=y+offset.y,index=row*width+col;
      if(col>=0&&row>=0&&col<width&&row<height&&mask[index]&&!result[index]){result[index]=1;retained++;}
    }
  }
  // Line art with few wider strokes needs those fine paths to remain recognizable.
  return retained>=area*.63?result:mask;
}

function thin(grid:Uint8Array,stride:number) {
  // Zhang–Suen thinning leaves a connected stroke centerline and preserves holes.
  const skeleton=grid.slice(),foreground:number[]=[];
  for(let i=0;i<grid.length;i++)if(grid[i])foreground.push(i);
  let removed=true;
  while(removed){
    removed=false;
    for(const pass of [0,1]){
      const erase:number[]=[];
      for(const i of foreground){
        if(!skeleton[i])continue;
        const n=skeleton[i-stride],ne=skeleton[i-stride+1],e=skeleton[i+1],se=skeleton[i+stride+1];
        const s=skeleton[i+stride],sw=skeleton[i+stride-1],w=skeleton[i-1],nw=skeleton[i-stride-1];
        const count=n+ne+e+se+s+sw+w+nw;
        if(count<2||count>6)continue;
        const transitions=(1-n)*ne+(1-ne)*e+(1-e)*se+(1-se)*s+(1-s)*sw+(1-sw)*w+(1-w)*nw+(1-nw)*n;
        if(transitions!==1)continue;
        if(pass===0?(n*e*s||e*s*w):(n*e*w||n*s*w))continue;
        erase.push(i);
      }
      for(const i of erase)skeleton[i]=0;
      if(erase.length)removed=true;
    }
  }
  return foreground.filter(i=>skeleton[i]);
}

function splitCenterlines(pixels:number[],stride:number):Stroke[] {
  const present=new Set(pixels),links=new Map<number,number[]>();
  for(const i of pixels){
    const adjacent:number[]=[];
    for(const step of [-stride,-1,1,stride])if(present.has(i+step))adjacent.push(i+step);
    for(const y of [-stride,stride])for(const x of [-1,1]){
      // A diagonal is redundant wherever the two pixels already share an axial step.
      if(present.has(i+x+y)&&!present.has(i+x)&&!present.has(i+y))adjacent.push(i+x+y);
    }
    links.set(i,adjacent);
  }
  const visited=new Set<number>(),strokes:Stroke[]=[];
  const key=(a:number,b:number)=>Math.min(a,b)*1_000_000+Math.max(a,b);
  const walk=(start:number,next:number)=>{
    const chain=[start];
    let previous=start,at=next;
    while(!visited.has(key(previous,at))){
      visited.add(key(previous,at));chain.push(at);
      const exits=links.get(at)!;
      if(at===start||exits.length!==2)break;
      const onward=exits[0]===previous?exits[1]:exits[0];
      previous=at;at=onward;
    }
    if(chain.length>1)strokes.push({pixels:chain,closed:chain.at(-1)===start,
      freeStart:links.get(start)!.length===1,freeEnd:links.get(chain.at(-1)!)!.length===1});
  };
  for(const [id,neighbors] of links)if(neighbors.length!==2)for(const next of neighbors)walk(id,next);
  for(const [id,neighbors] of links)for(const next of neighbors)walk(id,next);
  return strokes;
}

function joinCenterlines(strokes:Stroke[],stride:number,mmPerPixel:number) {
  const junctions=new Map<number,number[]>(),links=new Map<number,number>();
  const endPixels=(end:number)=>end%2?strokes[end>>1].pixels.slice().reverse():strokes[end>>1].pixels;
  const vector=(end:number)=>{
    const pixels=endPixels(end),a=pixels[0],b=pixels[Math.min(pixels.length-1,Math.max(3,Math.round(.9/mmPerPixel)))];
    const x=b%stride-a%stride,y=Math.floor(b/stride)-Math.floor(a/stride),size=Math.hypot(x,y)||1;
    return {x:x/size,y:y/size};
  };
  for(const [index,stroke] of strokes.entries())if(!stroke.closed&&stroke.pixels.length>Math.max(3,.55/mmPerPixel)){
    for(const [side,pixel] of [stroke.pixels[0],stroke.pixels.at(-1)!].entries()){
      const ends=junctions.get(pixel)??[];
      ends.push(index*2+side);junctions.set(pixel,ends);
    }
  }
  for(const ends of junctions.values())if(ends.length>1){
    const directions=ends.map(vector),pairs:{a:number;b:number;angle:number}[]=[];
    for(let i=0;i<ends.length;i++)for(let j=i+1;j<ends.length;j++){
      const angle=directions[i].x*directions[j].x+directions[i].y*directions[j].y;
      if(angle<-.71&&(ends[i]>>1)!==(ends[j]>>1))pairs.push({a:ends[i],b:ends[j],angle});
    }
    for(const {a,b} of pairs.sort((x,y)=>x.angle-y.angle))if(!links.has(a)&&!links.has(b)){links.set(a,b);links.set(b,a);}
  }
  if(!links.size)return strokes;
  const joined:Stroke[]=[],visited=new Set<number>();
  const follow=(start:number)=>{
    if(visited.has(start>>1))return;
    const pixels:number[]=[];
    let end=start;
    while(!visited.has(end>>1)){
      visited.add(end>>1);
      const branch=endPixels(end);
      for(let i=pixels.length?1:0;i<branch.length;i++)pixels.push(branch[i]);
      const next=links.get(end^1);
      if(next===undefined)break;
      end=next;
    }
    const first=strokes[start>>1],last=strokes[end>>1];
    joined.push({pixels,closed:pixels[0]===pixels.at(-1),freeStart:start%2===0?first.freeStart:first.freeEnd,
      freeEnd:end%2===0?last.freeEnd:last.freeStart});
  };
  strokes.forEach((_,index)=>{for(const end of [index*2,index*2+1])if(!links.has(end))follow(end);});
  strokes.forEach((_,index)=>follow(index*2));
  return joined;
}

function smoothPath(path:NeedlePoint[],closed:boolean,reach:number) {
  const count=closed?path.length-1:path.length;
  const smoothed=Array.from({length:count},(_,i)=>{
    const window=closed?Math.min(reach,Math.floor((count-1)/2)):Math.min(reach,i,count-1-i);
    let x=0,y=0,sum=0;
    for(let offset=-window;offset<=window;offset++){
      const point=path[(i+offset+count)%count],weight=window+1-Math.abs(offset);
      x+=weight*point.x;y+=weight*point.y;sum+=weight;
    }
    return {x:x/sum,y:y/sum};
  });
  if(closed)smoothed.push(smoothed[0]);
  return smoothed;
}

function evenlySpaced(path:NeedlePoint[],step:number) {
  const marks=[0];
  for(let i=1;i<path.length;i++)marks.push(marks[i-1]+length(path[i-1],path[i]));
  const span=marks.at(-1)!;
  const count=Math.max(1,Math.ceil(span/step));
  let segment=1;
  return Array.from({length:count+1},(_,i)=>{
    const at=span*i/count;
    while(segment<marks.length-1&&marks[segment]<at)segment++;
    return lerp(path[segment-1],path[segment],(at-marks[segment-1])/Math.max(.0001,marks[segment]-marks[segment-1]));
  });
}

function inkAt(grid:Uint8Array,stride:number,x:number,y:number) {
  // Mask samples are centered in pixels. Use the interpolated edge instead of
  // the square outline of each raster pixel when placing needle points.
  x+=.5;y+=.5;
  const col=Math.floor(x),row=Math.floor(y),u=x-col,v=y-row;
  if(col<0||row<0||col>=stride-1||row>=grid.length/stride-1)return 0;
  const i=row*stride+col;
  return (grid[i]*(1-u)+grid[i+1]*u)*(1-v)+(grid[i+stride]*(1-u)+grid[i+stride+1]*u)*v;
}

function markCoverage(rows:Row[],mark:Uint8Array,width:number,height:number) {
  for(let i=1;i<rows.length;i++){
    const quad=[rows[i-1][0],rows[i-1][1],rows[i][1],rows[i][0]];
    const minX=Math.max(0,Math.floor(Math.min(...quad.map(p=>p.x))));
    const maxX=Math.min(width-1,Math.floor(Math.max(...quad.map(p=>p.x))));
    const minY=Math.max(0,Math.floor(Math.min(...quad.map(p=>p.y))));
    const maxY=Math.min(height-1,Math.floor(Math.max(...quad.map(p=>p.y))));
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
      let inside=false;
      for(let j=0;j<4;j++){
        const a=quad[j],b=quad[(j+1)%4],scan=y+.5;
        if((a.y>scan)!==(b.y>scan)&&x+.5<a.x+(b.x-a.x)*(scan-a.y)/(b.y-a.y))inside=!inside;
      }
      if(inside)mark[y*width+x]=1;
    }
  }
}

export function traceTurningSatin(mask:Uint8Array,width:number,height:number,mmPerPixel:number,maxSpanMm=7.5) {
  const {grid,stride}=padded(mask,width,height);
  const edges=distanceToEdge(grid,stride),limit=maxSpanMm/mmPerPixel;
  let area=0,nearEdge=0;
  for(const [i,inside] of grid.entries())if(inside){area++;if(edges[i]<=limit*.5+.8)nearEdge++;}
  if(!area||nearEdge<area*.59)return;
  const centerlines=joinCenterlines(splitCenterlines(thin(grid,stride),stride),stride,mmPerPixel);
  const coverage=new Uint8Array(mask.length),columns:Row[][]=[];
  const ink=(point:NeedlePoint)=>inkAt(grid,stride,point.x,point.y);
  const atPixel=(index:number):NeedlePoint=>({x:index%stride-.5,y:Math.floor(index/stride)-.5});
  const atEdge=(point:NeedlePoint,dx:number,dy:number):number=>{
    const step=.53;
    let lo=0,hi=step;
    while(hi<=limit+step&&ink({x:point.x+dx*hi,y:point.y+dy*hi})>=.49){lo=hi;hi+=step;}
    if(hi>limit+step)return limit+step;
    for(let i=0;i<4;i++){
      const mid=(lo+hi)/2;
      if(ink({x:point.x+dx*mid,y:point.y+dy*mid})>=.49)lo=mid;else hi=mid;
    }
    return Math.max(0,lo-Math.min(.7,.65+.08/mmPerPixel));
  };
  const within=(a:NeedlePoint,b:NeedlePoint)=>[.12,.24,.37,.5,.63,.76,.88].every(t=>ink(lerp(a,b,t))>=.39);
  const extend=(path:NeedlePoint[],radius:number,free:boolean)=>{
    const a=path[0],b=path[Math.min(4,path.length-1)],d=length(a,b);
    if(d<.1)return;
    const dx=(a.x-b.x)/d,dy=(a.y-b.y)/d;
    const edge=Math.min(atEdge(a,dx,dy),free?radius*1.6+1:.32/mmPerPixel);
    if(edge>.55)path.unshift({x:a.x+dx*edge,y:a.y+dy*edge});
  };
  for(const centerline of centerlines){
    const {pixels,closed,freeStart,freeEnd}=centerline;
    const path=smoothPath(pixels.map(atPixel),closed,Math.max(1,Math.min(6,Math.round(.95/mmPerPixel))));
    const span=path.slice(1).reduce((total,p,i)=>total+length(path[i],p),0);
    const short=Math.max(2,.75/mmPerPixel);
    if(span<short||((!freeStart||!freeEnd)&&!closed&&span<Math.min(Math.max(edges[pixels[0]],edges[pixels.at(-1)!])*.72,2.1/mmPerPixel)))continue;
    if(!closed){
      extend(path,edges[pixels[0]],freeStart);
      path.reverse();extend(path,edges[pixels.at(-1)!],freeEnd);path.reverse();
    }
    const stations=evenlySpaced(path,Math.max(1.3,.32/mmPerPixel));
    const period=closed?stations.length-1:stations.length;
    let rows:Row[]=[];
    const flush=()=>{
      if(rows.length>1){columns.push(rows);markCoverage(rows,coverage,width,height);}
      rows=[];
    };
    for(const [index,current] of stations.entries()){
      const reach=Math.max(1,Math.min(3,Math.round(period/8)));
      const get=(i:number)=>stations[closed?(i%period+period)%period:Math.max(0,Math.min(period-1,i))];
      const a=get(index-reach),b=get(index+reach),span=length(a,b);
      if(span<.01||ink(current)<.52){flush();continue;}
      const nx=(a.y-b.y)/span,ny=(b.x-a.x)/span;
      let left=atEdge(current,-nx,-ny),right=atEdge(current,nx,ny);
      const radius=edges[(Math.floor(current.y)+1)*stride+Math.floor(current.x)+1]??0;
      if(left+right>limit||Math.max(left,right)>Math.max(1.7,Math.min(left,right))*2.3){
        if(radius>limit*.54){flush();continue;}
        const safe=Math.min(limit*.5,Math.max(1.65,radius*1.25));
        left=Math.min(left,safe);right=Math.min(right,safe);
      }
      if((left+right)*mmPerPixel<.32){flush();continue;}
      const row:Row=[{x:current.x-nx*left,y:current.y-ny*left},{x:current.x+nx*right,y:current.y+ny*right}];
      const last=rows.at(-1);
      if(last&&(!within(last[0],row[1])||!within(last[1],row[0])))flush();
      rows.push(row);
    }
    flush();
  }
  if(!columns.length||columns.length>48)return;
  const remaining=new Uint8Array(mask.length),wide=new Uint8Array(mask.length);
  let gaps=0;
  const borderAllowance=Math.max(1,Math.min(4,Math.ceil(.42/mmPerPixel)));
  const joinAllowance=Math.max(1,Math.round(.17/mmPerPixel));
  for(let i=0;i<mask.length;i++)if(mask[i]&&!coverage[i]){
    const x=i%width,y=Math.floor(i/width);
    const distanceToBorder=edges[(y+1)*stride+x+1];
    const reach=distanceToBorder>borderAllowance+1?joinAllowance:borderAllowance;
    let covered=false;
    for(let dy=-reach;dy<=reach&&!covered;dy++)for(let dx=-reach;dx<=reach;dx++){
      if(Math.abs(dx)+Math.abs(dy)>reach)continue;
      if(x+dx>=0&&x+dx<width&&y+dy>=0&&y+dy<height&&coverage[(y+dy)*width+x+dx]){covered=true;break;}
    }
    if(!covered){remaining[i]=1;gaps++;}
    if(distanceToBorder>(limit*.5+1))wide[i]=1;
  }
  if(gaps>area*.43)return;
  return {columns,remaining,wide};
}
