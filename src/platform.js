// Everything that differs between macOS, Windows and Linux when Deck starts a program.
const { spawn, execFile } = require('child_process');

const isWin = platform => platform === 'win32';

// A login shell on macOS and Linux, so agents are found even when Deck is opened from Finder or a launcher.
function shell(command, platform = process.platform, env = process.env) {
  if (isWin(platform)) return { file: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command] };
  return { file: env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash'), args: ['-l', '-i', '-c', command] };
}

const variable = (name, platform) => isWin(platform) ? `"$env:${name}"` : `"$${name}"`;
// PowerShell reports a missing program as 1. Deck tells you how to install it when it sees 127.
const start = (program, args, platform, input = '') => isWin(platform)
  ? `if (!(Get-Command ${program} -ErrorAction SilentlyContinue)) { exit 127 }; ${input}& ${program} ${args}; exit $LASTEXITCODE`
  : `exec ${program} ${args}`;

// Each agent is pointed at the room for this session only. Tokens travel in the environment, not the command line.
function agentCommand(id, withTask, platform = process.platform) {
  const v = name => variable(name, platform);
  const url = isWin(platform) ? '"mcp_servers.deck.url=$env:DECK_URL"' : '"mcp_servers.deck.url=$DECK_URL"';
  const [program, args, task] = {
    claude: ['claude', `--mcp-config ${v('DECK_CLAUDE_MCP')}`, '-- '],
    codex: ['codex', `-c ${url} -c mcp_servers.deck.bearer_token_env_var=DECK_TOKEN`, '-- '],
    antigravity: ['agy', '--no-server', '-i ']
  }[id];
  return start(program, args + (withTask ? ` ${task}${v('DECK_TASK')}` : ''), platform);
}

// Windows PowerShell drops double quotes inside an argument.
const promptText = (text, platform = process.platform) => isWin(platform) ? text.replace(/"/g, "'") : text;

// One question, one printed answer. No project files, and no tools where the agent lets us turn them off.
const MARK = '@@DECK-ANSWER@@';
function askCommand(id, platform = process.platform) {
  const [program, args, stdin] = {
    claude: ['claude', '-p --safe-mode --tools= --strict-mcp-config --no-session-persistence', true],
    codex: ['codex', 'exec --sandbox read-only --skip-git-repo-check --ephemeral --ignore-user-config -', true],
    antigravity: ['agy', `--no-server --sandbox --mode plan -p ${variable('DECK_TASK', platform)}`, false]
  }[id];
  if (!isWin(platform)) return `printf '\\n${MARK}\\n'; ${start(program, args, platform)}`;
  const utf8 = '$OutputEncoding = [Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); ';
  return `${utf8}Write-Output '${MARK}'; ${start(program, args, platform, stdin ? '$input | ' : '')}`;
}
// Shell start-up files can print first, so only what follows the mark is the answer.
const answerIn = output => output.includes(MARK) ? output.slice(output.lastIndexOf(MARK) + MARK.length).trim() : '';

// Runs a command and collects its output. stop() ends everything it started.
function run(command, { cwd, env = process.env, input, timeout, late, errors = true }) {
  const { file, args } = shell(command);
  let output = '', stopped = '';
  const child = spawn(file, args, { cwd, env, detached: !isWin(process.platform), windowsHide: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  const keep = data => { output = (output + data).slice(-20000); };
  child.stdout.setEncoding('utf8').on('data', keep);
  child.stderr.setEncoding('utf8').on('data', data => { if (errors) keep(data); });
  // The program may exit before it reads everything.
  child.stdin?.on('error', () => {}).end(input);
  const kill = () => {
    if (isWin(process.platform)) { if (child.pid && child.exitCode === null) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], () => {}); return; }
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  };
  const stop = (why = 'Stopped by you.') => { stopped = why; kill(); };
  const timer = setTimeout(() => stop(late), timeout);
  const done = new Promise(resolve => {
    child.on('exit', kill);
    child.on('error', e => { clearTimeout(timer); resolve({ code: null, output: e.message, stopped }); });
    child.on('close', code => { clearTimeout(timer); resolve({ code, output, stopped }); });
  });
  return { stop, done };
}

module.exports = { shell, agentCommand, promptText, askCommand, answerIn, run, MARK };
