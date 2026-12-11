# CareLoop — API Specification (v1)

> Status: **APPROVED IN PRINCIPLE — revision 2** (2026-12-06). The types below are the contract; they will become zod schemas in `packages/shared`. Business rules referenced here are defined in `DATABASE.md §6–§9`.

## 1. Conventions

| Item | Rule |
|---|---|
| Base URL | `https://{apiId}.execute-api.ap-southeast-2.amazonaws.com/{stage}` |
| WebSocket | `wss://{wsApiId}.execute-api.ap-southeast-2.amazonaws.com/{stage}` |
| Auth | `Authorization: Bearer <Cognito ID token>` on every endpoint except those marked **Public** |
| Content type | `application/json; charset=utf-8` |
| Time | ISO-8601 UTC (`2026-12-10T04:30:00Z`); dates `YYYY-MM-DD`; weekly schedule times are IST local `HH:mm` |
| Money | Integer paise + `currency: "INR"` |
| IDs | ULID strings (identifiers only — never proof of access); user IDs are Cognito `sub` |
| Pagination | Query `limit` (1–50, default 20), `cursor` (opaque, signed). Response `meta.nextCursor`. **A page may contain fewer than `limit` items — or none — while `nextCursor` is not null; keep paging until it is null** (see `DATABASE.md §8`) |
| Idempotency | `Idempotency-Key: <uuid v4>` header **required** on endpoints marked 🔁 |
| Optimistic locking | Mutations on versioned entities require `expectedVersion`; mismatch → `409 VERSION_CONFLICT` |
| Request size | Max 64 KB body |
| CORS | Browser origins are allow-listed per stage (`ALLOWED_ORIGINS`). `OPTIONS` preflight is answered by each Lambda's router (no auth): allowed origins get `Access-Control-Allow-*`, others get none. Errors produced by API Gateway itself (401, 403, 404 unknown route, 413, 429, 5xx) use the same `{ error }` body |
| Roles | `A` ADMIN, `D` DOCTOR, `P` PATIENT. "own" = server-side ownership check |
| Responses | Built from allow-list DTOs; fields not listed here are never returned |

### Success envelope
```json
{ "data": { } }
{ "data": [ ], "meta": { "nextCursor": "eyJ…" } }
```

## 2. Errors

```json
{ "error": { "code": "SLOT_UNAVAILABLE", "message": "This slot was just booked by someone else.",
             "details": [ { "path": "slotStartAt", "issue": "…" } ], "requestId": "c0a8…" } }
```

| HTTP | code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Schema failure (`details` lists fields) |
| 400 | `INVALID_CURSOR` | Tampered, foreign or malformed cursor |
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | 🔁 endpoint called without the header |
| 401 | `UNAUTHENTICATED` | Missing/invalid/expired token (from API Gateway) |
| 403 | `FORBIDDEN` | Role not allowed for the route |
| 403 | `ACCOUNT_DISABLED` | Account disabled, or role/group mismatch |
| 404 | `NOT_FOUND` | Doesn't exist **or** caller may not access it (no existence leak) |
| 409 | `SLOT_UNAVAILABLE` | Slot not available |
| 409 | `INVALID_STATE_TRANSITION` | Transition not allowed (`details.currentStatus`) |
| 409 | `VERSION_CONFLICT` | `expectedVersion` mismatch (`details.current` = server DTO) |
| 409 | `HOLD_EXPIRED` | Paying after the 10-minute hold expired |
| 409 | `IDEMPOTENCY_IN_PROGRESS` | Same key still being processed |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Same key, different body |
| 409 | `EMAIL_EXISTS` | Admin creates a doctor with an existing email |
| 413 | `PAYLOAD_TOO_LARGE` | Body > 64 KB or report > 5 MB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Report not PDF, JPG or PNG (`application/pdf`, `image/jpeg`, `image/png`) |
| 422 | `PAYMENT_VERIFICATION_FAILED` | Signature or Razorpay cross-check mismatch |
| 422 | `BUSINESS_RULE_VIOLATION` | e.g. slot in the past / inside lead time, overlapping schedule, share limit |
| 429 | `RATE_LIMITED` | API Gateway throttle (gateway response template) |
| 502 | `UPSTREAM_ERROR` | Razorpay / Cognito / SES failure |
| 500 | `INTERNAL_ERROR` | Unexpected; detail only in logs |

