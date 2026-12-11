# CareLoop — System Architecture

> Status: **APPROVED IN PRINCIPLE — revision 2** (2026-12-06). Decisions D1–D15 are approved (see `DEVELOPMENT_PLAN.md §2`). This is the canonical architecture document.

## 1. The big picture (in plain words)

The website and the phone app are just **screens**. Every important rule lives in the **backend on AWS**: "can this slot be booked?", "how much is refunded?", "may this doctor open this report?". So both apps behave the same, and nobody can cheat by modifying an app.

Both apps work the same way:
1. They sign the user in with **Amazon Cognito** and receive signed tokens (JWTs).
2. They send the ID token with every request to **API Gateway** (`ap-southeast-2`, Sydney).
3. API Gateway checks the token's signature and expiry, then calls a **Lambda** function.
4. The Lambda:
   - re-checks the user's account status, role and ownership,
   - validates the input,
   - applies the business rules,
   - reads or writes **DynamoDB** (data) and issues short-lived links to **S3** (report files).
5. A **DynamoDB Stream** feeds an **event processor**, which creates in-app notifications, sends SES emails, pushes real-time updates over WebSocket and updates analytics.

```
 ┌──────────────────┐      ┌───────────────────────┐
 │  Next.js Web App │      │  Expo Mobile App      │  SQLite cache + outbox (offline)
 │ Patient/Doctor/  │      │  Patient / Doctor     │  Razorpay via WebView
 │ Admin            │      └──────────┬────────────┘
 └────────┬─────────┘                 │
          │   @careloop/shared: types, zod schemas, typed API client (no business rules)
          ├──── sign-up / sign-in (password or email OTP) ───────────┐
          │                                                         ▼
          │  HTTPS + ID token (REST)    WSS + ID token     ┌────────────────────┐
          ▼                                  ▼              │ Cognito User Pool  │
 ┌────────────────────┐            ┌──────────────────┐     │ Essentials plan    │
 │ API Gateway REST   │            │ API GW WebSocket │     │ groups A/D/P       │
 │ Cognito authorizer │            │ $connect: JWT    │     │ email via SES      │
 │ throttling, CORS   │            │ verify (Lambda)  │     └────────────────────┘
 └────────┬───────────┘            └────────┬─────────┘
          ▼                                 ▼
 ┌──────────────────────────────────────────────────────────┐
 │ Lambda (Node.js 22, TypeScript, esbuild) — one per domain │
 │ users · doctors · appointments · payments · reports ·    │
 │ prescriptions · notifications · sync · admin · ws         │
 └──┬───────────────┬───────────────────┬───────────────────┘
    ▼               ▼                   ▼
 ┌────────┐   ┌────────────┐   ┌─────────────────────┐      ┌──────────────┐
 │DynamoDB│   │ S3 private │   │ Secrets Manager     │      │ Razorpay     │
 │ single │   │ SSE-S3     │   │ Razorpay secrets,   │      │ Test Mode    │── signed webhook ──► payments Lambda
 │ table  │   │ reports    │   │ cursor HMAC key     │      └──────────────┘
 └───┬────┘   └─────┬──────┘   └─────────────────────┘
     │ Stream       │ ObjectCreated
     ▼              ▼
 ┌────────────────┐ ┌───────────────────┐ ┌──────────────────────────────────────────┐
 │event-processor │ │ report-finalizer  │ │ EventBridge Scheduler jobs (GSI4 queues) │
 │ notif + SES +  │ │ size + type check │ │ holds · unanswered · refunds · uploads   │
 │ WS push + stats│ └───────────────────┘ └──────────────────────────────────────────┘
 └────────────────┘     All functions → CloudWatch Logs / Metrics / Alarms, X-Ray
```

## 2. Repository layout

```
/
├── backend/                 # Lambda source (TypeScript)
│   ├── src/
│   │   ├── handlers/        # thin Lambda entry points, one per domain
│   │   ├── domain/          # business rules (state machine, refund policy, slots) ← most tests
│   │   ├── repositories/    # the only code that builds DynamoDB keys / S3 keys
│   │   ├── dto/             # allow-list mappers: item → API response
│   │   ├── middleware/      # auth context, RBAC, validation, idempotency, errors, logging
│   │   ├── integrations/    # razorpay, ses, websocket push
│   │   └── lib/             # ulid, clock, cursor signing, config
│   └── tests/               # integration tests
├── packages/shared/         # @careloop/shared — types, zod schemas, enums, error codes, API client
├── frontend-web/            # Next.js App Router
├── frontend-mobile/         # Expo (expo-router)
├── infra/                   # AWS SAM template, samconfig, seed scripts
├── tests/                   # cross-package API tests
├── postman/                 # Postman collection + environments
├── docs/                    # PRD, ARCHITECTURE (canonical), DATABASE, API_SPEC, DEVELOPMENT_PLAN
└── instructions.md          # rules for AI coding agents
```

