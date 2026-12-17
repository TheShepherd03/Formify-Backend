/** Email of the shared account behind the "Try the demo" button. */
export const DEMO_EMAIL = 'demo@formify.app';

export const DEMO_EMAIL_RESERVED = 'This email address is reserved';

/** Emails are stored as typed, so compare case-insensitively here. */
export function isDemoEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === DEMO_EMAIL;
}
