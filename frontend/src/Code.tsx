import {useEffect,useRef} from 'react'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import Worker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution'
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution'
import 'monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution'
import 'monaco-editor/esm/vs/basic-languages/java/java.contribution'
Object.assign(self,{MonacoEnvironment:{getWorker:()=>new Worker()}})
export function language(path:string){
 return ({py:'python',js:'javascript',jsx:'javascript',ts:'typescript',tsx:'typescript',java:'java'} as Record<string,string>)[path.split('.').pop()! ]||'plaintext'
}
export type Range={before:string,selected:string}
export function Code({value,lang,onChange,select,jump}:{value:string,lang:string,onChange?:(s:string)=>void,select?:(s:Range)=>void,jump?:{line:number}}){
 const box=useRef<HTMLDivElement>(null),editor=useRef<monaco.editor.IStandaloneCodeEditor|null>(null)
 const applying=useRef(false)
 const callbacks=useRef({onChange,select})
 callbacks.current={onChange,select}
 useEffect(()=>{
 const ed=editor.current=monaco.editor.create(box.current!,{value,language:lang,theme:'vs-dark',automaticLayout:true,readOnly:!onChange,minimap:{enabled:false},fontSize:14,lineHeight:23,padding:{top:16},scrollBeyondLastLine:false,links:false,quickSuggestions:false,wordBasedSuggestions:'off',ariaLabel:'Source code'})
 ed.getModel()!.setEOL(monaco.editor.EndOfLineSequence.LF)
 ed.onDidChangeModelContent(()=>{if(!applying.current)callbacks.current.onChange?.(ed.getValue())})
 ed.onDidChangeCursorSelection(({selection:s})=>callbacks.current.select?.({before:ed.getValue().slice(0,ed.getModel()!.getOffsetAt(s.getStartPosition())),selected:ed.getModel()!.getValueInRange(s)}))
 return ()=>{const m=ed.getModel();ed.dispose();m?.dispose()}
 },[])
 useEffect(()=>{const e=editor.current!;if(e.getValue()!==value){applying.current=true;try{e.setValue(value)}finally{applying.current=false}}},[value])
 useEffect(()=>{monaco.editor.setModelLanguage(editor.current!.getModel()!,lang)},[lang])
 useEffect(()=>{if(jump){const ed=editor.current!,n=jump.line;ed.setSelection(new monaco.Range(n,1,n,ed.getModel()!.getLineMaxColumn(n)));ed.revealLineInCenter(n);ed.focus();box.current?.scrollIntoView({block:'nearest'})}},[jump])
 return <div className="code" ref={box}/>
}
