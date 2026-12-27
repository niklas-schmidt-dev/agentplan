import { safeReturnPath } from "@/lib/urls";

const REDIRECT_FIELDS = ["callbackURL", "errorCallbackURL", "newUserCallbackURL", "redirectTo"];

/**
 * Better Auth accepts relative redirects such as "/.//host", whose dot segments
 * collapse into the protocol-relative "//host" once it appends a parameter. It
 * already limits absolute URLs to trusted origins, so only paths are checked.
 */
export function hasUnsafeRedirect(input: unknown): boolean {
  if (typeof input !== "object" || input === null) return false;
  const fields = input as Record<string, unknown>;
  return REDIRECT_FIELDS.some((name) => {
    const value = fields[name];
    return typeof value === "string" && value.startsWith("/") && !safeReturnPath(value);
  });
}

/**
 * Anyone can request a reset email and choose its redirect. Uploaded HTML shares
 * the app's origin and its scripts can read their own address, so a requested
 * path could hand them the token. The link always leads to the reset page.
 */
export function passwordResetLink(url: string): string {
  const link = new URL(url);
  link.searchParams.set("callbackURL", "/reset-password");
  return link.href;
}
