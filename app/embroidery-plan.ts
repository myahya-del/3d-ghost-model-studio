export type NeedlePoint = { x: number; y: number };
export const STITCH_MODES = ['running','bean','satin','raised','puff','fill','applique','machine'] as const;
export type StitchMode = typeof STITCH_MODES[number];
export const isSatin = (mode:StitchMode):mode is 'satin'|'raised'|'puff' => mode === 'satin' || mode === 'raised' || mode === 'puff';
export type SatinLayout = 'centerline' | 'rails' | 'shape' | 'turning';
export type UnderlayStyle = 'center' | 'edge' | 'zigzag' | 'combined' | 'adaptive';
export type PauseReason = 'foam' | 'applique' | 'applique-trim' | 'machine';
export type MachineMove = {kind:'stitch'|'jump';point:NeedlePoint} | {kind:'trim'} | {kind:'pause';reason:PauseReason};
export type EmbroiderySide = 'front' | 'back' | 'left' | 'right';
export const EMBROIDERY_SIDES: EmbroiderySide[] = ['front', 'back', 'left', 'right'];
export const MAX_STITCHES = 150_000;
export const THREAD_COLORS = ['#ede1c5','#c98c45','#d34f56','#8bc5e6','#439b77','#241f28','#b186ca','#ffffff'];
export const HOOPS = [[50,50],[100,100],[110,110],[126,110],[130,180],[140,200],[160,260],[200,200],[200,300]] as const;
export const EMBROIDERY_FABRICS = {standard:'General embroidery',fleece:'460 GSM hoodie fleece',jersey:'T-shirt jersey',twill:'Stable twill'} as const;
export type EmbroideryFabric = keyof typeof EMBROIDERY_FABRICS;
type SatinMode = 'satin'|'raised'|'puff';

export type StitchObject = {
  id:string;name:string;mode:StitchMode;color:string;paths:NeedlePoint[][];
  length:number;spacing:number;width:number;angle:number;underlay:boolean;compensation:number;
  satinLayout?:SatinLayout;underlayStyle?:UnderlayStyle;underlayLength?:number;maxSpan?:number;layers?:number;loft?:number;
  satinOutline?:NeedlePoint[][];satinGaps?:NeedlePoint[][];
  satinAngles?:number[];
  digitized?:{group?:string;requestedSatin?:SatinMode;wideAreas?:NeedlePoint[][]};
  tieOff?:boolean;reverse?:boolean;machine?:MachineMove[];machineStart?:NeedlePoint;
};
export type EmbroideryPlacement = { position:string; side:EmbroiderySide; x:number; y:number; rotation:number };
export type EmbroideryReference = {url:string;name:string;width:number;height:number;x:number;y:number;opacity:number;visible:boolean};
export type EmbroideryHoop = {width:number;height:number};
export type EmbroideryProject = {
  schema:'threadlab-embroidery-1';id:string;name:string;objects:StitchObject[];hoop:EmbroideryHoop;
  trimJumps:boolean;placement:EmbroideryPlacement;
  reference?:EmbroideryReference;
  jefHoop?:{code:number;width:number;height:number};
};
export type NeedleCommand = Exclude<MachineMove,{kind:'stitch'|'jump'}> | {kind:'jump';point:NeedlePoint} |
  {kind:'stitch';point:NeedlePoint;relief:number;purpose?:'anchor'|'lock'|'cap'} | {kind:'thread';color:string};
export type NeedleBounds = { left:number;top:number;right:number;bottom:number;width:number;height:number };
export type WideSatinArea = {name:string;outline:NeedlePoint[][];fill:boolean};
export type StitchPlan = {
  commands:NeedleCommand[];bounds:NeedleBounds;stitches:number;jumps:number;trims:number;
  threads:{color:string;stitches:number}[];fitsHoop:boolean;
  pauses: {at:number;reason:PauseReason}[];threadMm:number;longestMm:number;maxRelief:number;warnings:string[];
  wideSatin:WideSatinArea[];
};
export const HOOP_POSITIONS: Record<string, EmbroideryPlacement> = {
  'Center chest':{position:'Center chest',side:'front',x:0,y:23,rotation:0},
  'Wearer’s left chest':{position:'Wearer’s left chest',side:'front',x:85,y:30,rotation:0},
  'Wearer’s right chest':{position:'Wearer’s right chest',side:'front',x:-85,y:30,rotation:0},
  'Upper back':{position:'Upper back',side:'back',x:0,y:34,rotation:0},
  'Left sleeve':{position:'Left sleeve',side:'left',x:0,y:0,rotation:0},
  'Right sleeve':{position:'Right sleeve',side:'right',x:0,y:0,rotation:0},
};

export const newEmbroidery = ():EmbroideryProject => ({
  schema:'threadlab-embroidery-1',id:crypto.randomUUID(),name:'Garment embroidery',objects:[],hoop:{width:100,height:100},
  trimJumps:true,placement:{...HOOP_POSITIONS['Center chest']},
});

export function stitchDefaults(mode:StitchMode) {
  return {length:2.8,spacing:mode==='puff'?.22:mode==='raised'?.30:isSatin(mode)?.40:.46,
    width:3.2,angle:mode==='fill'?24:0,underlay:mode==='fill'||mode==='satin',
    compensation:mode==='puff'?.22:0} satisfies Pick<StitchObject,'length'|'spacing'|'width'|'angle'|'underlay'|'compensation'>;
}

export function embroideryFabricSettings(mode:StitchMode,fabric:EmbroideryFabric,turning:boolean) {
  const settings=stitchDefaults(mode),fleece=fabric==='fleece',jersey=fabric==='jersey',twill=fabric==='twill',puff=mode==='puff';
  if(mode==='running'||mode==='bean'||mode==='machine')return {...settings,underlayLength:undefined,underlayStyle:undefined};
  const satin=isSatin(mode);
  const spacing=puff?.22:turning?(fleece?.23:jersey?.225:.22):satin?(mode==='raised'?.30:fleece?.44:.40):fleece?.49:jersey?.45:twill?.47:.46;
  const underlayStyle:UnderlayStyle=satin?(fleece&&!puff?'adaptive':'center'):(fleece?'combined':'zigzag');
  return {...settings,spacing,underlay:!puff,underlayStyle,underlayLength:fleece?2.7:twill?2.6:2.4,
    compensation:satin?(puff?.22:fleece?.18:jersey?.13:twill?.06:.08):0};
}

