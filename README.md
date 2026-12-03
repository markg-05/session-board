<div align="center">

<img src="docs/images/demo.gif" width="880" alt="Session board: little clay characters with hats walk between a doorstep, two Xcode benches with a queue, a database well, a study and a garden as their sessions change state">

# Session board

**A tiny animated village that shows what your Claude Code sessions are up to.**

See who's building, who's stuck in line, who's holding the database, and who's
waving at you from the doorstep, all at a glance.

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
| 🔨 | **Workshop** | One bench per build slot, and the line of sessions waiting for one. |
| 🪣 | **Well** | Sessions holding a shared lease, such as a local database, and anyone waiting to reset it, bucket in hand. |
| 📚 | **Study** | Sessions reading or implementing. |
| 💤 | **Nap corner** | Sessions that have gone quiet. |
| 🌳 | **Garden** | Done, with a cup of tea. |

Some smaller touches:
- An hourglass appears over anyone who has waited too long.
- A dashed ghost stands at a bench or the well when its holder is busy somewhere
  else, so you can see who is really blocking a reset.
- Anyone holding a resource who isn't on your board shows up as a grey
  stranger.
- The list under the scene says the same thing in plain words.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" width="880" alt="The board in the middle of a pile-up: one session waving at the doorstep, two at the Xcode benches, four in line, and one waiting by the well with a bucket while three ghosts hold the database">
</picture>

It works in light and dark, follows `prefers-reduced-motion`, and fits a narrow
window as well as a wide one.

## Quick start

Watch a scripted pile-up play out first:

```bash
git clone https://github.com/markg-05/session-board.git
cd session-board
npm run demo      # then open http://127.0.0.1:7421
```

There's nothing to install. Session board has no dependencies and needs
Node 20 or later.

To use it for real, put the command on your `PATH`:

```bash
ln -s "$PWD/bin/session-board" ~/.local/bin/session-board
```

## How it works

```mermaid
flowchart LR
  parent["Parent session"] -- "roster add" --> state[("Rosters and phases")]
  child["Child sessions"] -- "phase building" --> state
  locks["Your lock scripts"] -- write --> folders[("Slots and lease folders")]
  state --> serve["session-board serve<br/>127.0.0.1"]
  folders --> serve
  serve -- "/api/state every 3 s" --> tab["Browser tab"]
```

### 1. The parent lists its children

```bash
session-board roster add --board night-run --id local_1a2b3c --label fix-login-4f2a9e \
  --title "Fix the login timeout" --badge bell
```

- `--label` is the folder name of the child's checkout. For a git worktree,
  that's the worktree name.
- `--badge` picks a hat: `bell`, `keypad`, `camera`, `note`, `star`, `heart`,
  `leaf`, `moon`, `flower`, `key`, `flag`, `crown`, `bolt`, `sun` or `drop`.
  Any other word gets a coloured beanie. A hat never changes, so give each
  child its own.

### 2. Each child reports its phase

```bash
session-board phase building "unit tests for the login fix"
```

- The phase is one of `reading`, `queued`, `building`, `simulator`,
  `waiting-for-user`, `implementing` or `done`. The note is optional.
- The child finds its own roster entry from the folder it runs in.
- Each report also counts as a heartbeat.

> [!TIP]
> With Claude Code, put the line in each child's brief: *"Whenever your phase
> changes, run `session-board phase <phase> "<short note>"` from your
> checkout."*

### 3. Open the board

```bash
session-board serve --board night-run    # http://127.0.0.1:7420
```

## Shared resources

The board is most useful when sessions compete for something. Point it at the
lock folders your scripts already write, in `~/.config/session-board/config.json`:

```json
{
  "resources": {
    "slots": { "name": "Xcode benches", "dir": "~/Library/Caches/my-app-xcode-queue" },
    "lease": { "name": "Database", "dir": "~/Library/Caches/my-app-db-lease" }
  }
}
```

Each resource is optional. A place appears only when its resource is
configured. The folders are plain files, so any shell script can write them.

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

- **Slots.** A session holding a slot stands at that bench, whatever it last
  reported.
- **The line.** A waiter record puts a session in line. If your queue doesn't
  write waiter records, a session that reports `queued` is believed while every
  bench is busy.
- **The well.** A hold puts a session at the well. A pending reset puts it
  beside the well with a bucket.
- **The doorstep.** `waiting-for-user` always goes to the doorstep. Anything
  the session also holds stays marked by its ghost.
- **Going quiet.** A phase older than 10 minutes counts as quiet, unless a
  running process proves the session is still busy. Quiet sessions nap.
- **Dead entries.** Holders whose process has died, and holds whose checkout is
  gone, are ignored, the same entries your lock scripts would clean up.

## Commands

| Command | What it does |
| --- | --- |
| `session-board roster add --board B --id ID --title T --label L [--badge W]` | Add or update a child on board `B` |
| `session-board roster remove --board B --id ID` | Take one child off |
| `session-board roster clear --board B` | Remove the whole board |
| `session-board roster list [--board B]` | Show rosters and the latest phases |
| `session-board phase [--id ID] PHASE [note...]` | Report this checkout's phase |
| `session-board serve [--board B] [--port N]` | Serve the board on 127.0.0.1 |
| `session-board snapshot [--board B]` | Print the JSON the page reads |

Settings:

| What | Default | Override |
| --- | --- | --- |
| Config file | `~/.config/session-board/config.json` | `SESSION_BOARD_CONFIG` |
| Rosters and phases | `~/Library/Caches/session-board` | `SESSION_BOARD_DIR` or `"stateDir"` |
| Slots folder | none | `SESSION_BOARD_SLOTS_DIR` (`""` turns it off) |
| Lease folder | none | `SESSION_BOARD_LEASE_DIR` (`""` turns it off) |
| Quiet after | 600 seconds | `SESSION_BOARD_STALE_SECONDS` or `"staleSeconds"` |
| Port | 7420 | `--port` or `"port"` |
| Page refresh | 3 seconds | `?poll=<ms>` on the page URL |

## Privacy and security

- **Local.** It listens on 127.0.0.1 only, and it refuses requests addressed to
  any other host name, so other websites can't read it.
- **Read-only.** It never writes to the folders it watches.
- **Self-contained.** The page loads nothing from the internet.

[SECURITY.md](SECURITY.md) has the details.

## FAQ

**Does it need the Claude desktop app?**
No. Anything that can run a shell command can report a phase, including
Claude Code in a terminal, the desktop app, or your own scripts. The desktop
app's browser pane is just a handy place to keep the board open.

**Does it work on Linux?**
It should. The default folders are macOS-style, so set `SESSION_BOARD_DIR` or
`"stateDir"` and point the resources wherever your scripts write.

**Can I click something to release a hold?**
No, on purpose. The board only shows things. Releasing and resetting stay with
the scripts that own them.

## Roadmap

- [ ] Find sessions on their own from the Claude desktop app's local session
  records: parents, projects, worktrees and status. No roster needed.
- [ ] Tabs for each project and each orchestrator on the machine.
- [ ] Click a session that has its own children to zoom into them.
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
