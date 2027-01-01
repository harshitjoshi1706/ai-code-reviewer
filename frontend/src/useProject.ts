import {useEffect,useState,useRef} from 'react'
import {api,Source,report,project} from './api'
export function useProject(pid:number,refresh:()=>void){
 const [people,set]=useState<string[]>([]),[files,load]=useState<Source[]>(),[tick,bump]=useState(0)
 const seq=useRef(0)
 async function sync(){
 const id=++seq.current
 try{const rows=await api<Source[]>(project(pid)+'/files')
 if(id===seq.current){load(rows);bump(n=>n+1)}}catch(e){report(e)}}
 useEffect(()=>{
 let stopped=false,socket:WebSocket,timeout:number
 function connect(){
 socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/live/'+pid)
 socket.onmessage=e=>{if(!stopped){set(JSON.parse(e.data));sync();refresh()}}
 socket.onclose=e=>{if(stopped)return
 set([])
 if(e.code===1008)report('Project access ended. Sign in or check your membership.')
 else timeout=window.setTimeout(connect,2000)}
 }
 connect();sync()
 return ()=>{stopped=true;clearTimeout(timeout);socket.close()}
 },[pid])
 return {people,files,tick,sync}
}
export function conflict(draft:Source,remote?:Source){return !remote||(remote.version!==draft.version&&(remote.code!==draft.code||remote.path!==draft.path))}
export function useDraft(uid:number,pid:number,files:Source[],sync:()=>void){
 const key='draft:'+uid+':'+pid
 const [draft,setDraft]=useState<Source|undefined>(()=>JSON.parse(sessionStorage.getItem(key)||'null')||undefined)
 const [id,choose]=useState(draft?.id||0),[saving,busy]=useState(false),[failed,fail]=useState(false)
 const remote=files.find(f=>f.id===(draft?.id||id)),file=draft||remote||files[0]
 const stale=draft&&conflict(draft,remote)
 function change(d?:Source){
 if(d)sessionStorage.setItem(key,JSON.stringify(d));else sessionStorage.removeItem(key)
 setDraft(d);fail(false)}
 async function save(d:Source){
 busy(true)
 try{
 const version=await api<number>(project(pid)+'/files/'+d.id,{version:d.version,path:d.path,code:d.code},'PUT')
 await sync()
 const current=JSON.parse(sessionStorage.getItem(key)||'null') as Source|null
 if(current?.id===d.id&&current.version===d.version){
 if(current.code===d.code&&current.path===d.path)sessionStorage.removeItem(key)
 else sessionStorage.setItem(key,JSON.stringify({...current,version}))
 setDraft(JSON.parse(sessionStorage.getItem(key)||'null')||undefined)
 }
 }catch(e){fail(true);report(e);sync();return false}finally{busy(false)}
 return true}
 useEffect(()=>{
 if(!draft||saving||stale||failed)return
 if(remote&&draft.version!==remote.version){change();return}
 const t=setTimeout(()=>save(draft),450);return ()=>clearTimeout(t)
 },[draft,saving,stale,failed,remote?.version])
 return {file,choose,change,draft,saving,failed,stale,remote,save}
}
