const test = require('node:test');
const assert = require('node:assert');
const { shell, agentCommand, promptText, askCommand, answerIn, run, MARK } = require('../src/platform');

const IDS = ['claude', 'codex', 'antigravity'];

test('macOS and Linux use your login shell, with a fallback each has', () => {
  assert.equal(shell('x', 'linux', { SHELL: '/usr/bin/fish' }).file, '/usr/bin/fish');
  assert.equal(shell('x', 'linux', {}).file, '/bin/bash');
  assert.equal(shell('x', 'darwin', {}).file, '/bin/zsh');
  assert.deepEqual(shell('x', 'linux', {}).args, ['-l', '-i', '-c', 'x']);
});

test('Windows uses PowerShell and its way of reading variables', () => {
  assert.equal(shell('x', 'win32', { SHELL: '/bin/bash' }).file, 'powershell.exe');
  for (const id of IDS) {
    const command = agentCommand(id, true, 'win32');
    assert.match(command, /"\$env:DECK_TASK"/);
    assert.match(command, /exit 127/);
    assert.doesNotMatch(command, /"\$DECK/);
  }
});

test('the task is only passed when there is one, and no token is on the command line', () => {
  for (const platform of ['darwin', 'linux', 'win32']) for (const id of IDS) {
    assert.ok(!agentCommand(id, false, platform).includes('DECK_TASK'));
    assert.ok(agentCommand(id, true, platform).includes('DECK_TASK'));
    assert.doesNotMatch(agentCommand(id, true, platform), /\$(env:)?DECK_TOKEN/);
  }
});

test('explaining turns off tools or limits the agent to reading', () => {
  for (const platform of ['darwin', 'win32']) {
    assert.match(askCommand('claude', platform), /--tools= /);
    assert.match(askCommand('codex', platform), /--sandbox read-only/);
    assert.match(askCommand('antigravity', platform), /--sandbox --mode plan/);
  }
});

test('only text after the mark is the answer', () => {
  assert.equal(answerIn(`Welcome back!\n${MARK}\nIt adds two numbers.\n`), 'It adds two numbers.');
  assert.equal(answerIn('Welcome back!'), '');
  assert.equal(promptText('say "done"', 'win32'), "say 'done'");
  assert.equal(promptText('say "done"', 'linux'), 'say "done"');
});

test('a command gets its input and reports its exit code', async () => {
  const command = process.platform === 'win32' ? '$input; exit 3' : 'cat; exit 3';
  const { code, output } = await run(command, { input: 'hello', timeout: 20000 }).done;
  assert.equal(code, 3);
  assert.match(output, /hello/);
});
