type Env = Record<string, string | undefined>;

// The only place an OAuth strategy is named. A test fails if one appears anywhere else.
const APPROVED_SOCIAL_PROVIDERS = ["oauth_linkedin_oidc", "oauth_google"] as const;

/**
 * Social sign-in is off until Ray approves it after the app is verified. Production stays off even
 * with the flag set; turning it on there is a deliberate code change, not an env toggle.
 */
export function socialProviders(env: Env): readonly string[] {
  if (env.NODE_ENV === "production" || env.TRUTHBOARD_OAUTH_ENABLED !== "1") return [];
  return APPROVED_SOCIAL_PROVIDERS;
}
