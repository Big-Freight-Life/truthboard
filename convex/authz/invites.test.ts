import { TEMPLATES, composeEmail } from "@truthboard/core";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { jobRowFields, starterDraft } from "./employerJobs";
import { buildRolesWorld, insertUser, setMembership, who, type RolesWorld } from "./world.test-helper";

/**
 * I1 (spec 6c; prototype invite.js, sources.js and test.mjs "invite" and "sources"): employer invites, tagged source
 * links and referrals. Counts only, small counts suppressed, nothing about who used which link, and messages always
 * composed with their locked lines.
 */
const ORIGIN = "https://truthboard.example";
const BROWSER = (n: number) => n.toString(16).padStart(32, "0");

async function world() {
  const w = await buildRolesWorld();
  await w.t.run(async (ctx) => {
    // The job is published as version 1, as J2 publishes it.
    const content = starterDraft("Support Automation Engineer");
    await ctx.db.patch(w.ids.job, { publishedVersion: 1, draft: content });
    await ctx.db.insert("jobVersions", { jobId: w.ids.job, companyId: w.ids.company, version: 1, content, findings: [], publishedAt: 1, publishedBy: w.ids.recruiter });
    await ctx.db.patch(w.ids.otherJob, { publishedVersion: 1 });
    await ctx.db.insert("jobVersions", { jobId: w.ids.otherJob, companyId: w.ids.otherCompany, version: 1, content: starterDraft("Other job"), findings: [], publishedAt: 1, publishedBy: w.ids.outsider });
  });
  return w;
}
type World = RolesWorld;

const as = (w: World, name: string) => w.t.withIdentity(who(name));
const anon = (w: World) => w.t;
const outcome = (promise: Promise<unknown>) =>
  promise.then(() => "ok", (e) => {
    const data = e.data ?? e.message;
    return typeof data === "object" && data !== null ? String((data as { code?: string }).code) : String(data);
  });
const home = (w: World, name = "recruiter", jobId: string = w.ids.job) => as(w, name).query(api.employer.invites.home, { jobId, origin: ORIGIN });
const ensure = (w: World, name = "recruiter") => as(w, name).mutation(api.employer.invites.ensure, { jobId: w.ids.job });
const addSource = (w: World, kind: string, label = "", name = "recruiter") => as(w, name).mutation(api.employer.invites.addSource, { jobId: w.ids.job, kind, label });
const codeOf = (url: string) => url.slice(url.lastIndexOf("/") + 1);
const plainCode = async (w: World) => {
  await ensure(w);
  return codeOf((await home(w)).links.find((l) => l.kind === "ats")!.url);
};
const page = (w: World, code: string) => anon(w).query(api.invite.page.page, { code });
const open = (w: World, code: string, browser = BROWSER(1), name?: string) =>
  (name ? as(w, name) : anon(w)).mutation(api.invite.page.countOpen, { code, browser });
const start = (w: World, code: string, name = "candidate") => as(w, name).mutation(api.candidate.invites.start, { code });
const invites = (w: World, name = "candidate") => as(w, name).query(api.candidate.invites.list, {});
const share = (w: World, inviteId: string, on = true, name = "candidate") => as(w, name).mutation(api.candidate.invites.share, { inviteId, share: on });

/** An approved sample for a candidate (C1's receipt state), so they can share. */
async function approveSample(w: World, candidateId: Id<"users">) {
  await w.t.run(async (ctx) => {
    const sourceId = await ctx.db.insert("sources", { candidateId, kind: "link", status: "ingested", url: "https://example.test/x", createdAt: 1 });
    await ctx.db.insert("receipts", { candidateId, sourceId, excerptIds: [], version: 1, state: "approved", claim: "c", viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 });
  });
}