export function makeStitchObject(mode:StitchMode,name:string,paths:NeedlePoint[][],color=THREAD_COLORS[0]):StitchObject {
  return {id:crypto.randomUUID(),mode,name,paths,color,...stitchDefaults(mode)};
}

const rgb = /^#[a-f\d]{6}$/i;
const numberIn = (value:number,min:number,max:number) => Number.isFinite(value)&&value>=min&&value<=max;
const validPoint = (p:NeedlePoint) => p&&numberIn(p.x,-600,600)&&numberIn(p.y,-600,600);
export const distance = (a:NeedlePoint,b:NeedlePoint) => Math.hypot(a.x-b.x,a.y-b.y);
const pointAlong = (a:NeedlePoint,b:NeedlePoint,t:number):NeedlePoint => ({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});

export function parseEmbroidery(input:unknown):EmbroideryProject {
  const d=input as EmbroideryProject;
  if(!d||d.schema!=='threadlab-embroidery-1'||typeof d.id!=='string'||d.id.length>100||typeof d.name!=='string'||d.name.length>100||
    !Array.isArray(d.objects)||d.objects.length>80||!d.hoop||!numberIn(d.hoop.width,25,450)||!numberIn(d.hoop.height,25,450)||
    typeof d.trimJumps!=='boolean')throw Error('Unsupported embroidery design.');
  const p=d.placement;
  if(!p||typeof p.position!=='string'||p.position.length>64||!EMBROIDERY_SIDES.includes(p.side)||
    !numberIn(p.x,-320,320)||!numberIn(p.y,-440,440)||!numberIn(p.rotation,-180,180))throw Error('Invalid garment placement.');
  const ref=d.reference;
  if(ref!==undefined&&(!ref||typeof ref.name!=='string'||ref.name.length>100||typeof ref.url!=='string'||ref.url.length>6_000_000||
    !/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(ref.url)||!numberIn(ref.width,.1,600)||!numberIn(ref.height,.1,600)||
    !numberIn(ref.x,-440,440)||!numberIn(ref.y,-440,440)||!numberIn(ref.opacity,0,1)||typeof ref.visible!=='boolean'))throw Error('Invalid tracing reference.');
  if(d.jefHoop!==undefined&&(!d.jefHoop||!Number.isInteger(d.jefHoop.code)||!numberIn(d.jefHoop.code,0,255)||
    !numberIn(d.jefHoop.width,25,450)||!numberIn(d.jefHoop.height,25,450)))throw Error('Invalid JEF hoop.');
  const ids=new Set<string>();
  let total=0;
  for(const item of d.objects){
    if(!item||typeof item.id!=='string'||ids.has(item.id)||typeof item.name!=='string'||item.name.length>100||
      !STITCH_MODES.includes(item.mode)||typeof item.color!=='string'||!rgb.test(item.color)||!Array.isArray(item.paths)||
      (!item.paths.length&&item.machine===undefined)||!numberIn(item.length,1,7)||!numberIn(item.spacing,.18,2.5)||!numberIn(item.width,.4,11)||
      !numberIn(item.angle,-180,180)||!numberIn(item.compensation,0,.5)||typeof item.underlay!=='boolean')throw Error('Invalid stitch object.');
    if((item.satinLayout!==undefined&&!['centerline','rails','shape','turning'].includes(item.satinLayout))||
      (item.underlayStyle!==undefined&&!['center','edge','zigzag','combined','adaptive'].includes(item.underlayStyle))||
      (item.underlayLength!==undefined&&!numberIn(item.underlayLength,1,5))||
      (item.maxSpan!==undefined&&!numberIn(item.maxSpan,3,11.8))||
      (item.layers!==undefined&&(!Number.isInteger(item.layers)||!numberIn(item.layers,2,4)))||
      (item.loft!==undefined&&!numberIn(item.loft,.15,4))||
      (item.tieOff!==undefined&&typeof item.tieOff!=='boolean')||
      (item.reverse!==undefined&&typeof item.reverse!=='boolean'))throw Error('Invalid stitch settings.');
    if(item.machine!==undefined){
      if(item.mode!=='machine'||!Array.isArray(item.machine)||!item.machine.length||!item.machine.some(move=>move?.kind==='stitch')||
        !validPoint(item.machineStart!)||item.machine.some(move=>!move||!(move.kind==='trim'||
          (move.kind==='pause'&&['foam','applique','applique-trim','machine'].includes(move.reason))||
          ((move.kind==='stitch'||move.kind==='jump')&&validPoint(move.point)))))throw Error('Invalid machine sequence.');
      total+=item.machine.length;
    }
    if(isSatin(item.mode)&&item.satinLayout==='rails'&&item.paths.length!==2)throw Error('Draw two rails for the satin column.');
    if(item.satinLayout==='turning'&&(!isSatin(item.mode)||item.paths.length%2!==0||
      item.paths.some((path,index)=>!Array.isArray(path)||path.length!==item.paths[index^1]?.length)))throw Error('Invalid turning satin rails.');
    if(item.satinAngles!==undefined&&(item.satinLayout!=='turning'||!Array.isArray(item.satinAngles)||
      item.satinAngles.length!==item.paths.length/2||item.satinAngles.some(angle=>!numberIn(angle,-35,35))))throw Error('Invalid satin directions.');
    const traced=item.digitized;
    if(traced!==undefined&&(!traced||typeof traced!=='object'||Array.isArray(traced)||
      (traced.group!==undefined&&(typeof traced.group!=='string'||traced.group.length>100))||
      (traced.requestedSatin!==undefined&&!isSatin(traced.requestedSatin))))throw Error('Invalid auto-digitizing settings.');
    for(const contours of [item.satinOutline,item.satinGaps,traced?.wideAreas])if(contours!==undefined){
      if(!Array.isArray(contours)||contours.some(ring=>!Array.isArray(ring)||ring.length<3||ring.some(point=>!validPoint(point)))){
        throw Error('Invalid turning satin outline.');
      }
      for(const path of contours)total+=path.length;
    }
    ids.add(item.id);
    for(const path of item.paths){
      if(!Array.isArray(path)||path.length<(item.mode==='fill'||item.mode==='applique'||item.satinLayout==='shape'?3:2)||
        path.some(q=>!validPoint(q)))throw Error('Invalid embroidery path.');
      total+=path.length;
    }
    if(total>MAX_STITCHES*2)throw Error('The embroidery design exceeds the point limit.');
  }
  return d;
}

