import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {cases} from '../eval/cases.mjs'
import {runCase} from '../eval/studio.mjs'

test('headless adapter applies tools and feeds updated source back to the model', async () => {
  const task = cases[0]
  let turns = 0
  const actual = await runCase({...task, model:'fixture'}, async (_url, init) => {
    const payload = JSON.parse(init.body)
    assert.equal(payload.model, 'fixture')
    let message
    if (++turns === 1) {
      message = {tool_calls:[{function:{name:'edit_document', arguments:{field:'html', before:'will utilize', after:'will use'}}}]}
    } else {
      assert.match(payload.messages[0].content, /chair will use/)
      assert.equal(payload.messages.at(-1).content, 'Edit applied')
      message = {content:'Updated.'}
    }
    return Response.json({message:{role:'assistant', ...message}})
  })
  assert.deepEqual(actual.doc, task.expected)
  assert.equal(turns, 2)
})

test('runner grades adapters and distinguishes failed checks from run errors', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'writing-eval-'))
  t.after(() => rm(dir, {recursive:true, force:true}))
  const harness = join(dir, 'fixture.mjs')
  const invoke = () => spawnSync(process.execPath, ['eval/run.mjs', '--harness', harness, '--model', 'fixture'], {encoding:'utf8'})
  const fixtures = Object.fromEntries(cases.map(task => [task.prompt, {doc:task.expected, reply:task.reply || ''}]))
  await writeFile(harness, 'export const runCase = ({prompt}) => (' + JSON.stringify(fixtures) + ')[prompt]')
  const success = invoke()
  assert.equal(success.status, 0, success.stderr)
  assert.equal(JSON.parse(success.stdout).passed, cases.length)
  await writeFile(harness, 'export function runCase({doc,prompt}) { if(prompt.includes("chair")) throw Error("offline"); return {doc,reply:"wrong"} }')
  const failure = invoke()
  assert.equal(failure.status, 1)
  assert.deepEqual(JSON.parse(failure.stdout).results.map(r => r.status), ['error','fail','fail','fail'])
})
