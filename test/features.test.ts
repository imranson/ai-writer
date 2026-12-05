import test from 'node:test'
import type {AddressInfo} from 'node:net'
import assert from 'node:assert/strict'
import {app,chatPayload,schemas,model} from '../src/server.ts'
import {edit,record,preview} from '../src/core.ts'
const doc={html:'First. Last.',css:'p{}'}
test('exact source edits preserve concurrent changes to either field',()=>{
  for(const field of ['css','html'] as const){
    const live={...doc,[field]:doc[field]+' More.'}
    assert.equal(edit(live,doc,{field,before:doc[field],after:'$&'})[field],'$& More.')
  }
})
test('missing and ambiguous passages require a fresh read',()=>{
  for(const html of ['Other','First First'])assert.throws(()=>edit({...doc,html},doc,{field:'html',before:'First',after:'New'}))
  assert.throws(()=>edit(doc,doc,{field:'html',before:'',after:'A'}))
  assert.equal(edit({...doc,html:''},{...doc,html:''},{field:'html',before:'',after:'A'}).html,'A')
})
test('revision snapshots can restore both source fields',()=>{
  const input={...doc}, revisions=record([],input,'Before edit')
  input.css='changed';assert.deepEqual(revisions[0].doc,doc)
})
test('print and preview serialize HTML and inline styles into a restricted document',()=>{
  const page=preview(doc);assert.ok(page.includes('<style>'+doc.css+'</style>'+doc.html));assert.match(page,/default-src 'none'/)
})
test('agent receives time, source, configured model and four tools',()=>{
  const payload=chatPayload([],doc,new Date(0))
  assert.match((payload.messages[0] as {content:string}).content,/1970-01-01T00:00:00.000Z/)
  assert.ok((payload.messages[0] as {content:string}).content.includes(doc.html))
  assert.equal(payload.model,process.env.OLLAMA_MODEL||'deepseek-v4.1-flash:1017-cloud')
  assert.deepEqual(schemas.map(s=>s.function.name),['read_document','edit_document','web_search','web_fetch'])
})
test('HTTP shell, fingerprinted module graph and Ollama integration',async t=>{
  const calls:any[]=[]
  const server=app(async(url,init)=>{calls.push({url,init});return Response.json({ok:true})},'test-key')
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const root='http://127.0.0.1:'+(server.address() as AddressInfo).port
  const r=await fetch(root),html=await r.text()
  assert.equal(r.headers.get('cache-control'),'no-store')
  const assets=[...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map(m=>m[1])
  assert.equal(assets.length,2)
  for(const path of assets){
    const asset=await fetch(root+path);assert.match(asset.headers.get('cache-control')!,/immutable/)
    if(path.endsWith('.js')){const core=(await asset.text()).match(/from '(\/assets\/[^']+)'/)![1];assert.equal((await fetch(root+core)).status,200)}
  }
  assert.equal((await fetch(root+'/health')).status,200)
  for(const [name,data] of [['chat',{doc,messages:[]}],['web_search',{query:'writing'}],['web_fetch',{url:'https://example.org'}]] as const){
    const r=await fetch(root+'/api/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    assert.deepEqual(await r.json(),{ok:true});const call=calls.at(-1)
    assert.equal(call.url,'https://ollama.com/api/'+name);assert.equal(call.init.headers.Authorization,'Bearer test-key')
    const body=JSON.parse(call.init.body)
    if(name==='chat'){assert.equal(body.model,model);assert.match(body.messages[0].content,/Current UTC time/)}else assert.deepEqual(body,data)
  }
})
