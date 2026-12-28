const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { git, checkPlan, overlaps, startRun, commitTask, combine, merge, runTests, taskPrompt, planPrompt } = require('../src/run');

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

// A committed project with a run whose tasks are done, each having written its own content.
function finished(t, writes) {
  const { root, trees } = repo(t);
  fs.writeFileSync(path.join(root, 'a.txt'), 'original\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'first');
  const agents = ['claude', 'codex'];
  const run = startRun(root, trees, checkPlan(writes.map((w, i) => task(agents[i], `Task ${i + 1}`))));
  run.tasks.forEach((x, i) => {
    fs.writeFileSync(path.join(x.worktree, writes[i]), `${x.title}\n`);
    x.status = 'done';
  });
  return { root, trees, run, head: git(root, 'rev-parse', 'HEAD') };
}

test('your branch moves only when you merge the combined result', t => {
  const { root, trees, run, head } = finished(t, ['one.txt', 'two.txt']);
  const review = combine(root, trees, run);
  assert.deepEqual(review.files, ['one.txt', 'two.txt']);
  assert.equal(git(root, 'rev-parse', 'HEAD'), head);
  merge(root, review);
  assert.equal(git(root, 'rev-parse', 'HEAD'), review.commit);
  assert.ok(fs.existsSync(path.join(root, 'two.txt')));
});

test('a conflict leaves your branch alone, and resolving it in the task lets it combine', t => {
  const { root, trees, run, head } = finished(t, ['a.txt', 'a.txt']);
  const { conflict } = combine(root, trees, run);
  assert.equal(conflict.agent, 'codex');
  assert.deepEqual(conflict.files, ['a.txt']);
  assert.equal(git(root, 'rev-parse', 'HEAD'), head);

  const second = run.tasks[1];
  assert.throws(() => git(second.worktree, 'merge', conflict.branch));
  assert.throws(() => commitTask(run, second), /Conflict markers/);
  fs.writeFileSync(path.join(second.worktree, 'a.txt'), 'both\n');
  commitTask(run, second);
  assert.equal(combine(root, trees, run).files[0], 'a.txt');
  assert.equal(git(root, 'rev-parse', 'HEAD'), head);
});

test('merge refuses when your branch moved or your edits are in the way', t => {
  const { root, trees, run } = finished(t, ['a.txt']);
  const review = combine(root, trees, run);
  fs.writeFileSync(path.join(root, 'a.txt'), 'my unsaved edit\n');
  assert.throws(() => merge(root, review), /Commit or stash/);
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'my unsaved edit\n');
  git(root, 'commit', '-qam', 'mine');
  assert.throws(() => merge(root, review), /moved/);
});

test('tests report failure and can be stopped', async t => {
  const { root } = repo(t);
  assert.equal((await runTests(root, 'true').done).ok, true);
  assert.equal((await runTests(root, 'echo broken; exit 1').done).ok, false);
  const slow = runTests(root, 'sleep 30');
  setTimeout(slow.stop, 200);
  assert.match((await slow.done).output, /Stopped by you/);
});

test('an unfinished task cannot be combined', t => {
  const { root, trees, run } = finished(t, ['one.txt']);
  run.tasks[0].status = 'working';
  assert.throws(() => combine(root, trees, run), /Not done yet/);
});

test('only Antigravity is told its own name for the room server', () => {
  const task = agent => ({ agent, title: 'T', details: 'D', branch: 'b' });
  for (const agent of ['claude', 'codex', 'antigravity']) {
    const told = agent === 'antigravity';
    assert.equal(taskPrompt({ tasks: [] }, task(agent)).includes('deck_deck'), told);
    assert.equal(planPrompt('F', agent).includes('deck_deck'), told);
  }
});
