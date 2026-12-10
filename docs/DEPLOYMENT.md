# MEDICARE — Deployment Guide (AWS SAM, ap-south-1)

> Last updated: 2026-12-10 (Phase 1). **Every deploy needs explicit approval from the project owner.**
> Prerequisites: `docs/LOCAL_SETUP.md` (AWS CLI, SAM CLI, `medicare-dev` SSO profile, verified SES sender).

## 1. What the stack creates (`infra/template.yaml`)

| Resource | Name (dev) | Notes |
|---|---|---|
| Cognito user pool + app client + 3 groups | `medicare-dev`, `medicare-dev-app` | Essentials tier, email username, password + email OTP, SES sending, PostConfirmation trigger, backend-only `custom:origin` attribute (**permanent**: Cognito cannot remove custom attributes). Retained on stack delete |
| DynamoDB table | `medicare-dev` | GSI1–4, TTL `ttl`, stream, PITR. Retained on stack delete |
| S3 bucket | `medicare-dev-reports-{accountId}` | Private, SSE-S3, TLS-only. Retained on stack delete |
| REST API | `medicare-dev` (stage `dev`) | Cognito authorizer, throttle 50 rps / burst 100 |
| Lambdas | `medicare-dev-{health,users,complete-sign-up,post-confirmation}` | Node 22 arm64, 30-day logs |
| Alarms + SNS topic | `medicare-dev-*` | Optional email subscription |

Approximate idle cost for `dev`: close to zero (on-demand DynamoDB, Lambda, API Gateway and Cognito
Essentials have free tiers at this volume; PITR and CloudWatch alarms cost a few US cents/month each).

## 2. One-time preparation

1. **SES sender** (ap-south-1): verify the sender email (or domain) and every tester's email (sandbox, B1).
2. Sign in: `aws sso login --profile medicare-dev` and check `aws sts get-caller-identity --profile medicare-dev`.
3. Put your real values in `infra/samconfig.toml` **locally only** (or pass them on the command line):
   `SesFromEmail=` your verified sender, optional `AlarmEmail=`. Do not commit personal addresses.

## 3. Build and validate (no AWS changes)

```powershell
cd C:\dev\Doctor-Appointment
$env:SAM_CLI_TELEMETRY = "0"            # optional: opt out of SAM CLI telemetry
npm ci
npm run build -w @medicare/backend      # esbuild bundles → backend/dist/functions/*
cd infra
sam validate --lint
sam build
```

## 4. Deploy (approval gate — Phase 1 step 8)

```powershell
cd C:\dev\Doctor-Appointment\infra
sam deploy --config-env dev `
  --parameter-overrides "Stage=dev AllowedOrigins=http://localhost:3000 SesFromEmail=<verified sender>"
```

`confirm_changeset = true`: SAM prints the change set and waits for **y** before creating anything.
Record the stack **Outputs** (`ApiUrl`, `UserPoolId`, `UserPoolClientId`, `TableName`).

## 5. After the first deploy

1. Web: copy `frontend-web/.env.example` → `.env.local` and fill `NEXT_PUBLIC_API_URL`,
   `NEXT_PUBLIC_USER_POOL_ID`, `NEXT_PUBLIC_USER_POOL_CLIENT_ID` from the outputs. `npm run dev -w @medicare/web`.
2. First admin (email must be SES-verified while in sandbox):
   ```powershell
   $env:AWS_PROFILE = "medicare-dev"
   node backend/dist/scripts/seed-admin.mjs --email <admin email> --name "Platform Admin" `
     --user-pool-id <UserPoolId> --table medicare-dev
   ```
   Cognito emails a temporary password; the first web sign-in asks for a permanent one.
3. Postman: set `baseUrl` = `ApiUrl`, get an ID token (`postman/README.md`), run Health + Me.

## 6. Smoke checklist (step 8 verification)

| # | Check | Expected |
|---|---|---|
| 1 | `GET {ApiUrl}/health` | 200 `{ data: { status: "ok" } }` |
| 2 | Sign up on the web with a verified email → enter code | Account confirmed; `USER#{sub}/ACCOUNT` (role PATIENT) + `AUDIT#…` + `FEED#…` items exist; user in group PATIENT |
| 3 | Sign in with password, then with email code | Redirect to `/patient` |
| 4 | Account page: edit phone, save | 200, version +1, audit item `ACCOUNT_UPDATED` with `fields: ["phone"]` and no phone value |
| 5 | Same save from a stale tab | 409 → "changed elsewhere" message |
| 6 | `GET /me` without token | 401 `UNAUTHENTICATED` (gateway response) |
| 7 | Disable the account item (`status = DISABLED` in the console) → `GET /me` with the still-valid token | 403 `ACCOUNT_DISABLED` |
| 8 | Seed admin → first sign-in → `/admin` | New-password step, then admin dashboard |
| 9 | **R2:** with the users Lambda role, try `UpdateItem`/`DeleteItem` on an `AUDIT#…` item (IAM policy simulator or a test invoke) | `AccessDenied` |
| 10 | Postman **Me** folder | All tests pass |
| 11 | **Interrupted sign-up:** sign up a test user, then in the console delete its `ACCOUNT` item and remove it from group `PATIENT`. Sign in on the web | The account is recreated, the user is back in `PATIENT`, and lands on `/patient` without signing in again (proves that refreshed tokens contain the new role) |
| 12 | With the web client's access token, call Cognito `UpdateUserAttributes` for `custom:origin` | `NotAuthorizedException` |
| 13 | Enter a confirmation code a second time for a confirmed user | Cognito refuses; no second trigger run in the logs |

## 7. Users stuck without a role

An alarm on `medicare-{stage}-post-confirmation-errors` means sign-ups were interrupted. Most users repair
themselves at their next sign-in. A user who still sees "could not be completed" was refused on purpose; the
`complete-sign-up` log gives the `reason`:

| Reason | What to do |
|---|---|
| `ORIGIN_NOT_SELF_SIGN_UP` | Invited admin: re-run the seed script. Otherwise check in Cognito and CloudWatch that the person registered themselves (no invitation was sent). Only then run the command below and ask them to sign in again |
| `UNEXPECTED_ROLE`, `NOT_A_PATIENT` | Role and account disagree, or the account was deleted. Find out why before changing anything |
| `USER_NOT_ELIGIBLE`, `USER_NOT_FOUND` | The Cognito user is disabled, unconfirmed, unverified or deleted |

```powershell
aws cognito-idp admin-update-user-attributes --profile medicare-dev --region ap-south-1 `
  --user-pool-id <UserPoolId> --username <username> `
  --user-attributes Name=custom:origin,Value=SELF_SIGN_UP
```

## 8. Rollback and teardown

- Code rollback: check out the previous commit, rebuild, `sam deploy` again.
- `sam delete --stack-name medicare-dev --profile medicare-dev` removes the stack, but the **user pool,
  table and bucket are retained** (DeletionPolicy `Retain`) so data is never lost by accident. Delete those
  manually in the console if a full teardown is intended (demo: deletion protection must be turned off first).
