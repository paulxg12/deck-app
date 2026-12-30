const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const { execFileSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const { createRoom } = require('./room');
const runs = require('./run');
const { shell, agentCommand, promptText } = require('./platform');
const { checkRequest, explain } = require('./explain');
const pty = require('node-pty');

// The window can only ask for these. It never supplies a command or a folder.
const NAMES = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };

let win = null;
let project = null;
let room = null;
let roomServer = null;
let run = null;
let lead = null; // { agent, status } while you are waiting for a plan
let files = null; // where this project's room, run and task folders live
const ptys = new Map();
let review = null; // the combined result you are looking at
let tests = null; // your test command, while it runs
let explaining = null; // the explanation being written

const send = (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };

// Antigravity only reads servers from files, so the project gets a small plugin, kept out of Git.
function addAntigravityPlugin(root) {
  const dir = path.join(root, '.agents', 'plugins', 'deck');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ name: 'deck' }));
  const server = { command: process.execPath, args: [path.join(__dirname, 'bridge.js')], env: { ELECTRON_RUN_AS_NODE: '1' } };
  fs.writeFileSync(path.join(dir, 'mcp_config.json'), JSON.stringify({ mcpServers: { deck: server } }, null, 2));
  const exclude = path.resolve(root, runs.git(root, 'rev-parse', '--git-path', 'info/exclude'));
  const line = '.agents/plugins/deck/';
  const old = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  if (!old.split('\n').includes(line)) {
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    fs.writeFileSync(exclude, `${old}${old && !old.endsWith('\n') ? '\n' : ''}${line}\n`);
  }
}

const taskOf = id => run?.tasks.find(t => t.agent === id && fs.existsSync(t.worktree));
// The combined copy no longer matches the tasks.
function dropReview() {
  tests?.stop();
  if (!review) return;
  review = null;
  send('review:stale');
}
const saveRun = () => { fs.writeFileSync(files.run, JSON.stringify(run)); send('run:changed', run); };

function onPlan(agent, tasks) {
  if (agent !== lead?.agent) throw new Error('Only the lead the user asked to plan can propose a plan.');
  const plan = runs.checkPlan(tasks);
  send('plan:proposed', {
    tasks: plan,
    overlaps: runs.overlaps(plan),
    dirty: Boolean(lead.status),
    leadChanged: runs.git(project, 'status', '--porcelain') !== lead.status
  });
  return 'Sent to the user to approve. Stop here and wait.';
}

function onUpdate(agent, status, summary) {
  const task = taskOf(agent);
  if (!task) throw new Error('You have no task in this run.');
  if (status !== 'done' && status !== 'blocked') throw new Error('Status is done or blocked.');
  if (status === 'done') task.changed = runs.commitTask(run, task);
  task.status = status;
  task.summary = String(summary ?? '').trim().slice(0, 500);
  dropReview();
  saveRun();
  const changed = status === 'done' ? ` Changed: ${task.changed.join(', ') || 'nothing'}.` : '';
  room.add(agent, 'update', `${task.title}: ${status}. ${task.summary.replace(/\.?$/, '.')}${changed}`.slice(0, 1000));
  return 'Recorded.';
}

async function openProject(dir) {
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    const root = git('rev-parse', '--show-toplevel');
    let branch = 'no commits yet';
    try { branch = git('rev-parse', '--abbrev-ref', 'HEAD'); } catch {}
    stopAll();
    dropReview();
    project = root;
    const rooms = path.join(app.getPath('userData'), 'rooms');
    fs.mkdirSync(rooms, { recursive: true });
    const key = crypto.createHash('sha256').update(root).digest('hex').slice(0, 16);
    const file = path.join(rooms, `${key}.json`);
    files = { mcp: path.join(rooms, `${key}.mcp.json`), run: path.join(rooms, `${key}.run.json`), test: path.join(rooms, `${key}.test.txt`), trees: path.join(app.getPath('userData'), 'worktrees', key) };
    lead = null;
    try { run = JSON.parse(fs.readFileSync(files.run, 'utf8')); } catch { run = null; }
    roomServer?.server.close();
    room = createRoom({ file, onChange: entries => send('room:entries', entries), onPlan, onUpdate });
    roomServer = await room.serve(id => send('agent:connected', id));
    // Holds the room's address. Claude Code fills in the token from its environment.
    fs.writeFileSync(files.mcp, JSON.stringify({ mcpServers: { deck: { type: 'http', url: roomServer.url, headers: { Authorization: 'Bearer ${DECK_TOKEN}' } } } }));
    addAntigravityPlugin(root);
    send('room:entries', room.entries());
    send('run:changed', run);
    return { name: path.basename(root), path: root, branch };
  } catch (e) {
    console.error(e.message);
    return { error: `${path.basename(dir)} is not a Git repository. Run "git init" in it, then open it again.` };
  }
}