### What is shared vs. backend-only
| `@careloop/shared` | Backend only |
|---|---|
| Request/response types, zod schemas (backend uses them for **authoritative** validation; clients use them for instant form feedback) | State machine, refund policy (D9), pricing |
| Enums, error codes | Authorization rules |
| Typed API client (auth header, idempotency key, error parsing, cursor paging) | Slot hold/booking logic, Razorpay signature checks |

Clients decide which buttons to show from the API's `allowedActions` field. Before cancelling, they show the refund amount from `GET /appointments/{id}/cancellation-quote`. They never recompute rules.

## 3. Backend design

### 3.1 Lambda granularity
One Lambda **per domain** with a small internal router.
- About 12 functions, each with a **least-privilege IAM role**; for example, only `reports` and `report-finalizer` can touch S3.
- Fewer cold starts than one function per endpoint.

### 3.2 Request pipeline
```
API GW authorizer (JWT) → handler → middleware:
  1. auth context      (claims → userId, role; account ACTIVE check)
  2. RBAC              (route's allowed roles)
  3. validation        (zod; unknown fields rejected; size caps)
  4. idempotency       (mutating POSTs with Idempotency-Key)
→ domain service (rules + ownership checks) → repositories → DynamoDB/S3
→ DTO mapper (allow-list) → response
```

## 4. Authentication (D2) — verified requirements

| Requirement | Detail |
|---|---|
| Feature plan | **Essentials** is required for passwordless email OTP (choice-based `USER_AUTH` flow). Lite returns `FeatureUnavailableInTierException`. Essentials has a free tier of 10,000 MAU for direct sign-in users. |
| Email sending | Email OTP **requires the user pool to send email through Amazon SES** (`EmailSendingAccount: DEVELOPER`), not the Cognito default sender. |
| SES identity region | A pool in Sydney can use an SES identity in Sydney, N. Virginia, Oregon or Ireland. We use **ap-southeast-2** (same region, recommended by AWS). |
| SES sandbox (D5) | In sandbox, SES (and therefore Cognito) can email **only verified addresses**. Every test user's email, including sign-up OTP codes, must be verified in SES. Open public sign-up needs SES production access before a live demo with unverified emails (blocker B1). |
| App client | `ALLOW_USER_AUTH`, `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`; no client secret (public clients); first-factor options `PASSWORD`, `EMAIL_OTP`. |

**Flows:**
- **Patient sign-up:** email + password → Cognito emails a 6-digit code → confirm → the **PostConfirmation** trigger creates `USER#/ACCOUNT` and adds the user to `PATIENT` (idempotent; never adds `PATIENT` to an existing non-patient account; ignores forgot-password confirmations).
  - **Interrupted sign-up:** Cognito confirms the user *before* the trigger runs and does not reliably run it again after an error. The trigger therefore first marks the user `custom:origin = SELF_SIGN_UP`, then creates the account, then adds the group. If a later step fails, `POST /me/complete-sign-up` (its own Lambda) finishes the work after sign-in (API_SPEC §4.1).
  - **`custom:origin`** is `SELF_SIGN_UP` (written by the trigger) or `ADMIN_INVITE` (written in the same call that creates an invited user). The app client can neither read nor write it. A missing or unknown value is refused, so an invited doctor or admin whose setup failed can never become a patient.
  - **Known limit:** if the trigger never ran, or could not write the marker and also failed later, the user stays without a role until an operator checks them (DEPLOYMENT §8).
  - IAM trade-off: the trigger's `AdminAddUserToGroup` and `AdminUpdateUserAttributes` permissions are scoped to `userpool/*` in this account and region, because referencing the pool ARN would create a circular template dependency (pool → trigger → pool).
