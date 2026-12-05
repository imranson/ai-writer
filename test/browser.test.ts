// Drive Chromium over its debugging pipe without a browser automation dependency.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'
import type {Readable,Writable} from 'node:stream'
import {app} from '../src/server.ts'
const chrome=process.env.CHROME_BIN || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome'].find(existsSync)
test('browser edits, concurrent agent tools, activity, history, persistence and PDF action',{skip:!chrome,timeout:30000},async t=>{
  let round=0,release:()=>void
  const waiting=new Promise<void>(resolve=>release=resolve)
  const tool=(name:string,args:object)=>({function:{name,arguments:args}})
  const server=app(async(url,init)=>{
    if(!String(url).endsWith('/chat'))return Response.json({content:'web evidence'})
    const payload=JSON.parse(String(init?.body));assert.match(payload.messages[0].content,/Current UTC time/)
    assert.equal(payload.stream,true)
    if(++round===1){
      const stream=new ReadableStream<Uint8Array>({async start(controller){
        const encoder=new TextEncoder()
        const partial=encoder.encode(JSON.stringify({message:{content:'Checking **sources** 📝'}})+'\n')
        const split=partial.indexOf(0xf0)+2
        controller.enqueue(partial.slice(0,split))
        controller.enqueue(partial.slice(split))
        await waiting
        controller.enqueue(encoder.encode(JSON.stringify({message:{tool_calls:[tool('web_search',{query:'notes'}),tool('web_fetch',{url:'https://example.com'}),tool('read_document',{}),tool('edit_document',{field:'html',before:'The art of noticing',after:'A revised title'})]},done:true})))
        controller.close()
      }})
      return new Response(stream,{headers:{'Content-Type':'application/x-ndjson'}})
    }
    assert.equal(payload.messages.at(-1).content,'Edit applied')
    return Response.json({message:{role:'assistant',content:'Revision complete.'}})
  },'fake')
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close())
  const root='http://127.0.0.1:'+(server.address() as AddressInfo).port
  const profile=mkdtempSync(join(tmpdir(),'margin-chrome-'))
  const proc=spawn(chrome!,['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--remote-debugging-pipe','--user-data-dir='+profile],{stdio:['ignore','ignore','ignore','pipe','pipe']})
  t.after(async()=>{const done=once(proc,'exit');proc.kill();await done;rmSync(profile,{recursive:true,force:true})})
  let seq=0,buffer=''
  const pending=new Map<number,(m:any)=>void>()
  const output=proc.stdio[4] as Readable, input=proc.stdio[3] as Writable
  output.setEncoding('utf8').on('data',(s:string)=>{
    buffer+=s
    while(buffer.includes('\0')){const i=buffer.indexOf('\0'),msg=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);pending.get(msg.id)?.(msg);pending.delete(msg.id)}
  })
  function command(method:string,params={},sessionId?:string):Promise<any>{
    const id=++seq
    return new Promise((resolve,reject)=>{pending.set(id,m=>m.error?reject(Error(m.error.message)):resolve(m.result));input.write(JSON.stringify({id,method,params,sessionId})+'\0')})
  }
  const {targetId}=await command('Target.createTarget',{url:'about:blank'})
  const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true})
  async function js(expression:string){const r=await command('Runtime.evaluate',{expression,returnByValue:true},sessionId);if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value}
  async function until(expr:string){for(let i=0;i<160;i++){if(await js(expr))return;await new Promise(r=>setTimeout(r,50))}throw Error('Timed out: '+expr)}
  await command('Page.navigate',{url:root},sessionId)
  await until("document.querySelector('iframe')?.contentDocument?.body?.innerText.includes('The art of noticing')")
  await until("document.querySelector('iframe').contentDocument.designMode==='on'")
  await js("const page=document.querySelector('iframe').contentDocument;const range=page.createRange();range.selectNodeContents(page.querySelector('h1'));page.getSelection().removeAllRanges();page.getSelection().addRange(range);page.body.focus()")
  await command('Input.insertText',{text:'Title from preview'},sessionId)
  await until("JSON.parse(localStorage.getItem('margin-v1')).doc.html.includes('Title from preview')")
  await js("document.querySelector('[data-tab=html]').click()")
  assert.ok(await js("source.value.includes('<h1>Title from preview</h1>')"))
  await js("document.querySelector('#undo').click()")
  assert.ok(await js("source.value.includes('The art of noticing') && document.querySelector('#undo').disabled"))
  await js("document.querySelector('[data-tab=html]').click();promptEl=document.querySelector('#prompt');promptEl.value='Revise';document.querySelector('form').requestSubmit()")
  await until("document.querySelector('#send').disabled")
  await js("source.value+=' Human addition';source.dispatchEvent(new Event('input'))")
  await until("document.querySelector('.markdown strong')?.textContent==='sources' && document.querySelector('.markdown').textContent.includes('📝')")
  assert.ok(await js("document.querySelector('#send').disabled"))
  release!()
  await until("document.querySelector('#log').innerText.includes('Revision complete.')")
  assert.ok(await js("source.value.includes('Human addition') && source.value.includes('A revised title')"))
  for(const name of ['web_search','web_fetch','read_document','edit_document'])assert.ok(await js("document.querySelector('#log').innerText.includes('"+name+"')"))
  await js("document.querySelector('#history').click();document.querySelector('#revisions button').click()")
  assert.ok(await js("source.value.includes('Human addition') && source.value.includes('The art of noticing')"))
  await js("document.querySelector('#undo').click()")
  assert.ok(await js("source.value.includes('A revised title') && source.value.includes('Human addition')"))
  await js("document.querySelector('#undo').click()")
  assert.ok(await js("source.value.includes('The art of noticing') && source.value.includes('Human addition')"))
  await js("location.reload()")
  await until("document.querySelector('iframe')?.contentDocument?.body?.innerText.includes('Human addition')")
  assert.ok(await js("performance.getEntriesByType('resource').filter(e=>e.name.includes('/assets/')).length===4 && performance.getEntriesByType('resource').filter(e=>e.name.includes('/assets/')).every(e=>e.transferSize===0)"))
  await js("document.addEventListener('load',e=>{if(e.target.title==='Print document')e.target.contentWindow.print=()=>window.printRequested=true},true)")
  await js("document.querySelector('[data-tab=css]').click();source.value+=' h1{color:red}';source.dispatchEvent(new Event('input'));document.querySelector('#pdf').click()")
  await until('window.printRequested')
  await until("document.querySelector('iframe[title=\"Print document\"]')?.srcdoc.includes('h1{color:red}')")
  await js("document.querySelector('#undo').click()")
  assert.ok(await js("!source.value.includes('h1{color:red}')"))
})
