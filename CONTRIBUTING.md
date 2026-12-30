# Contributing to Deck

Thanks for helping. Deck is early, so small, focused changes and clear bug reports help most.

## You need

- macOS, or see [Linux](#linux) to help with the others
- Node 22 or newer, with npm
- Git
- To use the app, at least one of `claude`, `codex` or `agy`, installed and signed in. The tests do
  not need them.

## Run it from source

Fork the repo on GitHub, then:

```bash
git clone https://github.com/<your-username>/deck-app.git
cd deck-app
npm install
npm test
npm start
```

- The first `npm start` downloads Electron, so it takes longer.
- `npm start -- /path/to/repo` opens a project straight away. It needs to be a Git repository with at
  least one commit. Try a throwaway one first: the agents can edit it.
- There is no build step. Restart the app to see a change.
- Only one copy of Deck runs per profile. To run your copy next to another, give it its own:
  `npm start -- --user-data-dir=/tmp/deck-dev`

`npm test` runs `node --test test/*.test.js`. It covers the room, runs and merging, and prompt
detection, not the window itself. Check interface changes by hand.

## Layout

| File in `src/` | What it does |
| --- | --- |
| `main.js` | Electron main process: window, menu, agent terminals, messages from the window |
| `preload.js` | The only functions the window can call |
| `index.html`, `app.css`, `renderer.js` | The interface |
| `room.js` | The shared room, served to agents as MCP tools on `127.0.0.1` |
| `bridge.js` | Connects Antigravity to the room over stdio |
| `run.js` | Plans, task worktrees, combining, testing and merging |
| `send.js` | Detects when an agent is asking a question, so Deck does not answer it |
| `fonts/` | Bundled fonts (Dela Gothic One, Familjen Grotesk, JetBrains Mono) and their licence |

Tests are in `test/`, images in `assets/` and `docs/`. [ROADMAP.md](ROADMAP.md) says what comes next.

## Report a problem

[Open an issue](https://github.com/paulxg12/deck-app/issues) with:

- your OS and version, `node -v`, and the commit (`git rev-parse --short HEAD`)
- what you did, what you expected and what happened
- the error from the terminal where you ran `npm start`, or a screenshot

Remove tokens, private code and personal paths before you paste. For anything large, open an issue
before writing the code.

## Send a pull request

1. Create a branch from `main` in your fork.
2. Make one change. Keep unrelated cleanup out.
3. Run `npm test`. Add a test when you change logic in `run.js`, `room.js` or `send.js`.
4. Open the pull request against `main`. Say what changed, why, and how you checked it, including
   your OS.

Plain HTML, CSS and JavaScript. Ask in an issue before adding a dependency.

The safety rules in the [README](README.md#safety) are part of the design. For example, Deck never
pushes, and your branch moves only when you press Merge.

Code is under the [MIT licence](LICENSE). The name and logo are not: see [NOTICE.md](NOTICE.md).

## Linux

**Deck has only been run on macOS. The code for Linux and Windows is written, but nobody has confirmed
that it installs, starts or passes its tests there.** Start by trying it, and open one issue for each
thing that fails.

Where the systems differ:

| Where | What differs |
| --- | --- |
| `src/platform.js` | Starting programs: your login shell on macOS and Linux (`/bin/bash` if `SHELL` is unset on Linux), PowerShell on Windows |
| `node-pty` dependency | Ships prebuilt binaries for macOS and Windows only, so Linux has to compile it. Expect to need Python 3, `make` and a C++ compiler |
| `src/main.js` | Window buttons, menu and icon |
| `src/app.css`, `.notmac` | Room for the window buttons on the right |
| `src/renderer.js` | Shortcuts use `⌘` on macOS and `Ctrl+Shift` elsewhere. `Ctrl+Shift+C` and `V` copy and paste in terminals |
| `package.json`, `build` | A DMG, a Windows installer, an AppImage and a `.deb`. Build each on its own system |

If `node-pty` fails to load, include the full `npm install` output in your issue. Recent npm versions
warn about its install script; if yours blocks it, run `npm install-scripts approve node-pty` and
install again.

Please keep macOS working: guard Linux behaviour with `process.platform` rather than replacing the
Mac behaviour.
