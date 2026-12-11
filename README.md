# CareLoop — Doctor Appointment & Medical Report Management

Healthcare SaaS with a **Next.js web app** and an **Expo mobile app** sharing one AWS serverless backend
(Cognito, API Gateway, Lambda, DynamoDB single-table, private S3, CloudWatch; deployed with AWS SAM in `ap-southeast-2`).

> **Status: Phase 1 steps 1–7 complete** (auth, account, infrastructure as code). Not deployed yet — the first deploy needs approval (`docs/DEPLOYMENT.md`).

> The web app has all Patient, Doctor and Admin screens. Beyond auth and account, their endpoints are not built yet, so
> they run in **demo mode** on sample data: see `frontend-web/README.md`.

## Repository layout

```
packages/shared/   @careloop/shared  — types, enums, error codes, zod schemas, API client (no business rules)
backend/           @careloop/backend — Lambda handlers, middleware, domain, repositories (Node.js 22)
frontend-web/      @careloop/web     — Next.js 16 App Router (Patient, Doctor, Admin)
frontend-mobile/   @careloop/mobile  — Expo SDK 58 + expo-router (Patient, Doctor) — standalone project
infra/             AWS SAM template + samconfig (deploy guide: docs/DEPLOYMENT.md)
postman/           API collection + environment
docs/              PRD, ARCHITECTURE (canonical), DATABASE, API_SPEC, DEVELOPMENT_PLAN, LOCAL_SETUP, DEPLOYMENT
instructions.md    Rules for AI coding agents
```

`packages/shared`, `backend` and `frontend-web` are **npm workspaces** (one root lockfile).
`frontend-mobile` has **its own lockfile** so Expo's pinned React version never conflicts with the web app.

## Prerequisites

- Node.js **22.22.2+** (see `.nvmrc`) and npm 10+
- For the mobile app: the **Expo Go** app on an Android phone, or an Android emulator
- Later phases: AWS CLI v2, AWS SAM CLI, an Expo account (EAS builds) — see `docs/LOCAL_SETUP.md`
- Keep the repo **outside OneDrive** (e.g. `C:\dev\Doctor-Appointment`)

## Getting started

```bash
# 1. Install the workspaces (this also builds packages/shared/dist)
npm install

# 2. Web app → http://localhost:3000
npm run dev -w @careloop/web

# 3. Mobile app (separate project)
cd frontend-mobile
npm install
npx expo start          # scan the QR code with Expo Go, or press "a" for an Android emulator
```

After editing `packages/shared`, rebuild it with `npm run build:shared` (or `npm run dev -w @careloop/shared`
to watch) so the web and mobile apps pick up the change.

## Quality checks (same as CI)

```bash
npm run format:check
npm run lint             # shared + backend (root config) and web (eslint-config-next)
npm run typecheck
npm run test:coverage    # Vitest: shared, backend, web — with coverage thresholds
npx playwright install chromium && npm run test:e2e -w @careloop/web

cd frontend-mobile && npm run lint && npm run typecheck && npm run test:coverage
```

## Configuration and secrets

Each app has a `.env.example` with **placeholder, public-only** values. Real secrets (Razorpay keys, cursor
signing key) live in AWS Secrets Manager and are never committed. `.env*` files are git-ignored.
