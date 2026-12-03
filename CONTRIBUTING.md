# Contributing

Thanks for wanting to help the villagers. Issues, ideas and pull requests are
all welcome.

## Getting set up

```bash
git clone https://github.com/markg-05/session-board.git
cd session-board
npm test        # Node's own test runner, nothing to install
npm run demo    # a looping eight-session pile-up at http://127.0.0.1:7421/
```

There are no dependencies, so there's no `npm install` step.

## How the code is laid out

| Path | What it does |
| --- | --- |
| `bin/session-board` | The command. It just calls `src/cli.mjs`. |
| `src/cli.mjs` | `roster`, `phase`, `serve` and `snapshot`. |
| `src/config.mjs` | The config file and environment overrides. |
| `src/claude.mjs` | The only code that knows the Claude app's session record format. |
| `src/scenes.mjs` | Family trees, projects, hats, and how the app's status becomes a phase. |
| `src/sources.mjs` | Readers for rosters and phases, and for the slots and lease folders. |
| `src/derive.mjs` | Where each session stands, and why. Most behaviour changes land here. |
| `src/server.mjs` | The 127.0.0.1 server: the page and `/api/state`. |
| `web/board.html` | The whole page, with its CSS, JavaScript and SVG characters inline. |
| `demo/demo.mjs` | A made-up night of sessions: fake app records, slots and a lease, in a temporary folder. |
| `test/` | `node:test` suites. |

## Ground rules

These keep the board easy to trust and easy to run:

- **No dependencies.** The board uses Node's standard library and nothing else.
  The page loads nothing from the network.
- **Read-only.** The board never writes to the folders it watches or to the
  Claude app's records. Its own rosters and phases are the only files it writes.
- **Least data.** `src/claude.mjs` copies out only the fields the board shows.
  Add a field only when the page needs it.
- **Local only.** The server binds to 127.0.0.1 and refuses requests addressed
  to any other host name.
- **Original art.** Characters, props and places are drawn in this repo's own
  style. Please don't trace or copy existing characters or game art.
- **Motion with a fallback.** Anything that moves also has a still version
  under `prefers-reduced-motion`. New colours need light and dark values.

## Tests

Add a test when you change a rule in `src/derive.mjs` or `src/scenes.mjs`, a
reader in `src/claude.mjs` or `src/sources.mjs`, or the command line. Tests must
never read the real Claude app folder. Point `SESSION_BOARD_CLAUDE_DIR` at a
temporary one. Look and feel is checked by eye with
`npm run demo`. Please try light and dark, and a narrow window (about 430px) as
well as a wide one.

## Pull requests

Keep each pull request to one idea. Say what you changed and how you checked
it, and include a screenshot if the page looks different.
