# Between the Lines

**Pay down your comprehension debt.** AI writes code faster than anyone can understand it. Between the Lines shows how much of your codebase you actually understand, and helps you close the gap.

![The project brain](docs/brain.png)

*A real project ([findjob](https://github.com/orsmo12/findjob): 722 functions and files, 2,032 connections) with sample progress data.*

## What it does

- **Your project as a brain.** Every cell is a function, file or database table. Cells light up as you understand them.
- **Every line is real.** A connection is drawn only if a specific line of code proves it, and you can see that file and line.
- **Explanation first, then one question.** What it does, why it was built that way, and what the alternative was. A wrong answer does not light the cell.
- **Live sync.** When the code changes, the cells you understood dim, and the new code moves to the front of the queue.
- **Explanations from the source.** The agent that writes the code also writes why, into a separate private repository. Each one is tied to the exact git version of the function it describes.
- **Growth replay.** Watch the project grow, commit by commit, from its git history.

## How it works

| Part | Responsibility |
|---|---|
| `core/` | Parses Python, JavaScript and TypeScript with tree-sitter, builds the connection graph, weighs each part, tracks understanding. No UI or Electron dependency |
| `desktop/engine.ts` | Watches files, reads git history, checks GitHub, decides what to learn next |
| `desktop/ui/` | The 3D brain: three.js, custom shaders, one state texture for all cells |
| `test/` | Runs on Windows and Linux, including live file changes and pushes to a real git remote |

A few decisions worth reading:

- **Functions are compared by normalized body hash**, not by text, so formatting and comments never count as a change.
- **Two sides that never call each other still connect.** A Python job that writes to a table and a web app that reads it are linked through that table.
- **AI output is never trusted.** Explanations must match a schema, cite lines that exist, and have distinct answers, or they are thrown away.
- **Your code stays on your machine** unless you ask Claude for an explanation. Your progress is kept out of git.

## Run it

Needs Node.js 22+ and git.

```
npm install
npm start
```

On Windows you can double-click `start.bat`. Explanations by Claude are optional and use your own [Claude Code](https://code.claude.com/docs) login.

## Status

Early version, in active development. The interface is in Hebrew. Next: stronger checks of understanding, and React support.

Designed and directed by [Or Smolarchik](https://github.com/orsmo12), built with Claude Code.

All rights reserved. No license for reuse yet.
