const AGENTS = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const NAMES = { ...AGENTS, user: 'You' };
// macOS shortcuts use ⌘. Elsewhere Ctrl alone belongs to the terminal.
const MAC = deck.platform === 'darwin';
const MOD = MAC ? '⌘' : 'Ctrl+Shift+';
const $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
const icon = (name, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#${name}"/></svg>`;
const brand = id => icon(`a-${id}`, 'brand');
// Text from agents and projects only ever enters the page through textContent.
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const svg = name => { const t = document.createElement('template'); t.innerHTML = name.startsWith('a-') ? brand(name.slice(2)) : icon(name); return t.content.firstChild; };

const panes = {};
const running = new Set();
let project = null;
let run = null;
let view = 'home';
let split = false;
let roomOpen = false;
let explainOpen = false; // shares its place with the room
let planning = null; // lead id while waiting for a plan
let plan = null; // the proposal on screen
let entries = [];
let review = null; // the combined result
let conflict = null;
let testing = false;
let passed = null; // null until the tests have run

const TERM_THEMES = {
  dark: { background: '#08241c', foreground: '#fff1dc', cursor: '#f7b9d0', cursorAccent: '#08241c', selectionBackground: '#ff5a36', selectionForeground: '#08241c' },
  light: { background: '#fff1dc', foreground: '#08241c', cursor: '#0b4a38', cursorAccent: '#fff1dc', selectionBackground: '#ff5a36', selectionForeground: '#08241c' }
};
const theme = () => document.documentElement.dataset.theme;

function makePane(id, name) {
  const box = el('div', { className: 'term' });
  const task = el('span', { className: 't' });
  const state = el('span', { className: 'state', textContent: 'not started' });
  const done = el('button', { type: 'button', className: 'btn', textContent: 'Mark done', hidden: true });
  const restart = el('button', { type: 'button', className: 'ib' });
  const section = el('section', { className: 'pane', ariaLabel: name }, el('div', { className: 'ph' }, svg(`a-${id}`), el('h2', { textContent: name }), task, state, done, restart), box);
  $('panes').append(section);
  const term = new Terminal({ fontSize: 12, fontFamily: '"JetBrains Mono", Menlo, monospace', theme: TERM_THEMES[theme()], minimumContrastRatio: 4.5, macOptionClickForcesSelection: true });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  // Ctrl+C belongs to the agent, so copy and paste use Shift as other terminals do.
  if (!MAC) term.attachCustomKeyEventHandler(e => {
    if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey || !['KeyC', 'KeyV'].includes(e.code)) return true;
    e.preventDefault();
    if (e.code === 'KeyC') navigator.clipboard.writeText(term.getSelection());
    else navigator.clipboard.readText().then(text => term.paste(text));
    return false;
  });
  term.onData(data => deck.write(id, data));
  term.onResize(({ cols, rows }) => deck.resize(id, cols, rows));
  confirmClick(restart, 'Restart and lose this session?', () => running.has(id), () => start(id, true));
  done.onclick = async () => { const r = await deck.markDone(id); say(r.error); };
  panes[id] = { term, fit, box, section, state, task, done, restart, asking: false, timer: 0 };
  drawRestart(id);
}

const say = text => { $('note').textContent = text ?? ''; };

// Ends a session, so the first click only asks.
function confirmClick(button, question, needed, action) {
  let timer;
  const disarm = () => { clearTimeout(timer); delete button.dataset.armed; button.replaceChildren(...button.saved); };
  button.addEventListener('click', () => {
    if (button.dataset.armed) { disarm(); return action(); }
    if (!needed()) return action();
    button.saved = [...button.childNodes];
    button.dataset.armed = '1';
    button.textContent = question;
    timer = setTimeout(disarm, 4000);
  });
  button.addEventListener('blur', () => { if (button.dataset.armed) disarm(); });
}

// --- Drawing ---

