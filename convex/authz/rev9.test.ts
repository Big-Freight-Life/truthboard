import { describe, expect, expectTypeOf, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
  CONFIG_TEXT_OPERATIONS,
  TEXT_FIELD_MAX,
  OPERATOR_ENUMS,
  OPERATOR_BASE_FIELDS,
  OPERATOR_FIELD_KINDS,
  OPERATOR_FIELDS,
  OPERATOR_NEVER,
  REQUEST_ENUMS,
  type AuthzRequest,
  type Capability,
  type DenyReason,
  type JobDraftCapability,
  type JobPublishCapability,
  type OperatorOperation,
  type OperatorPayload,
  type OperatorResult,
  type RequestFor,
  type SelfOperation,
} from "./contract";
import { onlyCompanyRows, onlyOwnRows, operatorFields, operatorRead, pickOperatorFields, Refusal, requireActor, requireCapability, type RefusalRule } from "./guards";
import { authorize } from "./index";
import { buildRolesWorld, setMembership, share, who, type RolesWorld } from "./world.test-helper";

// Z2 (rev 9) acceptance: operator operations carry no candidate scope and their payloads no candidate content;
// employer operations never reach another company; self operations reach only the caller; public operations need no
// one and carry no actor. Every allow is earned; every deny checks its reason.
const ask = (w: RolesWorld, name: string | null, request: AuthzRequest) =>
  (name ? w.t.withIdentity(who(name)) : w.t).run((ctx) => authorize(ctx, request));
const denied = (reason: DenyReason) => ({ allowed: false, reason });
const capabilityOf = async (w: RolesWorld, name: string | null, request: AuthzRequest) => {
  const decision = await ask(w, name, request);
  // An assertion, so the mutation sweep counts a wrong denial as caught.
  expect(decision).toMatchObject({ allowed: true });
  return (decision as Extract<typeof decision, { allowed: true }>).capability;
};
/** The rule a guard refused with. Fails (as an assertion) if it did not refuse with the opaque `forbidden` error. */
const refusedBy = (run: () => unknown): RefusalRule => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(Refusal);
    expect((error as Refusal).data).toBe("forbidden");
    return (error as Refusal).rule;
  }
  return expect.fail("expected a refusal");
};
// Fields a caller might slip into any request: none may reach a capability unless the operation defines it.
const forged = (w: RolesWorld) => ({ candidateId: w.ids.candidate, jobId: w.ids.job, companyId: w.ids.otherCompany, userId: w.ids.admin, role: "operator", via: "review" });

const OPERATOR_OPS: AuthzRequest[] = [
  { op: "instance.settings" },
  { op: "operator.aiConfig", area: "judgment" },
  { op: "operator.aiConfig", area: "ratings" },
  { op: "operator.agentConfig" },
  { op: "operator.support" },
  { op: "operator.reports" },
  { op: "operator.dataRequests" },
  { op: "operator.policies" },
  { op: "operator.home" },
];
const SELF_OPS = [{ op: "self.notifications" }, { op: "self.policyAcceptance" }, { op: "self.account" }] as const;
const PUBLIC_OPS = [{ op: "public.status" }, { op: "public.policyVersions" }, { op: "public.instance" }, { op: "public.ratingStates" }, { op: "public.invite" }] as const;
const SETTINGS_OPS = ["employer.companyDataRequests", "employer.writingStyle", "employer.branding", "employer.email"] as const;
const SIGNED_IN = ["candidate", "recruiter", "admin", "manager", "viewer", "outsider", "operator"] as const;

