import {
  checkDecisionNote, checkNewRequestTitle, checkRequestFields, decisionNoteMessage, isEditableRequest, isOpenRequest, isRestartableRequest, jobFromRequest,
  jobLocationLabel, newRequestTitleMessage, nextRequestState, requestFindings, requestPayLabel,
  type JobRequestAction, type JobRequestFields, type JobRequestState, type RequestFinding,
} from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  FORBIDDEN, type Capability, type CompanyRole, type JobDraftCapability, type JobRequestDecideCapability, type JobRequestReadCapability, type JobRequestWriteCapability,
} from "./contract";
import { companyMinSamples, insertDraftJob } from "./employerJobs";
import { requireActor, requireCapability } from "./guards";
import { authorize } from "./index";
import { appendAudit } from "./logs";

/**
 * Q1: job requests (build plan Q1, spec 6b, 6d; prototype requisitions.js). A hiring manager writes a request; an Admin,
 * or only the named approver while one is named (E1), decides; approving creates exactly one unpublished draft job of
 * the company, pre-filled from the request, through J2's `insertDraftJob`. Every writer checks its
 * `employer.jobRequest` capability first (`requireCapability`, `requireActor`) and acts only on a request of the
 * capability's company; the field rules are core `checkRequestFields` and `requestFindings`, so the page and the server
 * agree. Requests are employer-internal: no candidate data, no candidate reader, and the draft job they create is never
 * published by this path.
 *
 * Who sees what (Z1 README): a hiring manager reads only their own requests; an Admin reads every request of the
 * company that was sent for approval (`sentAt`), never another person's draft. Anything else is refused like a missing
 * request (opaque `forbidden`), so the API is not an oracle for which requests exist.
 *
 * State changes are audited and recorded in the request's history in the same transaction. Saving a draft is neither:
 * nothing about a draft leaves its author until it is sent (prototype: edits are not history entries).
 *
 * TODO(RL1): rate-limit creating and saving requests once the limits are decided (one bucket per user).
 * TODO(NT1): tell the author about a decision, and the deciders about a new or resubmitted request (prototype notify.js).
 * TODO(EN1): request counts by status and how long each open request has waited (prototype enhance.js).
 * TODO(EN2): the live job status line's reminder when changes are asked (prototype enhance2.js).
 */
type Requests = Capability<"employer.jobRequest">;

/** A list reads at most this many requests, the most recent first (`more` says when there are more). */
export const MAX_REQUESTS_LISTED = 200;
/** A request's history shows at most this many entries, oldest first. */
export const MAX_HISTORY = 200;

const fail = (code: string): never => {
  throw new ConvexError(code);
};

function held(capability: Requests, access: "write" | "read" | "decide") {
  const checked = requireCapability(capability, "employer.jobRequest", { access });
  const role = checked.companyRole;
  if (role !== "admin" && role !== "hiring_manager") return fail(FORBIDDEN);
  return { actorId: requireActor(checked).userId, companyId: checked.companyId!, role: role as "admin" | "hiring_manager" };
}

/** The request, only if it belongs to the company; anything else is refused like a missing request. */
async function ownRequest(ctx: QueryCtx, companyId: Id<"companies">, requestId: Id<"jobRequests">): Promise<Doc<"jobRequests">> {
  const row = await ctx.db.get(requestId);
  if (!row || row.companyId !== companyId) return fail(FORBIDDEN);
  return row!;
}

/** The author's own request: a hiring manager acts only on what they wrote. */
async function authored(ctx: QueryCtx, companyId: Id<"companies">, actorId: Id<"users">, requestId: Id<"jobRequests">): Promise<Doc<"jobRequests">> {
  const row = await ownRequest(ctx, companyId, requestId);
  if (row.authorId !== actorId) return fail(FORBIDDEN);
  return row;
}

/** Whether a reader with this role may see this request: the author their own; an Admin a request that was sent. */
const visibleTo = (row: Doc<"jobRequests">, actorId: Id<"users">, role: CompanyRole | undefined): boolean =>
  role === "hiring_manager" ? row.authorId === actorId : role === "admin" ? row.sentAt !== undefined : false;

const fieldsOf = (row: Doc<"jobRequests">): JobRequestFields => ({
  title: row.title, reason: row.reason, headcount: row.headcount, start: row.start, location: row.location, city: row.city,
  payMin: row.payMin, payMax: row.payMax, payPeriod: row.payPeriod, suggestions: row.suggestions.map((s) => ({ name: s.name, evidence: s.evidence })),
});

