'use client';
import {useImperativeHandle,useRef,useState,type MouseEvent,type PointerEvent,type Ref} from 'react';
import {readFileData,useEditorHistory,type WorkspaceHandle} from './editor-history';
import {createDraft,parseDraft,edgePoints,isJacketDraft,DRAFT_STYLES,DEFAULT_PHYSICS,type DraftPiece,type DraftPoint,type DraftProject,type DraftStyle} from './pattern-engine';
import DraftPreview,{type DraftPreviewHandle} from './draft-preview';
import {draftSvg} from './pattern-svg';
import PatternAuthoring from './pattern-authoring';
import { CLEARANCE_BANDS } from './draft-clearance';
export type PatternWorkspaceHandle=WorkspaceHandle&{open:()=>void};
type Props={save:(blob:Blob,name:string)=>Promise<unknown>;onDraft?:(blob:Blob,name:string,draft:DraftProject)=>void;ref?:Ref<PatternWorkspaceHandle>;onDirty?:()=>void;previewEnabled:boolean;studioColors?:{color:string;stitch:string}};
const SEAM_COLORS=['#1677b8','#c43d59','#7d55b6','#16866a','#c56b16','#5c7199','#9a6b18','#a94b8d'];
function curvePoint(piece:DraftPiece,edge:number) {
  const a=piece.points[edge], b=piece.points[(edge+1)%piece.points.length];
  const length=Math.max(.001,Math.hypot(b.x-a.x,b.y-a.y));
  const x=(a.x+b.x)*.5,y=(a.y+b.y)*.5, nx=(a.y-b.y)/length, ny=(b.x-a.x)/length;
  const bend=piece.curves?.[edge]??0;
  return {x,y,nx,ny,handleX:x+nx*bend,handleY:y+ny*bend};
}
function edgeLength(piece:DraftPiece,edge:number) {
  const points=edgePoints(piece,edge);
  return points.slice(1).reduce((sum,point,index)=>sum+point.distanceTo(points[index]),0);
}
export default function PatternDraftWorkspace({save,onDraft,ref,onDirty,previewEnabled,studioColors}:Props){
  const h=useEditorHistory(()=>createDraft()),d=h.value;
  const [expanded,setExpanded]=useState(true),[selected,setSelected]=useState('back'),[edge,setEdge]=useState(0),[first,setFirst]=useState<{id:string;edge:number}|null>(null),[reverse,setReverse]=useState(true),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[arranging,setArranging]=useState(false);
  const [drawing, setDrawing] = useState<DraftPoint[] | null>(null);
  const [measurements, setMeasurements] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [fitMap, setFitMap] = useState(false);
  const [narrowView, setNarrowView] = useState<'pattern'|'fit'>('fit');
  const preview=useRef<DraftPreviewHandle>(null),svg=useRef<SVGSVGElement>(null),drag=useRef<{id:string;index:number;kind:'corner'|'curve'}|null>(null);
  const p=d.pieces.find(x=>x.id===selected)||d.pieces[0];
  const firstPiece=first&&d.pieces.find(piece=>piece.id===first.id);
  const comparing=firstPiece&&first&&first.edge<firstPiece.points.length&&edge<p.points.length&&!(first.id===p.id&&first.edge===edge);
  const startLength=comparing?edgeLength(firstPiece,first.edge):0;
  const endLength=comparing?edgeLength(p,edge):0;
  const seamDifference=Math.abs(startLength-endLength)/Math.max(.001,startLength,endLength)*100;
  const commit=(next:DraftProject,record=true)=>{try{h.update(parseDraft(next),record);onDirty?.();return true;}catch(e){setStatus(e instanceof Error?e.message:'Invalid draft');return false;}};
  const patch=(value:Partial<typeof p>)=>commit({...d,pieces:d.pieces.map(x=>x.id===p.id?{...x,...value}:x)});
  const regenerate=(settings:Partial<DraftProject>)=>{commit(createDraft(settings.style||d.style,{...d,...settings,topstitchEdges:undefined}));setFirst(null);setEdge(0);setStatus('Template rebuilt. Undo restores manual edits.');};
  useImperativeHandle(ref,()=>({open:()=>setExpanded(true),snapshot:async()=>h.current.current,validate:async x=>{parseDraft(x);},load:async x=>{h.reset(parseDraft(x));setFirst(null);setEdge(0);},reset:()=>h.reset(createDraft())}));
  const run=async(fn:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);try{await fn();}catch(e){setStatus(e instanceof Error?e.message:'Operation failed');}finally{setBusy(false);}};
  const w=Math.max(210,...d.pieces.map(x=>x.layout[0]+Math.max(...x.points.map(v=>v.x))+10)),height=Math.max(180,...d.pieces.map(x=>x.layout[1]+Math.max(...x.points.map(v=>v.y))+10));
  const path=(piece:typeof p)=>piece.points.flatMap((_,i)=>edgePoints(piece,i).slice(0,-1)).map(v=>`${v.x},${v.y}`).join(' ');
  const addDrawPoint = (event: MouseEvent<SVGSVGElement>) => {
    const matrix = svg.current?.getScreenCTM();
    if (!drawing || !matrix) return;
    if (drawing.length >= 80) { setStatus('Finish the outline or remove a point.'); return; }
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const precision = event.shiftKey ? 1 : 10;
    const next = { x: Math.round(local.x * precision) / precision, y: Math.round(local.y * precision) / precision };
    const last = drawing.at(-1);
    if (!last || Math.hypot(next.x - last.x, next.y - last.y) >= .1) setDrawing([...drawing, next]);
  };
  const finishOutline = () => {
    if (!drawing || drawing.length < 3) return;
    const left = Math.min(...drawing.map(point => point.x)), top = Math.min(...drawing.map(point => point.y));
    const id = crypto.randomUUID();
    if (commit({ ...d, pieces: [...d.pieces, { id, name: `Drawn panel ${d.pieces.length + 1}`,
      points: drawing.map(point => ({ x: point.x - left, y: point.y - top })), layout: [left, top],
      placement: 'front', offset: [0, 0, .06], pinned: [] }] })) {
      setSelected(id); setEdge(0); setDrawing(null); setStatus('Panel created. Select its edges to sew it.');
    }
  };
  const loadReference = async (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      throw Error('Choose a PNG, JPG, or WebP reference under 10 MB.');
    }
    commit({ ...h.current.current, reference: { url: await readFileData(file), width: 124, x: 0, y: 0, opacity: .35 } });
  };
  const useBodyReference=()=>{
    const guide=preview.current?.bodyReference();
    if(!guide)throw Error('Open the fitting preview first.');
    const xs=p.points.map(point=>point.x);
    const x=p.layout[0]+(Math.max(...xs)+Math.min(...xs))*.5-guide.width*.5;
    const y=p.layout[1]-guide.width*.18;
    commit({...d,reference:{...guide,x:Math.round(x*10)/10,y:Math.round(y*10)/10,opacity:.45}});
    setStatus('Mannequin outline added to the pattern grid.');
  };
  const beginDrag = (event: PointerEvent<SVGElement>,id:string,index:number,kind:'corner'|'curve') => {
    if(drawing)return;
    event.stopPropagation();
    h.checkpoint();
    drag.current={id,index,kind};
    svg.current?.setPointerCapture(event.pointerId);
  };
  const dragPattern = (event:PointerEvent<SVGSVGElement>) => {
    const gesture=drag.current,matrix=svg.current?.getScreenCTM();
    if(!gesture||!matrix)return;
    const screenPoint=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    const next=h.current.current, part=next.pieces.find(piece=>piece.id===gesture.id);
    if(!part)return;
    const x=screenPoint.x-part.layout[0],y=screenPoint.y-part.layout[1];
    const index=gesture.index;
    let edited:DraftPiece;
    if(gesture.kind==='curve'){
      const {x:midX,y:midY,nx,ny}=curvePoint(part,index);
      const bend=Math.min(15,Math.max(-15,Math.round(((x-midX)*nx+(y-midY)*ny)*10)/10));
      edited={...part,curves:{...part.curves,[index]:bend}};
    }else edited={...part,points:part.points.map((v,i)=>i===index?{x:Math.round(x*10)/10,y:Math.round(y*10)/10}:v)};
    commit({...next,pieces:next.pieces.map(piece=>piece.id===edited.id?edited:piece)},false);
  };
  const sew=()=>{if(!first){setFirst({id:p.id,edge});setStatus('Select another edge, then finish pairing.');return;}if(first.id===p.id&&first.edge===edge){setStatus('Choose a different edge.');return;}commit({...d,seams:[...d.seams,{id:crypto.randomUUID(),a:first.id,edgeA:first.edge,b:p.id,edgeB:edge,reverse}]});setFirst(null);setStatus('Seam paired. Run drape to sew the edges.');};
  const resetTemplate = () => {
    const next = createDraft(d.style, { color: d.color, stitch: d.stitch, reference: d.reference });
    commit(next);
    setSelected(next.pieces[0]?.id ?? 'front');
    setEdge(0);
    setFirst(null);
    setDrawing(null);
    setArranging(false);
    setExpanded(true);
    setStatus(`${d.style} template reset`);
  };
  const movePanel=(id:string,delta?:[number,number,number])=>{
    setSelected(id);
    setEdge(0);
    setFirst(null);
    if(!delta)return;
    const next=h.current.current;
    commit({...next,pieces:next.pieces.map(piece=>piece.id===id?
      {...piece,offset:piece.offset.map((axis,i)=>Math.min(2,Math.max(-2,axis+delta[i]))) as [number,number,number]}:piece)});
  };
  const useInStudio=()=>void run(async()=>{
    if(!preview.current)throw Error('Wait for the fitting preview to load.');
    onDraft?.(await preview.current.exportGlb(),`${d.style}-Sewn-Draft.glb`,d);
    setExpanded(false);
  });
  return <section className={`pattern-workspace ${expanded?'is-expanded':''}`} role={expanded?'dialog':undefined} aria-modal={expanded||undefined} aria-label="Pattern drafting workspace"
    onKeyDown={event=>{if(expanded&&event.key==='Escape'){event.stopPropagation();setExpanded(false);}}}>
    <div className="composer-heading draft-heading"><h3>Pattern &amp; seams</h3><div className="draft-heading-actions">
      {expanded&&onDraft&&<button className="primary-action" disabled={busy} onClick={useInStudio}>Use in main studio</button>}
      <button onClick={()=>setExpanded(!expanded)}>{expanded?'Close pattern & seams':'Open pattern & seams'}</button>
    </div></div>
    <div className="draft-setup"><div className="draft-actions draft-base-picks" aria-label="Template actions">
      <button type="button" onClick={resetTemplate}>Reset {d.style.toLowerCase()} template</button>
    </div></div>
    <details className="draft-instructions"><summary>How to edit patterns and sew</summary>
      <ol><li>Select pattern edges to pair a seam or place topstitching.</li>
        <li>Run drape and turn on Body clearance to inspect ease from the front, side, and back.</li><li>Choose “Use in main studio” to apply fabric, color, and artwork.</li></ol>
    </details>
    {expanded&&<div className="draft-actions draft-toolbar" aria-label="Drape controls"><strong>Drape</strong><button className="primary-action" onClick={()=>{setArranging(false);preview.current?.simulate(true);}}>Sew &amp; run drape</button><button onClick={()=>preview.current?.simulate(false)}>Pause drape</button><button className={arranging?'selected':''} aria-pressed={arranging} onClick={()=>{const next=!arranging;setArranging(next);preview.current?.arrange(next);}}>{arranging?'Show sewn garment':'Arrange panels'}</button><button onClick={()=>{setArranging(false);preview.current?.reset();}}>Reset arrangement</button>
      <div className="draft-view-actions" aria-label="Preview angle">
        <button onClick={() => preview.current?.view('front')}>Front</button>
        <button onClick={() => preview.current?.view('side')}>Side</button>
        <button onClick={() => preview.current?.view('back')}>Back</button>
      </div>
      <label><input type="checkbox" checked={wireframe} onChange={e=>setWireframe(e.target.checked)}/> Cloth mesh</label>
      <label><input type="checkbox" disabled={arranging} checked={fitMap} onChange={e=>setFitMap(e.target.checked)}/> Body clearance</label>
    </div>}
    {expanded&&fitMap&&!arranging&&<div className="draft-clearance-legend" aria-label="Body clearance legend">
      <span>Estimated cloth-to-body distance</span>{CLEARANCE_BANDS.map(band=><span key={band.label}><i style={{background:band.color}}/>{band.label}</span>)}
    </div>}
    <div className="draft-actions drafting-tools draft-toolbar" aria-label="2D drafting tools">
      <strong>Pattern</strong>
      <button onClick={()=>{h.undo();onDirty?.();}}>Undo</button><button onClick={()=>{h.redo();onDirty?.();}}>Redo</button>
      <button onClick={() => { setDrawing(drawing ? null : []); if (!drawing){setNarrowView('pattern');setStatus('Click on the grid to draw a panel. Hold Shift to snap to centimetres.');} }}>
        {drawing ? 'Cancel outline' : 'Draw panel'}
      </button>
      {drawing && <><button disabled={!drawing.length} onClick={() => setDrawing(drawing.slice(0, -1))}>Remove last point</button>
        <button disabled={drawing.length < 3} onClick={finishOutline}>Finish panel</button></>}
      <label><input type="checkbox" checked={measurements} onChange={e=>setMeasurements(e.target.checked)}/> Edge lengths</label>
      <label>Trace reference<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
        const file=e.target.files?.[0]; e.target.value=''; if(file)void run(()=>loadReference(file));
      }}/></label>
      {expanded&&<button disabled={busy} onClick={()=>void run(async()=>useBodyReference())}>Trace mannequin on grid</button>}
      {d.reference && <button onClick={()=>commit({...d,reference:undefined})}>Remove reference</button>}
    </div>
    {d.reference && <div className="draft-actions drafting-tools">
      {(['x','y','width','opacity'] as const).map(key=><label key={key}>{key==='x'?'Reference X (cm)':key==='y'?'Reference Y (cm)':key==='width'?'Reference width (cm)':'Reference opacity'}
        <input type="number" value={d.reference?.[key]} step={key==='opacity'?.05:1}
          onChange={e=>{if(e.target.value!==''&&d.reference)commit({...d,reference:{...d.reference,[key]:e.target.valueAsNumber}});}}/>
      </label>)}
    </div>}
    <p role="status" className="microcopy draft-status">{status}</p>
    {comparing&&<p role="status" className="draft-seam-lengths">{firstPiece.name} edge {first.edge+1} {startLength.toFixed(1)} cm · {p.name} edge {edge+1} {endLength.toFixed(1)} cm · {seamDifference.toFixed(1)}% difference{seamDifference>3?' · adjust the lengths or set Gather/Ease in Sewing audit':''}</p>}
    {expanded&&<div className="draft-narrow-views" role="group" aria-label="Draft workspace view">
      <button aria-pressed={narrowView==='pattern'} onClick={()=>setNarrowView('pattern')}>2D pattern</button>
      <button aria-pressed={narrowView==='fit'} onClick={()=>setNarrowView('fit')}>3D preview</button>
    </div>}
    <div className="draft-views" data-narrow-pane={narrowView}><svg ref={svg} viewBox={`0 0 ${w} ${height}`} aria-label="2D pattern panel editor" className={drawing?'is-drawing':undefined} onClick={addDrawPoint}
      onPointerMove={dragPattern} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
    <defs><pattern id="draft-grid" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M 5 0 L 0 0 0 5" fill="none" stroke="#dedacf" strokeWidth=".18"/></pattern>{SEAM_COLORS.map((color,i)=><marker key={color} id={`seam-arrow-${i}`} markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto"><path d="M0,0 L4,2 L0,4 Z" fill={color}/></marker>)}</defs>
    <rect width={w} height={height} fill="url(#draft-grid)"/>
    {d.reference&&<image href={d.reference.url} x={d.reference.x} y={d.reference.y} width={d.reference.width} height={d.reference.width} opacity={d.reference.opacity} pointerEvents="none"/>}
    {d.pieces.map(piece => (
      <g key={piece.id} transform={`translate(${piece.layout})`} className={drawing?'drawing-background':undefined} onClick={() => { if(!drawing){setSelected(piece.id);setEdge(0);} }}>
        <polygon points={path(piece)} fill={piece.id === p.id ? '#e2eaaa' : '#e6e2d9'} fillOpacity={d.reference?.url ? .78 : 1} stroke="#454538" strokeWidth=".4"/>
        <text x={piece.points[0].x} y={piece.points[0].y - 2} fontSize="2.5">{piece.name}</text>
        {piece.points.map((_, index) => {
          const points = edgePoints(piece, index);
          const outline = points.map(v => `${v.x},${v.y}`).join(' ');
          const pairing = d.seams.findIndex(seam =>
            (seam.a === piece.id && seam.edgeA === index) || (seam.b === piece.id && seam.edgeB === index));
          const color = pairing >= 0 ? SEAM_COLORS[pairing % SEAM_COLORS.length] : '#454538';
          const chosen = (piece.id === p.id && index === edge) || (first?.id === piece.id && first.edge === index);
          const select = () => { setSelected(piece.id); setEdge(index); };
          return <g key={index}>
            {(pairing >= 0 || chosen) && <polyline points={outline} fill="none"
              stroke={chosen ? '#cd5132' : color} strokeWidth={chosen ? '1.25' : '.65'}
              strokeDasharray={chosen ? undefined : '1.4 .8'}
              markerEnd={pairing >= 0 ? `url(#seam-arrow-${pairing % SEAM_COLORS.length})` : undefined}/>}
            <polyline points={outline} fill="none" className="pattern-edge-control" role="button" tabIndex={0}
              aria-label={`${piece.name}, edge ${index + 1}`} aria-pressed={piece.id === p.id && index === edge}
              onClick={e => { if(!drawing){e.stopPropagation();select();} }}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(); } }}/>
            {measurements&&piece.id===p.id&&<text x={points[Math.floor(points.length / 2)].x} y={points[Math.floor(points.length / 2)].y-1.3}
              textAnchor="middle" fontSize="2.2" fill="#504333" pointerEvents="none">
              {points.slice(1).reduce((sum,point,i)=>sum+point.distanceTo(points[i]),0).toFixed(1)} cm
            </text>}
          </g>;
        })}
        {piece.id === p.id && !drawing && piece.points.map((point, index) => (
          <circle key={index} cx={point.x} cy={point.y} r="1.25" fill={p.pinned.includes(index) ? '#bc563b' : '#769222'}
            onClick={e => e.stopPropagation()} onPointerDown={e => beginDrag(e,piece.id,index,'corner')}/>
        ))}
        {piece.id===p.id&&!drawing&&(()=>{
          const index=Math.min(edge,piece.points.length-1), {x,y,handleX,handleY}=curvePoint(piece,index);
          return <g><line x1={x} y1={y} x2={handleX} y2={handleY} stroke="#a35130" strokeDasharray="1" strokeWidth=".4" pointerEvents="none"/>
            <rect x={handleX-1.05} y={handleY-1.05} width="2.1" height="2.1" fill="#f6e7b0" stroke="#a35130" strokeWidth=".5"
              style={{cursor:'move'}} aria-label="Drag selected edge curve" onClick={e=>e.stopPropagation()} onPointerDown={e=>beginDrag(e,piece.id,index,'curve')}>
              <title>Drag to adjust edge curve</title></rect></g>;
        })()}
      </g>
    ))}
    {drawing&&<g pointerEvents="none"><polyline points={drawing.map(point=>`${point.x},${point.y}`).join(' ')} fill="none" stroke="#90642b" strokeWidth=".7" strokeDasharray="2 1"/>
      {drawing.map((point,index)=><circle key={index} cx={point.x} cy={point.y} r="1.4" fill="#90642b"/>)}</g>}
    </svg>{expanded&&previewEnabled&&<DraftPreview project={d} ref={preview} onStatus={setStatus} wireframe={wireframe} fitMap={fitMap} arranging={arranging} onPanelMove={movePanel}/>}</div>
    <PatternAuthoring draft={d} piece={p} edge={Math.min(edge,p.points.length-1)} change={commit} select={id=>{setSelected(id);setEdge(0);setFirst(null);}}/>
    <div className="draft-controls"><fieldset><legend>Template & fabric</legend><label>Garment<select value={d.style} onChange={e=>{
      const next = createDraft(e.target.value as DraftStyle, { color: d.color, stitch: d.stitch, avatar: d.avatar, reference: d.reference });
      commit(next); setFirst(null); setDrawing(null); setEdge(0); setSelected(next.pieces[0].id);
      setStatus(`Preparing ${next.style.toLowerCase()} template…`);
    }}>{DRAFT_STYLES.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Fabric weight (GSM)<input type="number" min="80" max="1000" value={d.fabricGsm} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=80&&n<=1000)commit({...d,fabricGsm:n});}}/></label>
    {studioColors && <button onClick={() => commit({ ...d, ...studioColors })}>Use studio fabric and thread colors</button>}
    <label>Bending resistance <output>{Math.round((d.physics?.bending ?? Math.max(.15, Math.min(.9, (d.fabricGsm - 110) / 510))) * 100)}%</output>
      <input type="range" min="0" max="1" step=".01" value={d.physics?.bending ?? Math.max(.15, Math.min(.9, (d.fabricGsm - 110) / 510))}
        onChange={e => commit({ ...d, physics: { ...DEFAULT_PHYSICS, ...d.physics, bending: e.target.valueAsNumber } })}/>
    </label>
    {d.style==='Crewneck'&&<label>Distressed cuffs and hem<input type="range" min="0" max="1" step=".05" value={d.distress??0} onChange={e=>commit({...d,distress:e.target.valueAsNumber})}/></label>}
    {isJacketDraft(d.style)&&<><label>Closure<select value={d.closure} onChange={e=>regenerate({closure:e.target.value as DraftProject['closure']})}>{['none','buttons','zip'].map(s=><option key={s}>{s}</option>)}</select></label><label>Opening<input type="range" min="0" max="1" step=".05" value={d.opening} onChange={e=>regenerate({opening:Number(e.target.value)})}/></label><label>Pockets<select value={d.pockets} onChange={e=>regenerate({pockets:e.target.value as DraftProject['pockets']})}>{['none','left','right','both'].map(s=><option key={s}>{s}</option>)}</select></label><label><input type="checkbox" checked={d.flaps} onChange={e=>regenerate({flaps:e.target.checked})}/>Pocket flaps</label></>}
    <label>Garment color<input type="color" value={d.color} onChange={e=>commit({...d,color:e.target.value})}/></label><label>Stitch color<input type="color" value={d.stitch} onChange={e=>commit({...d,stitch:e.target.value})}/></label><label>Cloth stiffness<input type="range" min=".1" max="1" step=".01" value={d.stiffness} onChange={e=>commit({...d,stiffness:Number(e.target.value)})}/></label><label><input type="checkbox" checked={d.avatar} onChange={e=>commit({...d,avatar:e.target.checked})}/>Show internal body collider</label></fieldset>
    <fieldset><legend>Physical cloth & collision</legend><p className="microcopy">These values control the simulation itself. They do not resize the pattern or alter artwork.</p><label>Collision thickness (mm)<input type="number" min="1" max="20" step=".5" value={(d.physics||DEFAULT_PHYSICS).thicknessMm} onChange={e=>commit({...d,physics:{...DEFAULT_PHYSICS,...d.physics,thicknessMm:e.target.valueAsNumber}})}/></label><label>Surface friction<input type="range" min="0" max="1" step=".05" value={(d.physics||DEFAULT_PHYSICS).friction} onChange={e=>commit({...d,physics:{...DEFAULT_PHYSICS,...d.physics,friction:Number(e.target.value)}})}/></label><label>Damping<input type="range" min="0" max=".2" step=".005" value={(d.physics||DEFAULT_PHYSICS).damping} onChange={e=>commit({...d,physics:{...DEFAULT_PHYSICS,...d.physics,damping:Number(e.target.value)}})}/></label><label>Solver substeps<input type="number" min="1" max="8" step="1" value={(d.physics||DEFAULT_PHYSICS).substeps} onChange={e=>commit({...d,physics:{...DEFAULT_PHYSICS,...d.physics,substeps:e.target.valueAsNumber}})}/></label><label><input type="checkbox" checked={(d.physics||DEFAULT_PHYSICS).selfCollision} onChange={e=>commit({...d,physics:{...DEFAULT_PHYSICS,...d.physics,selfCollision:e.target.checked}})}/>Prevent cloth layers from passing through each other</label></fieldset>
    <fieldset><legend>Panel & edge</legend><label>Panel<select value={p.id} onChange={e=>{setSelected(e.target.value);setEdge(0);}}>{d.pieces.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Name<input value={p.name} onChange={e=>patch({name:e.target.value})}/></label>
    <label>Arrange panel as<select value={p.placement} onChange={e=>patch({placement:e.target.value})}>{['front','back','left-sleeve','right-sleeve','left-hood','right-hood','collar','left-pocket','right-pocket','left-front','left-back','right-front','right-back'].map(v=><option key={v}>{v}</option>)}</select></label>
    {(['x','y'] as const).map(axis=><label key={axis}>Selected edge start {axis.toUpperCase()} (cm)<input type="number" min="-250" max="250" step=".1" value={p.points[Math.min(edge,p.points.length-1)][axis]} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&Math.abs(n)<=250)patch({points:p.points.map((v,i)=>i===Math.min(edge,p.points.length-1)?{...v,[axis]:n}:v)});}}/></label>)}
    <label>Edge<select value={Math.min(edge,p.points.length-1)} onChange={e=>setEdge(Number(e.target.value))}>{p.points.map((_,i)=><option key={i} value={i}>{i+1}</option>)}</select></label><label>Curve offset (cm)<input type="number" min="-15" max="15" step=".5" value={p.curves?.[edge]||0} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&Math.abs(n)<=15)patch({curves:{...p.curves,[edge]:n}});}}/></label><label><input type="checkbox" checked={reverse} onChange={e=>setReverse(e.target.checked)}/>Reverse paired edge</label><button onClick={sew}>{first?'Finish seam pairing':'Start seam pairing'}</button>{first&&<button onClick={()=>setFirst(null)}>Cancel pairing</button>}<button onClick={()=>commit({...d,seams:d.seams.filter(s=>!(s.a===p.id&&s.edgeA===edge)&&!(s.b===p.id&&s.edgeB===edge))})}>Unsew selected edge</button>
    {(['X','Y','Z'] as const).map((k,i)=><label key={k}>3D offset {k} (cm)<input type="number" min="-200" max="200" step="1" value={Math.round(p.offset[i]*100)} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&Math.abs(n)<=200)patch({offset:p.offset.map((v,j)=>j===i?n/100:v) as [number,number,number]});}}/></label>)}
    <label>Pin vertex<select value="" onChange={e=>{const i=Number(e.target.value);patch({pinned:p.pinned.includes(i)?p.pinned.filter(v=>v!==i):[...p.pinned,i]});}}><option value="">Choose vertex to toggle</option>{p.points.map((_,i)=><option key={i} value={i}>{i+1}{p.pinned.includes(i)?' (pinned)':''}</option>)}</select></label></fieldset></div>
    <div className="draft-actions draft-toolbar" aria-label="Pattern and fit files"><strong>Files</strong><button disabled={busy} onClick={()=>void run(()=>save(new Blob([draftSvg(d)],{type:'image/svg+xml'}),`Threadlab-${d.style.replaceAll(' ','-')}-Full-Scale-Pattern.svg`))}>Export pattern SVG</button><button disabled={busy} onClick={()=>void run(()=>save(new Blob([JSON.stringify(d)],{type:'application/json'}),`Threadlab-${d.style.replaceAll(' ','-')}-Editable-Draft.json`))}>Save draft</button><label>Open draft<input type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(async()=>{commit(parseDraft(JSON.parse(await f.text())));setFirst(null);setEdge(0);setStatus('Draft opened');});}}/></label>{expanded&&<><button disabled={busy} onClick={()=>void run(async()=>{if(!preview.current)throw Error('Wait for the fitting preview to load.');await save(await preview.current.exportGlb(),`Threadlab-${d.style.replaceAll(' ','-')}-Sewn-Draft.glb`);setStatus('Single garment GLB saved');})}>Export garment GLB</button><button disabled={busy} onClick={()=>void run(async()=>{if(!preview.current)throw Error('Wait for the fitting preview to load.');await save(await preview.current.snapshot(),`Threadlab-${d.style.replaceAll(' ','-')}-Draft-4K.png`);})}>Export 4K preview</button></>}</div>
  </section>;
}
