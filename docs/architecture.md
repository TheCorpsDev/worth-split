# Architecture decision

Worth Split is a synchronized, multi-account web application. The user interface and API are independently buildable and deployable, while sharing one repository.

## Components

- `apps/web`: React, Vite, TypeScript, React Router and TanStack Query.
- `apps/api`: Node.js, Fastify, PostgreSQL and explicit SQL migrations.
- PostgreSQL is the source of truth. Money is represented as integer cents (`bigint` in PostgreSQL and JSON strings at API boundaries when necessary).
- Authentication uses an opaque random session token in an HttpOnly cookie. Only its SHA-256 hash is stored in PostgreSQL.
- The initial account is bootstrapped from environment variables as an administrator. Public registration is not exposed.
- An administrator remains a normal user with private financial data and gains only account-management capabilities. Administrators can create, list, deactivate/reactivate and reset passwords for regular accounts, but cannot access their financial data through the API. The role is still trusted: a temporary password or a new login e-mail gives the administrator control of the account, so these actions close every session, revoke pending password links and notify the user (the previous address, for an e-mail change).
- Every financial query is scoped to the authenticated `user_id`. New accounts start empty and receive independent settings, buckets, operations, templates and backups.
- Administrator-created passwords are temporary. All application endpoints remain blocked until the user replaces the temporary password; personal password changes revoke every other session.

## Domain integrity

Balances are cached on buckets for fast reads. Every mutation updates balances and appends immutable operation/entry records in the same database transaction. Transfers, distributions and smart rebalances lock affected bucket rows and either commit completely or roll back. A rebalance receives the selected buckets, their real aggregate target and an ordered priority bucket; the API recalculates the required entries from locked current balances instead of trusting a client preview. Reductions spill over in selection order, while an increase is credited entirely to the first selected bucket.

Buckets have a persistent `include_in_total` flag, enabled by default. Dashboard totals and monthly changes include only active, non-archived buckets. The API also returns each bucket's monthly contribution so the web client can optimistically update every dashboard summary while visibility changes are saved in the background.

## Bucket logos

A bucket can carry an optional logo (for example the bank that holds the money), stored like the profile photo: `bytea` plus MIME type and update time on `buckets`, raster formats only (no SVG), capped at 64 KB by a CHECK constraint. The client fits the picture into a 128 px square without cropping it and suggests the dominant colour as the bucket colour. The logo travels inside `POST`/`PATCH /api/buckets` as a data URL; an absent field leaves the stored logo untouched (older clients keep working), `null` removes it. JSON never carries the bytes: dashboard and bucket lists expose only `logoVersion`, a cache-busting version, and the image is served by `GET /api/buckets/:id/logo` with `immutable` caching. Unlike the profile photo, a logo is part of the bucket and therefore of the user's financial data: only its owner can read it, administrators included. Logos are part of backups (base64, validated like an upload on import); the client sends 128 px images of a few KB each, so a backup stays far below the 2 MiB request limit in practice, but the limit is not guaranteed by the 64 KB cap alone (about 23 logos at the cap would fill it): an import carrying that many maximum-size logos would be refused with `413`.

## Institutions and reconciliation

Each bucket can say where its money is kept: `institution` (free text, up to 60 characters), `product_type` (a closed list: current account, savings, deposit, postal savings, securities, prepaid card, cash, other) and a short `account_reference` such as the last digits. Buckets whose institution has the same name (ignoring case and extra spaces, matched on write) form one group; the stored spelling wins. `PATCH /api/buckets/:id` treats each of the three fields independently: absent keeps the value, `null` or empty text clears it.

`GET /api/institutions` returns the groups with the sum of their buckets, computed in SQL with `bigint` and returned as strings. `PUT /api/institutions/check` records the balance the user read at the institution (`institution_checks`, one row per user and institution, `null` removes it) and the API returns the difference (`actual − sum of buckets`). The comparison is a read-only verification: it never changes a bucket balance and creates no operation. It sums every active, non-archived bucket, including those left out of the dashboard total, because the money is at the institution either way. Checks are part of backups (only for institutions an active bucket still uses) and are removed by both reset modes, since they would be compared with balances that no longer exist.

## Market value

A bucket can carry what it is worth today beside its balance: `bucket_valuations` holds one value per bucket and day, together with the balance at that moment. The balance is the money paid in and stays the only figure used for totals, shares, history and trends; a market value is information, changes no balance and creates no operation. Net worth would otherwise move with the market while the ledger did not.

The client shows the latest value plus whatever the balance moved since (`apps/web/src/lib/marketValue.ts`), so a new payment is neither a gain nor a loss. `POST /api/buckets/:id/adjust` with `set` is different: it corrects the money paid in, so the same transaction moves the balance stored with the latest value and the value stays as it was read. Saving a value also answers the bucket's update reminder. Values are part of backups and removed by both reset modes.

