# Changelog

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
