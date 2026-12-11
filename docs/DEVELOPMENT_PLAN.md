# CareLoop — Development Plan

> Status (2026-12-11): Phase 0 and Phase 1 steps 1–7 are complete; the first deploy (step 8) awaits approval. The project was renamed from MEDICARE to **CareLoop** and moved to ap-southeast-2 on 2026-12-11 (D1, D17). Section 1 is the original audit, kept as a record.

## 1. Project audit (as of 2026-12-06)

### 1.1 What exists
| Item | Finding |
|---|---|
| Git | Repository on `main`, **no commits**, no remote |
| `backend/`, `frontend-web/`, `frontend-mobile/`, `infra/`, `postman/`, `tests/`, `.agents/` | Empty folders |
| `docs/` | Contains only the five proposal documents written for this project |
| `README.md`, root `Architecture.md` | 0 bytes |
| `instructions.md` | Agent instructions written for this project |
| `package.json`, lockfiles, `tsconfig`, `.gitignore`, `.env*`, SAM template | **None** |
| UI, routes, components, backend code, tests | **None** — no existing UI to preserve |

### 1.2 Local tooling
| Tool | Status | Needed for |
|---|---|---|
| Node.js v22.23.2, npm 10.9.8 | ✅ | Everything (Lambda runtime `nodejs22.x`) |
| Git 2.53 | ✅ | Version control |
| AWS CLI v2 | ❌ | Deploy, seed scripts |
| AWS SAM CLI | ❌ | Build/deploy |
| Docker Desktop | ❌ (optional) | DynamoDB Local integration tests |
| EAS CLI | ❌ (run via `npx eas-cli`) | APK build |
| Java / Android SDK | ❌ (not needed with EAS) | — |

### 1.3 Root `Architecture.md` reference check (D15)
Searched the whole workspace: the root `Architecture.md` is **not referenced by any file**; only this plan mentions it. `instructions.md` points to `docs/ARCHITECTURE.md`. → It will be deleted as the **first step of Phase 0** (empty file, nothing lost). `docs/ARCHITECTURE.md` is canonical.

## 2. Approved decisions

| # | Decision | Approved outcome | Verification notes |
|---|---|---|---|
| D1 | Region | **ap-southeast-2 (Sydney)** — changed 2026-12-11 from ap-south-1 (Mumbai) | The AWS organization's service control policy explicitly denies ap-south-1 for this account. Consequence: patient data is stored in Australia; check this against any data-residency requirement before using real patient data |
| D2 | Login | **Password + passwordless email OTP** | ✅ Verified: passwordless EMAIL_OTP needs Cognito **Essentials** plan (Lite → `FeatureUnavailableInTierException`) **and** SES email configuration; app client needs `ALLOW_USER_AUTH`. Essentials free tier: 10,000 MAU for direct sign-in. |
| D3 | Mobile roles | **Patient + Doctor** on mobile; Admin web-only; Doctors also have full web access | — |
| D4 | Real-time | **API Gateway WebSocket** + 60 s polling fallback | Token sent via `Sec-WebSocket-Protocol` |
| D5 | Email | **Amazon SES**, sandbox in development | ⚠ Sandbox: email (incl. Cognito OTP codes) only to verified addresses → blocker B1 |
| D6 | Rate limiting | **API Gateway throttling**; WAF optional later | Per-user limits via business guards |
| D7 | Encryption | **AWS-managed defaults**; S3 private with **SSE-S3** | — |
| D8 | Admin & medical records | **Metadata only; never report files or prescription contents** | Report title/file name also hidden (may contain medical info); prescription metadata = ids, status, dates (B5) |
| D9 | Refund policy | Patient: ≥ 24 h **100 %**, < 24 h **50 %**, after start **0 %**; Doctor cancel/reject **100 %**; server-side only | Admin & system cancellations 100 %; patient cancel of REQUESTED 100 % (B3); before payment: no refund. Implemented in `backend/src/domain/refund-policy.ts` |
| D10 | Razorpay mobile | **WebView with checkout.js** | ✅ Verified: Razorpay's FAQ states the RN plugin does not work in Expo (no native code) and recommends a web view. Signature + webhook verification on backend. |
| D11 | Web hosting | **AWS Amplify Hosting** | — |
| D12 | APK | **EAS preview build** | Needs Expo account |
| D13 | Packages | **Revised list in §5** | Awaiting final approval |
| D14 | CI | **GitHub Actions**: lint, typecheck, tests; no auto-deploy | Needs GitHub remote |
| D15 | Docs | `docs/` design docs, root `instructions.md`; delete empty root `Architecture.md` after reference check | Reference check done (§1.3) |
| D16 | Report file types | **PDF, JPG and PNG, max 5 MB** (2026-12-10; previously PDF only) | Shared rules incl. file signatures in `packages/shared/src/schemas/report.ts`; upload itself is Phase 5 |
| D17 | Existing AWS resources | `dev` reuses the DynamoDB table `care-loop`; the bucket `care-loop1` and the table `medicare-dev` are kept but not used (2026-12-11) | Reasons: DEPLOYMENT.md §2 |