How a value is followed is a choice of the bucket (`buckets.value_tracking`): by hand, automatic or not at all. Changing it deletes nothing, so securities and past values are there when it is turned back; a job or a request of the other mode is refused or ignored meanwhile.

An automatic value follows the exchange. `bucket_holdings` lists the securities of a bucket: ISIN, number of shares (`numeric` with 8 decimals, never a floating point number) and the money put into each. The bucket is worth the sum of shares × price plus the money paid in and not invested yet, and that figure is written as today's row of `bucket_valuations` whenever a price or a security changes, so charts, dashboard and backups work the same in both modes. A security without a price leaves the last value in place. Purchases are entered in euro and turned into shares at the latest price; they carry the cost the client saw, so a repeated request is refused instead of counted twice. The split of the last purchase is kept and applied again only when asked. Cashback buys shares nobody paid for: it adds to the quantity and to its own running total, never to the cost or the balance, so it shows up as a gain. Every change to the securities is also written in `holding_movements`, in the same transaction, by comparing the bucket before and after: the shares add up to those held and the amounts, cashback apart, to the cost. It is separate from the operations, which describe balances. None of this touches balances or the ledger. When the balance moves after the last price, the client applies the same formula with the current balance (`investedCents` in the dashboard carries the total cost), so a payment recorded after the purchase it covers does not count twice.

Prices come from two free public sources, about 15 minutes late: the Frankfurt exchange, asked by ISIN and always in euro, then Yahoo Finance, converted to euro when needed. Neither is an official interface, so answers are validated, quotes older than 10 days are discarded, an older quote never replaces a newer one and a missing price is a normal case shown with the date of the last one. Only the ISIN, checked against its check digit, or the symbol found from it leaves the server: never quantities, amounts or accounts. `instrument_prices` is shared by all accounts and is not user data, so it stays out of backups and is filled again after an import. The job runs every 15 minutes on weekdays from 9:00 to 18:15 Italian time, in the real server only.

Security logos come from the public Trade Republic archive, one drawing per theme, asked by ISIN the first time the app needs them and then kept in `instrument_logos`, shared by all accounts and left out of backups like prices. The browser never contacts the source. The files are third-party SVG served from the app's own origin, so only plain shapes and colours are accepted, they are shown inside `<img>` alone and the response carries a sandboxing content security policy. A missing logo is remembered for 30 days and shown as initials.

## Offline behavior

The web application is installable and caches its static shell. PostgreSQL remains authoritative, so financial mutations are disabled while offline. Conflict reconciliation is intentionally outside the MVP.

New versions never replace the running one unseen. The service worker is registered with `registerType: 'prompt'`: it downloads a new version in the background and waits, and the app shows an "update available" banner (`UpdateBanner`, outside the router so it also appears on the login page). Pressing "Aggiorna" activates the new worker and reloads; if the reload does not start within a few seconds the page reloads itself. An installed app can stay open for days, so it asks for a new version every hour, when it returns to the foreground and when the connection comes back (never while offline or hidden). The first worker claims the open page (`clientsClaim`), so a later version waits for the user's go-ahead even if the app was opened right after the first install. The nginx container serves `index.html`, `sw.js` and `manifest.webmanifest` with `Cache-Control: no-cache` (they must be revalidated on every load) and keeps the one-year `immutable` cache for the hashed assets.

## Login brute-force protection

Login attempts are limited per client IP by `@fastify/rate-limit` and per e-mail by an in-memory `LoginThrottle` (10 attempts per 15 minutes, then a 15-minute lock). The per-e-mail lock stops distributed attacks, applies equally to unknown e-mails so it never reveals whether an account exists, and reserves each attempt before Argon2 verification so a concurrent burst cannot outrun it. So that strangers cannot use that lock to keep the owner out, a successful login leaves an HttpOnly `worth_device` cookie (path `/api/auth`, one year) signed with `SESSION_SECRET` and bound to the e-mail: attempts from that browser are counted in their own bucket with the same limits, so the owner still signs in from a known device while the account is locked for everyone else. Rotating `SESSION_SECRET` forgets every known device; it does not close sessions. The client IP is resolved only through the proxies listed in `TRUST_PROXY`; trusting every hop would let a forged `X-Forwarded-For` header give each request a fresh IP. In-memory counters are acceptable for the single API instance; multiple instances would need a shared store.

## App PIN

The optional six-digit PIN covers the screen of an app left open; it does not authorise anything, and the API still answers a valid session without it. It belongs to the account, so every device asks the same one. `users.pin_hash` is Argon2id keyed with `SESSION_SECRET`: a million combinations are few, and a copy of the database alone must not be enough to try them. Rotating the secret makes existing PINs unusable until they are removed with the password.

Mistakes are counted on the session, reserved before Argon2 runs so a parallel burst gets no free attempt, with pauses of 2, 5, 15 and 30 seconds. The fifth closes that session only: someone guessing at one device cannot lock the others or remove the PIN, and a new allowance costs a password login. Changing or removing the PIN needs the current one; a forgotten PIN is removed by a login that carries `forgetPinFor` for that same account. The PIN is a credential, so it is left out of backups and never shown to administrators.