function taskOf(id) { return run?.tasks.find(t => t.agent === id); }

function tab(id, label, mark, needsYou) {
  const key = id in AGENTS ? ` (${MOD}${Object.keys(AGENTS).indexOf(id) + 1})` : '';
  const b = el('button', { type: 'button', className: 'tab', ariaCurrent: String(split ? id in AGENTS : view === id), title: label + key }, svg(mark), label);
  b.dataset.k = `tab-${id}`;
  if (needsYou) b.append(el('i', { className: 'dot' }), el('span', { className: 'sr', textContent: 'needs you' }));
  b.onclick = () => { if (id in AGENTS) split = false; open(id); };
  return b;
}

function open(id) {
  view = id;
  draw();
  if (panes[id]) panes[id].term.focus(); else $(id === 'review' ? 'reviewTitle' : 'message').focus();
}

function drawTasks() {
  const list = $('list');
  if (!run) return list.replaceChildren(el('p', { className: 'none', textContent: planning ? 'Planning…' : 'No tasks yet. Describe a feature and the lead splits it into tasks.' }));
  const q = $('find').value.trim().toLowerCase();
  const tasks = run.tasks.filter(t => t.title.toLowerCase().includes(q));
  const needs = t => t.status === 'blocked' || (t.status === 'working' && panes[t.agent].asking);
  const groups = [['Needs you', needs], ['Working', t => t.status === 'working' && !needs(t)], ['Done', t => t.status === 'done']];
  const rows = groups.flatMap(([heading, is]) => {
    const found = tasks.filter(is);
    return found.length ? [el('h2', { textContent: heading }), ...found.map(t => {
      const row = el('button', { type: 'button', className: `row${needs(t) ? ' hot' : ''}`, ariaCurrent: String(view === t.agent), title: t.summary || t.details }, svg(`a-${t.agent}`), el('span', { textContent: t.title }));
      row.dataset.k = `row-${t.agent}`;
      if (needs(t)) row.append(el('i', { className: 'dot' }));
      if (t.status === 'done') row.append(el('small', { className: 'low', textContent: `${t.changed.length} file${t.changed.length === 1 ? '' : 's'}` }), svg('check'));
      row.onclick = () => { split = false; open(t.agent); };
      return row;
    })] : [];
  });
  list.replaceChildren(...(rows.length ? rows : [el('p', { className: 'none', textContent: 'No tasks match.' })]));
}