function stop(id) {
  const term = ptys.get(id);
  ptys.delete(id);
  if (term) try { term.kill(); } catch {}
}
const stopAll = () => [...ptys.keys()].forEach(stop);

// Running sessions cannot be brought back, so ending them is always your choice.
async function mayEndSessions(message, button) {
  if (!ptys.size) return true;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: [button, 'Cancel'], defaultId: 1, cancelId: 1,
    message, detail: 'Your agents are still running. Their sessions will end. Branches and files stay.'
  });
  return response === 0;
}

ipcMain.handle('project:pick', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (res.canceled || !await mayEndSessions('Open the other project?', 'Open project')) return null;
  return openProject(res.filePaths[0]);
});

// `deck /path/to/repo` opens that project directly.
ipcMain.handle('project:initial', () => {
  const dir = process.argv.slice(app.isPackaged ? 1 : 2).find(a => path.isAbsolute(a));
  return dir ? openProject(dir) : null;
});

ipcMain.handle('agent:start', (_, id, cols, rows, withTask) => {
  if (!project || !Object.hasOwn(NAMES, id)) return false;
  stop(id);
  const task = taskOf(id);
  // The task goes in as the agent's opening prompt, so nothing is typed into a first-run question.
  const prompt = task && withTask ? runs.taskPrompt(run, task) : '';
  if (task) addAntigravityPlugin(task.worktree);
  const { file, args } = shell(agentCommand(id, Boolean(prompt)));
  const term = pty.spawn(file, args, {
    name: 'xterm-256color', cols: cols || 80, rows: rows || 24, cwd: task?.worktree ?? project,
    env: {
      // Apps opened from Finder have no locale, which garbles the agents' box drawing.
      LANG: 'en_US.UTF-8', ...process.env, COLORTERM: 'truecolor', DECK_TASK: promptText(prompt), DECK_URL: roomServer.url, DECK_TOKEN: room.tokenFor(id),
      DECK_CLAUDE_MCP: files.mcp
    }
  });
  ptys.set(id, term);
  // A replaced terminal must not write into, or end, its successor.
  term.onData(data => { if (ptys.get(id) === term) send('agent:data', { id, data }); });
  term.onExit(({ exitCode }) => {
    if (ptys.get(id) !== term) return;
    ptys.delete(id);
    send('agent:exit', { id, exitCode });
  });
  return true;
});

// Each handler returns { error } with a sentence you can act on.
const safely = fn => (_, ...args) => {
  if (!project) return { error: 'Open a project first.' };
  try { return fn(...args) ?? {}; } catch (e) { return { error: e.message.split('\n')[0] }; }
};
ipcMain.handle('plan:request', safely((agent, feature) => {
  if (run) throw new Error('End the current run before planning another.');
  if (!Object.hasOwn(NAMES, agent)) throw new Error('Choose a lead.');
  lead = { agent, status: runs.git(project, 'status', '--porcelain') };
  return { prompt: runs.planPrompt(String(feature).slice(0, 2000), agent) };
}));
ipcMain.handle('plan:approve', safely(tasks => {
  if (!lead) throw new Error('There is no plan waiting.');
  run = runs.startRun(project, files.trees, runs.checkPlan(tasks));
  lead = null;
  saveRun();
  room.add('user', 'note', `Plan approved. ${run.tasks.map(t => `${NAMES[t.agent]}: ${t.title}`).join('; ')}`.slice(0, 1000));
  return { run };
}));
ipcMain.handle('task:done', safely(agent => { onUpdate(agent, 'done', 'Marked done by you.'); }));
// Ending a run keeps every branch and folder.
ipcMain.handle('run:end', safely(() => {
  const ids = run?.tasks.map(t => t.agent) ?? [];
  dropReview();
  if (run) runs.removeCombined(project, files.trees, run);
  ids.forEach(stop);
  forgetRun();
  return { ids };
}));
function forgetRun() {
  run = null;
  fs.rmSync(files.run, { force: true });
  send('run:changed', null);
}

