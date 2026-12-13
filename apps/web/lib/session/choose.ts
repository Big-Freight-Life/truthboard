import { isStandInEnabled } from "./stand-in-gate";

export type SessionKind = "clerk" | "stand-in" | "none";
type Env = Record<string, string | undefined>;

/** Which token source the app uses. Production can only ever be Clerk. */
export function chooseSessionKind(env: Env): SessionKind {
  if (isStandInEnabled(env)) return "stand-in";
  return env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ? "clerk" : "none";
}
