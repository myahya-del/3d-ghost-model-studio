'use client';
import {useState,useRef,useImperativeHandle,useMemo,useLayoutEffect,type Ref} from 'react';
import {readFileData,type WorkspaceHandle} from './editor-history';
import type {Construction} from './garment-library';
import FormFabricWorkspace from './formfabric-workspace';
import {HOODIE_BLOCK_SIZE,HOODIE_US_SIZES,type HoodieSize} from './hoodie-sizing';
import { illustratedTechPack, readCallouts, readSwatch, TECH_PACK_VIEWS, type DecorationSpec, type TechPackCallout, type TechPackImages, type TechPackSwatch, type TechPackView } from './tech-pack';

import { PATTERNS, PATTERN_GROUPS, patternImage } from './repeat-patterns';

type Measure={name:string;base:number;grade:number;aboveGrade?:number;tolerance:number};
type Material={item:string;spec:string;quantity:number;unit:string};
const initialMeasures:Measure[]=[{name:'Chest circumference',base:116,grade:4,tolerance:1},{name:'Body length',base:70,grade:2,tolerance:1},{name:'Shoulder width',base:49.5,grade:1.5,tolerance:.5},{name:'Sleeve length',base:63,grade:1,tolerance:.5}];
const sizes=HOODIE_US_SIZES;
const blockIndex=sizes.indexOf(HOODIE_BLOCK_SIZE);
const measureFor=(measure:Measure,size:HoodieSize)=>{
  const steps=sizes.indexOf(size)-blockIndex;
  return measure.base+steps*(steps>0 ? measure.aboveGrade??measure.grade : measure.grade);
};
const validMeasure=(m:Measure)=>m&&typeof m.name==='string'&&[m.base,m.grade,m.tolerance,m.aboveGrade??0].every(Number.isFinite);
const toLargeMeasures=(rows:Measure[],block?:string)=>block===HOODIE_BLOCK_SIZE?rows:rows.map(m=>({...m,base:m.base+m.grade}));
const csv=(rows:unknown[][])=>rows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');
type Props={garment:string;composition:string;color:string;stitch:string;construction:Construction;setConstruction:(v:Construction)=>void;configurable:boolean;
  save:(blob:Blob,name:string)=>Promise<unknown>;snapshot:()=>Promise<string>;garmentViews?:()=>Promise<TechPackImages>;decorationSpecs?:()=>DecorationSpec[];onPattern:(url:string,name:string,solidColor?:string)=>void};

