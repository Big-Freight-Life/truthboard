#!/bin/zsh
# Config loading: required values, defaults, and env overriding the file.
HERE="${0:A:h}"; LIB="$HERE/../skills/web-test-loop/scripts/lib/config.zsh"
fail=0; check() { [[ "$2" == "$3" ]] && print "  ok   $1" || { print "  FAIL $1: got '$2' want '$3'"; fail=1; } }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
git -C "$tmp" init -q

# Missing config: exits 2 with a template.
out="$(cd "$tmp" && zsh -c "source '$LIB'" 2>&1)"; rc=$?
check "missing config exits 2" "$rc" 2
[[ "$out" == *"WTL_PORT=3217"* ]] && print "  ok   template printed" || { print "  FAIL template"; fail=1; }

# Defaults and env override.
print 'WTL_PORT=4000\nWTL_SERVE_ENV=(A=1 B=)' > "$tmp/.web-test-loop.conf"
check "port from file" "$(cd "$tmp" && zsh -c "source '$LIB'; print \$WTL_PORT")" 4000
check "env overrides file" "$(cd "$tmp" && WTL_PORT=4100 zsh -c "source '$LIB'; print \$WTL_PORT")" 4100
check "log dir follows port" "$(cd "$tmp" && WTL_PORT=4100 zsh -c "source '$LIB'; print \${WTL_LOG_DIR:t}")" "${tmp:t}-4100"
check "serve env array" "$(cd "$tmp" && zsh -c "source '$LIB'; print \${#WTL_SERVE_ENV}")" 2
check "default e2e cmd" "$(cd "$tmp" && zsh -c "source '$LIB'; print \$WTL_E2E_CMD")" "npx playwright test"
exit $fail