/** More candidates, onboarded and eligible for the job, as `buildWorld` makes them. */
async function candidates(w: World, n: number, prefix = "c"): Promise<string[]> {
  const names: string[] = [];
  await w.t.run(async (ctx) => {
    const { CONSENT_IN_FORCE } = await import("./world.test-helper");
    for (let i = 0; i < n; i++) {
      const name = `${prefix}${i}`;
      const id = await insertUser(ctx, name, "candidate");
      await ctx.db.insert("candidateSettings", { userId: id, visible: true, deleted: false, consent: CONSENT_IN_FORCE, rightsAttestedAt: 1 });
      await ctx.db.insert("eligibilityDecisions", { candidateId: id, jobId: w.ids.job, outcome: "allow", version: "test-1" });
      names.push(name);
    }
  });
  for (const name of names) {
    const id = await w.t.run(async (ctx) => (await ctx.db.query("identities").collect()).find((i) => i.subject === name)!.userId);
    await approveSample(w, id);
  }
  return names;
}

describe("who may see and change a job's invite (the server refuses, not just the page)", () => {
  it("Admins and Recruiters of the job's company read the invite and manage its links; nobody else does", async () => {
    const w = await world();
    for (const name of ["admin", "recruiter"]) expect(await outcome(home(w, name)), name).toBe("ok");
    for (const name of ["manager", "unassigned", "viewer", "outsider", "otherManager", "candidate", "operator"]) {
      expect(await outcome(home(w, name)), name).toBe("forbidden");
      expect(await outcome(ensure(w, name)), name).toBe("forbidden");
      expect(await outcome(addSource(w, "board", "", name)), name).toBe("forbidden");
      expect(await outcome(as(w, name).mutation(api.employer.invites.emailInvites, { jobId: w.ids.job, emails: "a@x.com", origin: ORIGIN })), name).toBe("forbidden");
    }
    expect(await outcome(anon(w).query(api.employer.invites.home, { jobId: w.ids.job, origin: ORIGIN }))).toBe("forbidden");
    // Another company's Admin can't reach this job, and this company's recruiter can't reach theirs.
    expect(await outcome(home(w, "recruiter", w.ids.otherJob))).toBe("forbidden");
    expect(await outcome(home(w, "recruiter", "not-an-id"))).toBe("forbidden");
    expect(await w.t.run((ctx) => ctx.db.query("inviteLinks").collect())).toEqual([]);
  });

  it("a removed member is refused", async () => {
    const w = await world();
    await setMembership(w, w.ids.recruiter, { status: "removed" });
    expect(await outcome(home(w))).toBe("forbidden");
    expect(await outcome(ensure(w))).toBe("forbidden");
  });

  it("every team member on the job may make their own referral link; hiring managers only when assigned", async () => {
    const w = await world();
    for (const name of ["admin", "recruiter", "manager"]) expect(await outcome(as(w, name).mutation(api.employer.invites.getReferral, { jobId: w.ids.job })), name).toBe("ok");
    for (const name of ["unassigned", "viewer", "outsider", "otherManager", "candidate", "operator"]) {
      expect(await outcome(as(w, name).mutation(api.employer.invites.getReferral, { jobId: w.ids.job })), name).toBe("forbidden");
      expect(await outcome(as(w, name).query(api.employer.invites.referral, { jobId: w.ids.job, origin: ORIGIN })), name).toBe("forbidden");
    }
  });
});

