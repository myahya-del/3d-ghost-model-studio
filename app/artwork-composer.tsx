'use client';
import {useEffect,useImperativeHandle,useRef,useState,type Ref} from 'react';
import {createPortal} from 'react-dom';
import {useEditorHistory,readFileData,type WorkspaceHandle} from './editor-history';
import {ART_SIZE,BLENDS,makeLayer,parseArtProject,loadArt,renderArtwork,artworkPng,cropForGarment,
  type ArtLayer,type Stroke,type GarmentArtworkFrame,type GarmentArtworkGuide} from './artwork-engine';
import { moveWarpPoint, unwarpPoint, warpPoints, WARP_CORNERS, type ArtPoint } from './artwork-warp';

type CanvasTool = 'move' | 'distort' | 'warp' | Stroke['mode'];
type Gesture = {id:string;start:ArtPoint;origin:ArtPoint;aspect:number;stroke?:Stroke;pin?:number;cornersOnly?:boolean};
type Props={apply:(blob:Blob,aspect:number,frame?:GarmentArtworkFrame)=>boolean;placed:boolean;save:(blob:Blob,name:string)=>Promise<unknown>;ref?:Ref<WorkspaceHandle>;onDirty?:()=>void;
  garmentGuide?:()=>Promise<GarmentArtworkGuide>;previewHost?:HTMLElement|null};
const stamp = (n: number) => Math.min(.75, Math.max(-.75, n));
const sourcePin = (index: number) => ({ x: (index % 3) / 2 - .5, y: Math.floor(index / 3) / 2 - .5 });
const isBrush = (tool: CanvasTool): tool is Stroke['mode'] => tool === 'paint' || tool === 'restore' || tool === 'erase';

