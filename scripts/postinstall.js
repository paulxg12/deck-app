// npm drops the executable bit on node-pty's macOS helper, and terminals cannot start without it.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'node_modules', 'node-pty', 'prebuilds');
for (const dir of ['darwin-arm64', 'darwin-x64']) {
  const helper = path.join(root, dir, 'spawn-helper');
  if (process.platform !== 'win32' && fs.existsSync(helper)) fs.chmodSync(helper, 0o755);
}
