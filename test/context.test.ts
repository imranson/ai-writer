import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {contextView,readDocument,readHistory,workingNote,type Message} from '../src/context.ts'
import {runCase} from '../eval/studio.mjs'
import {cases} from '../eval/cases.mjs'

test('the long-session case can retrieve both hidden facts and edit only the target record', async()=>{
  const task=cases.find(c=>c.id==='archived-decision')
  let calls=0
  const actual=await runCase({...task,model:'fixture'},async(_url,init)=>{
    const payload=JSON.parse(init.body)
    assert.ok(Buffer.byteLength(init.body)<14500)
    assert.equal(payload.options.num_ctx,undefined)
    const latest=payload.messages.at(-1).content
    const tool=(name:string,args:object)=>({role:'assistant',tool_calls:[{function:{name,arguments:args}}]})
    let message
    switch(++calls){
      case 1:
        assert.ok(!JSON.stringify(payload.messages).includes('Copper Finch'))
        assert.ok(!JSON.stringify(payload.messages).includes('Record 812'))
        message=tool('read_history',{query:'atlas'})
        break
      case 2:
        assert.match(JSON.parse(latest).text,/812.*Copper Finch/)
        message=tool('read_document',{field:'html',query:'Record 812'})
        break
      case 3:
        assert.ok(JSON.parse(latest).text.includes('Record 812 | label: Provisional'))
        message=tool('edit_document',{field:'html',before:'Record 812 | label: Provisional',after:'Record 812 | label: Copper Finch'})
        break
      default:
        assert.equal(latest,'Edit applied')
        message={role:'assistant',content:'Updated.'}
    }
    return Response.json({message})
  })
  assert.deepEqual(actual.doc,task.expected)
})

test('large multibyte source pages round-trip without gaps or split surrogate pairs',()=>{
  const doc={css:'界😀'.repeat(4000),html:''}
  let result='', offset=0
  do {
    const p=JSON.parse(readDocument(doc,{field:'css',offset}))
    assert.equal(p.start,offset)
    assert.ok(p.text.isWellFormed())
    result+=p.text
    offset=p.next
  } while(offset!==null)
  assert.equal(result,doc.css)
  assert.equal(readDocument(doc,{field:'css',query:'missing'}),'No literal match.')
})

test('oversized user requests and tool rounds remain recoverable under a bounded transport size',()=>{
  const request='Revise this. '+'界'.repeat(100000)+' FINAL REQUEST'
  const original:Message[]=[{role:'user',content:request},{role:'assistant',tool_calls:[{function:{name:'edit_document',arguments:{before:'x'.repeat(100000)}}}]},{role:'tool',content:'Edit applied'}]
  const note=workingNote({note:'Keep metric units.'})
  const view=contextView(original,{html:'z'.repeat(1600000),css:''},note)
  assert.ok(Buffer.byteLength(JSON.stringify(view))<11500)
  assert.match(view.messages[0].content!,/Revise this.*Full message 0/)
  assert.deepEqual(view.messages.map(m=>m.role),['user','assistant'])
  assert.match(view.messages[1].content!,/Edit applied/)
  assert.equal(view.note,note)
  assert.equal(JSON.parse(readHistory(original,{message:0,query:'FINAL REQUEST'})).next,null)
  assert.match(JSON.parse(readHistory(original,{message:1})).text,/edit_document/)
  assert.throws(()=>workingNote({note:'界'.repeat(800)}))
})

test('self-contained research starts with web tools and keeps multiple source URLs visible',async()=>{
  const prompt='Research this topic: what are the bottlenecks limiting ai from increasing productivity?'
  const doc={html:'',css:''}
  const {chatPayload}=await import('../src/server.ts')
  const messages:Message[]=[{role:'user',content:prompt}]
  const first=chatPayload(messages,doc)
  assert.ok(first.tools.some(tool=>tool.function.name==='web_search'))
  assert.ok(!first.tools.some(tool=>tool.function.name==='read_history'))
  const results=[1,2,3].map(i=>({title:'Study '+i,url:'https://example.org/'+i,content:'Evidence '.repeat(2000)}))
  messages.push({role:'assistant',tool_calls:[{function:{name:'web_search',arguments:{query:'AI productivity'}}}]},
    {role:'tool',tool_name:'web_search',content:JSON.stringify({results})})
  const second=chatPayload(messages,doc)
  for (const {url} of results) assert.ok(second.messages.at(-1)!.content!.includes(url))
  assert.ok(!second.tools.some(tool=>tool.function.name==='read_history'))
})

test('duplicate archive reads suspend lookup while distinct pages and new requests retain access',()=>{
  const doc={html:'',css:''}
  const messages:Message[]=[{role:'user',content:'Earlier decision. '.repeat(1500)},{role:'user',content:'Recall the decision.'}]
  function read(offset:number){
    const args={message:0,offset}
    const result=readHistory(messages,args)
    messages.push({role:'assistant',tool_calls:[{function:{name:'read_history',arguments:args}}]},
      {role:'tool',tool_name:'read_history',content:result})
  }
  read(0)
  read(640)
  assert.ok(contextView(messages,doc).historyAvailable)
  read(640)
  assert.equal(contextView(messages,doc).historyAvailable,false)
  messages.push({role:'user',content:'Check another page.'})
  assert.ok(contextView(messages,doc).historyAvailable)
})