function draw() {
  const focused = document.activeElement?.dataset?.k;
  if (view === 'review' && !run) view = 'home';
  const home = !project || (!split && view === 'home');
  const reviewing = Boolean(project) && !split && view === 'review';
  $('app').classList.toggle('split', split);
  $('home').hidden = !home;
  $('review').hidden = !reviewing;
  $('dock').hidden = !project || reviewing;
  $('reviewRun').hidden = !run || run.tasks.some(t => t.status !== 'done') || reviewing;
  $('tabs').replaceChildren(...(!project ? [] : reviewing ? [tab('review', 'Review', 's-merge')] : home
    ? [tab('home', 'New feature', 's-plan')]
    : Object.entries(AGENTS).map(([id, name]) => tab(id, name, `a-${id}`, panes[id].asking))));
  for (const [id, p] of Object.entries(panes)) {
    p.section.classList.toggle('on', !home && !reviewing && view === id);
    const t = taskOf(id);
    p.task.textContent = t ? t.title : planning === id ? 'Planning' : '';
    p.done.hidden = !t || t.status === 'done';
  }
  $('toggleSplit').hidden = !project;
  $('toggleSplit').ariaPressed = String(split);
  $('toggleRoom').ariaPressed = String(roomOpen);
  $('room').hidden = !project || !roomOpen;
  $('explain').hidden = !explainOpen;
  $('toggleExplain').ariaPressed = String(explainOpen);
  $('showAgents').disabled = $('newFeature').disabled = $('toggleRoom').disabled = !project;
  $('newFeature').ariaPressed = String(Boolean(project) && home);
  $('showMerge').disabled = !run || run.tasks.some(t => t.status !== 'done');
  $('showMerge').ariaPressed = String(reviewing);
  $('showAgents').ariaPressed = String(Boolean(project) && !home && !reviewing);
  $('pick').hidden = $('opts').hidden = !project;
  $('intro').hidden = $('openBig').hidden = Boolean(project);
  if (project) {
    $('ask').textContent = `What should they build in ${project.name}?`;
    $('open').textContent = `${project.name} (${project.branch})`;
    $('open').title = `${project.path}\nOpen another project`;
  }
  $('pick').replaceChildren(...Object.entries(AGENTS).map(([id, name]) => {
    const p = panes[id];
    const b = el('button', { type: 'button', className: [!running.has(id) && 'off', $('lead').value === id && 'lead'].filter(Boolean).join(' '), title: `Open ${name}` }, svg(`a-${id}`), name);
    if (p.asking) b.append(el('i', { className: 'dot' }));
    b.append(el('small', { textContent: p.asking ? 'needs you' : !running.has(id) ? p.state.textContent : $('lead').value === id ? 'leads' : 'ready' }));
    b.onclick = () => open(id);
    b.dataset.k = `pick-${id}`;
    return b;
  }));
  const asking = Object.keys(AGENTS).filter(id => panes[id].asking);
  $('asking').textContent = asking.length ? `${asking.map(id => AGENTS[id]).join(' and ')} ${asking.length > 1 ? 'are' : 'is'} asking you something. Open ${asking.length > 1 ? 'each' : 'it'} to answer.` : '';
  $('hint').hidden = !home;
  $('hint').textContent = `${AGENTS[$('lead').value]} plans it, you approve`;
  $('toLabel').hidden = home;
  $('message').placeholder = home ? 'Describe a feature…' : $('to').value === 'all' ? 'Message everyone…' : `Message ${AGENTS[$('to').value]}…`;
  $('send').ariaLabel = home ? 'Plan it' : 'Send';
  $('send').disabled = running.size === 0;
  $('plan').hidden = !plan || home;
  $('endRun').hidden = !run;
  if (!$('stop').dataset.armed) $('stop').textContent = running.size ? 'Stop all' : 'Start all';
  $('stop').disabled = !project;
  $('keys').hidden = home;
  $('pageTitle').hidden = home || reviewing;
  drawTasks();
  if (focused) document.querySelector(`[data-k="${focused}"]`)?.focus();
}

function drawRoom() {
  const section = (heading, kinds, newestFirst) => {
    let found = entries.filter(e => kinds.includes(e.kind));
    if (!found.length) return [];
    if (newestFirst) found = found.reverse();
    return [el('h3', { textContent: heading }), el('ul', {}, ...found.map(e => {
      const meta = `#${e.id} ${NAMES[e.by] ?? e.by}${e.to ? ` to ${NAMES[e.to] ?? e.to}` : ''}${e.re ? `, answers #${e.re}` : ''}`;
      const body = el('div', {}, el('p', { textContent: e.text }), el('small', { textContent: meta }));
      if (e.kind === 'question' && !entries.some(a => a.re === e.id)) {
        const b = el('button', { type: 'button', className: 'btn', textContent: 'Answer' });
        b.onclick = () => setReply(e.id);
        body.append(b);
      }
      return el('li', {}, svg(AGENTS[e.by] ? `a-${e.by}` : 's-room'), body);
    }))];
  };
  const all = [...section('Decisions', ['decision']), ...section('Messages', ['question', 'answer', 'note']), ...section('Progress', ['update'], true)];
  $('entries').replaceChildren(...(all.length ? all : [el('p', { className: 'low', textContent: 'Decisions, questions and progress every agent can see appear here.' })]));
}

// --- Agents ---

