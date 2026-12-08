import * as THREE from 'three';
import type {StitchSettings} from './draft-topstitch';
import {DEFAULT_PHYSICS} from './draft-cloth';
import {samplePatternEdge} from './draft-pattern-mesh';
import {buildFittedTopPattern} from './hoodie-fit';
import {HOODIE_BLOCK_SIZE, hoodieMeasurements} from './hoodie-sizing';
import {buildPantsPattern} from './pants-fit';
import {buildSkirtPattern, buildTankPattern} from './draft-wearables';
export {DraftCloth, DEFAULT_PHYSICS, type ClothPanel} from './draft-cloth';
export type DraftPoint={x:number;y:number};
export type DraftPiece={id:string;name:string;points:DraftPoint[];layout:[number,number];placement:string;offset:[number,number,number];pinned:number[];attachTo?:string;curves?:Record<number,number>;grainAngle?:number;layer?:number};
export type DraftSeam={id:string;a:string;edgeA:number;b:string;edgeB:number;reverse:boolean;start?:number;mode?:'seam'|'gather';ease?:number};
export type DraftStyle='T-shirt'|'Tank top'|'Crewneck'|'Overshirt'|'Work jacket'|'Bomber jacket'|'Hoodie'|'Wide-leg pants'|'Straight skirt';
export const DRAFT_STYLES:DraftStyle[]=['Hoodie','Crewneck','T-shirt','Tank top','Overshirt','Work jacket','Bomber jacket','Wide-leg pants','Straight skirt'];
export const isJacketDraft = (style: DraftStyle) => style === 'Work jacket' || style === 'Bomber jacket' || style === 'Overshirt';
export type FittingBase='male'|'female';
export type DraftPhysics={thicknessMm:number;friction:number;damping:number;substeps:number;selfCollision:boolean;bending?:number};
export type DraftReference={url:string;width:number;x:number;y:number;opacity:number};
export type DraftProject={schema:'threadlab-draft-2';style:DraftStyle;pieces:DraftPiece[];seams:DraftSeam[];allowance:number;color:string;stitch:string;stiffness:number;fabricGsm:number;fit:'standard'|'oversized';base:FittingBase;chest:number;length:number;sleeve:number;closure:'none'|'buttons'|'zip';opening:number;pockets:'none'|'left'|'right'|'both';flaps:boolean;avatar:boolean;physics?:DraftPhysics;topstitch?:StitchSettings;topstitchEdges?:{piece:string;edge:number}[];cut?:'fitted-hoodie'|'retail-hoodie'|'mockup-hoodie-v2'|'fitted-top'|'fitted-pants'|'fitted-tank'|'fitted-skirt';distress?:number;reference?:DraftReference};
const piece=(id:string,name:string,xy:number[],placement:string,layout:[number,number],pinned:number[]=[],attachTo?:string):DraftPiece=>({id,name,points:Array.from({length:xy.length/2},(_,i)=>({x:xy[i*2],y:xy[i*2+1]})),placement,layout,pinned,offset:[0,0,0],attachTo});
export function createDraft(style:DraftStyle='Hoodie',overrides:Partial<DraftProject>={}):DraftProject{
  const female = overrides.base === 'female';
  const measurements = style === 'Hoodie' ? hoodieMeasurements(overrides.base ?? 'male', HOODIE_BLOCK_SIZE, overrides.fit ?? 'standard')
    : style === 'Wide-leg pants' ? { length: female ? 101 : 105 }
    : style === 'Straight skirt' ? { length: female ? 43 : 46, chest: female ? 104 : 112 }
    : style === 'Tank top' ? { length: female ? 53 : 57, chest: female ? 91 : 104 }
    : style === 'Crewneck' ? { length: female ? 53 : 57, chest: female ? 112 : 124, sleeve: female ? 54 : 60, distress: .5 }
    : style === 'Overshirt' ? { length: female ? 62 : 67, chest: female ? 112 : 122,
      sleeve: female ? 54 : 60, fabricGsm: 230, closure: 'buttons' as const, opening: .17, pockets: 'left' as const }
    : { length: female ? 56 : 62, sleeve: style === 'T-shirt' ? 24 : female ? 53 : 58 };
  return createPattern(style, { ...measurements, ...overrides });
}

