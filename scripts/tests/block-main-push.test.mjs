// The agent guards: the Claude Code PreToolUse hook (.claude/hooks/block-main-push.sh) and the git pre-push hook
// (.githooks/pre-push). Agents never push to main or merge pull requests; people merge with scripts/merge.sh.
import test from "node:test";
import assert from "node:assert/strict";
// eslint-disable-next-line boundary/no-direct-egress -- runs the local guard scripts against a throwaway git repo; no network access
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const hook = join(root, ".claude/hooks/block-main-push.sh");
const runHook = (command) =>
  spawnSync("bash", [hook], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }), encoding: "utf8" });

test("the hook blocks pushes to main, skipped hooks and pull request merges", () => {
  for (const command of [
    "git push origin main",
    "git push origin HEAD:main",
    "git push -f origin +main",
    "cd x && git push origin refs/heads/main",
    "git -C . push origin main",
    "git push --all",
    "git push origin feature --no-verify",
    "git config core.hooksPath /dev/null",
    "git config --unset core.hooksPath",
    "git -c core.hooksPath=/dev/null push origin claude/x",
    "gh pr merge 22 --squash",
    "gh api -X PUT repos/o/r/pulls/22/merge",
  ]) {
    const r = runHook(command);
    assert.equal(r.status, 2, command);
    assert.match(r.stderr, /Blocked by \.claude\/hooks\/block-main-push\.sh/, command);
  }
});

test("the hook allows branch pushes, pull requests and ordinary commands", () => {
  for (const command of [
    "git push origin claude/slice-sc1",
    "git push -u origin HEAD",
    "git checkout main",
    "git pull origin main",
    "git log --oneline main",
    "gh pr create --base main --title x",
    "npm test",
    "git push origin claude/maintenance",
    "scripts/merge.sh 22",
    "git config core.hooksPath",
    "git config --get core.hooksPath",
    'git commit -qm "guards: agents can\'t push to main" && git push origin claude/x',
    "git add . && git commit -m 'docs: never push to main' && git push -q origin claude/prototype-sales-ideas",
  ]) {
    assert.equal(runHook(command).status, 0, command);
  }
});

test("the git pre-push guard refuses main and allows other branches", () => {
  const dir = mkdtempSync(join(tmpdir(), "prepush-"));
  try {
    const git = (args, cwd = join(dir, "w")) => spawnSync("git", args, { cwd, encoding: "utf8" });
    git(["init", "-q", "--bare", join(dir, "remote.git")], dir);
    git(["clone", "-q", join(dir, "remote.git"), join(dir, "w")], dir);
    git(["config", "core.hooksPath", join(root, ".githooks")]);
    git(["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "a"]);
    assert.notEqual(git(["push", "-q", "origin", "HEAD:main"]).status, 0, "push to main must fail");
    assert.equal(git(["push", "-q", "origin", "HEAD:refs/heads/claude/x"]).status, 0, "push to a claude/ branch works");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