Sources for D2/D5/D10 verification: AWS Cognito developer guide (feature plans; user-pool email settings), AWS Cognito pricing page, Razorpay React Native integration docs + troubleshooting FAQ.

## 3. Remaining blockers and open questions

| # | Item | Needed before | Recommendation |
|---|---|---|---|
| B1 | **SES sandbox** — Cognito sign-up/OTP emails reach only SES-verified addresses | Phase 1 testing; public demo | Verify each test email in SES for development; request SES production access ~1 week before the evaluation (AWS reviews the request, usually within a day) |
| B2 | **Accounts & credentials**: AWS account + CLI profile name; Razorpay test account; SES sender email/domain; Expo account | Phase 1 (AWS, SES), Phase 4 (Razorpay), Phase 9 (Expo) | You enter secrets yourself (Secrets Manager / local env) — never in chat or Git |
| B3 | ~~Patient cancelling a REQUESTED appointment~~ | — | ✅ **Resolved:** always **100 %** (the doctor never accepted). Encoded and tested in `refund-policy.ts` |
| B4 | ~~Booking lead time~~ | — | ✅ **Resolved:** `BOOKING_LEAD_MINUTES = 60` (approved) |
| B5 | ~~Admin access to prescription content~~ | — | ✅ **Resolved:** admin sees prescription **metadata only** (approved) |
| B6 | ~~System tools~~ | — | ✅ **Resolved:** AWS CLI 2.43.3 and SAM CLI 1.174.1 installed; Docker skipped (booking-race test runs against the `dev` table) |
| B7 | **Repo inside OneDrive** — `node_modules` syncing is slow and can corrupt installs | Phase 1 | Copied to `C:\dev\Doctor-Appointment` and fully verified (`LOCAL_SETUP.md §1`); retire the OneDrive copy after approval |
| B8 | ~~GitHub remote~~ | — | ✅ **Resolved:** `origin` is configured |
| B9 | Specialty & city seed lists; UI direction (colours/logo) | Phase 2 / Phase 1 UI | Defaults proposed if none given |

