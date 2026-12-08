import type {Vector2} from 'three';
// Improve interior diagonals without changing any pattern boundary or sewing IDs.
export function improveTriangles(points:Vector2[],input:number[]){const tris=[...input];
 const cross=(a:number,b:number,c:number)=>(points[b].x-points[a].x)*(points[c].y-points[a].y)-(points[b].y-points[a].y)*(points[c].x-points[a].x);
 const quality=(a:number,b:number,c:number)=>Math.abs(cross(a,b,c))/(points[a].distanceToSquared(points[b])+points[b].distanceToSquared(points[c])+points[c].distanceToSquared(points[a]));
 for(let pass=0;pass<12;pass++){let changes=0;const edges=new Map<string,{triangle:number;a:number;b:number;c:number}>(),used=new Set<number>();
  for(let t=0;t<tris.length;t+=3)for(let k=0;k<3;k++){const a=tris[t+k],b=tris[t+(k+1)%3],c=tris[t+(k+2)%3],key=a<b?`${a}:${b}`:`${b}:${a}`,other=edges.get(key);if(!other){edges.set(key,{triangle:t,a,b,c});continue;}const d=other.c;if(used.has(t)||used.has(other.triangle)||cross(c,d,a)*cross(c,d,b)>=-1e-10||cross(a,b,c)*cross(a,b,d)>=-1e-10)continue;
   const old=Math.min(quality(a,b,c),quality(a,b,d)),next=Math.min(quality(c,d,a),quality(c,d,b));if(next<=old*1.05)continue;const orientation=Math.sign(cross(a,b,c)),first=[c,d,a],second=[d,c,b];if(Math.sign(cross(...first as [number,number,number]))!==orientation)first.reverse();if(Math.sign(cross(...second as [number,number,number]))!==orientation)second.reverse();tris.splice(t,3,...first);tris.splice(other.triangle,3,...second);used.add(t);used.add(other.triangle);changes++;
  }if(!changes)break;
 }return tris;
}
