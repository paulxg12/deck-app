// A run: the approved tasks, each on its own branch in its own folder. Nothing here touches your branch.
const { execFileSync } = require('child_process');
const path = require('path');

const AGENT_IDS = ['claude', 'codex', 'antigravity'];
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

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
  git(task.worktree, 'add', '-A');
  if (git(task.worktree, 'status', '--porcelain')) {
    let identity = [];
    try { git(task.worktree, 'config', 'user.email'); } catch { identity = ['-c', 'user.name=Deck', '-c', 'user.email=deck@localhost']; }
    git(task.worktree, ...identity, 'commit', '-m', task.title);
  }
  return git(task.worktree, 'diff', '--name-only', run.base, 'HEAD').split('\n').filter(Boolean);
}

function taskPrompt(run, task) {
  const others = run.tasks.filter(t => t !== task).map(t => `${t.agent}: ${t.title}`).join('; ');
  return `Deck task: ${task.title}

${task.details}

You are in your own copy of the project, on branch ${task.branch}. Edit files only here.${others ? ` Others are working on: ${others}.` : ''}
Call read_room first. Post choices others depend on with post_decision. When finished, call update_task with status "done" and a short summary; Deck then commits your work to this branch. If you cannot continue, use status "blocked". Do not merge or push.`;
}

const planPrompt = feature => `Plan this with Deck, without editing any files.
Feature: ${feature}

Read the project, then call propose_plan with one to three independent tasks that can run at the same time without editing the same files, each for a different agent (claude, codex, antigravity). Use one task if the work does not split cleanly.`;

module.exports = { git, checkPlan, overlaps, startRun, commitTask, taskPrompt, planPrompt };