export default function ArtworkComposer({apply,placed,save,ref,onDirty,garmentGuide,previewHost}:Props){
  const history=useEditorHistory<ArtLayer[]>(()=>[]),layers=history.value;
  const [selected,setSelected]=useState<string|null>(null),[status,setStatus]=useState(''),[expanded,setExpanded]=useState(false),[busy,setBusy]=useState(false);
  const [tool,setTool]=useState<CanvasTool>('move'),[brushSize,setBrushSize]=useState(32),[brushColor,setBrushColor]=useState('#c3262e');
  const [clipboard,setClipboard]=useState<ArtLayer|null>(null);
  const canvasRef=useRef<HTMLCanvasElement>(null),projectInput=useRef<HTMLInputElement>(null),textInput=useRef<HTMLInputElement>(null);
  const gesture=useRef<Gesture|null>(null);
  const current=layers.find(l=>l.id===selected);
  const guide=layers.find(l=>l.garment);
  const editable=current&&!current.garment&&!current.locked;
  const currentIndex = current ? layers.indexOf(current) : -1;
  const below = layers.slice(0, Math.max(0, currentIndex)).findLast(l => !l.garment && !l.reference && l.visible);
  const commit=(fn:(old:ArtLayer[])=>ArtLayer[],record=true)=>{history.update(fn,record);onDirty?.();};
  const update=(patch:Partial<ArtLayer>,record=true)=>{if(current)commit(xs=>xs.map(l=>l.id===current.id?{...l,...patch}:l),record);};
  const snapshot=async()=>({schema:'threadlab-artwork-layers-2',layers:await Promise.all(history.current.current.map(async l=>({...l,url:l.url.startsWith('data:')?l.url:await readFileData(await(await fetch(l.url)).blob())})))});
  const validate=async(data:unknown)=>{const p=parseArtProject(data);await Promise.all(p.layers.map(l=>loadArt(l.url)));};
  const loadProject=async(data:unknown)=>{await validate(data);const p=parseArtProject(data);history.reset(p.layers);setSelected(p.layers.at(-1)?.id||null);setTool('move');onDirty?.();};
  useImperativeHandle(ref,()=>({snapshot,validate,load:loadProject,reset:()=>{history.reset([]);setSelected(null);}}));
  useEffect(()=>{let cancelled=false;const c=document.createElement('canvas');c.width=c.height=ART_SIZE;
    void renderArtwork(c,layers,()=>!cancelled,true).then(async()=>{if(cancelled||!canvasRef.current)return;const ctx=canvasRef.current.getContext('2d')!;ctx.clearRect(0,0,ART_SIZE,ART_SIZE);ctx.drawImage(c,0,0);
      if(!current?.visible||current.garment)return;
      const img=await loadArt(current.url);
      if(cancelled)return;
      const w=ART_SIZE*current.scale,h=w*img.naturalHeight/img.naturalWidth;
      const points=warpPoints(current.warp);
      const handles=tool==='warp'?[0,1,2,3,4,5,6,7,8]:tool==='distort'?WARP_CORNERS:[];
      const lines=tool==='warp'?[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8]]:[[0,1,2,5,8,7,6,3,0]];
      ctx.save();
      ctx.translate(current.x,current.y);
      ctx.rotate(current.rotation*Math.PI/180);
      ctx.scale(current.mirror?-1:1,1);
      ctx.strokeStyle='#839d00';
      ctx.lineWidth=3;
      ctx.setLineDash([8,5]);
      for(const line of lines){
        ctx.beginPath();
        for(const [i,pin] of line.entries()) {
          const p=points[pin];
          if(i)ctx.lineTo(p.x*w,p.y*h);
          else ctx.moveTo(p.x*w,p.y*h);
        }
        ctx.stroke();
      }
      const pinSize=7*ART_SIZE/(canvasRef.current!.clientWidth||ART_SIZE);
      ctx.fillStyle='#c5fa45';
      ctx.strokeStyle='#222';
      ctx.setLineDash([]);
      for(const pin of handles){
        const x=points[pin].x*w-pinSize/2,y=points[pin].y*h-pinSize/2;
        ctx.fillRect(x,y,pinSize,pinSize);
        ctx.strokeRect(x,y,pinSize,pinSize);
      }
      ctx.restore();
    }).catch(e=>{if(!cancelled)setStatus(String(e));});return()=>{cancelled=true;};
  },[layers,current,tool,expanded,previewHost]);
  useEffect(()=>{if(!expanded)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setExpanded(false);return;}if((e.target as HTMLElement)?.matches('input,textarea,select'))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(e.shiftKey)history.redo();else history.undo();}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[expanded,history.undo,history.redo]);
  const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);try{await fn();}catch(e){setStatus(e instanceof Error?e.message:'Operation failed');}finally{setBusy(false);}};
  const add=async(files:FileList|null)=>{if(!files)return;const added:ArtLayer[]=[];for(const f of Array.from(files).slice(0,30-history.current.current.length)){if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>25*1024*1024)throw Error('Use PNG, JPG or WebP images under 25 MB');const url=await readFileData(f);await loadArt(url);added.push(makeLayer(url,f.name));}if(added.length){commit(xs=>[...xs,...added]);setSelected(added.at(-1)!.id);setStatus(`${added.length} image layer(s) added`);}else setStatus('The editor supports up to 30 layers');};
  const addText=()=>{const text=textInput.current?.value.trim();if(!text||layers.length>=30)return;const c=document.createElement('canvas');c.width=2048;c.height=512;const ctx=c.getContext('2d')!;ctx.fillStyle=brushColor;ctx.font='bold 200px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,1024,256,1900);const l=makeLayer(c.toDataURL('image/png'),text);l.scale=.7;commit(xs=>[...xs,l]);setSelected(l.id);};
  const point=(e:React.PointerEvent<HTMLCanvasElement>)=>{const r=e.currentTarget.getBoundingClientRect();return {x:(e.clientX-r.left)*ART_SIZE/r.width,y:(e.clientY-r.top)*ART_SIZE/r.height};};
  const local=(p:{x:number;y:number},l:ArtLayer,aspect:number)=>{const angle=-l.rotation*Math.PI/180,dx=p.x-l.x,dy=p.y-l.y,w=ART_SIZE*l.scale;return {x:(dx*Math.cos(angle)-dy*Math.sin(angle))/w*(l.mirror?-1:1),y:(dx*Math.sin(angle)+dy*Math.cos(angle))/(w*aspect)};};
  const pointerDown=async(e:React.PointerEvent<HTMLCanvasElement>)=>{
    if(!current||!editable||busy)return;
    const p=point(e),element=e.currentTarget,id=e.pointerId;
    element.setPointerCapture(id);
    const img=await loadArt(current.url);
    if(!element.hasPointerCapture(id))return;
    const aspect=img.naturalHeight/img.naturalWidth, raw=local(p,current,aspect);
    const next:Gesture={id:current.id,start:p,origin:{x:current.x,y:current.y},aspect};
    if(tool==='warp'||tool==='distort'){
      const points=warpPoints(current.warp);
      const eligible=tool==='distort'?WARP_CORNERS:points.map((_,i)=>i);
      const nearest=eligible.map(i=>({i,d:Math.hypot(points[i].x-raw.x,(points[i].y-raw.y)*aspect)}))
        .sort((a,b)=>a.d-b.d)[0];
      if(nearest.d*current.scale*element.clientWidth>17)return;
      next.pin=nearest.i;
      next.cornersOnly=tool==='distort';
    }else if(isBrush(tool)){
      next.stroke={mode:tool,color:brushColor,size:Math.min(4,brushSize/(ART_SIZE*current.scale)),
        points:[unwarpPoint(raw,current.warp)]};
    }
    history.checkpoint();
    gesture.current=next;
    if(next.stroke)update({strokes:[...current.strokes,next.stroke]},false);
  };
  const pointerMove=(e:React.PointerEvent<HTMLCanvasElement>)=>{
    const g=gesture.current;
    if(!g)return;
    const l=history.current.current.find(v=>v.id===g.id);
    if(!l)return;
    const p=point(e);
    let patch:Partial<ArtLayer>;
    if(g.pin!==undefined){
      const raw=local(p,l,g.aspect), normal=sourcePin(g.pin);
      patch={warp:moveWarpPoint(warpPoints(l.warp),g.pin,{x:stamp(raw.x-normal.x),y:stamp(raw.y-normal.y)},!!g.cornersOnly)};
    }else if(g.stroke){
      const next={...g.stroke,points:[...g.stroke.points,unwarpPoint(local(p,l,g.aspect),l.warp)]};
      g.stroke=next;
      patch={strokes:[...l.strokes.slice(0,-1),next]};
    }else patch={x:g.origin.x+p.x-g.start.x,y:g.origin.y+p.y-g.start.y};
    commit(xs=>xs.map(v=>v.id===g.id?{...v,...patch}:v),false);
  };
  const captureGuide=()=>run(async()=>{
    if(!garmentGuide)return;
    const {url,...frame}=await garmentGuide();
    const mask={...makeLayer(url,`${frame.side[0].toUpperCase()+frame.side.slice(1)} garment mask`),scale:1,locked:true,reference:true,garment:frame};
    if(!guide&&layers.length>=30)throw Error('Remove a layer before adding a garment mask.');
    commit(xs=>[mask,...xs.filter(l=>!l.garment)]);
    setStatus('Garment mask added. Turn on Clip to garment for the layers that use it.');
  });
  const insertCopy=(original:ArtLayer)=> {
    if(layers.length>=30)return;
    const copy={...original,id:crypto.randomUUID(),name:original.name+' copy',x:original.x+24,y:original.y+24,group:undefined};
    commit(xs=>[...xs,copy]);
    setSelected(copy.id);
  };
  const removeLayer=(id:string)=>{
    commit(xs=>xs.filter(l=>l.id!==id));
    if(selected===id)setSelected(null);
  };
  const copyAll=()=>run(async()=>{
    const merged=await rasterize(layers,'Composite artwork',2048);
    setClipboard(merged);
    setStatus('Visible artwork copied');
  });
  const mergeDown=()=>run(async()=>{
    if(!current||!below||!editable)return;
    // Earlier layers supply any clipping masks without becoming part of the merge.
    const pair=layers.slice(0,currentIndex+1).map(l=>l.id===current.id||l.id===below.id?l:{...l,opacity:0});
    const merged=await rasterize(pair,`${below.name} + ${current.name}`,4096);
    commit(xs=>xs.flatMap(l=>l.id===current.id?[merged]:l.id===below.id?[]:[l]));
    setSelected(merged.id);
    setStatus('Layers merged');
  });
  const exportArt=(place:boolean)=>run(async()=>{
    setStatus('Rendering transparent 4K artwork…');
    const c=document.createElement('canvas');c.width=c.height=4096;
    await renderArtwork(c,history.current.current);
    const print=cropForGarment(c);
    if(place){
      const frame=history.current.current.find(l=>l.garment)?.garment;
      const image=frame?c:print;
      const applied=apply(await artworkPng(image),image.width/image.height,frame);
      setStatus(applied?(placed?'Garment artwork updated':'Added to garment'):'Remove a garment print before adding another');
    }else{
      await save(await artworkPng(c),'3D-Ghost-Model-Studio-Layered-Artwork-4K.png');
      setStatus('4096 × 4096 PNG saved');
    }
  });
  const range=(label:string,key:'scale'|'opacity'|'brightness'|'contrast'|'saturation'|'threshold'|'tintAmount'|'keyThreshold',min:number,max:number,step=1)=>current&&<label>{label} <output>{current[key]}</output><input type="range" min={min} max={max} step={step} value={current[key]} onPointerDown={()=>history.checkpoint()} onKeyDown={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))history.checkpoint();}} onChange={e=>update({[key]:Number(e.target.value)},false)}/></label>;
  const canvas = <canvas ref={canvasRef} width={ART_SIZE} height={ART_SIZE} aria-label="Artwork canvas" onPointerDown={e=>void pointerDown(e)} onPointerMove={pointerMove} onPointerUp={()=>gesture.current=null} onPointerCancel={()=>gesture.current=null}/>;
  return <section className={`artwork-composer ${expanded?'is-expanded':''}`} role={expanded?'dialog':undefined} aria-modal={expanded||undefined} aria-label="Layered artwork editor">
    <div className="composer-heading"><h3>Layered artwork editor</h3><button onClick={()=>setExpanded(!expanded)}>{expanded?'Close editor':'Open large editor'}</button></div>
    <p className="microcopy">Build a print with images, repeats, masks and color. Choose a layer before moving or brushing. Project saves keep every editable layer.</p>
    {expanded || !previewHost ? canvas : createPortal(canvas, previewHost)}
    <div className="composer-import"><label>Add image layers<input type="file" multiple disabled={busy} accept="image/png,image/jpeg,image/webp" onChange={e=>{const files=e.target.files;void run(()=>add(files));e.target.value='';}}/></label>
      {garmentGuide&&<button disabled={busy} onClick={()=>void captureGuide()}>{guide?'Update garment mask from current side':'Use garment as mask'}</button>}</div>
    <div className="composer-layers">{[...layers].reverse().map(l=><div key={l.id} className="composer-layer">
      <button className={selected===l.id?'is-active':''} onClick={()=>setSelected(l.id)}>{l.name}{l.group&&<small className="layer-group">{l.group}</small>}</button>
      <button aria-label={`Visibility ${l.name}`} aria-pressed={l.visible} onClick={()=>commit(xs=>xs.map(v=>v.id===l.id?{...v,visible:!v.visible}:v))}>{l.visible?'●':'○'}</button>
      {!l.garment&&<button aria-label={`Lock ${l.name}`} aria-pressed={l.locked} onClick={()=>commit(xs=>xs.map(v=>v.id===l.id?{...v,locked:!v.locked}:v))}>{l.locked?'Locked':'Lock'}</button>}
      <button aria-label={`Remove ${l.name}`} onClick={()=>removeLayer(l.id)}>×</button></div>)}</div>
    <div className="composer-controls"><div className="layer-actions"><button onClick={history.undo}>Undo</button><button onClick={history.redo}>Redo</button></div>
      <label>Text for a new layer<input ref={textInput} placeholder="Your lettering" maxLength={150}/></label><button onClick={addText}>Add text layer</button>
      <div className="layer-actions"><button disabled={!current||!!current.garment} onClick={()=>{if(current){setClipboard(current);setStatus('Layer copied');}}}>Copy layer</button>
        <button disabled={!editable} onClick={()=>{if(current){setClipboard(current);removeLayer(current.id);setStatus('Layer cut');}}}>Cut layer</button>
        <button disabled={busy||!layers.some(l=>l.visible&&!l.reference&&!l.garment)} onClick={()=>void copyAll()}>Copy visible</button>
        <button disabled={!clipboard||layers.length>=30} onClick={()=>{if(clipboard)insertCopy(clipboard);}}>Paste layer</button></div>
      {current&&!current.garment&&<fieldset className="composer-layer-settings" disabled={!editable||busy}><legend>Selected layer</legend>
      <label>Layer name<input value={current.name} maxLength={100} onChange={e=>update({name:e.target.value})}/></label>
      <label>Canvas tool<select value={tool} onChange={e=>setTool(e.target.value as CanvasTool)}><option value="move">Move layer</option><option value="distort">Distort corners</option><option value="warp">Warp mesh</option><option value="erase">Erase mask</option><option value="restore">Restore mask</option><option value="paint">Paint color</option></select></label>
      {(tool==='distort'||tool==='warp')&&<p className="microcopy">Drag a handle on the selected layer.</p>}
      {current.warp&&<button onClick={()=>update({warp:undefined})}>Reset warp</button>}
      {isBrush(tool)&&<><label>Brush size<input type="range" min="4" max="180" value={brushSize} onChange={e=>setBrushSize(Number(e.target.value))}/></label><button onClick={()=>update({strokes:[]})}>Clear brush strokes</button></>}
      <label>Paint and fill color<input type="color" value={brushColor} onChange={e=>setBrushColor(e.target.value)}/></label>
      <div className="layer-actions"><button onClick={()=>update({fill:brushColor})}>Fill layer</button>
        <button onClick={()=>update({cleared:true,fill:undefined,strokes:[]})}>Clear layer</button>
        {current.cleared&&<button onClick={()=>update({cleared:false})}>Restore source image</button>}</div>
      <label><input type="checkbox" checked={current.alphaLock!==false} onChange={e=>update({alphaLock:e.target.checked})}/> Lock transparent pixels</label>
      <label><input type="checkbox" checked={!!current.reference} onChange={e=>update({reference:e.target.checked})}/> Reference layer</label>
      {range('Scale','scale',.05,2,.01)}<label>Rotation (degrees)<input type="number" value={current.rotation} onChange={e=>update({rotation:Number(e.target.value)||0})}/></label>
      <div className="production-columns"><label>X position<input type="number" value={Math.round(current.x)} onChange={e=>update({x:Number(e.target.value)||0})}/></label><label>Y position<input type="number" value={Math.round(current.y)} onChange={e=>update({y:Number(e.target.value)||0})}/></label></div>
      {range('Opacity','opacity',0,1,.01)}<label>Blend mode<select value={current.blend} onChange={e=>update({blend:e.target.value as ArtLayer['blend']})}>{BLENDS.map(b=><option key={b}>{b}</option>)}</select></label>
      <label><input type="checkbox" checked={current.clip} onChange={e=>update({clip:e.target.checked})}/> Clip to layer below</label>
      {guide&&<label><input type="checkbox" checked={!!current.clipToGarment} onChange={e=>update({clipToGarment:e.target.checked})}/> Clip to garment</label>}
      <label><input type="checkbox" checked={current.mirror} onChange={e=>update({mirror:e.target.checked})}/> Flip horizontally</label>
      <div className="production-columns">{(['repeatX','repeatY'] as const).map((k,i)=><label key={k}>{i?'Repeat down':'Repeat across'}<input type="number" min="1" max="12" value={current[k]} onChange={e=>update({[k]:Math.max(1,Math.min(12,Math.round(Number(e.target.value)||1)))})}/></label>)}</div><label><input type="checkbox" checked={current.stagger} onChange={e=>update({stagger:e.target.checked})}/> Stagger alternating rows</label>
      <label>Remove flat background<select value={current.key} onChange={e=>update({key:e.target.value as ArtLayer['key']})}><option value="none">None</option><option value="white">White</option><option value="black">Black</option></select></label>{current.key!=='none'&&range('Background threshold','keyThreshold',0,255)}
      {range('Brightness','brightness',0,200)}{range('Contrast','contrast',0,200)}{range('Saturation','saturation',0,200)}{range('Black / white threshold (0 = off)','threshold',0,255)}<label><input type="checkbox" checked={current.invert} onChange={e=>update({invert:e.target.checked})}/> Invert colors</label><label>Color overlay<input type="color" value={current.tint} onChange={e=>update({tint:e.target.value})}/></label>{range('Color amount','tintAmount',0,1,.01)}
      <div className="layer-actions"><button onClick={()=>update({x:512,y:512})}>Center layer</button>
        <button disabled={layers.length>=30} onClick={()=>insertCopy(current)}>Duplicate</button>
        {[1,-1].map(delta=><button key={delta} onClick={()=>commit(xs=>{const i=xs.findIndex(l=>l.id===current.id),j=i+delta;if(j<0||j>=xs.length||xs[j].garment)return xs;const result=[...xs];[result[i],result[j]]=[result[j],result[i]];return result;})}>{delta>0?'Move forward':'Move backward'}</button>)}
        <button disabled={!below||!current.visible||!!current.reference} onClick={()=>void mergeDown()}>Merge down</button>
        <button disabled={!below} onClick={()=>{if(below){const group=below.group||current.group||below.name.slice(0,90)+' group';
          commit(xs=>xs.map(l=>l.id===below.id||l.id===current.id?{...l,group}:l));}}}>Group with layer below</button>
        {current.group&&<><button onClick={()=>commit(xs=>xs.map(l=>l.group===current.group?{...l,visible:!current.visible}:l))}>Toggle group visibility</button>
          <button onClick={()=>update({group:undefined})}>Remove from group</button></>}
      </div></fieldset>}
    </div>
    <div className="layer-actions"><button disabled={busy||!layers.length} onClick={()=>void exportArt(true)}>{placed?'Update placed artwork':'Place on garment'}</button><button disabled={busy||!layers.length} onClick={()=>void exportArt(false)}>Export transparent 4K PNG</button><button disabled={busy} onClick={()=>void run(async()=>{await save(new Blob([JSON.stringify(await snapshot())],{type:'application/json'}),'3D-Ghost-Model-Studio-Editable-Layered-Artwork.json');setStatus('Editable artwork saved');})}>Save editable layers</button><button disabled={busy} onClick={()=>projectInput.current?.click()}>Open editable layers</button></div>
    <input ref={projectInput} className="visually-hidden" type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];if(f)void run(async()=>{if(f.size>150*1024*1024)throw Error('Project exceeds 150 MB');await loadProject(JSON.parse(await f.text()));setStatus('Editable artwork loaded');});e.target.value='';}}/>
    <p role="status" className="microcopy">{status}</p>
  </section>;
}

async function rasterize(layers:ArtLayer[],name:string,resolution:number) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=resolution;
  await renderArtwork(canvas,layers);
  return {...makeLayer(canvas.toDataURL('image/png'),name),scale:1};
}
