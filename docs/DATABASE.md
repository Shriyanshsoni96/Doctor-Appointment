# CareLoop — DynamoDB Single-Table Design

> Status: **APPROVED IN PRINCIPLE — revision 2** (2026-12-06). Revision 2 applies the eight database corrections from the architecture review (see §13 change log).

## 1. Why single-table (plain words)

Instead of one table per "thing" (users, appointments, payments…), everything lives in **one table**. Each item's **keys** are designed so that the things we need *together* sit *together*. Example: an appointment, its payments, refunds, prescriptions and shared reports all share the partition `APPT#<id>` — one query returns the whole appointment picture.

DynamoDB can only query efficiently by key, so we start from the list of **access patterns** (questions the app asks) and design keys to answer each one with a `GetItem` or `Query` — never a `Scan` in a request path.

## 2. Table definition

| Setting | Value |
|---|---|
| Table name | `careloop-{stage}`, or the table named by the `ExistingTableName` parameter (`dev` reuses `care-loop`, DEPLOYMENT.md §2) |
| Primary key | `PK` (String, partition), `SK` (String, sort) |
| GSI1 | `GSI1PK` / `GSI1SK` — patient-centric and lookup views |
| GSI2 | `GSI2PK` / `GSI2SK` — doctor-centric views |
| GSI3 | `GSI3PK` / `GSI3SK` — listing views (role, active doctors, month buckets) |
| GSI4 | `GSI4PK` / `GSI4SK` — **timer / work-queue index** (expired holds, unanswered requests, pending refunds, abandoned uploads) |
| GSI projection | `ALL` on GSI1–3; `KEYS_ONLY` + `status` on GSI4 (jobs re-read the item before acting) |
| Billing | On-demand (PAY_PER_REQUEST) |
| TTL attribute | `ttl` (epoch seconds) — **housekeeping only** (see §10) |
| Streams | `NEW_AND_OLD_IMAGES` → event-processor Lambda |
| PITR | Enabled |
| Encryption | AWS-owned key (default) — approved D7 |
| Deletion protection | Enabled in prod |

**Common attributes:** `entityType`, `createdAt`, `updatedAt` (ISO-8601 UTC), `version` (number, optimistic locking on every mutable entity).
**Money:** integer paise (`feePaise: 50000` = ₹500).

### 2.1 Identifiers are not security (correction 8)
- Entity IDs are **ULIDs**: 26-character, time-sortable identifiers. User IDs are the Cognito `sub`.
- A ULID contains its creation timestamp and is **partly predictable**. It is an *identifier only* — never a secret, token, capability or proof of access.
- **Every** read or write of a user-owned record is authorized by an explicit **ownership/role check** against data in this table (e.g. `appointment.patientId == caller`), never by the fact that the caller knows an ID.
- Records the caller may not access return `404 NOT_FOUND` (same response as "doesn't exist") so IDs can't be probed.
- S3 object keys are built from IDs but are **not** relied on for secrecy; the bucket is private and the only access path is a short-lived presigned URL issued after an authorization check.
- Pagination cursors are HMAC-signed (§8) so a client can't alter them to read another partition.

## 3. Entities and keys

`{x}` = value placeholder. `—` = attribute absent → item not in that GSI (sparse index).

