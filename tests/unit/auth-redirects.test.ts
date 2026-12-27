import { describe, expect, it } from "vitest";
import { hasUnsafeRedirect, passwordResetLink } from "@/lib/auth/redirects";

describe("auth redirects", () => {
  it.each(["callbackURL", "errorCallbackURL", "newUserCallbackURL", "redirectTo"])(
    "checks paths in %s",
    (field) => {
      expect(hasUnsafeRedirect({ [field]: "/a/..//evil.example" })).toBe(true);
      expect(hasUnsafeRedirect({ [field]: "/dashboard?x=1#top" })).toBe(false);
    },
  );

  it("leaves absolute URLs and other input to the trusted origin check", () => {
    for (const input of [undefined, null, "text", {}, { callbackURL: "https://agentplan.app/p/a" }])
      expect(hasUnsafeRedirect(input)).toBe(false);
  });

  it("replaces the requested page in a reset link", () => {
    expect(
      passwordResetLink(
        "https://a.test/api/auth/reset-password/abc?callbackURL=%2Fp%2Fx%2Fcontent",
      ),
    ).toBe("https://a.test/api/auth/reset-password/abc?callbackURL=%2Freset-password");
  });
});