export function needleBounds(points:Iterable<NeedlePoint>):NeedleBounds {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const {x,y} of points){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  if(!Number.isFinite(left))left=top=right=bottom=0;
  return {left,top,right,bottom,width:right-left,height:bottom-top};
}

function subdivide(points:NeedlePoint[],maxLength:number) {
  const result=[points[0]];
  for(let i=1;i<points.length;i++){
    const size=distance(points[i-1],points[i]);
    if(size<.04)continue;
    const n=Math.ceil(size/maxLength);
    if(result.length+n>MAX_STITCHES)throw Error('Reduce the design size or stitch density.');
    for(let j=1;j<=n;j++)result.push(pointAlong(points[i-1],points[i],j/n));
  }
  return result;
}

type SatinRow = [NeedlePoint,NeedlePoint];

function acrossCenterline(points:NeedlePoint[],spacing:number,width:number):SatinRow[] {
  const center=subdivide(points,spacing);
  const closed=points.length>3&&distance(points[0],points[points.length-1])<.05;
  return center.map((p,i)=>{
    const previous=center[i===0&&closed?center.length-2:Math.max(0,i-1)];
    const next=center[i===center.length-1&&closed?1:Math.min(center.length-1,i+1)];
    const scale=width/(2*(distance(previous,next)||1));
    const x=-(next.y-previous.y)*scale,y=(next.x-previous.x)*scale;
    return [{x:p.x-x,y:p.y-y},{x:p.x+x,y:p.y+y}];
  });
}

function measurePath(points:NeedlePoint[]) {
  const lengths=[0];
  for(let i=1;i<points.length;i++)lengths.push(lengths[i-1]+distance(points[i-1],points[i]));
  const length=lengths[lengths.length-1];
  let section=1;
  return {length, at:(fraction:number)=>{
    const target=length*fraction;
    while(section<lengths.length-1&&lengths[section]<target)section++;
    return pointAlong(points[section-1],points[section],(target-lengths[section-1])/Math.max(.00001,lengths[section]-lengths[section-1]));
  }};
}

function runUnderlay(points:NeedlePoint[],stitchLength:number) {
  const path=measurePath(points);
  const count=Math.ceil(path.length/stitchLength);
  if(count<1)return points.slice(0,1);
  if(count>MAX_STITCHES)throw Error('Reduce the underlay length or design size.');
  const result=[points[0]];
  const add=(from:number,to:number,a:NeedlePoint,b:NeedlePoint,half:NeedlePoint)=>{
    // Keep enough corner detail to follow the column on a turn.
    const x=b.x-a.x,y=b.y-a.y,span=x*x+y*y;
    const projection=span?Math.max(0,Math.min(1,((half.x-a.x)*x+(half.y-a.y)*y)/span)):0;
    if((to-from)*path.length>1.3&&distance(half,pointAlong(a,b,projection))>.13){
      // Two shorter stitches follow this bend without retaining the dense satin guides.
      result.push(half);
    }
    result.push(b);
  };
  for(let i=1;i<=count;i++){
    const from=(i-1)/count,to=i/count,half=path.at((from+to)/2);
    const end=path.at(to);
    add(from,to,result.at(-1)!,end,half);
  }
  return result;
}

function expandRow(a:NeedlePoint,b:NeedlePoint,compensation:number):SatinRow {
  const shift=compensation/Math.max(.01,distance(a,b));
  return [pointAlong(a,b,-shift),pointAlong(a,b,1+shift)];
}

function acrossRails(paths:NeedlePoint[][],spacing:number,compensation:number):SatinRow[] {
  const [left,rawRight]=paths;
  const paired=distance(left[0],rawRight[0])+distance(left.at(-1)!,rawRight.at(-1)!)<=
    distance(left[0],rawRight.at(-1)!)+distance(left.at(-1)!,rawRight[0]);
  const a=measurePath(left),b=measurePath(paired?rawRight:[...rawRight].reverse());
  const count=Math.max(1,Math.ceil(Math.max(a.length,b.length)/spacing));
  if(count>MAX_STITCHES)throw Error('Reduce the satin column length or density.');
  return Array.from({length:count+1},(_,i)=>expandRow(a.at(i/count),b.at(i/count),compensation));
}

const closedColumn=(rows:SatinRow[])=>rows.length>3&&distance(rows[0][0],rows.at(-1)![0])<.07&&distance(rows[0][1],rows.at(-1)![1])<.07;