## 3. Authentication (Cognito — clients call it directly via Amplify Auth)

Cognito is on the **Essentials** plan and sends email via **SES** (required for email OTP). While SES is in sandbox, only verified recipient addresses receive codes.

| Flow | Cognito operation |
|---|---|
| Patient sign-up | `SignUp` (email, password, name, phone) → `ConfirmSignUp` (6-digit code) → PostConfirmation trigger creates `ACCOUNT` + adds `PATIENT` group. If that fails, the user has no role: after sign-in the client calls `POST /me/complete-sign-up` (§4.1) and refreshes the tokens |
| Sign-in (password) | `InitiateAuth` `USER_SRP_AUTH` (or `USER_AUTH` with `PREFERRED_CHALLENGE=PASSWORD_SRP`) |
| Sign-in (email OTP) | `InitiateAuth` `USER_AUTH`, `PREFERRED_CHALLENGE=EMAIL_OTP` → `RespondToAuthChallenge` |
| Forgot password | `ForgotPassword` → `ConfirmForgotPassword` |
| Doctor first login | `NEW_PASSWORD_REQUIRED` challenge after admin invite |
| Refresh / sign-out | `REFRESH_TOKEN_AUTH` / `GlobalSignOut` |

## 4. Endpoints

### 4.0 Health
| Method | Path | Auth | Response |
|---|---|---|---|
| GET | `/health` | Public | `{ data: { status: "ok", version, time } }` |

### 4.1 Me (private account)
| Method | Path | Roles | Description |
|---|---|---|---|
| GET | `/me` | A D P | Own account (+ own doctor public profile for doctors) |
| PATCH | `/me` | A D P | Update own private account fields |
| POST | `/me/complete-sign-up` | Verified token, **no role needed** | Finish a self sign-up that was interrupted after the email was confirmed |

```ts
Account = { id, role: "ADMIN"|"DOCTOR"|"PATIENT", status: "ACTIVE"|"DISABLED", email, name,
            phone?, dateOfBirth?, gender?: "MALE"|"FEMALE"|"OTHER"|"UNDISCLOSED", unreadNotifications: number,
            version, createdAt, updatedAt }
GET /me → { data: { account: Account, doctorProfile?: DoctorProfile /* doctors only */ } }
```
`PATCH /me` body: `{ name?: string(2..80), phone?: E164 | null, dateOfBirth?: date | null, gender?: Gender | null, expectedVersion: number }` → `200 { data: Account }`.
An absent field is left unchanged; `null` clears it (the attribute is removed and no longer returned). `name` is required on every account and cannot be cleared.
`dateOfBirth` must be between `1900-01-01` and today's date in India (IST), otherwise `400 VALIDATION_ERROR`.
Email changes are out of scope (Cognito attribute verification flow) — documented limitation.
`doctorProfile` is returned from Phase 2, when `DOCTOR#/PUBLIC` items exist. A PATCH whose values equal the stored ones performs no write and returns the unchanged account (same `version`).

`POST /me/complete-sign-up` body (optional): `{ name?: string(2..80), phone?: E164 | null }` → `200 { data: Account }`.
The only endpoint that accepts a token without a role. It decides from the live Cognito user and the stored account, not from token claims, and can only produce an `ACTIVE` `PATIENT`. Safe to repeat and to call concurrently. After `200` the client must refresh its tokens to receive the role.

| State found | Result |
|---|---|
| `custom:origin = SELF_SIGN_UP`, no role, no account | Creates the account, adds `PATIENT` |
| `custom:origin = SELF_SIGN_UP`, no role, `ACTIVE` patient account | Adds `PATIENT`; the account and any body are left unused |
| Patient account and `PATIENT` role present | `200`, nothing changes |
| Sign-up name or phone cannot be stored and no valid correction was sent | `400 VALIDATION_ERROR`; `details[].path` is `name`, `phone` or `email` |
| Account `DISABLED` | `403 ACCOUNT_DISABLED` |
| Origin missing, unknown or `ADMIN_INVITE`; Cognito user disabled, unconfirmed or without verified email; doctor/admin account; unexpected roles; `PATIENT` role without an account | `403 FORBIDDEN` (fail closed) |