describe("(Z2) operator operations", () => {
  it("allow only an operator, and carry no candidate, job, company or user scope", async () => {
    const w = await buildRolesWorld();
    for (const request of OPERATOR_OPS) {
      const capability = await capabilityOf(w, "operator", { ...forged(w), ...request } as AuthzRequest);
      const expected: Record<string, unknown> = { op: request.op, actor: { userId: w.ids.operator, role: "operator", sessionType: "operator-web" } };
      if (request.op === "operator.aiConfig") expected.area = request.area;
      expect(capability).toEqual(expected);
      for (const name of ["candidate", "recruiter", "admin", "manager", "viewer", "outsider"]) expect(await ask(w, name, request)).toEqual(denied("wrong_role"));
      expect(await ask(w, null, request)).toEqual(denied("not_authenticated"));
      expect(await ask(w, "nobody", request)).toEqual(denied("needs_role"));
    }
  });

  it("payloads carry only the listed fields, never evidence, excerpt text, identity or the candidate's request wording", async () => {
    const w = await buildRolesWorld();
    for (const request of OPERATOR_OPS) {
      const op = request.op as OperatorOperation;
      if (op === "operator.home") continue; // its own short list: the next test
      const status = OPERATOR_ENUMS[op].status![0]!;
      const row = {
        _id: w.ids.job as string,
        status,
        receivedAt: 10,
        dueAt: 20,
        companyId: w.ids.company,
        candidateId: w.ids.candidate,
        requestText: "Please look again at my Python evidence",
        evidence: [{ excerptText: "def main(): ..." }],
        candidateName: "Ada",
        message: "hello",
        email: "a@b.example",
      };
      const capability = (await capabilityOf(w, "operator", request)) as Capability<OperatorOperation>;
      expect(() => operatorFields(capability, row, ["_id", "status", "receivedAt", "dueAt", "companyId"])).not.toThrow();
      expect(operatorFields(capability, row, ["_id", "status", "receivedAt", "dueAt", "companyId"])).toEqual({ _id: w.ids.job, status, receivedAt: 10, dueAt: 20, companyId: w.ids.company });
      // The never-list refuses candidate content by name, whatever the allow-list says.
      for (const field of ["requestText", "evidence", "candidateName", "candidateId"] as const) expect(refusedBy(() => operatorFields(capability, row, ["status", field]))).toBe("never");
      // A field on no list is refused too, not only the never-list.
      for (const field of ["message", "email"] as const) expect(refusedBy(() => operatorFields(capability, row, [field]))).toBe("not_listed");
    }
  });

  it("(WS1) Operator Home's payload carries a queue name, two numbers and a capped flag, nothing else", async () => {
    const w = await buildRolesWorld();
    const capability = (await capabilityOf(w, "operator", { op: "operator.home" })) as Capability<OperatorOperation>;
    const row = { queue: "companies", openCount: 2, ageDays: 3, _id: w.ids.job as string, status: "open", companyId: w.ids.company, candidateId: w.ids.candidate, requestText: "Please look again" };
    expect(operatorFields(capability, row, ["queue", "openCount", "ageDays"])).toEqual({ queue: "companies", openCount: 2, ageDays: 3 });
    expect(operatorFields(capability, { ...row, ageDays: null }, ["queue", "openCount", "ageDays"])).toEqual({ queue: "companies", openCount: 2, ageDays: null });
    for (const field of ["_id", "status", "companyId"] as const) expect(refusedBy(() => operatorFields(capability, row, ["queue", field]))).toBe("not_listed");
    for (const field of ["candidateId", "requestText"] as const) expect(refusedBy(() => operatorFields(capability, row, ["queue", field]))).toBe("never");
    for (const value of ["Companies", "candidates", "Please look again", ""]) expect(refusedBy(() => operatorFields(capability, { queue: value }, ["queue"]))).toBe("not_enum_value");
    expect(refusedBy(() => operatorFields(capability, { openCount: "2" }, ["openCount"]))).toBe("wrong_kind");
    // (WS1 follow-up) `capped` is a boolean and nothing else: no text, number or object rides in it.
    for (const value of [true, false]) expect(operatorFields(capability, { capped: value }, ["capped"])).toEqual({ capped: value });
    for (const value of ["true", "Please look again", 1, 0, { text: "my words" }, [true]]) expect(refusedBy(() => operatorFields(capability, { capped: value }, ["capped"]))).toBe("wrong_kind");
    // An operation that didn't add these fields can't carry them.
    const settings = (await capabilityOf(w, "operator", { op: "instance.settings" })) as Capability<OperatorOperation>;
    for (const field of ["queue", "openCount", "capped"] as const) expect(refusedBy(() => operatorFields(settings, { [field]: 1 }, [field]))).toBe("not_listed");
    const support = (await capabilityOf(w, "operator", { op: "operator.support" })) as Capability<OperatorOperation>;
    for (const field of ["maintenance", "mode", "companyCount", "queue"] as const) expect(refusedBy(() => operatorFields(support, { [field]: 1 }, [field]))).toBe("not_listed");
  });

  it("enum fields hold only their operation's listed values, never free text", async () => {
    const w = await buildRolesWorld();
    for (const request of OPERATOR_OPS) {
      const op = request.op as OperatorOperation;
      const capability = (await capabilityOf(w, "operator", request)) as Capability<OperatorOperation>;
      for (const field of ["kind", "type", "topic", "status", "outcome", "routedTo", "queue"] as const) {
        const listed = OPERATOR_ENUMS[op][field] ?? [];
        // (WS1) A field off the operation's own list is refused before its value is looked at.
        if (!OPERATOR_FIELDS[op].includes(field)) {
          expect(refusedBy(() => operatorFields(capability, { [field]: listed[0] ?? "x" }, [field]))).toBe("not_listed");
          continue;
        }
        for (const value of listed) expect(operatorFields(capability, { [field]: value }, [field])).toEqual({ [field]: value });
        for (const value of ["Please look again at my Python evidence", "Ada Lovelace", "done ", "DONE", ""]) {
          expect(refusedBy(() => operatorFields(capability, { [field]: value }, [field]))).toBe("not_enum_value");
        }
        // A value listed for another field of the same operation does not pass in this one.
        for (const value of Object.values(OPERATOR_ENUMS[op]).flat()) {
          if (!listed.includes(value)) expect(refusedBy(() => operatorFields(capability, { [field]: value }, [field]))).toBe("not_enum_value");
        }
      }
      // A value listed for another operation does not pass here.
      const elsewhere = op === "operator.support" ? "takedown" : "accessibility";
      if (OPERATOR_FIELDS[op].includes("kind") && !(OPERATOR_ENUMS[op].kind ?? []).includes(elsewhere)) expect(refusedBy(() => operatorFields(capability, { kind: elsewhere }, ["kind"]))).toBe("not_enum_value");
    }
  });

  it("ids and numbers hold only their kind, and nothing nests inside an allowed field", async () => {
    const w = await buildRolesWorld();
    const capability = (await capabilityOf(w, "operator", { op: "operator.dataRequests" })) as Capability<OperatorOperation>;
    expect(refusedBy(() => operatorFields(capability, { status: { text: "my words" } }, ["status"]))).toBe("wrong_kind");
    expect(refusedBy(() => operatorFields(capability, { status: ["done"] }, ["status"]))).toBe("wrong_kind");
    expect(refusedBy(() => operatorFields(capability, { status: 3 }, ["status"]))).toBe("wrong_kind");
    expect(refusedBy(() => operatorFields(capability, { companyId: "Please look again at my evidence" }, ["companyId"]))).toBe("wrong_kind");
    expect(refusedBy(() => operatorFields(capability, { assigneeId: "short" }, ["assigneeId"]))).toBe("wrong_kind");
    expect(refusedBy(() => operatorFields(capability, { assigneeId: 12 }, ["assigneeId"]))).toBe("wrong_kind");
    expect(refusedBy(() => operatorFields(capability, { dueAt: "tomorrow" }, ["dueAt"]))).toBe("wrong_kind");
    expect(refusedBy(() => operatorFields(capability, { dueAt: Number.NaN }, ["dueAt"]))).toBe("wrong_kind");
    expect(refusedBy(() => operatorFields(capability, { ageDays: { words: "x" } }, ["ageDays"]))).toBe("wrong_kind");
    expect(() => operatorFields(capability, { status: null, dueAt: undefined }, ["status", "dueAt"])).not.toThrow();
    expect(operatorFields(capability, { status: null, dueAt: undefined }, ["status", "dueAt"])).toEqual({ status: null, dueAt: undefined });
    expect(operatorFields(capability, { assigneeId: w.ids.operator, ageDays: 3 }, ["assigneeId", "ageDays"])).toEqual({ assigneeId: w.ids.operator, ageDays: 3 });
  });

  it("each payload rule holds on its own: a never-name is refused even if a list wrongly names it", async () => {
    const w = await buildRolesWorld();
    const capability = (await capabilityOf(w, "operator", { op: "operator.support" })) as Capability<OperatorOperation>;
    const broken = { fields: { "operator.support": ["status", "requestText", "note"] }, kinds: { status: "enum", requestText: "enum", note: "enum" }, enums: { "operator.support": { status: ["open"], requestText: ["x"], note: ["x"] } }, never: OPERATOR_NEVER };
    expect(refusedBy(() => pickOperatorFields(broken, capability, { requestText: "x" }, ["requestText"]))).toBe("never");
    expect(pickOperatorFields(broken, capability, { note: "x" }, ["note"])).toEqual({ note: "x" });
    // A field whose kind is unknown is refused.
    expect(refusedBy(() => pickOperatorFields({ ...broken, kinds: {} }, capability, { status: "open" }, ["status"]))).toBe("wrong_kind");
  });

  it("payloads refuse a capability that is not for a rev 9 operator operation", async () => {
    const w = await buildRolesWorld();
    const queue = await capabilityOf(w, "operator", { op: "operator.companyQueue" });
    const settings = await capabilityOf(w, "admin", { op: "employer.companySettings", companyId: w.ids.company });
    for (const capability of [queue, settings]) expect(refusedBy(() => operatorFields(capability as Capability<OperatorOperation>, { status: "open" }, ["status"]))).toBe("not_operator");
    // An operator operation's name on a capability whose actor is not an operator.
    const support = await capabilityOf(w, "operator", { op: "operator.support" });
    const borrowed = { ...support, actor: { ...support.actor!, role: "recruiter" } } as Capability<OperatorOperation>;
    expect(refusedBy(() => operatorFields(borrowed, { status: "open" }, ["status"]))).toBe("not_operator");
  });

  it("operatorRead authorizes in the same call and returns only what the reader built with operatorFields", async () => {
    const w = await buildRolesWorld();
    const row = { _id: w.ids.job as string, status: "open", message: "hello" };
    const read = (name: string) =>
      w.t.withIdentity(who(name)).run((ctx) => operatorRead(ctx, { op: "operator.support" }, async (capability) => operatorFields(capability, row, ["_id", "status"])));
    expect(await read("operator")).toEqual({ _id: w.ids.job, status: "open" });
    let ran = false;
    const outcome = await w.t
      .withIdentity(who("admin"))
      .run((ctx) =>
        operatorRead(ctx, { op: "operator.support" }, async () => {
          ran = true;
          return null;
        }),
      )
      .then(
        () => "resolved",
        (error: unknown) => String(error),
      );
    // Assertions (not a rejected matcher), so the mutation sweep counts a missing check as caught.
    expect(ran).toBe(false);
    expect(outcome).toContain("forbidden");
    // Type checks only: never called.
    const typeOnly = (ctx: QueryCtx) => {
      // @ts-expect-error a raw row is not an operator payload
      void operatorRead(ctx, { op: "operator.support" }, async () => row);
      // @ts-expect-error nor is a list of raw rows
      void operatorRead(ctx, { op: "operator.dataRequests" }, async () => [row]);
      // @ts-expect-error a reader cannot forget to return
      void operatorRead(ctx, { op: "operator.policies" }, async () => {});
      // @ts-expect-error a payload cannot be made by hand
      const forgedPayload: OperatorPayload<{ status: string }> = { status: "open" };
      void forgedPayload;
      // @ts-expect-error operatorRead takes only rev 9 operator operations
      void operatorRead(ctx, { op: "employer.companySettings", companyId: w.ids.company }, async () => null);
    };
    void typeOnly;
  });

  it("operatorRead refuses at runtime any payload operatorFields did not make: a cast, a spread, a picker result", async () => {
    const w = await buildRolesWorld();
    const row = { _id: w.ids.job as string, status: "open", evidence: "def main(): ...", requestText: "Please look again" };
    // The rule operatorRead refused with, or "resolved" (with the result) if it returned.
    const outcomeOf = (reader: (capability: Capability<"operator.support">) => Promise<OperatorResult<Record<string, unknown>>>) =>
      w.t.withIdentity(who("operator")).run(async (ctx) => {
        try {
          return { resolved: await operatorRead(ctx, { op: "operator.support" }, reader) };
        } catch (error) {
          return { rule: error instanceof Refusal ? error.rule : String(error) };
        }
      });
    const made = (capability: Capability<"operator.support">) => operatorFields(capability, row, ["_id", "status"]);
    // A cast passes the types (they cannot see it) but not operatorRead.
    expect(await outcomeOf(async () => row as unknown as OperatorPayload<typeof row>)).toEqual({ rule: "not_operator_payload" });
    // A spread copies the brand onto a new object that carries anything.
    expect(await outcomeOf(async (capability) => ({ ...made(capability), evidence: row.evidence }))).toEqual({ rule: "not_operator_payload" });
    expect(await outcomeOf(async (capability) => ({ ...made(capability) }))).toEqual({ rule: "not_operator_payload" });
    // The test-only picker checks the same rules but never registers what it makes.
    expect(await outcomeOf(async (capability) => pickOperatorFields({ fields: OPERATOR_FIELDS, kinds: OPERATOR_FIELD_KINDS, enums: OPERATOR_ENUMS, never: OPERATOR_NEVER }, capability, row, ["status"]))).toEqual({ rule: "not_operator_payload" });
    // Every item of a list is checked, not only the first.
    expect(await outcomeOf(async (capability) => [made(capability), row as unknown as OperatorPayload<typeof row>])).toEqual({ rule: "not_operator_payload" });
    expect(await outcomeOf(async (capability) => [made(capability), made(capability)])).toEqual({ resolved: [{ _id: w.ids.job, status: "open" }, { _id: w.ids.job, status: "open" }] });
    expect(await outcomeOf(async () => [])).toEqual({ resolved: [] });
    expect(await outcomeOf(async () => null)).toEqual({ resolved: null });
    expect(await outcomeOf(async () => "open" as unknown as OperatorPayload<{ status: string }>)).toEqual({ rule: "not_operator_payload" });
  });

  it("operatorRead checks and returns one snapshot of a list, so a Proxy cannot swap an item after the check", async () => {
    const w = await buildRolesWorld();
    const row = { _id: w.ids.job as string, status: "open", evidence: "def main(): ..." };
    const result = await w.t.withIdentity(who("operator")).run(async (ctx) => {
      let reads = 0;
      const out = await operatorRead(ctx, { op: "operator.support" }, async (capability) => {
        const good = [operatorFields(capability, row, ["_id", "status"])];
        // Returns the made payload while it is read the first time, then the raw row with its evidence.
        const swapping = new Proxy(good, {
          get(target, key, receiver) {
            if (key === "0") return reads++ === 0 ? target[0] : row;
            return Reflect.get(target, key, receiver) as unknown;
          },
        });
        return swapping as unknown as OperatorResult<Record<string, unknown>>;
      });
      return { out, frozen: Object.isFrozen(out), first: (out as readonly unknown[])[0], again: (out as readonly unknown[])[0] };
    });
    expect(result.frozen).toBe(true);
    expect(result.first).toEqual({ _id: w.ids.job, status: "open" });
    expect(result.again).toEqual({ _id: w.ids.job, status: "open" });
    expect(result.out).toEqual([{ _id: w.ids.job, status: "open" }]);
  });

  it("a payload cannot be changed after operatorFields made it", async () => {
    const w = await buildRolesWorld();
    const capability = (await capabilityOf(w, "operator", { op: "operator.support" })) as Capability<OperatorOperation>;
    const payload = operatorFields(capability, { status: "open" }, ["status"]);
    expect(Object.isFrozen(payload)).toBe(true);
    expect(() => {
      (payload as Record<string, unknown>).evidence = "def main(): ...";
    }).toThrow(TypeError);
    expect(payload).toEqual({ status: "open" });
  });

  it("the allow-lists never name candidate content, and cannot be changed at runtime", () => {
    for (const fields of Object.values(OPERATOR_FIELDS)) for (const field of OPERATOR_NEVER) expect(fields).not.toContain(field);
    for (const field of OPERATOR_NEVER) expect(Object.keys(OPERATOR_FIELD_KINDS)).not.toContain(field);
    expect(Object.isFrozen(OPERATOR_FIELDS)).toBe(true);
    expect(Object.isFrozen(OPERATOR_FIELD_KINDS)).toBe(true);
    expect(Object.isFrozen(OPERATOR_NEVER)).toBe(true);
    expect(Object.isFrozen(OPERATOR_ENUMS)).toBe(true);
    for (const lists of Object.values(OPERATOR_ENUMS)) {
      expect(Object.isFrozen(lists)).toBe(true);
      for (const list of Object.values(lists)) expect(Object.isFrozen(list)).toBe(true);
    }
    // (WS1 follow-up) Each operation's allow-list is its own: the Z2 base list, plus only the fields its slice added.
    // Instance settings adds IN1's mode, block reason and company count and WS1's maintenance; Operator Home carries
    // counts only. No field one operation added reaches another's list.
    const own: Record<string, readonly string[]> = {
      "instance.settings": ["mode", "blocked", "companyCount", "maintenance"],
      "operator.home": ["queue", "openCount", "capped", "ageDays"],
      // (CP1) The AI ratings switch: a state and whether it's on, and the audit pause. Never the operator's note or the
      // auditor's name, which are free text.
      // (JM1) The Judgment model page: settings, questions, anchors, versions and evaluation examples. Its four text
      // fields are operator-written settings, allowed for this operation only (`CONFIG_TEXT_OPERATIONS`).
      "operator.aiConfig": [
        "state", "ratingsOn", "paused", "pauseReason", "pausedSince", "auditedOn", "auditRecordedAt",
        "provider", "model", "yesThreshold", "noThreshold", "dailyCap", "monthlyBudget", "version", "hasDraft", "questionKey",
        "level", "publishedAt", "expected", "result", "pass", "starter", "passed", "total", "startersPassed", "startersTotal", "meetsTarget",
        "questionText", "anchorText", "exampleInput", "changeNote",
      ],
      // (AG1) The Agent page: assistants, switches, models, versions, tests, limits, masking and runs. Its text fields
      // are operator-written settings and code-built examples, allowed for the operations in `CONFIG_TEXT_OPERATIONS`.
      "operator.agentConfig": [
        "assistant", "group", "switchKey", "on", "reviewMonths", "modelId", "temperature", "maxLen", "limitKey", "limitValue",
        "testIndex", "quality", "guard", "outputBlocked", "rolledBackFrom", "sourcesRead", "excerptsSuggested", "heldCount",
        "version", "hasDraft", "publishedAt", "pass", "starter", "passed", "total", "startersPassed", "startersTotal",
        "instructionsText", "testName", "testInput", "testOutput", "maskedOutput", "maskedState", "changeNote",
      ],
    };
    for (const [op, fields] of Object.entries(OPERATOR_FIELDS)) {
      if (op === "operator.home") expect([...fields].sort()).toEqual([...own[op]!].sort());
      else expect([...fields].sort()).toEqual([...OPERATOR_BASE_FIELDS, ...(own[op] ?? [])].sort());
      expect(Object.isFrozen(fields)).toBe(true);
    }
    for (const field of ["mode", "blocked", "companyCount", "maintenance", "queue", "openCount", "capped", "state", "ratingsOn", "paused", "auditedOn"]) expect(OPERATOR_BASE_FIELDS).not.toContain(field);
    // Every field with a kind is on some operation's list, and every listed field has a kind.
    const listed = new Set(Object.values(OPERATOR_FIELDS).flat());
    expect([...listed].sort()).toEqual(Object.keys(OPERATOR_FIELD_KINDS).sort());
  });

  it("(JM1) text fields: only operator.aiConfig and (AG1) operator.agentConfig may carry them, as short strings with no control character", async () => {
    const w = await buildRolesWorld();
    expect(CONFIG_TEXT_OPERATIONS).toEqual(["operator.aiConfig", "operator.agentConfig"]);
    expect(Object.isFrozen(CONFIG_TEXT_OPERATIONS)).toBe(true);
    const textFields = Object.entries(OPERATOR_FIELD_KINDS).filter(([, kind]) => kind === "text").map(([field]) => field);
    const jmText = ["anchorText", "changeNote", "exampleInput", "questionText"];
    const agText = ["changeNote", "instructionsText", "maskedOutput", "maskedState", "testInput", "testName", "testOutput"];
    expect(textFields.sort()).toEqual([...new Set([...jmText, ...agText])].sort());
    for (const [op, fields] of Object.entries(OPERATOR_FIELDS)) {
      if (!CONFIG_TEXT_OPERATIONS.includes(op as OperatorOperation)) for (const field of textFields) expect(fields, op).not.toContain(field);
    }
    // Each operation carries only its own text fields: the Judgment model's never reach the Agent's list, nor the reverse.
    expect(OPERATOR_FIELDS["operator.aiConfig"].filter((f) => textFields.includes(f)).sort()).toEqual(jmText);
    expect(OPERATOR_FIELDS["operator.agentConfig"].filter((f) => textFields.includes(f)).sort()).toEqual(agText);
    // (AG1) The per-field limits, pinned; every other text field holds at most CONFIG_TEXT_MAX.
    expect(TEXT_FIELD_MAX).toEqual({ instructionsText: 1500, testName: 80, testInput: 400, testOutput: 400, maskedOutput: 200, maskedState: 2000 });
    expect(Object.isFrozen(TEXT_FIELD_MAX)).toBe(true);
    const agent = (await capabilityOf(w, "operator", { op: "operator.agentConfig" })) as Capability<OperatorOperation>;
    for (const [field, max] of Object.entries(TEXT_FIELD_MAX)) {
      expect(operatorFields(agent, { [field]: "x".repeat(max!) }, [field])).toEqual({ [field]: "x".repeat(max!) });
      for (const value of ["x".repeat(max! + 1), "line\nbreak", 3]) expect(refusedBy(() => operatorFields(agent, { [field]: value }, [field])), field).toBe("wrong_kind");
    }
    expect(operatorFields(agent, { changeNote: "x".repeat(300) }, ["changeNote"])).toEqual({ changeNote: "x".repeat(300) });
    expect(refusedBy(() => operatorFields(agent, { changeNote: "x".repeat(301) }, ["changeNote"]))).toBe("wrong_kind");
    const ai = (await capabilityOf(w, "operator", { op: "operator.aiConfig", area: "judgment" })) as Capability<OperatorOperation>;
    for (const field of jmText) {
      expect(operatorFields(ai, { [field]: "Does the excerpt directly support the claim?" }, [field])).toEqual({ [field]: "Does the excerpt directly support the claim?" });
      expect(operatorFields(ai, { [field]: "x".repeat(300) }, [field])).toEqual({ [field]: "x".repeat(300) });
      expect(operatorFields(ai, { [field]: "\u{1F600}".repeat(150) }, [field])).toEqual({ [field]: "\u{1F600}".repeat(150) });
      for (const value of ["x".repeat(301), "\u{1F600}".repeat(151), "line\nbreak", "tab\there", "nul\u0000", 3, true, { text: "x" }, ["x"]]) {
        expect(refusedBy(() => operatorFields(ai, { [field]: value }, [field])), `${field} ${JSON.stringify(value)}`).toBe("wrong_kind");
      }
    }
    // The text kind is refused for an operation not on the list, even if a broken allow-list named a text field there.
    const support = (await capabilityOf(w, "operator", { op: "operator.support" })) as Capability<OperatorOperation>;
    const broken = { fields: { "operator.support": ["questionText"] }, kinds: { questionText: "text" }, enums: {}, never: OPERATOR_NEVER };
    expect(refusedBy(() => pickOperatorFields(broken, support, { questionText: "Does it?" }, ["questionText"]))).toBe("text_not_allowed");
    for (const field of textFields) expect(refusedBy(() => operatorFields(support, { [field]: "Does it?" }, [field]))).toBe("not_listed");
  });

  it("operator.aiConfig takes only its two areas (AG1 moved the Agent to its own operation)", async () => {
    const w = await buildRolesWorld();
    for (const area of ["agent", "Agent", "both", "", "judgment ", "__proto__"]) {
      expect(await ask(w, "operator", { op: "operator.aiConfig", area } as unknown as AuthzRequest)).toEqual(denied("invalid_request"));
    }
    expect(await ask(w, "operator", { op: "operator.aiConfig" } as unknown as AuthzRequest)).toEqual(denied("invalid_request"));
  });
});

