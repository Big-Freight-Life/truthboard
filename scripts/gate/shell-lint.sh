#!/usr/bin/env bash
# Lint every tracked shell script that ShellCheck supports (bash/sh shebang). zsh scripts are skipped.
set -euo pipefail
command -v shellcheck >/dev/null || { echo "shellcheck is not installed" >&2; exit 2; }
files=()
while IFS= read -r f; do
  head -n1 "$f" | grep -Eq '^#!.*(bash|/sh|env sh)' && files+=("$f")
done < <(git ls-files '*.sh')
[ "${#files[@]}" -gt 0 ] || { echo "no shell scripts found"; exit 0; }
echo "shellcheck ${#files[@]} files"
shellcheck -x -P SCRIPTDIR "${files[@]}"
