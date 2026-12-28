// A run: the approved tasks, each on its own branch in its own folder. Nothing here touches your branch.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const AGENT_IDS = ['claude', 'codex', 'antigravity'];
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).toString().trim();
const lines = text => text.split('\n').filter(Boolean);
const succeeds = (cwd, ...args) => { try { git(cwd, ...args); return true; } catch { return false; } };
const identity = cwd => succeeds(cwd, 'config', 'user.email') ? [] : ['-c', 'user.name=Deck', '-c', 'user.email=deck@localhost'];

// shortcut: one independent task per agent. Add dependencies between tasks when a real feature needs them.
function checkPlan(tasks) {
  if (!Array.isArray(tasks) || tasks.length < 1 || tasks.length > 3) throw new Error('A plan has one to three tasks.');
  const clean = tasks.map((t, i) => {
    const title = String(t?.title ?? '').trim(), details = String(t?.details ?? '').trim();
    if (!AGENT_IDS.includes(t?.agent)) throw new Error(`Task ${i + 1}: the agent must be claude, codex or antigravity.`);
    if (!title || title.length > 100) throw new Error(`Task ${i + 1}: give it a title under 100 characters.`);
    if (!details || details.length > 2000) throw new Error(`Task ${i + 1}: describe it in under 2000 characters.`);
    const files = Array.isArray(t.files) ? t.files.slice(0, 20).map(f => String(f).slice(0, 200)) : [];
    return { agent: t.agent, title, details, files };
  });
  if (new Set(clean.map(t => t.agent)).size !== clean.length) throw new Error('Give each task to a different agent.');
  return clean;
}

// Files that more than one task expects to edit.
const overlaps = tasks => [...new Set(tasks.flatMap(t => t.files).filter((f, i, all) => all.indexOf(f) !== i))];

function startRun(root, dir, tasks) {
  let base;
  try { base = git(root, 'rev-parse', 'HEAD'); } catch { throw new Error('Make a first commit in this project, then approve the plan.'); }
  const id = Date.now().toString(36);
  return {
    id, base,
    tasks: tasks.map((task, i) => {
      const branch = `deck/${id}-${i + 1}`, worktree = path.join(dir, `${id}-${i + 1}`);
      git(root, 'worktree', 'add', '-b', branch, worktree, base);
      return { ...task, branch, worktree, status: 'working', summary: '', changed: [] };
    })
  };
}

// Saves a task's work on its own branch and returns what changed since the run began.
function commitTask(run, task) {
  if (git(task.worktree, 'rev-parse', '--abbrev-ref', 'HEAD') !== task.branch) throw new Error(`Switch this folder back to ${task.branch} first.`);
  git(task.worktree, 'add', '-A');
  // A half-resolved merge must never be saved.
  try { git(task.worktree, 'diff', '--cached', '--check'); } catch (e) {
    const marked = lines(String(e.stdout)).filter(l => l.includes('leftover conflict marker')).map(l => l.split(':')[0]);
    if (marked.length) throw new Error(`Conflict markers are still in ${[...new Set(marked)].join(', ')}.`);
  }
  if (git(task.worktree, 'status', '--porcelain') || succeeds(task.worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD'))
    git(task.worktree, ...identity(task.worktree), 'commit', '-m', task.title);
  return lines(git(task.worktree, 'diff', '--name-only', run.base, 'HEAD'));
}

function removeCombined(root, dir, run) {
  const worktree = path.join(dir, `${run.id}-run`);
  if (fs.existsSync(worktree)) git(root, 'worktree', 'remove', '--force', worktree);
  git(root, 'worktree', 'prune');
}

// Merges every task into a separate run branch that starts at your current commit. Your branch is only read.
function combine(root, dir, run) {
  const waiting = run.tasks.filter(t => t.status !== 'done');
  if (waiting.length) throw new Error(`Not done yet: ${waiting.map(t => t.title).join(', ')}.`);
  const target = git(root, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (target === 'HEAD') throw new Error('Check out a branch in your project, then combine.');
  for (const task of run.tasks) task.changed = commitTask(run, task);
  const head = git(root, 'rev-parse', 'HEAD'), branch = `deck/${run.id}-run`, worktree = path.join(dir, `${run.id}-run`);
  removeCombined(root, dir, run);
  git(root, 'worktree', 'add', '-B', branch, worktree, head);
  for (const task of run.tasks) {
    try { git(worktree, ...identity(worktree), 'merge', '--no-ff', '--no-edit', task.branch); } catch (e) {
      const files = lines(git(worktree, 'diff', '--name-only', '--diff-filter=U'));
      if (!files.length) throw e;
      git(worktree, 'merge', '--abort');
      return { conflict: { agent: task.agent, title: task.title, branch, files } };
    }
  }
  return {
    target, head, worktree, commit: git(worktree, 'rev-parse', 'HEAD'),
    files: lines(git(worktree, 'diff', '--name-only', head, 'HEAD')),
    diff: git(worktree, 'diff', '--no-color', '--no-ext-diff', head, 'HEAD').slice(0, 200000)
  };
}

// Your branch moves only here, only to the exact commit you reviewed.
function merge(root, review) {
  if (git(root, 'rev-parse', '--abbrev-ref', 'HEAD') !== review.target || git(root, 'rev-parse', 'HEAD') !== review.head)
    throw new Error('Your branch moved since this was combined. Combine again.');
  try { git(root, 'merge', '--ff-only', '--no-autostash', review.commit); }
  catch { throw new Error('You have uncommitted changes in files this would overwrite. Commit or stash them, then merge again.'); }
}

// Runs your test command in the combined copy. stop() ends everything it started.
function runTests(cwd, command, timeout = 600000) {
  let output = '', stopped = '';
  const child = spawn(process.env.SHELL || '/bin/zsh', ['-l', '-i', '-c', command], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const keep = data => { output = (output + data).slice(-20000); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  const kill = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} };
  const stop = (why = 'Stopped by you.') => { stopped = why; kill(); };
  const timer = setTimeout(() => stop('Stopped after 10 minutes.'), timeout);
  const done = new Promise(resolve => {
    child.on('exit', kill);
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, output: e.message }); });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ ok: code === 0 && !stopped, output: [output.trim(), stopped || `Exit code ${code}`].filter(Boolean).join('\n') });
    });
  });
  return { stop, done };
}

// Antigravity names a plugin's server plugin_server. Its config only says "deck", so it guesses wrong.
const roomNote = agent => agent === 'antigravity' ? ' These Deck tools are on the MCP server named deck_deck.' : '';

function taskPrompt(run, task) {
  const others = run.tasks.filter(t => t !== task).map(t => `${t.agent}: ${t.title}`).join('; ');
  return `Deck task: ${task.title}

${task.details}

You are in your own copy of the project, on branch ${task.branch}. Edit files only here.${others ? ` Others are working on: ${others}.` : ''}
Call read_room first. Post choices others depend on with post_decision. When finished, call update_task with status "done" and a short summary; Deck then commits your work to this branch. If you cannot continue, use status "blocked". Do not merge or push.${roomNote(task.agent)}`;
}

const planPrompt = (feature, agent) => `Plan this with Deck, without editing any files.
Feature: ${feature}

Read the project, then call propose_plan with one to three independent tasks that can run at the same time without editing the same files, each for a different agent (claude, codex, antigravity). Use one task if the work does not split cleanly.${roomNote(agent)}`;

module.exports = { git, checkPlan, overlaps, startRun, commitTask, combine, merge, removeCombined, runTests, taskPrompt, planPrompt };