export function turningSatinColumn(object:StitchObject,columnIndex:number):SatinRow[] {
  const left=object.paths[columnIndex*2],right=object.paths[columnIndex*2+1];
  const marks=[0];
  for(let i=1;i<left.length;i++)marks.push(marks[i-1]+Math.max(distance(left[i-1],left[i]),distance(right[i-1],right[i])));
  const span=marks.at(-1)!,count=Math.max(1,Math.ceil(span/object.spacing));
  if(count>MAX_STITCHES)throw Error('Reduce the satin column length or density.');
  let segment=1;
  const rows=Array.from({length:count+1},(_,i):SatinRow=>{
    const at=span*i/count;
    while(segment<marks.length-1&&marks[segment]<at)segment++;
    const t=(at-marks[segment-1])/Math.max(.00001,marks[segment]-marks[segment-1]);
    return [pointAlong(left[segment-1],left[segment],t),pointAlong(right[segment-1],right[segment],t)];
  });
  const angle=object.satinAngles?.[columnIndex]??0,closed=closedColumn(rows);
  const along=(index:number,rail:0|1)=>{
    const at=closed?(index%count+count)%count:Math.max(0,Math.min(count,index));
    const before=Math.floor(at);
    return pointAlong(rows[before][rail],rows[Math.min(count,before+1)][rail],at-before);
  };
  return rows.map(([leftPoint,rightPoint],i)=>{
    if(!angle||span<.1)return expandRow(leftPoint,rightPoint,object.compensation);
    const offset=Math.tan(angle*Math.PI/180)*distance(leftPoint,rightPoint)*.5/(span/count);
    const shift=Math.sign(offset)*Math.min(Math.abs(offset),closed?count/4:Math.min(i,count-i));
    const a=along(i-shift,0),b=along(i+shift,1);
    const inside=!object.satinOutline||connectWithin(object.satinOutline,a,b);
    return inside?expandRow(a,b,object.compensation):expandRow(leftPoint,rightPoint,object.compensation);
  });
}

function scanline(contours:NeedlePoint[][],y:number) {
  const xs:number[]=[];
  for(const ring of contours)for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length];
    if((a.y>y)===(b.y>y))continue;
    xs.push(a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y));
  }
  xs.sort((a,b)=>a-b);
  return xs;
}

function connectWithin(contours:NeedlePoint[][],a:NeedlePoint,b:NeedlePoint) {
  for(const t of [.2,.4,.6,.8]){
    const p=pointAlong(a,b,t),xs=scanline(contours,p.y);
    let crosses=0;
    for(const x of xs)if(x>p.x)crosses++;
    if(crosses%2===0)return false;
  }
  return true;
}

type TravelRoute = (start:NeedlePoint,end:NeedlePoint)=>NeedlePoint[]|undefined;

function satinTravel(contours:NeedlePoint[][],compensation:number):TravelRoute {
  const bounds=needleBounds(contours.flat()),cell=Math.max(.18,Math.max(bounds.width,bounds.height)/360);
  const width=Math.ceil(bounds.width/cell)+2,height=Math.ceil(bounds.height/cell)+2;
  const at=(index:number)=>({x:bounds.left+(index%width-.5)*cell,y:bounds.top+(Math.floor(index/width)-.5)*cell});
  let field:Uint8Array|undefined;
  const interior=(a:NeedlePoint,b:NeedlePoint,allowance=0)=>{
    const reach=distance(a,b),count=Math.max(2,Math.ceil(reach/.16));
    for(let i=1;i<count;i++){
      const p=pointAlong(a,b,i/count),xs=scanline(contours,p.y);
      if(reach*Math.min(i,count-i)/count>allowance&&!xs.some((x,index)=>index%2===0&&p.x>x&&p.x<xs[index+1]))return false;
    }
    return true;
  };
  const prepare=()=>{
    const grid=new Uint8Array(width*height);
    for(let y=1;y<height-1;y++){
      const crossings=scanline(contours,at(y*width).y);
      for(let i=0;i+1<crossings.length;i+=2){
        for(let col=Math.max(1,Math.ceil((crossings[i]-bounds.left)/cell+.5));col<width-1&&at(col).x<crossings[i+1];col++)grid[y*width+col]=1;
      }
    }
    return grid;
  };
  return (start:NeedlePoint,end:NeedlePoint):NeedlePoint[]|undefined=>{
    const gap=distance(start,end);
    if(gap>56)return;
    const edgeAllowance=Math.min(.4,compensation+.12);
    if(gap<=20&&interior(start,end,gap>edgeAllowance*3?edgeAllowance:0))return [start,end];
    field??=prepare();
    const grid=field;
    const closest=(point:NeedlePoint)=>{
      const x=Math.round((point.x-bounds.left)/cell+.5),y=Math.round((point.y-bounds.top)/cell+.5);
      let chosen=-1,best=2.5*cell;
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
        const col=x+dx,row=y+dy,index=row*width+col;
        if(col<1||row<1||col>=width-1||row>=height-1||!grid[index])continue;
        const center=at(index),reach=distance(point,center);
        if(reach<best&&interior(point,center,edgeAllowance)){best=reach;chosen=index;}
      }
      return chosen;
    };
    const first=closest(start),last=closest(end);
    if(first<0||last<0)return;
    const visited=new Int32Array(grid.length);visited.fill(-1);visited[first]=first;
    const queue=[first],steps=new Uint16Array(grid.length);
    const allowance=Math.ceil(Math.min(62,gap*2.35+6)/cell);
    for(let head=0;head<queue.length&&visited[last]<0;head++){
      const here=queue[head];
      if(steps[here]>=allowance)continue;
      const neighbors=[here-1,here+1,here-width,here+width];
      for(const across of [-1,1])for(const down of [-width,width]){
        const neighbor=here+across+down;
        if(grid[neighbor]&&(grid[here+across]||grid[here+down]||interior(at(here),at(neighbor))))neighbors.push(neighbor);
      }
      for(const neighbor of neighbors){
        if(!grid[neighbor]||visited[neighbor]>=0)continue;
        visited[neighbor]=here;steps[neighbor]=steps[here]+1;queue.push(neighbor);
      }
    }
    if(visited[last]<0)return;
    const route=[end];
    for(let i=last;;i=visited[i]){route.push(at(i));if(i===first)break;}
    route.push(start);route.reverse();
    const path=[start];
    for(let i=0;i<route.length-1;){
      let next=Math.min(route.length-1,i+20);
      while(next>i+1&&!interior(route[i],route[next],i===0||next===route.length-1?edgeAllowance:0))next--;
      path.push(route[next]);i=next;
    }
    return path;
  };
}

