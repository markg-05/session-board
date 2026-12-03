<div align="center">

<img src="docs/images/demo.gif" width="880" alt="Session board: little clay characters with hats walk between a doorstep, Xcode benches with a queue, a database well, a study and a garden as their sessions change state; clicking one zooms into the sessions it started">

# Session board

**A tiny animated village that shows what your Claude Code sessions are up to.**

It finds every orchestrator on your machine and shows who's working, who's stuck
in line, who's holding the database, and who's waving at you from the doorstep.
Click a session to zoom into the sessions it started.

[![test](https://github.com/markg-05/session-board/actions/workflows/test.yml/badge.svg)](https://github.com/markg-05/session-board/actions/workflows/test.yml)
![node >= 20](https://img.shields.io/badge/node-%E2%89%A5%2020-3c873a)
![zero dependencies](https://img.shields.io/badge/dependencies-0-2f7fd6)
[![MIT license](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

[Quick start](#quick-start) ·
[How it works](#how-it-works) ·
[Shared resources](#shared-resources) ·
[Commands](#commands) ·
[Roadmap](#roadmap)

</div>

---

## Why

Start one Claude Code session that fans out into eight, and things pile up
quietly:
- two sessions hold the only build slots;
- four wait in line for half an hour;
- three hold the shared database while another waits to reset it;
- the one that actually needs you is buried in a sidebar.

Session board turns that into a small scene you can leave open in a browser
tab, or in the Claude desktop app's browser pane. Every session is a character
with its own hat, and where it stands tells you what it's doing.

## The village

| | Place | Who's there |
| :-: | --- | --- |
| 🏠 | **Doorstep** | Sessions waiting for you. They wave, the door lights up, and the tab title counts them. |
| 📚 | **Study** | Sessions that are working. |
| 🔨 | **Workshop** | One bench per build slot, and the line of sessions waiting for one. |
| 🪣 | **Well** | Sessions holding a shared lease, such as a local database, and anyone waiting to reset it, bucket in hand. |
| 💤 | **Nap corner** | Sessions in the middle of a turn that have gone quiet. |
| 🌳 | **Garden** | Finished: done, ready for review, or idle. |

Every scene has a session in charge:
- The orchestrator wears a crown, and everyone else keeps the same hat wherever
  you see them.
- A session that started sessions of its own has a few tiny followers. Click it
  to zoom in, and use the trail at the top to come back out.

Tabs along the top group the orchestrators by project, with a count of who's
waiting for you in each.

Some smaller touches:
- An hourglass appears over anyone who has waited too long.
- A dashed ghost stands at a bench or the well when its holder is busy somewhere
  else, so you can see who's really blocking a reset.
- Anyone else on the machine holding a shared resource shows up as a grey
  stranger.
- The list under the scene says the same thing in plain words, with links to
  pull requests.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" width="880" alt="The board in the middle of a pile-up: tabs for two projects, one session waving at the doorstep, two at the Xcode benches, four in line, one waiting by the well with a bucket while three ghosts hold the database, and the crowned orchestrator at its desk">
</picture>

It works in light and dark, follows `prefers-reduced-motion`, and fits a narrow
window as well as a wide one.

## Quick start

```bash
git clone https://github.com/markg-05/session-board.git
cd session-board
npm run demo      # a made-up night of sessions at http://127.0.0.1:7421
```

There's nothing to install. Session board has no dependencies and needs
Node 20 or later.

To watch your own sessions, put the command on your `PATH` and start it:

```bash
ln -s "$PWD/bin/session-board" ~/.local/bin/session-board
session-board serve      # http://127.0.0.1:7420
```

That's all. There's nothing to set up per session.

## How it works

```mermaid
flowchart LR
  app[("Claude app's<br/>session records")] --> serve
  locks["Your lock scripts"] -- write --> folders[("Slots and lease folders")]
  folders --> serve["session-board serve<br/>127.0.0.1"]
  child["A session, optionally"] -- "session-board phase building" --> phases[("Reported phases")]
  phases --> serve
  serve -- "/api/state every 3 s" --> tab["Browser tab"]
```

**Finding sessions.** The Claude desktop app keeps a small record of every Code
session on your Mac. From those records the board reads each session's:
- parent;
- project and worktree;
- last activity;
- status after its last turn.

From the parents it builds a family tree per orchestrator. From the activity and
status it places each character:

- **The study:** a turn is running.
- **The doorstep:** the turn ended and the session is asking you something.
- **The garden:** the turn ended and nothing is needed (done, ready for review,
  or idle).
- **The nap corner:** a turn is running but nothing has happened in 10 minutes.

**Shared resources.** If you point the board at the folders your lock scripts
write, it places sessions at the benches, in the line and at the well. It
matches them by checkout folder name, which for a worktree is the same as the
worktree name. See [below](#shared-resources).

**Finer detail (optional).** The app's records can't tell reading from building
from running a simulator. A session can say so itself:

```bash
session-board phase building "unit tests for the login fix"
```

The phase is one of `reading`, `queued`, `building`, `simulator`,
`waiting-for-user`, `implementing` or `done`. The note is optional. A phase
reported during the current turn adds that detail. A phase reported earlier
than that is ignored.

> [!TIP]
> In an orchestrator's brief to each child, add: *"When your phase changes, run
> `session-board phase <phase> "<short note>"` from your checkout."*

<details>
<summary><b>Not using the desktop app?</b> Rosters work anywhere.</summary>

A parent can list its children by hand, and the board shows them as a
**Rosters** tab:

```bash
session-board roster add --board night-run --id job-1 --label fix-login-4f2a9e \
  --title "Fix the login timeout" --badge bell
session-board serve --board night-run
```

- `--label` is the child's checkout folder name.
- `--badge` picks a hat: `bell`, `keypad`, `camera`, `note`, `star`, `heart`,
  `leaf`, `moon`, `flower`, `key`, `flag`, `crown`, `bolt`, `sun` or `drop`.
- On a roster board, each child's own `phase` reports decide where it stands.

</details>

## Shared resources

The board is most useful when sessions compete for something. Point it at the
lock folders your scripts already write, in `~/.config/session-board/config.json`:

```json
{
  "resources": {
    "slots": { "name": "Xcode benches", "dir": "~/Library/Caches/my-app-xcode-queue", "project": "~/code/my-app" },
    "lease": { "name": "Database", "dir": "~/Library/Caches/my-app-db-lease", "project": "~/code/my-app" }
  }
}
```

Each resource is optional. With a `project`, a resource appears only in that
project's scenes. The folders are plain files, so any shell script can write
them.

<details>
<summary><b>Slots folder:</b> a fixed number of exclusive slots and a line of waiters</summary>

```text
slots                  the slot count (default 2)
slot-<n>/pid           the holder's pid
slot-<n>/owner         <label> pid <pid> since HH:MM:SS: <command>
waiting-<pid>          the same line, for a run waiting for a slot
```

</details>

<details>
<summary><b>Lease folder:</b> shared holds and one exclusive reset</summary>

```text
holds/<label>          line 1: the holder's checkout   line 2: since HH:MM:SS: <reason>
resetting              line 1: the pid                 line 2: <label> since HH:MM:SS, from <checkout>
last-reset             <date> <time> by <label> from <checkout> (<branch>)
```

</details>

## What the board trusts

What's on disk wins over what a session says about itself:

- **Slots.** A session holding a slot stands at that bench, whatever else is
  true.
- **The line.** A waiter record puts a session in line. If your queue doesn't
  write waiter records, a session that reports `queued` is believed while every
  bench is busy.
- **The well.** A hold puts a session at the well. A pending reset puts it
  beside the well with a bucket.
- **The doorstep.** A session waiting for you goes to the doorstep even if it
  holds something. What it holds stays marked by its ghost.
- **Shared folders.** When several sessions work in the same folder (the main
  checkout, say), whatever is held from that folder is shown on one of them,
  the orchestrator if it's among them, and the board says so.
- **Dead entries.** Holders whose process has died, and holds whose checkout is
  gone, are ignored, the same entries your lock scripts would clean up.

## Commands

| Command | What it does |
| --- | --- |
| `session-board serve [--port N] [--scene ID \| --board B]` | Serve the board on 127.0.0.1 |
| `session-board list` | Print every project, orchestrator and family tree |
| `session-board phase [--id ID] PHASE [note...]` | Report this checkout's phase |
| `session-board snapshot [--scene ID \| --board B]` | Print the JSON the page reads |
| `session-board roster add --board B --id ID --title T --label L [--badge W]` | Add or update a child on a roster board |
| `session-board roster remove --board B --id ID` | Take one child off |
| `session-board roster clear --board B` | Remove the whole board |
| `session-board roster list [--board B]` | Show rosters and the latest phases |

Settings:

| What | Default | Override |
| --- | --- | --- |
| Config file | `~/.config/session-board/config.json` | `SESSION_BOARD_CONFIG` |
| Claude app session records | `~/Library/Application Support/Claude/claude-code-sessions` | `SESSION_BOARD_CLAUDE_DIR`, or `"claudeSessions"`: a folder, `true`, or `false` to turn it off |
| Rosters and reported phases | `~/Library/Caches/session-board` | `SESSION_BOARD_DIR` or `"stateDir"` |
| Slots folder | none | `SESSION_BOARD_SLOTS_DIR` (`""` turns it off) |
| Lease folder | none | `SESSION_BOARD_LEASE_DIR` (`""` turns it off) |
| Quiet after | 600 seconds | `SESSION_BOARD_STALE_SECONDS` or `"staleSeconds"` |
| Port | 7420 | `--port` or `"port"` |
| Page refresh | 3 seconds | `?poll=<ms>` on the page URL |

Each scene has its own address, such as `http://127.0.0.1:7420/#local_1a2b3c`,
so you can bookmark one orchestrator.

## Privacy and security

- **Local.** It listens on 127.0.0.1 only, and it refuses requests addressed to
  any other host name, so other websites can't read it.
- **Minimal.** From the app's session records it copies out only a session's
  title, ids, folder, branch, timestamps, status summary and pull request
  numbers. Nothing else is read into memory or served.
- **Read-only.** It never writes to the app's records or to your lock folders.
- **Self-contained.** The page loads nothing from the internet.

[SECURITY.md](SECURITY.md) has the details.

## FAQ

**Does it need the Claude desktop app?**
Finding sessions on its own does, because it reads the app's records. Without
the app, rosters and `session-board phase` work anywhere a shell command does.

**What if an app update changes the record format?**
Everything that reads it lives in [`src/claude.mjs`](src/claude.mjs), with its
own tests. Anything it can't make sense of is skipped rather than crashing the
board, and rosters keep working.

**How does it know a session is working?**
The app keeps no "working" flag, so the board reads hints instead. Replies
written since the last after-turn summary mean a turn is running. A turn that
started on your message moments ago counts too. Anything that has looked
mid-turn for hours is treated as left behind.

**Does it work on Linux?**
Rosters and resources do. Set `SESSION_BOARD_DIR` or `"stateDir"`, since the
default folders are macOS-style.

**Can I click something to release a hold?**
No, on purpose. The board only shows things. Releasing and resetting stay with
the scripts that own them.

## Roadmap

- [x] Find sessions on their own from the Claude desktop app's records.
- [x] Tabs for each project and each orchestrator on the machine.
- [x] Click a session that has its own children to zoom into them.
- [ ] A notification when someone starts waiting for you.
- [ ] Cloud sessions.
- [ ] More kinds of shared resource.

Ideas are welcome: open an issue.

## Contributing

Bug reports, ideas and pull requests are all welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md) to get set up. In short: `npm test`,
`npm run demo`, no dependencies, and original art only.

## License

[MIT](LICENSE) © Mark George

Session board is an independent project and isn't affiliated with or endorsed
by Anthropic. Claude and Claude Code are trademarks of Anthropic.