### Technical risks to verify early
| # | Risk | Verify in | Fallback |
|---|---|---|---|
| R1 | Presigned **PUT** must sign `Content-Length` so S3 enforces the declared ≤ 5 MB size | Phase 5 (test with oversize body) | Finalizer already rejects > 5 MB; switch to presigned POST (`content-length-range`) |
| R2 | IAM `Deny` with `dynamodb:LeadingKeys` on `AUDIT#*` inside `TransactWriteItems` | Phase 1 deploy (DEPLOYMENT.md §7 #9) | Policy is in the template. `PutItem` overwrite cannot be IAM-denied (puts are needed) → guarded by `attribute_not_exists` + PITR; separate audit-writer role if stricter integrity is required |
| R3 | SES sandbox limits (verified recipients, low send quota) | Phase 1 | B1 |
| R4 | ~~Different React versions required by Next.js and Expo in one npm workspace~~ | — | ✅ **Resolved in Phase 0:** confirmed (web React 19.3.1, Expo SDK 58 React 19.3.0). Mobile is a standalone project consuming `packages/shared` via `file:`; Metro resolves shared's deps from mobile `node_modules`; Android bundle export verified |
| R5 | UPI / bank redirects inside Android WebView (`upi://`, `intent://` links) | Phase 9 | Intercept with `onShouldStartLoadWithRequest` → `Linking.openURL`; test with card/netbanking in test mode |

## 4. Phased roadmap

Each phase is a vertical slice (backend + tests + UI) ending in a demo. Each phase is reviewed before the next begins; nothing is deployed without approval.

### Phase 0 — Foundation (no AWS)
Scope follows the approved 14-step Phase 0 instruction list:
1. Delete empty root `Architecture.md` (approved; reference check done).
2. `.gitignore`, `.editorconfig`, `.gitattributes`, `.nvmrc` (22).
3. Root `package.json` with npm workspaces (`packages/shared`, `backend`, `frontend-web`), base `tsconfig`, ESLint + Prettier, Vitest + coverage.
4. **`frontend-mobile` is a standalone Expo project** (own `package.json` + lockfile, not a workspace) — resolves risk R4 so mobile and web dependency trees stay independent. It consumes `@careloop/shared` through a `file:` dependency.
5. `packages/shared`: enums, error codes, zod schemas, API client skeleton.
6. `backend` structure: handler wrapper, error handling, zod validation, auth context + role authorization, idempotency-key parsing, clock, ULID, signed cursor, config loader.
7. Next.js and Expo scaffolds (placeholder screens only) with their test frameworks.
8. Postman collection skeleton, `.env.example` files, README, GitHub Actions (lint, typecheck, test).
- **Moved to the start of Phase 3:** `appointmentStateMachine` (it belongs to the appointment system, which Phase 0 must not implement). `refundPolicy` was implemented after Phase 0 approval to encode decision B3 (pure function + boundary tests).
- **Done when:** `npm run lint`, `npm run typecheck`, `npm test` pass at the root and in `frontend-mobile`.

### Phase 1 — Infra + auth + account
- SAM: Cognito (Essentials, SES email, groups, PostConfirmation), DynamoDB (+ GSI1–4, streams, PITR), S3 (locked down), REST API + authorizer + throttles, `users` Lambda, alarms skeleton, IAM incl. audit deny (R2).
- Endpoints: `/health`, `GET/PATCH /me`. Admin seed script.
- Web: Next.js scaffold, auth screens (sign-up, code confirm, password and email-OTP sign-in, forgot password), role layouts, account page. React Testing Library + first Playwright test.
- **Approval gate:** first `sam deploy` to `dev`.
- **Status (2026-12-06):** steps 1–7 done and committed; **step 8 (first deploy) awaits approval.** Delivered: data layer (keys, account repository, audit + feed in every transaction), `users` Lambda (`GET/PATCH /me`) with router + CORS preflight, PostConfirmation trigger, `seed-admin` script, SAM template (`sam validate --lint` + `sam build` pass offline), esbuild bundling, web auth screens + role layouts + account page + CSP, Postman Me folder, `docs/DEPLOYMENT.md`.
- **Added 2026-12-10:** `POST /me/complete-sign-up` finishes interrupted sign-ups (ARCHITECTURE §4). Phase 2 must create doctors through `createOrGetUser()`, which marks them `ADMIN_INVITE`.
- **Carried into Phase 2:** when a DOCTOR changes their name via `PATCH /me`, the same transaction must update `DOCTOR#/PUBLIC` (DATABASE §3.1); `GET /me` adds `doctorProfile`.

- **Web screens built ahead (2026-12-11):** the web UI of Phases 2–8 exists and follows `API_SPEC.md`, running on an in-browser demo API (`frontend-web/src/demo`, `NEXT_PUBLIC_DEMO_MODE=true`). The backend of those phases is still to do; Razorpay checkout and the WebSocket are not connected. Response types are in `packages/shared/src/contracts.ts`.

### Phase 2 — Doctors & availability
- Admin creates doctor (ACCOUNT + PUBLIC); doctor edits public profile, schedule, generates/blocks slots; patient searches/filters/paginates doctors and views slots.
- Tests: private fields never appear in doctor DTOs; slot generation (IST → UTC, overlaps, lead time); cursor tamper test.

### Phase 3 — Appointments
- Booking transaction with takeover, all transitions, `allowedActions`, cancellation quote, GSI4 schedulers (holds, unanswered), audit + feed writes, idempotency store.
- Tests: **concurrent booking race** (exactly one winner), every legal/illegal transition, ownership 404s, idempotency (in-progress, replay, key reuse), hold expiry never via TTL.

### Phase 4 — Payments & refunds
- Orders, web checkout, verify (HMAC + Razorpay fetch cross-check), failure, webhook (raw-body HMAC, event de-dup), refund worker, admin manual refund, history.
- Tests: valid/invalid/tampered signatures, webhook replay, late capture → auto refund, over-refund guard, amount never from client.

### Phase 5 — Medical reports
- Presigned PUT (verify R1), finalizer, list/download/delete, share/unshare, abandoned-upload cleanup, admin metadata view.
- Tests: size/type enforcement, disguised-file rejection (content does not match the declared PDF/JPG/PNG type), cross-patient access impossible, doctor access matrix by status, admin never gets URL, download audit.

### Phase 6 — Prescriptions
- Create/edit/revoke, patient/doctor views, versioning.

### Phase 7 — Notifications & real-time
- Stream processor (NOTIF + feed, SES, WebSocket push, stats), DLQ, web notification centre, live status updates, polling fallback.

### Phase 8 — Admin dashboard & audit
- Analytics endpoints, Recharts dashboard, audit log viewer, disable/enable users.

### Phase 9 — Mobile app (Patient + Doctor)
- Expo scaffold, auth, screens via `@careloop/shared`; SQLite cache, outbox, `/sync` change feed, conflict UI; Razorpay WebView (R5); EAS preview APK.
- Tests: Jest Expo + React Native Testing Library; sync engine (FIFO, retry, idempotency, conflict policies).

### Phase 10 — Hardening & delivery
- Throttle tuning, CSP/security headers, `npm audit`, CloudWatch dashboard/alarms, X-Ray; Postman collection + Newman; Playwright E2E suite; README, deployment guide, demo script, evaluation notes.

## 5. Package list — revision 2 (approved)

Versions: latest compatible at install time, pinned in lockfiles. **All Expo/React Native packages are installed with `npx expo install`** so versions match the Expo SDK.

### 5.0 Installed in Phase 0 (compatibility-checked 2026-12-06)
| Where | Installed | Compatibility decisions |
|---|---|---|
| Root (dev) | typescript ~6.0.3, eslint ^9.39.5, @eslint/js, typescript-eslint ^8.74, eslint-config-prettier, globals, prettier ^3.10, vitest ^5.1.2, @vitest/coverage-v8, vite ^8.4, @types/node ^22 | TypeScript 7 and ESLint 10 are latest but **not supported** by typescript-eslint (`<6.1`) / eslint-config-next plugins (ESLint ≤ 9); Vitest 5 needs `vite` installed explicitly; Node ≥ 22.22.2 (jsdom 31) |
| `packages/shared` | zod ^4.6.7 | — |
| `backend` | zod, ulid ^3.0.2, @aws-lambda-powertools/logger ^2.37; dev @types/aws-lambda | AWS SDK clients, other Powertools utilities, aws-jwt-verify, razorpay: installed in the phase that first uses them |
| `frontend-web` | next 16.5.0, react/react-dom 19.3.1, tailwindcss 4.3.3, eslint-config-next; dev vitest, @vitejs/plugin-react ^6.3, jsdom ^31, @testing-library/react ^16.3 (+ dom, jest-dom, user-event), @playwright/test ^1.65 | Amplify, TanStack Query, react-hook-form, recharts: added with the screens that use them (Phase 1+) |
| Phase 1 — `backend` | @aws-sdk/client-dynamodb, @aws-sdk/lib-dynamodb, @aws-sdk/client-cognito-identity-provider ^3.1185; dev aws-sdk-client-mock ^4.1, esbuild ^0.28 | SAM's esbuild builder cannot resolve the `@careloop/shared` workspace package, so `backend/scripts/bundle.mjs` bundles each Lambda and the template points `CodeUri` at the output |
| Phase 1 — `frontend-web` | aws-amplify ^6.22, @tanstack/react-query ^5.108, react-hook-form ^7.93, @hookform/resolvers ^7.0 (zod declared explicitly) | Peer ranges checked against React 19.3 and zod 4; `npm audit`: 0 vulnerabilities |
| System tools (B6) | AWS CLI 2.43.3, AWS SAM CLI 1.174.1 via winget (installer hashes verified) | Docker skipped (8 GB RAM, no WSL 2) |
| `frontend-mobile` | expo ~58.1 (RN 0.88.1, React 19.3.0), expo-router, react-native-screens, safe-area-context, expo-linking, expo-constants, react-dom 19.3.0, zod; dev jest-expo, jest ~30.5, @testing-library/react-native ^14.1 + test-renderer, eslint-config-expo, eslint 9 | `react-dom` must be pinned by `npx expo install` (npm otherwise picks 19.3.1 → peer conflict with RN's React 19.3.0). Remaining mobile packages added in Phase 9 |

### Root (dev tooling)
| Package | Purpose |
|---|---|
| `typescript` | Language |
| `eslint`, `typescript-eslint`, `eslint-config-prettier` | Linting |
| `prettier` | Formatting |
| `vitest`, `@vitest/coverage-v8` | Unit tests (backend, shared, web units) |

### `packages/shared`
| Package | Purpose |
|---|---|
| `zod` | Schemas shared by backend (authoritative) and clients (form hints) |

### `backend`
| Package | Purpose |
|---|---|
| `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb` | Table access |
| `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` | **Presigned PUT** (upload) and GET (download) |
| `@aws-sdk/client-cognito-identity-provider` | Admin create/disable user, groups, global sign-out |
| `@aws-sdk/client-sesv2` | Notification emails |
| `@aws-sdk/client-apigatewaymanagementapi` | WebSocket push |
| `@aws-sdk/client-secrets-manager` | Razorpay secrets, cursor HMAC key |
| `@aws-lambda-powertools/logger`, `/metrics`, `/tracer`, `/parameters` | Logs (with redaction), metrics, X-Ray, cached secrets |
| `aws-jwt-verify` | WebSocket `$connect` JWT verification |
| `razorpay` | Orders, payment fetch, refunds (signatures verified with Node `crypto`) |
| `ulid` | Entity IDs |
| dev: `@types/aws-lambda`, `@types/node`, `aws-sdk-client-mock`, `esbuild` | Types, AWS mocks, bundling |

Removed from rev 1: `@aws-sdk/s3-presigned-post` (presigned PUT chosen).

### `frontend-web`
| Package | Purpose |
|---|---|
| `next`, `react`, `react-dom` | App Router |
| `aws-amplify` | Cognito auth (Auth category only) |
| `@tanstack/react-query` | Server-state caching |
| `react-hook-form`, `@hookform/resolvers` | Forms with shared zod schemas |
| `recharts` | Admin charts |
| `tailwindcss`, `@tailwindcss/postcss` | Styling |
| dev: `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`, `@vitejs/plugin-react` | Component tests (Vitest + React Testing Library) |
| dev: `@playwright/test` | End-to-end tests |

### `frontend-mobile` (via `npx create-expo-app` + `npx expo install`)
| Package | Purpose |
|---|---|
| `expo`, `expo-router`, `react`, `react-native` (+ router peer deps from the template) | App shell |
| `expo-sqlite` | Offline cache + outbox |
| `expo-secure-store` | Token storage |
| `expo-document-picker`, `expo-file-system` | Pick PDF/JPG/PNG, queue file, upload/download |
| `expo-crypto` | UUIDs for idempotency keys / outbox ids |
| `@react-native-community/netinfo` | Connectivity detection |
| `react-native-webview` | Razorpay checkout (D10) |
| `aws-amplify`, `@aws-amplify/react-native`, `@react-native-async-storage/async-storage`, `react-native-get-random-values` | Cognito auth (Amplify RN requirements) |
| `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers` | Data + forms |
| dev: `jest`, `jest-expo`, `@testing-library/react-native`, `@types/jest` | Mobile tests |
| EAS CLI via `npx eas-cli` (no global install) | APK builds |

### System tools (separate approval — B6)
AWS CLI v2, AWS SAM CLI, Docker Desktop (optional).

## 6. Testing strategy
| Level | Tool | Scope |
|---|---|---|
| Backend unit | Vitest | State machine, refund policy, slot generation, signature verification, authorization, DTO allow-lists, cursor signing |
| Backend repository | Vitest + `aws-sdk-client-mock` | Key construction, conditional expressions, transaction composition |
| Backend integration | Vitest + DynamoDB Local (if Docker) or `dev` table | Booking race, payment transaction, idempotency, share authorization |
| Web components | Vitest + React Testing Library | Forms, role guards, status rendering from `allowedActions` |
| Web E2E | Playwright | Sign-in, booking + test payment, report upload, doctor accept, admin dashboard |
| Mobile | Jest Expo + React Native Testing Library | Screens, sync engine, outbox, conflict UI |
| API | Postman / Newman against `dev` | Every endpoint: happy path, RBAC negative, validation negative |

Coverage target: ≥ 80 % lines on `backend/src/domain`; 100 % of state-machine transitions and refund boundaries.

## 7. What we implement first
✅ **Phase 0 approved** (2026-12-06). B3–B6 resolved.
🔄 **Phase 1:** steps 1–7 complete; **step 8 (first `sam deploy` to `dev`) waits for explicit approval** and needs B1 (SES sender + tester emails verified) and B2 (`careloop-dev` AWS profile). Procedure: `docs/DEPLOYMENT.md`.
