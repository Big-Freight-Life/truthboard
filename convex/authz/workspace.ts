import type { AccountLabel, GateDecision, WorkspaceArea } from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN } from "./contract";

/**
 * WS1: the workspace shell's server-side gate (prototype system.js `sysGate`). The web app asks it before rendering any
 * workspace page and shows the system page it names (Maintenance, Session expired, Access denied, Account suspended)
 * in place of the page. It is a page gate, not the data boundary: every read and write on a page is still authorized
 * on its own through `authorize`.
 */
export type WorkspaceView = {
  decision: GateDecision;
  /** The signed-in account, for the shell: its label and the workspaces it can open (the switcher shows at 2+). */
  account: { as: AccountLabel; workspaces: WorkspaceArea[] } | null;
  /** Only with `account-suspended`: the account's company, for the page's heading. */
  companyName: string | null;
};

/** WS1 contract: deny by default until the rules land. */
export async function workspaceView(ctx: QueryCtx, request: { area: WorkspaceArea; page: string }): Promise<WorkspaceView> {
  void ctx; void request;
  return { decision: { kind: "sign-in" }, account: null, companyName: null };
}

/** WS1 contract: `operator.home`, the operator's queue counts. Refused until the reader lands. */
export async function readOperatorHome(ctx: MutationCtx): Promise<never> {
  void ctx;
  throw new ConvexError(FORBIDDEN);
}

/** WS1 contract: the Admin hides or shows the Getting started checklist (`userPrefs`). Refused until the writer lands. */
export async function setGettingStartedDismissed(ctx: MutationCtx, dismissed: boolean): Promise<never> {
  void ctx; void dismissed;
  throw new ConvexError(FORBIDDEN);
}