// A stopped agent gets a labelled Start button; a running one a quiet restart icon.
function drawRestart(id) {
  const b = panes[id].restart, on = running.has(id);
  b.className = on ? 'ib' : 'btn';
  b.title = b.ariaLabel = `${on ? 'Restart' : 'Start'} ${AGENTS[id]}`;
  b.replaceChildren(on ? svg('rotate-ccw') : 'Start');
}

function setRunning(id, on, label) {
  running[on ? 'add' : 'delete'](id);
  panes[id].state.textContent = label;
  if (!on) panes[id].asking = false;
  drawRestart(id);
  draw();
}

async function start(id, withTask) {
  const { term } = panes[id];
  term.reset();
  panes[id].asking = false;
  try {
    if (await deck.start(id, term.cols, term.rows, withTask)) setRunning(id, true, '');
  } catch (e) {
    setRunning(id, false, 'could not start');
    term.write(`Deck could not start ${AGENTS[id]}.\r\n${e.message}\r\n`);
  }
}

// The visible lines of a terminal.
function screen(term) {
  const b = term.buffer.active;
  return Array.from({ length: term.rows }, (_, i) => b.getLine(b.baseY + i)?.translateToString(true) ?? '').join('\n');
}

// Flags an agent that stopped to ask you something, so you notice it from any view.
function watch(id) {
  const p = panes[id];
  clearTimeout(p.timer);
  p.timer = setTimeout(() => {
    const asking = running.has(id) && isAsking(screen(p.term));
    if (asking === p.asking) return;
    p.asking = asking;
    if (!asking && $('note').textContent.includes(`${AGENTS[id]} is waiting`)) say('');
    draw();
  }, 400);
}

// Returns why the message did not go, or nothing when it did.
async function deliver(id, text) {
  if (!running.has(id)) return `${AGENTS[id]} is not running`;
  const before = screen(panes[id].term);
  if (isAsking(before)) return `${AGENTS[id]} is waiting for your answer in its terminal`;
  deck.write(id, paste(text));
  for (let i = 0; i < 15; i++) {
    await wait(100);
    if (echoed(before, screen(panes[id].term), text)) { deck.write(id, '\r'); panes[id].term.scrollToBottom(); return; }
  }
  return `${AGENTS[id]} did not show your message, so Enter was not pressed. Check its terminal`;
}

async function show(opened) {
  if (!opened) return;
  if (opened.error) {
    $('error').textContent = opened.error;
    say(project ? opened.error : '');
    return;
  }
  project = opened;
  planning = plan = null;
  clearReview();
  view = run ? run.tasks[0].agent : 'home';
  split = false;
  $('error').textContent = '';
  say('');
  await document.fonts.load('12px "JetBrains Mono"');
  for (const [id, p] of Object.entries(panes)) {
    if (!p.term.element) { p.term.open(p.box); new ResizeObserver(() => p.fit.fit()).observe(p.box); }
    p.fit.fit();
    start(id);
  }
  draw();
  $('message').focus();
}

// --- Composer ---

const grow = () => { const t = $('message'); t.style.height = '22px'; t.style.height = `${Math.min(120, t.scrollHeight)}px`; };
const clearMessage = () => { $('message').value = ''; grow(); };

async function planFeature(feature) {
  const who = $('lead').value;
  const { prompt, error } = await deck.requestPlan(who, feature);
  if (error) return say(error);
  const held = await deliver(who, prompt);
  split = false;
  open(who);
  if (held) return say(`Not sent: ${held}.`);
  planning = who;
  clearMessage();
  say(`Waiting for ${AGENTS[who]} to propose a plan.`);
  draw();
}

async function sendMessage(text) {
  const to = $('to').value;
  const ids = to === 'all' ? [...running] : [to];
  const held = (await Promise.all(ids.map(id => deliver(id, text)))).filter(Boolean);
  say(held.length ? `Not sent: ${held.join('. ')}.` : '');
  if (held.length < ids.length) clearMessage();
}

