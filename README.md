# Between the Lines

**Pay down your comprehension debt.** AI writes code faster than anyone can understand it. Between the Lines shows how much of your codebase you actually understand, and helps you close the gap.

![The project brain](docs/brain.png)

*A real project ([findjob](https://github.com/orsmo12/findjob): 722 functions and files, 2,032 connections) with sample progress data.*

<img src="docs/phone.gif" width="640" alt="The phone app: the brain by area, what changed this week, a question, a route, a step-by-step story, a test, and switching projects">

*The phone app on two real projects, [findjob](https://github.com/orsmo12/findjob) and [home-poker](https://github.com/orsmo12/home-poker). The interface and the explanations are in Hebrew, because I built it for myself first. [Video with sound, 43 seconds](docs/phone.mp4).*

## What it does

- **Your project as a brain.** Every cell is a function, file or database table. Cells light up as you understand them.
- **Every line is real.** A connection is drawn only if a specific line of code proves it, and you can see that file and line.
- **A connection tree for every part.** Who uses it, what it relies on, and the exact line that proves each link. Walk from part to part. Every file opens as a tree too: what runs what inside it.
- **Decisions, with evidence.** Why this database, why six agents, and what each choice cost. Every decision quotes the file or commit that proves it, and says so when the reason was never written down.
- **Explanations you can watch.** Route stations come with a short story in steps: one real case with real numbers, drawn on top of the brain. Ben pays Avi 150, and the numbers change when it arrives. After you answer a question, the same story plays out, right or wrong.
- **Understanding is earned over time.** First an explanation and one question. At least a day later, *find the bug*: one real line of the function has been changed, and you point to it. Then again after a week.
- **Debt, with interest.** See how much was built this week, how much of it you understood, and what costs the most to leave open: important code that keeps changing. You can also choose not to learn something.
- **Live sync.** When the code changes, the cells you understood dim, and the new code moves to the front of the queue.
- **Explanations from the source.** The agent that writes the code also writes why, at the end of every coding session, into a separate private repository. One line in the project's Claude instructions turns this on, and the app copies it for you. Each explanation is tied to the exact git version of the function it describes, and a checker rejects ones that no longer match the code.
- **What changed this week comes first.** New code you have not understood yet is the first thing the phone offers.
- **On your phone too.** A small web app with guided routes, questions and *find the bug*. It syncs through a separate branch of your private repository, works offline, and tells you when something is not up to date. Off until you turn it on.
- **Growth replay.** Watch the project grow, commit by commit, from its git history.

## How it works

| Part | Responsibility |
|---|---|
| `core/` | Parses Python, JavaScript and TypeScript with tree-sitter, builds the connection graph, weighs each part, tracks understanding. No UI or Electron dependency |
| `desktop/engine.ts` | Watches files, reads git history, checks GitHub, decides what to learn next |
| `desktop/ui/` | The 3D brain: three.js, custom shaders, one state texture for all cells |
| `look/` | How the brain is drawn. One file for the desktop and the phone, so it is always the same brain |
| `phone/` | The phone app: plain web page, no framework. Same level rules as the desktop (`core/level.ts`) |
| `test/` | Runs on Windows and Linux, including live file changes and pushes to a real git remote |

A few decisions worth reading:

- **Functions are compared by normalized body hash**, not by text, so formatting and comments never count as a change.
- **Two sides that never call each other still connect.** A Python job that writes to a table and a web app that reads it are linked through that table.
- **Planted bugs are fair.** They flip a decision (`and` / `or`, `==` / `!=`), never a boundary you could not know, and never text or comments. Needs no AI.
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

Early version, in active development. The interface is in Hebrew. Next: React support.

Designed and directed by [Or Smolarchik](https://github.com/orsmo12), built with Claude Code.

All rights reserved. No license for reuse yet.
