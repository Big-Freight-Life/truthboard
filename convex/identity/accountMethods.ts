import type { ActionCtx } from "../_generated/server";
import type { SignInMethods } from "./adapter";

export type MethodChange = { kind: "removePasskey"; passkeyId: string } | { kind: "disconnectGoogle" } | { kind: "turnOffTwoStep" };

/**
 * (AC1) Makes a sign-in method change at the provider, through the identity adapter, for the signed-in person, and
 * returns the methods the provider reports afterwards (null when it reports none).
 */
export async function applyFactorChange(_ctx: ActionCtx, _change: MethodChange): Promise<SignInMethods | null> {
  throw new Error("not implemented");
}