export type ProductionHandle=WorkspaceHandle&{openBuilder:()=>void};
export default function ProductionStudio({ref:workspaceRef,...p}:Props & {ref?:Ref<ProductionHandle>;onGarment:(file:File)=>void;onDirty?:()=>void;active:boolean;onPatternOpenChange?:(open:boolean)=>void;articleSelector?:React.ReactNode}){
  const archivedDraft=useRef<unknown>(null);
  const manualSizeChart=useRef(false);
  const [tab,setTab]=useState('Design');
  const patternEditorOpen = p.active && tab === 'Patterns';
  useLayoutEffect(() => { p.onPatternOpenChange?.(patternEditorOpen); }, [p.onPatternOpenChange, patternEditorOpen]);
  const [name,setName]=useState('Untitled garment');const [code,setCode]=useState('TL-001');
  const [notes,setNotes]=useState('');const [gsm,setGsm]=useState(240);
  const [measures,setMeasures]=useState<Measure[]>(initialMeasures);
  const [bom,setBom]=useState<Material[]>([{item:'Shell fabric',spec:'Confirm consumption with sample maker',quantity:1.5,unit:'m'},{item:'Sewing thread',spec:'Matching thread',quantity:1,unit:'spool'}]);
  const [pattern,setPattern]=useState('Solid');const [ink,setInk]=useState('#282820');const [base,setBase]=useState('#f2eedf');
  const patternPreview = useMemo(() => typeof document === 'undefined' ? '' : patternImage(pattern, ink, base), [pattern, ink, base]);
  const [status,setStatus]=useState('');const [selectedSize,setSelectedSize]=useState<HoodieSize>(HOODIE_BLOCK_SIZE);
  const [views,setViews]=useState<TechPackImages>({});
  const [callouts,setCallouts]=useState<TechPackCallout[]>([]);
  const [swatch,setSwatch]=useState<TechPackSwatch>();
  const [view,setView]=useState<TechPackView>('front'),[pinLabel,setPinLabel]=useState('');
  const [viewBusy,setViewBusy]=useState(false);
  const [unit,setUnit]=useState('cm');const factor=unit==='in'?1/2.54:1;
  const state=()=>({name,code,notes,gsm,measures,bom,pattern,ink,base,unit,selectedSize,callouts,swatch,
    measurementBlock:HOODIE_BLOCK_SIZE,manualSizeChart:manualSizeChart.current});
  const validate=async(data:unknown)=>{const v=data as ReturnType<typeof state>&{draft:unknown};if(!v||typeof v.name!=='string'||typeof v.code!=='string'||typeof v.notes!=='string'||!Number.isFinite(v.gsm)||v.gsm<=0||!Array.isArray(v.measures)||!v.measures.every(validMeasure)||!Array.isArray(v.bom)||!v.bom.every(b=>typeof b.item==='string'&&typeof b.spec==='string'&&typeof b.unit==='string'&&Number.isFinite(b.quantity)))throw Error('Invalid production workspace');if(!['cm','in'].includes(v.unit)||!sizes.includes(v.selectedSize)||!PATTERNS.includes(v.pattern as typeof PATTERNS[number])||![v.ink,v.base].every(c=>/^#[\da-f]{6}$/i.test(c)))throw Error('Invalid production settings');readCallouts(v.callouts);readSwatch(v.swatch);};
  useImperativeHandle(workspaceRef,()=>({openBuilder:()=>setTab('Patterns'),
    snapshot:async()=>({...state(),draft:archivedDraft.current}),validate,load:async data=>{await validate(data);const v=data as ReturnType<typeof state>&{draft:unknown};setName(v.name);setCode(v.code);setNotes(v.notes);setGsm(v.gsm);setMeasures(toLargeMeasures(v.measures,v.measurementBlock));manualSizeChart.current=v.manualSizeChart!==false;setBom(v.bom);setPattern(v.pattern);setInk(v.ink);setBase(v.base);setUnit(v.unit);setSelectedSize(v.selectedSize);setCallouts(readCallouts(v.callouts));setSwatch(readSwatch(v.swatch));setViews({});archivedDraft.current=v.draft??null;},reset:()=>{setName('Untitled garment');setCode('TL-001');setNotes('');setGsm(240);setMeasures(initialMeasures);manualSizeChart.current=false;setBom([{item:'Shell fabric',spec:'Confirm consumption with sample maker',quantity:1.5,unit:'m'}]);setPattern('Solid');setInk('#282820');setBase('#f2eedf');setUnit('cm');setSelectedSize(HOODIE_BLOCK_SIZE);setCallouts([]);setSwatch(undefined);setViews({});archivedDraft.current=null;setTab('Design');}}));
  const number=(value:number)=>Number((value*factor).toFixed(2));
  const rows=()=>measures.map(m=>[m.name,...sizes.map(size=>number(measureFor(m,size))),number(m.tolerance)]);
  const editMeasures=(change:(rows:Measure[])=>Measure[])=>{
    manualSizeChart.current=true;setMeasures(change);p.onDirty?.();
  };
  const change=(i:number,k:keyof Measure,v:string)=>editMeasures(ms=>ms.map((m,j)=>j===i?{...m,[k]:k==='name'?v:Number(v)}:m));
  const run=async(fn:()=>Promise<unknown>)=>{setStatus('Preparing export…');try{await fn();setStatus('Export saved');}catch(e){setStatus(e instanceof Error?e.message:'Export failed');}};
  const captureViews=async():Promise<TechPackImages>=>p.garmentViews?await p.garmentViews():{front:await p.snapshot()};
  const refreshViews=async()=>{
    setViewBusy(true);
    try { setViews(await captureViews());setStatus('Garment views updated'); }
    catch(error) { setStatus(error instanceof Error?error.message:'Could not capture garment views'); }
    finally { setViewBusy(false); }
  };
  const addCallout=(x:number,y:number)=>{
    if(callouts.length>=60||!pinLabel.trim())return;
    setCallouts([...callouts,{id:crypto.randomUUID(),view,label:pinLabel.trim(),x,y}]);
    setPinLabel('');
    p.onDirty?.();
  };
  const updateCallout=(id:string,patch:Partial<TechPackCallout>)=>{
    setCallouts(items=>items.map(item=>item.id===id?{...item,...patch}:item));
    p.onDirty?.();
  };
  const addSwatch=async(file:File)=>{
    try {
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>4*1024*1024)
        throw Error('Choose a PNG, JPG, or WebP swatch under 4 MB.');
      const image=new Image();
      image.src=await readFileData(file);
      await image.decode();
      setSwatch(readSwatch({url:image.src,name:file.name.slice(0,150)}));
      p.onDirty?.();
      setStatus('Fabric swatch added');
    } catch(error) { setStatus(error instanceof Error?error.message:'Could not read this fabric swatch'); }
  };
  const exportHtml=async()=>{
    const construction=p.configurable?[
      `Front closure ${p.construction.closure}`, `Pocket placement ${p.construction.pockets}`,
      p.construction.flap?'Pocket flaps':null, p.construction.pleats?'Front pleats':null,
    ].filter(Boolean).join(' · '):undefined;
    const decorations=p.decorationSpecs?.();
    const html=illustratedTechPack({title:name,style:p.garment,code,fabric:p.composition,gsm,shell:p.color,thread:p.stitch,notes,
      views:await captureViews(),callouts,swatch,construction,decorations,sizeUnit:unit,sizeColumns:['Measurement',...sizes,'Tolerance ±'],
      sizeRows:rows(),materials:bom.map(b=>[b.item,b.spec,b.quantity,b.unit])});
    await p.save(new Blob([html],{type:'text/html'}),`3D-Ghost-Model-Studio-${code.replace(/[^a-z0-9-]/gi,'-')}-Illustrated-Tech-Pack.html`);
  };
  const exportProject=()=>p.save(new Blob([JSON.stringify({schema:1,name,code,notes,gsm,measures,bom,callouts,swatch,
    measurementBlock:HOODIE_BLOCK_SIZE,construction:p.construction},null,2)],{type:'application/json'}),'3D-Ghost-Model-Studio-Production-Specifications.json');
  const importProject=async(file?:File)=>{if(!file)return;try{const d=JSON.parse(await file.text());if(d.schema!==1||!Array.isArray(d.measures)||!Array.isArray(d.bom))throw Error('Unsupported specification file');if(!d.measures.every(validMeasure))throw Error('Invalid measurements');if(!d.bom.every((b:Material)=>typeof b.item==='string'&&typeof b.spec==='string'&&typeof b.unit==='string'&&Number.isFinite(b.quantity)))throw Error('Invalid materials');const pins=readCallouts(d.callouts),sample=readSwatch(d.swatch);setName(String(d.name));setCode(String(d.code));setNotes(String(d.notes));setGsm(Number(d.gsm)||240);setMeasures(toLargeMeasures(d.measures,d.measurementBlock));manualSizeChart.current=true;setBom(d.bom);setCallouts(pins);setSwatch(sample);setStatus('Specifications loaded');}catch(e){setStatus(e instanceof Error?e.message:'Import failed');}};
  return <section className="production-studio"><h2>Design & production</h2><div className="segmented">{['Design','Patterns','Tech pack'].map(t=><button key={t} className={tab===t?'is-active':''} onClick={() => {
    setTab(t);
  }}>{t==='Patterns'?'Pattern & seams':t}</button>)}</div>
  {tab==='Design'?<>
    {p.articleSelector}
    <h3>Repeat-print library</h3>
    <label>Upload your own repeat pattern<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];if(!f)return;if(!['image/png','image/jpeg','image/webp'].includes(f.type)){setStatus('Choose a PNG, JPG or WebP image.');return;}if(f.size>25*1024*1024){setStatus('Choose a pattern smaller than 25 MB.');return;}const reader=new FileReader();reader.onload=()=>{const image=new Image();image.onload=()=>{p.onPattern(String(reader.result),f.name);setStatus('Pattern loaded with original colors. Adjust Texture Repeat to change its size.');};image.onerror=()=>setStatus('This image could not be decoded.');image.src=String(reader.result);};reader.onerror=()=>setStatus('Could not read the pattern file.');reader.readAsDataURL(f);e.target.value='';}}/></label>
    <p className="microcopy">PNG, JPG or WebP · original colors preserved · use a seamless tile for clean repeating edges.</p>
    <label>Pattern<select aria-label="Pattern" value={pattern} onChange={e=>setPattern(e.target.value)}>
      {PATTERN_GROUPS.map(group => <optgroup key={group.label} label={group.label}>
        {group.patterns.map(name => <option key={name}>{name}</option>)}
      </optgroup>)}
    </select></label>
    {patternPreview && <div className="repeat-pattern-swatch" role="img" aria-label={`${pattern} pattern preview`} style={{ backgroundImage: `url(${patternPreview})` }} />}
    <div className="production-columns"><label>Pattern ink<input type="color" value={ink} onChange={e=>setInk(e.target.value)}/></label><label>Base<input type="color" value={base} onChange={e=>setBase(e.target.value)}/></label></div>
    <button onClick={()=>p.onPattern(pattern==='Solid'?'':patternPreview,pattern,pattern==='Solid'?base:undefined)}>Apply repeat print</button>
    <p className="microcopy">Texture Repeat sets the print size.</p>
    <h3>Construction</h3>{!p.configurable?<p className="microcopy">Premade garments retain their modeled pockets, seams and closures. Record production changes in tech-pack notes.</p>:<>
    <label>Front closure<select value={p.construction.closure} onChange={e=>p.setConstruction({...p.construction,closure:e.target.value as Construction['closure']})}>{['none','buttons','zip'].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Pocket placement<select value={p.construction.pockets} onChange={e=>p.setConstruction({...p.construction,pockets:e.target.value as Construction['pockets']})}>{['none','left','right','both'].map(x=><option key={x}>{x}</option>)}</select></label>
    <label><input type="checkbox" checked={p.construction.flap} onChange={e=>p.setConstruction({...p.construction,flap:e.target.checked})}/> Pocket flaps</label><label><input type="checkbox" checked={p.construction.pleats} onChange={e=>p.setConstruction({...p.construction,pleats:e.target.checked})}/> Front pleat detail</label>
    {(['fit','length','sleeve'] as const).map(k=><label key={k}>{k} proportion <output>{p.construction[k].toFixed(2)}×</output><input type="range" min="0.75" max="1.3" step="0.01" value={p.construction[k]} onChange={e=>p.setConstruction({...p.construction,[k]:Number(e.target.value)})}/></label>)}
    <p className="microcopy">Closures, chest pockets and pleats apply to the jacket, overshirt and vest templates. Proportions are visual adjustments, not graded sewing patterns.</p></>}
  </>:tab==='Patterns'?null:<>
    <label>Style name<input value={name} onChange={e=>setName(e.target.value)}/></label><label>Style code<input value={code} onChange={e=>setCode(e.target.value)}/></label><label>Fabric weight (GSM)<input type="number" min="1" value={gsm} onChange={e=>setGsm(Number(e.target.value))}/></label>
    <p>{p.garment} · {p.composition} · {p.color}</p>
    <label>Fabric swatch photo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(file)void addSwatch(file);
    }}/></label>
    {swatch&&<div className="tech-pack-swatch"><img src={swatch.url} alt={swatch.name}/>
      <button onClick={()=>{setSwatch(undefined);p.onDirty?.();}}>Remove fabric swatch</button></div>}
    <h3>Garment views and callouts</h3>
    <button disabled={viewBusy} onClick={()=>void refreshViews()}>{views.front?'Refresh garment views':'Capture front, back and side'}</button>
    {!!views.front&&<>
      <div className="segmented">{TECH_PACK_VIEWS.filter(side=>views[side]).map(side=><button key={side} className={view===side?'is-active':''} onClick={()=>setView(side)}>{side}</button>)}</div>
      <label>New callout text<input value={pinLabel} maxLength={180} onChange={e=>setPinLabel(e.target.value)}/></label>
      <button type="button" className="tech-pack-preview" aria-label={`Place callout on ${view} view`} disabled={!pinLabel.trim()||callouts.length>=60}
        onClick={e=>{const b=e.currentTarget.getBoundingClientRect();addCallout(e.detail?Math.min(100,Math.max(0,100*(e.clientX-b.x)/b.width)):50,e.detail?Math.min(100,Math.max(0,100*(e.clientY-b.y)/b.height)):50);}}>
        <img alt={`${view} garment view`} src={views[view]}/>
        {callouts.map((pin,i)=>pin.view===view&&<span key={pin.id} style={{left:`${pin.x}%`,top:`${pin.y}%`}} title={pin.label}>{i+1}</span>)}
      </button>
      <p className="microcopy">Enter a callout, then click the spot on the garment.</p>
    </>}
    {callouts.map((pin,i)=><div className="spec-row" key={pin.id}>
      <label>Callout {i+1} ({pin.view})<input value={pin.label} maxLength={180} onChange={e=>updateCallout(pin.id,{label:e.target.value})}/></label>
      <div className="production-columns">
        <label>Horizontal (%)<input type="number" min="0" max="100" step="1" value={Math.round(pin.x)} onChange={e=>updateCallout(pin.id,{x:Math.min(100,Math.max(0,Number(e.target.value)))})}/></label>
        <label>Vertical (%)<input type="number" min="0" max="100" step="1" value={Math.round(pin.y)} onChange={e=>updateCallout(pin.id,{y:Math.min(100,Math.max(0,Number(e.target.value)))})}/></label>
      </div>
      <button onClick={()=>{setCallouts(items=>items.filter(item=>item.id!==pin.id));p.onDirty?.();}}>Remove callout {i+1}</button>
    </div>)}
    <h3>Graded size chart</h3><p className="microcopy">Enter the US Large measurement, the change per size, and the allowed tolerance in cm.</p>
    <div className="production-columns"><label>Display units<select value={unit} onChange={e=>setUnit(e.target.value)}><option>cm</option><option>in</option></select></label><label>Inspect size<select value={selectedSize} onChange={e=>setSelectedSize(e.target.value as HoodieSize)}>{sizes.map(s=><option key={s}>{s}</option>)}</select></label></div>
    {measures.map((m,i)=><div className="spec-row" key={i}><input aria-label="Measurement name" value={m.name} onChange={e=>change(i,'name',e.target.value)}/>
      <div className="production-columns">{(['base','grade','tolerance'] as const).map(k=><label key={k}>{k==='base'?'US L':k==='grade'?'Step':'Tolerance'} (cm)<input type="number" step="0.01" value={m[k]} onChange={e=>change(i,k,e.target.value)}/></label>)}</div>
      {m.aboveGrade!==undefined&&<label>Step above L (cm)<input type="number" step="0.01" value={m.aboveGrade} onChange={e=>change(i,'aboveGrade',e.target.value)}/></label>}
      <p>{selectedSize} · {number(measureFor(m,selectedSize))} {unit} ± {number(m.tolerance)}</p>
      <button onClick={()=>editMeasures(ms=>ms.filter((_,j)=>j!==i))}>Remove measurement</button></div>)}
    <button onClick={()=>editMeasures(ms=>[...ms,{name:'New measurement',base:0,grade:0,tolerance:1}])}>Add measurement</button>
    <h3>Bill of materials</h3>{bom.map((b,i)=><div className="spec-row" key={i}>{(['item','spec','quantity','unit'] as const).map(k=><label key={k}>{k}<input type={k==='quantity'?'number':'text'} value={b[k]} onChange={e=>setBom(bs=>bs.map((v,j)=>j===i?{...v,[k]:k==='quantity'?Number(e.target.value):e.target.value}:v))}/></label>)}<button onClick={()=>setBom(bs=>bs.filter((_,j)=>j!==i))}>Remove material</button></div>)}<button onClick={()=>setBom(bs=>[...bs,{item:'New trim',spec:'',quantity:1,unit:'pcs'}])}>Add material / trim</button>
    <label>Construction and sampling notes<textarea rows={5} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
    <p className="microcopy">The illustrated tech pack includes visible print sizes, placement, and stitch specs.</p>
    <button onClick={()=>void run(exportHtml)}>Export illustrated tech pack</button>
    <button onClick={()=>void run(()=>p.save(new Blob([csv([['Measurement',...sizes,'Tolerance ('+unit+')'],...rows()])],{type:'text/csv'}),'3D-Ghost-Model-Studio-Graded-Size-Chart.csv'))}>Export size chart CSV</button>
    <button onClick={()=>void run(()=>p.save(new Blob([csv([['Item','Specification','Quantity','Unit'],...bom.map(b=>[b.item,b.spec,b.quantity,b.unit])])],{type:'text/csv'}),'3D-Ghost-Model-Studio-Bill-of-Materials.csv'))}>Export materials CSV</button>
    <button onClick={()=>void run(exportProject)}>Save specifications</button><label>Load specifications<input type="file" accept=".json" onChange={e=>void importProject(e.target.files?.[0])}/></label><p className="microcopy">Open the exported HTML tech pack in a browser to print or save as PDF.</p>
  </>}<FormFabricWorkspace active={patternEditorOpen} close={() => setTab('Design')} onGarment={file => {
    setTab('Design');
    p.onGarment(file);
  }}/>{status&&<p role="status">{status}</p>}</section>;
}