test('research reserves writing rounds and retains citations when large tool results leave the window',async()=>{
  const {chatPayload}=await import('../src/server.ts')
  const doc={html:'A'.repeat(50000),css:''}
  const messages:Message[]=[{role:'user',content:'Research the barriers.'}]
  const url='https://example.org/study'
  for(let round=0;round<4;round++){
    messages.push({role:'assistant',tool_calls:[{function:{name:'web_fetch',arguments:{url}}}]},
      {role:'tool',tool_name:'web_fetch',content:JSON.stringify({title:'Study',content:'Training takes time. '.repeat(5000)})})
  }
  const view=contextView(messages,doc)
  assert.ok(Buffer.byteLength(JSON.stringify(view))<11500)
  assert.ok(view.research?.writingDue)
  const payload=chatPayload(messages,doc)
  assert.ok(payload.messages.at(-1)!.content!.includes(url))
  assert.match(payload.messages.at(-1)!.content!,/Training takes time/)
  assert.ok(payload.tools.some(t=>t.function.name==='web_fetch'))
  messages.push({role:'assistant',tool_calls:[{function:{name:'edit_document',arguments:{field:'html',before:'x',after:'draft'}}}]},
    {role:'tool',tool_name:'edit_document',content:'Edit applied'})
  for(let i=0;i<2;i++) messages.push({role:'assistant',tool_calls:[{function:{name:'read_document',arguments:{}}}]},
    {role:'tool',tool_name:'read_document',content:'Draft text'})
  const finished=chatPayload(messages,doc)
  assert.ok(finished.tools.some(t=>t.function.name==='edit_document'))
  assert.match(finished.messages[0].content!,/already applied 1 document edit/)
  messages.push({role:'user',content:'Research another topic.'})
  assert.equal(contextView(messages,doc).research,undefined)
})

test('a request can finish after more than fourteen tool rounds',async()=>{
  let rounds=0
  const result=await runCase({model:'fixture',prompt:'Review the document.',doc:{html:'x'.repeat(10240),css:''}},async()=>{
    const message=++rounds<=16
      ? {role:'assistant',tool_calls:[{function:{name:'read_document',arguments:{field:'html',offset:(rounds-1)*640}}}]}
      : {role:'assistant',content:'Finished.'}
    return Response.json({message})
  })
  assert.equal(result.trace.length,16)
  assert.equal(result.reply,'Finished.')
})

test('a restarted 0–9600 scan survives compaction and redirects to editing',async()=>{
  let round=0
  const html='Draft '+'x'.repeat(10100)
  const actual=await runCase({model:'fixture',prompt:'Revise the draft.',doc:{html,css:''}},async(_url,init)=>{
    const {messages}=JSON.parse(init.body)
    let call
    if (round<=16) call={name:'read_document',arguments:{field:'html',offset:round===16 ? 0 : round*640}}
    else if (round===17) {
      assert.match(messages[0].content,/end of field/)
      assert.match(messages.at(-1).content,/Already read this page/)
      call={name:'edit_document',arguments:{field:'html',before:'Draft',after:'Edited'}}
    } else assert.doesNotMatch(messages[0].content,/end of field/)
    round++
    return Response.json({message:call ? {role:'assistant',tool_calls:[{function:call}]} : {role:'assistant',content:'Done.'}})
  })
  assert.equal(actual.doc.html,'Edited'+html.slice(5))
})

test('a model that ignores repeated-page feedback stops promptly',async()=>{
  let calls=0
  await assert.rejects(runCase({model:'fixture',prompt:'Review',doc:{html:'Draft',css:''}},async()=>{
    calls++
    return Response.json({message:{role:'assistant',tool_calls:[{function:{name:'read_document',arguments:{}}}]}})
  }),/repeated requests for document pages already read/)
  assert.equal(calls,4)
})

test('a compact window keeps the cited passage addressable after an edit changes the quote',()=>{
  const html=readFileSync(new URL('./fixtures/ai-productivity.html',import.meta.url),'utf8')
  const quote='AI that drafts text but cannot query the customer database, file the ticket, or commit the change'
  const messages=[{role:'user',content:'Revise point 4, especially "'+quote+'..." and cite the evidence.'}]
  const css='x'.repeat(75000)
  const before=contextView(messages,{html,css})
  assert.ok(before.source.includes(quote))
  assert.match(before.source,/Heading offsets:/)
  const after=contextView(messages,{html:html.replace(quote,'A connected tool'),css})
  assert.match(after.source,/4\. Workflow, data, and authority/)
  assert.match(after.source,/A connected tool/)
  const roomy=contextView(messages,{html,css},'',65536)
  assert.ok(roomy.source.includes(html))
  assert.ok(!roomy.source.includes(css))
})