function acrossShape(paths:NeedlePoint[][],angle:number,spacing:number,compensation:number):SatinRow[][] {
  const radians=angle*Math.PI/180,c=Math.cos(radians),s=Math.sin(radians);
  const contours=paths.map(path=>path.map(({x,y})=>({x:x*c+y*s,y:y*c-x*s})));
  const {top,height}=needleBounds(contours.flat());
  const rows=Math.max(1,Math.ceil(height/spacing));
  const blocks:SatinRow[][]=[];
  let previous:SatinRow[][]=[];
  let count=0;
  for(let i=0;i<rows;i++){
    const y=top+(i+.5)*height/rows,xs=scanline(contours,y);
    const current:SatinRow[][]=[];
    for(let j=0;j+1<xs.length;j+=2){
      if(xs[j+1]-xs[j]<.24)continue;
      const a={x:xs[j]+.05,y},b={x:xs[j+1]-.05,y};
      const chain=previous.find(block=>{
        const [left,right]=block.at(-1)!;
        return !current.includes(block)&&Math.min(right.x,b.x)>Math.max(left.x,a.x)&&
          connectWithin(contours,left,b)&&connectWithin(contours,right,a);
      });
      const row:SatinRow=[a,b];
      if(chain){chain.push(row);current.push(chain);}
      else{const next=[row];blocks.push(next);current.push(next);}
      if(++count>MAX_STITCHES)throw Error('Reduce the design size or stitch density.');
    }
    previous=current;
  }
  const inverse=({x,y}:NeedlePoint)=>({x:x*c-y*s,y:x*s+y*c});
  return blocks.map(column=>column.map(([a,b])=>expandRow(inverse(a),inverse(b),compensation)));
}

function hatch(paths:NeedlePoint[][],angle:number,spacing:number,step:number) {
  const radians=angle*Math.PI/180, c=Math.cos(radians),s=Math.sin(radians);
  const contours=paths.map(path=>path.map(({x,y})=>({x:x*c+y*s,y:y*c-x*s})));
  const bounds=needleBounds(contours.flat()),strokes:NeedlePoint[][]=[];
  let last:NeedlePoint[]|undefined,pointCount=0;
  const rows=Math.max(1,Math.ceil(bounds.height/spacing));
  for(let row=0;row<rows;row++){
    const y=bounds.top+(row+.5)*bounds.height/rows,xs=scanline(contours,y);
    const spans:NeedlePoint[][]=[];
    for(let j=0;j+1<xs.length;j+=2){
      const width=xs[j+1]-xs[j];
      if(width<.16)continue;
      const inset=Math.min(.12,width*.18);
      const a={x:xs[j]+inset,y},b={x:xs[j+1]-inset,y};
      const run=subdivide(row%2?[b,a]:[a,b],step);
      pointCount+=run.length;
      if(pointCount>MAX_STITCHES)throw Error('Reduce the design size or stitch density.');
      spans.push(run);
    }
    if(row%2)spans.reverse();
    for(const run of spans){
      const end=last?.at(-1);
      if(last&&end&&distance(end,run[0])<=step&&connectWithin(contours,end,run[0]))last.push(...run);
      else {last=run;strokes.push(run);}
    }
  }
  return strokes.map(path=>path.map(({x,y})=>({x:x*c-y*s,y:x*s+y*c})));
}

const closePath = (path:NeedlePoint[]) => distance(path[0],path.at(-1)!)<.01 ? path : [...path,path[0]];
const midpoint = ([a,b]:SatinRow) => pointAlong(a,b,.5);
const asPath = (points:NeedlePoint[],relief:number,purpose?:'cap',joined=false) => ({points,relief,purpose,joined});
type SewingPass = ReturnType<typeof asPath> | {pause:PauseReason};
type FoamStage = 'base'|'cover';

function runningPaths(paths:NeedlePoint[][],length:number,bean=false):SewingPass[] {
  return paths.map(path=>{
    const points=subdivide(path,length);
    return asPath(bean?points.flatMap((p,i)=>i?[p,points[i-1],p]:[p]):points,bean?.38:.26);
  });
}

function splitSatin(points:NeedlePoint[],max:number) {
  const stitches=points.slice(0,1);
  for(let index=1;index<points.length;index++){
    const a=points[index-1],b=points[index],span=distance(a,b);
    const count=span<=max?1:Math.ceil(span*1.1/max);
    for(let part=1;part<count;part++)stitches.push(pointAlong(a,b,(part+(index%2?.10:-.10))/count));
    stitches.push(b);
  }
  return stitches;
}

function satinEndCap(column:SatinRow[],end:boolean,spacing:number) {
  const last=column.length-1;
  const terminal=column[end?last:0],inside=column[end?Math.max(0,last-4):Math.min(4,last)];
  const count=Math.max(2,Math.ceil(distance(...terminal)/Math.min(.32,spacing*1.55)));
  return Array.from({length:count+1},(_,i)=>{
    const row=i%2?inside:terminal;
    return pointAlong(row[0],row[1],i/count);
  });
}

function nearestColumnEntry(rows:SatinRow[],at:NeedlePoint) {
  const last=rows.length-1,closed=closedColumn(rows);
  let first=0,best=distance(at,midpoint(rows[0]));
  for(let i=closed?1:last;i<=last;i++){
    const gap=distance(at,midpoint(rows[i]));
    if(gap<best){first=i;best=gap;}
  }
  return {first,best,closed};
}

