import type { PolicyGap, SignInMethodsView } from "./accountSecurityTypes";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export type { PolicyGap, SignInMethodsView };

/** (AC1) Your account: the signed-in employer member's own page. Never another person's data, never a session id. */
export type AccountHome = {
  name: string | null;
  email: string | null;
  companyName: string | null;
  teamRole: "admin" | "recruiter" | "hiring_manager" | null;
  domain: string | null;
  domainManaged: boolean;
  methods: SignInMethodsView;
  twoStepRequired: boolean;
  gaps: PolicyGap[];
  sessionHours: number;
  domainOnly: boolean;
  sessions: { id: Id<"signInSessions">; device: string; startedAt: number; current: boolean }[];
  log: { at: number; kind: Doc<"securityLog">["kind"]; detail: string | null }[];
};

export type FactorChange = { kind: "removePasskey"; passkeyId: string } | { kind: "disconnectGoogle" } | { kind: "turnOffTwoStep" };

const notYet = (): never => {
  throw new Error("not implemented");
};

export async function readAccountHome(_ctx: QueryCtx): Promise<AccountHome> {
  return notYet();
}
export async function saveAccountName(_ctx: MutationCtx, _name: string): Promise<void> {
  return notYet();
}
export async function signOutSession(_ctx: MutationCtx, _sessionId: Id<"signInSessions">): Promise<void> {
  return notYet();
}
export async function signOutOtherSessions(_ctx: MutationCtx): Promise<{ ended: number }> {
  return notYet();
}
export async function useSignInEmail(_ctx: MutationCtx): Promise<void> {
  return notYet();
}
export async function checkFactorChange(_ctx: MutationCtx, _change: FactorChange): Promise<void> {
  return notYet();
}
export async function recordFactorChange(_ctx: MutationCtx, _change: FactorChange, _after: SignInMethodsView | null): Promise<void> {
  return notYet();
}