/** The state an action moves the request to, or the refusal `request_state`. */
function moved(row: Doc<"jobRequests">, action: JobRequestAction): JobRequestState {
  const to = nextRequestState(row.status, action);
  if (to === null) return fail("request_state");
  return to!;
}

type HistoryAction = Doc<"jobRequestHistory">["action"];

async function record(
  ctx: MutationCtx, row: Pick<Doc<"jobRequests">, "_id" | "companyId">, who: { actorId: Id<"users">; role: "admin" | "hiring_manager" }, action: HistoryAction, at: number, note?: string,
) {
  await ctx.db.insert("jobRequestHistory", { requestId: row._id, companyId: row.companyId, at, actorId: who.actorId, actorRole: who.role, action, ...(note === undefined ? {} : { note }) });
}

const audit = (ctx: MutationCtx, actorId: Id<"users">, action: string, requestId: Id<"jobRequests">, reason?: string) =>
  appendAudit(ctx, { actorId, action: `jobRequest.${action}`, targetKind: "jobRequest", targetId: requestId, ...(reason === undefined ? {} : { reason }) });

export type RequestResult = { ok: true } | { ok: false; message: string };

// ---- Writers: the hiring manager ----

/** Request a role (prototype `rqNew`): a draft from its title alone, in Texas, one opening, paid by the year. */
export async function createRequest(ctx: MutationCtx, capability: JobRequestWriteCapability, rawTitle: string): Promise<{ ok: true; requestId: Id<"jobRequests"> } | { ok: false; message: string }> {
  const who = held(capability, "write");
  const checked = checkNewRequestTitle(rawTitle);
  if ("problem" in checked) return { ok: false, message: newRequestTitleMessage(checked.problem, checked.hit) };
  const now = Date.now();
  const requestId = await ctx.db.insert("jobRequests", {
    companyId: who.companyId, authorId: who.actorId, status: "draft", title: checked.title, reason: "", headcount: 1, start: "", location: "TX", city: "",
    payMin: null, payMax: null, payPeriod: "year", suggestions: [], createdAt: now, updatedAt: now,
  });
  await record(ctx, { _id: requestId, companyId: who.companyId }, who, "started", now);
  await audit(ctx, who.actorId, "create", requestId);
  return { ok: true, requestId };
}

/** Save the author's draft (or a request sent back for changes) as they type. Findings block sending, not saving. */
export async function saveRequest(ctx: MutationCtx, capability: JobRequestWriteCapability, requestId: Id<"jobRequests">, input: JobRequestFields): Promise<{ findings: RequestFinding[] }> {
  const who = held(capability, "write");
  const row = await authored(ctx, who.companyId, who.actorId, requestId);
  if (!isEditableRequest(row.status)) fail("request_state");
  const checked = checkRequestFields(input);
  if ("problem" in checked) return fail(checked.problem);
  const fields = (checked as { fields: JobRequestFields }).fields;
  await ctx.db.patch(requestId, { ...fields, updatedAt: Date.now() });
  return { findings: requestFindings(fields) };
}

/** Send for approval, or resubmit after changes (prototype `rqSubmit`): refused while any finding stands. */
export async function submitRequest(ctx: MutationCtx, capability: JobRequestWriteCapability, requestId: Id<"jobRequests">): Promise<RequestResult> {
  const who = held(capability, "write");
  const row = await authored(ctx, who.companyId, who.actorId, requestId);
  const to = moved(row, "submit");
  const findings = requestFindings(fieldsOf(row));
  if (findings.length) return { ok: false, message: findings[0]!.text };
  const now = Date.now();
  await ctx.db.patch(requestId, { status: to, updatedAt: now, sentAt: row.sentAt ?? now });
  await record(ctx, row, who, row.status === "changes" ? "resubmitted" : "submitted", now);
  await audit(ctx, who.actorId, "submit", requestId);
  return { ok: true };
}

