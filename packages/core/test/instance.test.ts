import { describe, expect, it } from "vitest";
import {
  INCIDENT_STATES,
  INSTANCE_MODE_COPY,
  MAX_INCIDENT_DETAIL,
  MAX_INCIDENT_TITLE,
  MAX_INSTANCE_NAME,
  STATUS_PARTS,
  SUGGESTED_INSTANCE_MODE,
  approvesAutomatically,
  incident,
  instanceName,
  countsOnInstance,
  singleModeBlock,
} from "../src/instance";

// Ported from prototype/test.mjs (instance.js, fulfil.js): the pure rules behind the Instance page.
describe("instance mode rules", () => {
  it("labels single company as the usual choice for a new instance, with the prototype's wording", () => {
    expect(SUGGESTED_INSTANCE_MODE).toBe("single");
    expect(INSTANCE_MODE_COPY.single).toEqual(["Single company", "One organization hires here."]);
    expect(INSTANCE_MODE_COPY.multiple).toEqual(["Multiple companies", "Several organizations, each approved by the operator before it can publish."]);
  });

  it("allows single company with one company or none, and refuses more than one", () => {
    expect(singleModeBlock([])).toBeNull();
    expect(singleModeBlock([{ status: "approved" }])).toBeNull();
    expect(singleModeBlock([{ status: "unreviewed" }])).toBeNull();
    expect(singleModeBlock([{ status: "needs-info" }])).toBeNull();
    expect(singleModeBlock([{ status: "approved" }, { status: "approved" }])).toBe("too_many_companies");
    expect(singleModeBlock([{ status: "suspended" }, { status: "approved" }])).toBe("too_many_companies");
  });

  it("refuses single company while the only company is suspended (switching would approve it)", () => {
    expect(singleModeBlock([{ status: "suspended" }])).toBe("company_suspended");
  });

  it("never counts a rejected company: not toward the limit, and not as the only company", () => {
    expect(singleModeBlock([{ status: "rejected" }])).toBeNull();
    expect(singleModeBlock([{ status: "rejected" }, { status: "rejected" }, { status: "approved" }])).toBeNull();
    expect(singleModeBlock([{ status: "rejected" }, { status: "suspended" }])).toBe("company_suspended");
    expect(singleModeBlock([{ status: "rejected" }, { status: "unreviewed" }, { status: "approved" }])).toBe("too_many_companies");
    for (const status of ["unreviewed", "needs-info", "approved", "suspended"] as const) expect(countsOnInstance({ status }), status).toBe(true);
    expect(countsOnInstance({ status: "rejected" })).toBe(false);
    // AC1: a closed company stops counting, so a single-company instance can be set up again.
    expect(countsOnInstance({ status: "closed" })).toBe(false);
  });

  it("approves automatically only on a single-company instance, once the domain is verified, and only a company waiting for approval", () => {
    expect(approvesAutomatically("single", { domainVerified: true, status: "unreviewed" })).toBe(true);
    expect(approvesAutomatically("single", { domainVerified: true, status: "needs-info" })).toBe(true);
    expect(approvesAutomatically("single", { domainVerified: false, status: "unreviewed" })).toBe(false);
    expect(approvesAutomatically("multiple", { domainVerified: true, status: "unreviewed" })).toBe(false);
    for (const status of ["approved", "rejected", "suspended"] as const) expect(approvesAutomatically("single", { domainVerified: true, status }), status).toBe(false);
  });
});

describe("instance name", () => {
  it("is visible text of at most 60 characters; empty clears it", () => {
    expect(instanceName("  Northfield Careers  ")).toEqual({ name: "Northfield Careers" });
    expect(instanceName("")).toEqual({ name: null });
    expect(instanceName("​ ")).toEqual({ name: null });
    expect(instanceName(null)).toEqual({ name: null });
    expect(instanceName("x".repeat(MAX_INSTANCE_NAME))).toEqual({ name: "x".repeat(MAX_INSTANCE_NAME) });
    expect(instanceName("x".repeat(MAX_INSTANCE_NAME + 1))).toEqual({ problem: "instance_name_too_long" });
  });
});

describe("incidents", () => {
  const good = { title: "Sign-in is slow", part: "sign_in", state: "investigating", detail: "We are looking into it." };
  it("lists the status page's parts and the prototype's states", () => {
    expect(STATUS_PARTS.map(([, label]) => label)).toEqual(["Web app", "Sign-in", "Evidence processing", "AI ratings", "Email"]);
    expect(INCIDENT_STATES.map(([, label]) => label)).toEqual(["Investigating", "Identified", "Resolved"]);
  });
  it("accepts a titled incident on a known part, investigating or identified", () => {
    expect(incident(good)).toEqual({ title: "Sign-in is slow", part: "sign_in", state: "investigating", detail: "We are looking into it." });
    expect(incident({ ...good, state: "identified", detail: "  " })).toEqual({ title: "Sign-in is slow", part: "sign_in", state: "identified", detail: null });
    expect(incident({ title: "x".repeat(MAX_INCIDENT_TITLE), part: "email", state: "identified", detail: "y".repeat(MAX_INCIDENT_DETAIL) })).not.toHaveProperty("problem");
  });
  it("refuses a missing or long title, an unknown part or state, a new incident posted resolved, and long details", () => {
    expect(incident({ ...good, title: " " })).toEqual({ problem: "incident_title_required" });
    expect(incident({ ...good, title: "x".repeat(MAX_INCIDENT_TITLE + 1) })).toEqual({ problem: "incident_title_too_long" });
    expect(incident({ ...good, part: "Web app" })).toEqual({ problem: "incident_part_invalid" });
    expect(incident({ ...good, state: "resolved" })).toEqual({ problem: "incident_state_invalid" });
    expect(incident({ ...good, state: "Investigating" })).toEqual({ problem: "incident_state_invalid" });
    expect(incident({ ...good, detail: "y".repeat(MAX_INCIDENT_DETAIL + 1) })).toEqual({ problem: "incident_detail_too_long" });
  });
});
