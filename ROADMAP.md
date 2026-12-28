# Roadmap

Goal: one request to three agents, and one tested change that only you can merge.

1. **Terminals.** Done. One message reaches all three agents.
2. **Shared room.** Done. A decision posted by one agent is read by another.
3. **Plan and isolate.** Built. Tasks run on separate branches without touching yours. Still to see:
   a full run finishing with all three real agents.
4. **Combine, test, merge.** Built. Finished work merges into a run branch, you read the diff, run your
   test command and press Merge. A conflict or failing test leaves your branch unchanged. Still to see:
   a run with real agents.
5. **Ship.** `npm run dist` builds a DMG, and is set up for Windows and Linux installers. Still to do: run
   Deck on Windows and Linux, and offer a public download. It will be unsigned at first, so your system
   asks you to approve it.

## Rules that stay

Your branch changes only on your click. Never push. No passwords stored. Agents keep their own
permission prompts. Tests for the room and Git handling use stand-ins, so they cost nothing.

## Not in version one

Built-in editor, automatic cross-agent review, resume after crash, other agents, auto-update.