describe("an invite link works only for a published, open job at an approved company", () => {
  it("opens the job's invite, and nothing for an unknown or malformed code", async () => {
    const w = await world();
    const code = await plainCode(w);
    expect(code).toMatch(/^[0-9a-f]{24}$/);
    const p = await page(w, code);
    expect(p).toMatchObject({ state: "open", company: "Acme", jobTitle: "Support Automation Engineer" });
    if (p.state !== "open") throw new Error("open");
    expect(p.requirements.length).toBe(4);
    expect(p.referral).toBeNull();
    for (const bad of ["0".repeat(24), "not-a-code", "", code.toUpperCase(), `${code}x`]) expect(await page(w, bad), bad).toEqual({ state: "inactive" });
  });

  it("a draft or closed job, or a company that isn't approved, opens nothing and can't make links", async () => {
    for (const change of [{ job: { status: "closed" as const } }, { job: { status: "draft" as const } }, { company: { status: "suspended" as const } }, { company: { status: "rejected" as const } }, { company: { domainVerified: false } }]) {
      const w = await world();
      const code = await plainCode(w);
      await w.t.run(async (ctx) => {
        if ("job" in change) await ctx.db.patch(w.ids.job, change.job!);
        if ("company" in change) await ctx.db.patch(w.ids.company, change.company!);
      });
      const label = JSON.stringify(change);
      expect(await page(w, code), label).toEqual({ state: "inactive" });
      expect(await outcome(start(w, code)), label).toBe("invite_inactive");
      expect(await open(w, code), label).toEqual({ counted: false });
      if ("company" in change || change.job!.status === "draft") {
        expect(await outcome(addSource(w, "board")), label).toMatch(/invite_inactive|forbidden/);
      }
    }
  });

  it("a published job without its published version opens nothing (it never shows the draft)", async () => {
    const w = await world();
    const code = await plainCode(w);
    await w.t.run(async (ctx) => {
      for (const row of await ctx.db.query("jobVersions").withIndex("by_job", (q) => q.eq("jobId", w.ids.job)).collect()) await ctx.db.delete(row._id);
    });
    expect(await page(w, code)).toEqual({ state: "inactive" });
    expect(await outcome(start(w, code))).toBe("invite_inactive");
  });

  it("there is one plain link per job, made once", async () => {
    const w = await world();
    await ensure(w);
    await ensure(w, "admin");
    const links = await w.t.run((ctx) => ctx.db.query("inviteLinks").collect());
    expect(links.filter((l) => l.kind === "ats")).toHaveLength(1);
  });

  it("a tagged source or referral link opens the same job's invite", async () => {
    const w = await world();
    await plainCode(w);
    await addSource(w, "board", "Austin tech jobs board");
    await as(w, "manager").mutation(api.employer.invites.getReferral, { jobId: w.ids.job });
    const view = await home(w);
    const board = view.links.find((l) => l.kind === "board")!;
    expect(board.label).toBe("Job board posting: Austin tech jobs board");
    expect(await page(w, codeOf(board.url))).toMatchObject({ state: "open", jobTitle: "Support Automation Engineer" });
    const ref = await as(w, "manager").query(api.employer.invites.referral, { jobId: w.ids.job, origin: ORIGIN });
    expect(await page(w, codeOf(ref.link!.url))).toMatchObject({ state: "open", jobTitle: "Support Automation Engineer", referral: { canShow: false } });
  });
});