The body carries corrections typed by the user. Sign-up values are never shortened, replaced or dropped by the server (only surrounding spaces in the name are trimmed, as everywhere). `phone: null` means "continue without a phone number". The copy of the name and phone in Cognito is not changed.

### 4.2 Doctors (public profile) & availability
| Method | Path | Roles | Description |
|---|---|---|---|
| GET | `/doctors` | A D P | Search active doctors (public profiles only) |
| GET | `/doctors/{doctorId}` | A D P | Public profile |
| GET | `/doctors/{doctorId}/slots` | A D P | Slots in range |
| PATCH | `/doctors/me/profile` | D | Edit own public profile |
| GET | `/doctors/me/schedule` | D | Own weekly schedule |
| PUT | `/doctors/me/schedule` | D | Replace weekly schedule |
| POST 🔁 | `/doctors/me/slots/generate` | D | Generate slots from schedule |
| POST | `/doctors/me/slots/{slotStartAt}/block` | D | Block an AVAILABLE slot |
| POST | `/doctors/me/slots/{slotStartAt}/unblock` | D | Unblock a BLOCKED slot |

```ts
DoctorProfile = { id, name, specialty, city, qualifications: string[], experienceYears, feePaise, currency: "INR",
                  bio?, slotMinutes: 15|20|30, status: "ACTIVE"|"INACTIVE", version }
DoctorCard    = Pick<DoctorProfile, "id"|"name"|"specialty"|"city"|"experienceYears"|"feePaise"|"qualifications">
```
`DoctorProfile`/`DoctorCard` are mapped from the `DOCTOR#/PUBLIC` item — they cannot contain email, phone or other private account data.

`GET /doctors` query: `q` (name prefix, ≥ 2 chars), `specialty`, `city` (requires `specialty`), `minFeePaise`, `maxFeePaise`, `limit`, `cursor` → `{ data: DoctorCard[], meta }`.

`PATCH /doctors/me/profile` body: `{ specialty?, city?, qualifications?: string[](..10), experienceYears?: 0..70, feePaise?: 0..1_000_000, bio?: string(..1000), slotMinutes?: 15|20|30, expectedVersion }`. Fee changes affect only **new** bookings (existing appointments keep their stored `feePaise`).

`GET /doctors/{id}/slots` query: `from` (date ≥ today), `to` (≤ from + 30 days). Patients receive only `AVAILABLE` slots starting ≥ `BOOKING_LEAD_MINUTES` from now; the owning doctor receives all statuses. → `{ data: [{ startAt, endAt, status }] }`.

`PUT /doctors/me/schedule` body:
```ts
{ days: [{ weekday: "MON".."SUN", windows: [{ start: "09:00", end: "13:00" }] }],   // IST, non-overlapping
  expectedVersion?: number }
```
`POST /doctors/me/slots/generate` body `{ from: date, to: date }` (≤ 30 days) → `201 { data: { created, skippedExisting } }`. Existing HELD/BOOKED/BLOCKED slots are never changed.
Block/unblock: `409 SLOT_UNAVAILABLE` if HELD or BOOKED.

### 4.3 Appointments
| Method | Path | Roles | Transition (see `DATABASE.md §6.1`) |
|---|---|---|---|
| POST 🔁 | `/appointments` | P | T1 → PENDING_PAYMENT (hold 10 min) |
| GET | `/appointments` | A D P | List (role-scoped) |
| GET | `/appointments/{id}` | P own, D own, A | Detail |
| GET | `/appointments/{id}/cancellation-quote` | P own, D own, A | Server-computed refund preview |
| POST 🔁 | `/appointments/{id}/accept` | D own | T5 REQUESTED → CONFIRMED |
| POST 🔁 | `/appointments/{id}/reject` | D own | T6 REQUESTED → REJECTED (100 % refund) |
| POST 🔁 | `/appointments/{id}/cancel` | P own, D own, A | T4 / T7 / T9 / T10 / T11 → CANCELLED |
| POST 🔁 | `/appointments/{id}/complete` | D own | T12 CONFIRMED → COMPLETED |
| POST 🔁 | `/appointments/{id}/no-show` | D own | T13 CONFIRMED → NO_SHOW |

