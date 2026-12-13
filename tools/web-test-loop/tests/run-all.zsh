#!/bin/zsh
# Run every test file in this directory. Exits non-zero if any fails.
HERE="${0:A:h}"
rc=0
for t in "$HERE"/*.test.zsh; do
  print -r -- "== ${t:t}"
  zsh "$t" || rc=1
done
exit $rc
