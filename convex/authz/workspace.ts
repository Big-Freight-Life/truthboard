import {
  accountWorkspace,
  workspaceGate,
  type AccountLabel,
  type GateDecision,
  type GateFacts,
  type TeamRole,
  type WorkspaceArea,
} from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { resolveSession } from "../identity/resolveSession";
import { verifiedEmail } from "../identity/verifiedEmail";
import { FORBIDDEN } from "./contract";
import { employerSessionExpired, memberGaps } from "./securityState";
import { operatorFields, operatorRead, requireActor } from "./guards";
import { authorize, MEMBERSHIP_SCAN } from "./index";
import { companyApprovalRoute, instanceMode, maintenanceOn } from "./instance";
import { appendAudit } from "./logs";
import { duePolicy } from "./policyState";

/**
 * WS1: the workspace shell's server-side gate (prototype system.js `sysGate`). The web app asks it on the server before
 * rendering any workspace page and shows the system page it names (Maintenance, Session expired, Access denied, Account
 * suspended) in place of the page, so a denied page never reaches the browser. It is a page gate, not the data
 * boundary: every read and write on a page is still authorized on its own through `authorize`.
 */
export type WorkspaceView = {
  decision: GateDecision;
  /** The signed-in account, for the shell: its label and the workspaces it can open (the switcher shows at 2+). */
  account: { as: AccountLabel; workspaces: WorkspaceArea[] } | null;
  /** Only with `account-suspended`: the account's company, for the page's heading. */
  companyName: string | null;
};

/** A page key, as the web app names its pages (prototype page ids such as `company`, `rsettings`, `minbox`). */
const PAGE_KEY = /^[a-z][a-z0-9_-]{0,31}$/;
const TEAM_ROLE_LABEL: Record<TeamRole, AccountLabel> = { admin: "admin", recruiter: "recruiter", hiring_manager: "hiring manager", viewer: "viewer" };

export { MEMBERSHIP_SCAN };

/** The caller's one active membership, or `null`. */
export async function activeMembership(ctx: QueryCtx, userId: Doc<"users">["_id"]): Promise<Doc<"memberships"> | null> {
  const rows = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId)).take(MEMBERSHIP_SCAN);
  return rows.find((m) => m.status === "active") ?? null;
}

export async function workspaceView(ctx: QueryCtx, request: { area: WorkspaceArea; page: string }): Promise<WorkspaceView> {
  if (!PAGE_KEY.test(request.page)) throw new ConvexError("invalid_page");
  const maintenance = await maintenanceOn(ctx);
  const session = await resolveSession(ctx);
  // A token was sent but no longer names a live account (an untrusted issuer, a deleted account, a missing user).
  const identity = await ctx.auth.getUserIdentity();
  const facts: GateFacts = {
    area: request.area,
    page: request.page,
    maintenance,
    session: session.state === "anonymous" ? (identity ? "ended" : "none") : session.state === "needs-session" ? "unregistered" : "active",
    role: session.state === "ready" ? session.role : null,
    teamRole: null,
    companyStatus: null,
    single: companyApprovalRoute(await instanceMode(ctx)) !== "operator_review",
    // RC1: a newer version of the account's policy than it accepted.
    policyDue: session.state === "ready" ? await duePolicy(ctx, session.userId as Doc<"users">["_id"], session.role) : null,
    securityGaps: false,
  };
  let company: Doc<"companies"> | null = null;
  if (session.state === "ready" && session.role === "recruiter") {
    const membership = await activeMembership(ctx, session.userId as Doc<"users">["_id"]);
    if (membership) {
      company = await ctx.db.get(membership.companyId);
      facts.teamRole = membership.role;
      facts.companyStatus = company?.status ?? null;
      // AC1: a member who doesn't meet the company's security policy sees why, and is sent to Your account.
      facts.securityGaps = company ? (await memberGaps(ctx, membership, company, () => verifiedEmail(ctx))).length > 0 : false;
    }
    // AC1: an employer session past the company's session length has ended, as authorize refuses it.
    if (await employerSessionExpired(ctx, session.userId as Doc<"users">["_id"], session.sessionStartedAt)) facts.session = "ended";
  }
  const decision = workspaceGate(facts);
  const own = session.state === "ready" ? accountWorkspace(facts.role, facts.teamRole) : null;
  const account =
    session.state === "ready"
      ? { as: facts.teamRole ? TEAM_ROLE_LABEL[facts.teamRole] : session.role, workspaces: own ? [own] : [] }
      : session.state === "needs-role"
        ? { as: null, workspaces: [] }
        : null;
  return { decision, account, companyName: decision.kind === "account-suspended" ? (company?.name ?? null) : null };
}

