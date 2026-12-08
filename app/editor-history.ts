'use client';
import {useCallback,useRef,useState} from 'react';

/** A gesture records one checkpoint; intermediate pointer moves remain one undo. */
export function useEditorHistory<T>(initial:()=>T){
  const [value,setValue]=useState(initial),current=useRef(value);
  const past=useRef<T[]>([]),future=useRef<T[]>([]);
  const [,refresh]=useState(0);
  const checkpoint=useCallback(()=>{past.current=[...past.current.slice(-39),current.current];future.current=[];refresh(n=>n+1);},[]);
  const update=useCallback((next:T|((old:T)=>T),record=true)=>{
    const result=typeof next==='function'?(next as (old:T)=>T)(current.current):next;
    if(result===current.current)return;
    if(record){past.current=[...past.current.slice(-39),current.current];future.current=[];}
    current.current=result;setValue(result);
  },[]);
  const undo=useCallback(()=>{const previous=past.current.pop();if(previous===undefined)return;future.current.push(current.current);current.current=previous;setValue(previous);},[]);
  const redo=useCallback(()=>{const next=future.current.pop();if(next===undefined)return;past.current.push(current.current);current.current=next;setValue(next);},[]);
  const reset=useCallback((next:T)=>{past.current=[];future.current=[];current.current=next;setValue(next);},[]);
  return {value,update,checkpoint,undo,redo,reset,current};
}

export type WorkspaceHandle={snapshot:()=>Promise<unknown>;validate:(data:unknown)=>Promise<void>;load:(data:unknown)=>Promise<void>;reset:()=>void};
export const readFileData=(file:Blob)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(Error('Could not read the file'));r.readAsDataURL(file);});
export const escapeXml=(value:unknown)=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