function satinPaths(object:StitchObject,warnings:string[],wideSatin:WideSatinArea[],origin:NeedlePoint,route?:TravelRoute,foamStage?:FoamStage):SewingPass[] {
  const {spacing,paths,compensation,mode}=object;
  const layout=object.satinLayout??'centerline';
  const columns=layout==='turning'?Array.from({length:paths.length/2},(_,i)=>turningSatinColumn(object,i)):layout==='rails'?
    [acrossRails(paths,spacing,compensation)]:layout==='shape'?acrossShape(paths,object.angle,spacing,compensation):
      paths.map(path=>acrossCenterline(path,spacing,object.width+2*compensation));
  const turning=layout==='turning',interleave=turning&&mode!=='puff';
  const finish=mode==='puff'?(object.loft??2.5):mode==='raised'?(object.loft??1.15):.34;
  const span=object.maxSpan??7.8;
  const result:SewingPass[]=[];
  const items=columns.map((rows,index)=>({rows,index,patches:[] as NeedlePoint[][]}));
  const underlayLength=object.underlayLength??2.6;
  let at=origin;
  const append=(points:NeedlePoint[],relief:number,canReverse=false,purpose?:'cap',joined=false)=>{
    if(points.length<2)return;
    const path=canReverse&&distance(at,points.at(-1)!)<distance(at,points[0])?points.slice().reverse():points;
    result.push(asPath(path,relief,purpose,joined));at=path.at(-1)!;
  };
  const patchesToSew=foamStage!=='cover'&&object.satinGaps?.length?hatch(object.satinGaps,object.angle,Math.max(.29,Math.min(.4,spacing*1.3)),2.5):[];
  for(const patch of patchesToSew){
    if(patch.length<2)continue;
    if(!interleave){append(patch,.28);continue;}
    const center=patch[Math.floor(patch.length/2)];
    let nearest=items[0],best=Infinity;
    for(const item of items)for(let i=0;i<item.rows.length;i+=3){
      const gap=distance(center,midpoint(item.rows[i]));
      if(gap<best){best=gap;nearest=item;}
    }
    nearest?.patches.push(patch);
  }
  const widthLimit=mode==='puff'?7.5:mode==='raised'?7:Infinity;
  const wideColumns=columns.filter(column=>column.some(row=>distance(...row)>widthLimit+.025));
  if(wideColumns.length&&foamStage!=='base'){
    wideSatin.push({name:object.name,fill:false,outline:wideColumns.map(column=>[
      ...column.map(row=>row[0]),...column.slice().reverse().map(row=>row[1]),
    ])});
    warnings.push(object.name+(mode==='puff'?': foam columns above 7.5 mm may expose foam. Narrow the column or choose flat satin.':
      ': split wide padded satin into narrower columns for a firmer finish.'));
  }
  const support=(column:SatinRow[])=>{
    if(!object.underlay||column.length<2)return;
    const width=column.reduce((sum,row)=>sum+distance(...row),0)/column.length;
    const style=object.underlayStyle==='adaptive'?(width>=3.5?'combined':'center'):object.underlayStyle??'center';
    if(style==='edge'||style==='combined'){
      const edge=[...column.map(row=>pointAlong(...row,.15)),...column.slice().reverse().map(row=>pointAlong(...row,.85))];
      append(runUnderlay(closePath(edge),underlayLength),.15,interleave);
    }
    if(style==='zigzag'||style==='combined'){
      const skip=Math.max(2,Math.floor(1.5/spacing));
      const zig=column.filter((_,i)=>i%skip===0||i===column.length-1).map((row,i)=>pointAlong(...row,i%2?.76:.24));
      append(splitSatin(zig,span),.16,interleave);
    }
    if(style==='center'||style==='combined')append(runUnderlay(column.map(midpoint),underlayLength),.13,interleave);
  };
  if(!interleave&&foamStage!=='cover')for(const column of columns)support(column);
  if(foamStage==='base')return result;
  if(mode==='puff'&&columns.length&&!foamStage)result.push({pause:'foam'});
  while(items.length){
    let next=0,entry=0,closed=false;
    if(turning&&!object.reverse){
      const choices=items.flatMap((item,index)=>{
        const candidate=nearestColumnEntry(item.rows,at);
        const first={index,entry:candidate.first,closed:candidate.closed,reach:candidate.best};
        const other=candidate.first?0:item.rows.length-1;
        return candidate.closed?[first]:[first,{index,entry:other,closed:false,reach:distance(at,midpoint(item.rows[other]))}];
      }).sort((a,b)=>a.reach-b.reach);
      let best=Infinity;
      for(const candidate of choices.slice(0,result.length&&route?6:1)){
        const point=midpoint(items[candidate.index].rows[candidate.entry]);
        const join=result.length?route?.(at,point):undefined;
        const cost=join?join.slice(1).reduce((sum,end,i)=>sum+distance(join[i],end),0)*.43:candidate.reach+4;
        if(cost<best){best=cost;next=candidate.index;entry=candidate.entry;closed=candidate.closed;}
      }
    }
    const [{rows:base,index,patches}]=items.splice(next,1);
    const column=entry?(closed?[...base.slice(entry,-1),...base.slice(0,entry+1)]:base.slice().reverse()):base;
    if(interleave){
      support(column);
      for(const patch of patches)append(patch,.28,true);
    }
    const isClosed=layout==='centerline'?distance(paths[index][0],paths[index].at(-1)!)<.05:turning&&closedColumn(column);
    if(mode==='puff'){
      const rows=object.reverse?column.slice().reverse():column,cap=!isClosed&&rows.length>=2;
      if(cap)append(satinEndCap(rows,false,spacing),finish*.87,true,'cap');
      const firstSide=distance(at,rows[0][1])<distance(at,rows[0][0])?1:0;
      const zig=rows.map((row,i)=>row[(i+firstSide)%2]);
      if(zig.length===1)zig.push(rows[0][1-firstSide]);
      append(splitSatin(zig,span),finish,false,undefined,cap);
      if(cap)append(satinEndCap(rows,true,spacing),finish*.87,true,'cap',true);
      continue;
    }
    const layers=mode==='raised'?object.layers??3:1;
    for(let layer=0;layer<layers;layer++){
      const final=layer===layers-1;
      const skip=final?1:2;
      let rows=column.filter((_,i)=>i%skip===0||i===column.length-1);
      const reverse=interleave&&!object.reverse?distance(at,midpoint(rows.at(-1)!))<distance(at,midpoint(rows[0])):
        Boolean(object.reverse)!==Boolean(layer%2);
      if(reverse)rows=rows.slice().reverse();
      const inset=final?0:.08+(layers-layer-2)*.055;
      const zig=rows.map((row,i)=>{
        const side=i%2 as 0|1,width=distance(...row);
        const crowded=interleave&&final&&i>=2&&i%4>=2&&width>1.35&&distance(row[side],rows[i-2][side])<spacing*1.05;
        const margin=crowded?Math.min(.18,.38/width):inset;
        return pointAlong(...row,side?1-margin:margin);
      });
      if(zig.length===1)zig.push(pointAlong(...rows[0],1-inset));
      append(splitSatin(zig,span),final?finish:finish*(layer+1)/layers);
    }
  }
  return result;
}

