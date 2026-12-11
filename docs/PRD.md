# CareLoop — Product Requirements Document (PRD)

> Status: **APPROVED IN PRINCIPLE — revision 2**. Nothing here is implemented yet.
> Last updated: 2026-12-06 (rev 2: approved decisions D1–D15 applied; lifecycle and refund policy updated)

## 1. Summary

CareLoop is a doctor appointment and medical report management SaaS. Patients find doctors, book and pay for appointments, upload medical reports (PDF, JPG or PNG), and receive prescriptions. Doctors manage availability, accept/reject requests, view reports patients have shared with them, and write prescriptions. Admins manage users, monitor operations and view analytics and audit logs.

Two clients — a **Next.js web app** and a **React Native (Expo) mobile app** — use **one AWS backend** (Cognito, API Gateway, Lambda, DynamoDB, S3).

## 2. Goals and non-goals

### Goals
1. Complete patient journey: register → find doctor → book → pay → consult → get prescription.
2. Secure handling of medical data: private storage, least-privilege access, audit trail.
3. Mobile app usable offline, with automatic sync and visible conflict handling.
4. Production-style engineering: IaC (SAM), tests, monitoring, documentation.

### Non-goals (out of scope for this project)
- Real money movement (Razorpay **Test Mode** only).
- Video consultation / telemedicine.
- Insurance, pharmacy ordering, lab integrations.
- Full-text search engine (OpenSearch); search is prefix/filter based.
- HIPAA/DPDP legal certification (we follow good practice but do not certify).
- Push notifications via FCM/APNs (in-app + email only, as required).

## 3. Personas and roles

| Role | Who | How they get an account |
|---|---|---|
| PATIENT | Member of the public | Self sign-up with email + OTP verification |
| DOCTOR | Verified practitioner | Created by an ADMIN (invited by email) |
| ADMIN | Platform operator | Seeded at deployment time (CLI/script), never self sign-up |

A user has exactly **one** role. Roles are Cognito groups and are enforced in the backend on every request.

## 4. User stories and acceptance criteria

### 4.1 Authentication (all roles)
| ID | Story | Acceptance criteria |
|---|---|---|
| AUTH-1 | As a patient I can sign up with email + password | Email must be verified with a 6-digit OTP before login; password policy enforced by Cognito |
| AUTH-2 | As any user I can sign in with email + password, or with an email OTP (passwordless) | Approved D2 (Cognito Essentials + SES). Tokens returned; wrong OTP 3x → challenge restarts. During development (SES sandbox) only verified email addresses receive codes |
| AUTH-3 | As any user I can reset my password via email OTP | Standard Cognito forgot-password flow |
| AUTH-4 | As a doctor invited by admin I set my password on first login | Temporary password expires in 7 days |
| AUTH-5 | Disabled users cannot sign in or call APIs | Admin disable → Cognito user disabled + tokens revoked (global sign-out) |

### 4.2 Patient
| ID | Story | Acceptance criteria |
|---|---|---|
| PAT-1 | Browse doctors with search, filter (specialty, city, fee range) and pagination | Cursor pagination, page size ≤ 50, prefix search on name |
| PAT-2 | View a doctor's profile and available slots for a date range | Only future, AVAILABLE slots shown; max range 30 days |
| PAT-3 | Book a slot | Slot is held for 10 minutes while paying; two patients can never book the same slot |
| PAT-4 | Pay for the booking via Razorpay (test mode) | Success → appointment REQUESTED; failure → can retry while hold is valid; hold expiry releases slot |
| PAT-5 | Cancel an appointment | Refund amount shown before confirming (server-computed). Policy D9 (confirmed appointments): ≥ 24 h before start 100 %, < 24 h 50 %, after start 0 %. Not yet accepted by the doctor (REQUESTED): 100 % (B3). Not yet paid: nothing to refund. Future slot released. Offline cancels are refunded by the time they reach the server |
| PAT-6 | View appointment list (upcoming/past, filter by status) and details | Real-time status changes visible without refresh |
| PAT-7 | Upload medical report (PDF, JPG or PNG, ≤ 5 MB) | Other types, files whose content does not match their type, or > 5 MB rejected server-side; file stored in private S3 |
| PAT-8 | Share/unshare a report with a specific appointment's doctor | Doctor loses access immediately on unshare |
| PAT-9 | View/download own reports | Download via short-lived (5 min) signed URL |
| PAT-10 | View prescriptions | Listed newest first; viewable offline on mobile |
| PAT-11 | View payment history incl. refunds | Amounts, status, Razorpay IDs |
| PAT-12 | Receive in-app + email notifications on status changes | Notification centre with unread count |

### 4.3 Doctor
| ID | Story | Acceptance criteria |
|---|---|---|
| DOC-1 | Maintain profile (specialty, qualifications, fee, bio, city) | Fee is the price used by the backend; client never sends price |
| DOC-2 | Define weekly availability and generate slots for a date range | Slot length configurable (15/20/30 min); overlapping slots rejected |
| DOC-3 | Block/unblock individual slots | Cannot block a booked slot |
| DOC-4 | Accept or reject appointment requests | Reject requires reason and triggers full refund automatically |
| DOC-4b | Cancel a confirmed appointment | Reason required; patient always refunded 100 % |
| DOC-5 | Mark appointment COMPLETED or NO_SHOW | Only after the slot start time |
| DOC-6 | View reports shared for an appointment | Access only while share exists and appointment is REQUESTED/CONFIRMED/COMPLETED |
| DOC-7 | Create/edit prescriptions for own appointments | Only for CONFIRMED/COMPLETED appointments; edits versioned; no hard delete (revoke instead) |

