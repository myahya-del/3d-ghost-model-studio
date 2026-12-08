import {loadArt} from './artwork-engine';
import {escapeXml,readFileData} from './editor-history';
import {embroideryFabricSettings,isSatin,makeStitchObject,needleBounds,PAUSE_TEXT,planEmbroidery,type EmbroideryFabric,type EmbroideryPlacement,type EmbroideryReference,
  type NeedleBounds,type NeedlePoint,type StitchMode,type StitchObject,type StitchPlan} from './embroidery-plan';
import {filterSatinDetail,traceTurningSatin} from './embroidery-turning-satin';

export type ArtworkTrace = { width: number; colors: number; thread: string; background: 'keep'|'white'|'black'|'edge';
  method?:'auto'|Exclude<StitchMode,'machine'|'applique'>;minimumDetail?:number;fabric?:EmbroideryFabric };
const DEFAULT_TRACE:ArtworkTrace={width:60,colors:1,thread:'#ede1c5',background:'keep',method:'auto'};

function outline(mask:Uint8Array,width:number,height:number) {
  const stride=width+1,edges=new Map<number,number[]>();
  const filled=(x:number,y:number)=>x>=0&&x<width&&y>=0&&y<height&&!!mask[y*width+x];
  const add=(a:number,b:number)=>{
    const list=edges.get(a);
    if(list)list.push(b);else edges.set(a,[b]);
  };
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(!filled(x,y))continue;
    const a=y*stride+x,b=a+1,c=b+stride,d=a+stride;
    if(!filled(x,y-1))add(a,b);
    if(!filled(x+1,y))add(b,c);
    if(!filled(x,y+1))add(c,d);
    if(!filled(x-1,y))add(d,a);
  }
  const direction=(a:number,b:number)=>b-a===1?0:b-a===stride?1:b-a===-1?2:3;
  const turns=[1,0,3,2];
  const paths:NeedlePoint[][]=[];
  while(edges.size){
    const start=edges.keys().next().value!;
    let previous=start,at=start;
    const path:NeedlePoint[]=[];
    do{
      path.push({x:at%stride,y:Math.floor(at/stride)});
      const options=edges.get(at);
      if(!options?.length)break;
      const arrival=direction(previous,at);
      const index=options.length===1?0:options.reduce((best,next,i)=>{
        const rank=(candidate:number)=>turns.indexOf((direction(at,candidate)-arrival+4)%4);
        return rank(next)<rank(options[best])?i:best;
      },0);
      const next=options.splice(index,1)[0];
      if(!options.length)edges.delete(at);
      previous=at;at=next;
    }while(at!==start);
    if(at!==start||path.length<4)continue;
    const polygon=path.filter((p,i)=>{
      const a=path[(i+path.length-1)%path.length],b=path[(i+1)%path.length];
      return (p.x-a.x)*(b.y-p.y)!==(p.y-a.y)*(b.x-p.x);
    });
    const area=polygon.reduce((sum,p,i)=>{
      const q=polygon[(i+1)%polygon.length];
      return sum+p.x*q.y-p.y*q.x;
    },0);
    if(Math.abs(area)>2)paths.push(polygon);
  }
  return paths;
}

function rasterize(image:HTMLImageElement,limit:number) {
  if(!image.naturalWidth||!image.naturalHeight)throw Error('The artwork could not be read.');
  const ratio=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));
  const width=Math.max(1,Math.round(image.naturalWidth*ratio)),height=Math.max(1,Math.round(image.naturalHeight*ratio));
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  ctx.drawImage(image,0,0,width,height);
  return {canvas,ctx,width,height,imageData:ctx.getImageData(0,0,width,height)};
}

