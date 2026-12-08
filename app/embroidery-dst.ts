import {
  makeStitchObject, MAX_STITCHES, needleBounds, newEmbroidery, THREAD_COLORS,
  type EmbroideryProject, type MachineMove, type NeedlePoint, type StitchObject, type StitchPlan,
} from './embroidery-plan';

const HEADER_SIZE=512;
const MAX_DELTA=121;
// DST assigns each balanced base-three digit a positive and negative bit.
// Tuples list the byte, positive bit, and negative bit, least weight first.
const X_BITS=[[0,0,1],[1,0,1],[0,2,3],[1,2,3],[2,2,3]];
const Y_BITS=[[0,7,6],[1,7,6],[0,5,4],[1,5,4],[2,5,4]];

function writeAxis(record:number[],delta:number,layout:number[][]) {
  for(const [byte,positive,negative] of layout){
    const digit=((delta+1)%3+3)%3-1;
    if(digit)record[byte]|=1<<(digit>0?positive:negative);
    delta=(delta-digit)/3;
  }
  if(delta)throw Error('DST movement exceeds the format limit.');
}

function record(x:number,y:number,jump:boolean) {
  const bytes=[0,0,jump?0x83:0x03];
  writeAxis(bytes,x,X_BITS);writeAxis(bytes,-y,Y_BITS);
  return bytes;
}

function readAxis(record:Uint8Array,layout:number[][]) {
  let weight=1,total=0;
  for(const [byte,p,n] of layout){
    total+=((record[byte]>>p&1)-(record[byte]>>n&1))*weight;
    weight*=3;
  }
  return total;
}

export function encodeDst(plan:StitchPlan,name:string):Uint8Array<ArrayBuffer> {
  if(!plan.stitches)throw Error('Add stitches before exporting a DST.');
  if(!plan.fitsHoop)throw Error('Center the design or choose a larger hoop.');
  const records:number[]=[];
  const threadColors:string[]=[];
  let x=0,y=0,colorBlocks=0;
  for(const command of plan.commands){
    if(command.kind==='thread'||command.kind==='pause'){
      if(colorBlocks++)records.push(0,0,0xc3);
      threadColors.push(command.kind==='thread'?command.color:threadColors.at(-1)??'#ffffff');
      continue;
    }
    if(command.kind==='trim'){
      for(const delta of [2,-4,2])records.push(...record(delta,delta,true));
      continue;
    }
    const targetX=Math.round(command.point.x*10),targetY=Math.round(command.point.y*10);
    const startX=x,startY=y;
    const segments=Math.max(1,Math.ceil(Math.max(Math.abs(targetX-x),Math.abs(targetY-y))/MAX_DELTA));
    for(let part=1;part<=segments;part++){
      const nextX=Math.round(startX+(targetX-startX)*part/segments);
      const nextY=Math.round(startY+(targetY-startY)*part/segments);
      records.push(...record(nextX-x,nextY-y,command.kind==='jump'));
      x=nextX;y=nextY;
    }
  }
  records.push(0,0,0xf3);
  const pad=(n:number,width=5)=>String(Math.round(n)).padStart(width,' ');
  const machineName=(name.replace(/[^A-Za-z0-9 _-]/g,'').trim()||'THREADLAB').slice(0,16);
  const {left,right,top,bottom}=plan.bounds;
  const header=[
    `LA:${machineName.padEnd(16,' ')}`,`ST:${pad(records.length/3,7)}`,`CO:${pad(colorBlocks-1,3)}`,
    `+X:${pad(Math.max(0,right)*10)}`,`-X:${pad(Math.max(0,-left)*10)}`,
    `+Y:${pad(Math.max(0,-top)*10)}`,`-Y:${pad(Math.max(0,bottom)*10)}`,
    `AX:${x<0?'-':'+'}${pad(Math.abs(x))}`,`AY:${y>0?'-':'+'}${pad(Math.abs(y))}`,
    'MX:+    0','MY:+    0','PD:******',
  ];
  const bytes=new Uint8Array(HEADER_SIZE+records.length);
  bytes.fill(0x20,0,HEADER_SIZE);
  const extended=[...header,...threadColors.map(thread=>`TC:${thread},,`)];
  const lines=extended.join('\r').length<HEADER_SIZE-2?extended:header;
  const metadata=new TextEncoder().encode(lines.join('\r')+'\r\x1a');
  bytes.set(metadata);bytes.set(records,HEADER_SIZE);
  return bytes;
}

export function decodeDst(buffer:ArrayBuffer):EmbroideryProject {
  const bytes=new Uint8Array(buffer);
  const badFile=()=>Error('Choose a valid Tajima DST with a complete stitch sequence.');
  if(bytes.length<HEADER_SIZE+6||bytes.length>3_000_000)throw badFile();
  const header=new TextDecoder().decode(bytes.subarray(0,HEADER_SIZE));
  if(!header.startsWith('LA:'))throw badFile();
  const name=header.split('\r')[0].slice(3).trim().slice(0,100)||'Imported DST';
  const palette=Array.from(header.matchAll(/TC:(#[a-f0-9]{6})/gi),match=>match[1]);
  let x=0,y=0,block=0,stitches=0,ended=false;
  let start:NeedlePoint={x:0,y:0}, moves:MachineMove[]=[];
  const extent:NeedlePoint[]=[];
  const objects:StitchObject[]=[];
  const finishBlock=()=>{
    if(moves.some(move=>move.kind==='stitch'))objects.push({...makeStitchObject('machine',`Thread ${block+1}`,[],
      palette[block]??THREAD_COLORS[block%THREAD_COLORS.length]),machine:moves,machineStart:start});
    moves=[];start={x:x/10,y:y/10};block++;
  };
  const trimBytes=[2,-4,2].flatMap(delta=>record(delta,delta,true));
  for(let i=HEADER_SIZE;i+2<bytes.length;i+=3){
    const d=bytes.subarray(i,i+3),flags=d[2];
    if((flags&3)!==3)throw badFile();
    if((flags&0xf3)===0xf3){ended=true;break;}
    if(flags&0x80&&trimBytes.every((byte,index)=>bytes[i+index]===byte)){
      moves.push({kind:'trim'});i+=6;continue;
    }
    x+=readAxis(d,X_BITS);y-=readAxis(d,Y_BITS);
    if(Math.max(Math.abs(x),Math.abs(y))>6000)throw Error('The DST lies outside the supported hoop area.');
    if((flags&0xc0)===0xc0){finishBlock();if(block>=80)throw Error('The DST has too many color blocks.');continue;}
    if((flags&0xc0)===0x40)throw Error('This DST contains sequin commands.');
    const point={x:x/10,y:y/10};
    if(flags&0x80){moves.push({kind:'jump',point});extent.push(point);continue;}
    moves.push({kind:'stitch',point});extent.push(point);
    if(++stitches>MAX_STITCHES)throw Error('The DST exceeds the stitch limit.');
  }
  if(!ended||!stitches)throw badFile();
  finishBlock();
  const bounds=needleBounds(extent);
  const hoop={
    width:Math.min(450,Math.max(100,Math.ceil((2*Math.max(Math.abs(bounds.left),Math.abs(bounds.right))+4)/10)*10)),
    height:Math.min(450,Math.max(100,Math.ceil((2*Math.max(Math.abs(bounds.top),Math.abs(bounds.bottom))+4)/10)*10)),
  };
  return {...newEmbroidery(),name,objects,hoop};
}
