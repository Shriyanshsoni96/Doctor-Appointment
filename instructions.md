# Instructions for AI Coding Agents — CareLoop

Read this file completely before changing anything in this repository.

## 1. Source of truth
| Topic | Document |
|---|---|
| What we build and why | `docs/PRD.md` |
| How the system fits together | `docs/ARCHITECTURE.md` |
| DynamoDB keys and access patterns | `docs/DATABASE.md` |
| Endpoint contracts | `docs/API_SPEC.md` |
| Current phase, approved decisions, open blockers | `docs/DEVELOPMENT_PLAN.md` |

`docs/ARCHITECTURE.md` is the canonical architecture document.

If code and docs disagree, **stop and ask** — do not silently pick one. If you change a contract, update the doc in the same change.

## 2. Hard rules
1. **Inspect before editing.** Read the files you touch and their callers. Don't assume something exists because a folder exists.
2. **Small, verifiable changes.** One concern per change. Each change must build, typecheck and pass tests.
3. **No package installs, no AWS deploys, no resource creation** without explicit human approval in the conversation.
4. **Never overwrite or delete existing work** without stating what and why first.
5. **Business logic lives only in `backend/src/domain`.** Web and mobile call the API; they never re-implement pricing, state transitions, refund rules or authorization. Use `allowedActions` from the API to decide which buttons to show.
6. **Shared code** (`packages/shared`) contains only types, zod schemas, enums, error codes and the typed API client.
7. **Secrets:** never commit or log secrets, tokens, or `.env` files. Config comes from environment variables / SAM parameters; secrets from Secrets Manager. Add new variables to `.env.example` with a dummy value.
8. **Medical data:** reports are never public. No PHI (diagnoses, report titles, medicines, reasons) in logs, emails, error messages, S3 keys, or analytics. Log IDs, not content.
9. **Every new endpoint needs:** zod validation, role check, ownership check, consistent error codes, audit log for mutations, and tests (happy path + forbidden + validation failure).
10. **DynamoDB:** only repositories build keys. No `Scan` in request paths. Use conditional writes / transactions as specified in `docs/DATABASE.md §6`. New access patterns must be added to `DATABASE.md` first.
11. **Money** is integer paise; the client never sends a price. **Time** is stored in UTC ISO-8601.
12. Do not disable lint rules, type checks, or tests to make a build pass.
13. **IDs are not security.** ULIDs are identifiers only. Every access is authorized by an ownership/role check against stored data; records the caller may not see return 404.
14. **Responses go through DTO mappers** (`backend/src/dto`) that allow-list fields. Never return raw DynamoDB items. Private account fields (`USER#/ACCOUNT`) must never appear in doctor search or public profile responses.
15. **Every business transaction includes its audit item and change-feed items** (`DATABASE.md §9, §11`). Audit items are append-only and contain no medical text.
16. **DynamoDB TTL is housekeeping only.** Never use it to release slots, expire holds or change any business state; use the GSI4 scheduler jobs and conditional transactions.
17. **Appointment transitions and refunds** come only from `appointmentStateMachine` and `refundPolicy` (server time at processing). Clients use `allowedActions` and `cancellation-quote`.
18. **Medical reports:** load reports only from the owner's partition (`USER#{caller}` or `USER#{appointment.patientId}`), never from client-supplied patient IDs. Presigned URLs expire in 300 s. Admins never receive a report URL, title or file name.
19. **Razorpay:** verify checkout signatures and webhooks with timing-safe HMAC on the backend (webhook over the raw body); cross-check amount/order with Razorpay; refunds use `receipt = refundId`.
20. **Mutating POSTs marked 🔁** must go through the idempotency middleware.

## 3. Repository layout
```
backend/            Lambda code: handlers → middleware → domain → repositories
packages/shared/    @careloop/shared (types, schemas, API client)
frontend-web/       Next.js App Router (TypeScript)
frontend-mobile/    Expo + expo-router (TypeScript), offline-first
infra/              AWS SAM template + scripts
tests/              cross-package/API tests
postman/            Postman collection + environments
docs/               design documents
```

## 4. Coding conventions
- TypeScript `strict: true`; no `any` (use `unknown` + narrowing).
- File names `kebab-case.ts`; React components `PascalCase.tsx`.
- Named exports; no default exports except where frameworks require (Next.js pages/layouts, Expo routes).
- Errors: throw `AppError(code, message, details?)` from domain; the handler wrapper maps it to HTTP.
- IDs: `ulid()`; timestamps: `new Date().toISOString()` via the `clock` helper (mockable in tests).
- Every mutable entity has `version`; updates use `expectedVersion`.
- Mutating POST endpoints marked 🔁 in the API spec require `Idempotency-Key`.
- Tests sit next to code as `*.test.ts` (unit) or in `backend/tests/` (integration).
- Test tools: Vitest (backend, shared, web units), React Testing Library (web components), Playwright (web E2E), Jest Expo + React Native Testing Library (mobile).
- Mobile dependencies are added only with `npx expo install` so versions match the Expo SDK.
- `frontend-mobile/src/app/` holds expo-router routes only — never put tests or helpers there.
- New Lambda: add its entry to `FUNCTIONS` in `backend/scripts/bundle.mjs` and point its `CodeUri` at `../backend/dist/functions/<name>` in `infra/template.yaml`. Every route uses `createRouter` + `createHandler` (role list + account check).
- Version pins: TypeScript `~6.0` and ESLint `9` (typescript-eslint / eslint-config-next do not support TS 7 or ESLint 10 yet). Do not upgrade without re-checking peer ranges.

## 5. Commands (available after Phase 0)
```
npm install                 # only after approval of new deps
npm run lint
npm run typecheck
npm test                    # shared, backend, web
npm run test -w @careloop/backend
npm run dev -w @careloop/web
cd frontend-mobile && npm install && npx expo start   # standalone Expo project
npm run build -w @careloop/backend          # esbuild bundles → backend/dist/functions/*
cd infra && sam validate --lint && sam build
sam deploy --config-env dev                 # only with explicit approval (docs/DEPLOYMENT.md)
```

## 6. Definition of done (per change)
- [ ] Lint, typecheck and tests pass locally.
- [ ] New/changed behaviour has tests, including authorization negatives.
- [ ] Docs updated if a contract, key design, or decision changed.
- [ ] No secrets, PHI or debug logs added.
- [ ] Summary written for the human: what changed, why, how to verify, anything needing approval.

## 7. When unsure
Ask. A wrong architectural guess costs more than a question. Explain decisions in plain language — the team must be able to defend this design in a technical evaluation.
