const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { createRoom } = require('../src/room');

async function setup(t, options) {
  const room = createRoom(options);
  const connected = [];
  const { server, url } = await room.serve(a => connected.push(a));
  t.after(() => server.close());
  const rpc = async (token, method, params, headers = {}) => {
    const res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    return { status: res.status, body: res.status === 200 ? await res.json() : null };
  };
  const call = async (token, name, args) => (await rpc(token, 'tools/call', { name, arguments: args })).body.result;
  return { room, url, rpc, call, connected };
}

test('a decision posted by one agent is read by another', async t => {
  const { room, call } = await setup(t);
  const claude = room.tokenFor('claude'), codex = room.tokenFor('codex');
  await call(claude, 'post_decision', { text: 'Wrong passwords return 401', by: 'codex' });
  assert.match((await call(codex, 'read_room')).content[0].text, /#1 claude decision: Wrong passwords return 401/);
});

test('questions get answers, and only real questions', async t => {
  const { room, call } = await setup(t);
  const token = room.tokenFor('codex');
  await call(token, 'ask', { question: 'Which database?', to: 'user' });
  room.answer('user', 1, 'SQLite');
  assert.match((await call(token, 'read_room')).content[0].text, /user answer to #1: SQLite/);
  assert.equal((await call(token, 'answer', { id: 9, text: 'x' })).isError, true);
  assert.equal((await call(token, 'post_decision', { text: 'x'.repeat(2000) })).isError, true);
});

test('only holders of a current token get in, and web pages never', async t => {
  const { room, rpc, connected } = await setup(t);
  const old = room.tokenFor('claude');
  const current = room.tokenFor('claude');
  assert.equal((await rpc('nonsense', 'tools/list')).status, 401);
  assert.equal((await rpc(old, 'tools/list')).status, 401);
  assert.equal((await rpc(current, 'tools/list', undefined, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await rpc(current, 'tools/list')).body.result.tools.length, 6);
  assert.deepEqual(connected, ['claude']);
});

test('the room survives a restart', async t => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'room-')), 'r.json');
  createRoom({ file }).add('user', 'note', 'Keep it small');
  assert.equal(createRoom({ file }).entries()[0].text, 'Keep it small');
});

test('the stdio bridge reaches the room', async t => {
  const { room, url, connected } = await setup(t);
  const child = spawn(process.execPath, [path.join(__dirname, '../src/bridge.js')], { env: { ...process.env, DECK_URL: url, DECK_TOKEN: room.tokenFor('antigravity') } });
  t.after(() => child.kill());
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list' }) + '\n');
  const out = JSON.parse(String(await new Promise(r => child.stdout.once('data', r))));
  assert.equal(out.id, 7);
  assert.deepEqual(connected, ['antigravity']);
});
