# @careloop/mobile

Expo SDK 58 (React Native 0.88, expo-router, TypeScript) app for **Patients and Doctors** (Admin is web-only).

## Why this folder is not an npm workspace

It has its own `package.json` and `package-lock.json`, so React Native's React version (19.3.0, pinned by
Expo SDK 58) never conflicts with the web app's React (19.3.1). It consumes `@careloop/shared` through
`"file:../packages/shared"`; `metro.config.js` watches that folder and resolves its dependencies (zod)
from this app's `node_modules`.

## Setup

```bash
# 1. From the repository root (builds packages/shared/dist, which mobile imports)
npm install

# 2. Then in this folder
cd frontend-mobile
npm install
npx expo start            # scan the QR code with Expo Go, or press "a" for an Android emulator
```

Add dependencies **only** with `npx expo install <pkg>` so versions match the Expo SDK.

## Scripts

| Command                              | Purpose                                                        |
| ------------------------------------ | -------------------------------------------------------------- |
| `npm start`                          | Expo dev server                                                |
| `npm run android`                    | Start and open on Android emulator/device                      |
| `npm test` / `npm run test:coverage` | Jest Expo + React Native Testing Library                       |
| `npm run typecheck`                  | `tsc --noEmit`                                                 |
| `npm run lint`                       | ESLint (`eslint-config-expo`)                                  |
| `npm run export:android`             | Bundle check without a device (output in `dist/`, git-ignored) |

APK builds (`npx eas-cli build -p android --profile preview`) are set up in Phase 9.

## Rules

- `src/app/` contains **routes only** (expo-router turns every file there into a screen). Put tests in
  `src/__tests__/` or next to components, never inside `src/app/`.
- Configuration uses `EXPO_PUBLIC_*` variables (see `.env.example`) — public values only, never secrets.