describe("counting: opened once per link per browser, started once per candidate, shared while sharing", () => {
  it("opening counts once per link per browser, and the employer's own preview doesn't count", async () => {
    const w = await world();
    const code = await plainCode(w);
    await addSource(w, "event", "Meetup");
    const event = codeOf((await home(w)).links.find((l) => l.kind === "event")!.url);
    expect(await open(w, code, BROWSER(1))).toEqual({ counted: true });
    expect(await open(w, code, BROWSER(1))).toEqual({ counted: false });
    expect(await open(w, code, BROWSER(2))).toEqual({ counted: true });
    expect(await open(w, event, BROWSER(1))).toEqual({ counted: true });
    // A member of the job's team previewing it: never counted.
    for (const name of ["admin", "recruiter", "manager"]) expect(await open(w, code, BROWSER(9), name), name).toEqual({ counted: false });
    // A malformed browser id counts nothing.
    expect(await open(w, code, "nope")).toEqual({ counted: false });
    const view = await home(w);
    expect(view.links.find((l) => l.kind === "ats")!.opened).toBe(2);
    expect(view.links.find((l) => l.kind === "event")!.opened).toBe(1);
    expect(view.totals.opened).toBe(3);
    // Only hashes are kept, never the browser id.
    const opens = await w.t.run((ctx) => ctx.db.query("inviteOpens").collect());
    expect(opens).toHaveLength(3);
    for (const row of opens) expect(JSON.stringify(row)).not.toContain(BROWSER(1));
  });

  it("starting counts once per candidate and job, from whichever link they started first", async () => {
    const w = await world();
    const code = await plainCode(w);
    await addSource(w, "board");
    const board = codeOf((await home(w)).links.find((l) => l.kind === "board")!.url);
    await start(w, board);
    await start(w, board);
    await start(w, code);
    const view = await home(w);
    expect(view.links.find((l) => l.kind === "board")!.started).toBe(1);
    expect(view.links.find((l) => l.kind === "ats")!.started).toBe(0);
    expect(await invites(w)).toHaveLength(1);
    // Only a candidate can start.
    for (const name of ["recruiter", "operator"]) expect(await outcome(start(w, code, name)), name).toBe("forbidden");
    expect(await outcome(anon(w).mutation(api.candidate.invites.start, { code }))).toBe("forbidden");
  });

  it("sharing needs confirmed sharing choices and an approved sample; shared counts only current, visible sharers", async () => {
    const w = await world();
    const code = await plainCode(w);
    const { inviteId } = await start(w, code);
    expect((await invites(w))[0]).toMatchObject({ company: "Acme", jobTitle: "Support Automation Engineer", open: true, shared: false, shareProblem: "no_approved_sample" });
    expect(await outcome(share(w, inviteId))).toBe("no_approved_sample");
    await approveSample(w, w.ids.candidate);
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((r) => r.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { rightsAttestedAt: undefined });
    });
    expect(await outcome(share(w, inviteId))).toBe("sharing_choices_needed");
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((r) => r.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { rightsAttestedAt: 1 });
    });
    expect(await outcome(share(w, inviteId))).toBe("ok");
    expect((await invites(w))[0]).toMatchObject({ shared: true, shareProblem: null });
    expect((await home(w)).totals.shared).toBe(1);
    // A candidate who hides their profile is no longer counted (authz's candidate gate on every count).
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((r) => r.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { visible: false });
    });
    expect((await home(w)).totals.shared).toBe(0);
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((r) => r.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { visible: true });
    });
    // Stop sharing: the count drops.
    await share(w, inviteId, false);
    expect((await home(w)).totals.shared).toBe(0);
    expect((await invites(w))[0]!.shared).toBe(false);
    // Another candidate can't touch this invite.
    expect(await outcome(share(w, inviteId, true, "candidate2"))).toBe("forbidden");
  });
});

describe("totals only: nothing says who opened, started or shared", () => {
  it("the invite payload never carries a candidate id, name or which link anyone used", async () => {
    const w = await world();
    const code = await plainCode(w);
    const [first] = await candidates(w, 3);
    for (const name of [first!, "c1", "c2"]) {
      const { inviteId } = await start(w, code, name);
      await share(w, inviteId, true, name);
    }
    const view = await home(w);
    const text = JSON.stringify(view);
    const ids = await w.t.run(async (ctx) => (await ctx.db.query("users").collect()).filter((u) => u.role === "candidate").map((u) => u._id));
    for (const id of ids) expect(text).not.toContain(id);
    const inviteIds = await w.t.run(async (ctx) => (await ctx.db.query("candidateInvites").collect()).map((r) => r._id));
    for (const id of inviteIds) expect(text).not.toContain(id);
    expect(text).not.toMatch(/candidate|startedAt|sharedAt/i);
    expect(view.totals).toEqual({ opened: 0, started: 3, shared: 3 });
  });
});