$('composer').onsubmit = async e => {
  e.preventDefault();
  const text = $('message').value.trim();
  if (!text || $('send').disabled) return;
  const home = !split && view === 'home';
  $('send').disabled = true;
  await (home ? planFeature(text) : sendMessage(text));
  $('send').disabled = running.size === 0;
};
$('message').oninput = grow;
$('message').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('composer').requestSubmit(); }
};

// --- Plan ---

function taskEditor(task, number) {
  const agent = el('select', { ariaLabel: `Who does task ${number}` }, ...Object.entries(AGENTS).map(([id, name]) => new Option(name, id)));
  agent.value = task.agent;
  const title = el('input', { ariaLabel: `Task ${number} title`, maxLength: 100, value: task.title });
  const details = el('textarea', { ariaLabel: `Task ${number} details`, rows: 2, maxLength: 2000, value: task.details });
  const remove = el('button', { type: 'button', className: 'ib', ariaLabel: `Remove task ${number}` }, svg('x'));
  const mark = el('span', {}, svg(`a-${task.agent}`));
  const box = el('div', { className: 'plantask' }, el('div', { className: 'pt' }, mark, title, agent, remove), details);
  if (task.files.length) box.append(el('small', { textContent: `Expects to edit: ${task.files.join(', ')}` }));
  agent.onchange = () => mark.replaceChildren(svg(`a-${agent.value}`));
  remove.onclick = () => box.remove();
  box.read = () => ({ agent: agent.value, title: title.value, details: details.value, files: task.files });
  return box;
}

deck.onPlan(({ tasks, overlaps, dirty, leadChanged }) => {
  plan = tasks;
  $('warn').textContent = [
    leadChanged && 'Files changed in your project while the lead was planning. Check them.',
    dirty && 'You have uncommitted changes. Agents will not see them.',
    overlaps.length && `More than one task expects to edit ${overlaps.join(', ')}.`
  ].filter(Boolean).join(' ');
  $('plantasks').replaceChildren(...tasks.map((t, i) => taskEditor(t, i + 1)));
  split = false;
  say('');
  open(planning ?? $('lead').value);
});
confirmClick($('discard'), 'Discard this plan?', () => true, () => { plan = planning = null; say(''); draw(); });
$('approve').onclick = async () => {
  const tasks = [...$('plantasks').children].map(box => box.read());
  const result = await deck.approvePlan(tasks);
  if (result.error) { $('warn').textContent = result.error; return; }
  plan = planning = null;
  run = result.run;
  split = run.tasks.length > 1;
  clearReview();
  roomOpen = !explainOpen && (window.innerWidth > 1500 || (!split && window.innerWidth > 1100));
  view = run.tasks[0].agent;
  say('');
  draw();
  for (const t of run.tasks) start(t.agent, true);
};

// --- Review ---

function clearReview() {
  review = conflict = passed = null;
  testing = false;
}

function drawDiff(text) {
  const all = text ? text.split('\n') : [];
  const kind = line => /^(diff --git|index |--- |\+\+\+ )/.test(line) ? 'file' : line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : line[0] === '@' ? 'hunk' : '';
  const rows = all.slice(0, 3000).map(line => el('span', { className: kind(line), textContent: `${line}\n` }));
  if (all.length > 3000) rows.push(el('span', { className: 'hunk', textContent: 'Diff cut at 3000 lines. See the rest with git diff.' }));
  $('diff').replaceChildren(...(rows.length ? rows : [el('span', { textContent: 'The tasks changed no files.' })]));
}

