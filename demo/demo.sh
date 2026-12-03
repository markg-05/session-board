#!/bin/bash
# demo.sh: play an eight-session pile-up on a throwaway board. It points the
# board's state, slots and lease folders at a temporary directory and ignores
# your config, so real folders are never read or written.
#
#   demo/demo.sh [--port N]      # set up, serve, play the steps in a loop; Ctrl-C cleans up
#   demo/demo.sh setup <dir>     # just the pile-up, in <dir>
#   demo/demo.sh step <dir> 1|2|3
#   demo/demo.sh teardown <dir>
#
# The pile-up: two sessions at the benches, four in line (one only by its own
# report and gone quiet), three holding the database, one waiting to reset it,
# and one waiting for you.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

use_dir() {
  D="$1"
  export SESSION_BOARD_DIR="$D/board" SESSION_BOARD_LEASE_DIR="$D/lease" SESSION_BOARD_SLOTS_DIR="$D/queue" \
    SESSION_BOARD_CONFIG="$D/config.json"
  mkdir -p "$D/board" "$D/lease/holds" "$D/queue" "$D/checkouts"
  echo '{ "resources": { "slots": { "name": "Xcode benches" }, "lease": { "name": "Database" } } }' > "$D/config.json"
}
T0=$(date +%s)
ago() { echo $((T0 - $1 * 60)); }                                        # epoch, N minutes ago
stamp() { touch -t "$(date -r "$(ago "$2")" +%Y%m%d%H%M.%S)" "$1"; }      # backdate a file
hms() { date -r "$(ago "$1")" +%H:%M:%S; }
board() { "$ROOT/bin/session-board" "$@" 2>/dev/null; }
sleeper() { nohup sleep 86400 >/dev/null 2>&1 & echo $! >> "$D/pids"; echo $!; }

# say <label> <minutes since the phase began> <minutes since last heard> <phase> [note]
say() {
  local label="$1" since="$2" heard="$3"; shift 3
  SESSION_BOARD_LABEL="$label" SESSION_BOARD_NOW="$(ago "$since")" board phase "$@"
  [ "$heard" = "$since" ] || SESSION_BOARD_LABEL="$label" SESSION_BOARD_NOW="$(ago "$heard")" board phase "$@"
}
# slot <n> <label> <pid> <minutes ago> <command>
slot() {
  mkdir -p "$D/queue/slot-$1"; echo "$3" > "$D/queue/slot-$1/pid"
  echo "$2 pid $3 since $(hms "$4"): $5" > "$D/queue/slot-$1/owner"; stamp "$D/queue/slot-$1/owner" "$4"
}
free() { [ -f "$D/queue/slot-$1/pid" ] && kill "$(cat "$D/queue/slot-$1/pid")" 2>/dev/null; rm -rf "$D/queue/slot-$1"; }
waiter() { local f="$D/queue/waiting-$3"; echo "$2 pid $3 since $(hms "$1"): sh -c scripts/build.sh" > "$f"; stamp "$f" "$1"; }
hold() {
  mkdir -p "$D/checkouts/$1"
  printf '%s\n%s\n' "$D/checkouts/$1" "since $(hms "$2"): $3" > "$D/lease/holds/$1"; stamp "$D/lease/holds/$1" "$2"
}
release() { rm -f "$D/lease/holds/$1"; }
pid_of() { cat "$D/pid-$1"; }

setup() {
  use_dir "$1"
  teardown_state
  echo 2 > "$D/queue/slots"
  local roster=(
    "demo-a bell demo-checkout-fix Checkout flow fix"
    "demo-b keypad demo-login-screen Login screen"
    "demo-c camera demo-photo-upload Photo upload"
    "demo-d note demo-notes-editor Notes editor"
    "demo-e star demo-ratings Ratings widget"
    "demo-f leaf demo-onboarding-copy Onboarding copy"
    "demo-g heart demo-push-alerts Push notifications"
    "demo-h moon demo-pricing-copy Pricing page wording"
  )
  for r in "${roster[@]}"; do
    read -r id badge label title <<< "$r"
    SESSION_BOARD_NOW="$(ago 45)" board roster add --board demo --id "$id" --badge "$badge" --label "$label" --title "$title"
  done
  for l in a b c d f g; do sleeper > "$D/pid-$l"; done

  slot 1 demo-checkout-fix "$(pid_of a)" 6 "sh -c scripts/build.sh; scripts/test.sh"
  say demo-checkout-fix 6 6 building unit tests for the checkout fix
  hold demo-checkout-fix 40 "testing checkout against seeded carts"

  slot 2 demo-login-screen "$(pid_of b)" 9 "sh -c xcrun simctl boot 659E; while [ -f sim-hold ]; do sleep 5; done"
  say demo-login-screen 14 14 implementing tightening the session timeout

  waiter 31 demo-photo-upload "$(pid_of c)"
  say demo-photo-upload 31 2 queued for the upload tests
  hold demo-photo-upload 35 "seeded photos for the upload tests"

  waiter 24 demo-notes-editor "$(pid_of d)"
  say demo-notes-editor 24 3 queued

  say demo-ratings 18 18 queued   # its checkout has the old xcode-queue.sh: no waiter record, and it has gone quiet

  waiter 6 demo-onboarding-copy "$(pid_of f)"
  say demo-onboarding-copy 12 5 reading the onboarding screens

  printf '%s\n%s\n' "$(pid_of g)" "demo-push-alerts since $(hms 11), from $D/checkouts/demo-push-alerts" > "$D/lease/resetting"
  stamp "$D/lease/resetting" 11
  say demo-push-alerts 20 1 implementing needs a fresh seed for the new migration

  say demo-pricing-copy 7 7 waiting-for-user Which pricing wording do you prefer?
  hold demo-pricing-copy 28 "checking plans against seeded prices"
}