describe("small-count suppression (minimum 3) in the employer's rows", () => {
  it("hides a shared count where fewer than 3 started, and the next smallest when only one row would be hidden", async () => {
    const w = await world();
    const plain = await plainCode(w);
    await addSource(w, "board");
    await addSource(w, "careers");
    const links = (await home(w)).links;
    const board = codeOf(links.find((l) => l.kind === "board")!.url);
    const careers = codeOf(links.find((l) => l.kind === "careers")!.url);
    const people = await candidates(w, 9);
    // plain: 5 started; board: 1 started; careers: 3 started. Everyone shares.
    const plan: [string, string][] = [...people.slice(0, 5).map((n) => [n, plain] as [string, string]), [people[5]!, board], ...people.slice(6, 9).map((n) => [n, careers] as [string, string])];
    for (const [name, code] of plan) {
      const { inviteId } = await start(w, code, name);
      await share(w, inviteId, true, name);
    }
    const view = await home(w);
    const row = (kind: string) => view.links.find((l) => l.kind === kind)!;
    expect(row("ats")).toMatchObject({ started: 5, shared: 5 });
    expect(row("board")).toMatchObject({ started: 1, shared: null });
    // The lone hidden row hides the smallest shown row too (careers, 3 started), so board can't be worked out.
    expect(row("careers")).toMatchObject({ started: 3, shared: null });
    expect(view.totals).toEqual({ opened: 0, started: 9, shared: 9 });
  });

  it("pools every referral link into one row that names no one", async () => {
    const w = await world();
    await plainCode(w);
    for (const name of ["admin", "manager"]) await as(w, name).mutation(api.employer.invites.getReferral, { jobId: w.ids.job });
    const view = await home(w);
    expect(view.referrals).toEqual({ links: 2, opened: 0, started: 0, shared: 0 });
    expect(JSON.stringify(view)).not.toContain(w.ids.manager);
    // One person started from a referral and shared: the pooled row's shared count is hidden.
    const refCode = codeOf((await as(w, "admin").query(api.employer.invites.referral, { jobId: w.ids.job, origin: ORIGIN })).link!.url);
    const [person] = await candidates(w, 1);
    const { inviteId } = await start(w, refCode, person);
    await share(w, inviteId, true, person);
    expect((await home(w)).referrals).toEqual({ links: 2, opened: 0, started: 1, shared: null });
  });
});

describe("source links", () => {
  it("adds a tagged link with an optional name, refuses an unknown kind, a bad name and too many", async () => {
    const w = await world();
    await plainCode(w);
    expect(await outcome(addSource(w, "ats"))).toBe("invalid_request");
    expect(await outcome(addSource(w, "referral"))).toBe("invalid_request");
    expect(await outcome(addSource(w, "tiktok"))).toBe("invalid_request");
    expect(await outcome(addSource(w, "board", "x".repeat(61)))).toBe("label_too_long");
    expect(await outcome(addSource(w, "board", "Visit evil.click"))).toBe("label_link");
    expect(await outcome(addSource(w, "board", "Hidden​name"))).toBe("label_characters");
    for (let i = 0; i < 20; i++) await addSource(w, "event", `Event ${i}`);
    expect(await outcome(addSource(w, "event"))).toBe("source_limit");
  });

  it("a used link can't be removed; an unused source link can; the plain link and referral links never through this", async () => {
    const w = await world();
    const plain = await plainCode(w);
    await addSource(w, "board");
    await addSource(w, "careers");
    let links = (await home(w)).links;
    const board = links.find((l) => l.kind === "board")!;
    const careers = links.find((l) => l.kind === "careers")!;
    await open(w, codeOf(board.url));
    links = (await home(w)).links;
    expect(links.find((l) => l.kind === "board")!.removable).toBe(false);
    expect(links.find((l) => l.kind === "careers")!.removable).toBe(true);
    expect(links.find((l) => l.kind === "ats")!.removable).toBe(false);
    const remove = (linkId: string, name = "recruiter") => outcome(as(w, name).mutation(api.employer.invites.removeSource, { jobId: w.ids.job, linkId }));
    expect(await remove(board.id)).toBe("link_used");
    expect(await remove(links.find((l) => l.kind === "ats")!.id)).toBe("forbidden");
    expect(await remove(careers.id, "manager")).toBe("forbidden");
    // A source link of another job of the same company can't be removed through this job.
    const otherLink = await w.t.run(async (ctx) => {
      const jobId = await ctx.db.insert("jobs", { companyId: w.ids.company, status: "draft", ...jobRowFields(starterDraft("Second job"), 1) });
      return ctx.db.insert("inviteLinks", { companyId: w.ids.company, jobId, code: "f".repeat(24), kind: "board", label: "", opened: 0, started: 0, createdAt: 1 });
    });
    expect(await remove(otherLink)).toBe("forbidden");
    expect(await w.t.run((ctx) => ctx.db.get(otherLink))).not.toBeNull();
    expect(await remove(careers.id)).toBe("ok");
    expect(await page(w, codeOf(careers.url))).toEqual({ state: "inactive" });
    // A started (but never opened) link is used too.
    await addSource(w, "event");
    const event = (await home(w)).links.find((l) => l.kind === "event")!;
    await start(w, codeOf(event.url));
    expect(await remove(event.id)).toBe("link_used");
    void plain;
  });
});