- **Sign-in:** password (SRP) **or** passwordless email OTP.
- **Doctors:** created by an admin (`AdminCreateUser` invite + `AdminAddUserToGroup` + `ACCOUNT` and `DOCTOR#/PUBLIC` items in one transaction). Doctors use **both web and mobile**.
- **Admins:** created by a seed script. Admins are web-only (D3).
- Tokens: ID/access 60 min, refresh 30 days. Web and mobile use **Amplify Auth v6** (auth category only).

### 4.1 JWT validation
| Layer | Check |
|---|---|
| REST API | Cognito User Pool authorizer verifies the ID token's signature (JWKS), `iss`, `aud` (= our app client id), `exp` and `token_use = id`. Invalid → 401 before any Lambda runs. |
| WebSocket `$connect` | Lambda authorizer using `aws-jwt-verify` (`userPoolId`, `clientId`, `tokenUse: "id"`). The token is passed in the `Sec-WebSocket-Protocol` header (not the query string), so it never appears in access logs. |
| Every Lambda | Reads `sub` and `cognito:groups` from the verified claims. It then loads `USER#{sub}/ACCOUNT`; if the account is `DISABLED`, or its role differs from the group claim → **403**. This closes the gap where a disabled user's token stays valid for up to 60 minutes. Admin disable also calls `AdminUserGlobalSignOut` to revoke refresh tokens. |

## 5. Authorization (server-side RBAC + ownership)

1. **Role check:** each route declares its allowed roles.
2. **Ownership check:** in the domain service, against stored data. Examples:
   - `appointment.patientId == caller`
   - `appointment.doctorId == caller`
   - a report is loaded from the **caller's own** partition `USER#{caller}/REPORT#…`
3. **IDs are identifiers, not permissions.** ULIDs are partly predictable; knowing an ID grants nothing. Records the caller may not see return **404**.
4. Role-based route guards in the web and mobile apps exist only for UX. The backend is the enforcement point.

The full authorization matrix is in `API_SPEC.md §7`.

## 6. Appointments

### 6.1 Lifecycle
Main path: **PENDING_PAYMENT → REQUESTED → CONFIRMED → COMPLETED**.

