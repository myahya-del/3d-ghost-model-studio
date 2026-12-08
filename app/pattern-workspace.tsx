'use client';

import {useEffect,useRef,useState} from 'react';

type Point={x:number;y:number};
type Piece={id:string;name:string;quantity:number;points:Point[];grain:number};
type Style='T-shirt'|'Hoodie'|'Bomber jacket'|'Wide-leg pants';
type Props={save:(blob:Blob,name:string)=>Promise<unknown>};
const styles:Style[]=['T-shirt','Hoodie','Bomber jacket','Wide-leg pants'];
const shape=(name:string,coordinates:number[],quantity=2):Piece=>({id:crypto.randomUUID(),name,quantity,grain:90,points:Array.from({length:coordinates.length/2},(_,i)=>({x:coordinates[i*2],y:coordinates[i*2+1]}))});
const templates:Record<Style,()=>Piece[]>= {
  'T-shirt':()=>[shape('Front body',[75,100,145,100,170,120,225,145,205,245,92,245,75,132],1),shape('Back body',[280,100,350,100,380,120,420,145,404,245,284,245,280,132],1),shape('Sleeve',[460,130,490,94,533,110,558,148,535,215,465,215])],
  'Hoodie':()=>[shape('Front body',[65,95,145,95,178,120,213,151,208,266,70,266],1),shape('Back body',[270,95,350,95,383,120,421,151,416,266,276,266],1),shape('Sleeve',[460,132,492,89,537,102,562,144,545,259,463,259]),shape('Hood side',[80,335,96,300,150,296,187,323,198,402,84,402]),shape('Kangaroo pocket',[270,344,378,344,403,389,388,417,259,417,246,392],1)],
  'Bomber jacket':()=>[shape('Front left',[65,95,138,95,168,123,193,150,182,260,72,260],1),shape('Front right',[215,95,288,95,318,123,343,150,332,260,222,260],1),shape('Back',[363,95,445,95,470,145,462,260,367,260],1),shape('Sleeve',[70,330,113,291,150,296,184,330,167,455,79,455]),shape('Collar',[245,332,400,332,397,369,243,369],1),shape('Pocket',[245,410,320,410,320,470,245,470])],
  'Wide-leg pants':()=>[shape('Front left',[83,99,179,99,192,190,202,438,105,438,120,265,79,210],1),shape('Front right',[270,99,366,99,370,210,335,265,350,438,254,438,260,190],1),shape('Back left',[445,99,545,99,553,215,517,270,534,438,430,438,434,190],1),shape('Back right',[610,99,710,99,714,190,729,438,626,438,644,270,607,215],1)],
};
const PAGE_W=800,PAGE_H=520;
const poly=(points:Point[])=>points.map(p=>`${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
const xmlEscape=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]||char));
const length=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.y-a.y);
// Join outward parallel edge offsets at their intersections. Limit miters at
// sharp corners so an accidental narrow angle cannot explode the pattern.
function offset(points:Point[],distance:number):Point[]{
  const signed=points.reduce((a,p,i)=>a+p.x*points[(i+1)%points.length].y-p.y*points[(i+1)%points.length].x,0);
  const sign=signed>=0?1:-1;
  return points.map((p,i)=>{const prev=points[(i+points.length-1)%points.length],next=points[(i+1)%points.length];
    const edge=(a:Point,b:Point)=>{const d=Math.max(.0001,length(a,b));return {x:sign*(b.y-a.y)/d,y:-sign*(b.x-a.x)/d};};
    const n1=edge(prev,p),n2=edge(p,next),sum={x:n1.x+n2.x,y:n1.y+n2.y},dot=sum.x*n1.x+sum.y*n1.y;
    const factor=Math.min(3,1/Math.max(.33,dot));return {x:p.x+sum.x*distance*factor,y:p.y+sum.y*distance*factor};
  });
}
function svg(pieces:Piece[],allowance:number,showHandles:boolean){
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" width="1600mm" height="1040mm"><rect width="100%" height="100%" fill="#fff"/>${pieces.map(piece=>{
    const vertices=piece.points,margin=offset(vertices,allowance);
    const x=vertices.reduce((n,v)=>n+v.x,0)/vertices.length,y=vertices.reduce((n,v)=>n+v.y,0)/vertices.length;
    const edgeMarks=vertices.map((p,i)=>{const q=vertices[(i+1)%vertices.length],mid={x:(p.x+q.x)/2,y:(p.y+q.y)/2};return `<text x="${mid.x}" y="${mid.y}" font-size="8" fill="#555">${(length(p,q)*.2).toFixed(1)} cm</text>`;}).join('');
    return `<g><polygon points="${poly(margin)}" fill="none" stroke="#b25832" stroke-width="1.2" stroke-dasharray="5 3"/><polygon points="${poly(vertices)}" fill="#e9e6de" fill-opacity=".55" stroke="#171715" stroke-width="1.3"/>${edgeMarks}<text x="${x}" y="${y}" text-anchor="middle" font-family="Arial" font-size="10" fill="#171715">${xmlEscape(piece.name)} ×${piece.quantity}</text><line x1="${x}" y1="${y-23}" x2="${x}" y2="${y+25}" stroke="#9d4a37" stroke-width="1" marker-end="url(#arrow)"/>${showHandles?vertices.map((p,i)=>`<circle data-piece="${xmlEscape(piece.id)}" data-point="${i}" cx="${p.x}" cy="${p.y}" r="5" fill="#d7ff52" stroke="#171715"/>`).join(''):''}</g>`;
  }).join('')}<defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="3" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6" fill="none" stroke="#9d4a37"/></marker></defs></svg>`;
}
export default function PatternWorkspace({save}:Props){
  const [style,setStyle]=useState<Style>('T-shirt'),[pieces,setPieces]=useState<Piece[]>(()=>templates['T-shirt']()),[selected,setSelected]=useState<string|null>(null),[selectedPoint,setSelectedPoint]=useState<number|null>(null),[allowance,setAllowance]=useState(5),[status,setStatus]=useState('');
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>{if(!expanded)return;const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setExpanded(false);};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[expanded]);
  const svgRef=useRef<SVGSVGElement>(null),drag=useRef<{piece:string;point:number}|null>(null),file=useRef<HTMLInputElement>(null);
  const current=pieces.find(p=>p.id===selected);
  const change=(pieceId:string,index:number,value:Point)=>setPieces(items=>items.map(piece=>piece.id===pieceId?{...piece,points:piece.points.map((p,i)=>i===index?value:p)}:piece));
  const download=(blob:Blob,name:string)=>void save(blob,name).then(()=>setStatus(`${name} saved`)).catch(e=>setStatus(String(e)));
  const exportSvg=()=>download(new Blob([svg(pieces,allowance,false)],{type:'image/svg+xml'}),`Threadlab-${style.replace(/\W+/g,'-')}-Pattern.svg`);
  const exportJson=()=>download(new Blob([JSON.stringify({schema:'threadlab-pattern-1',style,pieces,allowance},null,2)],{type:'application/json'}),`Threadlab-${style.replace(/\W+/g,'-')}-Editable-Pattern.json`);
  const importJson=async(selectedFile?:File)=>{if(!selectedFile)return;try{const d=JSON.parse(await selectedFile.text());if(d.schema!=='threadlab-pattern-1'||!styles.includes(d.style)||!Array.isArray(d.pieces)||d.pieces.length>30||!d.pieces.every((p:Piece)=>typeof p.id==='string'&&typeof p.name==='string'&&p.name.length<=100&&Number.isInteger(p.quantity)&&p.quantity>=1&&p.quantity<=8&&Array.isArray(p.points)&&p.points.length>=3&&p.points.length<100&&p.points.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&v.x>=0&&v.x<=PAGE_W&&v.y>=0&&v.y<=PAGE_H)))throw Error('Invalid pattern project');setStyle(d.style);setPieces(d.pieces);setAllowance(Math.max(0,Math.min(20,Number(d.allowance)||0)));setSelected(null);setSelectedPoint(null);setStatus('Editable pattern loaded');}catch(e){setStatus(e instanceof Error?e.message:'Could not load pattern');}};
  return <section className={`pattern-workspace ${expanded?'is-expanded':''}`} role={expanded?'dialog':undefined} aria-modal={expanded||undefined} aria-label={expanded?'Flat pattern drafting':undefined}><div className="composer-heading"><h3>Flat pattern drafting</h3><button onClick={()=>setExpanded(v=>!v)}>{expanded?'Close editor':'Open large editor'}</button></div><p className="microcopy">Drag corner points or enter measurements to draft cut pieces. Dashed lines show seam allowance. Sizes are in centimeters.</p>
    <label>New garment style<select value={style} onChange={e=>{const next=e.target.value as Style;setStyle(next);setPieces(templates[next]());setSelected(null);setSelectedPoint(null);}}>{styles.map(s=><option key={s}>{s}</option>)}</select></label>
    <div className="pattern-board" onPointerMove={e=>{if(!drag.current||!svgRef.current)return;const point=svgRef.current.createSVGPoint();point.x=e.clientX;point.y=e.clientY;const inverse=svgRef.current.getScreenCTM()?.inverse();if(!inverse)return;const p=point.matrixTransform(inverse);change(drag.current.piece,drag.current.point,{x:Math.max(0,Math.min(PAGE_W,p.x)),y:Math.max(0,Math.min(PAGE_H,p.y))});}} onPointerUp={()=>drag.current=null}>
      <svg ref={svgRef} viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} xmlns="http://www.w3.org/2000/svg"><rect width={PAGE_W} height={PAGE_H} fill="#fff"/>{pieces.map(piece=>{
        const margin=offset(piece.points,allowance),cx=piece.points.reduce((n,p)=>n+p.x,0)/piece.points.length,cy=piece.points.reduce((n,p)=>n+p.y,0)/piece.points.length;
        return <g key={piece.id} onPointerDown={()=>{setSelected(piece.id);setSelectedPoint(null);}}><polygon points={poly(margin)} fill="none" stroke="#bd5a35" strokeDasharray="5 3"/><polygon points={poly(piece.points)} fill={selected===piece.id?'#e5e9ca':'#e9e6de'} stroke="#171715"/><text x={cx} y={cy} textAnchor="middle" fontSize="11">{piece.name} ×{piece.quantity}</text><line x1={cx} y1={cy-25} x2={cx} y2={cy+27} stroke="#9d4a37"/>{piece.points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={selected===piece.id&&selectedPoint===i?8:6} fill="#d7ff52" stroke="#171715" onPointerDown={e=>{e.stopPropagation();setSelected(piece.id);setSelectedPoint(i);drag.current={piece:piece.id,point:i};e.currentTarget.setPointerCapture(e.pointerId);}}/>)}</g>;
      })}</svg>
    </div>
    <label>Seam allowance <output>{(allowance*.2).toFixed(1)} cm</output><input type="range" min="0" max="20" step=".5" value={allowance} onChange={e=>setAllowance(Number(e.target.value))}/></label>
    <div className="layer-actions"><button onClick={()=>{const id=crypto.randomUUID();setPieces(items=>[...items,{id,name:'New piece',quantity:1,grain:90,points:[{x:310,y:310},{x:390,y:310},{x:390,y:390},{x:310,y:390}]}]);setSelected(id);}}>Add pattern piece</button><button disabled={!current} onClick={()=>{if(!current)return;const next={...current,id:crypto.randomUUID(),name:current.name+' copy',points:current.points.map(p=>({x:Math.min(PAGE_W,p.x+30),y:Math.min(PAGE_H,p.y+30)}))};setPieces(items=>[...items,next]);setSelected(next.id);}}>Duplicate piece</button></div>
    {current&&<div className="pattern-fields"><label>Piece name<input value={current.name} maxLength={100} onChange={e=>setPieces(items=>items.map(p=>p.id===current.id?{...p,name:e.target.value}:p))}/></label><label>Cut quantity<input type="number" min="1" max="8" value={current.quantity} onChange={e=>setPieces(items=>items.map(p=>p.id===current.id?{...p,quantity:Math.max(1,Math.min(8,Number(e.target.value)||1))}:p))}/></label>{selectedPoint!==null&&current.points[selectedPoint]&&<><label>Point {selectedPoint+1} X (cm)<input type="number" min="0" max="160" step=".1" value={Number((current.points[selectedPoint].x*.2).toFixed(1))} onChange={e=>change(current.id,selectedPoint,{...current.points[selectedPoint],x:Math.max(0,Math.min(PAGE_W,Number(e.target.value)*5))})}/></label><label>Point {selectedPoint+1} Y (cm)<input type="number" min="0" max="104" step=".1" value={Number((current.points[selectedPoint].y*.2).toFixed(1))} onChange={e=>change(current.id,selectedPoint,{...current.points[selectedPoint],y:Math.max(0,Math.min(PAGE_H,Number(e.target.value)*5))})}/></label></>}<p className="microcopy">Selected outline: {(current.points.reduce((n,p,i)=>n+length(p,current.points[(i+1)%current.points.length]),0)*.2).toFixed(1)} cm. Draft proportions only: check fit and seam joins before cutting fabric.</p><button onClick={()=>{setPieces(items=>items.filter(p=>p.id!==current.id));setSelected(null);setSelectedPoint(null);}}>Remove piece</button></div>}
    <div className="layer-actions"><button onClick={exportSvg}>Export scaled SVG pattern</button><button onClick={exportJson}>Save editable pattern</button><button onClick={()=>file.current?.click()}>Open editable pattern</button></div><input ref={file} className="visually-hidden" type="file" accept=".json" onChange={e=>{void importJson(e.target.files?.[0]);e.target.value='';}}/>
    {status&&<p role="status" className="microcopy">{status}</p>}
  </section>;
}