function drawReview(status) {
  if (status !== undefined) $('reviewStatus').textContent = status;
  $('reviewBody').hidden = !review;
  $('conflict').hidden = !conflict;
  if (conflict) {
    $('conflict').querySelector('p').textContent = `“${conflict.title}” clashes with the rest in ${conflict.files.join(', ')}. Your branch is unchanged.`;
    $('resolve').textContent = `Ask ${AGENTS[conflict.agent]} to resolve it`;
  }
  $('runTests').textContent = testing ? 'Stop tests' : 'Run tests';
  $('testCommand').disabled = testing;
  $('merge').hidden = !review;
  $('merge').disabled = testing || passed === false;
  if (!$('merge').dataset.armed) $('merge').textContent = `Merge into ${review?.target}`;
  $('recombine').disabled = testing;
}

async function combine() {
  clearReview();
  $('testOutput').hidden = true;
  split = false;
  view = 'review';
  draw();
  drawReview('Combining…');
  const result = await deck.combine();
  if (result.error) return drawReview(result.error);
  if (result.conflict) conflict = result.conflict;
  else {
    review = result.review;
    drawDiff(review.diff);
    $('testCommand').value = review.command;
  }
  drawReview(review ? `${review.files.length} file${review.files.length === 1 ? '' : 's'} changed. Your branch changes only when you merge.` : 'These tasks could not be combined.');
  $('reviewTitle').focus();
}
$('reviewRun').onclick = $('recombine').onclick = combine;
$('showMerge').onclick = () => { if (view !== 'review' || split) combine(); };

$('resolve').onclick = async () => {
  const { agent, branch } = conflict;
  const held = await deliver(agent, `Your task conflicts with another one. In this folder run "git merge ${branch}", resolve the conflicts keeping what both tasks intended, then call update_task with status "done". Do not push.`);
  if (held) return drawReview(`Not sent: ${held}.`);
  const { error } = await deck.reopen(agent);
  if (error) return drawReview(error);
  conflict = null;
  split = false;
  open(agent);
  say(`${AGENTS[agent]} is resolving the conflict. Review again when it is done.`);
};

$('testForm').onsubmit = async e => {
  e.preventDefault();
  if (testing) return deck.stopTests();
  const tested = review;
  testing = true;
  passed = null;
  $('testOutput').hidden = true;
  drawReview('Running your tests…');
  const result = await deck.test($('testCommand').value);
  testing = false;
  if (review !== tested) return;
  if (result.cancelled) return drawReview('Tests were not run.');
  if (result.error) return drawReview(result.error);
  passed = result.ok;
  $('testOutput').textContent = result.output;
  $('testOutput').hidden = false;
  $('testOutput').scrollTop = $('testOutput').scrollHeight;
  drawReview(passed ? 'Tests passed.' : 'Tests did not pass, so merging is off. Your branch is unchanged.');
};
$('testCommand').oninput = () => { if (passed !== null) { passed = null; drawReview('The command changed. Run the tests again.'); } };

async function mergeRun() {
  const { ids, target, error } = await deck.merge(passed === null);
  if (error) return drawReview(error);
  clearReview();
  split = false;
  view = 'home';
  draw();
  $('reviewStatus').textContent = '';
  say(`Merged into ${target}. Nothing was pushed.`);
  ids.forEach(id => start(id));
}
confirmClick($('merge'), 'Merge without passing tests?', () => passed !== true, mergeRun);

deck.onStale(() => {
  clearReview();
  drawReview('A task changed after combining. Combine again.');
});

// --- Explain ---

let explained = null; // { code, text }: what a follow-up question is about
let asking = false;

// Code selected in a terminal, the diff or the test output.
function selected() {
  const term = Object.values(panes).find(p => p.section.offsetParent && p.term.hasSelection());
  if (term) return term.term.getSelection();
  const s = window.getSelection();
  return !s.isCollapsed && $('review').contains(s.anchorNode) ? s.toString() : '';
}
// Lines copied from a terminal are padded with spaces, and lines added in a diff start with +.
function tidy(text) {
  const clean = text.replace(/[^\S\n]+$/gm, '').replace(/^\n+|\n+$/g, '');
  return /^(\+.*(\n|$))+$/.test(clean) ? clean.replace(/^\+/gm, '') : clean;
}