/** A day, for the oldest item's age. */
const DAY_MS = 86_400_000;
/** The most items a queue counts; a queue this full is shown as its count at the cap. */
export const HOME_QUEUE_LIMIT = 1000;

/**
 * `operator.home`: one row per queue whose slice exists, with how many items are open and how many whole days the
 * oldest has waited. Counts only, no item details, and never a candidate row. Audited.
 *
 * Registration point: each later queue adds its row here (and its value to `OPERATOR_ENUMS["operator.home"].queue`):
 * requirement reviews (Q1), data requests (DR1), reports and takedown (RP1), fairness flags (B1), candidate requests
 * (RQ1), support (SP1). TODO(Q1, DR1, RP1, B1, RQ1, SP1).
 */
export async function readOperatorHome(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "operator.home" }, async (capability) => {
    const actor = requireActor(capability);
    const now = Date.now();
    const rows = [];
    // Companies waiting for review: submitted and unreviewed. A single-company instance has no review queue (IN1).
    if (companyApprovalRoute(await instanceMode(ctx)) === "operator_review") {
      const read = await ctx.db.query("companies").withIndex("by_status", (q) => q.eq("status", "unreviewed")).take(HOME_QUEUE_LIMIT);
      const waiting = read.filter((c) => c.submittedAt !== undefined);
      const oldest = waiting.length ? Math.min(...waiting.map((c) => c.submittedAt!)) : null;
      rows.push(operatorFields(capability, {
        queue: "companies",
        openCount: waiting.length,
        // When the read stops at the cap there may be more: the page shows the count with a "+", and the age is the
        // oldest among the companies read (the index is in creation order, so in practice the oldest). The cap counts
        // every unreviewed row read, including companies still being set up (not submitted, so not waiting), so
        // `capped` can be true with a small `openCount`, e.g. "12+" when 988 of the rows read are unsubmitted drafts:
        // there may be submitted companies past the cap, so the "+" stays.
        capped: read.length === HOME_QUEUE_LIMIT,
        ageDays: oldest === null ? null : Math.max(0, Math.floor((now - oldest) / DAY_MS)),
      }, ["queue", "openCount", "capped", "ageDays"]));
    }
    await appendAudit(ctx, { actorId: actor.userId, action: "operator.home.read", targetKind: "operator", targetId: "home" });
    return rows;
  });
}

/** The Admin's own Getting started preference: dismissed or not. */
export async function gettingStartedDismissed(ctx: QueryCtx, userId: Doc<"users">["_id"]): Promise<boolean> {
  const row = await ctx.db.query("userPrefs").withIndex("by_user", (q) => q.eq("userId", userId)).first();
  return row?.gettingStartedDismissed === true;
}

/**
 * The Admin hides or shows the Getting started checklist. Only an Admin of the caller's company: the Admin page is the
 * only place it appears. Saved for that Admin only, in `userPrefs`.
 */
export async function setGettingStartedDismissed(ctx: MutationCtx, dismissed: boolean): Promise<void> {
  const self = await authorize(ctx, { op: "self.account" });
  if (!self.allowed) throw new ConvexError(FORBIDDEN);
  const membership = await activeMembership(ctx, requireActor(self.capability).userId);
  if (!membership) throw new ConvexError(FORBIDDEN);
  const settings = await authorize(ctx, { op: "employer.companySettings", companyId: membership.companyId });
  if (!settings.allowed) throw new ConvexError(FORBIDDEN);
  const userId = requireActor(settings.capability).userId;
  const row = await ctx.db.query("userPrefs").withIndex("by_user", (q) => q.eq("userId", userId)).first();
  const now = Date.now();
  if (row) await ctx.db.patch(row._id, { gettingStartedDismissed: dismissed, updatedAt: now });
  else await ctx.db.insert("userPrefs", { userId, gettingStartedDismissed: dismissed, updatedAt: now });
}