describe("messages are composed with the company's template and always keep the locked lines", () => {
  it("the invite message is core composeEmail with the saved template and the plain link", async () => {
    const w = await world();
    const code = await plainCode(w);
    const link = `${ORIGIN}/invite/${code}`;
    expect((await home(w)).message).toEqual((({ subject, body }) => ({ subject, body }))(composeEmail("invite", { job: "Support Automation Engineer", company: "Acme", link })));
    await as(w, "admin").mutation(api.employer.settings.saveTemplate, { companyId: w.ids.company, kind: "invite", subject: "Your work for {job}", intro: "Hello from {company}." });
    const message = (await home(w)).message!;
    expect(message.subject).toBe("Your work for Support Automation Engineer");
    expect(message.body.startsWith("Hello from Acme.")).toBe(true);
    for (const line of TEMPLATES.invite.locked) expect(message.body).toContain(line.replace("{link}", link).replace("{company}", "Acme").replace("{job}", "Support Automation Engineer"));
  });

  it("the referral message uses the referral template and the referrer's own link", async () => {
    const w = await world();
    await as(w, "manager").mutation(api.employer.invites.getReferral, { jobId: w.ids.job });
    const ref = await as(w, "manager").query(api.employer.invites.referral, { jobId: w.ids.job, origin: ORIGIN });
    const expected = composeEmail("referral", { job: "Support Automation Engineer", company: "Acme", link: ref.link!.url });
    expect(ref.message).toEqual({ subject: expected.subject, body: expected.body });
    expect(ref.message!.body).toContain(ref.link!.url);
  });

  it("refuses an origin that isn't a plain http(s) origin", async () => {
    const w = await world();
    await plainCode(w);
    for (const origin of ["javascript:alert(1)", "https://x.example/path", "ftp://x.example", "not a url", ""]) {
      expect(await outcome(as(w, "recruiter").query(api.employer.invites.home, { jobId: w.ids.job, origin })), origin).toBe("invalid_request");
    }
  });
});