const savedCommand = () => { try { return fs.readFileSync(files.test, 'utf8'); } catch { return ''; } };
ipcMain.handle('run:combine', safely(() => {
  if (!run) throw new Error('There is no run to combine.');
  tests?.stop();
  review = null;
  const result = runs.combine(project, files.trees, run);
  saveRun();
  if (result.conflict) return result;
  review = result;
  return { review: { target: result.target, files: result.files, diff: result.diff, command: savedCommand() } };
}));
// The agent goes back to work to resolve a conflict.
ipcMain.handle('task:reopen', safely(agent => {
  const task = taskOf(agent);
  if (!task) throw new Error('You have no task in this run.');
  task.status = 'working';
  saveRun();
}));
ipcMain.handle('run:test', async (_, text) => {
  const command = String(text ?? '').trim();
  if (!review) return { error: 'Combine the tasks first.' };
  if (tests) return { error: 'Tests are already running.' };
  if (!command || command.length > 500) return { error: 'Enter a test command under 500 characters.' };
  // A command you have not approved before is shown to you by the system, not only by the window.
  if (command !== savedCommand()) {
    const { response } = await dialog.showMessageBox(win, { type: 'question', buttons: ['Run', 'Cancel'], defaultId: 1, cancelId: 1, message: 'Run this test command on your computer?', detail: command });
    if (response !== 0 || !review) return { cancelled: true };
    fs.writeFileSync(files.test, command);
  }
  const tested = review;
  const running = tests = runs.runTests(tested.worktree, command);
  const result = await running.done;
  if (tests === running) tests = null;
  if (review !== tested) return { error: 'The tasks changed while testing. Combine again.' };
  tested.passed = result.ok;
  return result;
});
ipcMain.handle('run:stopTests', () => { tests?.stop(); });
ipcMain.handle('run:merge', safely(untested => {
  if (!review || !run) throw new Error('Combine the tasks first.');
  if (tests) throw new Error('Wait for the tests to finish.');
  if (review.passed === false) throw new Error('The tests failed, so nothing was merged.');
  if (!review.passed && untested !== true) throw new Error('Run the tests first.');
  const { target } = review;
  runs.merge(project, review);
  const ids = run.tasks.map(t => t.agent);
  ids.forEach(stop);
  room.add('user', 'note', `Merged into ${target}: ${run.tasks.map(t => t.title).join('; ')}`.slice(0, 1000));
  review = null;
  runs.removeCombined(project, files.trees, run);
  // Its commits are on your branch now.
  try { runs.git(project, 'branch', '-d', `deck/${run.id}-run`); } catch {}
  forgetRun();
  return { ids, target };
}));

// Notes and answers typed in the room panel are yours.
ipcMain.handle('room:post', (_, text, re) => {
  if (!room) return 'Open a project first.';
  try {
    if (re) room.answer('user', Number(re), text); else room.add('user', 'note', text);
  } catch (e) { return e.message; }
});

// Explanations run apart from your sessions, in an empty folder.
ipcMain.handle('explain:ask', async (_, asked) => {
  let request;
  try { request = checkRequest(asked); } catch (e) { return { error: e.message }; }
  explaining?.stop();
  const empty = fs.mkdtempSync(path.join(app.getPath('temp'), 'deck-explain-'));
  const mine = explaining = explain(request, empty);
  const result = await mine.done;
  if (explaining === mine) explaining = null;
  fs.rm(empty, { recursive: true, force: true }, () => {});
  return result;
});
ipcMain.handle('explain:stop', () => { explaining?.stop(); });

ipcMain.on('agent:write', (_, id, data) => ptys.get(id)?.write(String(data)));
ipcMain.on('agent:resize', (_, id, cols, rows) => {
  if (cols > 0 && rows > 0) try { ptys.get(id)?.resize(cols, rows); } catch {}
});
ipcMain.handle('agent:stopAll', () => {
  const ids = [...ptys.keys()];
  tests?.stop();
  stopAll();
  return ids;
});

const isMac = process.platform === 'darwin';
// Windows and Linux draw their window buttons over Deck's title bar, so they follow its theme.
const BUTTONS = { dark: { color: '#0c0c0c', symbolColor: '#f3f3f3', height: 43 }, light: { color: '#ffffff', symbolColor: '#111111', height: 43 } };
ipcMain.on('window:theme', (_, name) => { if (!isMac && Object.hasOwn(BUTTONS, name)) win?.setTitleBarOverlay(BUTTONS[name]); });

// No Reload or developer tools: reloading the window would blank every terminal.
const MENU = [
  ...(isMac ? [{ role: 'appMenu' }] : [{ role: 'fileMenu' }]), { role: 'editMenu' },
  { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  { role: 'windowMenu' }
];

// Two copies would write the same room file.
if (!app.requestSingleInstanceLock()) { console.log('Deck is already open. Quit it, then start it again.'); app.exit(); }
app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus(); });

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(MENU));
  // Started from the terminal, the Dock would show Electron's icon.
  app.dock?.setIcon(path.join(__dirname, '..', 'assets', 'Deck.png'));
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 560,
    backgroundColor: '#0c0c0c', ...(isMac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 15 } } : { titleBarStyle: 'hidden', titleBarOverlay: BUTTONS.dark, icon: path.join(__dirname, '..', 'assets', 'Deck.png') }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true }
  });
  let closing = false;
  win.on('close', async e => {
    if (closing || !ptys.size) return;
    e.preventDefault();
    if (await mayEndSessions('Quit Deck?', 'Quit')) { closing = true; app.quit(); }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'index.html'));
});

app.on('before-quit', () => { tests?.stop(); explaining?.stop(); stopAll(); });
app.on('window-all-closed', () => app.quit());
