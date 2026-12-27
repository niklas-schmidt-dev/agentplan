import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Must be configured before the lazy db/auth singletons are first used.
process.env.BETTER_AUTH_SECRET ??= "integration-test-secret-not-for-production";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.NEXT_PUBLIC_APP_URL = "";
process.env.GITHUB_CLIENT_ID = "test-client";
process.env.GITHUB_CLIENT_SECRET = "test-secret";
process.env.RESEND_API_KEY = "";
process.env.AUTH_EMAIL_FROM = "";
process.env.AUTH_EMAIL_WEBHOOK_SECRET = "test-webhook-secret";

import { eq } from "drizzle-orm";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, getDb } from "@/db/client";
import { rateLimits, users } from "@/db/schema";

const APP = "http://localhost:3000";
const hasDb = Boolean(process.env.DATABASE_URL);

function get(path: string): Promise<Response> {
  return authGet(new Request(`${APP}/api/auth${path}`));
}

function post(path: string, body: Record<string, unknown>): Promise<Response> {
  return authPost(
    new Request(`${APP}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP },
      body: JSON.stringify(body),
    }),
  );
}

describe.skipIf(!hasDb)("auth redirects (integration)", () => {
  const userId = `redirect-${randomUUID()}`;
  const email = `${userId}@example.test`;
  const mails: { kind: string; to: string; url: string }[] = [];
  let inbox: Server;

  beforeAll(async () => {
    inbox = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      mails.push(JSON.parse(body));
      res.end("{}");
    });
    await new Promise<void>((resolve) => inbox.listen(0, "127.0.0.1", resolve));
    process.env.AUTH_EMAIL_WEBHOOK_URL = `http://127.0.0.1:${(inbox.address() as AddressInfo).port}`;
    await getDb()
      .insert(users)
      .values({ id: userId, name: "Redirect Test", email, emailVerified: true, role: "admin" });
  });

  // These tests send more requests than the auth limits allow.
  beforeEach(async () => {
    mails.length = 0;
    await getDb().delete(rateLimits);
  });

  afterAll(async () => {
    await getDb().delete(users).where(eq(users.id, userId));
    await closeDb();
    await new Promise((resolve) => inbox.close(resolve));
  });

  // Uploaded HTML shares the app's origin, and its scripts can read their own
  // address. A reset token must therefore never be sent to a requested path.
  it.each(["/p/hostile/content", `${APP}/p/hostile/content`, "/reset-password", undefined])(
    "sends the reset token only to the reset page when %s is requested",
    async (redirectTo) => {
      const requested = await post("/request-password-reset", { email, redirectTo });
      expect(requested.status).toBe(200);
      expect(mails).toHaveLength(1);
      expect(mails[0]).toMatchObject({ kind: "reset_password", to: email });

      const link = new URL(mails[0]?.url ?? "");
      expect(link.origin).toBe(APP);
      const opened = await get(link.href.slice(`${APP}/api/auth`.length));
      expect(opened.status).toBe(302);
      const target = new URL(opened.headers.get("location") ?? "", APP);
      expect(target.origin + target.pathname).toBe(`${APP}/reset-password`);
      expect(target.searchParams.get("token")).toBeTruthy();
    },
  );

  // Dot segments collapse, so these become "//evil.example" on another host.
  const hostile = ["/.//evil.example/login", "/x/..//evil.example/login", "/%2e//evil.example"];

  it.each(hostile)("refuses to redirect a link to %s", async (callbackURL) => {
    const response = await get(
      `/verify-email?token=invalid&callbackURL=${encodeURIComponent(callbackURL)}`,
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.json()).toMatchObject({ code: "INVALID_CALLBACK_URL" });
  });

  it.each(["callbackURL", "errorCallbackURL", "newUserCallbackURL"])(
    "refuses another host in %s of a GitHub sign-in",
    async (field) => {
      const response = await post("/sign-in/social", { provider: "github", [field]: hostile[0] });
      expect(response.status).toBe(403);
    },
  );

  it("still redirects to paths of the app", async () => {
    const link = await get("/verify-email?token=invalid&callbackURL=%2Fp%2Fabc%3Fx%3D1");
    expect(link.status).toBe(302);
    expect(link.headers.get("location")).toBe("/p/abc?x=1&error=INVALID_TOKEN");

    const signIn = await post("/sign-in/social", {
      provider: "github",
      callbackURL: "/dashboard",
      errorCallbackURL: `${APP}/login`,
    });
    expect(signIn.status).toBe(200);
    expect(await signIn.json()).toMatchObject({
      url: expect.stringContaining("https://github.com/login/oauth/authorize"),
    });
  });
});
