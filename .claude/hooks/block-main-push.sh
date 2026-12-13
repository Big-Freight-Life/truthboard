#!/usr/bin/env bash
# PreToolUse hook (Bash): agents never push to main or merge pull requests.
# Merges go through scripts/merge.sh, run by a person at their own terminal (see AGENTS.md).
# Reads the hook payload on stdin; exit 2 blocks the command and shows the reason to Claude.
set -uo pipefail
cmd="$(jq -r '.tool_input.command // ""' 2>/dev/null)"
[ -z "$cmd" ] && exit 0
block() { echo "Blocked by .claude/hooks/block-main-push.sh: $1. Push to a claude/ branch and open a pull request; a person merges with scripts/merge.sh." >&2; exit 2; }

# Look at commands, not at quoted text (commit messages, PR bodies): drop quoted strings, then check each command
# between ; & | and newlines. A quoted ref slips past this layer; the git pre-push guard still refuses it.
bare="$(printf '%s' "$cmd" | sed -E "s/'[^']*'//g; s/\"[^\"]*\"//g")"
gitseg='^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*git\b'
while IFS= read -r seg || [ -n "$seg" ]; do
  printf '%s' "$seg" | grep -Eq "$gitseg" || continue
  if printf '%s' "$seg" | grep -Eq '[[:space:]]push\b'; then
    if printf '%s' "$seg" | grep -Eq '(^|[[:space:]:+])(refs/heads/)?main([[:space:]]|$)|[[:space:]]--(all|mirror)\b'; then
      block "git push to main"
    fi
  fi
  # Changing or unsetting the hooks path disables the pre-push guard; reading it is fine.
  if printf '%s' "$seg" | grep -Eq 'core\.hooksPath'; then
    if printf '%s' "$seg" | grep -Eq -- 'core\.hooksPath=|--unset|--replace-all|--add|core\.hooksPath[[:space:]]+[^-[:space:]]'; then
      block "changing core.hooksPath disables the pre-push guard"
    fi
  fi
done < <(printf '%s' "$bare" | tr ';' '\n' | tr '&' '\n' | tr '|' '\n')
# Skipping git hooks
printf '%s' "$bare" | grep -Eq '(^|[[:space:]])--no-verify\b' && block "--no-verify skips the pre-push guard"
# Merging pull requests
printf '%s' "$bare" | grep -Eq '(^|[;&|[:space:]])gh[[:space:]]+pr[[:space:]]+merge\b' && block "gh pr merge"
printf '%s' "$cmd" | grep -Eq 'gh[[:space:]]+api\b.*pulls/[0-9]+/merge' && block "merging a pull request through the GitHub API"
printf '%s' "$cmd" | grep -Eq 'api\.github\.com/repos/[^[:space:]]+/(pulls/[0-9]+/merge|merges)\b' && block "merging through the GitHub API"
exit 0
