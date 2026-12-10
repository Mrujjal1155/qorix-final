// Pure rules for the admin Security section and the 2-step sign-in gate.

export type AssuranceLevels = { currentLevel?: string | null; nextLevel?: string | null };

/** A signed-in admin who enrolled 2-step verification must enter a code before the console opens. */
export function needsTwoStepCode(levels: AssuranceLevels | null | undefined): boolean {
  return levels?.nextLevel === "aal2" && levels.currentLevel !== "aal2";
}

/** Authenticator codes are exactly six digits; spaces typed between groups are ignored. */
export function normalizeTwoStepCode(input: string): string | null {
  const code = input.replace(/\s+/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

export function validatePasswordChange(current: string, next: string, confirmation: string): string | null {
  if (!current) return "Enter your current password.";
  if (next.length < 8) return "New password must be at least 8 characters.";
  if (next !== confirmation) return "New passwords do not match.";
  if (next === current) return "New password must be different from the current one.";
  return null;
}

type PasswordAuth = {
  verifyCurrent: (password: string) => Promise<boolean>;
  updatePassword: (password: string) => Promise<{ error: { message: string } | null }>;
};

/** The password changes only after the current one is proven correct. */
export async function changeAdminPassword(auth: PasswordAuth, current: string, next: string, confirmation: string) {
  const invalid = validatePasswordChange(current, next, confirmation);
  if (invalid) throw new Error(invalid);
  if (!(await auth.verifyCurrent(current))) throw new Error("Current password is incorrect.");
  const { error } = await auth.updatePassword(next);
  if (error) throw new Error(error.message);
}