describe("emailing applicants: counts only, the addresses are never kept", () => {
  it("checks the addresses, keeps the count, and stores no address anywhere", async () => {
    const w = await world();
    await plainCode(w);
    const send = (emails: string) => as(w, "recruiter").mutation(api.employer.invites.emailInvites, { jobId: w.ids.job, emails, origin: ORIGIN });
    expect(await outcome(send("  "))).toBe("emails_missing");
    expect(await outcome(send("ok@x.com nope"))).toBe("emails_invalid");
    expect(await send("Ana@Applicant.example, bo@applicant.example; ana@applicant.example")).toEqual({ count: 2 });
    expect((await home(w)).emailed).toBe(2);
    expect(await send("cy@applicant.example")).toEqual({ count: 1 });
    expect((await home(w)).emailed).toBe(3);
    const everything = await w.t.run(async (ctx) => {
      const tables = ["inviteLinks", "inviteOpens", "candidateInvites", "auditLog", "companyAudit", "rateBuckets"] as const;
      const rows: unknown[] = [];
      for (const table of tables) rows.push(...(await ctx.db.query(table).collect()));
      return JSON.stringify(rows);
    });
    expect(everything).not.toMatch(/applicant\.example|ana@|bo@/i);
  });

  it("refuses a closed job", async () => {
    const w = await world();
    await plainCode(w);
    await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "closed" }));
    expect(await outcome(as(w, "recruiter").mutation(api.employer.invites.emailInvites, { jobId: w.ids.job, emails: "a@x.com", origin: ORIGIN }))).toBe("invite_inactive");
  });
});

describe("referrals", () => {
  it("one personal link per member per job; the referrer sees counts only when no one person's share can show", async () => {
    const w = await world();
    const get = () => as(w, "admin").mutation(api.employer.invites.getReferral, { jobId: w.ids.job });
    const mine = () => as(w, "admin").query(api.employer.invites.referral, { jobId: w.ids.job, origin: ORIGIN });
    expect((await mine()).link).toBeNull();
    await get();
    await get();
    expect((await w.t.run((ctx) => ctx.db.query("inviteLinks").collect())).filter((l) => l.kind === "referral")).toHaveLength(1);
    const code = codeOf((await mine()).link!.url);
    expect((await mine()).link!.counts).toEqual({ ready: false });
    for (let i = 1; i <= 3; i++) await open(w, code, BROWSER(i));
    expect((await mine()).link!.counts).toEqual({ ready: true, opened: 3, started: 0, shared: null });
    const people = await candidates(w, 3);
    for (const name of people) {
      const { inviteId } = await start(w, code, name);
      if (name === people[0]) await share(w, inviteId, true, name);
    }
    expect((await mine()).link!.counts).toEqual({ ready: true, opened: 3, started: 3, shared: 1 });
    // Another member sees only their own (none), never the admin's.
    expect((await as(w, "recruiter").query(api.employer.invites.referral, { jobId: w.ids.job, origin: ORIGIN })).link).toBeNull();
    // Once the job closes, a member who has no referral link yet can't make one.
    await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "closed" }));
    expect(await outcome(as(w, "recruiter").mutation(api.employer.invites.getReferral, { jobId: w.ids.job }))).toBe("invite_inactive");
  });

  it("names the referrer only after they opt in and the candidate asks, and only while they're on the team", async () => {
    const w = await world();
    await as(w, "manager").mutation(api.employer.invites.getReferral, { jobId: w.ids.job });
    const code = codeOf((await as(w, "manager").query(api.employer.invites.referral, { jobId: w.ids.job, origin: ORIGIN })).link!.url);
    const name = (value: string | null) => as(w, "manager").mutation(api.employer.invites.setReferrerName, { jobId: w.ids.job, name: value });
    const referrer = () => anon(w).query(api.invite.page.referrer, { code });
    expect(await referrer()).toBeNull();
    expect(await page(w, code)).toMatchObject({ referral: { canShow: false } });
    expect(await outcome(name(""))).toBe("name_missing");
    expect(await outcome(name("me@evil.com"))).toBe("name_link");
    await name("Priya Shah");
    expect(await page(w, code)).toMatchObject({ referral: { canShow: true } });
    expect(await referrer()).toEqual({ name: "Priya Shah" });
    // The candidate's own invite shows the name only after they choose to see it.
    await approveSample(w, w.ids.candidate);
    const { inviteId } = await start(w, code);
    expect((await invites(w))[0]!.referral).toEqual({ canShow: true, name: null });
    await as(w, "candidate").mutation(api.candidate.invites.showReferrer, { inviteId, show: true });
    expect((await invites(w))[0]!.referral).toEqual({ canShow: true, name: "Priya Shah" });
    // Opting out hides it again everywhere.
    await name(null);
    expect(await referrer()).toBeNull();
    expect((await invites(w))[0]!.referral).toEqual({ canShow: false, name: null });
    // A removed member is never named.
    await name("Priya Shah");
    await setMembership(w, w.ids.manager, { status: "removed" });
    expect(await referrer()).toBeNull();
    // Nothing on the invite page or the candidate's list carries the referrer's email or user id.
    expect(JSON.stringify(await page(w, code))).not.toContain(w.ids.manager);
    expect(JSON.stringify(await invites(w))).not.toContain(w.ids.manager);
  });

  it("a plain or source link never names anyone", async () => {
    const w = await world();
    const code = await plainCode(w);
    expect(await anon(w).query(api.invite.page.referrer, { code })).toBeNull();
    // Even a name stored on a non-referral link (never written by the app) is not shown.
    await w.t.run(async (ctx) => {
      const link = (await ctx.db.query("inviteLinks").withIndex("by_code", (q) => q.eq("code", code)).first())!;
      await ctx.db.patch(link._id, { referrerName: "Someone", memberId: w.ids.admin });
    });
    expect(await anon(w).query(api.invite.page.referrer, { code })).toBeNull();
    expect(await page(w, code)).toMatchObject({ referral: null });
  });
});

