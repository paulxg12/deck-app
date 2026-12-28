# Contributing to Deck

Thanks for helping. Deck is early, so small, focused changes and clear bug reports help most.

## You need

- macOS (see [Linux](#linux) if you are porting)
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
| `fonts/` | Bundled Geist fonts and their licence |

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

**Deck has only been built for macOS. Nobody has confirmed that it installs, starts or passes its
tests on Linux.** Start by trying it, and open one issue for each thing that fails.

Known macOS-specific places:

| Where | What is macOS-specific |
| --- | --- |
| `package.json`, `postinstall` | Only fixes permissions on the `darwin-*` `spawn-helper` |
| `node-pty` dependency | Ships prebuilt binaries for macOS and Windows only, so Linux has to compile it. Expect to need Python 3, `make` and a C++ compiler |
| `src/main.js`, `src/run.js` | Fall back to `/bin/zsh` when `SHELL` is unset. Agents and tests run with `-l -i -c` |
| `src/main.js`, window options | `titleBarStyle: 'hiddenInset'` and `trafficLightPosition` |
| `src/app.css`, `#title` | 78px of left padding to clear the macOS window buttons |
| `src/main.js`, menu | Uses the `appMenu` role, designed around the macOS menu bar |
| `src/main.js`, icon | `app.dock` sets the Dock icon. It is skipped where there is no Dock |
| `src/renderer.js`, `src/index.html` | Shortcuts check `metaKey` and are labelled `⌘`. On Linux that is the Super key |
| `src/main.js`, messages | Mention your "Mac" and `Cmd+Q` |
| Packaging | `assets/Deck.icns` is a macOS icon. If your checkout has a `dist` script and a `build` block in `package.json`, both target macOS only. There is no Linux target |

If `node-pty` fails to load, include the full `npm install` output in your issue. Recent npm versions
warn about its install script; if yours blocks it, run `npm install-scripts approve node-pty` and
install again.

Please keep macOS working: guard Linux behaviour with `process.platform` rather than replacing the
Mac behaviour.