function createPattern(style: DraftStyle, overrides: Partial<DraftProject>, legacy = false): DraftProject {
  const jacket = isJacketDraft(style);
  const d:DraftProject={schema:'threadlab-draft-2',style,pieces:[],seams:[],allowance:1,color:'#202225',stitch:'#e8e4dc',stiffness:style==='Hoodie'?.92:.88,fabricGsm:style==='Hoodie'?460:300,fit:style==='Crewneck'?'oversized':'standard',base:'male',chest:style==='Hoodie'?128:120,length:style==='Hoodie'?64:68,sleeve:style==='T-shirt'?24:style==='Hoodie'?61:58,closure:jacket?'zip':'none',opening:0,pockets:jacket?'both':'none',flaps:false,avatar:true,physics:{...DEFAULT_PHYSICS},...overrides};
  d.style=style;d.pieces=[];d.seams=[];if(legacy&&style==='Hoodie')d.length=Math.min(d.length,d.base==='female'?60:64);
  d.cut = undefined;
  if (!legacy) {
    if (style === 'Tank top') return buildTankPattern(d);
    if (style === 'Straight skirt') return buildSkirtPattern(d);
    if (style === 'Wide-leg pants') return buildPantsPattern(d);
    return buildFittedTopPattern(d);
  }
  const seam=(a:string,ea:number,b:string,eb:number,reverse=false,start=0)=>d.seams.push({id:`${a}-${ea}-${b}-${eb}`,a,edgeA:ea,b,edgeB:eb,reverse,start});
  const w=d.chest/2,h=d.length,arm=style==='Hoodie'?30:22;
  const body=(depth:number)=>{const inner=style==='Hoodie'?.40:.33,curve=style==='Hoodie'?.42:.34;return [0,6,w*inner,0,w*curve,depth*.6,w/2,depth,w*(1-curve),depth*.6,w*(1-inner),0,w,6,w,arm,w,h,0,h,0,arm];};
  if(style==='Wide-leg pants'){
    const width=d.chest/4,leg=d.length;
    for(const side of ['left','right'])for(const face of ['front','back']){const id=`${side}-${face}`;d.pieces.push(piece(id,`${side} leg ${face}`,[0,0,width,0,width+3,leg,0,leg],id,[side==='left'?5:95,face==='front'?5:leg+20],[0,1]));}
    for(const s of ['left','right']){seam(`${s}-front`,1,`${s}-back`,3,true);seam(`${s}-front`,3,`${s}-back`,1,true);}return d;
  }
  d.pieces.push(piece('back','Back body',body(style==='Hoodie'?2:3),'back',[w+18,5],style==='Hoodie'?[]:[1,5]));
  if(style==='Work jacket'){
    d.pieces.push(piece('front-left','Left front',[0,6,w*.33,0,w*.34,6,w/2,10,w/2,h,0,h,0,arm],'front',[5,5],[1]));
    d.pieces.push(piece('front-right','Right front',[w/2,10,w*.66,6,w*.67,0,w,6,w,arm,w,h,w/2,h],'front',[5,5],[2]));
    seam('front-left',0,'back',0);seam('front-right',2,'back',5);seam('front-left',5,'back',9);seam('front-right',4,'back',7);
    if(d.closure!=='none')seam('front-left',3,'front-right',6,true,d.opening);
  }else{d.pieces.push(piece('front','Front body',body(style==='Hoodie'?4:10),'front',[5,5],style==='Hoodie'?[]:[1,5]));for(const edge of [0,5,7,9])seam('front',edge,'back',edge);}
  const circumference=(arm-6)*2,wrist=style==='T-shirt'?circumference:25;
  for(const side of ['left','right']){const id=`${side}-sleeve`;d.pieces.push(piece(id,`${side} sleeve`,[0,0,circumference/2,0,circumference,0,(circumference+wrist)/2,d.sleeve,(circumference-wrist)/2,d.sleeve],id,[5+(side==='left'?0:70),h+25]));seam(id,2,id,4,true);const front=style==='Work jacket'?`front-${side}`:'front';seam(id,0,front,side==='left'?(style==='Work jacket'?6:10):(style==='Work jacket'?3:6),side==='left');seam(id,1,'back',side==='left'?10:6,side==='right');}
  if(style==='Work jacket'){
    const neck:[string,number,boolean][]=[['front-left',2,true],['front-left',1,true],['back',1,false],['back',2,false],['back',3,false],['back',4,false],['front-right',1,true],['front-right',0,true]],bottom=[0];
    for(const [id,e] of neck){const p=d.pieces.find(p=>p.id===id)!;bottom.push(bottom.at(-1)!+edgeLength(p,e));}
    d.pieces.push(piece('collar','Stand collar',[...bottom.flatMap(x=>[x,0]),...bottom.slice().reverse().flatMap(x=>[x,6])],'collar',[w+18,h+25],[]));
    neck.forEach(([id,e,reverse],i)=>seam('collar',i,id,e,reverse));
    for(const side of ['left','right'])if(d.pockets===side||d.pockets==='both'){
      const id=`${side}-pocket`,parent=`front-${side}`;d.pieces.push(piece(id,`${side} patch pocket`,[0,0,14,0,14,16,0,16],id,[145,side==='left'?5:35],[],parent));
      if(d.flaps)d.pieces.push(piece(`${side}-flap`,`${side} pocket flap`,[0,0,14,0,14,5,7,7,0,5],`${side}-flap`,[165,side==='left'?5:35],[],parent));
    }
  }
  if(style==='Hoodie'){
    for(const s of ['left','right'])d.pieces.push(piece(`${s}-hood`,`${s} hood`,[0,8,10,0,30,0,37,14,34,39,25,39,17,39,8,39,0,39],`${s}-hood`,[145,s==='left'?5:60],[],undefined));
    for(const e of [1,2,3])seam('left-hood',e,'right-hood',e);
    // Each hood half runs from centre back to centre front along the neckline.
    for(const side of ['left','right']){const neck=side==='left'?[2,1,1,2]:[3,4,4,3];for(let i=0;i<4;i++)seam(`${side}-hood`,4+i,i<2?'back':'front',neck[i],side==='left'?i<2:i>=2);}
    d.pieces.push(piece('kangaroo-pocket','Kangaroo pocket',[-18,0,18,0,23,18,19,22,-19,22,-23,18],'front-pocket',[190,5],[],'front'));
    // Rib pieces are real sewn panels so the silhouette and export remain one
    // constructed garment rather than decorative meshes added after draping.
    for(const face of ['front','back'])d.pieces.push(piece(`${face}-hem`,`${face} rib waistband`,[0,0,w,0,w,8,0,8],face,[5+(face==='front'?0:w+18),h+105]));
    seam('front-hem',0,'front',8,true);seam('back-hem',0,'back',8,true);seam('front-hem',1,'back-hem',3,true);seam('front-hem',3,'back-hem',1,true);
    for(const side of ['left','right']){const id=`${side}-cuff`;d.pieces.push(piece(id,`${side} rib cuff`,[0,0,wrist,0,wrist,9,0,9],id,[5+(side==='left'?0:70),h+d.sleeve+38]));seam(id,0,`${side}-sleeve`,3,true);seam(id,1,id,3,true);}
    if(!d.topstitchEdges)d.topstitchEdges=[...d.seams.map(s=>({piece:s.a,edge:s.edgeA})),{piece:'left-hood',edge:8},{piece:'right-hood',edge:8},...Array.from({length:6},(_,edge)=>({piece:'kangaroo-pocket',edge}))];
  }
  return d;
}
export function parseDraft(input:unknown):DraftProject{
  const d=structuredClone(input) as DraftProject;if(!d||d.schema!=='threadlab-draft-2'||!DRAFT_STYLES.includes(d.style)||!Array.isArray(d.pieces)||!d.pieces.length||d.pieces.length>30||!Array.isArray(d.seams)||d.seams.length>100)throw Error('Invalid garment draft');
  d.base??='male';d.fabricGsm??=d.style==='Hoodie'?460:300;d.fit??=d.style==='Hoodie'?'oversized':'standard';d.physics={...DEFAULT_PHYSICS,...d.physics};
  if(d.distress!==undefined&&(!Number.isFinite(d.distress)||d.distress<0||d.distress>1))throw Error('Invalid distressed hem setting');
  if(d.reference!==undefined){
    const r=d.reference;
    if(!r||typeof r.url!=='string'||!/^data:image\/(png|jpeg|webp);base64,/.test(r.url)||r.url.length>14000000||
      ![r.width,r.x,r.y,r.opacity].every(Number.isFinite)||r.width<5||r.width>300||Math.abs(r.x)>300||Math.abs(r.y)>300||r.opacity<0||r.opacity>1)throw Error('Invalid pattern reference image');
  }
  if(![d.allowance,d.stiffness,d.fabricGsm,d.chest,d.length,d.sleeve,d.opening].every(Number.isFinite)||d.fabricGsm<80||d.fabricGsm>1000||!['male','female'].includes(d.base)||!['standard','oversized'].includes(d.fit)||d.chest<40||d.chest>220||d.length<10||d.length>150||d.sleeve<5||d.sleeve>100||d.allowance<0||d.allowance>5||d.stiffness<.1||d.stiffness>1||d.opening<0||d.opening>1||!/^#[\da-f]{6}$/i.test(d.color)||!/^#[\da-f]{6}$/i.test(d.stitch)||!['none','buttons','zip'].includes(d.closure)||!['none','left','right','both'].includes(d.pockets))throw Error('Invalid draft settings');
  const ids=new Set<string>();for(const p of d.pieces){if(!p||typeof p.id!=='string'||ids.has(p.id)||typeof p.name!=='string'||typeof p.placement!=='string'||!Array.isArray(p.points)||p.points.length<3||p.points.length>80||!p.points.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&Math.abs(v.x)<=250&&Math.abs(v.y)<=250)||!Array.isArray(p.pinned)||!p.pinned.every(i=>Number.isInteger(i)&&i>=0&&i<p.points.length)||!Array.isArray(p.layout)||p.layout.length!==2||!p.layout.every(Number.isFinite)||!Array.isArray(p.offset)||p.offset.length!==3||!p.offset.every(v=>Number.isFinite(v)&&Math.abs(v)<=2))throw Error('Invalid pattern piece');ids.add(p.id);}
  for(const p of d.pieces){if(p.attachTo&&!ids.has(p.attachTo))throw Error('Missing attached panel');if(p.curves&&Object.entries(p.curves).some(([k,v])=>!Number.isInteger(Number(k))||Number(k)<0||Number(k)>=p.points.length||!Number.isFinite(v)||Math.abs(v)>15))throw Error('Invalid edge curve');for(let i=0;i<p.points.length;i++)if(edgeLength(p,i)<.01)throw Error('Pattern edges must have nonzero length');}
  for(const s of d.seams){const a=d.pieces.find(p=>p.id===s.a),b=d.pieces.find(p=>p.id===s.b);if(!a||!b||!Number.isInteger(s.edgeA)||!Number.isInteger(s.edgeB)||s.edgeA<0||s.edgeA>=a.points.length||s.edgeB<0||s.edgeB>=b.points.length||typeof s.reverse!=='boolean'||(s.start!==undefined&&(!Number.isFinite(s.start)||s.start<0||s.start>1))||!['seam','gather'].includes(s.mode||'seam'))throw Error('Invalid seam pairing');}
  if(!Number.isFinite(d.physics.thicknessMm)||d.physics.thicknessMm<1||d.physics.thicknessMm>20||!Number.isFinite(d.physics.friction)||d.physics.friction<0||d.physics.friction>1||!Number.isFinite(d.physics.damping)||d.physics.damping<0||d.physics.damping>.2||!Number.isInteger(d.physics.substeps)||d.physics.substeps<1||d.physics.substeps>8||typeof d.physics.selfCollision!=='boolean')throw Error('Invalid cloth physics settings');
  if (d.physics.bending !== undefined && (!Number.isFinite(d.physics.bending) || d.physics.bending < 0 || d.physics.bending > 1)) throw Error('Invalid bending support');
  if(d.topstitch){const limits={rows:[1,3],offsetMm:[0,15],spacingMm:[.5,10],lengthMm:[1,8],gapMm:[.5,6],diameterMm:[.2,1.5],liftMm:[.2,3]};for(const [key,[min,max]] of Object.entries(limits)){const n=d.topstitch[key as keyof typeof limits];if(!Number.isFinite(n)||n<min||n>max)throw Error('Invalid topstitch settings');}if(!Number.isInteger(d.topstitch.rows)||![1,-1].includes(d.topstitch.face)||!['lock','chain','cover'].includes(d.topstitch.style||'lock')||(d.topstitch.backtackMm!==undefined&&(!Number.isFinite(d.topstitch.backtackMm)||d.topstitch.backtackMm<0||d.topstitch.backtackMm>20)))throw Error('Invalid topstitch face, type or rows');}
  if(d.topstitchEdges!==undefined&&(!Array.isArray(d.topstitchEdges)||d.topstitchEdges.length>2400||d.topstitchEdges.some(e=>!e||!d.pieces.some(p=>p.id===e.piece&&Number.isInteger(e.edge)&&e.edge>=0&&e.edge<p.points.length))))throw Error('Invalid topstitch edge');
  for(const p of d.pieces){const outline=p.points.flatMap((_,i)=>edgePoints(p,i).slice(0,-1)),area=outline.reduce((sum,a,i)=>{const b=outline[(i+1)%outline.length];return sum+a.x*b.y-a.y*b.x;},0);if(Math.abs(area)<.02)throw Error(`${p.name}: outline needs a nonzero area`);
    const cross=(a:THREE.Vector2,b:THREE.Vector2,c:THREE.Vector2)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    for(let i=0;i<outline.length;i++)for(let j=i+2;j<outline.length;j++){if(i===0&&j===outline.length-1)continue;const a=outline[i],b=outline[(i+1)%outline.length],c=outline[j],e=outline[(j+1)%outline.length];if(cross(a,b,c)*cross(a,b,e)<-1e-8&&cross(c,e,a)*cross(c,e,b)<-1e-8)throw Error(`${p.name}: outline crosses itself`);}
  }
  if (!d.cut) {
    const original = createPattern(d.style, { ...d, topstitchEdges: undefined }, true);
    // Upgrade untouched presets. Keep every user-drafted outline and seam pair
    // when a project contains custom construction.
    const samePieces = d.pieces.length === original.pieces.length && d.pieces.every((p, index) => {
      const old = original.pieces[index];
      return p.id === old.id && p.name === old.name && p.placement === old.placement && p.attachTo === old.attachTo &&
        JSON.stringify(p.points) === JSON.stringify(old.points) && JSON.stringify(p.layout) === JSON.stringify(old.layout) &&
        JSON.stringify(p.pinned) === JSON.stringify(old.pinned) && p.offset.every(value => value === 0) && !Object.values(p.curves ?? {}).some(Boolean);
    });
    const seamIdentity = (s: DraftSeam) => [s.a, s.edgeA, s.b, s.edgeB, s.reverse, s.start ?? 0, s.mode ?? 'seam'];
    const sameSeams = JSON.stringify(d.seams.map(seamIdentity)) === JSON.stringify(original.seams.map(seamIdentity));
    const stockThread = !d.topstitchEdges || JSON.stringify(d.topstitchEdges) === JSON.stringify(original.topstitchEdges);
    if (samePieces && sameSeams && stockThread) return createDraft(d.style, { ...d, topstitchEdges: undefined });
  }
  return d;
}
export const edgeLength=(p:DraftPiece,e:number)=>Math.hypot(p.points[e].x-p.points[(e+1)%p.points.length].x,p.points[e].y-p.points[(e+1)%p.points.length].y);
export function edgePoints(p: DraftPiece, e: number) {
  const points = samplePatternEdge(p, e);
  return points.length === 2 ? [points[0], points[0].clone().lerp(points[1], .5), points[1]] : points;
}