function foreground(pixels:Uint8ClampedArray,width:number,height:number,background:ArtworkTrace['background']) {
  const keep=new Uint8Array(width*height);
  let left=width,right=-1,top=height,bottom=-1;
  for(let i=0;i<keep.length;i++){
    const n=i*4,r=pixels[n],g=pixels[n+1],b=pixels[n+2];
    if(pixels[n+3]<128 || (background==='white'&&Math.min(r,g,b)>232) ||
      (background==='black'&&Math.max(r,g,b)<30))continue;
    keep[i]=1;
  }
  if(background==='edge'){
    const counts=new Map<number,number>();
    const keyAt=(i:number)=>((pixels[i*4]>>4)<<8)|((pixels[i*4+1]>>4)<<4)|(pixels[i*4+2]>>4);
    const border=Array.from({length:keep.length},(_,i)=>i).filter(i=>i<width||i>=width*(height-1)||i%width===0||i%width===width-1);
    for(const i of border)if(keep[i]){const key=keyAt(i);counts.set(key,(counts.get(key)??0)+1);}
    const likely=[...counts].sort((a,b)=>b[1]-a[1])[0];
    if(likely&&likely[1]>=border.length*.22){
      const [key]=likely;
      const target=[(key>>8)*16+8,(key>>4&15)*16+8,(key&15)*16+8];
      const remove=(i:number)=>{
        if(!keep[i]||Math.hypot(...target.map((channel,j)=>channel-pixels[4*i+j]))>45)return;
        keep[i]=0;queue.push(i);
      };
      const queue:number[]=[];
      for(const i of border)remove(i);
      for(let j=0;j<queue.length;j++){
        const i=queue[j];
        if(i%width>0)remove(i-1);
        if(i%width<width-1)remove(i+1);
        if(i>=width)remove(i-width);
        if(i+width<keep.length)remove(i+width);
      }
    }
  }
  for(let i=0;i<keep.length;i++)if(keep[i]){
    const x=i%width,y=Math.floor(i/width);
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  if(right<left)throw Error('No artwork remains after background removal.');
  return {keep,left,right,top,bottom};
}

function componentPixels(mask:Uint8Array,width:number,minArea:number) {
  const components:number[][]=[];
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    const queue=[i];mask[i]=0;
    const add=(j:number)=>{if(mask[j]){mask[j]=0;queue.push(j);}};
    for(let head=0;head<queue.length;head++){
      const p=queue[head];
      if(p%width>0)add(p-1);
      if(p%width<width-1)add(p+1);
      if(p>=width)add(p-width);
      if(p+width<mask.length)add(p+width);
    }
    if(queue.length>=minArea)components.push(queue);
  }
  return components.sort((a,b)=>b.length-a.length);
}

function axisAngle(points:number[],width:number) {
  let x=0,y=0,x2=0,y2=0,cross=0;
  for(const index of points){
    const a=index%width,b=Math.floor(index/width);
    x+=a;y+=b;x2+=a*a;y2+=b*b;cross+=a*b;
  }
  const n=points.length;
  const angle=.5*Math.atan2(2*(cross-x*y/n),(x2-x*x/n)-(y2-y*y/n));
  return 90+angle*180/Math.PI;
}

function followSatinOutline(mask:Uint8Array,width:number,height:number,mmPerPixel:number,toMm:(point:NeedlePoint)=>NeedlePoint,mode:StitchMode,compensation:number) {
  const span=mode==='raised'?7:mode==='puff'?7.5:7.8;
  const turn=traceTurningSatin(mask,width,height,mmPerPixel,span-2*compensation);
  if(!turn)return;
  const paths=turn.columns.flatMap(column=>[column.map(([left])=>toMm(left)),column.map(([,right])=>toMm(right))]);
  const minimum=Math.max(5,Math.ceil(.32/(mmPerPixel*mmPerPixel)));
  const islands=componentPixels(turn.remaining,width,minimum);
  const gaps=new Uint8Array(mask.length);
  for(const island of islands)for(const pixel of island)gaps[pixel]=1;
  const uncoveredWidth=turn.wide.map((wide,i)=>wide&&gaps[i]?1:0);
  return {paths,satinGaps:outline(gaps,width,height).map(path=>path.map(toMm)),
    wideAreas:outline(uncoveredWidth,width,height).map(path=>path.map(toMm))};
}

