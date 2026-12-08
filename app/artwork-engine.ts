import { compositeBlend, EXTRA_BLENDS, isExtraBlend } from './artwork-blend';
import { type ArtPoint, warpArtwork } from './artwork-warp';

export const ART_SIZE=1024;
export const BLENDS=['normal','multiply','screen','overlay','darken','lighten','color-burn','color-dodge','soft-light','hard-light','difference','exclusion','hue','saturation','color','luminosity',...EXTRA_BLENDS] as const;
export type GarmentArtworkFrame = { side: 'front' | 'back' | 'left' | 'right'; span: number };
export type GarmentArtworkGuide = GarmentArtworkFrame & { url: string };
export type Stroke={mode:'erase'|'restore'|'paint';color:string;size:number;points:{x:number;y:number}[]};
export type ArtLayer={id:string;name:string;url:string;x:number;y:number;scale:number;rotation:number;opacity:number;repeatX:number;repeatY:number;blend:typeof BLENDS[number];key:'none'|'white'|'black';keyThreshold:number;visible:boolean;locked:boolean;mirror:boolean;clip:boolean;stagger:boolean;tint:string;tintAmount:number;brightness:number;contrast:number;saturation:number;invert:boolean;threshold:number;strokes:Stroke[];
  warp?:ArtPoint[]; reference?:boolean; garment?:GarmentArtworkFrame; clipToGarment?:boolean; alphaLock?:boolean; fill?:string; cleared?:boolean; group?:string;
};
export type ArtProject={schema:'threadlab-artwork-layers-2';layers:ArtLayer[]};
const images=new Map<string,Promise<HTMLImageElement>>();
const processed=new Map<string,HTMLCanvasElement>();
export function loadArt(url:string){let pending=images.get(url);if(!pending){pending=new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Could not decode an artwork image'));img.src=url;});images.set(url,pending);if(images.size>35)images.delete(images.keys().next().value!);pending.catch(()=>images.delete(url));}return pending;}
export function makeLayer(url:string,name:string):ArtLayer{return {id:crypto.randomUUID(),name,url,x:512,y:512,scale:.4,rotation:0,opacity:1,repeatX:1,repeatY:1,blend:'normal',key:'none',keyThreshold:225,visible:true,locked:false,mirror:false,clip:false,stagger:false,tint:'#ffffff',tintAmount:0,brightness:100,contrast:100,saturation:100,invert:false,threshold:0,strokes:[]};}
export function parseArtProject(input:unknown):ArtProject{
  const d=input as Partial<ArtProject> & {schema?:string};
  if(!d||!['threadlab-artwork-layers-1','threadlab-artwork-layers-2'].includes(String(d.schema))||!Array.isArray(d.layers)||d.layers.length>30)throw Error('Unsupported artwork project');
  const seen=new Set<string>();
  const layers=d.layers.map(raw=>{
    if(!raw||typeof raw.url!=='string'||!/^data:image\/(png|jpeg|webp);base64,/.test(raw.url)||typeof raw.name!=='string'||typeof raw.id!=='string'||seen.has(raw.id))throw Error('Invalid artwork layer');
    seen.add(raw.id);const l={...makeLayer(raw.url,raw.name),...raw};
    if(![l.x,l.y,l.scale,l.rotation,l.opacity,l.repeatX,l.repeatY,l.keyThreshold,l.tintAmount,l.brightness,l.contrast,l.saturation,l.threshold].every(Number.isFinite)||l.scale<.01||l.scale>4||l.opacity<0||l.opacity>1||!Number.isInteger(l.repeatX)||!Number.isInteger(l.repeatY)||l.repeatX<1||l.repeatY<1||l.repeatX>12||l.repeatY>12||!BLENDS.includes(l.blend)||!['none','white','black'].includes(l.key)||!/^#[\da-f]{6}$/i.test(l.tint)||l.tintAmount<0||l.tintAmount>1||l.brightness<0||l.brightness>200||l.contrast<0||l.contrast>200||l.saturation<0||l.saturation>200||l.threshold<0||l.threshold>255||l.keyThreshold<0||l.keyThreshold>255||!Array.isArray(l.strokes)||l.strokes.length>2000)throw Error('Invalid artwork settings');
    for(const s of l.strokes)if(!s||!['erase','restore','paint'].includes(s.mode)||!/^#[\da-f]{6}$/i.test(s.color)||!Number.isFinite(s.size)||s.size<=0||s.size>4||!Array.isArray(s.points)||s.points.length>20000||!s.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))throw Error('Invalid brush strokes');
    if (l.warp !== undefined && (!Array.isArray(l.warp) || l.warp.length !== 9 ||
      !l.warp.every(p => p && [p.x, p.y].every(n => Number.isFinite(n) && Math.abs(n) <= .75)))) throw Error('Invalid warp controls');
    if (l.garment !== undefined && (!l.garment || !['front','back','left','right'].includes(l.garment.side) ||
      !Number.isFinite(l.garment.span) || l.garment.span < 1 || l.garment.span > 20)) throw Error('Invalid garment mask');
    if ([l.reference, l.clipToGarment, l.alphaLock, l.cleared].some(v => v !== undefined && typeof v !== 'boolean') ||
      (l.fill !== undefined && !/^#[\da-f]{6}$/i.test(l.fill)) ||
      (l.group !== undefined && (typeof l.group !== 'string' || l.group.length > 100))) throw Error('Invalid layer options');
    return l;
  });
  return {schema:'threadlab-artwork-layers-2',layers};
}
function canvas(w:number,h=w){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
function stroke(ctx:CanvasRenderingContext2D,s:Stroke,w:number,h:number){ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=s.size*w;ctx.strokeStyle=s.color;ctx.beginPath();s.points.forEach((p,i)=>{const x=(p.x+.5)*w,y=(p.y+.5)*h;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});if(s.points.length===1){const p=s.points[0];ctx.lineTo((p.x+.5)*w+.01,(p.y+.5)*h);}ctx.stroke();}
export function processedArt(img:HTMLImageElement,l:ArtLayer){
  const key=JSON.stringify([l.url,l.key,l.keyThreshold,l.tint,l.tintAmount,l.brightness,l.contrast,l.saturation,l.invert,l.threshold,l.strokes,l.fill,l.cleared,l.alphaLock]);
  const cached=processed.get(key);if(cached)return cached;
  const ratio=Math.min(1,4096/Math.max(img.naturalWidth,img.naturalHeight));
  const c=canvas(Math.max(1,Math.round(img.naturalWidth*ratio)),Math.max(1,Math.round(img.naturalHeight*ratio))),ctx=c.getContext('2d',{willReadFrequently:true})!;
  ctx.filter=`brightness(${l.brightness}%) contrast(${l.contrast}%) saturate(${l.saturation}%) invert(${l.invert?1:0})`;ctx.drawImage(img,0,0,c.width,c.height);ctx.filter='none';
  if(l.key!=='none'||l.threshold){const p=ctx.getImageData(0,0,c.width,c.height);for(let i=0;i<p.data.length;i+=4){const r=p.data[i],g=p.data[i+1],b=p.data[i+2];if(l.key!=='none'){const v=l.key==='white'?Math.min(r,g,b):255-Math.max(r,g,b);p.data[i+3]*=1-Math.max(0,Math.min(1,(v-l.keyThreshold+24)/24));}if(l.threshold){const v=.2126*r+.7152*g+.0722*b>=l.threshold?255:0;p.data[i]=p.data[i+1]=p.data[i+2]=v;}}ctx.putImageData(p,0,0);}
  if(l.tintAmount){ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=l.tintAmount;ctx.fillStyle=l.tint;ctx.fillRect(0,0,c.width,c.height);ctx.globalAlpha=1;}
  ctx.globalCompositeOperation = l.alphaLock === false ? 'source-over' : 'source-atop';
  if (l.cleared) ctx.clearRect(0, 0, c.width, c.height);
  if (l.fill) {
    ctx.fillStyle = l.fill;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  for (const s of l.strokes) if (s.mode === 'paint') stroke(ctx,s,c.width,c.height);
  if(l.strokes.some(s=>s.mode!=='paint')){const mask=canvas(c.width,c.height),mc=mask.getContext('2d')!;mc.fillStyle='#fff';mc.fillRect(0,0,c.width,c.height);for(const s of l.strokes.filter(s=>s.mode!=='paint')){mc.globalCompositeOperation=s.mode==='erase'?'destination-out':'source-over';stroke(mc,{...s,color:'#ffffff'},c.width,c.height);}ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0);}
  ctx.globalCompositeOperation='source-over';processed.set(key,c);while(processed.size>12)processed.delete(processed.keys().next().value!);return c;
}
export async function renderArtwork(out:HTMLCanvasElement,layers:ArtLayer[],isCurrent=()=>true,showGuides=false){
  const ctx = out.getContext('2d', {willReadFrequently: layers.some(l => isExtraBlend(l.blend))})!;
  ctx.clearRect(0,0,out.width,out.height);
  let previous: HTMLCanvasElement | null = null;
  const scratch = [canvas(out.width, out.height), canvas(out.width, out.height)];
  const scale=out.width/ART_SIZE;
  const garment = layers.find(l => l.garment);
  const garmentImage = garment && await loadArt(garment.url);
  const renderLayer = async (l: ArtLayer, layer: HTMLCanvasElement) => {
    const img = await loadArt(l.url);
    if (!isCurrent()) return;
    const src = processedArt(img, l), lc = layer.getContext('2d', {willReadFrequently: isExtraBlend(l.blend)})!;
    lc.clearRect(0, 0, layer.width, layer.height);
    lc.save();
    lc.translate(l.x * scale, l.y * scale);
    lc.rotate(l.rotation * Math.PI / 180);
    lc.scale(l.mirror ? -1 : 1, 1);
    const w = ART_SIZE * l.scale * scale, h = w * img.naturalHeight / img.naturalWidth;
    const warp = l.warp && warpArtwork(src, l.warp, out.width <= ART_SIZE ? 900 : 3600);
    for (let row = 0; row < l.repeatY; row++) for (let col = 0; col < l.repeatX; col++) {
      const x = (col - (l.repeatX - 1) / 2 + (l.stagger && row % 2 ? .5 : 0)) * w;
      const y = (row - (l.repeatY - 1) / 2) * h;
      if (warp) lc.drawImage(warp.image, x + warp.x * w, y + warp.y * h, warp.w * w, warp.h * h);
      else lc.drawImage(src, x - w / 2, y - h / 2, w, h);
    }
    lc.restore();
    return lc;
  };
  for (const l of layers) {
    if (!isCurrent()) return;
    if (!l.visible || l.reference || l.garment) continue;
    const layer: HTMLCanvasElement = scratch[previous === scratch[0] ? 1 : 0];
    const lc = await renderLayer(l, layer);
    if (!lc) return;
    lc.globalCompositeOperation = 'destination-in';
    if (l.clip && previous) lc.drawImage(previous, 0, 0);
    if (l.clipToGarment && garmentImage) lc.drawImage(garmentImage, 0, 0, out.width, out.height);
    lc.globalCompositeOperation = 'source-over';
    if (isExtraBlend(l.blend)) compositeBlend(ctx, layer, l.blend, l.opacity);
    else {
      ctx.save();
      ctx.globalAlpha = l.opacity;
      ctx.globalCompositeOperation = l.blend === 'normal' ? 'source-over' : l.blend;
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
    }
    previous = layer;
  }
  if (showGuides) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    for (const l of [...layers].reverse()) {
      if (!l.visible || !(l.reference || l.garment)) continue;
      if (!await renderLayer(l, scratch[0])) break;
      ctx.globalAlpha = l.opacity;
      ctx.drawImage(scratch[0], 0, 0);
    }
    ctx.restore();
  }
}
export const artworkPng=(c:HTMLCanvasElement)=>new Promise<Blob>((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('PNG export failed')),'image/png'));

export function cropForGarment(source: HTMLCanvasElement) {
  const { width, height } = source;
  const pixels = source.getContext('2d')!.getImageData(0, 0, width, height).data;
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0, offset = 3; y < height; y++) {
    for (let x = 0; x < width; x++, offset += 4) {
      if (pixels[offset] < 4) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw Error('Show or add an artwork layer before placing it.');
  const print = canvas(right - left + 1, bottom - top + 1);
  print.getContext('2d')!.drawImage(source, left, top, print.width, print.height, 0, 0, print.width, print.height);
  return print;
}
