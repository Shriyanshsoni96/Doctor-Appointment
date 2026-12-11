# @careloop/web

Next.js 16 (App Router, TypeScript, Tailwind CSS 4) web app for Patients, Doctors and Admins.
Part of the npm workspace at the repository root — install from the root, not from this folder.

```bash
# from the repository root
npm install
npm run dev -w @careloop/web          # http://localhost:3000
npm run test -w @careloop/web         # Vitest + React Testing Library
npm run typecheck -w @careloop/web    # next typegen && tsc
npm run lint -w @careloop/web
npx playwright install chromium       # once, for E2E
npm run test:e2e -w @careloop/web     # Playwright against a production build
```

Configuration: copy `.env.example` to `.env.local` (public values only).

## Demo mode

Runs every Patient, Doctor and Admin screen on sample data, without AWS. Put `NEXT_PUBLIC_DEMO_MODE=true` in
`.env.local`, then:

```bash
npm run build -w @careloop/web && npm run start -w @careloop/web   # http://localhost:3000
npm run test:e2e:demo -w @careloop/web                             # Playwright walkthrough of the demo
```

| Role    | Email                   | Password       |
| ------- | ----------------------- | -------------- |
| Patient | `patient@careloop.demo` | `CareLoop@123` |
| Doctor  | `doctor@careloop.demo`  | `CareLoop@123` |
| Admin   | `admin@careloop.demo`   | `CareLoop@123` |

Any "emailed" code is `123456`. Doctors are registered by the admin (Users → Add a doctor) and
sign in with the same password.

- `src/demo` is an in-browser stand-in for the API in `docs/API_SPEC.md`. The screens use the normal `ApiClient`, so
  they need no change when the real endpoints exist.
- The logins open only sample data in the visitor's own browser; no Cognito user has them. **Never set the flag on a
  deployment with real users.**
- The session is per tab: sign in as the patient in one tab and the doctor in another, and changes appear in both.
- Payments use a labelled test checkout. Razorpay itself arrives with Phase 4.
- Sample data is recreated after 7 days, or with "Reset demo data" in the top bar.
