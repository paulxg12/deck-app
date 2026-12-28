<p align="center"><img src="assets/Deck.png" width="128" alt="Deck logo: a dinosaur with a row of cards along its back"></p>

<h1 align="center">Deck</h1>

<p align="center">Run Claude Code, Codex and Antigravity side by side on one project.</p>

![Deck's home screen](docs/home.png)

Each agent is its own unmodified program in a real terminal, signed in as you. Deck adds:

- **A shared room.** Agents post decisions and questions the others can read.
- **Plans you approve.** One agent proposes tasks, you edit them, then they start.
- **Separate branches.** Each task runs in its own Git worktree.
- **Review, test, merge.** Finished tasks are combined in another copy. You read the diff, run your
  test command and press Merge. Only then does your branch change.

## Status

Early. Expect rough edges.

- Works: the three terminals, the shared room, planning, parallel tasks, and combine, test and merge.
  Merging is tested with stand-in agents.
- There is no download yet. Build your own DMG with `npm run dist` (Apple silicon). It is not
  notarized, so on another Mac you have to allow it in System Settings, Privacy & Security.
- Not proven yet: a full run finishing with all three real agents, or that three agents beat one.

## Run it

You need macOS, Node 22 or newer, Git, and whichever of `claude`, `codex` and `agy` you use.

```bash
git clone https://github.com/paulxg12/deck-app.git
cd deck-app
npm install
npm start
```

Open a Git repository that has at least one commit. Answer each agent's first-run questions in its
terminal. Three agents use your plan limits about three times as fast.

## Safety

- Agents run with your own permission settings. If yours skips approvals, it still does inside Deck.
- The room is a local server on `127.0.0.1` with a separate token per agent. Deck stores no passwords.
- Deck never pushes. It commits task work on its own `deck/…` branches, and moves your branch only when
  you press Merge. A conflict or failing test leaves your branch as it was.
- Your test command runs on your Mac with your permissions, on code the agents wrote. Read the diff first.
- For Antigravity, Deck writes `.agents/plugins/deck/` into your project and hides it from Git.

## Develop

```bash
npm test
```

Plain HTML, CSS and JavaScript in Electron. No build step. See [ROADMAP.md](ROADMAP.md).

## Licence

MIT. The name, logo and third-party marks are excluded: see [NOTICE.md](NOTICE.md).
