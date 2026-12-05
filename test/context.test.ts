import test from 'node:test'
import assert from 'node:assert/strict'
import {contextView,readDocument,readHistory,workingNote,type Message} from '../src/context.ts'
import {runCase} from '../eval/studio.mjs'
import {cases} from '../eval/cases.mjs'

test('the long-session case can retrieve both hidden facts and edit only the target record', async()=>{
  const task=cases.find(c=>c.id==='archived-decision')
  let calls=0
  const actual=await runCase({...task,model:'fixture'},async(_url,init)=>{
    const payload=JSON.parse(init.body)
    assert.ok(Buffer.byteLength(init.body)<payload.options.num_ctx-payload.options.num_predict)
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