export function traceEmbroideryPixels(pixels:Uint8ClampedArray,width:number,height:number,name:string,options:ArtworkTrace=DEFAULT_TRACE):StitchObject[] {
  const {keep,left,right,top,bottom}=foreground(pixels,width,height,options.background);
  const histogram=new Map<number,{r:number;g:number;b:number;n:number}>();
  for(let i=0;i<keep.length;i++)if(keep[i]){
    const n=i*4,r=pixels[n],g=pixels[n+1],b=pixels[n+2];
    const key=(r>>5)*64+(g>>5)*8+(b>>5);
    const bin=histogram.get(key)??{r:0,g:0,b:0,n:0};
    bin.r+=r;bin.g+=g;bin.b+=b;bin.n++;
    histogram.set(key,bin);
  }
  const palette:number[][]=[];
  const delta=(col:number[],r:number,g:number,b:number)=>(col[0]-r)**2+(col[1]-g)**2+(col[2]-b)**2;
  for(const bin of [...histogram.values()].sort((a,b)=>b.n-a.n)){
    const swatch=[bin.r/bin.n,bin.g/bin.n,bin.b/bin.n].map(Math.round);
    if(palette.every(color=>delta(color,swatch[0],swatch[1],swatch[2])>34**2))palette.push(swatch);
    if(palette.length>=options.colors)break;
  }
  const masks=palette.map(()=>new Uint8Array(keep.length));
  for(let i=0;i<keep.length;i++){
    if(!keep[i])continue;
    const n=i*4;
    let best=0,distance=Infinity;
    for(let j=0;j<palette.length;j++){
      const next=delta(palette[j],pixels[n],pixels[n+1],pixels[n+2]);
      if(next<distance){distance=next;best=j;}
    }
    masks[best][i]=1;
  }
  const centerX=(left+right+1)/2,centerY=(top+bottom+1)/2;
  const preferred=options.method==='auto'||options.method===undefined?'satin':options.method;
  const group=crypto.randomUUID(),fabric=options.fabric??'standard';
  const preferredSettings=embroideryFabricSettings(preferred,fabric,true);
  const minimumDetail=options.minimumDetail??Math.min(1.25,Math.max(.62,.37+.008*options.width));
  const build=(widthMm:number)=>{
    const scale=widthMm/(right-left+1);
    const sections=masks.flatMap((mask,index)=>componentPixels(isSatin(preferred)?
      filterSatinDetail(mask.slice(),width,height,scale,minimumDetail):mask.slice(),width,Math.max(4,Math.round(.28/(scale*scale))))
      .map(points=>({points,index})));
    if(sections.length>80)throw Error('This image has over 80 separate regions. Reduce the color count or use cleaner artwork.');
    const objects=sections.flatMap(({points,index},sequence)=>{
      let minX=width,maxX=0,minY=height,maxY=0;
      for(const point of points){
        const x=point%width,y=Math.floor(point/width);
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      }
      const w=maxX-minX+1,h=maxY-minY+1,mask=new Uint8Array(w*h);
      for(const i of points)mask[(Math.floor(i/width)-minY)*w+i%width-minX]=1;
      const toMm=(p:NeedlePoint)=>({x:(p.x+minX-centerX)*scale,y:(p.y+minY-centerY)*scale});
      const paths=outline(mask,w,h).map(path=>path.map(toMm));
      if(!paths.length)return [];
      const turning=isSatin(preferred)?followSatinOutline(mask,w,h,scale,toMm,preferred,preferredSettings.compensation):undefined;
      const mode=isSatin(preferred)&&!turning?'fill':preferred;
      const color=options.colors===1?options.thread:'#'+palette[index].map(channel=>channel.toString(16).padStart(2,'0')).join('');
      const run=mode==='running'||mode==='bean';
      const object=makeStitchObject(mode,sections.length===1?name:`${name} ${sequence+1}`,
        turning?.paths??(run?paths.map(path=>[...path,path[0]]):paths),color);
      Object.assign(object,mode===preferred?preferredSettings:embroideryFabricSettings(mode,fabric,false));
      object.digitized={group,requestedSatin:isSatin(preferred)?preferred:undefined,wideAreas:turning?.wideAreas};
      if(turning){
        object.satinLayout='turning';object.satinOutline=paths;object.satinGaps=turning.satinGaps;
        object.angle=axisAngle(points,width);
      }
      return [object];
    });
    return objects;
  };

  // The foreground cleanup can remove an outer border. Measure the sewn logo
  // and trace again at the corrected scale so the stitch widths stay physical.
  let widthMm=options.width,best:{objects:StitchObject[];error:number}|undefined;
  for(let attempt=0;attempt<3;attempt++){
    const objects=build(widthMm);
    if(!objects.length)break;
    const plan=planEmbroidery({objects,hoop:{width:450,height:450},trimJumps:false});
    if(!plan.stitches||plan.bounds.width<.1)break;
    const error=Math.abs(plan.bounds.width-options.width);
    if(!best||error<best.error)best={objects,error};
    if(error<=.10001)break;
    const corrected=widthMm*options.width/plan.bounds.width;
    if(corrected<options.width*.6||corrected>options.width*2.5)break;
    widthMm=corrected;
  }
  if(!best)throw Error('The artwork has no stitchable areas at this size.');
  return best.objects;
}

