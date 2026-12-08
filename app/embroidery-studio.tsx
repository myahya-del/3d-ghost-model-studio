'use client';

import {useEffect,useImperativeHandle,useMemo,useRef,useState,type MouseEvent,type PointerEvent,type Ref} from 'react';
import {useEditorHistory,type WorkspaceHandle} from './editor-history';
import {loadArt} from './artwork-engine';
import {
  EMBROIDERY_FABRICS,EMBROIDERY_SIDES,HOOPS,HOOP_POSITIONS,PAUSE_TEXT,STITCH_MODES,THREAD_COLORS,distance,embroideryFabricSettings,
  isSatin,makeEmbroiderySample,makeStitchObject,needleBounds,newEmbroidery,parseEmbroidery,planEmbroidery,sortThreadColors,
  stitchDefaults,transformEmbroidery,transformStitchObject,turningSatinColumn,type EmbroideryFabric,type EmbroideryPlacement,
  type EmbroideryProject,type EmbroideryReference,type NeedlePoint,type StitchMode,type StitchObject,type StitchPlan,
} from './embroidery-plan';
import {auditEmbroidery,LONG_JUMP_MM,paintSewOutAudit,SEW_OUT_COLORS,SHORT_STITCH_MM,type SewOutLayer} from './embroidery-audit';
import {decodeDst,encodeDst} from './embroidery-dst';
import {decodeJef,encodeJef} from './embroidery-jef';
import {digitizeArtwork,digitizeLettering,embroideryTexture,paintNeedlePlan,retraceSatinShape,stitchWorksheet,tracingReference,type ArtworkTrace} from './embroidery-graphic';

export type EmbroideredArtwork = {
  designId:string;name:string;width:number;height:number;sewnWidth:number;sewnHeight:number;
  stitches:number;threads:StitchPlan['threads'];placement:EmbroideryPlacement;design?:EmbroideryProject;
  relief?:string;loft?:number;reliefLayered?:boolean;
};
type Props={
  ref?:Ref<WorkspaceHandle>;placements:{id:string;spec:EmbroideredArtwork}[];source?:{name:string;url:string};metric:boolean;
  apply:(blob:Blob,spec:EmbroideredArtwork,placementId?:string)=>string|null;remove:(id:string)=>void;inspect:(id:string)=>void;
  save:(blob:Blob,name:string)=>Promise<unknown>;onDirty:()=>void;
};
const modeNames:Record<StitchMode,string>={running:'Running',bean:'Triple run',satin:'Flat satin',raised:'Raised satin',puff:'3D foam puff',
  fill:'Tatami fill',applique:'Appliqué',machine:'Machine sequence'};
type DesignMode = Exclude<StitchMode,'machine'>;
type DrawingTool = 'path'|'polygon'|'rectangle'|'ellipse'|'rails'|'hole';
type Sketch = {mode:DesignMode;tool:DrawingTool;firstRail?:NeedlePoint[]};
type NodeAddress = {path:number;index:number};
const area = (o:StitchObject) => o.mode==='fill'||o.mode==='applique'||(isSatin(o.mode)&&o.satinLayout==='shape');
const drawModes=STITCH_MODES.filter((mode):mode is DesignMode=>mode!=='machine');
const shapeTools:Record<Exclude<DrawingTool,'hole'>,string>={path:'Free path',polygon:'Polygon',rectangle:'Rectangle',ellipse:'Ellipse',rails:'Two satin rails'};
const filename=(title:string)=>title.replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').slice(0,64)||'Garment-Embroidery';
const round=(n:number)=>Math.round(n*10)/10;
const useManualOrder=(object:StitchObject)=>object.digitized?.group?{...object,digitized:{...object.digitized,group:undefined}}:object;

function primitive(tool:'rectangle'|'ellipse',a:NeedlePoint,b:NeedlePoint):NeedlePoint[] {
  if(tool==='rectangle')return [a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}];
  return Array.from({length:48},(_,i)=>({x:(a.x+b.x)/2+(b.x-a.x)/2*Math.cos(i*Math.PI/24),
    y:(a.y+b.y)/2+(b.y-a.y)/2*Math.sin(i*Math.PI/24)}));
}

function hitsObject(object:StitchObject,p:NeedlePoint,tolerance:number) {
  let inside=false;
  for(const path of object.satinOutline??object.paths){
    const closed=area(object)||!!object.satinOutline;
    const count=closed?path.length:path.length-1;
    for(let i=0;i<count;i++){
      const a=path[i],b=path[(i+1)%path.length],dx=b.x-a.x,dy=b.y-a.y;
      const t=Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.y-a.y)*dy)/Math.max(.001,dx*dx+dy*dy)));
      if(Math.hypot(p.x-a.x-dx*t,p.y-a.y-dy*t)<tolerance)return true;
      if(closed&&(a.y>p.y)!==(b.y>p.y)&&p.x<a.x+(p.y-a.y)*dx/dy)inside=!inside;
    }
  }
  return inside;
}