| Entity | PK | SK | GSI1PK / GSI1SK | GSI2PK / GSI2SK | GSI3PK / GSI3SK | GSI4PK / GSI4SK |
|---|---|---|---|---|---|---|
| **User account** (private, all roles) | `USER#{userId}` | `ACCOUNT` | `EMAIL#{emailLower}` / `ACCOUNT` | — | `ROLE#{role}` / `{nameLower}#{userId}` | — |
| **Doctor public profile** | `DOCTOR#{doctorId}` | `PUBLIC` | — | `SPEC#{specialty}` / `{city}#{nameLower}#{doctorId}` *(only while ACTIVE)* | `DOCTORS#ACTIVE` / `{nameLower}#{doctorId}` *(only while ACTIVE)* | — |
| **Weekly schedule** | `DOCTOR#{doctorId}` | `SCHEDULE` | — | — | — | — |
| **Slot** | `DOCTOR#{doctorId}` | `SLOT#{startAtISO}` | — | — | — | — |
| **Appointment** | `APPT#{apptId}` | `META` | `PATIENT#{patientId}` / `APPT#{startAtISO}#{apptId}` | `DOCTOR#{doctorId}` / `APPT#{startAtISO}#{apptId}` | `APPTS#{yyyy-mm}` / `{startAtISO}#{apptId}` | `HOLD` / `{holdExpiresAt}` *(only while PENDING_PAYMENT)*; `AWAIT_DOCTOR` / `{startAtISO}` *(only while REQUESTED)* |
| **Payment** | `APPT#{apptId}` | `PAYMENT#{paymentId}` | `PATIENT#{patientId}` / `PAYMENT#{createdAt}#{paymentId}` | — | `PAYMENTS#{yyyy-mm}` / `{createdAt}#{paymentId}` | — |
| **Razorpay order lookup** | `RZP_ORDER#{razorpayOrderId}` | `LOOKUP` | — | — | — | — |
| **Refund** | `APPT#{apptId}` | `REFUND#{refundId}` | `PATIENT#{patientId}` / `REFUND#{createdAt}#{refundId}` | — | `REFUNDS#{yyyy-mm}` / `{createdAt}#{refundId}` | `REFUND_PENDING` / `{nextAttemptAt}` *(only while PENDING)* |
| **Prescription** | `APPT#{apptId}` | `RX#{rxId}` | `PATIENT#{patientId}` / `RX#{rxId}` | `DOCTOR#{doctorId}` / `RX#{rxId}` | — | — |
| **Medical report** (metadata) | `USER#{patientId}` | `REPORT#{reportId}` | — | — | — | `UPLOAD_PENDING` / `{uploadExpiresAt}` *(only while PENDING_UPLOAD)* |
| **Report share** | `APPT#{apptId}` | `SHARE#{reportId}` | `REPORT#{reportId}` / `SHARE#{apptId}` | — | — | — |
| **Notification** | `USER#{userId}` | `NOTIF#{notifId}` | — | — | — | — |
| **Change-feed entry** | `FEED#{userId}` | `{changedAtISO}#{feedId}` | — | — | — | — |
| **Audit log** | `AUDIT#{yyyy-mm-dd}` | `{auditId}` | `ACTOR#{userId}` / `{auditId}` | `ENTITY#{type}#{id}` / `{auditId}` | — | — |
| **Idempotency record** | `IDEMP#{userId}#{key}` | `RESULT` | — | — | — | — |
| **WebSocket connection** | `USER#{userId}` | `WSCONN#{connectionId}` | `WSCONN#{connectionId}` / `META` | — | — | — |
| **Daily stats** | `STATS#DAILY` | `{yyyy-mm-dd}` | — | — | — | — |
| **Processed webhook event** | `WEBHOOK#{razorpayEventId}` | `PROCESSED` | — | — | — | — |

### 3.1 Private account vs. public doctor profile (correction 3)
| Item | Contains | Who can read it |
|---|---|---|
| `USER#{id} / ACCOUNT` | email, phone, date of birth, gender, role, status, name | the user themself; admin |
| `DOCTOR#{id} / PUBLIC` | display name, specialty, city, qualifications, experience, fee, bio, slot length, status | any signed-in user |

- Doctor search (AP4, AP5) queries **only** `PUBLIC` items, so private fields (email, phone, DOB) **cannot** appear in search results — they are physically in a different item.
- Defence in depth: API responses are built by explicit **DTO mapper functions** (allow-list of fields), never by returning raw DynamoDB items.
- Both items are written in one transaction when a doctor is created or when the doctor's name/status changes.
- Disabling a doctor sets `PUBLIC.status = INACTIVE` and **removes** its GSI2/GSI3 keys, so the doctor disappears from search instantly.

### 3.2 Other notes
- **Slots** use the ISO start time in SK, so "slots between A and B" is a `BETWEEN` on SK.
- **Appointments** have their own partition because a patient *and* a doctor share them; GSI1/GSI2 give each a sorted view.
- **Reports** live under the patient (owner). Doctors reach a report only through a `SHARE` item under an appointment they own (§7).
- **GSI4** is a sparse "work queue": an item has GSI4 keys only while it is waiting for something. When that state ends, the keys are `REMOVE`d in the same update, so the index only ever contains outstanding work.

## 4. Example items