const shapes=new Set(['svg','g','path','rect','circle','ellipse','polygon','polyline','line','title','desc']);
const attributes=new Set(['viewBox','width','height','preserveAspectRatio','transform','fill','stroke','stroke-width','stroke-linecap',
  'stroke-linejoin','fill-rule','opacity','fill-opacity','stroke-opacity','x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','d','points']);
function safeSvg(xml:string) {
  const doc=new DOMParser().parseFromString(xml,'image/svg+xml');
  if(doc.documentElement.localName!=='svg'||doc.querySelector('parsererror'))throw Error('Choose a valid SVG.');
  const clean=(source:Element):Element|null=>{
    if(!shapes.has(source.localName))return null;
    const node=doc.createElementNS('http://www.w3.org/2000/svg',source.localName);
    for(const attr of Array.from(source.attributes))if(attributes.has(attr.name)&&!/[():]/.test(attr.value.replace(/(?:translate|rotate|scale|matrix|skewX|skewY)\([\d.,+eE\s-]+\)/g,''))){
      node.setAttribute(attr.name,attr.value);
    }else if(attr.name==='transform'&&/^(?:\s*(?:translate|rotate|scale|matrix|skewX|skewY)\([\d.,+eE\s-]+\)\s*,?)+$/.test(attr.value))node.setAttribute(attr.name,attr.value);
    for(const child of Array.from(source.children)){const next=clean(child);if(next)node.appendChild(next);}
    return node;
  };
  return new XMLSerializer().serializeToString(clean(doc.documentElement)!);
}

async function loadEmbroideryArtwork(source:File|string) {
  let url:string;
  if(typeof source==='string')url=source;
  else{
    if(source.size>15*1024*1024)throw Error('Choose artwork under 15 MB.');
    const svg=source.type==='image/svg+xml'||/\.svg$/i.test(source.name);
    if(!svg&&!['image/png','image/jpeg','image/webp'].includes(source.type))throw Error('Choose PNG, JPG, WebP, or SVG artwork.');
    url=svg?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(safeSvg(await source.text())):await readFileData(source);
  }
  return loadArt(url);
}

export async function digitizeArtwork(source:File|string,name:string,options:ArtworkTrace=DEFAULT_TRACE) {
  const {width,height,imageData}=rasterize(await loadEmbroideryArtwork(source),448);
  return traceEmbroideryPixels(imageData.data,width,height,name.slice(0,86),options);
}

