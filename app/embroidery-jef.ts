import {makeStitchObject,MAX_STITCHES,needleBounds,newEmbroidery,parseEmbroidery,
  type EmbroideryHoop,type EmbroideryProject,type MachineMove,type NeedlePoint,type StitchObject,type StitchPlan} from './embroidery-plan';

// Janome's indexed thread colors, as documented by the pyembroidery JEF reader.
// Zero is reserved for operator stops.
const palette=('000000 000000 ffffff ffff17 ff6600 2f5933 237336 65c2c8 ab5a96 f669a0 ff0000 b1704e 0b2f84 e4c35d 481a05 '+
  'ac9cc7 fcf294 f999b7 fab381 c9a480 970533 a0b8cc 7fc21c e5e5e5 889b9b 98d6bd b2e1e3 368ba0 4f83ab 386a91 071650 '+
  'f999a2 f9676b e3311f e2a188 b59474 e4cf99 ffcb00 e1add4 c3007e 80004b 540571 b10525 cae0c0 899856 5c941a 003114 '+
  '5dae94 4cbf8f 007772 595b61 fffff2 b15818 cb8a07 986c80 98692d 4d3419 4c330b 33200a 523a97 0d217e 1e77ac b2dd53 '+
  'f33689 de649e 984161 4c5612 4c881f e4de79 cb8a1a cba21c ff9805 fcb257 ffe505 f0331f 1a842d 386cae e3c4b4 e3ac81')
  .split(' ').map(color=>`#${color}`);

const BASE_SIZE=116;
const JEF_HOOPS=[{code:1,width:50,height:50},{code:0,width:110,height:110},{code:3,width:126,height:110},
  {code:2,width:140,height:200},{code:4,width:200,height:200}];
const badFile=()=>Error('Choose a complete Janome JEF stitch file.');

export function decodeJef(buffer:ArrayBuffer,name='Imported JEF'):EmbroideryProject {
  const data=new DataView(buffer),bytes=new Uint8Array(buffer);
  if(bytes.length<126||bytes.length>3_000_000)throw badFile();
  const offset=data.getUint32(0,true),count=data.getUint32(24,true),code=data.getUint32(32,true);
  if(count<1||count>240||offset<BASE_SIZE+4*count||offset>bytes.length-2||offset%2!==0)throw badFile();
  const colors=Array.from({length:count},(_,i)=>Math.abs(data.getInt32(BASE_SIZE+4*i,true))%palette.length);
  let color=colors[0]||1,start={x:0,y:0},point=start,stitches=0,ended=false;
  let moves:MachineMove[]=[];
  const objects:StitchObject[]=[],extents:NeedlePoint[]=[];
  const finish=()=>{
    if(moves.some(move=>move.kind==='stitch'))objects.push({
      ...makeStitchObject('machine',`Thread ${objects.length+1}`,[],palette[color]),machine:moves,machineStart:start,
    });
    moves=[];start=point;
  };
  let nextColor=1;
  const advance=(x:number,y:number)=>{
    point={x:Math.round(point.x*10+x)/10,y:Math.round(point.y*10-y)/10};
    if(Math.max(Math.abs(point.x),Math.abs(point.y))>600)throw Error('This JEF exceeds the supported design area.');
    extents.push(point);
    return point;
  };
  for(let i=offset;i+1<bytes.length;){
    const x=bytes[i],y=bytes[i+1];i+=2;
    if(x!==0x80){
      moves.push({kind:'stitch',point:advance(x>127?x-256:x,y>127?y-256:y)});
      if(++stitches>MAX_STITCHES)throw Error('This JEF exceeds the stitch limit.');
      continue;
    }
    if(y===0x10){ended=true;break;}
    if(i+1>=bytes.length)throw badFile();
    const dx=data.getInt8(i),dy=data.getInt8(i+1);i+=2;
    if(y===1){
      if(nextColor>=colors.length)throw badFile();
      const next=colors[nextColor++];
      if(next===0)moves.push({kind:'pause',reason:'machine'});
      else{finish();color=next;}
      if(dx||dy)moves.push({kind:'jump',point:advance(dx,dy)});
    }else if(y===2){
      const indexedTrim=dx===0&&dy===0&&i+7<bytes.length&&
        [0x80,0x02,0,0,0x80,0x02,0,0].every((byte,index)=>bytes[i+index]===byte);
      if(indexedTrim){moves.push({kind:'trim'});i+=8;}
      else moves.push({kind:'jump',point:advance(dx,dy)});
    }else throw Error('This JEF contains an unsupported machine command.');
  }
  if(!ended||!stitches)throw badFile();
  finish();
  const bounds=needleBounds(extents);
  const requiredWidth=2*Math.max(Math.abs(bounds.left),Math.abs(bounds.right));
  const requiredHeight=2*Math.max(Math.abs(bounds.top),Math.abs(bounds.bottom));
  const marked=JEF_HOOPS.find(item=>item.code===code&&requiredWidth<=item.width&&requiredHeight<=item.height);
  const hoop={width:marked?.width??Math.min(450,Math.max(100,Math.ceil((requiredWidth+4)/10)*10)),
    height:marked?.height??Math.min(450,Math.max(100,Math.ceil((requiredHeight+4)/10)*10))};
  return parseEmbroidery({...newEmbroidery(),name:name.replace(/\.jef$/i,'').slice(0,100)||'Imported JEF',objects,hoop,
    jefHoop:code<=255?{code,...hoop}:undefined});
}

