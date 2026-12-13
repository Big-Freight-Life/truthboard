// eslint-disable-next-line boundary/no-direct-egress -- These tests launch the repository scripts under test.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
const nvmrc = readFileSync(join(repo, ".nvmrc"), "utf8").trim();
const pinnedNpm = (JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { engines: { npm: string } }).engines.npm;
const runtimeMatches = process.versions.node === nvmrc;

function stubDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "tb-stub-"));
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  }
  return dir;
}

function run(cmd: string, args: string[], cwd: string, stubs: string, env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, PATH: `${stubs}:${process.env.PATH}`, ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

// A fake npm: `-v` reports FAKE_NPM_V, `audit` exits FAKE_AUDIT_RC, `outdated` prints FAKE_OUTDATED_OUT and exits FAKE_OUTDATED_RC.
const fakeNpm = `
case "$1" in
  -v) [ "$#" -eq 1 ] || exit 98; echo "\${FAKE_NPM_V}";;
  audit)
    [ "$*" = "audit --audit-level=high --include=prod --include=dev --include=optional --include=peer" ] || { echo "unexpected audit arguments: $*" >&2; exit 98; }
    # npm's effective omit list comes from NODE_ENV and npm_config_omit; an include on the command line wins over it.
    omitted="\${npm_config_omit:-}"; [ "\${NODE_ENV:-}" = production ] && omitted="$omitted,dev"
    for type in prod dev optional peer; do
      case " $* " in *" --include=$type "*) ;; *) case ",$omitted," in *",$type,"*) echo "audit would skip $type dependencies" >&2; exit 97;; esac;; esac
    done
    [ -z "\${FAKE_AUDIT_LOG:-}" ] || echo "$*" >> "$FAKE_AUDIT_LOG"; exit "\${FAKE_AUDIT_RC:-0}";;
  outdated) [ "$*" = "outdated --json" ] || { echo "unexpected outdated arguments: $*" >&2; exit 98; }; printf '%s' "\${FAKE_OUTDATED_OUT:-}"; exit "\${FAKE_OUTDATED_RC:-0}";;
  *) exit 99;;
esac`;

describe.skipIf(!runtimeMatches)("scripts/check-deps.sh", () => {
  const stubs = stubDir({ npm: fakeNpm });
  const check = (env: Record<string, string>) => run("bash", ["scripts/check-deps.sh"], repo, stubs, { FAKE_NPM_V: pinnedNpm, ...env });

  it("passes when nothing is outdated", () => {
    const result = check({});
    expect(result.status, result.out).toBe(0);
  });
  it("reports a newer major outside the pin as informational", () => {
    const report = '{"@types/node":{"current":"24.19.2","wanted":"24.19.2","latest":"26.6.6"}}';
    const result = check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: report });
    expect(result.status, result.out).toBe(0);
    expect(result.out).toContain("info: @types/node current=24.19.2 wanted=24.19.2 latest=26.6.6 (major update outside current pin)");
  });
  it("still reports a newer same-major release for an exact pin", () => {
    const report = '{"vitest":{"current":"5.1.0","wanted":"5.1.0","latest":"5.1.1"}}';
    const result = check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: report });
    expect(result.status, result.out).toBe(0);
    expect(result.out).toContain("vitest current=5.1.0 wanted=5.1.0 latest=5.1.1");
  });
  it("passes and lists a valid outdated report (npm exits 1 for that)", () => {
    const r = check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: '{"left-pad":{"current":"1.0.0","wanted":"1.1.0","latest":"2.0.0"}}' });
    expect(r.status).toBe(0);
    expect(r.out).toContain("left-pad current=1.0.0 wanted=1.1.0 latest=2.0.0");
  });
  it("passes a report where one dependency is outdated in several workspaces (npm emits an array)", () => {
    const row = '{"current":"1.0.0","wanted":"1.1.0","latest":"2.0.0","dependent":"a"}';
    const r = check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: `{"pkg":[${row},${row.replace('"a"', '"b"')}]}` });
    expect(r.status).toBe(0);
    expect(r.out.match(/pkg current=1.0.0 wanted=1.1.0 latest=2.0.0/g)).toHaveLength(2);
  });
  it("fails on an empty array or an array with a malformed entry", () => {
    expect(check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: '{"pkg":[]}' }).status).toBe(1);
    expect(check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: '{"pkg":[{"wanted":"1.0.0","latest":"2.0.0"},{"wanted":"1.0.0"}]}' }).status).toBe(1);
    expect(check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: '{"pkg":[null]}' }).status).toBe(1);
  });
  it("fails when npm outdated itself fails", () => {
    const r = check({ FAKE_OUTDATED_RC: "42" });
    expect(r.status).toBe(1);
    expect(r.out).toContain("npm outdated failed with exit 42");
  });
  it("passes when npm outdated exits 0 with an explicitly empty report", () => {
    expect(check({ FAKE_OUTDATED_RC: "0", FAKE_OUTDATED_OUT: "{}" }).status).toBe(0);
  });
  it("fails when npm outdated exits 1 without a valid, non-empty report", () => {
    const bad = ["", "{}", "[]", "null", "not json", '{"error":{"code":"ENOTFOUND"}}', '{"pkg":42}', '{"pkg":null}', '{"pkg":{}}', '{"pkg":{"wanted":"1.0.0"}}', '{"pkg":{"latest":"2.0.0"}}', '{"pkg":{"wanted":1,"latest":"2.0.0"}}'];
    for (const out of bad) expect(check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: out }).status, JSON.stringify(out)).toBe(1);
  });
  it("fails when the exit code and the report disagree", () => {
    const entry = '{"pkg":{"current":"1.0.0","wanted":"1.0.0","latest":"2.0.0"}}';
    expect(check({ FAKE_OUTDATED_RC: "0", FAKE_OUTDATED_OUT: entry }).status).toBe(1);
  });
  it("runs npm audit once at the high threshold, including every dependency type", () => {
    const log = join(mkdtempSync(join(tmpdir(), "tb-audit-")), "calls.txt");
    expect(check({ FAKE_AUDIT_LOG: log }).status).toBe(0);
    expect(readFileSync(log, "utf8")).toBe("audit --audit-level=high --include=prod --include=dev --include=optional --include=peer\n");
  });
  it("audits development and optional dependencies even when the environment asks npm to omit them", () => {
    expect(check({ NODE_ENV: "production" }).status).toBe(0);
    expect(check({ npm_config_omit: "dev" }).status).toBe(0);
    expect(check({ npm_config_omit: "dev,optional,peer", NODE_ENV: "production" }).status).toBe(0);
  });
  it("fails when the audit finds a problem", () => {
    expect(check({ FAKE_AUDIT_RC: "1" }).status).not.toBe(0);
  });
  it("fails on the wrong npm version", () => {
    const r = check({ FAKE_NPM_V: "1.0.0" });
    expect(r.status).toBe(1);
    expect(r.out).toContain("!= " + pinnedNpm);
  });
});