export default function EmbroideryStudio({ref,placements,source,metric,apply,remove,inspect,save,onDirty}:Props) {
  const history=useEditorHistory(newEmbroidery),project=history.value;
  const {objects,hoop,trimJumps}=project;
  const [placementId,setPlacementId]=useState<string>();
  const placed=placements.find(item=>item.id===placementId&&item.spec.designId===project.id)??
    placements.find(item=>item.spec.designId===project.id);
  const [expanded,setExpanded]=useState(false),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
  const [selected,setSelected]=useState<string>(),[draw,setDraw]=useState<Sketch>(),[points,setPoints]=useState<NeedlePoint[]>([]);
  const [drawMode,setDrawMode]=useState<DesignMode>('satin'),[drawTool,setDrawTool]=useState<Exclude<DrawingTool,'hole'>>('path');
  const [reshape,setReshape]=useState(false),[node,setNode]=useState<NodeAddress>();
  const [selectedColumn,setSelectedColumn]=useState<number>(),[directionDraft,setDirectionDraft]=useState<string>();
  const [machineIndex,setMachineIndex]=useState(0);
  const [dragPoint,setDragPoint]=useState<NeedlePoint>();
  const drag=useRef<{address:NodeAddress;point:NeedlePoint}|null>(null);
  const [zoom,setZoom]=useState(1),[viewCenter,setViewCenter]=useState({x:0,y:0});
  const [snap,setSnap]=useState(false),[referenceImage,setReferenceImage]=useState<HTMLImageElement>();
  const [thread,setThread]=useState(THREAD_COLORS[0]),[text,setText]=useState(''),[font,setFont]=useState('sans-serif');
  const [trace,setTrace]=useState<ArtworkTrace>({width:60,colors:1,thread:THREAD_COLORS[0],background:'keep',method:'auto',fabric:'fleece'});
  const [auditLayers,setAuditLayers]=useState<Set<SewOutLayer>>(()=>new Set());
  const [travel,setTravel]=useState(false),[running,setRunning]=useState(false),[cursor,setCursor]=useState<number|null>(null);
  const [designWidth,setDesignWidth]=useState(''),[shiftX,setShiftX]=useState(0),[shiftY,setShiftY]=useState(0);
  const artworkInput=useRef<HTMLInputElement>(null),referenceInput=useRef<HTMLInputElement>(null),fileInput=useRef<HTMLInputElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const result=useMemo(()=>{
    try{return {plan:planEmbroidery({objects,hoop,trimJumps}),error:''};}
    catch(error){return {plan:null,error:error instanceof Error?error.message:'Could not build the stitches.'};}
  },[objects,hoop,trimJumps]);
  const {plan}=result;
  const audit=useMemo(()=>plan&&auditEmbroidery(plan),[plan]);
  const object=project.objects.find(item=>item.id===selected);
  const activeColumn=object?.satinLayout==='turning'&&selectedColumn!==undefined&&selectedColumn<object.paths.length/2?selectedColumn:undefined;
  const columnRows=useMemo(()=>plan&&object&&activeColumn!==undefined?turningSatinColumn(object,activeColumn):undefined,[plan,object,activeColumn]);
  const selectedNode=node&&object?.paths[node.path]?.[node.index];
  const minimumPoints=draw?.tool==='rectangle'||draw?.tool==='ellipse'||draw?.tool==='rails'?2:
    draw?.mode==='fill'||draw?.mode==='applique'||draw?.tool==='polygon'||draw?.tool==='hole'?3:2;
  const totalMoves=plan?.commands.length??0;
  const playhead=cursor??totalMoves;
  const needleStep=useMemo(()=>{
    const counts=[0];
    for(const step of plan?.commands??[])counts.push(counts[counts.length-1]+Number(step.kind==='stitch'));
    return counts;
  },[plan]);
  const validPlan=!!plan?.stitches&&!busy;

  const commit=(next:EmbroideryProject)=>{
    try{
      history.update(parseEmbroidery(next));
      setRunning(false);setCursor(null);onDirty();
      return true;
    }catch(error){setStatus(error instanceof Error?error.message:'Could not edit this design.');return false;}
  };
  const run=async(fn:()=>Promise<void>)=>{
    if(busy)return;
    setBusy(true);
    try{await fn();}catch(error){setStatus(error instanceof Error?error.message:'Embroidery operation failed.');}
    finally{setBusy(false);}
  };
  const restore=(data:unknown)=>{
    const next=parseEmbroidery(data);
    history.reset(next);setPlacementId(undefined);setSelected(next.objects[0]?.id);setDraw(undefined);setPoints([]);setCursor(null);setRunning(false);setStatus('');
    setReshape(false);setNode(undefined);setZoom(1);setViewCenter({x:0,y:0});
    setSelectedColumn(undefined);setDirectionDraft(undefined);setAuditLayers(new Set());
  };
  useImperativeHandle(ref,()=>({
    snapshot:async()=>history.current.current,
    validate:async data=>{if(data!==undefined){const value=parseEmbroidery(data);planEmbroidery(value);}},
    load:async data=>restore(data??newEmbroidery()),
    reset:()=>restore(newEmbroidery()),
  }));
  const showPreview=()=>{
    setExpanded(true);setStatus('');
  };
  const closePreview=()=>{setExpanded(false);setRunning(false);setDraw(undefined);setPoints([]);setReshape(false);setNode(undefined);};
  const chooseObject=(id?:string)=>{setSelected(id);setNode(undefined);setMachineIndex(0);setSelectedColumn(undefined);setDirectionDraft(undefined);};
  const startSketch=(mode:DesignMode,tool:DrawingTool)=>{
    setReshape(false);setNode(undefined);setDraw({mode,tool});setPoints([]);setCursor(null);setRunning(false);
    setStatus(tool==='rectangle'||tool==='ellipse'?'Click two opposite corners.':tool==='rails'?
      'Plot the first edge of the satin column, then trace its opposite edge.':'Click points on the hoop. Hold Shift to snap to millimetres.');
  };
  const reference=project.reference;
  useEffect(()=>{
    let active=true;setReferenceImage(undefined);
    if(reference?.url)void loadArt(reference.url).then(image=>{if(active)setReferenceImage(image);}).catch(()=>{});
    return ()=>{active=false;};
  },[reference?.url]);
  useEffect(()=>{
    if(!running||!totalMoves||!plan)return;
    let position=cursor??0;
    const id=window.setInterval(()=>{
      const stop=Math.min(totalMoves,position+Math.max(1,Math.ceil(totalMoves/96)));
      while(position<stop){
        const command=plan.commands[position++];
        if(command.kind==='pause'){setRunning(false);setStatus(PAUSE_TEXT[command.reason]+'.');break;}
      }
      setCursor(position);
    },42);
    return ()=>window.clearInterval(id);
  // Start at the scrub position and advance that position until paused.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[running,totalMoves,plan]);
  useEffect(()=>{if(running&&playhead>=totalMoves)setRunning(false);},[playhead,totalMoves,running]);
  useEffect(()=>{
    const target=canvas.current;
    if(!target)return;
    const {width,height}=project.hoop;
    const scale=Math.max(2,950/Math.max(width,height));
    target.width=Math.round(width*scale);target.height=Math.round(height*scale);
    const ctx=target.getContext('2d')!;
    ctx.fillStyle='#29343b';ctx.fillRect(0,0,target.width,target.height);
    ctx.setTransform(target.width/width*zoom,0,0,target.height/height*zoom,target.width/2,target.height/2);
    ctx.translate(-viewCenter.x,-viewCenter.y);
    ctx.lineWidth=.13/zoom;
    if(reference?.visible&&referenceImage){
      ctx.globalAlpha=reference.opacity;
      ctx.drawImage(referenceImage,reference.x-reference.width/2,reference.y-reference.height/2,reference.width,reference.height);
      ctx.globalAlpha=1;
    }
    for(let x=Math.ceil(-width/20)*10;x<=width/2;x+=10){
      ctx.strokeStyle=x===0?'#788998':'#485562';ctx.beginPath();ctx.moveTo(x,-height/2);ctx.lineTo(x,height/2);ctx.stroke();
    }
    for(let y=Math.ceil(-height/20)*10;y<=height/2;y+=10){
      ctx.strokeStyle=y===0?'#788998':'#485562';ctx.beginPath();ctx.moveTo(-width/2,y);ctx.lineTo(width/2,y);ctx.stroke();
    }
    if(plan)paintNeedlePlan(ctx,plan,{limit:playhead,travel,shine:true});
    if(audit&&auditLayers.size)paintSewOutAudit(ctx,audit,auditLayers);
    if(object&&expanded&&!draw&&reshape){
      ctx.strokeStyle='#83d1fd';ctx.setLineDash([1,1.1]);ctx.lineWidth=.22;
      for(const [pathIndex,path] of object.paths.entries()){
        if(activeColumn!==undefined&&Math.floor(pathIndex/2)!==activeColumn)continue;
        const current=path.map((point,i)=>dragPoint&&node?.path===pathIndex&&node.index===i?dragPoint:point);
        ctx.beginPath();current.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
        if(area(object))ctx.closePath();
        ctx.stroke();
        for(const [index,p] of current.entries()){
          const picked=node?.path===pathIndex&&node.index===index;
          ctx.fillStyle=picked?'#ffcd96':'#b4defe';
          ctx.beginPath();ctx.arc(p.x,p.y,(picked?.78:.43)/Math.sqrt(zoom),0,Math.PI*2);ctx.fill();
        }
      }
      if(columnRows){
        ctx.strokeStyle='#9cdcffb8';ctx.setLineDash([]);ctx.lineWidth=.14;
        const step=Math.max(1,Math.ceil(columnRows.length/20));
        ctx.beginPath();
        for(let i=0;i<columnRows.length;i+=step){
          const [a,b]=columnRows[i];ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
        }
        ctx.stroke();
      }
    }
    ctx.fillStyle='#d0f0ff';ctx.strokeStyle='#d0f0ff';ctx.setLineDash([]);ctx.lineWidth=.32;
    for(const path of [draw?.firstRail??[],points]){
      ctx.beginPath();path.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();
      for(const p of path){ctx.beginPath();ctx.arc(p.x,p.y,.52/Math.sqrt(zoom),0,2*Math.PI);ctx.fill();}
    }
  },[project.hoop,plan,playhead,travel,points,expanded,object,draw,reference,referenceImage,zoom,viewCenter,reshape,node,dragPoint,audit,auditLayers,activeColumn,columnRows]);

  const addObjects=(items:StitchObject[],automatic=false)=>{
    if(commit({...history.current.current,objects:[...history.current.current.objects,...items]})){
      chooseObject(items.at(-1)?.id);
      const columns=items.reduce((count,item)=>count+(item.satinLayout==='turning'?item.paths.length/2:0),0);
      const fills=items.filter(item=>item.mode==='fill').length;
      const wide=items.some(item=>item.digitized?.wideAreas?.length||item.mode==='fill'&&item.digitized?.requestedSatin);
      if(automatic&&wide)setAuditLayers(current=>new Set([...current,'wide']));
      const kinds=[columns?`${columns} turning satin ${columns===1?'column':'columns'}`:'',
        fills?`${fills} tatami ${fills===1?'area':'areas'}`:''].filter(Boolean);
      setStatus(automatic&&kinds.length?`Digitized ${kinds.join(' and ')}.`:`${items.length} stitch ${items.length===1?'object':'objects'} added.`);
      if(automatic&&wide)setStatus(message=>message+' Wide areas using tatami are highlighted on the hoop.');
    }
  };
  const changeObject=(patch:Partial<StitchObject>)=>{
    return object&&commit({...project,objects:project.objects.map(item=>item.id===object.id?{...item,...patch}:item)});
  };

  const applyColumnDirection=()=>{
    if(!object||activeColumn===undefined||directionDraft===undefined)return;
    const angle=Number(directionDraft);
    if(directionDraft.trim()===''||!Number.isFinite(angle)||angle< -35||angle>35){
      setStatus('Enter a stitch direction offset from −35° to 35°.');return;
    }
    const satinAngles=Array.from({length:object.paths.length/2},(_,i)=>i===activeColumn?angle:object.satinAngles?.[i]??0);
    if(changeObject({satinAngles})){setDirectionDraft(undefined);setStatus(`Updated stitch direction for column ${activeColumn+1}.`);}
  };

  const setNodePath=(address:NodeAddress,edit:(path:NeedlePoint[])=>NeedlePoint[])=>{
    if(!object)return;
    return changeObject({paths:object.paths.map((path,index)=>index===address.path?edit(path):path)});
  };
  const editNodeCount=(address:NodeAddress,edit:(path:NeedlePoint[])=>NeedlePoint[])=>{
    if(!object)return;
    const paired=object.satinLayout==='turning'?(address.path^1):-1;
    return changeObject({paths:object.paths.map((path,index)=>index===address.path||index===paired?edit(path):path)});
  };
  const boardPoint=(event:MouseEvent<HTMLCanvasElement>|PointerEvent<HTMLCanvasElement>,useSnap=false)=>{
    const rect=event.currentTarget.getBoundingClientRect();
    const x=((event.clientX-rect.left)/rect.width-.5)*hoop.width/zoom+viewCenter.x;
    const y=((event.clientY-rect.top)/rect.height-.5)*hoop.height/zoom+viewCenter.y;
    const precision=useSnap&&(snap||event.shiftKey)?1:10;
    return {x:Math.round(x*precision)/precision,y:Math.round(y*precision)/precision};
  };

  const startNode=(event:PointerEvent<HTMLCanvasElement>)=>{
    if(!reshape||draw||!object||object.mode==='machine'||event.button!==0)return;
    const point=boardPoint(event);
    let closest=8*hoop.width/(event.currentTarget.clientWidth*zoom),address:NodeAddress|undefined;
    object.paths.forEach((path,i)=>{if(activeColumn!==undefined&&Math.floor(i/2)!==activeColumn)return;path.forEach((p,j)=>{
      const d=distance(p,point);if(d<closest){closest=d;address={path:i,index:j};}
    });});
    setNode(address);
    if(!address)return;
    drag.current={address,point:object.paths[address.path][address.index]};
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveNode=(event:PointerEvent<HTMLCanvasElement>)=>{
    if(!drag.current)return;
    const point=boardPoint(event,true);
    drag.current.point=point;setDragPoint(point);
  };
  const finishNode=()=>{
    if(drag.current&&dragPoint){
      const {address,point}=drag.current;
      setNodePath(address,path=>path.map((p,i)=>i===address.index?point:p));
    }
    drag.current=null;setDragPoint(undefined);
  };
  const moveOrder=(delta:number)=>{
    if(!object)return;
    const items=[...project.objects],from=items.indexOf(object),to=from+delta;
    if(to<0||to>=items.length)return;
    [items[from],items[to]]=[items[to],items[from]];
    commit({...project,objects:items.map(useManualOrder)});
  };
  const loadSample=()=>{
    const example=makeEmbroiderySample();
    if(commit({...example,placement:project.placement})){
      chooseObject(example.objects[0].id);showPreview();
    }
  };
  const definePath=(outline=points)=>{
    if(!draw||outline.length<minimumPoints)return;
    if(draw.tool==='rails'&&!draw.firstRail){
      setDraw({...draw,firstRail:outline});setPoints([]);setStatus('Plot the second rail, then finish the satin column.');return;
    }
    if(draw.tool==='hole'){
      if(!object||!outline.every(point=>hitsObject(object,point,.1))){setStatus('Draw the hole entirely inside the selected shape.');return;}
      changeObject({paths:[...object.paths,outline]});setStatus('Hole added.');
    }else{
      const closed=['polygon','rectangle','ellipse'].includes(draw.tool)||draw.mode==='fill'||draw.mode==='applique';
      const path=(draw.tool==='rectangle'||draw.tool==='ellipse')?primitive(draw.tool,outline[0],outline[1]):outline;
      if(closed){
        const bounds=needleBounds(path);if(Math.min(bounds.width,bounds.height)<.35){setStatus('Use a shape at least 0.4 mm wide and tall.');return;}
      }
      const newObject=makeStitchObject(draw.mode,`${modeNames[draw.mode]} ${project.objects.length+1}`,
        draw.firstRail?[draw.firstRail,path]:[(closed&&(draw.mode==='running'||draw.mode==='bean'))?[...path,path[0]]:path],thread);
      if(isSatin(draw.mode))newObject.satinLayout=draw.firstRail?'rails':closed?'shape':'centerline';
      addObjects([newObject]);
    }
    setDraw(undefined);setPoints([]);
  };
  const clickBoard=(event:MouseEvent<HTMLCanvasElement>)=>{
    if(!draw){
      if(!reshape){
        const point=boardPoint(event);
        const hit=objects.slice().reverse().find(item=>hitsObject(item,point,2.3/zoom));
        if(hit)chooseObject(hit.id);
      }
      return;
    }
    if(points.length>=1000)return;
    const point=boardPoint(event,true);
    if(points.length&&distance(point,points.at(-1)!)<.22)return;
    const next=[...points,point];
    if((draw.tool==='rectangle'||draw.tool==='ellipse')&&next.length===2)definePath(next);
    else setPoints(next);
  };
  const openFile=async(file:File)=>{
    if(file.size>20_000_000)throw Error('Choose an embroidery file under 20 MB.');
    const dst=/\.dst$/i.test(file.name),jef=/\.jef$/i.test(file.name);
    const next=dst?decodeDst(await file.arrayBuffer()):jef?decodeJef(await file.arrayBuffer(),file.name):parseEmbroidery(JSON.parse(await file.text()));
    const preview=planEmbroidery(next);
    if(commit(next)){
      chooseObject(next.objects[0]?.id);setReshape(false);setDraw(undefined);setPoints([]);setZoom(1);setViewCenter({x:0,y:0});
      setExpanded(true);
      setAuditLayers(new Set(preview.wideSatin.length?['wide']:[]));
      setStatus(jef?`Opened JEF with ${preview.stitches.toLocaleString()} stitches and its Janome thread colors.`:dst?
        `Imported ${preview.stitches.toLocaleString()} stitches. Check the thread colors before exporting.`:'Editable embroidery opened.');
    }
  };
  const toGarment=(addPlacement=false)=>run(async()=>{
    if(!plan?.stitches)return;
    const {png,width,height,relief,loft}=await embroideryTexture(plan);
    const attached=apply(png,{designId:project.id,name:project.name.trim()||'Garment embroidery',width,height,
      sewnWidth:plan.bounds.width,sewnHeight:plan.bounds.height,stitches:plan.stitches,threads:plan.threads,
      placement:project.placement,design:project,relief,loft,reliefLayered:true},addPlacement?undefined:placed?.id);
    if(!attached)throw Error('Remove a placed design before adding embroidery.');
    setPlacementId(attached);
    closePreview();setStatus('Embroidery placed on the garment.');
  });
  const exportDesign=(format:'project'|'dst'|'jef'|'worksheet'|'png')=>run(async()=>{
    const stem=`Threadlab-${filename(project.name)}`;
    if(format==='project'){
      await save(new Blob([JSON.stringify(project)],{type:'application/json'}),`${stem}-Editable-Embroidery.json`);
    }else{
      if(!plan?.stitches)return;
      if(format==='dst')await save(new Blob([encodeDst(plan,project.name)],{type:'application/octet-stream'}),`${stem}-Machine-Stitches.dst`);
      if(format==='jef')await save(new Blob([encodeJef(plan,project.hoop,project.jefHoop)],{type:'application/octet-stream'}),`${stem}-Janome-Stitches.jef`);
      if(format==='worksheet')await save(new Blob([stitchWorksheet(project.name,plan,project.hoop,project.placement)],{type:'text/html'}),`${stem}-Embroidery-Worksheet.html`);
      if(format==='png')await save((await embroideryTexture(plan)).png,`${stem}-Thread-Preview.png`);
    }
    setStatus('Export saved.');
  });
  const bounds=plan?.bounds;
  const center=()=>{
    if(!bounds)return;
    const x=(bounds.left+bounds.right)/2,y=(bounds.top+bounds.bottom)/2;
    commit(transformEmbroidery(project,p=>({x:p.x-x,y:p.y-y})));
  };
  const resize=()=>{
    const width=Number(designWidth);
    if(!bounds||bounds.width<.1||width<1||width>440){setStatus('Enter a width between 1 and 440 mm.');return;}
    const x=(bounds.left+bounds.right)/2,y=(bounds.top+bounds.bottom)/2,scale=width/bounds.width;
    commit(transformEmbroidery(project,p=>({x:(p.x-x)*scale+x,y:(p.y-y)*scale+y})));
    setDesignWidth('');
  };
  const updatePlacement=(patch:Partial<EmbroideryPlacement>)=>commit({...project,placement:{...project.placement,...patch}});
  const updateReference=(patch:Partial<EmbroideryReference>)=>reference&&commit({...project,reference:{...reference,...patch}});
  const transformSelected=(transform:(p:NeedlePoint,center:NeedlePoint)=>NeedlePoint)=>{
    if(!object)return;
    const points=object.machine?.flatMap(move=>'point' in move?[move.point]:[])??object.paths.flat();
    const {left,top,width,height}=needleBounds(points),center={x:left+width/2,y:top+height/2};
    changeObject(transformStitchObject(object,p=>transform(p,center)));
  };
  const changeStitchType=(mode:DesignMode)=>{
    if(!object||object.mode==='machine'||object.mode===mode)return;
    const rails=isSatin(object.mode)&&object.satinLayout==='rails';
    const turning=object.satinLayout==='turning';
    const closed=area(object)||rails||turning;
    const makeArea=mode==='fill'||mode==='applique'||(isSatin(mode)&&area(object));
    const paths=turning&&!isSatin(mode)?object.satinOutline??object.paths.filter((_,i)=>i%2===0)
      .map((path,i)=>[...path,...object.paths[i*2+1].slice().reverse()]):
      rails&&!isSatin(mode)?[[...object.paths[0],...object.paths[1].slice().reverse()]]:object.paths;
    if(makeArea&&paths.some(path=>path.length<3)){setStatus('Use a closed shape with at least three points for a fill.');return;}
    const layout=isSatin(mode)?turning?'turning':rails?'rails':closed?'shape':'centerline':undefined;
    const next=(mode==='running'||mode==='bean')&&closed?paths.map(path=>[...path,path[0]]):paths;
    const spacing=layout==='turning'?(mode==='puff'?.22:mode==='raised'?.24:.25):stitchDefaults(mode).spacing;
    if(changeObject({...stitchDefaults(mode),mode,paths:next,satinLayout:layout,spacing,
      satinOutline:layout==='turning'?object.satinOutline:undefined,satinGaps:layout==='turning'?object.satinGaps:undefined,
      satinAngles:layout==='turning'?object.satinAngles:undefined,digitized:undefined,loft:undefined,underlayStyle:undefined})){
      setNode(undefined);setSelectedColumn(undefined);setDirectionDraft(undefined);setStatus(`Converted to ${modeNames[mode]}.`);
    }
  };
  const convertTurning=()=>{
    const revised=objects.map(item=>retraceSatinShape(item)??item);
    const converted=revised.filter((item,index)=>item!==objects[index]).length;
    if(!converted){setStatus('This artwork has no narrow satin shapes to convert.');return;}
    if(commit({...project,objects:revised})){setNode(undefined);setStatus(`Converted ${converted} ${converted===1?'shape':'shapes'} to turning satin.`);}
  };
  const fitSelection=()=>{
    const points=activeColumn!==undefined&&object?object.paths.slice(activeColumn*2,activeColumn*2+2).flat():
      object?.machine?.flatMap(move=>'point' in move?[move.point]:[])??object?.paths.flat();
    const region=points?.length?needleBounds(points):bounds;
    if(!region)return;
    setViewCenter({x:(region.left+region.right)/2,y:(region.top+region.bottom)/2});
    setZoom(Math.min(8,Math.max(1,Math.min(hoop.width/Math.max(region.width,1),hoop.height/Math.max(region.height,1))*.75)));
  };
  const resetFraming=()=>{setZoom(1);setViewCenter({x:0,y:0});};
  const duplicateSelected=()=>{
    if(!object)return;
    addObjects([{...useManualOrder(transformStitchObject(object,p=>({x:p.x+3,y:p.y+3}))),id:crypto.randomUUID(),name:`${object.name.slice(0,94)} copy`}]);
  };
  const changeOrder=()=>{
    const sorted=sortThreadColors(objects);
    if(sorted.every((item,i)=>item===objects[i])){setStatus('Thread order is already grouped where the shapes allow.');return;}
    if(commit({...project,objects:sorted.map(useManualOrder)}))setStatus('Grouped non-overlapping shapes by thread color.');
  };
  const machine=object?.machine;
  const recordIndex=Math.max(0,Math.min(machineIndex,(machine?.length??1)-1));
  const machineRecord=machine?.[recordIndex];
  const editMachine=(next:NonNullable<StitchObject['machine']>)=>{
    if(changeObject({machine:next}))setStatus('Machine sequence updated. Review the sew-out before exporting.');
  };
  const applyFabricPreset=(fabric:EmbroideryFabric|'')=>{
    if(!object||object.mode==='machine'||!fabric)return;
    const {spacing,underlay,underlayStyle,underlayLength,compensation}=embroideryFabricSettings(object.mode,fabric,object.satinLayout==='turning');
    changeObject({spacing,underlay,underlayStyle,underlayLength,compensation});
    setStatus('Fabric settings applied to the selected object.');
  };
  const metrics=plan?.stitches?<>
    <dl className="emb-metrics">
      <div><dt>Sewn area</dt><dd>{round(plan.bounds.width)} × {round(plan.bounds.height)} mm</dd></div>
      <div><dt>Stitches</dt><dd>{plan.stitches.toLocaleString()}</dd></div>
      <div><dt>Thread stops</dt><dd>{Math.max(0,plan.threads.length-1)}</dd></div>
      <div><dt>Jumps / trims</dt><dd>{plan.jumps} / {plan.trims}</dd></div>
      <div><dt>Operator stops</dt><dd>{plan.pauses.length}</dd></div>
    </dl>
    {!plan.fitsHoop&&<p className="emb-warning" role="alert">Stitches extend outside the hoop. Center or resize the design, or choose a larger hoop.</p>}
  </>:null;
  const placement=<details className="emb-details">
    <summary>Placement on garment</summary>
    <label>Placement preset<select value={project.placement.position} onChange={e=>{
      const preset=HOOP_POSITIONS[e.target.value];
      if(preset)commit({...project,placement:preset});
    }}><option value="Custom">Custom</option>{Object.keys(HOOP_POSITIONS).map(p=><option key={p}>{p}</option>)}</select></label>
    <div className="emb-fields">
      <label>Side<select value={project.placement.side} onChange={e=>updatePlacement({side:e.target.value as EmbroideryPlacement['side'],position:'Custom'})}>
        {EMBROIDERY_SIDES.map(side=><option key={side}>{side}</option>)}</select></label>
      <label>Rotation (°)<input type="number" min="-180" max="180" step="1" value={project.placement.rotation} onChange={e=>updatePlacement({rotation:Number(e.target.value)})}/></label>
    </div>
    <div className="emb-fields">
      <label>Across (mm)<input type="number" min="-320" max="320" step="1" value={project.placement.x} onChange={e=>updatePlacement({x:Number(e.target.value),position:'Custom'})}/></label>
      <label>Up (mm)<input type="number" min="-440" max="440" step="1" value={project.placement.y} onChange={e=>updatePlacement({y:Number(e.target.value),position:'Custom'})}/></label>
    </div>
    <p className="emb-intro">{metric?'Placement uses the sewn garment’s scale. Offsets start at the center of the garment.':'Placement on this model uses an estimated garment scale.'}</p>
  </details>;

  return <section className="embroidery-studio" aria-label="Embroidery workspace">
    {!expanded&&<>
      {!project.objects.length&&<p className="emb-intro">Open a JEF or DST, digitize artwork, or draw a new design.</p>}
      {project.objects.length>0&&<strong>{project.name}</strong>}
      {metrics}
      <div className="emb-actions">
        <button className="studio-button studio-primary" onClick={showPreview}>Open stitch editor</button>
        <button className="studio-button" onClick={()=>fileInput.current?.click()}>Open JEF, DST or design</button>
        {!project.objects.length&&<button className="studio-button" onClick={loadSample}>Load sample patch</button>}
      </div>
      {placement}
      <div className="emb-actions">
        <button className="studio-button" disabled={!validPlan} onClick={()=>void toGarment()}>{placed?'Update garment embroidery':'Place embroidery on garment'}</button>
        {placed&&<button className="studio-button" disabled={!validPlan} onClick={()=>void toGarment(true)}>Add another placement</button>}
      </div>
      {!!placements.length&&<ul className="emb-placements">{placements.map(({id,spec})=><li key={id}>
        <div><strong>{spec.name}</strong><small>{spec.placement.position}</small></div>
        <div className="emb-placement-actions">
          <button className="studio-button" aria-label={`Inspect ${spec.name} at ${spec.placement.position}`} onClick={()=>inspect(id)}>Inspect</button>
          {(spec.design||spec.designId===project.id)&&<button className="studio-button" aria-label={`Edit ${spec.name} at ${spec.placement.position}`} onClick={()=>{
            const next={...(spec.design??project),placement:spec.placement};
            if(commit(next)){setSelected(next.objects[0]?.id);setPlacementId(id);showPreview();}
          }}>Edit</button>}
          <button className="studio-button" aria-label={`Remove ${spec.name} from ${spec.placement.position}`} onClick={()=>{
            remove(id);setStatus('Embroidery removed from the garment.');
          }}>Remove</button>
        </div>
      </li>)}</ul>}
      {status&&<p role="status" className="emb-status">{status}</p>}
    </>}
    <input ref={artworkInput} hidden type="file" accept="image/png,image/jpeg,image/webp,.svg" onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';
      if(file)void run(async()=>addObjects(await digitizeArtwork(file,file.name.replace(/\.[^.]+$/,''),{...trace,thread}),true));
    }}/>
    <input ref={referenceInput} hidden type="file" accept="image/png,image/jpeg,image/webp,.svg" onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';
      if(file)void run(async()=>{
        const next=await tracingReference(file,file.name,trace);
        if(commit({...history.current.current,reference:next}))setStatus('Tracing image loaded. Choose a stitch and draw over it.');
      });
    }}/>
    <input ref={fileInput} hidden type="file" accept=".jef,.dst,.json,application/json" onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(file)void run(()=>openFile(file));
    }}/>
    {expanded&&<section className="emb-editor" role="dialog" aria-modal="true" aria-label="Embroidery stitch editor"
      onKeyDown={event=>{
        if(event.key!=='Escape')return;
        event.stopPropagation();if(draw){setDraw(undefined);setPoints([]);}else closePreview();
      }}>
      <div className="emb-editor-header">
        <div><h2>Embroidery stitch editor</h2><p>Digitize artwork, edit stitch objects, and preview the sew-out.</p></div>
        <div className="emb-header-actions">
          <button className="studio-button" disabled={!validPlan||!plan?.fitsHoop} onClick={()=>void exportDesign('dst')}>Export DST</button>
          <button className="studio-button studio-primary" disabled={!validPlan||!plan?.fitsHoop} onClick={()=>void exportDesign('jef')}>Export JEF</button>
          <button className="studio-button" autoFocus onClick={closePreview}>Close editor</button>
        </div>
      </div>
      <div className="emb-editor-tools">
        <button className="studio-button" disabled={busy} onClick={()=>fileInput.current?.click()}>Open JEF, DST or design</button>
        <button className="studio-button" disabled={busy} onClick={()=>referenceInput.current?.click()}>Load image to trace</button>
        {(!!objects.length||reference)&&<button className="studio-button" onClick={()=>{commit(newEmbroidery());chooseObject(undefined);setPoints([]);setDraw(undefined);setAuditLayers(new Set());resetFraming();}}>New design</button>}
        {!project.objects.length&&<button className="studio-button" onClick={loadSample}>Load sample patch</button>}
        <button className="studio-button" onClick={()=>{history.undo();setNode(undefined);setDirectionDraft(undefined);setCursor(null);setRunning(false);onDirty();}}>Undo</button>
        <button className="studio-button" onClick={()=>{history.redo();setNode(undefined);setDirectionDraft(undefined);setCursor(null);setRunning(false);onDirty();}}>Redo</button>
        <button className="studio-button studio-primary" disabled={!validPlan} onClick={()=>void toGarment()}>{placed?'Update on garment':'Place on garment'}</button>
      </div>
      <div className="emb-auto-settings" role="group" aria-label="Auto-digitizing settings">
        <label>Fabric<select value={trace.fabric} onChange={e=>setTrace({...trace,fabric:e.target.value as EmbroideryFabric})}>
          {Object.entries(EMBROIDERY_FABRICS).map(([value,name])=><option key={value} value={value}>{name}</option>)}
        </select></label>
        <label>Auto-digitizing method<select value={trace.method} onChange={e=>setTrace({...trace,method:e.target.value as ArtworkTrace['method']})}>
          <option value="auto">Turning satin and fill</option>{drawModes.filter(mode=>mode!=='applique').map(mode=><option key={mode} value={mode}>{modeNames[mode]}</option>)}
        </select></label>
        <label>Design width (mm)<input type="number" min="10" max="200" step=".1" value={trace.width}
          onChange={e=>{const n=e.target.valueAsNumber;if(n>=10&&n<=200)setTrace({...trace,width:n});}}/></label>
        <button className="studio-button studio-primary" disabled={busy} onClick={()=>artworkInput.current?.click()}>Auto-digitize image</button>
      </div>
      <div className="emb-editor-grid">
        <div className="emb-board">
          <div className="emb-drawing-tools" role="group" aria-label="Draw stitch objects">
            <label>Stitch type<select value={drawMode} onChange={e=>{
              const mode=e.target.value as DesignMode;setDrawMode(mode);if(drawTool==='rails'&&!isSatin(mode))setDrawTool('path');
            }}>{drawModes.map(mode=><option value={mode} key={mode}>{modeNames[mode]}</option>)}</select></label>
            <label>Shape<select value={drawTool} onChange={e=>setDrawTool(e.target.value as Exclude<DrawingTool,'hole'>)}>
              {Object.entries(shapeTools).map(([tool,label])=><option key={tool} value={tool} disabled={tool==='rails'&&!isSatin(drawMode)}>{label}</option>)}
            </select></label>
            <button className="studio-button studio-primary" onClick={()=>startSketch(drawMode,drawTool)}>Draw shape</button>
            <button className="studio-button" aria-pressed={reshape} disabled={!object||object.mode==='machine'} onClick={()=>{
              setDraw(undefined);setPoints([]);setReshape(!reshape);setNode(undefined);setStatus(reshape?'':'Drag a point on the selected outline to reshape it.');
            }}>Reshape</button>
            <button className="studio-button" disabled={!object||!area(object)} onClick={()=>object&&startSketch(object.mode as DesignMode,'hole')}>Add hole</button>
            {draw&&<>
              <button className="studio-button" disabled={!points.length} onClick={()=>setPoints(points.slice(0,-1))}>Undo point</button>
              {draw.tool!=='ellipse'&&draw.tool!=='rectangle'&&<button className="studio-button studio-primary" disabled={points.length<minimumPoints}
                onClick={()=>definePath()}>{draw.tool==='rails'?(draw.firstRail?'Finish column':'Finish first rail'):'Finish shape'}</button>}
              <button className="studio-button" onClick={()=>{setDraw(undefined);setPoints([]);setStatus('Drawing canceled.');}}>Cancel drawing</button>
            </>}
            {reshape&&object&&node&&selectedNode&&<>
              <button className="studio-button" onClick={()=>{
                editNodeCount(node,ring=>{
                  const current=ring[node.index],after=ring[node.index+1]??(area(object)?ring[0]:ring[Math.max(0,node.index-1)]);
                  return [...ring.slice(0,node.index+1),{x:(current.x+after.x)/2,y:(current.y+after.y)/2},...ring.slice(node.index+1)];
                });
                setNode({...node,index:node.index+1});
              }}>Insert point</button>
              <button className="studio-button" disabled={object.paths[node.path].length<=(area(object)?3:2)} onClick={()=>{
                editNodeCount(node,path=>path.filter((_,i)=>i!==node.index));setNode(undefined);
              }}>Delete point</button>
            </>}
          </div>
          <div className="emb-hoop-view">
            <canvas ref={canvas} className={draw?'is-drawing':reshape?'is-reshaping':undefined} aria-label="Millimetre hoop and stitch preview"
              style={{aspectRatio:`${project.hoop.width} / ${project.hoop.height}`}}
              onClick={clickBoard} onPointerDown={startNode} onPointerMove={moveNode} onPointerUp={finishNode}
              onPointerCancel={()=>{drag.current=null;setDragPoint(undefined);}}/>
          </div>
          <div className="emb-board-tools" role="group" aria-label="Hoop view controls">
            <button className="studio-button" disabled={zoom<=1} aria-label="Zoom out" onClick={()=>setZoom(Math.max(1,zoom/1.4))}>−</button>
            <button className="studio-button" disabled={zoom>=8} aria-label="Zoom in" onClick={()=>setZoom(Math.min(8,zoom*1.4))}>+</button>
            <button className="studio-button" onClick={resetFraming}>Fit hoop</button>
            <button className="studio-button" disabled={!plan?.stitches} onClick={fitSelection}>Zoom to selection</button>
            <label><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/> Snap to mm</label>
            {reference&&<label><input type="checkbox" checked={reference.visible} onChange={e=>updateReference({visible:e.target.checked})}/> Image guide</label>}
          </div>
          <div className="emb-player" aria-label="Stitch player">
            <button className="studio-button" disabled={!validPlan} onClick={()=>{
              if(!running&&playhead>=totalMoves)setCursor(0);
              setRunning(!running);
            }}>{running?'Pause':'Play stitches'}</button>
            <label><span>Stitch {needleStep[Math.min(playhead,needleStep.length-1)].toLocaleString()} of {plan?.stitches.toLocaleString()??'0'}</span>
              <input type="range" min="0" max={totalMoves} value={playhead} disabled={!validPlan} onChange={e=>{setRunning(false);setCursor(Number(e.target.value));}}/></label>
            <label><input type="checkbox" checked={travel} onChange={e=>setTravel(e.target.checked)}/> Show jumps</label>
          </div>
          {(status||result.error)&&<p role={result.error?'alert':'status'} className="emb-status">{result.error||status}</p>}
        </div>
        <div className="emb-inspector">
          <label>Design name<input maxLength={100} value={project.name} onChange={e=>commit({...project,name:e.target.value})}/></label>
          {metrics}
          <details className="emb-details" open>
            <summary>Hoop and size</summary>
            <label>Hoop preset<select value={HOOPS.some(([w,h])=>w===project.hoop.width&&h===project.hoop.height)?`${project.hoop.width}×${project.hoop.height}`:'custom'} onChange={e=>{
              const [width,height]=e.target.value.split('×').map(Number);if(width)commit({...project,hoop:{width,height}});
            }}><option value="custom">Custom</option>{HOOPS.map(([w,h])=><option key={`${w}×${h}`} value={`${w}×${h}`}>{w} × {h} mm</option>)}</select></label>
            <div className="emb-fields">{(['width','height'] as const).map(key=><label key={key}>Hoop {key} (mm)<input type="number" min="25" max="450" value={project.hoop[key]}
              onChange={e=>{const n=e.target.valueAsNumber;if(n>=25&&n<=450)commit({...project,hoop:{...project.hoop,[key]:n}});}}/></label>)}</div>
            <div className="emb-actions"><button className="studio-button" disabled={!validPlan} onClick={center}>Center in hoop</button>
              <label>New width (mm)<input type="number" min="1" max="440" value={designWidth} onChange={e=>setDesignWidth(e.target.value)}/></label>
              <button className="studio-button" disabled={!validPlan||!designWidth} onClick={resize}>Resize</button></div>
            <label><input type="checkbox" checked={project.trimJumps} onChange={e=>commit({...project,trimJumps:e.target.checked})}/> Trim long jumps</label>
          </details>
          <details className="emb-details">
            <summary>Artwork and lettering</summary>
            <label>Thread colors<select value={trace.colors} onChange={e=>setTrace({...trace,colors:Number(e.target.value)})}>
              {[1,2,3,4,5,6,8,10,12].map(n=><option key={n}>{n}</option>)}</select></label>
            {(trace.method==='auto'||(trace.method&&isSatin(trace.method)))&&<label>Fine satin details<select value={trace.minimumDetail??'auto'}
              onChange={e=>setTrace({...trace,minimumDetail:e.target.value==='auto'?undefined:Number(e.target.value)})}>
              <option value="auto">Simplify hairline borders</option><option value="0.48">Keep more fine detail</option><option value="0">Keep all outlines</option>
            </select></label>}
            <label>Image background<select value={trace.background} onChange={e=>setTrace({...trace,background:e.target.value as ArtworkTrace['background']})}>
              <option value="keep">Use image transparency</option><option value="edge">Remove solid edge background</option><option value="white">Remove white</option><option value="black">Remove black</option>
            </select></label>
            {source&&<button className="studio-button" disabled={busy} onClick={()=>void run(async()=>addObjects(await digitizeArtwork(source.url,source.name,{...trace,thread}),true))}>Digitize selected garment artwork</button>}
            {reference&&<div className="emb-reference">
              <p>{reference.name}</p>
              <div className="emb-fields"><label>Image width (mm)<input type="number" min="1" max="450" value={round(reference.width)} onChange={e=>{
                const width=e.target.valueAsNumber;if(width>=1&&width<=450)updateReference({width,height:Math.min(600,reference.height*width/reference.width)});
              }}/></label><label>Image opacity<input type="range" min="0" max="1" step=".05" value={reference.opacity}
                onChange={e=>updateReference({opacity:e.target.valueAsNumber})}/></label></div>
              <div className="emb-fields">{(['x','y'] as const).map(axis=><label key={axis}>Image {axis.toUpperCase()} (mm)<input type="number" min="-440" max="440"
                value={reference[axis]} onChange={e=>{const offset=e.target.valueAsNumber;if(Math.abs(offset)<=440)updateReference({[axis]:offset});}}/></label>)}</div>
              <div className="emb-actions"><button className="studio-button" disabled={busy} onClick={()=>void run(async()=>{
                const items=await digitizeArtwork(reference.url,reference.name,{...trace,width:reference.width,background:'keep',thread});
                addObjects(items.map(item=>transformStitchObject(item,p=>({x:p.x+reference.x,y:p.y+reference.y}))),true);
              })}>Digitize this image</button><button className="studio-button" onClick={()=>commit({...project,reference:undefined})}>Remove image guide</button></div>
            </div>}
            <label>Lettering<input value={text} maxLength={40} onChange={e=>setText(e.target.value)}/></label>
            <label>Lettering font<select value={font} onChange={e=>setFont(e.target.value)}>
              <option value="sans-serif">Sans serif</option><option value="serif">Serif</option><option value="monospace">Monospace</option></select></label>
            <button className="studio-button" disabled={busy||!text.trim()} onClick={()=>void run(async()=>addObjects(await digitizeLettering(text.trim(),trace.width,thread,font,trace.method,trace.fabric),true))}>Add lettering</button>
            <label>New object thread<input type="color" value={thread} onChange={e=>setThread(e.target.value)}/></label>
          </details>
          <details className="emb-details" open={project.objects.length>0?true:undefined}>
            <summary>Stitch order</summary>
            {objects.length>1&&<button className="studio-button" onClick={changeOrder}>Group thread colors</button>}
            {objects.some(item=>item.satinLayout==='shape')&&<button className="studio-button" onClick={convertTurning}>Convert to turning satin</button>}
            <ol className="emb-object-list">
              {project.objects.map(item=><li key={item.id}><button type="button" className="studio-button" aria-pressed={item.id===selected} onClick={()=>chooseObject(item.id)}>
                <i style={{background:item.color}}/>{item.name||modeNames[item.mode]}<small>{modeNames[item.mode]}</small></button></li>)}
            </ol>
            {object&&<>
              <div className="emb-actions">
                <button className="studio-button" disabled={project.objects[0]===object} onClick={()=>moveOrder(-1)}>Move earlier</button>
                <button className="studio-button" disabled={project.objects.at(-1)===object} onClick={()=>moveOrder(1)}>Move later</button>
                <button className="studio-button" onClick={duplicateSelected}>Duplicate</button>
                <button className="studio-button" onClick={()=>{commit({...project,objects:project.objects.filter(item=>item.id!==object.id)});chooseObject(undefined);}}>Remove</button>
              </div>
              <label>Object name<input maxLength={100} value={object.name} onChange={e=>changeObject({name:e.target.value})}/></label>
              <label>Object thread<input type="color" value={object.color} onChange={e=>changeObject({color:e.target.value})}/></label>
              {object.satinLayout==='turning'&&<div className="emb-column-tools">
                <label>Satin column<select value={activeColumn??''} onChange={e=>{
                  const column=e.target.value===''?undefined:Number(e.target.value);
                  setSelectedColumn(column);setDirectionDraft(undefined);setNode(undefined);
                  setDraw(undefined);setPoints([]);setReshape(column!==undefined);
                }}>
                  <option value="">All {object.paths.length/2} {object.paths.length===2?'column':'columns'}</option>
                  {Array.from({length:object.paths.length/2},(_,i)=><option key={i} value={i}>Column {i+1}</option>)}
                </select></label>
                {activeColumn!==undefined&&<div className="emb-actions">
                  <label>Stitch direction offset (°)<input type="number" min="-35" max="35" step="1"
                    value={directionDraft??object.satinAngles?.[activeColumn]??0} onChange={e=>setDirectionDraft(e.target.value)}
                    onKeyDown={e=>{if(e.key==='Enter')applyColumnDirection();}}/></label>
                  <button className="studio-button" disabled={directionDraft===undefined} onClick={applyColumnDirection}>Apply direction</button>
                </div>}
              </div>}
              {object.mode!=='machine'&&<>
                <label>Object stitch type<select value={object.mode} onChange={e=>changeStitchType(e.target.value as DesignMode)}>
                  {drawModes.map(mode=><option value={mode} key={mode}>{modeNames[mode]}</option>)}
                </select></label>
                {object.mode!=='bean'&&object.mode!=='running'&&<label>Fabric settings<select value="" onChange={e=>applyFabricPreset(e.target.value as EmbroideryFabric|'')}>
                  <option value="">Choose a starting point</option>{Object.entries(EMBROIDERY_FABRICS).map(([value,name])=>
                    <option key={value} value={value}>{name}</option>)}
                </select></label>}
                <div className="emb-fields">
                  {!isSatin(object.mode)&&<label>Stitch length (mm)<input type="number" min="1" max="7" step=".1" value={object.length} onChange={e=>{
                    const n=e.target.valueAsNumber;if(n>=1&&n<=7)changeObject({length:n});
                  }}/></label>}
                  {object.mode!=='running'&&object.mode!=='bean'&&<label>Row spacing (mm)<input type="number" min=".18" max="2.5" step=".01" value={object.spacing} onChange={e=>{
                    const n=e.target.valueAsNumber;if(n>=.18&&n<=2.5)changeObject({spacing:n});
                  }}/></label>}
                </div>
                {(object.mode==='fill'||object.satinLayout==='shape')&&<label>Stitch angle (°)<input type="number" min="-180" max="180" step="1" value={Math.round(object.angle)} onChange={e=>changeObject({angle:Number(e.target.value)})}/></label>}
                {(isSatin(object.mode)||object.mode==='applique')&&<>
                  <div className="emb-fields">
                    {(!object.satinLayout||object.satinLayout==='centerline')&&<label>Column width (mm)<input type="number" min=".4" max="11" step=".1" value={object.width} onChange={e=>changeObject({width:Number(e.target.value)})}/></label>}
                    <label>Pull compensation (mm)<input type="number" min="0" max=".5" step=".01" value={object.compensation} onChange={e=>changeObject({compensation:Number(e.target.value)})}/></label>
                  </div>
                  <label>Split satin above (mm)<input type="number" min="3" max="11.8" step=".1" value={object.maxSpan??7.8} onChange={e=>changeObject({maxSpan:Number(e.target.value)})}/></label>
                  {object.mode==='raised'&&<label>Satin layers<select value={object.layers??3} onChange={e=>changeObject({layers:Number(e.target.value)})}>
                    {[2,3,4].map(n=><option key={n}>{n}</option>)}
                  </select></label>}
                  {(object.mode==='puff'||object.mode==='raised')&&<label>Preview height (mm)<input type="number" min=".15" max="4" step=".05"
                    value={object.loft??(object.mode==='puff'?2.5:1.15)} onChange={e=>changeObject({loft:Number(e.target.value)})}/></label>}
                </>}
                {object.mode!=='running'&&object.mode!=='bean'&&<>
                  <label><input type="checkbox" checked={object.underlay} onChange={e=>changeObject({underlay:e.target.checked})}/> Sew underlay</label>
                  {object.underlay&&<div className="emb-fields">
                    <label>Underlay style<select value={object.underlayStyle??(object.mode==='fill'?'zigzag':'center')}
                      onChange={e=>changeObject({underlayStyle:e.target.value as StitchObject['underlayStyle']})}>
                      {object.mode!=='fill'&&<><option value="center">Center run</option><option value="adaptive">By column width</option></>}
                      <option value="edge">Edge run</option><option value="zigzag">{object.mode==='fill'?'Crosshatch':'Zigzag'}</option><option value="combined">Combined</option>
                    </select></label>
                    {(object.underlayStyle??(object.mode==='fill'?'zigzag':'center'))!=='zigzag'&&
                      <label>Underlay stitch length (mm)<input type="number" min="1" max="5" step=".1"
                        value={object.underlayLength??2.6} onChange={e=>{const n=e.target.valueAsNumber;if(n>=1&&n<=5)changeObject({underlayLength:n});}}/></label>}
                  </div>}
                </>}
                <div className="emb-checks"><label><input type="checkbox" checked={object.tieOff!==false} onChange={e=>changeObject({tieOff:e.target.checked})}/> Tie in and tie off</label>
                  <label><input type="checkbox" checked={!!object.reverse} onChange={e=>changeObject({reverse:e.target.checked})}/> Reverse stitch order</label></div>
              </>}
              {object.mode==='machine'&&<>
                <label>Thread appearance<select value={(object.loft??.34)>.8?'raised':'flat'} onChange={e=>changeObject({loft:e.target.value==='raised'?2.45:.34})}>
                  <option value="flat">Flat embroidery</option><option value="raised">Raised embroidery</option>
                </select></label>
                <p className="emb-intro">The appearance setting changes the preview. Machine files supply needle positions and thread changes.</p>
                {machineRecord&&machine&&<details className="emb-details emb-machine-record">
                  <summary>Edit machine commands</summary>
                  <label>Command ({machine.length.toLocaleString()} total)<input type="number" min="1" max={machine.length} value={recordIndex+1}
                    onChange={e=>setMachineIndex(Math.max(0,Math.min(machine.length-1,Math.round(e.target.valueAsNumber||1)-1)))}/></label>
                  <p className="emb-intro">{machineRecord.kind==='pause'?PAUSE_TEXT[machineRecord.reason]:machineRecord.kind==='jump'?'Jump':machineRecord.kind==='trim'?'Trim':'Needle penetration'}</p>
                  {'point' in machineRecord&&<div className="emb-fields">{(['x','y'] as const).map(axis=><label key={axis}>Needle {axis.toUpperCase()} (mm)<input type="number" step=".1" min="-600" max="600"
                    value={machineRecord.point[axis]} onChange={e=>{
                      const value=e.target.valueAsNumber;if(Math.abs(value)>600||!Number.isFinite(value))return;
                      editMachine(machine.map((move,index)=>index===recordIndex?{...machineRecord,point:{...machineRecord.point,[axis]:value}}:move));
                    }}/></label>)}</div>}
                  <div className="emb-actions">
                    <button className="studio-button" onClick={()=>editMachine([...machine.slice(0,recordIndex),{kind:'trim'},...machine.slice(recordIndex)])}>Insert trim</button>
                    <button className="studio-button" onClick={()=>editMachine([...machine.slice(0,recordIndex),{kind:'pause',reason:'machine'},...machine.slice(recordIndex)])}>Insert stop</button>
                    <button className="studio-button" disabled={machine.length<=1} onClick={()=>editMachine(machine.filter((_,i)=>i!==recordIndex))}>Delete command</button>
                  </div>
                </details>}
              </>}
              <div className="emb-fields"><label>Move X (mm)<input type="number" min="-250" max="250" value={shiftX} onChange={e=>setShiftX(Number(e.target.value))}/></label>
                <label>Move Y (mm)<input type="number" min="-250" max="250" value={shiftY} onChange={e=>setShiftY(Number(e.target.value))}/></label></div>
              <div className="emb-actions">
                <button className="studio-button" disabled={!shiftX&&!shiftY} onClick={()=>{
                  transformSelected(p=>({x:p.x+shiftX,y:p.y+shiftY}));setShiftX(0);setShiftY(0);
                }}>Move object</button>
                <button className="studio-button" onClick={()=>transformSelected((p,c)=>({x:2*c.x-p.x,y:p.y}))}>Mirror</button>
                <button className="studio-button" onClick={()=>{
                  if(!object)return;
                  const shape=object.machine?.flatMap(move=>'point' in move?[move.point]:[])??object.paths.flat();
                  const box=needleBounds(shape),x=box.left+box.width/2,y=box.top+box.height/2;
                  const rotated=transformStitchObject(object,p=>({x:x-(p.y-y),y:y+(p.x-x)}));
                  changeObject({...rotated,angle:((object.angle+270)%360)-180});
                }}>Rotate 90°</button>
              </div>
            </>}
          </details>
          {!!plan?.threads.length&&<details className="emb-details">
            <summary>Thread sequence</summary><ol className="emb-thread-list">{plan.threads.map((item,index)=><li key={index}>
              <i style={{background:item.color}}/>{item.color.toUpperCase()} <span>{item.stitches.toLocaleString()} stitches</span>
            </li>)}</ol>
          </details>}
          {!!plan?.stitches&&audit&&<details className="emb-details" open={auditLayers.size||plan.warnings.length?true:undefined}>
            <summary>Sew-out check</summary>
            <p className="emb-intro">Longest stitch {plan.longestMm.toFixed(1)} mm · {(plan.threadMm/1000).toFixed(1)} m estimated top-thread path</p>
            <p className="emb-intro">Total jump travel {audit.jumpDistance.toFixed(1)} mm</p>
            <div className="emb-audit-controls" role="group" aria-label="Findings on the hoop">
              {([
                ['short',`Short stitches (< ${SHORT_STITCH_MM} mm)`],['dense','Crowded areas'],
                ['jump',`Long jumps (> ${LONG_JUMP_MM} mm)`],['wide','Wide satin and fill areas'],
              ] as const).map(([layer,label])=><label key={layer}>
                <input type="checkbox" disabled={!audit[layer].length} checked={auditLayers.has(layer)&&!!audit[layer].length} onChange={e=>{
                  const checked=e.target.checked;
                  setAuditLayers(current=>{const next=new Set(current);if(checked)next.add(layer);else next.delete(layer);return next;});
                }}/>
                <i style={{background:SEW_OUT_COLORS[layer]}} aria-hidden="true"/><span>{label}</span><strong>{audit[layer].length}</strong>
              </label>)}
            </div>
            {audit.wide.some(area=>area.fill)&&<p className="emb-intro">Purple fill areas use flat tatami. Select a shape in Stitch order to edit its stitch type.</p>}
            {!!plan.pauses.length&&<ol className="emb-audit">{plan.pauses.map((step,index)=><li key={index}>After stitch {step.at.toLocaleString()}. {PAUSE_TEXT[step.reason]}.</li>)}</ol>}
            {!!plan.warnings.length&&<ul className="emb-audit emb-warning">{plan.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul>}
          </details>}
          {placement}
          <details className="emb-details" open>
            <summary>Save and export</summary><div className="emb-actions">
              <button className="studio-button" disabled={!validPlan} onClick={()=>void exportDesign('project')}>Save editable design</button>
              <button className="studio-button" disabled={!validPlan} onClick={()=>void exportDesign('worksheet')}>Thread worksheet</button>
              <button className="studio-button" disabled={!validPlan} onClick={()=>void exportDesign('png')}>Thread PNG</button>
            </div>
            <p className="emb-intro">The worksheet lists thread colors and operator stops for the sew-out.</p>
          </details>
        </div>
      </div>
    </section>}
  </section>;
}