/** Withdraw an open request (prototype `rqWithdraw`): only its author. Nothing is deleted; the history keeps it. */
export async function withdrawRequest(ctx: MutationCtx, capability: JobRequestWriteCapability, requestId: Id<"jobRequests">): Promise<void> {
  const who = held(capability, "write");
  const row = await authored(ctx, who.companyId, who.actorId, requestId);
  const to = moved(row, "withdraw");
  const now = Date.now();
  await ctx.db.patch(requestId, { status: to, updatedAt: now });
  await record(ctx, row, who, "withdrawn", now);
  await audit(ctx, who.actorId, "withdraw", requestId);
}

/**
 * Start again from a declined or withdrawn request (prototype `rqCopy`): a new linked draft with the same fields. The
 * original keeps its decision; it is never reopened.
 */
export async function restartRequest(ctx: MutationCtx, capability: JobRequestWriteCapability, requestId: Id<"jobRequests">): Promise<{ requestId: Id<"jobRequests"> }> {
  const who = held(capability, "write");
  const row = await authored(ctx, who.companyId, who.actorId, requestId);
  if (!isRestartableRequest(row.status)) fail("request_state");
  const now = Date.now();
  const copyId = await ctx.db.insert("jobRequests", {
    companyId: row.companyId, authorId: row.authorId, status: "draft", ...fieldsOf(row), fromRequestId: row._id, createdAt: now, updatedAt: now,
  });
  await ctx.db.patch(requestId, { updatedAt: now });
  await record(ctx, { _id: copyId, companyId: row.companyId }, who, "restarted_from", now);
  await record(ctx, row, who, "restarted_as", now);
  await audit(ctx, who.actorId, "restart", copyId, `from ${requestId}`);
  return { requestId: copyId };
}

// ---- Writers: the decider ----

/** A decider never decides a request they wrote (a hiring manager who later became an Admin). */
async function toDecide(ctx: MutationCtx, capability: JobRequestDecideCapability, requestId: Id<"jobRequests">) {
  const who = held(capability, "decide");
  if (who.role !== "admin") fail(FORBIDDEN);
  const row = await ownRequest(ctx, who.companyId, requestId);
  if (row.sentAt === undefined || row.authorId === who.actorId) fail(FORBIDDEN);
  return { who, row };
}

/**
 * Approve (prototype `rqDecide` approve, `rqCreateJob`): re-runs the findings, then creates exactly one unpublished
 * draft job of the company from the request through J2's `insertDraftJob` and links it, in one transaction. A second
 * approval is refused by the state (only a request waiting for approval moves to approved). The author gets no access
 * to the job: an Admin assigns it through J1's job access.
 */
export async function approveRequest(
  ctx: MutationCtx, capability: JobRequestDecideCapability, jobs: JobDraftCapability, requestId: Id<"jobRequests">,
): Promise<{ ok: true; jobId: Id<"jobs"> } | { ok: false; message: string }> {
  const { who, row } = await toDecide(ctx, capability, requestId);
  const jobsHeld = requireCapability(jobs, "employer.jobs", { access: "draft" });
  if (jobsHeld.companyId !== who.companyId || requireActor(jobsHeld).userId !== who.actorId) fail(FORBIDDEN);
  const to = moved(row, "approve");
  if (row.jobId !== undefined) fail("request_state");
  const fields = fieldsOf(row);
  const findings = requestFindings(fields);
  if (findings.length) return { ok: false, message: findings[0]!.text };
  const { jobId } = await insertDraftJob(ctx, jobs, jobFromRequest(fields, await companyMinSamples(ctx, who.companyId)), `from job request ${requestId}`);
  const now = Date.now();
  await ctx.db.patch(requestId, { status: to, jobId, updatedAt: now });
  await record(ctx, row, who, "approved", now);
  await audit(ctx, who.actorId, "approve", requestId, `job ${jobId}`);
  return { ok: true, jobId };
}

/** Ask for changes or decline (prototype `rqDecide`): a note is required and held to the person-wording check. Declining creates nothing. */
export async function decideWithNote(
  ctx: MutationCtx, capability: JobRequestDecideCapability, requestId: Id<"jobRequests">, choice: "changes" | "decline", rawNote: string,
): Promise<RequestResult> {
  if (choice !== "changes" && choice !== "decline") fail("invalid_request");
  const { who, row } = await toDecide(ctx, capability, requestId);
  const to = moved(row, choice);
  const checked = checkDecisionNote(rawNote);
  if ("problem" in checked) return { ok: false, message: decisionNoteMessage(choice, checked.problem, checked.hit) };
  const now = Date.now();
  await ctx.db.patch(requestId, { status: to, updatedAt: now });
  await record(ctx, row, who, choice === "changes" ? "changes" : "declined", now, checked.note);
  await audit(ctx, who.actorId, choice === "changes" ? "changes" : "decline", requestId);
  return { ok: true };
}