`POST /appointments` body `{ doctorId, slotStartAt: ISODateTime, reason: string(3..500) }` → `201 { data: Appointment }` (status `PENDING_PAYMENT`, `holdExpiresAt`).
Errors: `409 SLOT_UNAVAILABLE`; `422 BUSINESS_RULE_VIOLATION` (slot in the past or within lead time, doctor inactive, patient already has an active hold).

`GET /appointments` query:
| Param | Who | Meaning |
|---|---|---|
| `scope` | P, D | `upcoming` (default) or `past` |
| `from`, `to` | D, A | Date range |
| `status` | all | Comma list (applied as filter — see pagination note) |
| `month` | A | `YYYY-MM` (default current) |
| `doctorId`, `patientId` | A | Narrow admin list |
| `limit`, `cursor` | all | Paging |

`GET /appointments/{id}/cancellation-quote` → 
```ts
{ data: { allowed: boolean, newStatus: "CANCELLED", refundPercent: 0|50|100, refundPaise: number,
          rule: "UNPAID"|"NOT_ACCEPTED"|"PATIENT_24H_PLUS"|"PATIENT_UNDER_24H"|"PATIENT_AFTER_START"|"DOCTOR"|"ADMIN",
          computedAt: ISODateTime } }
```
The quote is informational; the actual refund is recomputed when `cancel` is processed. `NOT_ACCEPTED` = patient cancels a paid REQUESTED appointment → 100 % (decision B3). Rule codes: `REFUND_RULES` in `@careloop/shared`.

Action bodies:
```ts
accept:   { expectedVersion }
reject:   { expectedVersion, reason: string(3..500) }
cancel:   { expectedVersion, reason: string(3..500) }
complete: { expectedVersion }
no-show:  { expectedVersion }
```
→ `200 { data: Appointment }` (cancel/reject include `cancellation.refundPaise`). Errors: `404`, `409 INVALID_STATE_TRANSITION`, `409 VERSION_CONFLICT`, `422 BUSINESS_RULE_VIOLATION` (e.g. complete before start).

```ts
Appointment = {
  id, patientId, patientName, doctorId, doctorName, specialty, startAt, endAt, reason,
  status: "PENDING_PAYMENT"|"REQUESTED"|"CONFIRMED"|"COMPLETED"|"REJECTED"|"CANCELLED"|"EXPIRED"|"NO_SHOW",
  feePaise, currency: "INR", holdExpiresAt?,
  cancellation?: { byRole, reason, refundPercent, refundPaise, at },
  statusHistory: [{ status, at, byRole }],
  allowedActions: ("pay"|"accept"|"reject"|"cancel"|"complete"|"no-show"|"share-report"|"prescribe")[],  // for this caller, now
  version, createdAt, updatedAt,
  // detail endpoint only:
  payments?: Payment[], refunds?: Refund[], sharedReports?: ReportSummary[], prescriptions?: Prescription[] }
```
`reason` is visible only to the owning patient and doctor (not to admin list views).

### 4.4 Payments
| Method | Path | Roles | Description |
|---|---|---|---|
| POST 🔁 | `/appointments/{id}/payments` | P own | Create Razorpay order (appointment PENDING_PAYMENT, hold valid) |
| POST | `/payments/verify` | P | Verify checkout result (idempotent by order id) |
| POST | `/payments/failure` | P | Record checkout failure / dismissal |
| GET | `/payments` | P (own), A (all, by `month`) | Payment history incl. refunds |
| POST 🔁 | `/payments/{paymentId}/refund` | A | Manual refund (amount ≤ remaining) |
| POST | `/webhooks/razorpay` | **Public**, signature-verified | Razorpay events |

`POST /appointments/{id}/payments` → `201`:
```ts
{ data: { paymentId, razorpayOrderId, amountPaise, currency: "INR", razorpayKeyId, holdExpiresAt,
          checkoutTimeoutSeconds: 480, prefill: { name, email } } }
```
Errors: `409 HOLD_EXPIRED`, `409 INVALID_STATE_TRANSITION`, `502 UPSTREAM_ERROR`. If a `CREATED` order already exists for this appointment it is returned (no duplicate orders).

