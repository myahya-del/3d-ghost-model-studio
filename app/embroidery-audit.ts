import {distance,type NeedlePoint,type StitchPlan} from './embroidery-plan';

export const SHORT_STITCH_MM=.45;
export const LONG_JUMP_MM=12;
const DENSITY_CELL_MM=1.5;
const DENSE_PENETRATIONS=15;

export const SEW_OUT_COLORS={short:'#ff8089',dense:'#ffc066',jump:'#79dcff',wide:'#cba2ff'} as const;
export type SewOutLayer=keyof typeof SEW_OUT_COLORS;

export function auditEmbroidery(plan:StitchPlan) {
  const short:NeedlePoint[]=[],jump:{from:NeedlePoint;to:NeedlePoint}[]=[];
  const wide=plan.wideSatin,dense:NeedlePoint[]=[];
  const bins=[new Map<string,{center:NeedlePoint;count:number}>(),new Map<string,{center:NeedlePoint;count:number}>()];
  let prior={x:0,y:0},jumpDistance=0,sewn=false,justJumped=false;
  for(const command of plan.commands){
    if(!('point' in command))continue;
    const point=command.point,length=distance(prior,point);
    if(command.kind==='jump'){
      jumpDistance+=length;
      if(sewn&&length>LONG_JUMP_MM)jump.push({from:prior,to:point});
      justJumped=true;
    }else{
      if(!command.purpose&&!(justJumped&&length===0)){
        if(length<SHORT_STITCH_MM)short.push(point);
        for(const [index,grid] of bins.entries()){
          const size=DENSITY_CELL_MM,offset=index*size/2;
          const x=Math.floor((point.x-offset)/size),y=Math.floor((point.y-offset)/size),key=x+','+y;
          const existing=grid.get(key);
          if(existing)existing.count++;
          else grid.set(key,{count:1,center:{x:(x+.5)*size+offset,y:(y+.5)*size+offset}});
        }
      }
      sewn=true;justJumped=false;
    }
    prior=point;
  }
  const ranked=bins.flatMap(grid=>[...grid.values()].filter(bin=>bin.count>=DENSE_PENETRATIONS)).sort((a,b)=>b.count-a.count);
  const denseKeys=new Set<string>();
  for(const {center} of ranked){
    const x=Math.round(center.x/DENSITY_CELL_MM),y=Math.round(center.y/DENSITY_CELL_MM),key=x+','+y;
    if(denseKeys.has(key))continue;
    denseKeys.add(key);dense.push(center);
  }
  return {short,dense,jump,wide,jumpDistance};
}

export function paintSewOutAudit(ctx:CanvasRenderingContext2D,audit:ReturnType<typeof auditEmbroidery>,layers:ReadonlySet<SewOutLayer>) {
  ctx.save();
  if(layers.has('wide')){
    ctx.fillStyle=SEW_OUT_COLORS.wide+'47';ctx.strokeStyle=SEW_OUT_COLORS.wide;ctx.lineWidth=.27;
    ctx.setLineDash([1.1,.6]);
    for(const {outline} of audit.wide){
      ctx.beginPath();
      for(const ring of outline){
        ctx.moveTo(ring[0].x,ring[0].y);
        for(const p of ring.slice(1))ctx.lineTo(p.x,p.y);
        ctx.closePath();
      }
      ctx.fill('evenodd');ctx.stroke();
    }
  }
  if(layers.has('dense')){
    ctx.fillStyle=SEW_OUT_COLORS.dense+'70';ctx.beginPath();
    for(const p of audit.dense){ctx.moveTo(p.x+1,p.y);ctx.arc(p.x,p.y,1,0,Math.PI*2);}
    ctx.fill();
  }
  if(layers.has('short')){
    ctx.fillStyle=SEW_OUT_COLORS.short;ctx.beginPath();
    for(const p of audit.short){ctx.moveTo(p.x+.36,p.y);ctx.arc(p.x,p.y,.36,0,Math.PI*2);}
    ctx.fill();
  }
  if(layers.has('jump')){
    ctx.strokeStyle=SEW_OUT_COLORS.jump;ctx.setLineDash([1.2,.72]);ctx.lineWidth=.38;ctx.beginPath();
    for(const {from,to} of audit.jump){ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);}
    ctx.stroke();
  }
  ctx.restore();
}