export function retraceSatinShape(object:StitchObject) {
  if(!isSatin(object.mode)||object.satinLayout!=='shape')return;
  const {left,top,width,height}=needleBounds(object.paths.flat());
  if(Math.min(width,height)<.15)return;
  const pixelsPerMm=Math.min(12,440/Math.max(width,height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(width*pixelsPerMm)+2;canvas.height=Math.ceil(height*pixelsPerMm)+2;
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  ctx.setTransform(pixelsPerMm,0,0,pixelsPerMm,1-left*pixelsPerMm,1-top*pixelsPerMm);
  ctx.beginPath();
  for(const ring of object.paths){
    ctx.moveTo(ring[0].x,ring[0].y);
    for(const point of ring.slice(1))ctx.lineTo(point.x,point.y);
    ctx.closePath();
  }
  ctx.fill('evenodd');
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  const mask=new Uint8Array(canvas.width*canvas.height);
  for(let i=0;i<mask.length;i++)mask[i]=Number(pixels[i*4+3]>=128);
  const toMm=(point:NeedlePoint)=>({x:left+(point.x-1)/pixelsPerMm,y:top+(point.y-1)/pixelsPerMm});
  const rails=followSatinOutline(mask,canvas.width,canvas.height,1/pixelsPerMm,toMm,object.mode,object.compensation);
  return rails&&{...object,paths:rails.paths,satinGaps:rails.satinGaps,satinLayout:'turning' as const,satinOutline:object.paths,
    digitized:{...object.digitized,requestedSatin:object.mode,wideAreas:rails.wideAreas},spacing:Math.min(object.spacing,.25)};
}

export async function tracingReference(source:File|string,name:string,options:ArtworkTrace):Promise<EmbroideryReference> {
  const {canvas,ctx,imageData,width,height}=rasterize(await loadEmbroideryArtwork(source),1024);
  const {keep,left,right,top,bottom}=foreground(imageData.data,width,height,options.background);
  for(let i=0;i<keep.length;i++)if(!keep[i])imageData.data[i*4+3]=0;
  ctx.putImageData(imageData,0,0);
  const crop=document.createElement('canvas');crop.width=right-left+1;crop.height=bottom-top+1;
  crop.getContext('2d')!.drawImage(canvas,left,top,crop.width,crop.height,0,0,crop.width,crop.height);
  return {url:crop.toDataURL('image/png'),name:name.slice(0,100),width:options.width,
    height:Math.min(600,options.width*crop.height/crop.width),x:0,y:0,opacity:.42,visible:true};
}

export async function digitizeLettering(text:string,width:number,thread:string,font:string,method:ArtworkTrace['method']='auto',fabric?:EmbroideryFabric) {
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=380;
  const ctx=canvas.getContext('2d')!;
  ctx.font=`bold 220px ${font}`;ctx.fillStyle='#fff';
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText(text,512,191,970);
  return digitizeArtwork(canvas.toDataURL(),text,{width,thread,colors:1,background:'keep',method,fabric});
}

type DrawOptions={ limit?:number;travel?:boolean;shine?:boolean };
export function paintNeedlePlan(ctx:CanvasRenderingContext2D,plan:StitchPlan,options:DrawOptions={}) {
  const end=Math.min(options.limit??plan.commands.length,plan.commands.length);
  const {travel=false,shine=false}=options;
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  const batch=(highlight:boolean)=>{
    let prior:NeedlePoint={x:0,y:0},color='#ede1c5';
    const start=()=>{
      ctx.beginPath();
      ctx.strokeStyle=highlight?'rgba(255,255,255,.21)':color;
      ctx.lineWidth=highlight?.08:.27;
    };
    start();
    for(let i=0;i<end;i++){
      const command=plan.commands[i];
      if(command.kind==='thread'){ctx.stroke();color=command.color;start();continue;}
      if(!('point' in command))continue;
      if(command.kind==='stitch'){
        ctx.moveTo(prior.x,prior.y);ctx.lineTo(command.point.x,command.point.y);
      }
      prior=command.point;
    }
    ctx.stroke();
  };
  batch(false);
  if(shine){ctx.translate(-.065,-.05);batch(true);ctx.translate(.065,.05);}
  if(travel){
    let prior:NeedlePoint={x:0,y:0};
    ctx.lineWidth=.25;ctx.strokeStyle='#ed8567';ctx.setLineDash([1.5,1]);ctx.beginPath();
    for(let i=0;i<end;i++){
      const command=plan.commands[i];
      if(!('point' in command))continue;
      if(command.kind==='jump'){ctx.moveTo(prior.x,prior.y);ctx.lineTo(command.point.x,command.point.y);}
      prior=command.point;
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function previewFrame(bounds:NeedleBounds,margin=.45) {
  const {left,top,width,height}=bounds;
  return {left:left-margin,top:top-margin,width:Math.max(1,width+2*margin),height:Math.max(1,height+2*margin)};
}

export const THREAD_RELIEF_RANGE_MM=4;

// Draw the machine's successive penetrations into matching color and height maps.
// Individual strands keep their direction and gaps when the garment is zoomed in.
function stitchMaterials(color:CanvasRenderingContext2D,relief:CanvasRenderingContext2D,plan:StitchPlan) {
  type Batch={height:number;width:number;color:string;bed:Path2D;core:Path2D;sheen:Path2D;profile:Path2D};
  const groups=new Map<string,Batch>();
  let point:NeedlePoint={x:0,y:0},thread='#ede1c5',block=0;
  for(const [index,command] of plan.commands.entries()){
    if(command.kind==='thread'){thread=command.color;block++;continue;}
    if(!('point' in command))continue;
    const next=command.point;
    if(command.kind==='stitch'){
      const dx=next.x-point.x,dy=next.y-point.y,length=Math.hypot(dx,dy);
      const height='relief' in command?command.relief:.34;
      const width=height>.7?.36:height>.25?.29:.22;
      const direction=Math.abs(dy+.64*dx)/Math.max(.02,1.2*length);
      const shade=Math.max(0,Math.min(6,Math.floor(direction*4+(index%7)*.41)));
      const key=`${block}/${Math.round(height*25)}/${shade}`;
      const group=groups.get(key)??{
        color:thread,height,width,bed:new Path2D(),core:new Path2D(),sheen:new Path2D(),profile:new Path2D(),
      };
      const to=length<.018?{x:next.x+.022,y:next.y}:next;
      const line=(path:Path2D,offsetX=0,offsetY=0)=>{
        path.moveTo(point.x+offsetX,point.y+offsetY);path.lineTo(to.x+offsetX,to.y+offsetY);
      };
      line(group.bed);line(group.core);line(group.profile);
      const light=(width*.16)/Math.max(.02,length);
      const facing=dy<0?-1:1;
      line(group.sheen,-dy*light*facing,dx*light*facing);
      groups.set(key,group);
    }
    point=next;
  }
  color.lineCap=color.lineJoin='round';relief.lineCap=relief.lineJoin='round';
  const stroke=(ctx:CanvasRenderingContext2D,path:Path2D,ink:string,width:number)=>{
    ctx.strokeStyle=ink;ctx.lineWidth=width;ctx.stroke(path);
  };
  const shade=(thread:string,multiplier:number)=>{
    const rgb=[1,3,5].map(i=>Math.min(255,Math.round(parseInt(thread.slice(i,i+2),16)*multiplier+5)));
    return `rgb(${rgb.join(',')})`;
  };
  for(const [key,group] of groups){
    const {bed,core,sheen,profile,width,height}=group;
    const variation=Number(key.split('/')[2]);
    stroke(color,bed,shade(group.color,.57+variation*.034),width*1.08);
    stroke(color,core,shade(group.color,.85+variation*.046),width*.72);
    stroke(color,sheen,`rgba(255,250,239,${.09+variation*.022})`,width*.22);
    const level=Math.max(1,Math.round(height*255/THREAD_RELIEF_RANGE_MM));
    relief.globalCompositeOperation='lighten';
    for(const [factor,scale] of [[1.65,.23],[1.18,.49],[.83,.77],[.54,1]]){
      const gray=Math.round(level*scale);
      // R is thread height. G identifies the top surface of raised stitches.
      const raised=height>.7&&factor<=1.18?255:0;
      stroke(relief,profile,`rgb(${gray},${raised},0)`,width*factor);
    }
  }
}

export async function embroideryTexture(plan:StitchPlan) {
  const frame=previewFrame(plan.bounds,.6);
  const ratio=Math.min(40,2560/Math.max(frame.width,frame.height));
  const makeCanvas=()=>{
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(frame.width*ratio));canvas.height=Math.max(1,Math.round(frame.height*ratio));
    const ctx=canvas.getContext('2d')!;
    ctx.scale(canvas.width/frame.width,canvas.height/frame.height);
    ctx.translate(-frame.left,-frame.top);
    return {canvas,ctx};
  };
  const {canvas,ctx}=makeCanvas(),profile=makeCanvas();
  profile.ctx.fillStyle='#000';profile.ctx.fillRect(frame.left,frame.top,frame.width,frame.height);
  stitchMaterials(ctx,profile.ctx,plan);
  const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Thread preview export failed.')),'image/png'));
  return {png,width:frame.width,height:frame.height,relief:profile.canvas.toDataURL('image/png'),loft:plan.maxRelief};
}

export function stitchWorksheet(name:string,plan:StitchPlan,hoop:{width:number;height:number},p:EmbroideryPlacement) {
  const threads=plan.threads.map((thread,index)=>
    `<tr><td>${index+1}</td><td><span style="--fill:${thread.color}"></span>${thread.color.toUpperCase()}</td><td>${thread.stitches.toLocaleString('en-US')}</td></tr>`);
  const title=escapeXml(name);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} — Embroidery worksheet</title>
    <style>body{font:16px/1.5 system-ui;max-width:660px;margin:40px auto;padding:0 20px;color:#1b2430}table{border-collapse:collapse;width:100%}
    td,th{border-bottom:1px solid #cbd5df;padding:8px;text-align:left}span{display:inline-block;width:1em;height:1em;margin-right:.5em;background:var(--fill);border:1px solid #334;vertical-align:middle}
    @media print{button{display:none}*{print-color-adjust:exact}}</style><body><button onclick="window.print()">Print / Save as PDF</button>
    <h1>${title}</h1><p>Embroidery worksheet</p>
    <p>${plan.bounds.width.toFixed(1)} × ${plan.bounds.height.toFixed(1)} mm sewn area · ${hoop.width} × ${hoop.height} mm hoop</p>
    <p>${plan.stitches.toLocaleString('en-US')} stitches · ${plan.jumps} jumps · ${plan.trims} trim sequences · ${(plan.threadMm/1000).toFixed(1)} m top-thread path</p>
    <p>${escapeXml(p.position)} · ${escapeXml(p.side)} view · X ${p.x} mm · Y ${p.y} mm · ${p.rotation}° rotation</p>
    <table><thead><tr><th>Sequence</th><th>Thread color</th><th>Stitches</th></tr></thead><tbody>${threads.join('')}</tbody></table>
    ${plan.pauses.length?`<h2>Operator stops</h2><ol>${plan.pauses.map(pause=>`<li>After stitch ${pause.at.toLocaleString()}. ${PAUSE_TEXT[pause.reason]}.</li>`).join('')}</ol>`:''}
    ${plan.warnings.length?`<h2>Digitizing review</h2><ul>${plan.warnings.map(note=>`<li>${escapeXml(note)}</li>`).join('')}</ul>`:''}
    <p>Match threads in the listed order and run a test sew-out on the intended fabric and backing.</p></body></html>`;
}