describe("(Z2) employer operations never reach another company", () => {
  it("company settings tabs: Admins of the named company only", async () => {
    const w = await buildRolesWorld();
    for (const op of SETTINGS_OPS) {
      const capability = await capabilityOf(w, "admin", { ...forged(w), op, companyId: w.ids.company } as AuthzRequest);
      expect(capability).toEqual({ op, companyId: w.ids.company, companyRole: "admin", actor: { userId: w.ids.admin, role: "recruiter", sessionType: "recruiter-web" } });
      // Another company's Admin, and this company's Admin naming the other company.
      expect(await ask(w, "outsider", { op, companyId: w.ids.company })).toEqual(denied("not_a_member"));
      expect(await ask(w, "admin", { op, companyId: w.ids.otherCompany })).toEqual(denied("not_a_member"));
      expect(await ask(w, "recruiter", { op, companyId: w.ids.company })).toEqual(denied("role_cannot_review"));
      expect(await ask(w, "manager", { op, companyId: w.ids.company })).toEqual(denied("role_cannot_review"));
      expect(await ask(w, "viewer", { op, companyId: w.ids.company })).toEqual(denied("role_cannot_review"));
      for (const name of ["candidate", "operator"]) expect(await ask(w, name, { op, companyId: w.ids.company })).toEqual(denied("wrong_role"));
    }
  });

  it("company settings tabs: a removed Admin is refused", async () => {
    const w = await buildRolesWorld();
    await setMembership(w, w.ids.admin, { status: "removed" });
    for (const op of SETTINGS_OPS) expect(await ask(w, "admin", { op, companyId: w.ids.company })).toEqual(denied("membership_removed"));
  });

  it("company settings tabs stay open to an Admin while the company is suspended (no candidate data)", async () => {
    const w = await buildRolesWorld();
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: "suspended" }));
    for (const op of SETTINGS_OPS) expect((await ask(w, "admin", { op, companyId: w.ids.company })).allowed).toBe(true);
  });

  it("candidate requests: the job's Admins and Recruiters, by review, company from the job", async () => {
    const w = await buildRolesWorld();
    const request = { op: "employer.candidateRequest", jobId: w.ids.job, candidateId: w.ids.candidate } as const;
    for (const name of ["admin", "recruiter"] as const) {
      const capability = await capabilityOf(w, name, { ...forged(w), ...request } as AuthzRequest);
      expect(capability).toEqual({ ...request, companyId: w.ids.company, via: "review", actor: { userId: w.ids[name], role: "recruiter", sessionType: "recruiter-web" } });
    }
    expect(await ask(w, "outsider", request)).toEqual(denied("not_a_member"));
    expect(await ask(w, "otherManager", request)).toEqual(denied("not_a_member"));
  });

  it("candidate requests: never a hiring manager, even with a share; every masked-read check applies", async () => {
    const w = await buildRolesWorld();
    await share(w);
    const request = { op: "employer.candidateRequest", jobId: w.ids.job, candidateId: w.ids.candidate } as const;
    expect(await ask(w, "manager", request)).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "viewer", request)).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "candidate", request)).toEqual(denied("wrong_role"));
    expect(await ask(w, "operator", request)).toEqual(denied("wrong_role"));
    await w.t.run((ctx) => ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company }));
    expect(await ask(w, "recruiter", request)).toEqual(denied("candidate_blocks_company"));
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: "suspended" }));
    expect(await ask(w, "recruiter", request)).toEqual(denied("company_not_approved"));
  });

  it("candidate requests stay answerable after the job closes; every other candidate-level operation closes with it", async () => {
    const w = await buildRolesWorld();
    await share(w);
    await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "closed" }));
    const request = { op: "employer.candidateRequest", jobId: w.ids.job, candidateId: w.ids.candidate } as const;
    for (const name of ["admin", "recruiter"] as const) expect(await capabilityOf(w, name, request)).toMatchObject({ via: "review", companyId: w.ids.company });
    expect(await ask(w, "recruiter", { op: "employer.maskedCandidate", jobId: w.ids.job, candidateId: w.ids.candidate })).toEqual(denied("job_not_open"));
    expect(await ask(w, "recruiter", { op: "employer.humanRating", jobId: w.ids.job, candidateId: w.ids.candidate, access: "read" })).toEqual(denied("job_not_open"));
    expect(await ask(w, "recruiter", { op: "employer.comment", jobId: w.ids.job, candidateId: w.ids.candidate })).toEqual(denied("job_not_open"));
    // Still review-only, still the company's own members.
    expect(await ask(w, "manager", request)).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "outsider", request)).toEqual(denied("not_a_member"));
    await setMembership(w, w.ids.recruiter, { status: "removed" });
    expect(await ask(w, "recruiter", request)).toEqual(denied("membership_removed"));
  });

  it("candidate requests on a closed job still honour blocks, hiding, deletion and eligibility; a draft job is never open", async () => {
    const cases: { reason: DenyReason; apply: (w: RolesWorld) => Promise<unknown> }[] = [
      { reason: "candidate_blocks_company", apply: (w) => w.t.run((ctx) => ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company })) },
      { reason: "candidate_hidden", apply: (w) => w.t.run(async (ctx) => { for (const row of await ctx.db.query("candidateSettings").collect()) if (row.userId === w.ids.candidate) await ctx.db.patch(row._id, { visible: false }); }) },
      { reason: "candidate_deleted", apply: (w) => w.t.run(async (ctx) => { for (const row of await ctx.db.query("candidateSettings").collect()) if (row.userId === w.ids.candidate) await ctx.db.patch(row._id, { deleted: true }); }) },
      { reason: "eligibility_not_allowed", apply: (w) => w.t.run(async (ctx) => { for (const row of await ctx.db.query("eligibilityDecisions").collect()) if (row.candidateId === w.ids.candidate) await ctx.db.patch(row._id, { outcome: "deny" }); }) },
      { reason: "company_not_approved", apply: (w) => w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: "suspended" })) },
      { reason: "job_not_open", apply: (w) => w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "draft" })) },
    ];
    for (const { reason, apply } of cases) {
      const w = await buildRolesWorld();
      await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "closed" }));
      await apply(w);
      expect(await ask(w, "recruiter", { op: "employer.candidateRequest", jobId: w.ids.job, candidateId: w.ids.candidate })).toEqual(denied(reason));
    }
  });

  it("human ratings: Admins and Recruiters by review, a hiring manager only by share, access recorded", async () => {
    const w = await buildRolesWorld();
    for (const access of ["give", "read"] as const) {
      const request = { op: "employer.humanRating", jobId: w.ids.job, candidateId: w.ids.candidate, access } as const;
      expect(await capabilityOf(w, "recruiter", { ...forged(w), ...request } as AuthzRequest)).toEqual({ ...request, companyId: w.ids.company, via: "review", actor: { userId: w.ids.recruiter, role: "recruiter", sessionType: "recruiter-web" } });
      expect(await ask(w, "manager", request)).toEqual(denied("no_active_share"));
      expect(await ask(w, "unassigned", request)).toEqual(denied("not_assigned_to_job"));
      expect(await ask(w, "outsider", request)).toEqual(denied("not_a_member"));
      expect(await ask(w, "otherManager", request)).toEqual(denied("not_a_member"));
    }
    await share(w);
    for (const access of ["give", "read"] as const) {
      const request = { op: "employer.humanRating", jobId: w.ids.job, candidateId: w.ids.candidate, access } as const;
      expect(await capabilityOf(w, "manager", request)).toMatchObject({ access, via: "share", companyId: w.ids.company });
    }
    // A share of another candidate opens nothing for this one.
    expect(await ask(w, "manager", { op: "employer.humanRating", jobId: w.ids.job, candidateId: w.ids.otherCandidate, access: "read" })).toEqual(denied("no_active_share"));
  });

  it("row filtering keeps only the capability's company", async () => {
    const w = await buildRolesWorld();
    const capability = await capabilityOf(w, "admin", { op: "employer.branding", companyId: w.ids.company });
    const rows = [
      { companyId: w.ids.company, logo: "a" },
      { companyId: w.ids.otherCompany, logo: "b" },
    ];
    expect(onlyCompanyRows(capability, rows)).toEqual([rows[0]]);
    const self = await capabilityOf(w, "admin", { op: "self.account" });
    expect(refusedBy(() => onlyCompanyRows(self, rows))).toBe("no_company");
  });
});

