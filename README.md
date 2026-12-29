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
- **Explanations.** Select code in a terminal or a diff and press Explain. An agent you already have
  explains it at the depth you choose, and answers follow-up questions.

## Status

Early. Expect rough edges.

- Works: the three terminals, the shared room, planning, parallel tasks, and combine, test and merge.
  Merging is tested with stand-in agents.
- Used on macOS only. There are Windows and Linux downloads, but nobody has run Deck there yet.
- Nothing is signed or notarized, so macOS and Windows warn you before opening it.
- Not proven yet: a full run finishing with all three real agents, or that three agents beat one.

## Download

Get Deck for Mac, Windows or Linux from [the website](https://paulxg12.github.io/deck-app/#download) or
[GitHub](https://github.com/paulxg12/deck-app/releases/latest). You also need Git and whichever of
`claude`, `codex` and `agy` you use, signed in.

## Run it from source

You need Node 22 or newer, Git, and whichever of `claude`, `codex` and `agy` you use.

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
- Your test command runs on your computer with your permissions, on code the agents wrote. Read the diff first.
- Explain sends only the code in its box and your question, to the agent you pick. Deck stops if it
  sees something shaped like a key or password, but it can miss some. The agent runs in an empty folder:
  Claude Code with no tools, Codex and Antigravity in their read-only or plan modes.
- For Antigravity, Deck writes `.agents/plugins/deck/` into your project and hides it from Git.

## Develop

```bash
npm test
```

`npm run dist` builds an installer for the system you run it on. Build the Linux package on Linux: one
made on a Mac has no working terminal.

Plain HTML, CSS and JavaScript in Electron. No build step. See [ROADMAP.md](ROADMAP.md).

## Licence

MIT. The name, logo and third-party marks are excluded: see [NOTICE.md](NOTICE.md).