describe("scripts/codex-review.sh", () => {
  const work = mkdtempSync(join(tmpdir(), "tb-git-"));
  const git = (...a: string[]) => spawnSync("git", a, { cwd: work, encoding: "utf8" });
  git("init", "-q");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
  const base = git("rev-parse", "HEAD").stdout.trim();
  const script = join(repo, "scripts/codex-review.sh");
  // A fake codex: finds `-o <file>` and runs BODY. `read -t` returns 1 on EOF, so a closed stdin is provable.
  // The stub insists on the exact read-only invocation `codex exec -s read-only -o <file> <prompt>`; any other
  // shape (a different sandbox, a missing flag, no prompt) writes a non-CLEAN result and so fails every clean-path test.
  const guard = [
    'args=("$@"); out="${args[4]:-}"; prompt="${args[5]:-}"',
    'if [ "${args[0]:-}" != exec ] || [ "${args[1]:-}" != -s ] || [ "${args[2]:-}" != read-only ] || [ "${args[3]:-}" != -o ] || [ -z "$out" ] || [ -z "$prompt" ] || [ "${#args[@]}" -ne 6 ]; then',
    '  [ -n "$out" ] && echo "BAD CODEX ARGS: $*" > "$out"; exit 0',
    "fi",
  ].join("\n");
  const codexStub = (body: string) => stubDir({ codex: `${guard}\n${body}` });
  const review = (body: string, args: string[] = ["focus", base]) => run("bash", [script, ...args], work, codexStub(body));
  // If argument validation were missing, this stub would report CLEAN (exit 0), so only validation can produce exit 2.
  const ok = 'echo CLEAN > "$out"';

  it("exits 0 only when the first line is exactly CLEAN", () => {
    expect(review('echo CLEAN > "$out"').status).toBe(0);
    expect(review('printf "CLEAN  \\r\\nsome notes\\n" > "$out"').status).toBe(0);
  });
  it("exits 1 for findings and for a malformed CLEAN", () => {
    expect(review('printf "1. P1 bug\\n" > "$out"').status).toBe(1);
    expect(review('echo "C L E A N" > "$out"').status).toBe(1);
    expect(review('echo "clean" > "$out"').status).toBe(1);
    expect(review('echo "NOT CLEAN" > "$out"').status).toBe(1);
    expect(review('printf "\\nCLEAN\\n" > "$out"').status).toBe(1);
  });
  it("invokes codex read-only, with the diff range and the spec in the prompt", () => {
    const rec = join(mkdtempSync(join(tmpdir(), "tb-rec-")), "args.txt");
    const r = review(`printf '%s\\n' "$@" > ${JSON.stringify(rec)}; echo CLEAN > "$out"`);
    expect(r.status).toBe(0);
    const args = readFileSync(rec, "utf8").split("\n");
    expect(args.slice(0, 4)).toEqual(["exec", "-s", "read-only", "-o"]);
    const prompt = args.slice(5).join("\n");
    expect(prompt).toContain(`git diff ${base}..HEAD`);
    expect(prompt).toContain("docs/superpowers/specs/2026-11-05-truthboard-design.md");
    expect(prompt).toContain("Focus: focus.");
    expect(prompt).toContain("Do not modify files.");
  });
  it("exits 2 when codex fails or writes nothing", () => {
    expect(review("exit 3").status).toBe(2);
    expect(review(': > "$out"').status).toBe(2);
  });
  it("exits 2 for missing, extra or empty arguments and an unknown base", () => {
    expect(review(ok, []).status).toBe(2);
    expect(review(ok, ["focus"]).status).toBe(2);
    expect(review(ok, ["focus", base, "extra"]).status).toBe(2);
    expect(review(ok, ["", base]).status).toBe(2);
    expect(review(ok, ["focus", ""]).status).toBe(2);
    expect(review(ok, ["focus", "0000000000000000000000000000000000000000"]).status).toBe(2);
    expect(review(ok).status).toBe(0);
  });
  it("runs codex with stdin closed even when the caller's stdin is open and silent", async () => {
    // The parent keeps the write end of the child's stdin pipe open and never writes, so only the script's own </dev/null closes it.
    // select() reports readable on EOF or data and blocks on an open, silent pipe; reading one byte then tells EOF from data.
    const body = [
      "python3 -c \"$(cat <<'PY'",
      "import sys,select",
      "r,_,_=select.select([sys.stdin],[],[],2)",
      "sys.exit(0 if r and sys.stdin.read(1)=='' else 1)",
      "PY",
      ')"',
      "rc=$?",
      'if [ "$rc" -eq 0 ]; then echo CLEAN > "$out"; else echo "stdin was not closed (rc=$rc)" > "$out"; fi',
    ].join("\n");
    const child = spawn("bash", [script, "focus", base], { cwd: work, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PATH: `${codexStub(body)}:${process.env.PATH}` } });
    const status = await new Promise<number | null>((resolve) => child.on("close", resolve));
    child.stdin.destroy();
    expect(status).toBe(0);
  }, 15000);
});
