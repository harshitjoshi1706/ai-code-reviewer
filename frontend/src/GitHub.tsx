import {useState} from 'react'
import {api,project,report} from './api'
type Entry={path:string,type:string}
type Patch={path:string,patch:string|null,sha:string}
export function GitHub({pid,done,open}:{pid:number,done:()=>void,open:(id:number)=>void}){
 const [repo,setRepo]=useState(''),[token,setToken]=useState(''),[number,num]=useState(1),[page,setPage]=useState(1)
 const [files,list]=useState<Entry[]>(),[changes,display]=useState<Patch[]>(),[busy,set]=useState(false),[message,msg]=useState('')
 const url=project(pid),auth={repo,token}
 function reset(){list(undefined);display(undefined);msg('')}
 async function run(fn:()=>Promise<void>){set(true);msg('');try{await fn()}catch(e){report(e)}finally{set(false)}}
 function browse(path=''){run(async()=>{list(await api(url+'/browse',{...auth,path}))})}
 function pull(n:number){run(async()=>{display(await api(url+'/pull',{...auth,number,page:n}));setPage(n)})}
 return <section><h2>GitHub</h2><p>Use a fine-grained token for one repository. The server forwards it to GitHub for each action. Imported files and reviewed patches are shared with this workspace.</p>
 <fieldset disabled={busy}><div className="tools"><input placeholder="owner/repository" value={repo} onChange={e=>{reset();setRepo(e.target.value)}}/><input type="password" autoComplete="off" placeholder="Repository token" value={token} onChange={e=>{reset();setToken(e.target.value)}}/><button onClick={()=>browse()}>Connect & browse</button></div>
 {files&&<article><button onClick={()=>browse()}>Repository root</button>{!files.length&&<p>Empty directory</p>}{files.map(f=><button className="item" key={f.path} onClick={()=>f.type==='dir'?browse(f.path):run(async()=>{await api(url+'/import',{...auth,path:f.path});done();msg('Imported '+f.path)})}>{f.path}<span>{f.type==='dir'?'Browse':'Import'}</span></button>)}</article>}
 <div className="tools">Pull request<input aria-label="PR number" type="number" min="1" value={number} onChange={e=>{display(undefined);num(+e.target.value)}}/><button onClick={()=>pull(1)}>Load changes</button></div>
 {changes&&<><div className="tools"><button disabled={page===1} onClick={()=>pull(page-1)}>Previous</button>Page {page}<button disabled={changes.length<30} onClick={()=>pull(page+1)}>Next</button></div>{!changes.length&&<p>No changed files on this page.</p>}{changes.map(c=><article key={c.path}><h3>{c.path}</h3><pre>{c.patch?.split('\n').map((l,i)=><div className={l.startsWith('+')?'added':l.startsWith('-')?'removed':''} key={i}>{l}</div>)||'Patch unavailable'}</pre>{c.patch&&c.patch.length<=12000?<button onClick={()=>run(async()=>open(await api<number>(url+'/reviews',{mode:'pull',pull:{...auth,number,page,...c}})))}>Review patch</button>:<p>Requires a text patch up to 12,000 characters.</p>}</article>)}</>}
 </fieldset>{busy?'Contacting GitHub or reviewing locally…':message}</section>
}
export function Publish({rid,repo,number}:{rid:number,repo:string,number:number}){
 const [body,write]=useState(''),[token,set]=useState(''),[status,msg]=useState('')
 async function submit(){
 if(!confirm('Publish this comment to '+repo+' #'+number+' as your GitHub account?\n\n'+body))return
 msg('Publishing…')
 try{await api('/reviews/'+rid+'/publish',{repo,body,token,confirm:true});msg('Published');write('');set('')}catch(e){msg('Check GitHub before retrying.');report(e)}}
 return <details><summary>Publish a GitHub comment · {repo} #{number}</summary><p>Only the text below will be posted to the PR conversation.</p><textarea value={body} onChange={e=>write(e.target.value)} maxLength={4000}/><input type="password" placeholder="GitHub token with write access" value={token} onChange={e=>set(e.target.value)}/><button disabled={!body.trim()||!token||status==='Publishing…'} onClick={submit}>Publish comment</button>{status}</details>
}
