// Antigravity takes no per-session server address, so it runs this: stdio on one side, the room on the other.
const { createInterface } = require('readline');
const { DECK_URL, DECK_TOKEN } = process.env;

createInterface({ input: process.stdin }).on('line', async line => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const fail = message => msg.id !== undefined && process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message } }) + '\n');
  // Outside Deck there is no room: answer the handshake with no tools rather than erroring.
  if (!DECK_URL) {
    const result = msg.method === 'initialize' ? { protocolVersion: msg.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'deck', version: '0.1.0' } } : msg.method === 'tools/list' ? { tools: [] } : {};
    return msg.id !== undefined && process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
  }
  try {
    const res = await fetch(DECK_URL, { method: 'POST', headers: { authorization: `Bearer ${DECK_TOKEN}`, 'content-type': 'application/json' }, body: line });
    if (res.status === 200) process.stdout.write((await res.text()) + '\n');
    else if (res.status !== 202) fail(`Deck refused the connection (${res.status}).`);
  } catch { fail('Deck is not running.'); }
});
