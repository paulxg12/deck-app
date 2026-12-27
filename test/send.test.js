const test = require('node:test');
const assert = require('node:assert');
const { isAsking, paste, echoed } = require('../src/send');

test('holds back while an agent is asking the user something', () => {
  for (const s of ['Do you trust the files in this folder?\n❯ 1. Yes, proceed', '❯ 1. Yes, proceed', '› 1. Approve', 'Overwrite? (y/n)', 'Allow command `rm -rf build`?\n› 1. Yes', 'Press Enter to continue'])
    assert.equal(isAsking(s), true, s);
});

test('sends at a normal prompt', () => {
  for (const s of ['> ', '❯ Try "fix the login bug"', 'Edited 3 files. 14 tests passed.'])
    assert.equal(isAsking(s), false, s);
});

test('a message cannot break out of its paste', () => {
  assert.equal(paste('a\x1b[201~\rb'), '\x1b[200~a[201~\rb\x1b[201~');
});

test('holds back at the real first-run prompts', () => {
  assert.equal(isAsking('Trust this folder?\n❯ No, exit\n  Yes, I trust this folder\nenter to confirm · esc to cancel'), true);
  assert.equal(isAsking('Update available!\n› 1. Update now\n  2. Skip\nPress enter to continue'), true);
});

test('presses Enter only when the message shows up on screen', () => {
  assert.equal(echoed('> ', '> add sign in', 'add sign in'), true);
  assert.equal(echoed('> ', '│ > add sign-in to the booking │\n│ page │', 'add sign-in to the booking page'), true);
  assert.equal(echoed('> ', '> [Pasted text #1 +3 lines]', 'one\ntwo\nthree'), true);
  assert.equal(echoed('Proceed?\n❯ No\n  Yes', 'Proceed?\n❯ No\n  Yes', 'yes'), false);
  assert.equal(echoed('earlier: add sign in', 'earlier: add sign in', 'add sign in'), false);
});

test('real first-run prompts are recognised, ordinary replies are not', () => {
  for (const prompt of [
    ' Trust this folder?\n ❯ No, exit\n   Yes, I trust this folder\n enter to confirm · esc to cancel',
    '› 1. Update now\n  2. Skip\n  Press enter to continue',
    'Do you trust the contents of this project?\n> Yes, I trust this folder\n  No, exit\n  ↑/↓ Navigate · enter Confirm',
    ' Do you want to proceed?\n ❯ 1. Yes\n   2. No'
  ]) assert.equal(isAsking(prompt), true, prompt);
  for (const reply of [
    '● Hi. The repo is clean. What do you want to work on?\n❯ ',
    '● Do you want me to add tests? I can allow this case too?\n❯ '
  ]) assert.equal(isAsking(reply), false, reply);
});