step() {
  use_dir "$1"
  case "$2" in
    1) # the checkout build finishes but keeps its hold; photos gets bench 1; you answer the pricing question
      free 1
      say demo-checkout-fix 0 0 done tests green, PR open
      rm -f "$D/queue/waiting-$(pid_of c)"; slot 1 demo-photo-upload "$(pid_of c)" 0 "sh -c scripts/build.sh"
      say demo-photo-upload 0 0 building
      say demo-pricing-copy 0 0 implementing applying the wording you picked ;;
    2) # holders let go, the reset runs, the simulator check ends and notes gets bench 2
      release demo-checkout-fix; release demo-photo-upload; release demo-pricing-copy
      kill "$(pid_of g)" 2>/dev/null; rm -f "$D/lease/resetting"
      echo "$(date '+%Y-%m-%d %H:%M:%S') by demo-push-alerts from $D/checkouts/demo-push-alerts (demo)" > "$D/lease/last-reset"
      say demo-push-alerts 0 0 implementing re-running against the fresh seed
      free 2; say demo-login-screen 0 0 done
      rm -f "$D/queue/waiting-$(pid_of d)"; slot 2 demo-notes-editor "$(pid_of d)" 0 "sh -c scripts/test.sh"
      say demo-notes-editor 0 0 building ;;
    3) # photos and notes finish; onboarding takes a bench; a bench stays free and ratings never claims it
      free 1; say demo-photo-upload 0 0 done
      rm -f "$D/queue/waiting-$(pid_of f)"; slot 1 demo-onboarding-copy "$(pid_of f)" 0 "sh -c scripts/build.sh"
      say demo-onboarding-copy 0 0 building
      free 2; say demo-notes-editor 0 0 done ;;
    *) echo "demo: step is 1, 2 or 3" >&2; exit 2 ;;
  esac
}

teardown_state() {
  [ -f "$D/pids" ] && while read -r p; do kill "$p" 2>/dev/null; done < "$D/pids"
  rm -rf "$D/board" "$D/lease" "$D/queue" "$D/checkouts" "$D/pids" "$D"/pid-*
  mkdir -p "$D/board" "$D/lease/holds" "$D/queue" "$D/checkouts"
}

case "${1:-}" in
  setup) [ -n "${2:-}" ] || exit 2; setup "$2"
    echo "SESSION_BOARD_CONFIG=$D/config.json SESSION_BOARD_DIR=$D/board SESSION_BOARD_LEASE_DIR=$D/lease SESSION_BOARD_SLOTS_DIR=$D/queue" ;;
  step) [ -n "${3:-}" ] || exit 2; step "$2" "$3" ;;
  teardown) [ -n "${2:-}" ] || exit 2; use_dir "$2"; teardown_state; rm -rf "$D" ;;
  ""|--port)
    port="${2:-7421}"
    dir=$(mktemp -d "${TMPDIR:-/tmp}/session-board-demo.XXXXXX")
    setup "$dir"
    "$ROOT/bin/session-board" serve --board demo --port "$port" & server=$!
    trap 'kill $server 2>/dev/null; use_dir "$dir"; teardown_state; rm -rf "$dir"' EXIT
    trap 'exit 130' INT TERM
    pause() { sleep "$1" & wait $!; }   # so Ctrl-C stops the loop at once
    while :; do
      for n in 1 2 3; do pause 14; T0=$(date +%s); step "$dir" "$n"; done
      pause 16; T0=$(date +%s); setup "$dir"
    done ;;
  *) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2 ;;
esac