describe("(Z2) self operations reach only the caller's rows", () => {
  it("every signed-in person with a role; the capability names the caller and nothing from the request", async () => {
    const w = await buildRolesWorld();
    for (const request of SELF_OPS) {
      for (const name of SIGNED_IN) {
        const capability = await capabilityOf(w, name, { ...forged(w), ...request } as AuthzRequest);
        const { actor } = capability;
        expect(capability).toEqual({ op: request.op, userId: actor?.userId, actor });
        expect(actor?.userId).toBe(w.ids[name]);
      }
      expect(await ask(w, null, request)).toEqual(denied("not_authenticated"));
      expect(await ask(w, "nobody", request)).toEqual(denied("needs_role"));
    }
  });

  it("row filtering keeps only the caller's rows", async () => {
    const w = await buildRolesWorld();
    const rows = [
      { userId: w.ids.candidate, kind: "viewed" },
      { userId: w.ids.otherCandidate, kind: "revealed" },
      { userId: w.ids.recruiter, kind: "comment" },
    ];
    for (const request of SELF_OPS) {
      const mine = (await capabilityOf(w, "candidate", request)) as Capability<SelfOperation>;
      expect(onlyOwnRows(mine, rows)).toEqual([rows[0]]);
      const theirs = (await capabilityOf(w, "recruiter", request)) as Capability<SelfOperation>;
      expect(onlyOwnRows(theirs, rows)).toEqual([rows[2]]);
    }
  });

  it("row filtering refuses a capability that is not for a self operation", async () => {
    const w = await buildRolesWorld();
    const rows = [{ userId: w.ids.candidate }];
    const candidateSelf = await capabilityOf(w, "candidate", { op: "candidate.self" });
    const support = await capabilityOf(w, "operator", { op: "operator.support" });
    for (const capability of [candidateSelf, support]) expect(refusedBy(() => onlyOwnRows(capability as Capability<SelfOperation>, rows))).toBe("not_self");
    // Even carrying the caller's own user id, a capability for another operation is refused for not being a self one.
    const supportWithId = { ...support, userId: support.actor!.userId } as unknown as Capability<SelfOperation>;
    expect(refusedBy(() => onlyOwnRows(supportWithId, rows))).toBe("not_self");
  });

  it("row filtering refuses a self capability whose user id is not the caller's", async () => {
    const w = await buildRolesWorld();
    const rows = [{ userId: w.ids.candidate }, { userId: w.ids.otherCandidate }];
    const mine = (await capabilityOf(w, "candidate", { op: "self.notifications" })) as Capability<SelfOperation>;
    const swapped = { ...mine, userId: w.ids.otherCandidate } as Capability<SelfOperation>;
    expect(refusedBy(() => onlyOwnRows(swapped, rows))).toBe("not_own_user");
    const missing = { ...mine, userId: undefined } as Capability<SelfOperation>;
    expect(refusedBy(() => onlyOwnRows(missing, rows))).toBe("not_own_user");
  });
});

