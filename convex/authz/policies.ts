import type { PolicyKind } from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN } from "./contract";

/**
 * RC1: policy versions and re-consent (prototype claims.js). Publishing is operator-only and audited
 * (`operator.policies`); the current versions are public (`public.policyVersions`); accepting, the caller's own
 * status, their records and a Global Privacy Control signal are the caller's own (`self.policyAcceptance`).
 */

export type PublicPolicy = { version: string; summary: string; effective: string; publishedAt: number };
export type PublicPolicies = Record<PolicyKind, PublicPolicy | null>;

export type OwnPolicyStatus = {
  /** The policy this account accepts, or `null` (an operator). */
  kind: PolicyKind | null;
  current: PublicPolicy | null;
  accepted: { version: string; at: number } | null;
  /** A current version exists and this account hasn't accepted it. */
  due: boolean;
};

export type OwnPrivacyRecords = {
  acceptances: { kind: PolicyKind; version: string; at: number }[];
  globalPrivacyControl: { at: number } | null;
};

/** `public.policyVersions`: the current version of each policy, never who published it. */
export async function publicPolicies(_ctx: QueryCtx): Promise<PublicPolicies> {
  throw new ConvexError(FORBIDDEN); // RC1 contract stub
}

/** `operator.policies`: publish a new version. Audited. */
export async function publishPolicy(_ctx: MutationCtx, _input: { kind: string; version: string; summary: string; effective: string }): Promise<void> {
  throw new ConvexError(FORBIDDEN); // RC1 contract stub
}

/** `self.policyAcceptance`: the caller's own policy, its current version and what they accepted. */
export async function ownPolicyStatus(_ctx: QueryCtx): Promise<OwnPolicyStatus> {
  throw new ConvexError(FORBIDDEN); // RC1 contract stub
}

/** `self.policyAcceptance`: accept the current version the page showed (`policy_version_changed` if it moved on). */
export async function acceptPolicy(_ctx: MutationCtx, _input: { kind: string; version: string }): Promise<void> {
  throw new ConvexError(FORBIDDEN); // RC1 contract stub
}

/** `self.policyAcceptance`: record the browser's Global Privacy Control signal, once per account. */
export async function recordGpc(_ctx: MutationCtx): Promise<{ recorded: boolean }> {
  throw new ConvexError(FORBIDDEN); // RC1 contract stub
}

/** `self.policyAcceptance`: the caller's acceptances (newest first) and GPC record, for Activity and export. */
export async function ownPrivacyRecords(_ctx: QueryCtx): Promise<OwnPrivacyRecords> {
  throw new ConvexError(FORBIDDEN); // RC1 contract stub
}
