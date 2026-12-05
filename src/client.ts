import {edit,preview,record,type DocumentSource,type Revision} from './core.ts'
import 'markdown-it/dist/markdown-it.min.js'
declare function markdownit(options:{html:boolean}):{disable(rule:string):{render(source:string):string}}
const markdown=markdownit({html:false}).disable('image')
const initial:DocumentSource={
html:`<article>
  <div class="art" aria-hidden="true"><i></i><b></b><em></em></div>
  <p class="kicker">FIELD NOTES &nbsp; / &nbsp; ESSAY</p>
  <h1>The art of noticing</h1>
  <p class="lead">A field guide to paying attention in an ordinary world.</p>
  <hr>
  <h2>Begin with the familiar</h2>
  <p>Take the same walk twice. On the first pass, you might remember the route. On the second, you might notice the blue door, the slant of afternoon light, or the sound of a bicycle turning the corner.</p>
  <p>Writing begins in that second look. Choose one small detail and stay with it a little longer.</p>
</article>`,
css:`body { margin: 0; color: #262c29; font: 17px/1.65 Georgia, serif; }
article { max-width: 660px; margin: auto; padding: clamp(22px, 6vw, 58px); }
.art { height: 96px; background: #e5eafa; position: relative; overflow: hidden; }
.art i { position: absolute; border-radius: 50%; background: #f4ad61; width: 52px; height: 52px; left: 65%; top: 12px; }
.art b, .art em { position: absolute; width: 105%; height: 135%; background: repeating-linear-gradient(165deg,#526ec2 0 2px,#c2d0ed 2px 5px); border-radius: 50%; top: 54%; left: -19%; transform: rotate(6deg); }
.art em { left: 36%; top: 68%; transform: rotate(-13deg); background: repeating-linear-gradient(10deg,#3a509d 0 2px,#9caddc 2px 5px); }
.kicker { font: bold 10px monospace; letter-spacing: .16em; color: #435aa5; margin: 27px 0 10px; }
h1 { margin: 0; font-size: clamp(35px,7vw,60px); font-weight: normal; letter-spacing: -.055em; line-height: 1.06; }
.lead { color: #62685e; font-style: italic; margin: 12px 0 22px; }
hr { border: 0; border-top: 1px solid #d8dbd2; }
h2 { font-size: 25px; font-weight: normal; margin-bottom: 0; }
p { margin-top: 10px; }
@media print { article { max-width: none; padding: 0; } .art { print-color-adjust: exact; } }`
}
const get=<T extends HTMLElement>(s:string)=>document.querySelector<T>(s)!
const source=get<HTMLTextAreaElement>('#source'), frame=get<HTMLIFrameElement>('iframe'), prompt=get<HTMLTextAreaElement>('#prompt')
let history:Revision[]=[],doc=initial,tab='preview'
try{const data=JSON.parse(localStorage.getItem('margin-v1')||'null');if(data){doc=data.doc;history=data.history}}catch{}
let pending=false
function persist(){try{localStorage.setItem('margin-v1',JSON.stringify({doc,history}));get('#save').textContent='Saved locally'}catch{get('#save').textContent='Local storage full'}}
const undo=get<HTMLButtonElement>('#undo')
function differs(other:DocumentSource){return doc.html!==other.html || doc.css!==other.css}
function checkpoint(){pending=false;clearTimeout(timer)}
function render(reloadPreview=true){
  if(reloadPreview && tab==='preview')frame.srcdoc=preview(doc)
  const words=new DOMParser().parseFromString(doc.html,'text/html').body.textContent?.trim()
  get('#words').textContent=(words?words.split(/\s+/).length:0)+' words'
  undo.disabled=!history.some(r=>differs(r.doc))
  if(tab!=='preview' && source.value!==doc[tab as keyof DocumentSource])source.value=doc[tab as keyof DocumentSource]
}
function commit(next:DocumentSource,label:string){
  checkpoint()
  if(!differs(next))return
  history=record(history,doc,'Before '+label);doc=next;persist();render()
}
let timer:ReturnType<typeof setTimeout>
function manualEdit(field:keyof DocumentSource,value:string){
  if(doc[field]===value)return
  if(!pending)history=record(history,doc,'Before your edit')
  pending=true;doc={...doc,[field]:value};persist();render(false)
  clearTimeout(timer);timer=setTimeout(checkpoint,800)
}
source.oninput=()=>{if(tab==='html'||tab==='css')manualEdit(tab,source.value)}
frame.onload=()=>{
  const page=frame.contentDocument
  if(!page?.body || page.URL!=='about:srcdoc')return
  page.designMode='on'
  let original=doc.html
  const parsed=new DOMParser().parseFromString(original,'text/html')
  const fullDocument=parsed.doctype || /<(?:html|head|body)(?:\s|>)/i.test(original)
  const head=parsed.head.innerHTML
  page.addEventListener('input',()=>{
    if(tab!=='preview'||page!==frame.contentDocument||original!==doc.html)return
    let html=page.body.innerHTML
    if(fullDocument){
      parsed.body.innerHTML=html
      html=(parsed.doctype?new XMLSerializer().serializeToString(parsed.doctype):'')+parsed.documentElement.outerHTML
    }else{
      html=head+html
    }
    manualEdit('html',html)
    original=html
  })
}
undo.onclick=()=>{
  checkpoint()
  while(history.length){
    const previous=history.pop()!.doc
    if(differs(previous)){doc=previous;break}
  }
  persist();render()
}
document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.onclick=()=>{
  checkpoint();tab=b.dataset.tab!;source.hidden=tab==='preview';frame.hidden=!source.hidden
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(n=>n.setAttribute('aria-pressed',String(n===b)));render()
})
get('#pdf').onclick=()=>{
  const printable=document.createElement('iframe')
  printable.title='Print document'
  printable.setAttribute('sandbox','allow-same-origin allow-modals')
  printable.style.cssText='position:fixed;left:-11000px;width:800px;height:1000px;border:0'
  printable.onload=()=>{
    const win=printable.contentWindow
    if(!win)return
    win.addEventListener('afterprint',()=>printable.remove(),{once:true})
    win.print()
  }
  printable.srcdoc=preview(doc)
  document.body.append(printable)
}
const dialog=get<HTMLDialogElement>('dialog')
get('#history').onclick=()=>{
  checkpoint();const list=get('#revisions');list.replaceChildren();if(!history.length)list.textContent='Your edits will appear here.'
  history.slice().reverse().forEach((r,i)=>{const b=document.createElement('button');b.textContent='Restore · '+r.label+' (#'+(history.length-i)+')';b.onclick=()=>{commit(r.doc,'restore');dialog.close()};list.append(b)})
  dialog.showModal()
}
get('#close').onclick=()=>dialog.close()
function log(who:string,content:string,detail?:string){
  const entry=document.createElement('div');entry.className='entry';const label=document.createElement('strong');label.textContent=who;entry.append(label,content)
  if(detail){const d=document.createElement('details'),s=document.createElement('summary');s.textContent='View details';d.append(s,detail);entry.append(d)}
  get('#log').append(entry);entry.scrollIntoView({block:'nearest'});return entry
}
async function requestApi(name:string,data:unknown){
  const r=await fetch('/api/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(!r.ok)throw Error(await r.text());return r
}
type AssistantMessage={
  role:'assistant',content:string,thinking?:string,
  tool_calls?:{function:{name:string,arguments:Parameters<typeof edit>[2]}}[]
}
async function chat(data:unknown){
  const response=await requestApi('chat',data)
  const message:AssistantMessage={role:'assistant',content:''}
  let body:HTMLElement|undefined, done=false
  function receive(line:string){
    if(!line.trim())return
    const chunk=JSON.parse(line)
    if(chunk.error)throw Error(String(chunk.error))
    const delta:Partial<AssistantMessage>=chunk.message||{}
    if(delta.thinking)message.thinking=(message.thinking||'')+delta.thinking
    if(delta.tool_calls)message.tool_calls=(message.tool_calls||[]).concat(delta.tool_calls)
    if(delta.content){
      message.content+=delta.content
      if(!body){
        body=document.createElement('div');body.className='markdown'
        log('Assistant','').append(body)
      }
      const feed=get('.feed')
      const atBottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<32
      body.innerHTML=markdown.render(message.content)
      if(atBottom)feed.scrollTop=feed.scrollHeight
    }
    if(chunk.done)done=true
  }
  if(response.headers.get('Content-Type')?.split(';')[0]==='application/json'){
    receive(await response.text())
    return message
  }
  if(!response.body)throw Error('Empty chat response')
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer=''
  try{
    while(true){
      const part=await reader.read()
      if(part.done)break
      const lines=(buffer+part.value).split('\n')
      buffer=lines.pop()!
      for(const line of lines)receive(line)
    }
    receive(buffer)
    if(!done)throw Error('Chat stream ended before the reply finished.')
  }finally{await reader.cancel();reader.releaseLock()}
  return message
}
const messages:Record<string,unknown>[]=[]
const form=get<HTMLFormElement>('form'),send=get<HTMLButtonElement>('#send')
form.onsubmit=async e=>{
  e.preventDefault();const request=prompt.value.trim();if(!request||send.disabled)return
  send.disabled=true;prompt.value='';get('.intro').hidden=true;log('You',request);messages.push({role:'user',content:request})
  get('#status').textContent='Working'
  try{
    for(let step=0;step<14;step++){
      let base={...doc}
      const message=await chat({messages,doc:base});messages.push(message)
      if(!message.tool_calls?.length)return
      for(const {function:fn} of message.tool_calls){
        let result:string
        log('Tool',fn.name,JSON.stringify(fn.arguments,null,2))
        try{
          if(fn.name==='read_document'){base={...doc};result=JSON.stringify(base)}
          else if(fn.name==='edit_document'){const next=edit(doc,base,fn.arguments);commit(next,'assistant edit');base=edit(base,base,fn.arguments);result='Edit applied'}
          else if(['web_search','web_fetch'].includes(fn.name))result=JSON.stringify(await (await requestApi(fn.name,fn.arguments)).json()).slice(0,24000)
          else throw Error('Unknown tool')
        }catch(err){result=String(err)}
        messages.push({role:'tool',tool_name:fn.name,content:result});log('Tool result',result.length>100?'Result received':result,result.length>100?result:undefined)
      }
    }
    log('Assistant','Step limit reached. Send a message to continue.')
  }catch(err){log('Assistant',String(err))}
  finally{send.disabled=false;get('#status').textContent='Ready'}
}
document.querySelectorAll<HTMLButtonElement>('.ideas button').forEach((b,i)=>b.onclick=()=>{prompt.value=['Draft an outline for ','Refine this draft for clarity and flow.','Research this topic: '][i];prompt.focus()})
prompt.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit()}}
render()