`POST /payments/verify` body `{ razorpayOrderId, razorpayPaymentId, razorpaySignature }`.
Server: timing-safe HMAC check → fetch payment from Razorpay and compare order id, amount, currency, status → transaction T2.
→ `200 { data: { payment: Payment, appointment: Appointment, outcome: "REQUESTED"|"REFUNDED_HOLD_EXPIRED" } }`.
Errors: `422 PAYMENT_VERIFICATION_FAILED`. Calling verify twice returns the same result.

`POST /payments/failure` body `{ razorpayOrderId, code?: string(..60), description?: string(..300) }` → `200 { data: Payment }` (status `FAILED`; appointment stays `PENDING_PAYMENT` so the patient may retry until the hold expires).

`POST /payments/{id}/refund` body `{ amountPaise?: number /* default: remaining */, reason: string(3..300) }` → `202 { data: Refund }`.

`POST /webhooks/razorpay`: raw-body HMAC-SHA256 with webhook secret vs `X-Razorpay-Signature` (timing-safe); de-duplicated by `X-Razorpay-Event-Id`. Handles `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`. `200` after successful verification (including duplicates); `400` on bad signature. Reserved concurrency limits abuse.

```ts
Payment = { id, appointmentId, amountPaise, refundedPaise, currency: "INR",
            status: "CREATED"|"CAPTURED"|"FAILED"|"PARTIALLY_REFUNDED"|"REFUNDED",
            razorpayOrderId, razorpayPaymentId?, failureReason?, createdAt, updatedAt }
Refund  = { id, paymentId, appointmentId, amountPaise, percent?, status: "PENDING"|"PROCESSED"|"FAILED",
            reason, initiatedByRole, razorpayRefundId?, createdAt, updatedAt }
```

### 4.5 Medical reports
| Method | Path | Roles | Description |
|---|---|---|---|
| POST 🔁 | `/reports/upload-url` | P | Create report + presigned PUT |
| GET | `/reports` | P | Own reports |
| GET | `/reports/{reportId}` | P own | Metadata (poll until `AVAILABLE` / `REJECTED`) |
| GET | `/reports/{reportId}/download-url` | P own; D via share (`DATABASE.md §7.2`) | 300 s presigned GET |
| PATCH | `/reports/{reportId}` | P own | Edit `title`, `reportDate` (`expectedVersion`) |
| DELETE | `/reports/{reportId}` | P own | Delete + remove all shares |
| POST 🔁 | `/appointments/{id}/reports` | P own | Share report with this appointment's doctor |
| DELETE | `/appointments/{id}/reports/{reportId}` | P own | Unshare |
| GET | `/appointments/{id}/reports` | P own, D own | Shared reports |

`POST /reports/upload-url` body:
```ts
{ fileName: string(1..120) /* extension must match contentType */,
  contentType: "application/pdf" | "image/jpeg" | "image/png", sizeBytes: 1..5_242_880,
  title: string(1..120), reportDate?: date }
```
→ `201`:
```ts
{ data: { report: Report /* PENDING_UPLOAD */,
          upload: { method: "PUT", url: string, headers: { "Content-Type": /* the declared contentType */ string } },
          expiresInSeconds: 300 } }
```
Allowed extensions: `.pdf` (PDF), `.jpg`/`.jpeg` (JPEG), `.png` (PNG), case-insensitive. The rules live in `packages/shared/src/schemas/report.ts` and are used by the clients, this endpoint and the finalizer.

The client PUTs the file bytes to `upload.url` with exactly those headers; the file must be exactly `sizeBytes` long (Content-Length is part of the signature, so S3 rejects any other length). The finalizer then sets `AVAILABLE` or `REJECTED` (`rejectReason: "CONTENT_MISMATCH"|"SIZE_MISMATCH"|"TOO_LARGE"`). Errors: `413`, `415`, `422` (too many pending uploads: max 5).

`GET /reports/{id}/download-url` → `{ data: { url, expiresInSeconds: 300 } }`. Doctor downloads are audit-logged. **Admins: always 404** (D8).

Share body `{ reportId }` → `201 { data: ReportSummary }`. Server checks: appointment belongs to caller and is `PENDING_PAYMENT|REQUESTED|CONFIRMED`; report is in caller's partition and `AVAILABLE`; max 20 shares per report. No appointment-version coupling.