### 4.4 Admin
| ID | Story | Acceptance criteria |
|---|---|---|
| ADM-1 | Create doctor accounts | Sends invite email; doctor in DOCTOR group |
| ADM-2 | List/search/filter doctors and patients; view details | Paginated |
| ADM-3 | Edit user profile fields; disable/enable users | Action written to audit log |
| ADM-4 | View all appointments and payments; trigger manual refund; cancel appointments (100 % refund) | Refund recorded and audited |
| ADM-4b | View a patient's report **metadata** (size, status, dates, share count) | Never the file, its title or file name (D8) |
| ADM-5 | Dashboard with charts: bookings/day, revenue/day, status breakdown, top specialties, new patients | Date range filter |
| ADM-6 | View audit logs filtered by date, actor, entity | Paginated, read-only |
| ADM-7 | Monitor system health | CloudWatch dashboard + alarms (link from admin UI) |

### 4.5 Mobile-specific
| ID | Story | Acceptance criteria |
|---|---|---|
| MOB-1 | App opens and shows cached data with no internet | Appointments, prescriptions, reports list, notifications, profile, doctor list (last fetched) |
| MOB-2 | Actions done offline are queued | Visible "pending sync" badge per item |
| MOB-3 | Queue syncs automatically when connectivity returns | In order, with retries and idempotency (no duplicates) |
| MOB-4 | Conflicts are detected and shown | e.g. patient cancels offline but doctor already completed it → user sees "Sync issue" with server state |
| MOB-5 | Installable APK | EAS preview build (D12) |
| MOB-6 | Changes made elsewhere reach the phone | Any change to the user's appointments, payments, prescriptions, reports or notifications syncs, regardless of the appointment's date (per-user change feed) |

Mobile app roles: **Patient and Doctor** (D3). Admin is web-only; doctors can also use the web app.

Actions requiring online by design: **booking + payment** (Razorpay in a WebView, D10), downloading a report not yet cached, sign-up/sign-in, doctor schedule/slot management.

## 5. Appointment lifecycle (business rules)

Main path: **PENDING_PAYMENT → REQUESTED → CONFIRMED → COMPLETED**

```
               book (slot held 10 min)
                      │
                      ▼
            ┌──────────────────┐  hold expires (scheduler)  ─► EXPIRED   (nothing paid; late capture auto-refunded 100 %)
            │ PENDING_PAYMENT  │  patient abandons          ─► CANCELLED (nothing paid)
            └────────┬─────────┘
       payment verified
                     ▼
            ┌──────────────────┐  doctor rejects                 ─► REJECTED  (100 %)
            │    REQUESTED     │  patient cancels                ─► CANCELLED (100 %, decision B3)
            └────────┬─────────┘  admin cancels                  ─► CANCELLED (100 %)
       doctor accepts│            doctor never answers by start  ─► EXPIRED   (100 %)
                     ▼
            ┌──────────────────┐  patient cancels ─► CANCELLED (≥24 h: 100 %, <24 h: 50 %, after start: 0 %)
            │    CONFIRMED     │  doctor cancels  ─► CANCELLED (100 %)
            └────────┬─────────┘  admin cancels   ─► CANCELLED (100 %)
       after start   │
          ┌──────────┴──────────┐
          ▼                     ▼
      COMPLETED              NO_SHOW (0 %)
```

- Every transition and refund amount is decided by the backend (server time); illegal transitions return `409 INVALID_STATE_TRANSITION`.
- Every transition increments `version`, writes an audit log and change-feed entries, and emits a notification.
- Slots are released by explicit transactions and a scheduler — never by DynamoDB TTL.
- Full transition table: `DATABASE.md §6`.

## 6. Non-functional requirements

| Area | Requirement |
|---|---|
| Security | Cognito JWT on every API (except health + Razorpay webhook which is signature-verified); RBAC + ownership checks; input validation (zod); private S3 with signed URLs; no secrets in code; no PHI in logs |
| Rate limiting | API Gateway throttling (global + stricter per sensitive route); Cognito built-in auth throttling; WAF optional later (D6) |
| Performance | p95 API latency < 500 ms warm; list endpoints paginated |
| Availability | Serverless managed services; no single server to maintain |
| Observability | Structured JSON logs with requestId, CloudWatch metrics, alarms on 5xx/throttles/Lambda errors, X-Ray tracing |
| Data | Timestamps stored UTC ISO-8601; displayed in Asia/Kolkata; money stored as integer paise |
| Privacy | Reports never public; admin sees report metadata only, never file content (D8); doctor search never exposes private account data |
| Testing | Unit tests for every service function; integration tests for critical flows (booking race, payment verify, report access) |
| Accessibility | WCAG 2.1 AA target on web (labels, contrast, keyboard) |

## 7. Assumptions
1. Single country (India), single currency (INR), single time zone for display (IST).
2. One clinic/location per doctor; no multi-clinic support.
3. Consultation fee is fixed per doctor.
4. Expected scale is demo/evaluation scale (hundreds of users), but the design must not need a rewrite to scale.

## 8. Decisions and open questions
Approved decisions D1–D15: `DEVELOPMENT_PLAN.md §2`. Remaining blockers and questions B1–B9: `DEVELOPMENT_PLAN.md §3`.
