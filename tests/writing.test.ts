import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/server/app.ts';
import { formats, type WritingBrief } from '../src/shared/writing.ts';
import { GenerationError, type Message, type WritingProvider } from '../src/server/provider.ts';

const sample: WritingBrief = { format:'general', brief:'Write an update for the editorial team.', notes:'Deadline is Friday', tone:'Professional', length:'Short' };
const config = { defaultModel:'test-model', models:['test-model'], password:'', configured:true };
const post = (app:ReturnType<typeof createApp>, body:object, password = '') => app.request('/api/draft', {
  method:'POST', headers:{'Content-Type':'application/json','X-Workspace-Password':password}, body:JSON.stringify({ model:'test-model', ...body })
});

test('every registered format reaches the same provider with its guidance and source notes', async () => {
  let lastMessages: Message[] = [];
  const provider: WritingProvider = { async generate(model, messages) {
    assert.equal(model, 'test-model');
    lastMessages = messages; return '# Draft';
  }};
  const app = createApp(provider, config);
  for (const format of formats) {
    const response = await post(app, {...sample,format:format.id});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(), {draft:'# Draft'});
    assert.ok(lastMessages[0].content.includes(format.guidance));
    assert.equal(JSON.parse(lastMessages[1].content).referenceNotes, sample.notes);
  }
});

test('invalid and unauthorised requests never reach the provider', async () => {
  let calls = 0;
  const app = createApp({async generate() { calls++; return 'draft'; }}, {...config,password:'workspace-password'});
  assert.equal((await post(app,sample)).status,401);
  for (const invalid of [{brief:'  '},{model:'unknown'},{format:'missing'},{notes:'x'.repeat(30001)}]) {
    assert.equal((await post(app,{...sample,...invalid},'workspace-password')).status,400);
  }
  assert.equal(calls,0);
  assert.equal((await (await app.request('/api/settings')).text()).includes('workspace-password'),false);
});

test('a failed generation leaves capacity for a retry', async () => {
  let attempts = 0;
  const app = createApp({ async generate() {
    if (++attempts <= 5) throw new GenerationError('Usage limit',429);
    return 'Recovered draft';
  }}, config);
  for (let i=0;i<5;i++) assert.equal((await post(app,sample)).status,429);
  assert.deepEqual(await (await post(app,sample)).json(),{draft:'Recovered draft'});
});
