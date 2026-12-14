import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFS,
  MAX_REQUEST_DETAIL,
  MIN_REQUEST_DETAIL,
  NOTIFICATION_KINDS,
  REQUEST_TYPES,
  requestProblem,
} from "../src/account";

describe("notification preferences", () => {
  it("lists the four kinds a candidate chooses for", () => {
    expect([...NOTIFICATION_KINDS]).toEqual(["updates", "replies", "policy", "invites"]);
  });
  it("defaults to in-app for everything and email for all but policy", () => {
    for (const kind of NOTIFICATION_KINDS) expect(DEFAULT_NOTIFICATION_PREFS[kind].app).toBe(true);
    expect(DEFAULT_NOTIFICATION_PREFS.updates.email).toBe(true);
    expect(DEFAULT_NOTIFICATION_PREFS.replies.email).toBe(true);
    expect(DEFAULT_NOTIFICATION_PREFS.invites.email).toBe(true);
    expect(DEFAULT_NOTIFICATION_PREFS.policy.email).toBe(false);
  });
  it("cannot be changed through the exported default", () => {
    expect(Object.isFrozen(DEFAULT_NOTIFICATION_PREFS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_NOTIFICATION_PREFS.updates)).toBe(true);
  });
});

describe("requestProblem", () => {
  it("offers human review and correction", () => {
    expect([...REQUEST_TYPES]).toEqual(["review", "correct"]);
  });
  it("needs at least the minimum detail after trimming, counting visible code points", () => {
    expect(requestProblem("short")).toBe("detail_too_short");
    expect(requestProblem(" ".repeat(20))).toBe("detail_too_short");
    expect(requestProblem("​".repeat(20))).toBe("detail_too_short");
    expect(requestProblem("x".repeat(MIN_REQUEST_DETAIL - 1))).toBe("detail_too_short");
    expect(requestProblem("x".repeat(MIN_REQUEST_DETAIL))).toBeNull();
  });
  it("caps the detail in code points", () => {
    expect(requestProblem("😀".repeat(MAX_REQUEST_DETAIL))).toBeNull();
    expect(requestProblem("x".repeat(MAX_REQUEST_DETAIL + 1))).toBe("detail_too_long");
  });
});
