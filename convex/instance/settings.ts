import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import {
  postIncident as postIncidentAuthz,
  publicInstance,
  publicStatus,
  readInstanceSettings,
  resolveIncident as resolveIncidentAuthz,
  setInstanceMode,
  setInstanceName,
  setMaintenance as setMaintenanceAuthz,
} from "../authz/instance";

/**
 * IN1: the operator's Instance page and the public readers (prototype instance.js, fulfil.js). Each function hands the
 * request to convex/authz, which authorizes it, reads or writes the protected tables and audits the change in the same
 * transaction. Nothing here reads a protected table. The operator read is a mutation only because it is audited.
 */
export const read = mutation({ args: {}, handler: (ctx) => readInstanceSettings(ctx) });

export const setMode = mutation({
  args: { mode: v.union(v.literal("single"), v.literal("multiple")) },
  handler: (ctx, { mode }) => setInstanceMode(ctx, mode),
});

export const setName = mutation({
  args: { name: v.union(v.string(), v.null()) },
  handler: (ctx, { name }) => setInstanceName(ctx, name),
});

/** WS1: turn maintenance on or off. The operator workspace and the public pages stay reachable while it is on. */
export const setMaintenance = mutation({
  args: { on: v.boolean() },
  handler: (ctx, { on }) => setMaintenanceAuthz(ctx, on),
});

export const postIncident = mutation({
  args: { title: v.string(), part: v.string(), state: v.string(), detail: v.optional(v.string()) },
  handler: (ctx, input) => postIncidentAuthz(ctx, input),
});

export const resolveIncident = mutation({
  args: { incidentId: v.string() },
  handler: (ctx, { incidentId }) => resolveIncidentAuthz(ctx, incidentId),
});

/** Public: who this Truthboard is run for (sign-in, For employers, the landing page). */
export const instance = query({ args: {}, handler: (ctx) => publicInstance(ctx) });

/** Public: the status page's incidents. */
export const status = query({ args: {}, handler: (ctx) => publicStatus(ctx) });