| From | Alternative outcomes |
|---|---|
| PENDING_PAYMENT | EXPIRED (hold lapsed), CANCELLED (patient abandons) |
| REQUESTED | REJECTED (doctor, 100 % refund), CANCELLED (patient), EXPIRED (doctor didn't answer before start, 100 % refund) |
| CONFIRMED | CANCELLED (patient per D9; doctor or admin 100 %), NO_SHOW (doctor, after start) |

The full transition table, guards and transactions are in `DATABASE.md §6`. Rules live in one pure, unit-tested `appointmentStateMachine` module.

### 6.2 Double-booking prevention
- Each slot is one DynamoDB item.
- Booking is a **transaction**: the slot update succeeds **only if** the slot is still `AVAILABLE` (or `HELD` with an expired hold), and the new appointment is put in the same transaction.
- DynamoDB lets exactly one concurrent booking win; the other gets `409 SLOT_UNAVAILABLE`.
- An integration test fires parallel bookings and asserts exactly one success.

### 6.3 Releasing holds (no TTL)
Holds last 10 minutes. They are released by:
- **EventBridge Scheduler** every minute (GSI4 `HOLD` query → conditional expiry transaction),
- **booking takeover**: a new booking expires a stale hold in the same transaction,
- reject/cancel transactions.

DynamoDB TTL is **never** used for slots or appointments because its deletion timing is not guaranteed.

### 6.4 Refund policy (D9) — server-side only
| Who cancels | When | Refund |
|---|---|---|
| Patient | ≥ 24 h before start | 100 % |
| Patient | < 24 h before start | 50 % |
| Patient | After start | 0 % |
| Doctor (reject or cancel) | Any time before end | 100 % |
| Admin | Any time | 100 % |
| System (doctor never answered) | — | 100 % |

- Computed by `refundPolicy.ts` using **server time when the request is processed**.
- Clients show the amount from the `cancellation-quote` endpoint.
- Over-refunding is prevented by a conditional `refundedPaise + amount ≤ amountPaise` on the payment item.

## 7. Payments — Razorpay Test Mode (D10)

```
Client                     Backend                                     Razorpay
  │ POST /appointments/{id}/payments                                     │
  │─────────────────────────►│ amount = appointment.feePaise (from DB)   │
  │                          │──── Orders API create (receipt=paymentId)►│
  │◄── orderId, keyId, amount│                                           │
  │ open Checkout: web = checkout.js; mobile = WebView with checkout.js  │
  │◄──── razorpay_payment_id, razorpay_order_id, razorpay_signature ─────│
  │ POST /payments/verify                                                │
  │─────────────────────────►│ 1. HMAC-SHA256(order_id|payment_id, key_secret) == signature (timing-safe)
  │                          │ 2. fetch payment from Razorpay: order_id, amount, currency, status match
  │                          │ 3. transaction T2 → REQUESTED (or auto-refund if hold lost)
  │                          │◄── webhook payment.captured / payment.failed / refund.processed / refund.failed
```

- **The amount never comes from the client.**
- **Mobile (verified):** Razorpay's FAQ says the native React Native plugin does not work in Expo-managed apps and recommends a web view. The app opens `react-native-webview` with a local HTML page that loads `checkout.js`. Checkout's `handler` / `payment.failed` callbacks send the result to the app via `postMessage`. The app then calls `/payments/verify` exactly like the web app. Razorpay's `callback_url` redirect mode is the documented fallback.
- **Webhook verification:**
  - HMAC-SHA256 over the **raw request body** with the webhook secret, compared timing-safe with `X-Razorpay-Signature`. The body is never re-serialized before hashing.
  - De-duplicated by `X-Razorpay-Event-Id` (`WEBHOOK#` item).
  - The webhook is the safety net if the app closes before calling verify.
- Payments must be **auto-captured** (Razorpay dashboard setting, test mode).
- **Refunds:** created as `PENDING` inside the cancel/reject transaction. A worker calls the Razorpay Refunds API with `receipt = refundId` (no duplicates on retry), retries with backoff, and marks `PROCESSED`/`FAILED`. Failures raise an alarm.
- **Secrets:** `key_secret` and `webhook_secret` are in **Secrets Manager**, read through Powertools Parameters with caching. Only `key_id` ever reaches clients.

## 8. Medical reports — private S3

**Upload (presigned PUT, approved for v1):**
1. Client calls `POST /reports/upload-url` with `{fileName, contentType, sizeBytes, title}`.
2. Backend enforces:
   - `contentType` is `application/pdf`, `image/jpeg` or `image/png`
   - `1 ≤ sizeBytes ≤ 5,242,880`
   - the file name extension matches the type (`.pdf`; `.jpg`/`.jpeg`; `.png`)
3. Backend creates the report `PENDING_UPLOAD` (GSI4 `UPLOAD_PENDING`) and returns a **presigned PUT** valid **300 s**, with `Content-Type` **and `Content-Length` included in the signature**. S3 therefore rejects a body whose length differs from the declared, already-validated size. This signing behaviour will be verified with a test in Phase 5.
4. Client PUTs the file directly to S3. The file never passes through Lambda.
5. S3 `ObjectCreated` triggers **report-finalizer**, which re-checks (defence in depth):
   - `HeadObject` size ≤ 5 MB and equal to the declared size
   - the first bytes match the declared type: PDF `%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A` (`matchesReportSignature` in `packages/shared`). This proves the file type, not that the file is free of malware; downloads are therefore always served as attachments
   - Pass → `AVAILABLE`. Fail → object deleted, report `REJECTED`.
6. Abandoned uploads (no object after 15 min) are cleaned up by a scheduler job (GSI4 `UPLOAD_PENDING`).

**Download:**
- `GET /reports/{id}/download-url` → authorization (`DATABASE.md §7`) → **presigned GET valid 300 s**, with `ResponseContentDisposition=attachment`.
- Each doctor download is audit-logged.
- **Admins never receive a download URL** (D8). They see metadata only, without title or file name.

**Bucket:**
- Block Public Access (all four settings) and ownership enforced (ACLs disabled).
- **SSE-S3** default encryption (D7).
- Bucket policy denies non-TLS (`aws:SecureTransport=false`).
- Versioning on; noncurrent versions expire after 30 days.
- CORS allows only the `AllowedOrigins` of the stage, methods `PUT`/`GET`.
- Object keys look like `patients/{patientId}/reports/{reportId}.{pdf|jpg|png}`; the extension comes from the validated type, never from the client's file name. They contain no names or titles, and are not secrets.

## 9. Notifications and real-time (D4, D5)

- Business code only writes data.
- The DynamoDB Stream triggers `event-processor` (batch with retries; failures go to an SQS DLQ with an alarm). For appointment, payment, refund, prescription and share changes it:
  1. writes `NOTIF` items and their feed entries (in-app notification centre),
  2. sends **SES** email with **no medical content** ("Your appointment status changed — open CareLoop to view"),
  3. pushes `{type, id, status, version}` over the **API Gateway WebSocket** to the user's open connections,
  4. updates `STATS#DAILY` counters.
- Clients refetch details over REST, so authorization stays in one place.
- **Polling fallback:** clients poll `/notifications` and `/sync` every 60 s while in the foreground, and on regaining focus.

## 10. Mobile offline-first (D3, D12)

- Expo app for **PATIENT and DOCTOR**.
- **Local DB:** `expo-sqlite` holds cached entities plus `sync_state` (feed cursor) and an `outbox`.
- **Reads:** screens always read SQLite; network results update SQLite. The app behaves the same online and offline.
- **Writes (outbox):**
  - An action updates SQLite optimistically and appends an outbox row `{id, idempotencyKey, method, path, body, expectedVersion, attempts, status}`.
  - Offline-capable actions:
    - cancel (patient)
    - accept / reject / complete / no-show (doctor)
    - create/edit prescription (doctor)
    - share/unshare report
    - profile edit
    - mark notifications read
    - queue a report upload (the file is copied into app storage)
- **Sync engine:** triggered by NetInfo reconnect, app foreground and a 60 s timer.
  1. Flush the outbox FIFO with exponential backoff. Each request carries an `Idempotency-Key`, so retries never duplicate.
  2. Pull `GET /sync?cursor=` (per-user **change feed**, `DATABASE.md §9`). This catches **every** change regardless of appointment date.
  3. Save the new cursor.
- **Conflicts** use the `version` field:

| Entity | Policy |
|---|---|
| Appointment status | **Server wins.** The user sees "Sync issue: appointment was already CONFIRMED by the doctor — your change was not applied." |
| Profile | Field-level merge if the edited fields didn't change on the server; otherwise the user chooses. |
| Prescription | The doctor chooses (both versions shown). |
| Report upload, notifications read | No conflict possible. |

- **Online-only actions:**
  - booking + payment
  - sign-in / sign-up
  - doctor schedule / slot management
  - first download of a report
- **Refund note:** an offline cancel is refunded according to the time it reaches the server. The app shows this warning when it queues the cancel.
- **APK:** `eas build -p android --profile preview` (EAS cloud build, Expo account).
- **Monorepo (resolved in Phase 0, risk R4):** Next.js 16.5 uses React 19.3.1 while Expo SDK 58 pins React 19.3.0, so `frontend-mobile` is a **standalone project** (own lockfile) rather than an npm workspace. It consumes `@careloop/shared` through a `file:` dependency; `metro.config.js` watches the shared folder and resolves its dependencies from the mobile app's own `node_modules`.

## 11. Web application (D3, D11)
- Next.js App Router, TypeScript.
- Route groups: `(auth)`, `(patient)`, `(doctor)`, `(admin)`. Doctors have the full web experience; Admin exists only on the web.
- **Signed in without a role** (interrupted sign-up, §4): `CompleteSignUp` replaces the page or sign-in form. It calls `POST /me/complete-sign-up` once, forces a token refresh to receive the role, and continues. Temporary failures keep the session and offer "Try again"; a refusal offers only sign-out; details the server could not store are asked for again. The mobile app must do the same in Phase 9.
- Data pages are client-rendered behind auth. TanStack Query caches data; WebSocket events invalidate queries.
- Recharts for the admin dashboard.
- Security headers in `next.config` (CSP allowing `checkout.razorpay.com`, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`).
- Hosting: **AWS Amplify Hosting** (D11).

## 12. Security controls summary

| Concern | Control |
|---|---|
| JWT validation | API GW Cognito authorizer + WebSocket `aws-jwt-verify` + per-request account status/role check (§4.1) |
| RBAC | Route role lists + domain ownership checks; 404 for foreign records |
| Report ownership | Reports loaded only from the owner's partition; doctor access via share + appointment ownership + state (`DATABASE.md §7`) |
| Private S3 | Block Public Access, SSE-S3, TLS-only policy, no public URLs, admins get no URLs |
| Presigned URL expiry | Upload PUT 300 s; download GET 300 s; signed Content-Type/Length |
| Razorpay | Checkout signature HMAC + payment fetch cross-check; webhook raw-body HMAC + event de-duplication; secrets in Secrets Manager |
| Idempotency | `Idempotency-Key` on mutating POSTs; in-progress / replay / key-reuse handling |
| Double booking | Conditional transaction on the slot item + concurrency test |
| Audit integrity | Written in the business transaction; append-only via IAM Deny on Update/Delete for `AUDIT#*`; PITR; no edit API |
| Logging hygiene | Powertools logger with a redaction allow-list; IDs only; no request bodies, report titles, diagnoses, reasons, tokens or emails in logs |
| Rate limiting (D6) | API Gateway stage + per-method throttles; Cognito built-in auth throttles; reserved concurrency on webhook; WAF optional later |
| Input safety | zod schemas, 64 KB body cap, DynamoDB expression values (no string-built queries) |
| Web | React escaping + CSP (`frontend-web/src/lib/csp.ts`: connect-src limited to API/WebSocket/Cognito; `script-src 'unsafe-inline'` until nonce-based CSP in Phase 10); bearer tokens (no cookies → no CSRF) |
| Mobile | Tokens in `expo-secure-store`; SQLite holds no report files unless the user downloads one; downloads saved in app-private storage |
| Secrets | Secrets Manager; `.env` git-ignored; `.env.example` committed with dummies |

## 13. Environments and configuration
| Env | Stack | Notes |
|---|---|---|
| `dev` | `careloop-dev` | SES sandbox, Razorpay test keys |
| `demo` | `careloop-demo` | Same template, different parameters |

- Region **ap-southeast-2** (Sydney; D1). Medical data is therefore stored in Australia.
- SAM parameters → Lambda environment variables (table, bucket, allowed origins, `BOOKING_LEAD_MINUTES`, `HOLD_MINUTES=10`). Secrets are fetched at runtime.
- Web: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, `NEXT_PUBLIC_USER_POOL_ID`, `NEXT_PUBLIC_USER_POOL_CLIENT_ID`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`.
- Mobile: the same public values via `app.config.ts` → `extra`.

## 14. Observability
- **Lambda Powertools:**
  - logger (JSON; `requestId`, `userId`, route, latency; redaction),
  - metrics (`BookingCreated`, `BookingConflict`, `PaymentVerified`, `PaymentFailed`, `RefundIssued`, `RefundFailed`, `ReportRejected`),
  - tracer (X-Ray).
- **CloudWatch alarms → SNS email:** API 5xx > 1 %, Lambda errors, throttles, DLQ depth > 0, refund `FAILED`, DynamoDB throttles.
- A CloudWatch dashboard is defined in the SAM template. Log retention is 30 days.

## 15. Deployment and CI (D14)
- `infra/template.yaml` (AWS SAM) defines all resources.
- Build and deploy: `npm run build -w @careloop/backend` (esbuild bundles each Lambda, inlining `@careloop/shared`) → `sam validate --lint` → `sam build` → `sam deploy --config-env dev`. **Manual deploys only, and only after approval.** Step-by-step: `docs/DEPLOYMENT.md`.
- **GitHub Actions** on push/PR runs lint, typecheck and unit tests for all workspaces, plus Playwright against a local web build with a mocked API. No automatic deployment.

## 16. Key trade-offs (for the evaluation)
| Choice | Why | Cost / limitation |
|---|---|---|
| Single-table DynamoDB | Related data in one query; predictable latency | Access patterns designed up front |
| Serverless | No servers; pay per use; auto-scaling | Cold starts; 29 s API timeout |
| REST API (not HTTP API) | Per-method throttling, request validation, WAF-ready | Slightly higher cost and latency |
| Presigned PUT with signed length | Simple, direct to S3; size enforced by signature + finalizer | Must verify Content-Length signing; async finalize |
| Streams for side effects | Booking stays fast; retries + DLQ | Notifications ~1 s later |
| Change feed for sync | Every change reaches the phone, independent of dates | Extra feed write per transaction |
| GSI4 work queues | Jobs query exactly the pending work | One more index to pay for |
| WebView checkout | Works in Expo; same flow as web | Less native look than the SDK |
| Optimistic locking | Detects lost updates simply | Users sometimes resolve conflicts |
