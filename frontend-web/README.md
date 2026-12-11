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