```json
// Private account (doctor)
{ "PK": "USER#7d1c…", "SK": "ACCOUNT", "entityType": "ACCOUNT",
  "role": "DOCTOR", "status": "ACTIVE", "email": "doctor@example.com", "phone": "+9198…",
  "name": "Dr. Anita Rao", "nameLower": "anita rao",
  "GSI1PK": "EMAIL#doctor@example.com", "GSI1SK": "ACCOUNT",
  "GSI3PK": "ROLE#DOCTOR", "GSI3SK": "anita rao#7d1c…",
  "version": 2, "createdAt": "…", "updatedAt": "…" }

// Public doctor profile
{ "PK": "DOCTOR#7d1c…", "SK": "PUBLIC", "entityType": "DOCTOR_PUBLIC",
  "name": "Dr. Anita Rao", "nameLower": "anita rao", "specialty": "cardiology", "city": "pune",
  "qualifications": ["MBBS", "MD"], "experienceYears": 12, "feePaise": 50000,
  "bio": "…", "slotMinutes": 20, "status": "ACTIVE",
  "GSI2PK": "SPEC#cardiology", "GSI2SK": "pune#anita rao#7d1c…",
  "GSI3PK": "DOCTORS#ACTIVE", "GSI3SK": "anita rao#7d1c…", "version": 3 }

// Slot
{ "PK": "DOCTOR#7d1c…", "SK": "SLOT#2026-12-10T04:30:00Z", "entityType": "SLOT",
  "startAt": "2026-12-10T04:30:00Z", "endAt": "2026-12-10T04:50:00Z",
  "status": "AVAILABLE",            // AVAILABLE | HELD | BOOKED | BLOCKED
  "appointmentId": null, "holdExpiresAt": null, "version": 1 }

// Appointment while waiting for payment
{ "PK": "APPT#01JEX…", "SK": "META", "entityType": "APPOINTMENT",
  "patientId": "a9f2…", "doctorId": "7d1c…", "patientName": "R. Shah", "doctorName": "Dr. Anita Rao",
  "specialty": "cardiology", "startAt": "2026-12-10T04:30:00Z", "endAt": "2026-12-10T04:50:00Z",
  "status": "PENDING_PAYMENT", "reason": "…", "feePaise": 50000,
  "holdExpiresAt": "2026-12-06T12:20:00Z",
  "statusHistory": [{ "status": "PENDING_PAYMENT", "at": "…", "byRole": "PATIENT" }],
  "GSI1PK": "PATIENT#a9f2…", "GSI1SK": "APPT#2026-12-10T04:30:00Z#01JEX…",
  "GSI2PK": "DOCTOR#7d1c…", "GSI2SK": "APPT#2026-12-10T04:30:00Z#01JEX…",
  "GSI3PK": "APPTS#2026-12", "GSI3SK": "2026-12-10T04:30:00Z#01JEX…",
  "GSI4PK": "HOLD", "GSI4SK": "2026-12-06T12:20:00Z",
  "version": 1, "createdAt": "…", "updatedAt": "…" }

// Payment
{ "PK": "APPT#01JEX…", "SK": "PAYMENT#01JEY…", "entityType": "PAYMENT",
  "amountPaise": 50000, "refundedPaise": 0, "currency": "INR",
  "status": "CAPTURED",             // CREATED | CAPTURED | FAILED | PARTIALLY_REFUNDED | REFUNDED
  "razorpayOrderId": "order_P…", "razorpayPaymentId": "pay_P…",
  "patientId": "a9f2…", "doctorId": "7d1c…",
  "GSI1PK": "PATIENT#a9f2…", "GSI1SK": "PAYMENT#2026-12-06T12:11:00Z#01JEY…",
  "GSI3PK": "PAYMENTS#2026-12", "GSI3SK": "2026-12-06T12:11:00Z#01JEY…", "version": 2 }

// Report metadata (the file is in S3). contentType: application/pdf | image/jpeg | image/png; the key extension follows it
{ "PK": "USER#a9f2…", "SK": "REPORT#01JF0…", "entityType": "REPORT",
  "title": "…", "fileName": "…", "sizeBytes": 812345, "contentType": "application/pdf",
  "s3Key": "patients/a9f2…/reports/01JF0….pdf",
  "status": "AVAILABLE",            // PENDING_UPLOAD | AVAILABLE | REJECTED | DELETED
  "reportDate": "2026-11-28", "version": 2 }

// Audit entry (entityType is the item type; the audited entity is targetType/targetId)
{ "PK": "AUDIT#2026-12-06", "SK": "01JF1…", "entityType": "AUDIT", "id": "01JF1…",
  "at": "2026-12-06T12:11:03.120Z", "actorId": "a9f2…", "actorRole": "PATIENT",
  "action": "ACCOUNT_UPDATED", "targetType": "ACCOUNT", "targetId": "a9f2…",
  "fields": ["phone"], "requestId": "…", "sourceIp": "…",
  "GSI1PK": "ACTOR#a9f2…", "GSI1SK": "01JF1…", "GSI2PK": "ENTITY#ACCOUNT#a9f2…", "GSI2SK": "01JF1…" }

// Change-feed entry
{ "PK": "FEED#a9f2…", "SK": "2026-12-06T12:11:03.120Z#01JEZ…", "entityType": "FEED",
  "changedType": "APPOINTMENT", "changedId": "01JEX…", "changedVersion": 2,
  "op": "UPSERT", "ttl": 1767700000 }
```

