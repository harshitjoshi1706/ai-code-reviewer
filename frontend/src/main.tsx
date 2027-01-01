import {useState,useEffect,FormEvent,lazy,Suspense} from 'react'
import {createRoot} from 'react-dom/client'
import {CodeXml,LogOut,Users,LayoutDashboard,Plus,ArrowRight,ShieldCheck,RotateCw} from 'lucide-react'
import {api,User,Space,Overview,useLoad,report} from './api'
import {Dashboard,Team} from './Dashboard'
import './style.css'
const Studio=lazy(()=>import('./Studio'))
function Brand(){return <strong className="brand"><CodeXml/>Review Studio</strong>}
function Login({done}:{done:(u:User)=>void}){
 const [register,toggle]=useState(false),[busy,set]=useState(false)
 async function submit(e:FormEvent<HTMLFormElement>){
 e.preventDefault();set(true)
 try{done(await api(register?'/register':'/login',Object.fromEntries(new FormData(e.currentTarget))))}catch(e){report(e)}finally{set(false)}}
 return <main className="welcome"><div className="pitch"><Brand/><div><small>COLLABORATIVE CODE REVIEW</small><h1>Review together.<br/><em>Keep code local.</em></h1><p>Edit live with your team, run local AI reviews and track each finding through resolution.</p></div><span><ShieldCheck/> Powered by local Ollama</span></div>
 <form className="signin" onSubmit={submit}><h2>{register?'Create account':'Welcome back'}</h2><p>{register?'Choose a username for this server.':'Sign in to your workspace.'}</p>
 <label>Username<input name="name" autoComplete="username" required pattern="[a-zA-Z0-9_\-]{3,32}" placeholder="e.g. alex_dev"/></label>
 <label>Password<input name="password" autoComplete={register?'new-password':'current-password'} required type="password" minLength={12} maxLength={128} placeholder="At least 12 characters"/></label>
 <button className="primary" disabled={busy}>{busy?'Working…':register?'Create account':'Sign in'} <ArrowRight/></button>
 <button type="button" className="link" onClick={()=>toggle(!register)}>{register?'Already registered? Sign in':'New here? Create account'}</button></form></main>
}
function Home({user,setUser}:{user:User,setUser:(u:User|null)=>void}){
 const [tick,reload]=useState(0),[sid,space]=useState(0),[pid,select]=useState(0),[rid,review]=useState(0),[team,show]=useState(false)
 const spaces=useLoad<Space[]>('/spaces',tick),s=spaces?.find(x=>x.id===sid)||spaces?.[0]
 const data=useLoad<Overview>(s?'/spaces/'+s.id:'',tick)
 const p=data?.projects.find(x=>x.id===pid)
 const refresh=()=>reload(n=>n+1)
 function navigate(id=0,r=0){select(id);review(r);show(false);refresh()}
 function switchSpace(id:number){space(id);navigate()}
 async function add(join=false){
 const value=prompt(join?'Single-use invitation code':'New workspace name')?.trim()
 if(value)switchSpace(await api<number>(join?'/join':'/spaces',join?{token:value}:{name:value}))}
 async function profile(){const name=prompt('Display name for @'+user.name,user.display);if(name){setUser(await api('/me',{name},'PUT'));refresh()}}
 return <><header><Brand/>{s&&<><select aria-label="Workspace" value={s.id} onChange={e=>switchSpace(+e.target.value)}>{spaces?.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select>
 <button onClick={()=>navigate()} className={!team&&!p?'active':''}><LayoutDashboard/>Overview</button><button onClick={()=>{navigate();show(true)}} className={team?'active':''}><Users/>Team</button></>}
 <div className="spacer"/><button onClick={()=>profile().catch(report)}>@{user.name}</button><button title="Sign out" onClick={()=>api('/logout',{}).then(()=>setUser(null)).catch(report)}><LogOut/></button></header>
 <main>{!spaces||s&&!data?<p>Loading workspace…</p>:!s||team?<><div className="row"><h1>{s?.name||'Your first workspace'}</h1><button className="primary" onClick={()=>add().catch(report)}><Plus/>Create workspace</button><button onClick={()=>add(true).catch(report)}>Join with code</button></div>{s&&data?<Team space={s} data={data} refresh={refresh}/>:<p>Create a shared space for projects or enter an invitation from a teammate.</p>}</>:p?<Suspense fallback={<p>Loading editor…</p>}><Studio key={p.id} project={p} data={data!} rid={rid} user={user} manage={s.role!=='member'} navigate={navigate} refresh={refresh}/></Suspense>:<Dashboard space={s} data={data!} navigate={navigate}/>}</main></>
}
function App(){
 const [u,set]=useState<User|null>(),[error,msg]=useState('')
 useEffect(()=>{const problem=(e:Event)=>msg((e as CustomEvent).detail),expire=()=>set(null)
 window.addEventListener('problem',problem);window.addEventListener('expired',expire)
 api<User>('/me').then(set).catch(e=>{if(e.message!=='Sign in to continue')report(e);set(null)})
 },[])
 return <>{error&&<aside role="alert">{error}<button onClick={()=>location.reload()} title="Reload"><RotateCw/></button><button onClick={()=>msg('')}>×</button></aside>}
 {u===undefined?<p>Loading…</p>:u?<Home user={u} setUser={set}/>:<Login done={user=>{msg('');set(user)}}/>}</>
}
createRoot(document.getElementById('root')!).render(<App/>)