function showExplain(code) {
  explainOpen = true;
  roomOpen = false;
  $('explainPop').hidden = true;
  if (code) $('code').value = code;
  draw();
}
function explainSelection() {
  const code = tidy(selected());
  showExplain(code);
  if (code) askExplain(); else $('code').focus();
}

// Builds the answer from plain text: paragraphs, "- " points and `code`.
function drawAnswer(text, question) {
  const words = line => line.split(/`([^`]+)`/).map((part, i) => i % 2 ? el('code', { textContent: part }) : part);
  const box = el('div', { className: 'answer' }, ...(question ? [el('h3', { textContent: question })] : []));
  for (const line of text.replace(/\*\*/g, '').split('\n').map(l => l.trim()).filter(Boolean)) {
    if (/^[-*•] /.test(line)) {
      if (box.lastChild?.tagName !== 'UL') box.append(el('ul'));
      box.lastChild.append(el('li', {}, ...words(line.slice(2))));
    } else box.append(el('p', { className: line.startsWith('Watch out:') ? 'watch' : '' }, ...words(line)));
  }
  return box;
}

function drawExplain(status = '', bad = false) {
  $('explainState').textContent = status;
  $('explainState').classList.toggle('bad', bad);
  $('explainGo').textContent = asking ? 'Stop' : 'Explain';
  $('question').disabled = asking;
  $('followUp').hidden = !explained;
}

async function askExplain(question = '') {
  if (asking) return;
  const agent = $('explainer').value, depth = document.querySelector('[name=depth]:checked').value;
  const code = question ? explained.code : $('code').value;
  asking = true;
  if (!question) { explained = null; $('answers').replaceChildren(); }
  drawExplain(`${AGENTS[agent]} is reading ${question ? 'your question' : 'it'}…`);
  const { text, error } = await deck.explain({ code, depth, agent, question, previous: explained?.text });
  asking = false;
  if (text) {
    explained = { code, text };
    $('answers').append(drawAnswer(text, question));
    if (question) $('question').value = '';
  }
  drawExplain(error ?? (text ? '' : 'Stopped.'), Boolean(error));
  if (question) $('question').focus();
}
$('explainForm').onsubmit = e => { e.preventDefault(); if (asking) deck.stopExplain(); else askExplain(); };
$('followUp').onsubmit = e => { e.preventDefault(); const q = $('question').value.trim(); if (q) askExplain(q); };
$('closeExplain').onclick = () => { explainOpen = false; draw(); $('toggleExplain').focus(); };
$('toggleExplain').onclick = () => { if (explainOpen) { explainOpen = false; draw(); } else { showExplain(tidy(selected())); $('code').focus(); } };
for (const input of document.querySelectorAll('[name=depth]')) {
  input.checked = input.value === (localStorage.getItem('depth') ?? 'working');
  input.onchange = () => localStorage.setItem('depth', input.value);
}

// Offers to explain a selection, next to where the mouse let go.
document.addEventListener('mouseup', e => setTimeout(() => {
  const pop = $('explainPop');
  if (pop.contains(e.target)) return;
  pop.hidden = $('explain').contains(e.target) || tidy(selected()).length < 8;
  pop.style.left = `${Math.min(e.clientX + 8, window.innerWidth - 110)}px`;
  pop.style.top = `${Math.min(e.clientY + 10, window.innerHeight - 40)}px`;
}));
// Pressing it must not clear the selection first.
$('explainPop').onmousedown = e => e.preventDefault();
$('explainPop').onclick = explainSelection;
document.addEventListener('keydown', () => { $('explainPop').hidden = true; });

// --- Room, run and chrome ---

let replyTo = null;
function setReply(id) {
  replyTo = id;
  $('replying').hidden = !id;
  $('replying').querySelector('span').textContent = id ? `Answering #${id}` : '';
  if (id) $('entry').focus();
}
$('replying').querySelector('button').onclick = () => setReply(null);
$('post').onsubmit = async e => {
  e.preventDefault();
  const text = $('entry').value.trim();
  if (!text) return;
  const error = await deck.post(text, replyTo);
  if (error) return say(error);
  $('entry').value = '';
  setReply(null);
};