## 5. Access patterns

| # | Access pattern | Who | Operation |
|---|---|---|---|
| AP1 | Get own private account | any (self), admin | `GetItem USER#{id} / ACCOUNT` |
| AP2 | Find account by email | admin, PostConfirmation | `Query GSI1 PK=EMAIL#{email}` |
| AP3 | List accounts by role, name prefix | admin | `Query GSI3 PK=ROLE#{role}, SK begins_with {prefix}` |
| AP4 | Browse active doctors, name prefix | any | `Query GSI3 PK=DOCTORS#ACTIVE, SK begins_with {prefix}` |
| AP5 | Doctors by specialty (+ city) | any | `Query GSI2 PK=SPEC#{s}, SK begins_with {city}#` (+ fee range filter, §8) |
| AP6 | Get doctor public profile | any | `GetItem DOCTOR#{d} / PUBLIC` |
| AP7 | Get doctor's weekly schedule | doctor (own), slot generator | `GetItem DOCTOR#{d} / SCHEDULE` |
| AP8 | Doctor's slots in date range | any | `Query PK=DOCTOR#{d}, SK BETWEEN SLOT#{from} AND SLOT#{to}` (+ `status=AVAILABLE` filter for patients, §8) |
| AP9 | Hold a slot atomically | patient | Transaction (§6.2) |
| AP10 | Appointment with payments, refunds, prescriptions, shares | owner patient/doctor, admin | `Query PK=APPT#{id}` |
| AP11 | Patient's appointments, upcoming or past | patient | `Query GSI1 PK=PATIENT#{p}, SK > APPT#{now}` (asc) / `< APPT#{now}` (desc) |
| AP12 | Doctor's appointments in date range | doctor | `Query GSI2 PK=DOCTOR#{d}, SK BETWEEN APPT#{from} AND APPT#{to}` (+ status filter, §8) |
| AP13 | All appointments in a month / starting in a window | admin, reminder job | `Query GSI3 PK=APPTS#{yyyy-mm}, SK BETWEEN {from} AND {to}` |
| AP14 | Patient's payment history | patient | `Query GSI1 PK=PATIENT#{p}, SK begins_with PAYMENT#` |
| AP15 | Payments / refunds in a month | admin | `Query GSI3 PK=PAYMENTS#{yyyy-mm}` / `REFUNDS#{yyyy-mm}` |
| AP16 | Payment by Razorpay order id | verify, webhook | `GetItem RZP_ORDER#{orderId} / LOOKUP` → `GetItem` payment |
| AP17 | Patient's prescriptions (newest first) | patient | `Query GSI1 PK=PATIENT#{p}, SK begins_with RX#`, desc |
| AP18 | Doctor's prescriptions | doctor | `Query GSI2 PK=DOCTOR#{d}, SK begins_with RX#`, desc |
| AP19 | Patient's reports | patient | `Query PK=USER#{p}, SK begins_with REPORT#` |
| AP20 | Admin: report metadata for a patient | admin | AP19, mapped to metadata-only DTO (no S3 key, title or file name — §7.4) |
| AP21 | Reports shared to an appointment | owner patient/doctor | `Query PK=APPT#{a}, SK begins_with SHARE#` |
| AP22 | Appointments a report is shared to | system (delete report) | `Query GSI1 PK=REPORT#{r}` |
| AP23 | Notifications (newest first) | any (own) | `Query PK=USER#{u}, SK begins_with NOTIF#`, desc |
| AP24 | **Change feed since cursor** | patient, doctor (own) | `Query PK=FEED#{u}, SK > {cursorSK − 60 s}` (§9) |
| AP25 | Audit logs for a day | admin | `Query PK=AUDIT#{date}` |
| AP26 | Audit logs by actor | admin | `Query GSI1 PK=ACTOR#{userId}` |
| AP27 | Audit logs for an entity | admin | `Query GSI2 PK=ENTITY#{type}#{id}` |
| AP28 | Idempotency claim / replay | system | `Put IDEMP#… (attribute_not_exists)` / `GetItem` |
| AP29 | User's WebSocket connections | system | `Query PK=USER#{u}, SK begins_with WSCONN#` |
| AP30 | Connection by id (disconnect) | system | `Query GSI1 PK=WSCONN#{connId}` |
| AP31 | Dashboard stats for range | admin | `Query PK=STATS#DAILY, SK BETWEEN {from} AND {to}` |
| AP32 | **Expired payment holds** | scheduler | `Query GSI4 PK=HOLD, SK < {now}` |
| AP33 | **Requests the doctor never answered** | scheduler | `Query GSI4 PK=AWAIT_DOCTOR, SK < {now}` |
| AP34 | **Refunds due for (re)try** | scheduler | `Query GSI4 PK=REFUND_PENDING, SK < {now}` |
| AP35 | **Abandoned report uploads** | scheduler | `Query GSI4 PK=UPLOAD_PENDING, SK < {now}` |
| AP36 | Webhook event already processed? | webhook | `Put WEBHOOK#{eventId} (attribute_not_exists)` |

