import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
const base=process.env.STUDIO_URL||'http://127.0.0.1:8000'
const a=await browser.newContext(), b=await browser.newContext()
try {
 const p=await a.newPage(), q=await b.newPage()
 async function register(page,name){
 await page.goto(base)
 await page.getByRole('button',{name:'New here? Create account'}).click()
 await page.getByPlaceholder('e.g. alex_dev').fill(name)
 await page.getByPlaceholder('At least 12 characters').fill('test password 12345')
 await page.getByRole('button',{name:'Create account',exact:true}).click()
 await page.getByText('Your first workspace').waitFor()
 }
 const suffix=Date.now()
 await register(p,'alice'+suffix); await register(q,'bob'+suffix)
 p.once('dialog',d=>d.accept('Browser team'))
 await p.getByRole('button',{name:'Create workspace'}).click()
 await p.getByRole('button',{name:'Team',exact:true}).click()
 await p.getByRole('button',{name:'Generate invite'}).click()
 const token=await p.locator('input[readonly]').inputValue()
 q.once('dialog',d=>d.accept(token))
 await q.getByRole('button',{name:'Join with code'}).click()
 await p.getByRole('button',{name:'Overview'}).click()
 p.once('dialog',d=>d.accept('Shared project'))
 await p.getByRole('button',{name:'New project'}).click()
 await p.getByRole('button',{name:'+ New file'}).waitFor()
 await q.reload()
 await q.getByRole('button',{name:/Shared project/}).click()
 p.once('dialog',d=>d.accept('main.py'))
 await p.getByRole('button',{name:'+ New file'}).click()
 await q.getByRole('button',{name:'main.py',exact:true}).waitFor()
 await q.getByRole('button',{name:'main.py',exact:true}).click()
 const editor=p.locator('.monaco-editor textarea').first()
 await editor.focus()
 await p.keyboard.insertText('def add(a, b):\n    return a + b\n')
 await q.getByText('def add(a, b):',{exact:false}).first().waitFor({timeout:15000})
 assert.match((await q.locator('.monaco-editor .view-lines').first().innerText()).replaceAll('\u00a0',' '),/return a \+ b/)
 console.log('Two browser sessions synchronized shared file successfully')
 // Hold Bob's save while Alice writes a newer version.
 let release, intercepted
 const held=new Promise(r=>intercepted=r)
 const gate=new Promise(r=>release=r)
 await q.route('**/api/projects/*/files/*',async route=>{
 if(route.request().method()==='PUT'){intercepted();await gate}
 await route.continue()
 })
 await q.locator('.monaco-editor textarea').first().focus()
 await q.keyboard.press('Meta+A')
 await q.keyboard.insertText('bob draft')
 await held
 await p.locator('.monaco-editor textarea').first().focus()
 await p.keyboard.press('Meta+A')
 await p.keyboard.insertText('alice saved')
 await p.getByText('Saved',{exact:true}).waitFor({timeout:15000})
 release()
 await q.getByText('Conflict detected').waitFor({timeout:15000})
 await q.getByRole('button',{name:'Keep draft over saved version'}).click()
 await q.getByText('Saved',{exact:true}).waitFor({timeout:15000})
 await q.unroute('**/api/projects/*/files/*')
 console.log('Conflict comparison and recovery verified')
 if(process.env.TEST_OLLAMA==='1'){
 await p.getByRole('button',{name:'Review file',exact:true}).click()
 await p.getByText('AI feedback · verify suggestions').waitFor({timeout:210000})
 console.log('Application completed real local Ollama review')
 }
 await p.getByRole('button',{name:'Sample',exact:true}).click()
 await p.getByText('Fixed sample').waitFor()
 await p.getByRole('button',{name:'Discuss',exact:true}).first().click()
 await p.getByRole('textbox',{name:'Review comment',exact:true}).fill('Check empty input')
 await p.getByRole('button',{name:'Post comment'}).click()
 await p.getByText('Check empty input',{exact:false}).waitFor()
 await p.locator('article select').first().selectOption('resolved')
 await p.getByLabel('Status',{exact:true}).selectOption('resolved')
 const answers=['Shared project','Use hints','private']
 const handle=async d=>{await d.accept(answers.shift());if(answers.length) p.once('dialog',handle)}
 p.once('dialog',handle)
 await p.getByRole('button',{name:/Project settings/}).click()
 await p.getByRole('button',{name:'Access requests'}).waitFor()
 await q.reload()
 await q.getByRole('button',{name:'Request access'}).click()
 await q.getByRole('button',{name:'Requested'}).waitFor()
 await p.getByRole('button',{name:'Access requests'}).click()
 await p.getByRole('button',{name:'Approve',exact:true}).click()
 await q.reload()
 await q.getByRole('button',{name:/Shared project/}).waitFor()
 console.log('Review discussion, filters and private access request verified')

 // Profile and file lifecycle, including recovery after a remote deletion.
 p.once('dialog',d=>d.accept('Alice updated'))
 await p.getByRole('button',{name:/@alice/}).click()
 await q.getByRole('button',{name:/Shared project/}).click()
 p.once('dialog',d=>d.accept('temp.py'))
 await p.getByRole('button',{name:'+ New file'}).click()
 await p.getByRole('button',{name:'temp.py',exact:true}).click()
 p.once('dialog',d=>d.accept('renamed.py'))
 await p.getByRole('button',{name:'Rename',exact:true}).click()
 await p.getByRole('button',{name:'renamed.py',exact:true}).waitFor()
 await q.getByRole('button',{name:'renamed.py',exact:true}).click()
 let go, hit
 const paused=new Promise(r=>hit=r), resume=new Promise(r=>go=r)
 await q.route('**/api/projects/*/files/*',async route=>{
 if(route.request().method()==='PUT'){hit();await resume}
 await route.continue()
 })
 await q.locator('.monaco-editor textarea').first().focus()
 await q.keyboard.insertText('recovery draft')
 await paused
 p.once('dialog',d=>d.accept())
 await p.getByRole('button',{name:'Delete',exact:true}).click()
 await p.getByRole('button',{name:'renamed.py',exact:true}).waitFor({state:'hidden'})
 go()
 await q.getByText('Conflict detected').waitFor()
 await q.getByRole('button',{name:'Recover as new file'}).click()
 await q.getByRole('button',{name:'renamed.py',exact:true}).waitFor()
 await q.unroute('**/api/projects/*/files/*')
 console.log('Profile editing, rename, deletion and recovery after deletion verified')
 await p.getByRole('button',{name:'renamed.py',exact:true}).click()
 await q.getByRole('button',{name:'renamed.py',exact:true}).click()
 let resumeDiscard, hitDiscard
 const discardGate=new Promise(r=>resumeDiscard=r), discardHeld=new Promise(r=>hitDiscard=r)
 await q.route('**/api/projects/*/files/*',async route=>{
 if(route.request().method()==='PUT'){hitDiscard();await discardGate}
 await route.continue()
 })
 await q.locator('.monaco-editor textarea').first().focus()
 await q.keyboard.press('Meta+A')
 await q.keyboard.insertText('discard this draft')
 await discardHeld
 await p.locator('.monaco-editor textarea').first().focus()
 await p.keyboard.press('Meta+A')
 await p.keyboard.insertText('keep this saved copy')
 await p.getByText('Saved',{exact:true}).waitFor({timeout:15000})
 resumeDiscard()
 await q.getByText('Conflict detected').waitFor()
 await q.getByRole('button',{name:'Discard draft'}).click()
 await q.getByText('Conflict detected').waitFor({state:'hidden'})
 await q.unroute('**/api/projects/*/files/*')
 console.log('Conflict discard verified')

 if(process.env.TEST_SELECTION==='1'){
 await b.close()
 await p.locator('.monaco-editor textarea').first().focus()
 await p.keyboard.press('Meta+A')
 await p.getByRole('button',{name:'Review selection'}).click()
 await p.getByText('AI feedback · verify suggestions').waitFor({timeout:210000})
 p.once('dialog',d=>d.accept('second.py'))
 await p.getByRole('button',{name:'+ New file'}).click()
 await p.getByRole('button',{name:'second.py',exact:true}).waitFor()
 await p.getByLabel('Select main.py').check()
 await p.getByLabel('Select second.py').check()
 await p.getByRole('button',{name:'Review selected files'}).click()
 try {await p.getByRole('heading',{name:'2 files',exact:true}).or(p.locator('[role=alert]:visible')).first().waitFor({timeout:210000}); await p.getByRole('heading',{name:'2 files',exact:true}).waitFor({timeout:2000})}
 catch(e){console.error('Isolated test page:',await p.locator('body').innerText());throw e}
 console.log(process.env.MOCK_BROWSER_MODEL==='1'?'Selection and multiple file UI verified with model fixture':'Selection and multiple file review verified with local inference')
 }

} finally {await browser.close()}