deck.onRoom(next => {
  const last = next.at(-1);
  if (last && next.length > entries.length && entries.length) $('announce').textContent = `${NAMES[last.by] ?? last.by}: ${last.text}`;
  entries = next;
  drawRoom();
});
deck.onConnected(id => { if (running.has(id)) panes[id].state.textContent = 'in the room'; });
deck.onRun(next => { run = next; draw(); });
deck.onData(({ id, data }) => panes[id].term.write(data, () => watch(id)));
deck.onExit(({ id, exitCode }) => setRunning(id, false, exitCode === 127 ? 'not installed. Install it, then press Start' : `exited (${exitCode})`));

$('open').onclick = $('openBig').onclick = async () => show(await deck.pick());
confirmClick($('stop'), 'Stop all agents?', () => running.size > 0, async () => {
  if (!running.size) return Object.keys(AGENTS).forEach(id => start(id, true));
  (await deck.stopAll()).forEach(id => setRunning(id, false, 'stopped'));
  draw();
});
confirmClick($('endRun'), 'Stop task agents and end run?', () => true, async () => {
  const { ids, error } = await deck.endRun();
  if (error) return say(error);
  split = false;
  view = 'home';
  say('Run ended. Its work is on the deck/ branches.');
  draw();
  ids.forEach(id => start(id));
});
$('toggleSide').onclick = () => { $('toggleSide').ariaPressed = String(!$('app').classList.toggle('noside')); };
$('toggleSplit').onclick = () => { split = !split; if (split) { if (!(view in AGENTS)) view = 'claude'; if (window.innerWidth < 1500) roomOpen = false; } draw(); };
$('toggleRoom').onclick = () => { roomOpen = !roomOpen; if (roomOpen) explainOpen = false; draw(); };
$('showAgents').onclick = () => open(view in AGENTS ? view : $('lead').value);
$('newFeature').onclick = () => { split = false; open('home'); };
$('find').oninput = drawTasks;
$('lead').onchange = $('to').onchange = draw;

function setTheme(name) {
  document.documentElement.dataset.theme = name;
  localStorage.setItem('theme', name);
  deck.theme(name);
  for (const p of Object.values(panes)) p.term.options.theme = TERM_THEMES[name];
}
$('theme').onclick = () => setTheme(theme() === 'dark' ? 'light' : 'dark');

document.addEventListener('keydown', e => {
  if (e.altKey || (MAC ? !e.metaKey || e.ctrlKey : !e.ctrlKey || !e.shiftKey)) return;
  if (e.code === 'KeyE') { e.preventDefault(); return explainSelection(); }
  if (!project) return;
  const id = Object.keys(AGENTS)[Number(e.code.replace('Digit', '')) - 1];
  if (id) { split = false; open(id); }
  else if (e.code === 'KeyL') $('message').focus();
  else if (e.code === 'KeyN') { split = false; open('home'); }
  else return;
  e.preventDefault();
});
window.addEventListener('unhandledrejection', e => say(`Something went wrong: ${e.reason?.message ?? e.reason}`));

for (const [id, name] of Object.entries(AGENTS)) {
  makePane(id, name);
  $('lead').add(new Option(name, id));
  $('to').add(new Option(name, id));
  $('explainer').add(new Option(name, id));
}
document.documentElement.classList.toggle('notmac', !MAC);
$('keys').textContent = `${MOD}L types here`;
$('toggleExplain').title = `Explain code (${MOD}E)`;
setTheme(localStorage.getItem('theme') === 'light' ? 'light' : 'dark');
drawRoom();
draw();
deck.initial().then(show);
