#!/bin/zsh
# loop.sh against a tiny fake server: start, reuse, stop, generated-file cleanup.
HERE="${0:A:h}"; LOOP="$HERE/../skills/web-test-loop/scripts/loop.sh"
fail=0; ok() { print "  ok   $1"; }; bad() { print "  FAIL $1"; fail=1; }
tmp="$(mktemp -d)"; port=$(( 40000 + RANDOM % 2000 ))
cleanup() { (cd "$tmp" && WTL_PORT=$port zsh "$LOOP" stop >/dev/null 2>&1); rm -rf "$tmp" "/tmp/web-test-loop/${tmp:t}-$port"; }
trap cleanup EXIT
git -C "$tmp" init -q
cat > "$tmp/.web-test-loop.conf" <<CONF
WTL_PORT=$port
WTL_SERVE_CMD='python3 -m http.server \$WTL_PORT'
WTL_READY_TIMEOUT=20
WTL_CLEAN_PATHS=(scratch-out)
CONF
cd "$tmp"
zsh "$LOOP" serve | grep -q "warm at" && ok "serve starts" || bad "serve starts"
pid1="$(<"/tmp/web-test-loop/${tmp:t}-$port/server.pid")"
zsh "$LOOP" serve | grep -q "pid $pid1" && ok "serve reuses the warm server" || bad "reuse"
mkdir scratch-out
zsh "$LOOP" stop | grep -q "stopped" && ok "stop" || bad "stop"
kill -0 "$pid1" 2>/dev/null && bad "process group gone" || ok "process group gone"
[[ -e scratch-out ]] && bad "clean paths removed" || ok "clean paths removed"
exit $fail