function matchJefColor(color:string) {
  const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const [r,g,b]=rgb(color);
  let best=1,score=Infinity;
  for(let i=1;i<palette.length;i++){
    const [a,c,d]=rgb(palette[i]);
    const difference=.34*(r-a)**2+.46*(g-c)**2+.20*(b-d)**2;
    if(difference<score){best=i;score=difference;}
  }
  return best;
}

export function encodeJef(plan:StitchPlan,hoop:EmbroideryHoop,sourceHoop?:EmbroideryProject['jefHoop']):Uint8Array<ArrayBuffer> {
  if(!plan.stitches)throw Error('Add stitches before exporting a JEF.');
  if(!plan.fitsHoop)throw Error('Center the design or choose a larger hoop.');
  const known=sourceHoop&&hoop.width===sourceHoop.width&&hoop.height===sourceHoop.height?sourceHoop:
    JEF_HOOPS.find(item=>item.width>=hoop.width&&item.height>=hoop.height);
  if(!known)throw Error('This JEF writer supports work areas up to 200 × 200 mm and the hoop from an imported JEF.');
  const records:number[]=[],colors:number[]=[];
  let x=0,y=0;
  for(const command of plan.commands){
    if(command.kind==='thread'||command.kind==='pause'){
      if(colors.length)records.push(0x80,0x01,0,0);
      colors.push(command.kind==='pause'?0:matchJefColor(command.color));
      continue;
    }
    if(command.kind==='trim'){
      for(let i=0;i<3;i++)records.push(0x80,0x02,0,0);
      continue;
    }
    const targetX=Math.round(command.point.x*10),targetY=Math.round(command.point.y*10);
    const startX=x,startY=y;
    const count=Math.max(1,Math.ceil(Math.max(Math.abs(targetX-x),Math.abs(targetY-y))/127));
    for(let part=1;part<=count;part++){
      const nextX=Math.round(startX+(targetX-startX)*part/count),nextY=Math.round(startY+(targetY-startY)*part/count);
      if(command.kind==='jump')records.push(0x80,0x02);
      records.push((nextX-x)&255,(y-nextY)&255);x=nextX;y=nextY;
    }
  }
  records.push(0x80,0x10);
  const offset=BASE_SIZE+8*colors.length;
  const output=new Uint8Array(offset+records.length),header=new DataView(output.buffer);
  const write=(at:number,n:number)=>header.setInt32(at,n,true);
  write(0,offset);write(4,20);
  const now=new Date().toISOString().replace(/[T:-]/g,'').slice(0,14);
  output.set(new TextEncoder().encode(now),8);
  write(24,colors.length);write(28,records.length/2);write(32,known.code);
  const {left,right,top,bottom}=plan.bounds;
  const edges=[Math.max(0,-left),Math.max(0,-top),Math.max(0,right),Math.max(0,bottom)].map(edge=>Math.round(edge*10));
  edges.forEach((edge,i)=>write(36+i*4,edge));
  [[110,110],[50,50],[140,200],[known.width,known.height]].forEach(([width,height],box)=>{
    const distances=edges.map((edge,i)=>(i%2?height:width)*5-edge);
    distances.forEach((n,i)=>write(52+box*16+i*4,distances.some(edge=>edge<0)?-1:n));
  });
  colors.forEach((color,i)=>{write(BASE_SIZE+i*4,color);write(BASE_SIZE+(colors.length+i)*4,13);});
  output.set(records,offset);
  return output;
}
