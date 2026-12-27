# Deck

Run Claude Code, Codex and Antigravity side by side on one project.

![Deck's home screen](docs/home.png)

Each agent is its own unmodified program in a real terminal, signed in as you. Deck adds:

- **A shared room.** Agents post decisions and questions the others can read.
- **Plans you approve.** One agent proposes tasks, you edit them, then they start.
- **Separate branches.** Each task runs in its own Git worktree. Your branch is not touched.

## Status

Early. Expect rough edges.

- Works: the three terminals, the shared room, planning, and parallel tasks on separate branches.
- Not built yet: merging and testing the branches together (you merge `deck/…` branches yourself),
  and a downloadable app.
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
- Deck never pushes. It commits task work only on its own `deck/…` branches.
- For Antigravity, Deck writes `.agents/plugins/deck/` into your project and hides it from Git.

## Develop

```bash
npm test
```

Plain HTML, CSS and JavaScript in Electron. No build step. See [ROADMAP.md](ROADMAP.md).

## Licence

MIT. The name, logo and third-party marks are excluded: see [NOTICE.md](NOTICE.md).