describe("(Z2) public operations", () => {
  it("are open to anyone, signed in or not, and never carry who asked", async () => {
    const w = await buildRolesWorld();
    for (const request of PUBLIC_OPS) {
      for (const name of [null, "nobody", ...SIGNED_IN]) {
        expect(await capabilityOf(w, name, { ...forged(w), ...request } as AuthzRequest)).toEqual({ op: request.op, actor: null });
      }
    }
  });
});

describe("(Z2) writers need a caller", () => {
  it("requireActor refuses a public capability and returns the caller of any other", async () => {
    const w = await buildRolesWorld();
    for (const request of PUBLIC_OPS) {
      const capability = await capabilityOf(w, "admin", request);
      expect(refusedBy(() => requireActor(capability))).toBe("no_actor");
    }
    expect(requireActor(await capabilityOf(w, "admin", { op: "self.account" }))).toEqual({ userId: w.ids.admin, role: "recruiter", sessionType: "recruiter-web" });
    expect(requireActor(await capabilityOf(w, "operator", { op: "operator.policies" }))).toMatchObject({ userId: w.ids.operator, role: "operator" });
  });
});

describe("(Z2) request fields with fixed values", () => {
  it("refuses any other value before anything else, for every such field", async () => {
    const w = await buildRolesWorld();
    const base: Record<string, Record<string, unknown>> = {
      "employer.interviewFeedback": { jobId: w.ids.job, candidateId: w.ids.candidate, roundId: w.ids.round },
      "employer.jobRequest": { companyId: w.ids.company },
      "employer.jobs": { companyId: w.ids.company },
      "employer.inviteTallies": { jobId: w.ids.job },
      "employer.humanRating": { jobId: w.ids.job, candidateId: w.ids.candidate },
      "operator.aiConfig": {},
    };
    expect(Object.keys(base).sort()).toEqual(Object.keys(REQUEST_ENUMS).sort());
    for (const [op, fields] of Object.entries(REQUEST_ENUMS)) {
      for (const [field, values] of Object.entries(fields)) {
        for (const bad of ["", "admin", "PUBLISH", `${values[0]} `, 1, null, ["read"]]) {
          for (const name of ["admin", "recruiter", "operator", null]) {
            expect(await ask(w, name, { op, ...base[op], [field]: bad } as unknown as AuthzRequest)).toEqual(denied("invalid_request"));
          }
        }
      }
    }
  });

  it("lists exactly the values each request type allows", () => {
    expectTypeOf<(typeof REQUEST_ENUMS)["employer.jobs"]["access"][number]>().toEqualTypeOf<RequestFor<"employer.jobs">["access"]>();
    expectTypeOf<(typeof REQUEST_ENUMS)["employer.jobRequest"]["access"][number]>().toEqualTypeOf<RequestFor<"employer.jobRequest">["access"]>();
    expectTypeOf<(typeof REQUEST_ENUMS)["employer.interviewFeedback"]["access"][number]>().toEqualTypeOf<RequestFor<"employer.interviewFeedback">["access"]>();
    expectTypeOf<(typeof REQUEST_ENUMS)["employer.humanRating"]["access"][number]>().toEqualTypeOf<RequestFor<"employer.humanRating">["access"]>();
    expectTypeOf<(typeof REQUEST_ENUMS)["employer.inviteTallies"]["view"][number]>().toEqualTypeOf<RequestFor<"employer.inviteTallies">["view"]>();
    expectTypeOf<(typeof REQUEST_ENUMS)["operator.aiConfig"]["area"][number]>().toEqualTypeOf<RequestFor<"operator.aiConfig">["area"]>();
  });
});