function stitchPaths(object:StitchObject,warnings:string[],wideSatin:WideSatinArea[],origin:NeedlePoint,route?:TravelRoute,foamStage?:FoamStage):SewingPass[] {
  const {mode,paths,length,spacing,angle,underlay}=object;
  if(mode==='machine')return paths.map(path=>asPath(path,object.loft??.34));
  if(mode==='running'||mode==='bean')return runningPaths(object.reverse?paths.map(path=>path.slice().reverse()):paths,length,mode==='bean');
  if(isSatin(mode))return satinPaths(object,warnings,wideSatin,origin,route,foamStage);
  if(mode==='applique'){
    const rings=paths.map(closePath);
    return [...runningPaths(rings,length),{pause:'applique'},...runningPaths(rings,Math.min(length,1.8)),{pause:'applique-trim'},
      ...satinPaths({...object,mode:'satin',satinLayout:'centerline',paths:rings},warnings,wideSatin,origin)];
  }
  const style=object.underlayStyle??'zigzag';
  const top=hatch(paths,angle,spacing,length);
  if(object.reverse)top.reverse().forEach((path)=>path.reverse());
  return [
    ...(underlay&&style!=='edge'?hatch(paths,angle+90,Math.max(1.8,spacing*3.5),Math.min(4.5,length*1.2)).map(path=>asPath(path,.12)):[]),
    ...(underlay&&(style==='edge'||style==='combined')?paths.map(path=>asPath(runUnderlay(closePath(path),object.underlayLength??2.6),.13)):[]),
    ...top.map(path=>asPath(path,.29)),
  ];
}

function digitizedEntryDistance(object:StitchObject,at:NeedlePoint) {
  let closest=Infinity;
  if(object.satinLayout==='turning'){
    for(let i=0;i<object.paths.length;i+=2){
      const left=object.paths[i],right=object.paths[i+1],last=left.length-1;
      const closed=distance(left[0],left[last])<.07&&distance(right[0],right[last])<.07;
      for(let j=0;j<=last;j+=closed?1:last)closest=Math.min(closest,distance(at,pointAlong(left[j],right[j],.5)));
    }
    return closest;
  }
  for(const path of object.paths)for(const point of path)closest=Math.min(closest,distance(at,point));
  return closest;
}

export function planEmbroidery(project:Pick<EmbroideryProject,'objects'|'hoop'|'trimJumps'>):StitchPlan {
  const commands:NeedleCommand[]=[],threads:StitchPlan['threads']=[];
  const pauses:StitchPlan['pauses']=[],warnings:string[]=[];
  const wideSatin:WideSatinArea[]=[];
  const extents:NeedlePoint[]=[];
  let stitches=0,jumps=0,trims=0,threadMm=0,longestMm=0,maxRelief=0;
  let prior:NeedlePoint={x:0,y:0}, color='';
  let ending:{path:NeedlePoint[];relief:number;lock:boolean}|undefined;
  const rounded=(point:NeedlePoint)=>({x:Math.round(point.x*10)/10||0,y:Math.round(point.y*10)/10||0});
  const trim=()=>{commands.push({kind:'trim'});trims++;};
  const pause=(reason:PauseReason)=>{commands.push({kind:'pause',reason});pauses.push({at:stitches,reason});};
  const jump=(point:NeedlePoint)=>{
    const next=rounded(point);commands.push({kind:'jump',point:next});jumps++;prior=next;extents.push(next);
  };
  const sew=(point:NeedlePoint,relief:number,purpose?:'anchor'|'lock'|'cap',exact=false)=>{
    const next=rounded(point),span=distance(prior,next);
    if(!exact&&purpose!=='anchor'&&span<.05)return;
    if(stitches>=MAX_STITCHES)throw Error('Reduce the design size or stitch density.');
    threadMm+=span;longestMm=Math.max(longestMm,span);maxRelief=Math.max(maxRelief,relief);
    commands.push({kind:'stitch',point:next,relief,...(purpose&&{purpose})});
    extents.push(next);stitches++;threads[threads.length-1].stitches++;
    prior=next;
  };
  const tie=(end:NeedlePoint,inside:NeedlePoint,relief:number)=>{
    const length=distance(end,inside);
    if(length<.65)return;
    sew(pointAlong(end,inside,.48/length),relief,'lock');
    sew(end,relief,'lock');
  };
  const seal=()=>{
    if(ending?.lock&&ending.path.length>2)tie(ending.path.at(-1)!,ending.path.at(-2)!,ending.relief);
    ending=undefined;
  };
  const startThread=(next:string)=>{
    seal();color=next;commands.push({kind:'thread',color});threads.push({color,stitches:0});
  };
  const sewObject=(object:StitchObject,foamStage?:FoamStage)=>{
    const exact=object.mode==='machine'&&object.machine;
    const travelOutline=object.satinLayout==='turning'&&object.mode!=='puff'?object.satinOutline:
      object.mode==='fill'&&object.digitized?object.paths:undefined;
    const route=travelOutline?.length?satinTravel(travelOutline,object.compensation):undefined;
    const paths=exact?[]:stitchPaths(object,warnings,wideSatin,prior,route,foamStage).filter(pass=>'pause' in pass||pass.points.length>=2);
    if(!exact&&!paths.some(pass=>'points' in pass))return;
    const flatAreas=object.mode==='fill'&&object.digitized?.requestedSatin?object.paths:object.digitized?.wideAreas;
    if(flatAreas?.length&&foamStage!=='base')wideSatin.push({name:object.name,outline:flatAreas,fill:true});
    if(color!==object.color||exact)startThread(object.color);
    if(exact){
      const start=object.machineStart!;
      if(distance(prior,start)>.05&&exact[0].kind!=='jump')jump(start);
      for(const move of exact){
        if(move.kind==='stitch')sew(move.point,object.loft??.34,undefined,true);
        else if(move.kind==='jump')jump(move.point);
        else if(move.kind==='trim')trim();
        else if(move.kind==='pause')pause(move.reason);
      }
      return;
    }
    let previousPass=false;
    for(const pass of paths){
      if('pause' in pass){seal();pause(pass.pause);previousPass=false;continue;}
      const {points:path,relief,purpose,joined}=pass,start=path[0],gap=distance(prior,rounded(start));
      const travel=gap>.11&&previousPass?(joined?[prior,start]:route?.(prior,start)):undefined;
      if(travel){
        for(const point of subdivide(travel,2.2).slice(1))sew(point,joined?relief:.12,joined?purpose:undefined);
      }else if(!ending||gap>.11){
        seal();
        if(gap>.11){
          if(stitches&&project.trimJumps&&gap>=3.5)trim();
          jump(start);
        }
        sew(start,relief,'anchor');
        if(object.tieOff!==false&&path.length>2)tie(start,path[1],relief);
      }
      for(let i=1;i<path.length;i++)sew(path[i],relief,purpose);
      ending={path,relief,lock:object.tieOff!==false};
      previousPass=true;
    }
  };
  const eligible=(object:StitchObject)=>object.digitized?.group&&!['applique','machine'].includes(object.mode);
  const sewBatch=(batch:StitchObject[],foamStage?:FoamStage)=>{
    while(batch.length){
      let chosen=0,best=Infinity;
      for(const [index,item] of batch.entries()){
        const cost=digitizedEntryDistance(item,prior);
        if(cost<best){chosen=index;best=cost;}
      }
      sewObject(batch.splice(chosen,1)[0],foamStage);
    }
  };
  for(let i=0;i<project.objects.length;){
    const object=project.objects[i++];
    const group=eligible(object);
    if(!group){sewObject(object);continue;}
    const batch=[object];
    while(i<project.objects.length&&eligible(project.objects[i])===group&&project.objects[i].color===object.color)batch.push(project.objects[i++]);
    const puff=batch.filter(item=>item.mode==='puff');
    if(!puff.length){sewBatch(batch);continue;}
    sewBatch(batch.filter(item=>item.mode!=='puff'));
    sewBatch(puff.filter(item=>item.underlay||item.satinGaps?.length),'base');
    if(color!==object.color)startThread(object.color);
    seal();pause('foam');
    sewBatch(puff,'cover');
  }
  seal();
  const bounds=needleBounds(extents);
  const halfWidth=project.hoop.width/2,halfHeight=project.hoop.height/2;
  const fitsHoop=bounds.left>=-halfWidth&&bounds.right<=halfWidth&&bounds.top>=-halfHeight&&bounds.bottom<=halfHeight;
  return {commands,threads,bounds,stitches,jumps,trims,fitsHoop,pauses,threadMm,longestMm,maxRelief,warnings,wideSatin};
}