No access pattern uses `Scan`.

## 6. Appointment state machine and transactions (corrections 6, 7)

### 6.1 States
Main path: **PENDING_PAYMENT → REQUESTED → CONFIRMED → COMPLETED**.
Terminal states: `COMPLETED`, `NO_SHOW`, `REJECTED`, `CANCELLED`, `EXPIRED`.

| # | From | To | Actor | Guard (all checked server-side) | Refund (D9) |
|---|---|---|---|---|---|
| T1 | — | PENDING_PAYMENT | Patient | Slot AVAILABLE (or HELD with expired hold, §6.3); slot starts ≥ `BOOKING_LEAD_MINUTES` from now; doctor ACTIVE | — |
| T2 | PENDING_PAYMENT | REQUESTED | System (payment verify / webhook) | Payment signature valid; slot still `HELD` by **this** appointment | — |
| T3 | PENDING_PAYMENT | EXPIRED | System (scheduler or booking takeover) | `holdExpiresAt < now` and still PENDING_PAYMENT | Nothing paid. A payment captured late → automatic 100 % refund (§6.4) |
| T4 | PENDING_PAYMENT | CANCELLED | Patient | Patient owns appointment | Nothing paid |
| T5 | REQUESTED | CONFIRMED | Doctor | Doctor owns appointment; `now < startAt` | — |
| T6 | REQUESTED | REJECTED | Doctor | Doctor owns appointment | **100 %** |
| T7 | REQUESTED | CANCELLED | Patient | Patient owns appointment | **100 %** (doctor never accepted — decision B3) |
| T8 | REQUESTED | EXPIRED | System | `startAt ≤ now` (doctor never answered) | **100 %** |
| T9 | CONFIRMED | CANCELLED | Patient | Patient owns appointment | D9: ≥ 24 h before start **100 %**; < 24 h **50 %**; after start **0 %** |
| T10 | CONFIRMED | CANCELLED | Doctor | Doctor owns appointment; `now < endAt` | **100 %** |
| T11 | REQUESTED or CONFIRMED | CANCELLED | Admin | Reason required | **100 %** (treated as a platform cancellation) |
| T12 | CONFIRMED | COMPLETED | Doctor | Doctor owns appointment; `now ≥ startAt` | — |
| T13 | CONFIRMED | NO_SHOW | Doctor | Doctor owns appointment; `now ≥ startAt` | 0 % |

- Any other transition → `409 INVALID_STATE_TRANSITION`.
- The refund percentage is computed **by the backend** from **server time when the request is processed**. For an offline cancel queued on mobile, that is the time the request reaches the server, not when the user tapped. The app warns about this.
- Refund amount = `floor(amountPaise × percent / 100)`. A 0 % result creates no refund record.
- Refund percentages are implemented and tested in `backend/src/domain/refund-policy.ts` (`quoteCancellationRefund`). Boundaries: exactly 24 h before start → 100 %; exactly at start → 0 %.
- Transition rules live in one pure function, `appointment-state-machine.ts` (Phase 3), with unit tests for every row. The API returns `allowedActions` from it so clients never re-implement it.

### 6.2 Transactions (TransactWriteItems)

