import {useState,useEffect} from 'react'
export type User={id:number,name:string,display:string}
export type Space={id:number,name:string,role:string}
export type Project={id:number,name:string,standards:string,updated:string,visibility:"workspace"|"private"}
export type Source={id:number,path:string,code:string,version:number}
export type Issue={id:number,title:string,status:string,severity:string}
export type RecordRow={id:number,path:string,created:string,project:number,mode:string,findings:Issue[]}
export type Overview={restricted?:{id:number,name:string,state:string}[],members:(User&{role:string})[],projects:Project[],history:RecordRow[]}
export type Result={review:Omit<RecordRow,'findings'>&{code:string,standards:string,summary:string,source:{model?:string,repo?:string,number?:number,first?:number}},findings:(Issue&{category:string,line:number|null,description:string,impact:string,fix:string})[],comments:{author:string,body:string,finding:number|null,created:string}[]}
export const project=(id:number)=>'/projects/'+id
export async function api<T=void>(path:string,body?:unknown,method=body===undefined?'GET':'POST'):Promise<T>{
 const res=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(res.status===401&&path!='/login')window.dispatchEvent(new Event('expired'))
 if(!res.ok)throw new Error((await res.json().catch(()=>null))?.detail||'Request failed ('+res.status+')')
 return res.json()
}
export function report(e:unknown){window.dispatchEvent(new CustomEvent('problem',{detail:String(e instanceof Error?e.message:e)}))}
export function useLoad<T>(path:string,tick=0){
 const [data,set]=useState<{path:string,value:T}>()
 useEffect(()=>{let dead=false;if(path)api<T>(path).then(value=>{if(!dead)set({path,value})}).catch(e=>{if(!dead)report(e)})
 return ()=>{dead=true}},[path,tick])
 return data?.path===path?data.value:undefined
}
export const date=(s:string)=>new Date(s).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
export function stats(rows:RecordRow[]){
 const all=rows.flatMap(r=>r.findings),open=all.filter(f=>f.status==='open')
 return {open,total:all.length,closed:all.length-open.length,counts:['high','medium','low'].map(s=>open.filter(f=>f.severity===s).length)}
}
