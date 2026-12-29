import ts from 'typescript';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const compile = async p => ts.transpileModule(await readFile(p, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const url = s => 'data:text/javascript;base64,' + Buffer.from(s).toString('base64');
const streamUrl = url(await compile('src/api/stream.ts'));
const { readStream } = await import(streamUrl);
const client = await import(url((await compile('src/api/client.ts')).replace(/["']\.\/stream["']/, JSON.stringify(streamUrl))));
const nativeFetch = globalThis.fetch;
globalThis.fetch = (p, o) => nativeFetch(new URL(p, 'http://127.0.0.1:8010'), o);
const results = [];
async function check(name, fn) { await fn(); results.push({ name, result: 'passed' }); console.log('PASS', name); }
await check('health/users through shared client', async () => {
  const health = await client.api.get('/health');
  assert.equal(health.llm_mode, 'fake');
  assert.equal(health.demo_today, '2026-10-20');
  const { users } = await client.api.get('/users');
  assert.ok(users.length >= 4);
  for (const user of users) {
    client.setIdentity(user.id);
    const r = await client.api.get('/trips?scope=' + (user.role === 'admin' ? 'all' : 'mine'));
    assert.ok(Array.isArray(r.trips));
  }
});
await check('permission error retains status/code/trace', async () => {
  const { users } = await client.api.get('/users');
  client.setIdentity(users.find(u => u.role === 'employee').id);
  await assert.rejects(client.api.get('/trips?scope=all'), e => e.status === 403 && !!e.code && !!e.traceId);
});
await check('UTF8/CRLF one byte chunks, heartbeat, duplicate event', async () => {
  const bytes = new TextEncoder().encode(': heartbeat\r\n\r\ndata: {"type":"token","event_id":"1","text":"上海"}\r\n\r\ndata: {"type":"token","event_id":"1","text":"上海"}\r\n\r\ndata: {"type":"done","event_id":"2"}\r\n\r\n');
  const events = [];
  await readStream(new ReadableStream({ start(c) { for (const byte of bytes) c.enqueue(Uint8Array.of(byte)); c.close(); } }), e => events.push(e));
  assert.equal(events.length, 2); assert.equal(events[0].text, '上海');
});
await check('unterminated stream is not success', async () => {
  await assert.rejects(readStream(new ReadableStream({ start(c) { c.close(); } }), () => {}), /中断/);
});
await check('real create/patch/submit/readback, preserve AUTO_APPROVED', async () => {
  const { trip } = await client.api.post('/trips', {});
  const updated = await client.api.patch(`/trips/${trip.id}/slots`, { expected_revision: trip.revision, slots: { origin: '北京', destination: '上海', start_date: '2026-10-25', end_date: '2026-10-26', purpose: '客户拜访', declared_budget_fen: 250000 } });
  const terminal = await client.api.stream(`/trips/${trip.id}/submit`, { expected_revision: updated.revision }, client.key(), () => {});
  assert.equal(terminal.type, 'done');
  const stored = await client.api.get(`/trips/${trip.id}`);
  assert.equal(stored.status, 'AUTO_APPROVED');
  assert.equal(stored.delivery.itinerary_url, null);
});
await mkdir('../artifacts/integration/foundation', { recursive: true });
await writeFile('../artifacts/integration/foundation/results.json', JSON.stringify({ date: '2026-12-15', layer: 'client + real HTTP; not UI acceptance', results }, null, 2));