describe("closing the job", () => {
  it("ends every invite share made for it, and reopen waits until they have ended", async () => {
    const w = await world();
    const code = await plainCode(w);
    await approveSample(w, w.ids.candidate);
    const { inviteId } = await start(w, code);
    await share(w, inviteId);
    await as(w, "recruiter").mutation(api.employer.jobs.close, { jobId: w.ids.job, reason: "filled" });
    const row = await w.t.run((ctx) => ctx.db.get(inviteId));
    expect(row).toMatchObject({ shared: false });
    expect(row!.endedAt).toBeTypeOf("number");
    expect((await invites(w))[0]).toMatchObject({ open: false, shared: false });
    expect(await outcome(share(w, inviteId))).toBe("invite_inactive");
    expect(await page(w, code)).toEqual({ state: "inactive" });
  });

  it("reopen is refused while an invite share made before the close is still on", async () => {
    const w = await world();
    const code = await plainCode(w);
    await approveSample(w, w.ids.candidate);
    const { inviteId } = await start(w, code);
    await share(w, inviteId);
    // A close that has not reached this share yet.
    await w.t.run((ctx) => ctx.db.patch(w.ids.job, { status: "closed", closedAt: Date.now() + 1000 }));
    expect(await outcome(as(w, "recruiter").mutation(api.employer.jobs.reopen, { jobId: w.ids.job }))).toBe("close_in_progress");
  });
});

describe("the candidate's export includes their invites", () => {
  it("lists each invite with the job, company, how they came and their sharing, and nothing about anyone else", async () => {
    const w = await world();
    await as(w, "manager").mutation(api.employer.invites.getReferral, { jobId: w.ids.job });
    const ref = codeOf((await as(w, "manager").query(api.employer.invites.referral, { jobId: w.ids.job, origin: ORIGIN })).link!.url);
    await start(w, ref);
    await start(w, await plainCode(w), "candidate2");
    const data = await as(w, "candidate").query(api.candidate.exportData.exportData, {});
    expect(data.invites).toEqual([
      { jobId: w.ids.job, jobTitle: "Support Automation Engineer", company: "Acme", via: "referral", startedAt: expect.any(Number), shared: false, sharedAt: null, endedAt: null, showReferrer: false },
    ]);
    expect(JSON.stringify(data)).not.toContain(w.ids.otherCandidate);
    expect(JSON.stringify(data)).not.toContain(w.ids.manager);
  });
});