```ts
Report        = { id, title, fileName, contentType, sizeBytes, reportDate?, status: "PENDING_UPLOAD"|"AVAILABLE"|"REJECTED"|"DELETED",
                  rejectReason?, sharedAppointmentIds: string[], version, createdAt, updatedAt }
ReportSummary = { id, title, reportDate?, sizeBytes, sharedAt }
```

### 4.6 Prescriptions
| Method | Path | Roles | Description |
|---|---|---|---|
| POST 🔁 | `/appointments/{id}/prescriptions` | D own | Create (appointment CONFIRMED or COMPLETED) |
| PATCH | `/appointments/{id}/prescriptions/{rxId}` | D own | Edit (`expectedVersion`) |
| POST | `/appointments/{id}/prescriptions/{rxId}/revoke` | D own | Revoke (no hard delete) |
| GET | `/appointments/{id}/prescriptions/{rxId}` | P own, D own | Detail |
| GET | `/prescriptions` | P, D | Own list (`limit`, `cursor`) |

Body:
```ts
{ diagnosis: string(..500),
  medicines: [{ name: string(1..120), dosage: string(..60), frequency: string(..60), durationDays: 1..365,
                instructions?: string(..300) }] (1..30),
  advice?: string(..2000), followUpDate?: date, expectedVersion?: number /* PATCH: required */ }
```
```ts
Prescription = { id, appointmentId, doctorId, doctorName, patientId, patientName, diagnosis, medicines, advice?,
                 followUpDate?, status: "ACTIVE"|"REVOKED", version, createdAt, updatedAt }
```

### 4.7 Notifications
| Method | Path | Roles | Description |
|---|---|---|---|
| GET | `/notifications` | A D P | Own; `unreadOnly`, `limit`, `cursor`; `meta.unreadCount` |
| POST | `/notifications/{id}/read` | A D P | Mark read (idempotent) |
| POST | `/notifications/read-all` | A D P | Mark all read |

```ts
Notification = { id, type: "APPOINTMENT_STATUS"|"PAYMENT"|"REFUND"|"PRESCRIPTION"|"REPORT_SHARED"|"SYSTEM",
                 title, body, entityType, entityId, read: boolean, createdAt }
```
Notification text contains no diagnosis, reason or report title.

### 4.8 Sync (mobile change feed)
| Method | Path | Roles | Description |
|---|---|---|---|
| GET | `/sync` | D P | Changes since cursor (per-user change feed) |

Query: `cursor` (opaque; omit for first sync), `limit` (changes, default 100, max 200).
```ts
{ data: {
    resetRequired: boolean,          // true on first sync or when cursor > 30 days old → response is a snapshot
    changes: {
      appointments: Appointment[], payments: Payment[], refunds: Refund[], prescriptions: Prescription[],
      reports: Report[], shares: { appointmentId, reportId, op: "UPSERT"|"DELETE" }[],
      notifications: Notification[], account?: Account, doctorProfile?: DoctorProfile },
    nextCursor: string, hasMore: boolean, serverTime: ISODateTime } }
```
- Entities are returned through the same DTOs and authorization as their normal endpoints.
- Client applies an entity only if `version` is newer than its cached copy (re-reads in the 60 s overlap are harmless).
- Snapshot (reset) = upcoming + last-90-days appointments, active prescriptions, reports, last 50 notifications, account.

