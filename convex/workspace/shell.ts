import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { readOperatorHome, setGettingStartedDismissed, workspaceView } from "../authz/workspace";

/**
 * WS1: the workspace shell. Each function hands the request to convex/authz, which decides it and reads the protected
 * tables. Nothing here reads a protected table.
 */
// The four workspaces (core `WORKSPACE_AREAS`); a test checks the two lists agree.
const area = v.union(v.literal("candidate"), v.literal("recruiter"), v.literal("manager"), v.literal("operator"));

/** The gate before every workspace page: which system page to show instead, or `open`. */
export const gate = query({
  args: { area, page: v.string() },
  handler: (ctx, request) => workspaceView(ctx, request),
});

/** Operator Home: each built queue's open count and the oldest item's age. Audited, so a mutation. */
export const operatorHome = mutation({ args: {}, handler: (ctx) => readOperatorHome(ctx) });

/** The Admin's Getting started checklist: dismiss it, or undo the dismissal. */
export const setGettingStarted = mutation({
  args: { dismissed: v.boolean() },
  handler: (ctx, { dismissed }) => setGettingStartedDismissed(ctx, dismissed),
});