// ---- Readers ----

export type RequestRow = {
  id: Id<"jobRequests">;
  title: string;
  status: JobRequestState;
  headcount: number | null;
  start: string;
  author: string;
  updatedAt: number;
};

export type RequestsHome =
  | { state: "none" }
  | { state: "forbidden" }
  | { state: "member"; role: Doc<"memberships">["role"] }
  | { state: "author"; companyId: Id<"companies">; requests: RequestRow[]; more: boolean }
  | { state: "decider"; companyId: Id<"companies">; canDecide: boolean; requests: RequestRow[]; more: boolean };

/**
 * How the page names a teammate: their work email while they're an active member, or "A former teammate" once they
 * have left (J1's removal keeps the membership row with status `removed`, so the row alone doesn't mean they're here).
 */
async function teammates(ctx: QueryCtx, companyId: Id<"companies">) {
  const names = new Map<string, string>();
  return async (userId: Id<"users">): Promise<string> => {
    const known = names.get(userId);
    if (known !== undefined) return known;
    const m = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId).eq("userId", userId)).first();
    const name = (m && m.status === "active" ? m.email : undefined) ?? "A former teammate";
    names.set(userId, name);
    return name;
  };
}

/**
 * The Requests page: a hiring manager's own requests, or the Admin queue (every request that was sent). Any other
 * caller gets a state the page explains, never a request.
 */
export async function requestsHome(ctx: QueryCtx): Promise<RequestsHome> {
  const setup = await authorize(ctx, { op: "employer.companySetup" });
  if (setup.allowed) return { state: "none" };
  if (setup.reason !== "already_member") return { state: "forbidden" };
  const self = await authorize(ctx, { op: "self.account" });
  if (!self.allowed) return { state: "forbidden" };
  // A recruiter account has at most one active membership (J1); read a bounded page of its memberships.
  const membership = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", self.capability.actor.userId)).take(100)).find((m) => m.status === "active");
  if (!membership) return { state: "forbidden" };
  const read = await authorize(ctx, { op: "employer.jobRequest", companyId: membership.companyId, access: "read" });
  if (!read.allowed) return { state: "member", role: membership.role };
  const { actorId, companyId, role } = held(read.capability, "read");
  const name = await teammates(ctx, companyId);
  const rows = role === "hiring_manager"
    ? await ctx.db.query("jobRequests").withIndex("by_company_author_updated", (q) => q.eq("companyId", companyId).eq("authorId", actorId)).order("desc").take(MAX_REQUESTS_LISTED + 1)
    : await ctx.db.query("jobRequests").withIndex("by_company_sent", (q) => q.eq("companyId", companyId).gt("sentAt", 0)).order("desc").take(MAX_REQUESTS_LISTED + 1);
  const requests: RequestRow[] = [];
  for (const row of rows.slice(0, MAX_REQUESTS_LISTED)) {
    if (!visibleTo(row, actorId, role)) continue;
    requests.push({ id: row._id, title: row.title, status: row.status, headcount: row.headcount, start: row.start, author: await name(row.authorId), updatedAt: row.updatedAt });
  }
  const more = rows.length > MAX_REQUESTS_LISTED;
  if (role === "hiring_manager") return { state: "author", companyId, requests, more };
  const decide = await authorize(ctx, { op: "employer.jobRequest", companyId, access: "decide" });
  return { state: "decider", companyId, canDecide: decide.allowed, requests, more };
}

export type RequestHistoryEntry = { at: number; actor: string; role: "Admin" | "Hiring manager"; action: HistoryAction; note: string | null };
export type RequestJobLine = { id: Id<"jobs">; title: string; status: "Draft" | "Published" | "Closed" | "Filled" };

/**
 * Why no one can decide a request, for the deciders' note. `approver_wrote_it`: the company names an approver who is
 * an active Admin and also wrote this request. They can't decide their own request and no other Admin may decide while
 * they're named, so an Admin changes the approver in Settings (E1); the authorization rule itself doesn't change.
 */
export type RequestBlocker = "approver_wrote_it";