describe("(Z2) writers check the access they were authorized for", () => {
  it("a draft capability is refused where publish is required, at runtime too", async () => {
    const w = await buildRolesWorld();
    const draft = await w.t.withIdentity(who("recruiter")).run(async (ctx) => {
      const decision = await authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "draft" });
      if (decision.allowed) expectTypeOf(decision.capability).toEqualTypeOf<JobDraftCapability>();
      return decision.allowed ? decision.capability : null;
    });
    const publish = await w.t.withIdentity(who("recruiter")).run(async (ctx) => {
      const decision = await authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "publish" });
      if (decision.allowed) expectTypeOf(decision.capability).toEqualTypeOf<JobPublishCapability>();
      return decision.allowed ? decision.capability : null;
    });
    expect(draft && publish).toBeTruthy();
    expect(refusedBy(() => requireCapability(draft!, "employer.jobs", { access: "publish" }))).toBe("field_mismatch");
    expect(requireCapability(publish!, "employer.jobs", { access: "publish" })).toBe(publish);
    expect(requireCapability(draft!, "employer.jobs", { access: "draft" })).toBe(draft);
    expect(refusedBy(() => requireCapability(publish!, "employer.companySettings", {}))).toBe("wrong_operation");
  });

  it("a read of job requests is refused where a decision is required", async () => {
    const w = await buildRolesWorld();
    const read = await capabilityOf(w, "admin", { op: "employer.jobRequest", companyId: w.ids.company, access: "read" });
    const decide = await capabilityOf(w, "admin", { op: "employer.jobRequest", companyId: w.ids.company, access: "decide" });
    expect(refusedBy(() => requireCapability(read, "employer.jobRequest", { access: "decide" }))).toBe("field_mismatch");
    expect(requireCapability(decide, "employer.jobRequest", { access: "decide" })).toBe(decide);
    // Every named field must match: another company's id never does.
    expect(refusedBy(() => requireCapability(decide, "employer.jobRequest", { access: "decide", companyId: w.ids.otherCompany as Id<"companies"> }))).toBe("field_mismatch");
  });
});