Every transaction also contains one **Audit** put and one **Feed** put per affected user (§9). They are omitted from the table for brevity.

| Operation | Items and conditions |
|---|---|
| **T1 Book** | Slot: `SET status=HELD, appointmentId, holdExpiresAt` **if** `version = :readVersion AND (status = AVAILABLE OR (status = HELD AND holdExpiresAt < :now))`; Appointment put **if** `attribute_not_exists(PK)` with GSI4 `HOLD`; *if taking over an expired hold:* previous appointment `→ EXPIRED` **if** `status = PENDING_PAYMENT AND holdExpiresAt < :now` (REMOVE GSI4) |
| Create payment order | Payment put (`CREATED`); `RZP_ORDER` lookup put; ConditionCheck appointment `status = PENDING_PAYMENT AND holdExpiresAt > :now` |
| **T2 Payment verified** | Payment `CREATED/FAILED → CAPTURED` (cond); Appointment `→ REQUESTED` **if** `status = PENDING_PAYMENT` (REMOVE GSI4 HOLD, SET GSI4 `AWAIT_DOCTOR`); Slot `HELD → BOOKED` **if** `appointmentId = :apptId` |
| **T3 Hold expiry** | Appointment `→ EXPIRED` **if** `status = PENDING_PAYMENT AND holdExpiresAt < :now` (REMOVE GSI4); Slot `HELD → AVAILABLE` **if** `appointmentId = :apptId` |
| T4 Cancel unpaid | Same as T3, but the guard is ownership instead of expiry |
| **T5 Accept** | Appointment `→ CONFIRMED` **if** `status = REQUESTED AND version = :expected` (REMOVE GSI4) |
| **T6/T7/T9/T10/T11 Reject / cancel** | Appointment `→ REJECTED/CANCELLED` **if** `status = :from AND version = :expected` (REMOVE GSI4); Slot `→ AVAILABLE` **if** `appointmentId = :apptId` *and only if the slot is still in the future*; Payment `ADD refundedPaise :amt` **if** `refundedPaise + :amt <= amountPaise`; Refund put `PENDING` with GSI4 `REFUND_PENDING / now` |
| T8 Unanswered | Appointment `→ EXPIRED` **if** `status = REQUESTED AND startAt <= :now`; Payment/Refund as above (100 %) |
| T12/T13 Complete / no-show | Appointment `→ COMPLETED/NO_SHOW` **if** `status = CONFIRMED AND version = :expected` |

The **Razorpay refund API is called after the transaction commits**, by the refund worker (AP34). The refund ID is sent as Razorpay's `receipt`, so a retry can never create a second refund. Result: `PROCESSED` (REMOVE GSI4) or retry with backoff (`nextAttemptAt`), then `FAILED` → alarm.

### 6.3 Slot release never depends on TTL (correction 7)
DynamoDB TTL deletes items **eventually** (typically within a few days, with no timing guarantee), so it must never decide business state. Slots are released only by explicit, conditional writes:
1. **Scheduler** (EventBridge Scheduler, every minute) → AP32 → T3 for each expired hold.
2. **Booking takeover** (T1): if a patient tries a slot whose hold has already expired, the booking transaction expires the old appointment and takes the slot in one step. So a slot never stays blocked waiting for the scheduler.
3. **Reject/cancel** transactions release the slot as part of the same transaction.

No slot, appointment or hold item has a `ttl` attribute.

### 6.4 Late payments
- Razorpay Checkout is opened with `timeout = 480 s`, which is shorter than the 600 s hold, so most payments finish inside the hold.
- If a payment is captured but T2's conditions fail (the hold expired and the slot moved on), the payment is still recorded as `CAPTURED`. A **100 % refund** is created in the same transaction, the appointment stays `EXPIRED`, and the patient is notified.

### 6.5 Optimistic locking
Updates use `ConditionExpression … AND version = :expected` and `SET version = version + 1`. On failure the code uses `ReturnValuesOnConditionCheckFailure: ALL_OLD` to map the error:

| Error | When |
|---|---|
| `409 VERSION_CONFLICT` | The item changed since the client read it; the server copy is returned |
| `409 INVALID_STATE_TRANSITION` | The status is no longer the expected one |
| `409 SLOT_UNAVAILABLE` | The slot was taken |

## 7. Report authorization (correction 4)

