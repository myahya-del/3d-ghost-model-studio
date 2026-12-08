import {edgePoints,type DraftProject} from './pattern-engine';
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
export function draftSvg(d:DraftProject){
  const w=Math.max(...d.pieces.map(p=>p.layout[0]+Math.max(...p.points.map(v=>v.x))))+15,h=Math.max(...d.pieces.map(p=>p.layout[1]+Math.max(...p.points.map(v=>v.y))))+15;
  const body=d.pieces.map(p=>{const v=p.points.flatMap((_,i)=>edgePoints(p,i).slice(0,-1));const sign=v.reduce((sum,a,i)=>{const b=v[(i+1)%v.length];return sum+a.x*b.y-a.y*b.x;},0)>=0?1:-1;
    const offset=v.map((a,i)=>{const b=v[(i+v.length-1)%v.length],c=v[(i+1)%v.length],l1=Math.max(.001,a.distanceTo(b)),l2=Math.max(.001,a.distanceTo(c)),nx1=sign*(a.y-b.y)/l1,ny1=-sign*(a.x-b.x)/l1,nx2=sign*(c.y-a.y)/l2,ny2=-sign*(c.x-a.x)/l2,k=d.allowance/Math.max(.33,1+nx1*nx2+ny1*ny2);return {x:a.x+(nx1+nx2)*k,y:a.y+(ny1+ny2)*k};});
    const poly=(ps:{x:number;y:number}[])=>ps.map(a=>`${a.x.toFixed(3)},${a.y.toFixed(3)}`).join(' '),cx=v.reduce((n,a)=>n+a.x,0)/v.length,cy=v.reduce((n,a)=>n+a.y,0)/v.length;
    return `<g transform="translate(${p.layout.join(' ')})"><polygon points="${poly(offset)}" fill="none" stroke="#b45b35" stroke-width=".12" stroke-dasharray="1 .7"/><polygon points="${poly(v)}" fill="none" stroke="#222" stroke-width=".12"/><text x="${cx}" y="${cy}" text-anchor="middle" font-size="2">${esc(p.name)}</text><path d="M ${cx} ${cy+3} v 12 m -1 -2 l 1 2 1 -2" fill="none" stroke="#444" stroke-width=".15"/>${p.points.map((_,i)=>{const pts=edgePoints(p,i),a=pts[0],b=pts.at(-1)!,length=pts.slice(1).reduce((sum,q,j)=>sum+q.distanceTo(pts[j]),0);return `<text x="${(a.x+b.x)/2}" y="${(a.y+b.y)/2}" font-size="1.6">${i+1}: ${length.toFixed(1)}cm</text>`;}).join('')}</g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w*10}mm" height="${h*10}mm" viewBox="0 0 ${w} ${h}"><title>Threadlab ${esc(d.style)} full-scale draft, ${d.allowance}cm seam allowance</title><desc>Solid lines: sewing. Dashed lines: estimated seam allowance. Verify printed scale and sample fit before cutting.</desc>${body}</svg>`;
}
