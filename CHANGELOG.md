# Changelog

## 0.2.0 — 2026-12-03

### Finds your sessions by itself

- Reads the Claude desktop app's own session records, so no roster or per-session
  setup is needed. It keeps only a handful of fields and re-reads a record only
  when it changes.
- Tabs group every orchestrator on the machine by project, with a count of who's
  waiting for you.
- The orchestrator wears a crown. A session that started sessions of its own has
  tiny followers; click it to zoom in, and use the trail at the top to come back.
- Hats stay the same at every zoom level.
- A session's place now comes from the app: working (study), asking you
  something (doorstep), finished, ready for review or idle (garden), or working
  but quiet (nap corner).
- `session-board phase` works without a roster and adds detail to the current
  turn.
- A resource can be tied to a `project`, so it only appears in that project's
  scenes.
- When several sessions share a checkout folder, what's held from it shows on
  one of them, the orchestrator first, rather than on all of them.
- New `session-board list` prints every project and family tree.
- `serve` and `snapshot` take `--scene <session id>`.
- The demo is now a made-up night across two projects, with a session that has
  children of its own.

## 0.1.0 — 2026-12-03

The first release.

### The scene

- Sessions are characters with fixed hats. They stand at a doorstep (waiting
  for you), a desk, a nap corner (quiet) or a garden (done).
- An optional **slots** resource adds a workshop, with a bench per slot and a
  line of waiting sessions.
- An optional **lease** resource adds a well, with its holders and anyone
  waiting to reset it.
- Characters walk between places. Holders who are somewhere else show as
  dashed ghosts at the bench or well they hold.
- An hourglass marks long waits. The tab title counts who needs you.
- Light and dark themes, reduced motion, and a layout that works from phone
  width to a wide window.

### The command

- `roster add | remove | clear | list` for the parent session.
- `phase <phase> [note]` for each child.
- `serve` and `snapshot`.

### Under the hood

- One Node command with no packages and one self-contained HTML page.
- It listens on 127.0.0.1 only and never writes to the folders it watches.
