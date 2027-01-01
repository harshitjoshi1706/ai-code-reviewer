import {useState} from 'react'
import {Folder,Plus,ArrowUpRight,RefreshCw} from 'lucide-react'
import {Overview,Space,api,report,stats,date} from './api'
type Props={space:Space,data:Overview}
export type Navigate=(pid?:number,rid?:number)=>void
export function Team({space:s,data,refresh}:Props&{refresh:()=>void}){
 const [token,set]=useState(''),url='/spaces/'+s.id
 function change(id:number,role:string){
 if(role==='remove'&&!confirm('Remove this member?'))return
 api(url+'/members/'+id,{role},'PUT').then(refresh).catch(report)}
 return <section><div className="row"><h2>Members</h2><button onClick={refresh}><RefreshCw/>Refresh</button>{s.role!=='member'&&<>
 <button onClick={()=>{const name=prompt('Workspace name',s.name);if(name)api(url,{name},'PUT').then(refresh).catch(report)}}>Rename workspace</button>
 <button onClick={()=>api<string>(url+'/invite',{}).then(set).catch(report)}>Generate invite</button></>}</div>
 {token&&<article>Share privately · one use · expires in 24 hours<input readOnly value={token} onClick={e=>e.currentTarget.select()}/></article>}
 {data.members.map(m=><div className="item" key={m.id}><strong>{m.display}</strong> @{m.name}<div className="spacer"/>{s.role==='owner'&&m.role!=='owner'?<select aria-label={'Role for '+m.name} value={m.role} onChange={e=>change(m.id,e.target.value)}><option>admin</option><option>member</option><option>remove</option></select>:m.role}</div>)}</section>
}
export function Dashboard({space:s,data:{history,projects,members,restricted},navigate}:Props&{navigate:Navigate}){
 const {open,counts,total,closed}=stats(history)
 async function create(){
 const name=prompt('Project name')
 if(name)navigate(await api<number>('/spaces/'+s.id+'/projects',{name}))}
 return <><div className="row"><div><small>WORKSPACE OVERVIEW</small><h1>{s.name}</h1></div><button onClick={()=>navigate()}><RefreshCw/>Refresh</button>{s.role!=='member'&&<button className="primary" onClick={()=>create().catch(report)}><Plus/>New project</button>}</div>
 <div className="metrics">{[['Projects',projects.length],['Team members',members.length],['Reviews',history.length],['Open findings',open.length]].map(([label,n])=><section key={label}>{label}<b>{n}</b></section>)}</div>
 <div className="grid"><div><section><h2>Recent projects</h2>{projects.length===0&&<p>{s.role==='member'?'An admin can create the first project.':'Create a project to start reviewing code.'}</p>}
 {projects.map(p=><button className="item" key={p.id} onClick={()=>navigate(p.id)}><Folder/>{p.name}<span>{date(p.updated)}</span><ArrowUpRight/></button>)}</section>
 <section><h2>Private projects</h2>{!restricted?.length&&<p>No restricted projects.</p>}{restricted?.map(p=><div className="item" key={p.id}>{p.name}<button disabled={p.state==='pending'} onClick={()=>api('/projects/'+p.id+'/access',{}).then(()=>navigate()).catch(report)}>{p.state==='pending'?'Requested':'Request access'}</button></div>)}</section>
 <section><h2>Review history</h2>{!history.length&&<p>No saved reviews yet.</p>}{history.map(r=><button key={r.id} className="item" onClick={()=>navigate(r.project,r.id)}>{r.path} <small>{r.mode==='demo'?'Sample':'AI'}</small><span>{date(r.created)}</span></button>)}</section></div>
 <section><h2>Open findings</h2><p>{closed} of {total} findings resolved or dismissed · includes samples</p><div className="distribution">{counts.map((n,i)=><i key={i} style={{flex:n}}/>)}</div><div className="tools">{['high','medium','low'].map((s,i)=><small key={s} className={s}>{counts[i]} {s}</small>)}</div>
 {!open.length&&<p>No open findings.</p>}{history.map(r=>r.findings.filter(f=>f.status==='open').map(f=><button className="item" key={f.id} onClick={()=>navigate(r.project,r.id)}><small className={f.severity}>{f.severity}</small>{f.title}<span>{r.path}</span></button>))}</section></div></>
}
