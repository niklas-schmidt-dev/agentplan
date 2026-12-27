# Security Policy

## Reporting a vulnerability

Please report vulnerabilities privately via
[GitHub Security Advisories](https://github.com/niklas-schmidt-dev/agentplan/security/advisories/new)
for this repository. Do not open public issues for security reports. You should
receive an initial response within a few days.

## Threat model

AgentPlan hosts **arbitrary, hostile HTML and untrusted media uploaded by users
and their agents**.
The core security invariants are:

1. **Uploaded HTML is never rendered in the application DOM.** It is served from a
   dedicated content route with `X-Content-Type-Options: nosniff` and
   `Referrer-Policy: no-referrer`, and displayed only inside an iframe sandboxed
   with `allow-scripts allow-forms allow-modals allow-popups` — never
   `allow-same-origin` or any `allow-top-navigation` variant. Uploaded scripts may
   run inside their own document, but cannot read AgentPlan cookies, touch the
   parent DOM, or navigate the parent page. The response's CSP `sandbox` carries
   the same flags, so a top-level visit, including the `?print=1` PDF view, also
   runs in an opaque origin. That view only appends a print trigger inside the
   sandbox. Browsers may print the page URL in PDF footers, so print views of
   protected HTML folders carry five-minute access grants instead of 12-hour ones.
2. **All content lives in private object storage** (private Vercel Blob or a private
   Cloudflare R2 bucket), regardless of draft visibility. Visibility is an
   application-level authorization decision made server-side on every request.
   Private drafts return `404` to non-owners and are served with
   `Cache-Control: private, no-store`. The viewer's 404 page is identical for
   missing, expired, deleted, and private drafts; its sign-in prompt depends
   only on the visitor's own session, and `/login?next=` accepts same-origin
   paths only. The Blob adapter explicitly requests private access and fails
   closed when connected to a public store.
3. **Direct media capabilities expose staging keys only.** Signed PUT URLs are
   short-lived and bound to one key. Completion copies to an unexposed final key,
   then validates magic bytes, MIME, exact size, image dimensions, and SHA-256
   before recording a version. Staging cleanup remains durable through capability
   expiry, so a late upload cannot permanently resurrect an orphan.
4. **Password-protected drafts** store the password only as a salted scrypt hash.
   A correct entry mints an HMAC-signed, draft-scoped, HttpOnly access cookie; the
   content is served only to the owner or a request bearing a valid cookie for
   that specific draft, and is never publicly cached. A grant for one draft cannot
   unlock another.
5. **API tokens are never stored or logged in full.** Only a visible prefix and a
   SHA-256 hash are persisted; comparisons are constant-time. Create/revoke churn
   is rate-limited and retired records have finite retention.
6. **Protected URLs do not disclose titles.** Private and password-protected drafts
   use high-entropy random slugs. A public-to-protected transition rotates the slug.
7. **Initial administration is operator-authorized.** An empty database accepts
   only the normalized `ADMIN_BOOTSTRAP_EMAIL`; the database independently requires
   the first row to be marked admin and serializes the bootstrap race.
8. **Email/password identities prove mailbox control.** New accounts receive no
   application session until verification. Signup and recovery responses are
   non-enumerating and use shared Postgres-backed account/route limits. Reset
   links always lead to the app's own reset page, never to a requested path,
   because uploaded HTML shares the origin and can read its own address. Auth
   redirects accept only paths and trusted origins.
9. **Destructive lifecycle operations are serialized.** Uploads and account
   deletion share a per-user storage lock. Deletion cleanup is durable and strips
   identifiers/object keys after completion; ordinary audit history has finite
   retention. Optional draft expiry is checked on reads and writes independently
   of cleanup. Expired drafts are purged with all versions and assets; pending
   uploads are cancelled under the same storage lock with durable object cleanup.
10. **Admin moderation is server-authorized and auditable.** Every plan, role, account,
    and upload moderation mutation rechecks the actor's current database role.
    Moderated uploads leave all read paths immediately and are permanently purged
    by the deleted-draft retention job.
11. **Billing never lowers entitlements below what an operator granted, and
    entitlements are provider-verified.** Webhooks from the payment provider are
    signature- and timestamp-checked, then reduced to an idempotent re-read of
    the customer's state keyed by the account ID; a daily reconcile bounds drift
    from lost deliveries. Checkout and portal links are minted server-side for
    the signed-in user only. Blocking or deleting an account also revokes its
    subscription so nobody keeps paying for a service they cannot use.
12. **No secrets in the repository.** Only `.env.example` placeholders are committed.
    CI scans the current tree and complete reachable Git history without printing
    matched values.

## Scope

The production deployment at `agentplan.app` and the code in this repository.
Denial-of-service and volumetric attacks are out of scope for reports.
