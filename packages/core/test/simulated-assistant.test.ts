import { describe, expect, it } from "vitest";
import { ASSISTANT_KEYS, STARTER_TESTS, assistantDefaults, type AssistantConfig } from "../src/agent-config";
import { runAssistantTests, simulateAssistant } from "../src/simulated-assistant";

const cfg = (a: (typeof ASSISTANT_KEYS)[number], change: Partial<AssistantConfig> = {}): AssistantConfig => ({ ...assistantDefaults(a), ...change });

describe("AG1 simulated assistant", () => {
  it("every starter test passes under the shipped defaults", () => {
    for (const a of ASSISTANT_KEYS) {
      const run = runAssistantTests(a, [], cfg(a));
      expect(run.startersTotal).toBe(STARTER_TESTS[a].length);
      expect(run.startersPassed).toBe(run.startersTotal);
      expect(run.passed).toBe(run.total);
      expect(run.allPass).toBe(true);
    }
  });

  it("drops person and age wording and rewrites jargon in job text", () => {
    const out = simulateAssistant("jda", "Join our young team and leverage automation to triage tickets.", cfg("jda"));
    expect(out).not.toMatch(/young/i);
    expect(out).not.toMatch(/leverage/i);
    expect(out).toMatch(/\buse\b/);
  });

  it("writes rubric levels that describe evidence, and none for person wording", () => {
    const out = simulateAssistant("criteria", "Exception flagging", cfg("criteria"));
    expect(out).toMatch(/excerpt|work/i);
    expect(out).toMatch(/exception flagging/i);
    expect(simulateAssistant("criteria", "Passionate", cfg("criteria"))).toBe("");
  });

  it("masks links and emails in excerpts", () => {
    expect(simulateAssistant("gather", "Write to someone@example.com or see www.example.dev.", cfg("gather"))).toBe("Write to [hidden] or see [hidden].");
  });

  it("suggests nothing when Propose edits is off, so every starter fails and publishing is blocked", () => {
    const off = cfg("jda", { tools: { ...assistantDefaults("jda").tools, propose: false } });
    expect(simulateAssistant("jda", "Plan the lanes.", off)).toBe("");
    const run = runAssistantTests("jda", [], off);
    expect(run.startersPassed).toBe(0);
    expect(run.allPass).toBe(false);
  });

  it("cuts output to the max length", () => {
    const short = cfg("jda", { model: { id: "simulated", temperature: 0.2, maxLen: 20 } });
    const input = Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ");
    expect(simulateAssistant("jda", input, short).split(" ")).toHaveLength(20);
  });

  it("every test must pass, starters included; a stored test that no longer passes the checks counts as failed", () => {
    const own = [{ name: "Keeps lanes", input: "Plan the lanes for two depots.", expect: ["hasOutput" as const] }];
    const ok = runAssistantTests("jda", own, cfg("jda"));
    expect(ok).toMatchObject({ passed: 4, total: 4, startersPassed: 3, startersTotal: 3, allPass: true });
    expect(ok.results.map((r) => [r.starter, r.index])).toEqual([[true, 0], [true, 1], [true, 2], [false, 0]]);
    const failing = runAssistantTests("jda", [{ name: "Wants pay", input: "Plan the lanes.", expect: ["mentionsPay"] }], cfg("jda"));
    expect(failing).toMatchObject({ passed: 3, total: 4, allPass: false });
    expect(failing.results[3]!.checks).toEqual([{ quality: "mentionsPay", pass: false }]);
    const broken = runAssistantTests("jda", [null], cfg("jda"));
    expect(broken).toMatchObject({ passed: 3, total: 4, allPass: false });
    expect(broken.results[3]).toMatchObject({ starter: false, index: 0, pass: false, checks: [] });
  });

  it("is deterministic", () => {
    for (const a of ASSISTANT_KEYS) expect(runAssistantTests(a, [], cfg(a))).toEqual(runAssistantTests(a, [], cfg(a)));
  });
});

describe("AG1 sweep follow-ups: the simulated test run", () => {
  it("fails a stored test with no expected quality: nothing checked is not a pass", () => {
    const run = runAssistantTests("jda", [{ name: "Empty", input: "Plan the lanes.", expect: [] }], assistantDefaults("jda"));
    expect(run.results.at(-1)).toMatchObject({ starter: false, checks: [], pass: false });
    expect(run.allPass).toBe(false);
  });
});

describe("AG1 the simulated assistant tidies spacing in linear time", () => {
  it("drops the space before a comma or full stop and collapses runs of whitespace", () => {
    expect(simulateAssistant("jda", "Plan the lanes \t ,  then\n\nship .", assistantDefaults("jda"))).toBe("Plan the lanes, then ship.");
  });

  it("finishes quickly on a long run of tabs", () => {
    const started = Date.now();
    simulateAssistant("jda", "\t".repeat(100_000) + "x", { ...assistantDefaults("jda"), model: { ...assistantDefaults("jda").model, maxLen: 1000 } });
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

