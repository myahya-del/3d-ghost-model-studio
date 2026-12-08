'use client';

import { type ReactNode } from 'react';

export type StudioTheme = 'light' | 'dark';
export type StudioPanel = 'library' | 'artwork' | 'production' | 'workshop' | 'scene' | 'colorways';
export type StudioView = 'front' | 'back' | 'left' | 'right';

export function initialStudioTheme(): StudioTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    return window.localStorage.getItem('ghost-model-studio-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export const STUDIO_BACKGROUNDS: Record<StudioTheme, string> = {
  light: '#ebe8e1',
  dark: '#353732',
};

export const STUDIO_PANELS: Record<StudioPanel,{label:string;hint:string;icon:string}> = {
  library:{label:'Library',hint:'Browse garment blanks or open a local GLB or FBX.',icon:'library'},
  artwork:{label:'Artwork',hint:'Upload a print or compose a design in layers.',icon:'artwork'},
  production:{label:'Production',hint:'Edit patterns & seams and build a tech pack with your specifications.',icon:'production'},
  workshop:{label:'Workshop',hint:'Adjust fabrics and garment parts, and export garment files.',icon:'workshop'},
  scene:{label:'Scene',hint:'Set the lighting and backdrop for your exports.',icon:'scene'},
  colorways:{label:'Colorways',hint:'Save and recall fabric and thread combinations.',icon:'colorways'},
};

type Navigation = {panel:StudioPanel;onPanel:(panel:StudioPanel)=>void};
type HeaderProps = {
  theme: StudioTheme;
  onToggleTheme: () => void;
  fileActions: ReactNode;
  exportActions: ReactNode;
  onHelp: () => void;
  status: string;
};

export function StudioHeader({theme,onToggleTheme,fileActions,exportActions,onHelp,status}:HeaderProps) {
  return <header className="studio-redesign-header">
    <div className="studio-masthead">
      <div className="studio-identity">
        <img className="studio-mark" src="./favicon.svg" alt="" />
        <div><strong>3D Ghost Model Studio</strong><small>Design Workbench</small></div>
      </div>
      <div className="studio-header-tools">
        <button type="button" className="studio-button" onClick={onToggleTheme}>
          {theme === 'light' ? 'Dark mode' : 'Light mode'}
        </button>
        <output className="redesign-status" aria-live="polite">{status}</output>
        <button type="button" className="studio-button studio-help-button" onClick={onHelp}>Quick guide</button>
        <details className="studio-menu">
          <summary className="studio-button">Project</summary>
          <div className="studio-menu-items" onClick={event=>{
            if ((event.target as HTMLElement).closest('button')) event.currentTarget.parentElement?.removeAttribute('open');
          }}>{fileActions}</div>
        </details>
        <details className="studio-menu">
          <summary className="studio-button studio-primary">Export</summary>
          <div className="studio-menu-items" onClick={event=>{
            if ((event.target as HTMLElement).closest('button')) event.currentTarget.parentElement?.removeAttribute('open');
          }}>{exportActions}</div>
        </details>
      </div>
    </div>
  </header>;
}

export function WorkbenchTools({panel,onPanel}:Navigation) {
  return <nav className="workbench-rail" aria-label="Studio tools">
    {(Object.keys(STUDIO_PANELS) as StudioPanel[]).map(key=><button type="button" key={key}
      aria-pressed={key===panel} onClick={()=>onPanel(key)}>
      <span aria-hidden="true" className={`studio-tool-icon icon-${STUDIO_PANELS[key].icon}`}/>
      {STUDIO_PANELS[key].label}
    </button>)}
  </nav>;
}

export function StudioInspectorHeading({panel}: {panel: StudioPanel}) {
  return <div className="studio-inspector-heading">
    <h1>{panel==='library'?'Garment library':STUDIO_PANELS[panel].label}</h1>
    <p>{STUDIO_PANELS[panel].hint}</p>
  </div>;
}

export function StudioStageHud({model,description,view,spin,onView,onSpin,onReset,ready,printCount}:{
  model:string;description:string;view:StudioView;spin:boolean;onView:(side:StudioView)=>void;onSpin:()=>void;
  onReset:()=>void;ready:boolean;printCount:number;
}){
  return <>
    <div className="studio-stage-caption">
      <p>{ready?description:'Loading garment'}</p>
      <h2>{model}</h2>
      {printCount>0&&<span>{printCount} {printCount===1?'print':'prints'}</span>}
    </div>
    <div className="studio-camera">
      <div className="studio-view-options" role="group" aria-label="Garment view">
        {(['front','back','left','right'] as const).map(side=><button type="button" key={side}
          aria-pressed={view===side&&!spin} onClick={()=>onView(side)}>{side[0].toUpperCase()+side.slice(1)}</button>)}
      </div>
      <button type="button" aria-pressed={spin} onClick={onSpin}>360° spin</button>
      <button type="button" onClick={onReset}>Reset view</button>
    </div>
  </>;
}

export function StudioQuickGuide({onClose}: {onClose:()=>void}) {
  return <div className="studio-guide-backdrop" onClick={onClose}>
    <section className="studio-guide" role="dialog" aria-modal="true" aria-labelledby="studio-guide-title"
      onClick={event=>event.stopPropagation()} onKeyDown={event=>{if(event.key==='Escape')onClose();}}>
      <div><h2 id="studio-guide-title">From blank to export</h2><button type="button" className="studio-button" autoFocus onClick={onClose}>Close</button></div>
      <ol>
        <li><strong>Choose a blank.</strong> Browse the Library by category, search, or import your own GLB or FBX model.</li>
        <li><strong>Customize fabric and artwork.</strong> Set colors, fabric textures, and stitching in Workshop → Fabric &amp; Finish. Open Artwork to place DTF prints.</li>
        <li><strong>Edit pattern &amp; seams.</strong> Open <strong>Production → Pattern &amp; seams</strong> to edit panels, seam pairings, and drape.</li>
        <li><strong>Save or export.</strong> Save a project to keep it editable, or use Export for 4K PNGs, 360° video, and GLB files.</li>
      </ol>
      <p>Drag the model to rotate it. Scroll over the preview to zoom.</p>
    </section>
  </div>;
}
