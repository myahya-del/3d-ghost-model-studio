'use client';
import {useState, type ReactNode} from 'react';

export type StudioSettings={
  grid:boolean;snap:boolean;lighting:'soft'|'neutral'|'dramatic';shadows:boolean;
  weaveAngle:number;surfaceStrength:number;roughness:number;ribColor:string;ribIndependent:boolean;
  width:number;length:number;depth:number;fps:number;duration:number;rotationResolution:number;
  hiddenParts:string[];seamColors:Record<string,string>;seamsVisible:boolean;
};
export const DEFAULT_STUDIO:StudioSettings={grid:false,snap:true,lighting:'soft',shadows:true,weaveAngle:0,surfaceStrength:1,roughness:-1,ribColor:'#171717',ribIndependent:false,width:1,length:1,depth:1,fps:30,duration:6,rotationResolution:1080,hiddenParts:[],seamColors:{},seamsVisible:true};
export const ROTATION_RESOLUTIONS = [{ value: 720, label: '720p (faster)' }, { value: 1080, label: '1080p' }, { value: 2160, label: '4K' }];
export type PartInfo={name:string;kind:'garment'|'stitch'|'mannequin'|'trim'};
type Props={fabricControls:ReactNode;value:StudioSettings;change:(v:StudioSettings)=>void;parts:PartInfo[];exportModel:()=>void;exportViews:()=>void;exportFrames:()=>void;busy:boolean};
export function StudioTools({fabricControls,value:s,change,parts,exportModel,exportViews,exportFrames,busy}:Props){
  const [tab,setTab]=useState('Seams & parts');
  const set=<K extends keyof StudioSettings>(k:K,v:StudioSettings[K])=>change({...s,[k]:v});
  const seamParts=parts.filter(p=>p.kind==='stitch');
  return <div className="workshop-tools"><section className="production-studio workshop-tools-header"><h2>Garment workshop</h2>
    <div className="segmented">{['Seams & parts','Fabric & finish','Presentation'].map(t=><button key={t} className={t===tab?'is-active':''} onClick={()=>setTab(t)}>{t}</button>)}</div>
    </section>
    {tab==='Fabric & finish' && fabricControls}
    <section className="production-studio workshop-tools-panel">
    {tab==='Seams & parts'?<>
      <label><input type="checkbox" checked={s.seamsVisible} onChange={e=>set('seamsVisible',e.target.checked)}/> Show stitching</label>
      <p className="microcopy">Use Contrast stitching to change every seam together. Individual overrides below stay independent.</p>
      {seamParts.length===0?<p className="microcopy">This model has no separate stitch meshes. Select a stitched blank for seam controls.</p>:seamParts.map(p=><div className="part-control" key={p.name}><label><input type="checkbox" checked={!s.hiddenParts.includes(p.name)} onChange={e=>set('hiddenParts',e.target.checked?s.hiddenParts.filter(n=>n!==p.name):[...s.hiddenParts,p.name])}/>{p.name.replace(/^Stitch_/, '')}</label><input aria-label={p.name+' color'} type="color" value={s.seamColors[p.name]||'#ffffff'} onChange={e=>set('seamColors',{...s.seamColors,[p.name]:e.target.value})}/><button onClick={()=>{const next={...s.seamColors};delete next[p.name];set('seamColors',next);}}>Reset</button></div>)}
      <h3>Modeled components</h3><p className="microcopy">Visibility applies to separate components present in the imported file.</p>
      {parts.filter(p=>p.kind!=='stitch').map(p=><label key={p.name}><input type="checkbox" checked={!s.hiddenParts.includes(p.name)} onChange={e=>set('hiddenParts',e.target.checked?s.hiddenParts.filter(n=>n!==p.name):[...s.hiddenParts,p.name])}/>{p.name.replace(/_/g,' ')}</label>)}
      <button disabled={busy} onClick={exportModel}>Export colored garment GLB</button><p className="microcopy">Saves garment geometry, materials and stitch colors. DTF preview layers are exported through PNG and video.</p>
    </>:tab==='Fabric & finish'?<>
      <h3>Surface &amp; ribbing</h3>
      <label>Weave direction (degrees)<input type="number" value={s.weaveAngle} onChange={e=>set('weaveAngle',Number(e.target.value))}/></label>
      <label>Fabric detail strength<input type="range" min="0" max="2" step=".05" value={s.surfaceStrength} onChange={e=>set('surfaceStrength',Number(e.target.value))}/></label>
      <label>Surface finish<select value={s.roughness} onChange={e=>set('roughness',Number(e.target.value))}><option value={-1}>Use fabric blend</option><option value={1}>Matte</option><option value={.65}>Soft sheen</option><option value={.3}>Satin</option></select></label>
      <label><input type="checkbox" checked={s.ribIndependent} onChange={e=>set('ribIndependent',e.target.checked)}/> Independent ribbing color</label>
      {s.ribIndependent&&<input aria-label="Ribbing color" type="color" value={s.ribColor} onChange={e=>set('ribColor',e.target.value)}/>}
    </>:<>
      <label><input type="checkbox" checked={s.grid} onChange={e=>set('grid',e.target.checked)}/> Centering grid</label>
      <label><input type="checkbox" checked={s.snap} onChange={e=>set('snap',e.target.checked)}/> Snap artwork to centerlines</label>
      <label>Lighting preset<select value={s.lighting} onChange={e=>set('lighting',e.target.value as StudioSettings['lighting'])}><option value="soft">Soft studio</option><option value="neutral">Neutral color review</option><option value="dramatic">Directional</option></select></label>
      <label><input type="checkbox" checked={s.shadows} onChange={e=>set('shadows',e.target.checked)}/> Floor and shadows</label>
      <label>Rotation frame rate<select value={s.fps} onChange={e=>set('fps',Number(e.target.value))}>{[24,30,60].map(v=><option key={v} value={v}>{v} FPS</option>)}</select></label>
      <label>Seconds per rotation<select value={s.duration} onChange={e=>set('duration',Number(e.target.value))}>{[3,6,10].map(v=><option key={v} value={v}>{v} seconds</option>)}</select></label>
      <label>Rotation export resolution<select value={s.rotationResolution} onChange={e=>set('rotationResolution',Number(e.target.value))}>{ROTATION_RESOLUTIONS.map(({value,label})=><option key={value} value={value}>{label}</option>)}</select></label>
      <p className="microcopy">Applies to 360° video and animated PNG. Still PNGs and PNG frame ZIPs are 4K.</p>
      <button disabled={busy} onClick={exportViews}>Export front + back PNG</button>
      <button disabled={busy} onClick={exportFrames}>Export 360° PNG frames (ZIP)</button>
    </>}
    </section>
  </div>;
}

// Store-only ZIP: browser-native PNG encoders already compress each frame.
export async function zipFiles(files:{name:string;blob:Blob}[]):Promise<Blob>{
 const parts:BlobPart[]=[];const directory:Uint8Array<ArrayBuffer>[]=[];let offset=0;
 for(const file of files){const name=new TextEncoder().encode(file.name);const bytes=new Uint8Array(await file.blob.arrayBuffer());let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}crc=(crc^0xffffffff)>>>0;
 const head=new Uint8Array(30+name.length);const h=new DataView(head.buffer);h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint32(14,crc,true);h.setUint32(18,bytes.length,true);h.setUint32(22,bytes.length,true);h.setUint16(26,name.length,true);head.set(name,30);
 const central=new Uint8Array(46+name.length);const c=new DataView(central.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint32(16,crc,true);c.setUint32(20,bytes.length,true);c.setUint32(24,bytes.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);central.set(name,46);directory.push(central);parts.push(head,file.blob);offset+=head.length+bytes.length;
 }const end=new Uint8Array(22);const e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,directory.reduce((n,v)=>n+v.length,0),true);e.setUint32(16,offset,true);return new Blob([...parts,...directory,end],{type:'application/zip'});
}