Earlier versions kept the PIN on each device. Such a PIN moves to the account the first time it is typed right, and only if the account never had one (`pin_updated_at` survives turning it off).

## E-mail and password links

The API sends e-mail through SMTP (Resend in production) with `nodemailer`; without `SMTP_HOST` the mailer is disabled and administrators keep using temporary passwords. Invitations and resets share the `password_tokens` table: single-use tokens whose SHA-256 digest is stored, one pending link per user, consumed together with every session when the password is set. Pending links are also revoked whenever the credential they could replace changes another way: a new login e-mail, a temporary password, a personal password change or a deactivation, so reactivating an account never revives an old link. Links carry the token in the URL fragment so it never reaches access logs or `Referer` headers. A reset request always answers `204` and performs the lookup after the response, so neither status nor timing reveals which accounts exist. Notices about a changed password are best-effort and never fail the request. Every message goes through a sending budget (`MAIL_HOURLY_LIMIT` overall, `MAIL_RECIPIENT_DAILY_LIMIT` per recipient, in memory): past it the message is refused, so anonymous reset requests cannot exhaust the provider quota shared by every account or flood one inbox.

## Request guards and HTTP hardening

Authentication guards run as async `preHandler` hooks and always `return reply` after rejecting a request. Fastify only skips the route handler once `reply.sent` is true, which happens when the response has been written; the asynchronous `onSend` hooks of operation logging delay that write, so a guard that only calls `reply.send()` lets the handler run for an anonymous request. Guards therefore decide on the session they loaded, never on `reply.sent`.

SQL is always parameterised. Inputs are bounded before they reach PostgreSQL (amounts to 15 digits, years 1900–2199, array and text lengths), and SQLSTATE class 22 data exceptions map to `400 INVALID_INPUT`. The web container sets a strict same-origin Content-Security-Policy and the other security headers on every response, recovers the client IP from private proxies only, and applies `limit_req`/`limit_conn` before traffic reaches the API.

Shared capacity is bounded per account and per request, not only per IP. `requireAuth` and `requireAdmin` allow 60 writes per account and minute whatever the client address. The PostgreSQL pool has explicit deadlines (10 connections, 10 s to obtain one, 30 s per statement and per idle transaction), so a slow query or a stalled transaction fails that request instead of queueing everybody else. Backup export, import and reset run one at a time per account (`409 BACKUP_IN_PROGRESS`); the export reads one consistent snapshot on a single connection, and the import inserts each table in one statement with ids generated by the API, so a large backup does not turn into thousands of round trips. Request bodies are limited to 2 MiB; checking and importing a backup accept 20 MiB (over 40,000 operations), both in the API and in the web nginx, and only for a valid session: on those two routes the session is verified before the body is read.

## Observability and audit trail

Every meaningful `/api` route is recorded as a semantic operation: authentication, dashboard and history reads, bucket and template management, financial movements, planned-expense lifecycle, profile/settings, backup/import/reset and user administration. Health checks and static assets are deliberately excluded.

The record is created in Fastify's `onSend` phase, after the domain transaction has completed and before the API response leaves the process. It contains a start timestamp, operation name, command/query type, status, duration, request id, HTTP method/status, route, actor id/role, optional UUID resource id and query-key names. Request and response bodies are never stored: this excludes amounts, bucket and expense names, free-form notes, backups, passwords, cookies, tokens and e-mail addresses. Failure logs retain only a stable application error code and error class, never a raw exception message.

Query-key names are kept only when they look like identifiers (at most 10, up to 32 characters). Throttled requests and anonymous calls rejected with 401 (failed logins excepted) are written up to 120 per minute; past that they are dropped, so a client cannot grow the outbox or the shared Elasticsearch ingest beyond what the publisher drains. The API writes the sanitized document to PostgreSQL's `operation_log_outbox`. A background publisher batches it to daily Elasticsearch indexes (`worth-split-operation-logs-YYYY.MM.DD`) with stable document IDs and exponential retry. Elasticsearch is non-critical for the product: an outage cannot fail or roll back a financial mutation, and rows remain in the outbox until Elasticsearch confirms them. The publisher provisions an ILM policy that retains Elasticsearch indexes for 180 days by default; successfully published outbox rows are retained for seven days only.

Dashboards are not part of this repository: any Grafana instance with a read-only Elasticsearch user can chart the indexes. Elasticsearch should be reached through a dedicated Docker network and never exposed with a public port; Grafana, if used, belongs behind an authenticated HTTPS proxy.

## Database backups

The backup in the settings is a manual export of one account and leaves out accounts, credentials and sessions. Backing up the whole PostgreSQL database is an infrastructure task: it runs on the server, outside the application and this repository, and the compose stack does not include it.

## Deferred decisions

- TOTP two-factor authentication (the user model is ready to be extended).
- Full offline mutation queue and conflict resolution.
- Multi-currency conversion.