### 4.9 Admin (web only)
| Method | Path | Description |
|---|---|---|
| GET | `/admin/users` | `role` (required), `q` (name prefix), `status`, `limit`, `cursor` → `Account[]` |
| GET | `/admin/users/{userId}` | `{ account, doctorProfile?, counts: { appointments, reports } }` |
| GET | `/admin/users/{userId}/reports` | **Metadata only**: `[{ id, status, sizeBytes, contentType, shareCount, createdAt, updatedAt }]` — no title, file name, S3 key or URL (D8) |
| POST 🔁 | `/admin/doctors` | Create doctor (Cognito invite + ACCOUNT + DOCTOR#/PUBLIC) |
| PATCH | `/admin/users/{userId}` | Edit account fields / doctor public fields (`expectedVersion`) |
| POST | `/admin/users/{userId}/disable` | Disable in Cognito + global sign-out + ACCOUNT DISABLED (+ doctor INACTIVE) |
| POST | `/admin/users/{userId}/enable` | Re-enable |
| GET | `/admin/analytics/summary` | `from`, `to` → totals |
| GET | `/admin/analytics/timeseries` | `from`, `to` → daily series |
| GET | `/admin/audit-logs` | `date`, or `actorId`, or `entityType`+`entityId`; `limit`, `cursor` |

All `/admin/*` routes: role A only.

`POST /admin/doctors` body: `{ email, name, phone?, specialty, city, qualifications: string[], experienceYears, feePaise, bio?, slotMinutes }` → `201 { data: { account: Account, doctorProfile: DoctorProfile } }`. Errors: `409 EMAIL_EXISTS`.

`GET /admin/analytics/summary` → `{ data: { appointments: { total, byStatus }, revenuePaise, refundsPaise, newPatients, activeDoctors, topSpecialties: [{ specialty, count }] } }`
`GET /admin/analytics/timeseries` → `{ data: [{ date, bookings, completed, cancelled, revenuePaise, refundsPaise, newPatients }] }`

```ts
AuditLog = { id, at, actorId, actorRole, action /* e.g. APPOINTMENT_ACCEPTED, REPORT_DOWNLOADED */,
             entityType, entityId, changes?: { [field]: { from, to } } /* status/ids only, never medical text */,
             fields?: string[] /* names of changed personal fields (e.g. ["phone"]) — never their values */,
             requestId, sourceIp }
```

## 5. WebSocket (real-time, D4)
- Connect to `wss://…/{stage}` with header `Sec-WebSocket-Protocol: careloop.v1, <ID token>`; the `$connect` authorizer verifies the JWT (`aws-jwt-verify`) and the server echoes `careloop.v1`. Token is not placed in the URL (keeps it out of logs).
- Client → server: `{"action":"ping"}` every 5 minutes.
- Server → client (IDs and status only; details refetched via REST):
```json
{ "type": "appointment.updated", "data": { "id": "01JEX…", "status": "CONFIRMED", "version": 3 } }
{ "type": "notification.created", "data": { "id": "01JF…", "unreadCount": 4 } }
{ "type": "payment.updated", "data": { "id": "…", "status": "REFUNDED" } }
{ "type": "sync.hint", "data": {} }
```
- Fallback: poll `/notifications` and `/sync` every 60 s in foreground.

## 6. Rate limits (API Gateway throttling, D6)
| Scope | Rate (req/s) | Burst |
|---|---|---|
| Stage default | 50 | 100 |
| `POST /me/complete-sign-up` | 5 | 10 |
| `POST /appointments`, `POST /appointments/{id}/payments` | 5 | 10 |
| `POST /reports/upload-url` | 5 | 10 |
| `POST /payments/verify` | 10 | 20 |
| `POST /webhooks/razorpay` | 20 | 40 |
| `GET /sync` | 20 | 40 |

API Gateway method throttles are account/stage-wide, not per user; per-user limits come from business guards (one active hold per patient, max 5 pending uploads, 20 shares per report). WAF per-IP rate rules can be added later.

## 7. Authorization matrix
| Resource | PATIENT | DOCTOR | ADMIN |
|---|---|---|---|
| Own account | R/W | R/W | R/W |
| Other accounts (private data) | — | — (only `patientName` on own appointments) | R/W |
| Doctor public profiles, slots | R | R; own profile/schedule/slots W | R; W via admin routes |
| Appointments | own: book, cancel, R | own: accept/reject/cancel/complete/no-show, R | all R; cancel |
| Appointment `reason` | own | own | — |
| Payments / refunds | own R; pay | — | all R; manual refund |
| Report files (PDF, JPG, PNG) | own: upload, download, delete | download only if shared to own appointment in REQUESTED/CONFIRMED/COMPLETED | **never** |
| Report metadata | own (full) | shared ones (summary) | metadata only (no title/file name) |
| Prescriptions | own R | own appointments: create/edit/revoke, R | metadata only (id, status, dates, ids) — no diagnosis, medicines or advice (B5, approved) |
| Notifications | own | own | own |
| Audit logs, analytics | — | — | R |
