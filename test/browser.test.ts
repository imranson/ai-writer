// Drive Chromium over its debugging pipe without a browser automation dependency.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,mkdtempSync,rmSync} from 'node:fs'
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
  const report=readFileSync(new URL('./fixtures/ai-productivity.html',import.meta.url),'utf8').trim()
  const reportPrompt='This is a research report. use citations properly. Then, refine the report. In point 4, you said "AI that drafts text but cannot query the customer database, file the ticket, or commit the change..." that is just an engineering problem. AI can now access the tools to query digital systems. attempt to find out why, despite this ability, AI is still not drastically transforming knowledge work, or at least not as much as we expect.'
  const sentence='AI that drafts text but cannot query the customer database, file the ticket, or commit the change leaves the surrounding coordination work intact.'
  const url='https://example.org/workflow-study'
  const revision='Even with tool access, a reviewer must resolve exceptions. <a href="'+url+'">Workflow study</a>.'
  const reportRounds=[
    tool('web_search',{query:'knowledge work review costs'}),
    ...[0,1,2,3].map(i=>tool('web_fetch',{url:url+'?page='+i})),
    tool('edit_document',{field:'html',before:sentence,after:revision}),
    tool('read_document',{field:'html',query:'The short answer'}),
    tool('read_document',{field:'html',query:'What would actually unblock it'}),
    tool('web_fetch',{url}),
    tool('edit_document',{field:'html',before:'Give AI access to the systems where work completes, with clear authority limits.',after:'Measure the time spent reviewing automated actions.'}),
  ]
  let testingReport=false
  const reportRequests:any[]=[]
  const server=app(async(url,init)=>{
    if(String(url).endsWith('/show'))return Response.json({model_info:{'general.architecture':'demo','demo.context_length':65536,'vision.context_length':2048}})
    if(testingReport){
      if(String(url).endsWith('/web_search'))return Response.json({results:[{url:'https://example.org/workflow-study',title:'Workflow study',content:'Review costs affect cycle time.'}]})
      if(String(url).endsWith('/web_fetch'))return Response.json({title:'Workflow study',content:'Review costs affect cycle time. '.repeat(1500)})
      const payload=JSON.parse(String(init?.body))
      const next=reportRounds[reportRequests.length]
      reportRequests.push(payload)
      return Response.json({done:true,message:next ? {role:'assistant',tool_calls:[next]} : {role:'assistant',content:'Revised section 4 and the recommendations.'}})
    }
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
    if(round===3) return new Promise<Response>((_resolve,reject)=>{
      init!.signal!.addEventListener('abort',()=>reject(Error('Stopped')),{once:true})
    })
    assert.equal(payload.messages.at(-1).content,'Edit applied')
    return Response.json({message:{role:'assistant',content:'Revision complete.'},done:true,prompt_eval_count:7500,eval_count:692})
  },'fake',':memory:')
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close())
  const root='http://127.0.0.1:'+(server.address() as AddressInfo).port
  const profile=mkdtempSync(join(tmpdir(),'margin-chrome-'))
  const proc=spawn(chrome!,['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--remote-debugging-pipe','--user-data-dir='+profile],{stdio:['ignore','ignore','ignore','pipe','pipe']})
  t.after(async()=>{const done=once(proc,'exit');proc.kill();await done;rmSync(profile,{recursive:true,force:true,maxRetries:4})})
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
  await until("document.querySelector('#toggle')")
  await js("localStorage.setItem('margin-v1',JSON.stringify({doc:{html:'<p>Browser draft</p>',css:'p{}'},history:[{doc:{html:'First',css:''},label:'Earlier'}]}))")
  await js("document.querySelector('#toggle').click(); const f=document.querySelector('form');f.elements.name.value='editor';f.elements.password.value='testing12345';f.elements.invite.value="+JSON.stringify(process.env.STUDIO_PASSWORD || '')+";f.requestSubmit()")
  await until("document.querySelector('iframe')?.contentDocument?.body?.innerText.includes('The art of noticing')")
  await until("document.querySelector('iframe').contentDocument.designMode==='on'")
  await js("const page=document.querySelector('iframe').contentDocument;const range=page.createRange();range.selectNodeContents(page.querySelector('h1'));page.getSelection().removeAllRanges();page.getSelection().addRange(range);page.body.focus()")
  await command('Input.insertText',{text:'Title from preview'},sessionId)
  await until("document.querySelector('iframe').contentDocument.body.innerText.includes('Title from preview')")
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
  assert.equal(await js("document.querySelector('#context-usage').textContent"),'Context 13%')
  await js("promptEl.value='Continue';document.querySelector('form').requestSubmit()")
  await until("!document.querySelector('#stop').hidden")
  await js("document.querySelector('#stop').click()")
  await until("document.querySelector('#log').innerText.includes('Stopped.') && !document.querySelector('#send').disabled")
  for(const name of ['web_search','web_fetch','read_document','edit_document'])assert.ok(await js("document.querySelector('#log').innerText.includes('"+name+"')"))
  await js("document.querySelector('#history').click();document.querySelector('#revisions button').click()")
  assert.ok(await js("source.value.includes('Human addition') && source.value.includes('The art of noticing')"))
  await js("document.querySelector('#undo').click()")
  assert.ok(await js("source.value.includes('A revised title') && source.value.includes('Human addition')"))
  await js("document.querySelector('#undo').click()")
  assert.ok(await js("source.value.includes('The art of noticing') && source.value.includes('Human addition')"))
  await until("document.querySelector('#save').textContent==='Saved'")
  await js("location.reload()")
  await until("document.querySelector('iframe')?.contentDocument?.body?.innerText.includes('Human addition')")
  assert.ok(await js("performance.getEntriesByType('resource').filter(e=>e.name.includes('/assets/')).length===5 && performance.getEntriesByType('resource').filter(e=>e.name.includes('/assets/')).every(e=>e.transferSize===0)"))
  await js("document.addEventListener('load',e=>{if(e.target.title==='Print document')e.target.contentWindow.print=()=>window.printRequested=true},true)")
  await js("document.querySelector('[data-tab=css]').click();source.value+=' h1{color:red}';source.dispatchEvent(new Event('input'));document.querySelector('#pdf').click()")
  await until('window.printRequested')
  await until("document.querySelector('iframe[title=\"Print document\"]')?.srcdoc.includes('h1{color:red}')")
  await js("document.querySelector('#undo').click()")
  assert.ok(await js("!source.value.includes('h1{color:red}')"))
  await js("document.querySelector('#toggle-chat').click()")
  assert.ok(await js("document.querySelector('#chat').hidden"))
  await js("window.prompt=()=> 'Second draft';document.querySelector('#new').click()")
  await until("document.querySelector('#documents').selectedOptions[0]?.textContent==='Second draft'")
  assert.ok(await js("!source.value.includes('color:red') && document.querySelector('#undo').disabled"))
  await js("const select=document.querySelector('#documents');select.selectedIndex=0;select.dispatchEvent(new Event('change'))")
  await until("source.value.includes('.kicker')")
  await js("document.querySelector('#logout').click()")
  await until("document.querySelector('#toggle')")
  await js("const f=document.querySelector('form');f.elements.name.value='editor';f.elements.password.value='testing12345';f.requestSubmit()")
  await until("document.querySelector('#documents')?.options.length===2")

  await js("document.querySelector('#import').click()")
  await until("document.querySelector('iframe').contentDocument.body.innerText.includes('Browser draft')")
  assert.ok(await js("!localStorage.getItem('margin-v1') && !document.querySelector('#undo').disabled"))
  await js("window.prompt=()=> 'Recovered writing';document.querySelector('#rename').click()")
  await until("document.querySelector('#documents').selectedOptions[0]?.textContent==='Recovered writing'")
  for(const width of [1280,375]){
    await command('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false},sessionId)
    assert.ok(await js("document.documentElement.scrollWidth<=innerWidth"))
    const area=await js("document.querySelector('iframe').clientWidth*document.querySelector('iframe').clientHeight")
    await js("document.querySelector('#toggle-chat').click()")
    assert.ok(await js("document.querySelector('iframe').clientWidth*document.querySelector('iframe').clientHeight")>area)
    await js("document.querySelector('#toggle-chat').click()")
  }

  testingReport=true
  await js("document.querySelector('[data-tab=html]').click();source.value="+JSON.stringify(report)+";source.dispatchEvent(new Event('input'))")
  await js("document.querySelector('#prompt').value="+JSON.stringify(reportPrompt)+";document.querySelector('form').requestSubmit()")
  await until("document.querySelector('#log').innerText.includes('Revised section 4 and the recommendations.')")
  assert.equal(reportRequests.length,reportRounds.length+1)
  assert.ok(reportRequests[0].messages[0].content.includes(sentence))
  assert.ok(reportRequests.every(p=>p.messages.some((m:any)=>m.role==='user' && m.content===reportPrompt)))
  assert.ok(reportRequests[8].tools.some((t:any)=>t.function.name==='web_fetch'))
  assert.ok(reportRequests.at(-1).messages[0].content.includes('Measure the time spent reviewing automated actions.'))
  assert.equal(await js('source.value.includes('+JSON.stringify(revision)+') && !source.value.includes('+JSON.stringify(sentence)+')'),true)

})
