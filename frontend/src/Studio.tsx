import {useEffect,useState} from 'react'
import {api,project,Overview,Project as P,User,Result,Source,report} from './api'
import {Code,language,Range} from './Code'
import {useProject,useDraft} from './useProject'
import {GitHub,Publish} from './GitHub'

export default function Studio({project:p,rid,user,manage,navigate,refresh}:{project:P,data:Overview,rid:number,user:User,manage:boolean,navigate:(p?:number,r?:number)=>void,refresh:()=>void}){
 const live=useProject(p.id,refresh),files=live.files||[],draft=useDraft(user.id,p.id,files,live.sync)
 const [result,setResult]=useState<Result>(),[jump,setJump]=useState<{line:number}>(),[range,select]=useState<Range>(),[tab,setTab]=useState('editor'),[checked,check]=useState<number[]>([]),[status,filter]=useState('all'),[severity,sev]=useState('all'),[category,cat]=useState('all'),[busy,setBusy]=useState(false),[body,write]=useState(''),[thread,setThread]=useState<number|null>(null)
 async function reload(){if(rid)setResult(await api<Result>('/reviews/'+rid))}
 useEffect(()=>{setResult(undefined);reload().catch(report)},[rid])
 const [snapshot,setSnapshot]=useState(false)
 const [access,setAccess]=useState<{user:number,name:string,state:string}[]|null>(null)
 const active=result?.review.id===rid?result:undefined,selected=draft.file,url=project(p.id)
 async function action(fn:()=>Promise<void>){setBusy(true);try{await fn()}catch(e){report(e)}finally{setBusy(false)}}
 async function pick(f:Source){
 if(draft.saving)return
 if(draft.draft){
 if(draft.stale){report('Resolve the draft conflict before switching files.');return}
 if(!await draft.save(draft.draft))return
 }
 draft.choose(f.id);setJump(undefined);select(undefined);setTab('editor')
 }
 function create(){const path=prompt('Relative file path, e.g. src/main.py');if(path)action(async()=>{await api<Source>(url+'/files',{path,code:''});await live.sync()})}
 function move(){if(!selected)return;const path=prompt('New file path',selected.path);if(path)action(async()=>{await api(url+'/files/'+selected.id,{path,version:selected.version,code:draft.draft?.code??selected.code},'PUT');draft.change();await live.sync()})}
 function remove(){if(selected&&confirm('Delete '+selected.path+'?'))action(async()=>{await api(url+'/files/'+selected.id+'?version='+selected.version,{},'DELETE');draft.change();await live.sync()})}
 function review(mode:'files'|'selection'|'demo',multiple=false){action(async()=>{
 if(draft.draft)throw Error('Wait for the draft to save or resolve its conflict.')
 if(!selected&&mode!=='demo')throw Error('Choose a file.')
 const targets=files.filter(f=>multiple?checked.includes(f.id):f.id===selected?.id).map(({id,version})=>({id,version}))
 if(mode==='selection'&&(!range?.selected||!selected))throw Error('Select code in Monaco first.')
 const id=await api<number>(url+'/reviews',{mode,files:targets,...(mode==='selection'?{selection:{file:targets[0],...range}}:{})})
 setTab('editor');navigate(p.id,id);refresh()
 })}
 function decision(id:number,value:string){action(async()=>{await api('/findings/'+id,{status:value},'PUT');await reload();refresh()})}
 function comment(){if(!body.trim())return;action(async()=>{await api('/reviews/'+rid+'/comments',{body,finding:thread});write('');setThread(null);await reload()})}
 function resolve(useRemote:boolean){if(useRemote){draft.change();live.sync()}else if(draft.draft&&draft.remote){draft.change({...draft.draft,version:draft.remote.version})}}
 const visible=active?.findings.filter(f=>(status==='all'||f.status===status)&&(severity==='all'||f.severity===severity)&&(category==='all'||f.category===category))||[]
 return <><div className="row"><button onClick={()=>navigate()}>← Workspace</button><h1>{p.name}</h1><span>{live.people.join(' · ')||'Connecting'}</span></div>
 <div className="tools"><button onClick={()=>setTab('editor')}>Editor</button><button onClick={()=>setTab('github')}>GitHub</button>{manage&&<button onClick={()=>action(async()=>{const name=prompt('Project name',p.name);if(!name)return;const standards=prompt('Coding standards',p.standards);if(standards!==null){const visibility=prompt('Visibility: workspace or private',p.visibility);if(visibility!=='workspace'&&visibility!=='private')return;await api(url,{name,standards,visibility},'PUT');refresh()}})}>Project settings</button>}{manage&&p.visibility==='private'&&<button onClick={()=>action(async()=>setAccess(await api(url+'/access')))}>Access requests</button>}</div>
 {access&&manage&&<section><h3>Project access</h3>{!access.length&&<p>No requests.</p>}{access.map(a=><div className="tools" key={a.user}>{a.name} · {a.state}<button onClick={()=>action(async()=>{await api(url+'/access/'+a.user,{state:'approved'},'PUT');setAccess(await api(url+'/access'))})}>Approve</button><button onClick={()=>action(async()=>{await api(url+'/access/'+a.user,{state:'denied'},'PUT');setAccess(await api(url+'/access'))})}>Deny or revoke</button></div>)}</section>}
 {tab==='github'?<GitHub pid={p.id} done={()=>{live.sync();refresh()}} open={id=>{setTab('editor');navigate(p.id,id)}}/>:<div className="workspace"><aside><h2>Files</h2><button onClick={create}>+ New file</button>{files.map(f=><div className="tools" key={f.id}><input type="checkbox" aria-label={'Select '+f.path} checked={checked.includes(f.id)} onChange={e=>check(e.target.checked?[...checked,f.id]:checked.filter(id=>id!==f.id))}/><button className="file" onClick={()=>pick(f)}>{f.path}</button></div>)}<button disabled={!checked.length||busy} onClick={()=>review('files',true)}>Review selected files</button>
 {selected&&<div className="tools"><button onClick={move}>Rename</button><button onClick={remove}>Delete</button></div>}</aside>
 <main>{draft.stale&&<section><h3>Conflict detected</h3><p>Your draft and the saved file differ.</p><div className="grid"><div>Draft<pre>{draft.draft?.code}</pre></div><div>Saved<pre>{draft.remote?.code??'File deleted'}</pre></div></div><button onClick={()=>resolve(true)}>Discard draft</button><button disabled={!draft.remote} onClick={()=>resolve(false)}>Keep draft over saved version</button>{!draft.remote&&<button onClick={()=>action(async()=>{if(draft.draft){await api(url+'/files',{path:draft.draft.path,code:draft.draft.code});draft.change();await live.sync()}})}>Recover as new file</button>}</section>}
 {selected?<><div className="row"><strong>{selected.path}</strong><span>{draft.saving?'Saving…':draft.draft?'Draft':'Saved'}</span></div><Code key={selected.id} value={draft.draft?.code??selected.code} lang={language(selected.path)} select={select} onChange={code=>draft.change({...selected,code})}/></>:<p>Create a file to start editing.</p>}
 <div className="tools"><button disabled={!selected||busy} onClick={()=>review('files')}>Review file</button><button disabled={!range?.selected||busy} onClick={()=>review('selection')}>Review selection</button><button disabled={busy} onClick={()=>review('demo')}>Sample</button></div>
 {active&&<section><h2>{active.review.path}</h2><p>{active.review.mode==='demo'?'Fixed sample': 'AI feedback · verify suggestions'}</p><p>{active.review.summary}</p><p>{active.findings.filter(f=>f.status!=='open').length} of {active.findings.length} findings closed</p>
 <div className="tools">{[[status,filter,['all','open','resolved','dismissed']],[severity,sev,['all','high','medium','low']],[category,cat,['all','bug','security','performance','quality','standard']]].map(([v,set,options],i)=><select key={i} aria-label={['Status','Severity','Category'][i]} value={v as string} onChange={e=>(set as (v:string)=>void)(e.target.value)}>{(options as string[]).map(o=><option key={o}>{o}</option>)}</select>)}</div>
 {visible.map(f=><article key={f.id}><b>{f.severity} · {f.category} · {f.title}</b>{f.line&&<button onClick={()=>{setSnapshot(true);setJump({line:f.line!})}}>Line {f.line}</button>}<p>{f.description}</p><p>Impact · {f.impact}</p><pre>{f.fix}</pre><select value={f.status} onChange={e=>decision(f.id,e.target.value)}><option>open</option><option>resolved</option><option>dismissed</option></select><button onClick={()=>setThread(f.id)}>Discuss</button></article>)}
 <details open={snapshot} onToggle={e=>setSnapshot(e.currentTarget.open)}><summary>Source snapshot</summary>{snapshot&&<Code value={active.review.code} lang='plaintext' jump={jump}/>}</details><h3>Discussion</h3>{active.comments.map((c,i)=><p key={i}><b>{c.author}{c.finding?' · finding #'+c.finding:''}</b> {c.body}</p>)}
 <p>{thread?'Reply to finding #'+thread:'Review comment'} <button onClick={()=>setThread(null)}>Review thread</button></p><textarea aria-label="Review comment" value={body} maxLength={2000} onChange={e=>write(e.target.value)}/><button disabled={busy||!body.trim()} onClick={comment}>Post comment</button>
 {active.review.mode==='pull'&&active.review.source.repo&&active.review.source.number&&<Publish rid={rid} repo={active.review.source.repo} number={active.review.source.number}/>}</section>}
 </main></div>}</>
}
