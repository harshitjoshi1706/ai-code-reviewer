import {describe,it,expect} from 'vitest'
import {conflict} from './useProject'
import {stats,Source} from './api'
const file:Source={id:1,path:'main.py',code:'a',version:1}
describe('draft conflicts',()=>{
 it('detects deletion and concurrent edits',()=>{
 expect(conflict(file)).toBe(true)
 expect(conflict(file,{...file,version:2,code:'b'})).toBe(true)
 expect(conflict(file,{...file,version:2,path:'b.py'})).toBe(true)
 })
 it('allows identical content after a version change',()=>{
 expect(conflict(file,{...file,version:2})).toBe(false)
 })
})
describe('dashboard statistics',()=>{
 it('counts only open findings in severity distribution',()=>{
 const findings=[{id:1,title:'a',severity:'high',status:'open'},{id:2,title:'b',severity:'low',status:'resolved'}]
 expect(stats([{id:1,path:'a',created:'',project:1,mode:'demo',findings}])).toEqual({open:findings.slice(0,1),total:2,closed:1,counts:[1,0,0]})
 })
})
