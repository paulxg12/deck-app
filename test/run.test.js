const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { git, checkPlan, overlaps, startRun, commitTask } = require('../src/run');

const task = (agent, title = 'T') => ({ agent, title, details: 'do it', files: ['a.txt'] });

function repo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck run '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'my project');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 't@example.com');
  git(root, 'config', 'user.name', 'T');
  return { root, trees: path.join(dir, 'trees') };
}

test('a plan is one to three tasks for different agents', () => {
  assert.equal(checkPlan([task('claude'), task('codex')]).length, 2);
  for (const bad of [[], [task('claude'), task('claude')], [task('gemini')], [{ ...task('claude'), title: '' }]])
    assert.throws(() => checkPlan(bad));
  assert.deepEqual(overlaps([task('claude'), task('codex')]), ['a.txt']);
});

test('two tasks edit the same file at once without touching your branch', t => {
  const { root, trees } = repo(t);
  fs.writeFileSync(path.join(root, 'a.txt'), 'original\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'first');
  const head = git(root, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(root, 'a.txt'), 'my unsaved edit\n');

  const run = startRun(root, trees, checkPlan([task('claude', 'One'), task('codex', 'Two')]));
  for (const x of run.tasks) fs.writeFileSync(path.join(x.worktree, 'a.txt'), `${x.title}\n`);
  for (const x of run.tasks) assert.deepEqual(commitTask(run, x), ['a.txt']);

  assert.equal(git(root, 'rev-parse', 'HEAD'), head);
  assert.equal(git(root, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'my unsaved edit\n');
  assert.equal(git(root, 'show', `${run.tasks[1].branch}:a.txt`), 'Two');
});

test('a project with no commit is refused', t => {
  const { root, trees } = repo(t);
  assert.throws(() => startRun(root, trees, checkPlan([task('claude')])), /first commit/);
});