### 7.1 Share a report with an appointment (patient)
1. Load appointment `APPT#{a}/META`. Require `patientId == caller` (else 404) and `status ∈ {PENDING_PAYMENT, REQUESTED, CONFIRMED}`.
2. Load report at `USER#{caller}/REPORT#{r}`. The key uses the **caller's own** partition, so another patient's report cannot be found. Require `status == AVAILABLE`.
3. Transaction:
   - ConditionCheck appointment: `patientId = :caller AND status IN (…)`
   - ConditionCheck report: `status = AVAILABLE`
   - Put share: `{patientId, doctorId (copied from the appointment), reportId, sharedAt}`, only if `attribute_not_exists(PK)`
   - Audit and feed puts for the patient and the doctor

There is **no appointment-version condition**: an unrelated change (for example a status update) must not block sharing. The checks that matter are ownership and current state.

### 7.2 Doctor download
1. Load appointment. Require `doctorId == caller` and `status ∈ {REQUESTED, CONFIRMED, COMPLETED}`.
2. `GetItem APPT#{a}/SHARE#{r}` must exist.
3. Load report at `USER#{appointment.patientId}/REPORT#{r}`. The patient partition comes from the **appointment record**, never from client input. Require `status == AVAILABLE`.
4. Issue a presigned GET for `report.s3Key`, valid 300 s. Write an audit entry `REPORT_DOWNLOADED`.

### 7.3 Unshare and delete
- Unshare deletes the share item, so the doctor loses access immediately. Download URLs already issued expire within 5 minutes.
- Deleting a report finds all shares (AP22) and deletes them together with setting the report to `DELETED` in one transaction, then deletes the S3 object.

### 7.4 Admin (D8)
Admins see metadata only: `id, status, sizeBytes, contentType, createdAt, updatedAt, shareCount`.

Excluded: `title`, `fileName` (both are user-entered and may contain medical information) and `s3Key`. No API returns a download URL to an admin.

## 8. Pagination and FilterExpression limits (correction 5)

**Cursor:** `nextCursor` is base64url of `LastEvaluatedKey` plus an HMAC-SHA256 signature tied to the user and the query. A tampered, foreign or reused cursor → `400 INVALID_CURSOR`. `limit` defaults to 20, max 50.

**How DynamoDB filters actually work:**
1. `Limit` caps the number of items **read**, not returned. The `FilterExpression` is applied *after* reading.
2. One query page reads at most **1 MB** before filtering.
3. Filtered-out items still cost read capacity.
4. Consequence: a page can return fewer than `limit` items, **or zero items with a non-null cursor**.

**Our rules:**
- Prefer key conditions over filters. Statuses that need efficient lookup get their own sparse index entry; for example GSI4 replaced the old "filter by PENDING_PAYMENT" pattern.
- Where filters remain, the repository loops internally for up to **3 query pages or `limit` matches**, whichever comes first, then returns what it has plus the cursor.
- Clients must keep paging while `nextCursor != null` and must **not** treat a short or empty page as the end. The shared API client handles this.
- Totals ("42 results") are not offered for filtered lists; counts come only from stats items.

Filtered access patterns, and why that's acceptable:

| AP | Filter | Why acceptable |
|---|---|---|
| AP5 | fee range | A specialty+city partition is small |
| AP8 | `status = AVAILABLE` | Bounded by the ≤ 30-day date range |
| AP12 | status | Bounded by the date range |
| AP13 (admin) | status | Admin-only, bounded by month |
| AP23 | `read = false` | Notifications expire after 90 days; unread count is kept as a counter on the account |

## 9. Change feed for offline sync (correction 1)

**Problem fixed:** sync previously filtered appointments by date window plus `updatedAt`. A change to an appointment outside the window (for example a doctor cancelling one 3 months ahead) never reached the phone.

**Design:** a per-user change feed, written **in the same transaction** as the change itself.
- Every business transaction adds one `FEED#{userId}` item per affected user (patient and/or doctor) containing `{changedType, changedId, changedVersion, op}`. It does not contain the entity data.
- Covered entity types: `APPOINTMENT`, `PAYMENT`, `REFUND`, `PRESCRIPTION`, `REPORT`, `SHARE`, `ACCOUNT`, `NOTIFICATION`. Notification feed entries are written by the event processor in the same transaction as the notification.
- Because the feed is written in the same transaction, there is never a change without a feed entry, and vice versa.