export function transformEmbroidery(project:EmbroideryProject,transform:(p:NeedlePoint)=>NeedlePoint):EmbroideryProject {
  return {...project,objects:project.objects.map(object=>transformStitchObject(object,transform))};
}

export function transformStitchObject(object:StitchObject,transform:(p:NeedlePoint)=>NeedlePoint):StitchObject {
  return {...object,paths:object.paths.map(path=>path.map(transform)),
    satinOutline:object.satinOutline?.map(path=>path.map(transform)),satinGaps:object.satinGaps?.map(path=>path.map(transform)),
    digitized:object.digitized&&{...object.digitized,wideAreas:object.digitized.wideAreas?.map(path=>path.map(transform))},
    machineStart:object.machineStart&&transform(object.machineStart),
    machine:object.machine?.map(move=>'point' in move?{...move,point:transform(move.point)}:move)};
}

export const PAUSE_TEXT:Record<PauseReason,string>={
  foam:'Place foam before sewing the raised area',applique:'Place the appliqué fabric',
  'applique-trim':'Trim the appliqué fabric to the tack-down line',machine:'Operator stop from machine file',
};

export function sortThreadColors(objects:StitchObject[]) {
  const bounds=new Map(objects.map(o=>[o,needleBounds((o.satinOutline??o.paths).flat())]));
  const fixed=(item:StitchObject)=>['applique','machine','puff'].includes(item.mode);
  const overlaps=(a:StitchObject,b:StitchObject)=>{
    const x=bounds.get(a)!,y=bounds.get(b)!;
    const gap=(isSatin(a.mode)?a.width/2+a.compensation:0)+(isSatin(b.mode)?b.width/2+b.compensation:0)+.5;
    return x.left<=y.right+gap&&x.right>=y.left-gap&&x.top<=y.bottom+gap&&x.bottom>=y.top-gap;
  };
  const next=objects.slice();
  for(let i=1;i<next.length;i++){
    if(next[i-1].color===next[i].color||fixed(next[i-1]))continue;
    const match=next.findIndex((item,index)=>index>i&&item.color===next[i-1].color&&!fixed(item)&&
      next.slice(i,index).every(other=>!fixed(other)&&!overlaps(item,other)));
    if(match>i)next.splice(i,0,...next.splice(match,1));
  }
  return next;
}

export function makeEmbroiderySample():EmbroideryProject {
  const shield=[{x:-23,y:-16},{x:0,y:-24},{x:23,y:-16},{x:20,y:10},{x:0,y:23},{x:-20,y:10}];
  const summit=[[{x:-15,y:9},{x:-5,y:-7},{x:2,y:2},{x:9,y:-11},{x:16,y:9},{x:-15,y:9}]];
  return {...newEmbroidery(),name:'Summit patch',objects:[
    makeStitchObject('fill','Shield fill',[shield],'#244d45'),
    makeStitchObject('satin','Satin border',[[...shield,shield[0]]],'#e8c390'),
    makeStitchObject('fill','Mountain mark',summit,'#ede1c5'),
  ]};
}
