# Security

## What the board can reach

- **It reads** its own rosters and phases, plus the slots and lease folders
  you configure. It writes only its own rosters and phases.
- **It serves** one page and one JSON endpoint on 127.0.0.1. It refuses any
  request whose `Host` header isn't `127.0.0.1` or `localhost`, so a web page
  in your browser can't read the board through DNS rebinding.
- **It sends nothing** anywhere. The page loads no outside scripts, fonts or
  images.

The JSON does carry session titles, notes, labels and checkout paths. Anything
running on your machine can read it, as it could read the files themselves.

## Reporting a problem

Please report security problems privately through
[GitHub's private vulnerability reporting](https://github.com/markg-05/session-board/security/advisories/new)
rather than in a public issue. I'll reply as soon as I can.