**Read (AP24, `GET /sync?cursor=`):**
1. Query `FEED#{caller}` for `SK > cursorSK − 60 s` (overlap window).
2. De-duplicate by `(changedType, changedId)` and keep the highest `changedVersion`.
3. Batch-get the current entities, mapped through the same DTOs and authorization as the normal endpoints.
4. The client applies an entity only if its version is newer than the cached copy, so re-reads from the overlap window are harmless.

**Why the 60 s overlap:** feed SKs use the request's timestamp, and a transaction that started earlier may commit slightly later. API Gateway's 29 s integration timeout limits how late a commit can be, so a 60 s overlap can't miss one.

**Retention:** feed items have `ttl` = 30 days (cleanup only). Cursors older than 30 days get `resetRequired: true`, and the client re-bootstraps with a snapshot: upcoming and last-90-days appointments, active prescriptions, reports, recent notifications and the account.

## 10. TTL usage (housekeeping only)

| Item | `ttl` | Correctness does not depend on it because… |
|---|---|---|
| Notifications | 90 days | Old notifications simply disappear |
| Change-feed entries | 30 days | Old cursors force a reset |
| Idempotency records | 24 h | Reads also check `expiresAt` explicitly |
| WebSocket connections | 2 h | They are also deleted on disconnect; a push to a stale connection gets `410 Gone` and the item is deleted |
| Processed webhook events | 30 days | Razorpay retries end long before that |

**Never TTL'd:** slots, appointments, payments, refunds, prescriptions, reports, audit logs, accounts.

## 11. Integrity, idempotency and audit

**Idempotency (AP28):**
- `Put IDEMP#{userId}#{key}` with `{status: IN_PROGRESS, requestHash, route}` only if `attribute_not_exists(PK)`.
- When the request finishes, update to `{status: COMPLETED, response}`.

| Duplicate request arrives… | Result |
|---|---|
| While the first is still running | `409 IDEMPOTENCY_IN_PROGRESS` |
| After it finished, same body | Stored response replayed |
| With the same key but a different body | `409 IDEMPOTENCY_KEY_REUSED` |

**Audit integrity:**
- Audit items are written inside the business transaction, so a change can't happen without its audit record.
- They are **append-only**: Lambda IAM roles get an explicit `Deny` on `UpdateItem`/`DeleteItem` where `dynamodb:LeadingKeys` matches `AUDIT#*` (in `infra/template.yaml`; to be verified on the first deploy, R2).
- `PutItem` cannot be denied the same way (Lambdas must create audit items), so overwrites are prevented by the `attribute_not_exists(PK)` condition on every audit put, and PITR allows recovery. A separate audit-writer role would close this fully (recorded in DEVELOPMENT_PLAN R2).
- Personal fields are recorded by **name only** (`fields: ["phone"]`), never their values.
- No API edits or deletes audit entries.
- PITR is enabled.
- Audit entries contain IDs, actions and status values only, never medical content.

**Double booking:** prevented by the slot condition in T1. This is a single-item conditional write, which DynamoDB serializes. It will be proven by the concurrent-booking integration test.

## 12. Hot partitions and limits
| Partition | Risk | Approach |
|---|---|---|
| `ROLE#PATIENT` (GSI3) | Grows with patients | Fine for thousands; shard as `ROLE#PATIENT#{a-z}` if needed |
| `HOLD`, `AWAIT_DOCTOR`, `REFUND_PENDING` (GSI4) | One partition each | Holds only outstanding work, so they stay tiny; shard `HOLD#{0-9}` if volume grows |
| `AUDIT#{date}`, `APPTS#{month}` | Time-bucketed | Bounded size per partition |
| `STATS#DAILY` | Counter updates | One writer (event processor), low contention |
| Transactions | 100-item / 4 MB limit | Largest transaction (report delete with shares) is capped by limiting shares per report to 20 |

## 13. Change log
| Rev | Change |
|---|---|
| 2 | (1) per-user change feed replaces `updatedAt` filtering; (2) GSI4 timer index with `HOLD/holdExpiresAt` plus `AWAIT_DOCTOR`, `REFUND_PENDING`, `UPLOAD_PENDING`; (3) private `ACCOUNT` separated from `DOCTOR#/PUBLIC`; doctor slots/schedule moved to the `DOCTOR#` partition; (4) report sharing authorized by ownership and state, no version coupling; (5) FilterExpression pagination rules; (6) full state machine with D9 refunds; (7) TTL never releases slots; booking takeover added; (8) IDs are not security; plus idempotency in-progress state, audit append-only IAM, `refundedPaise` over-refund guard |
| 1 | Initial proposal |

