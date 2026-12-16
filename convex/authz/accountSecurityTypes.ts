/** (AC1) Shared view types for the account and company security readers. */
export type PolicyGap = "two_step_off" | "email_off_domain";
export type SignInMethodsView = { twoStep: boolean; google: boolean; passkeys: { id: string; name: string; addedAt: number }[] };