/** True when the company's named approver (still an active Admin, so `authorize` holds every decision for them) wrote it. */
async function approverWroteIt(ctx: QueryCtx, companyId: Id<"companies">, authorId: Id<"users">): Promise<boolean> {
  const settings = await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", companyId)).take(10);
  if (!settings.some((row) => row.jobRequestApproverId === authorId)) return false;
  const m = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId).eq("userId", authorId)).first();
  return !!m && m.status === "active" && m.role === "admin";
}

export type RequestDetail = {
  id: Id<"jobRequests">;
  title: string;
  status: JobRequestState;
  reason: string;
  headcount: number | null;
  start: string;
  location: string;
  locationLabel: string;
  city: string;
  payMin: number | null;
  payMax: number | null;
  payPeriod: "year" | "hour";
  payLabel: string;
  suggestions: { name: string; evidence: string }[];
  author: string;
  history: RequestHistoryEntry[];
  /** The draft job approval created: its title and status only, never anything about candidates. */
  job: RequestJobLine | null;
  /** The request this draft was started from, when the reader may see it. */
  from: { id: Id<"jobRequests">; title: string } | null;
  /** What blocks sending it, for its author while they can edit it. */
  findings: RequestFinding[];
  can: { edit: boolean; withdraw: boolean; restart: boolean; decide: boolean };
  /** For an Admin, when a request waiting for a decision can't be decided by anyone (see `RequestBlocker`). */
  blocker: RequestBlocker | null;
};

const JOB_STATUS = (job: Doc<"jobs">): RequestJobLine["status"] =>
  job.status === "draft" ? "Draft" : job.status === "published" ? "Published" : job.closeReason === "filled" ? "Filled" : "Closed";

/** One request with its history, for its author or an Admin; anything else is refused like a missing request. */
export async function readRequest(ctx: QueryCtx, capability: JobRequestReadCapability, requestId: Id<"jobRequests">): Promise<RequestDetail> {
  const { actorId, companyId, role } = held(capability, "read");
  const row = await ownRequest(ctx, companyId, requestId);
  if (!visibleTo(row, actorId, role)) fail(FORBIDDEN);
  const name = await teammates(ctx, companyId);
  const entries = await ctx.db.query("jobRequestHistory").withIndex("by_request", (q) => q.eq("requestId", requestId)).take(MAX_HISTORY);
  const history: RequestHistoryEntry[] = [];
  for (const h of entries) {
    if (h.companyId !== companyId) continue;
    history.push({ at: h.at, actor: await name(h.actorId), role: h.actorRole === "admin" ? "Admin" : "Hiring manager", action: h.action, note: h.note ?? null });
  }
  const jobRow = row.jobId ? await ctx.db.get(row.jobId) : null;
  const job = jobRow && jobRow.companyId === companyId ? { id: jobRow._id, title: jobRow.draft.title, status: JOB_STATUS(jobRow) } : null;
  const fromRow = row.fromRequestId ? await ctx.db.get(row.fromRequestId) : null;
  const from = fromRow && fromRow.companyId === companyId && visibleTo(fromRow, actorId, role) ? { id: fromRow._id, title: fromRow.title } : null;
  const mine = role === "hiring_manager" && row.authorId === actorId;
  const edit = mine && isEditableRequest(row.status);
  let decide = false;
  if (role === "admin" && row.status === "submitted" && row.authorId !== actorId) {
    decide = (await authorize(ctx, { op: "employer.jobRequest", companyId, access: "decide" })).allowed;
  }
  const blocker: RequestBlocker | null = role === "admin" && row.status === "submitted" && !decide && await approverWroteIt(ctx, companyId, row.authorId) ? "approver_wrote_it" : null;
  const fields = fieldsOf(row);
  return {
    id: row._id, title: row.title, status: row.status, reason: row.reason, headcount: row.headcount, start: row.start, location: row.location,
    locationLabel: jobLocationLabel(row.location, row.city), city: row.city, payMin: row.payMin, payMax: row.payMax, payPeriod: row.payPeriod,
    payLabel: requestPayLabel(row.payMin, row.payMax, row.payPeriod), suggestions: fields.suggestions, author: await name(row.authorId), history, job, from,
    findings: edit ? requestFindings(fields) : [],
    can: { edit, withdraw: mine && isOpenRequest(row.status), restart: mine && isRestartableRequest(row.status), decide },
    blocker,
  };
}
