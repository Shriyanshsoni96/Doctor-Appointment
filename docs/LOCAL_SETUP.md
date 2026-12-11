# CareLoop — Local Machine Setup (Windows)

> Last updated: 2026-12-11. Covers the repo location, GitHub, and the AWS tools needed from Phase 1.
> Nothing here creates AWS resources. Every install below needs the project owner's approval first.

## 1. Repository location

The repo lives at **`C:\dev\Doctor-Appointment`** — outside OneDrive. OneDrive syncing
`node_modules` (≈1,800 packages) is slow and can lock or corrupt files during `npm install`.

Verified after the move (2026-12-06): `git fsck` clean, identical HEAD and history, remote kept,
`npm ci` from both lockfiles, lint, typecheck, all unit tests, web Playwright E2E against a
production build, and `expo export --platform android`.

Open the project in VS Code with **File → Open Folder → `C:\dev\Doctor-Appointment`**.

**If every web test fails with `Invalid Chai property: toBeInTheDocument`**, the terminal's path starts with a
lowercase `c:\` and Vitest loads two copies of itself. Run `Set-Location C:\dev\Doctor-Appointment` and retry.

## 2. GitHub

`origin` = `https://github.com/Shriyanshsoni96/Doctor-Appointment.git` (currently empty, so the
first push is a plain fast-forward). Git Credential Manager handles sign-in in the browser.

```powershell
cd C:\dev\Doctor-Appointment
git push -u origin main      # only after approval
```

After the first push:
1. **Actions** tab → confirm the `CI` workflow runs (jobs: workspace, web-e2e, mobile).
2. **Settings → Branches** → protect `main`: require a pull request and the three CI checks.
3. Keep the repository **private** until the evaluation.

## 3. Tools for Phase 1

| Tool | Needed for | winget id (checked 2026-12-06) |
|---|---|---|
| AWS CLI v2 | credentials, inspecting resources | `Amazon.AWSCLI` (2.43.x) |
| AWS SAM CLI | `sam validate`, `sam build`, `sam deploy` | `Amazon.SAM-CLI` (1.174.x) |
| Docker Desktop | *optional*: `sam local`, DynamoDB Local | `Docker.DockerDesktop` (4.101.x) |

```powershell
winget install --id Amazon.AWSCLI  --exact --source winget
winget install --id Amazon.SAM-CLI --exact --source winget
# close and reopen the terminal / VS Code so PATH updates, then:
aws --version
sam --version
```

**Installed 2026-12-06:** AWS CLI 2.43.3, SAM CLI 1.174.1. SAM CLI collects anonymous telemetry by
default; opt out with `SAM_CLI_TELEMETRY=0` (user environment variable).

SAM CLI ships its own Python; no separate Python install is needed. `sam build` for Node.js
functions (esbuild) runs **without** Docker.

### Docker: recommended to skip for now
This machine has ~8 GB RAM and no WSL 2. Docker Desktop needs WSL 2 (`wsl --install`, admin,
reboot) and reserves 2–4 GB, which competes with Next.js + Metro + VS Code. Without Docker:
- unit tests mock AWS clients (as planned);
- DynamoDB conditional-write and booking-race tests run against the **dev** table in AWS
  (a few cents per month at this volume).

Install later only if `sam local start-api` becomes necessary:
```powershell
wsl --install            # admin PowerShell, then reboot
winget install --id Docker.DockerDesktop --exact --source winget
```

## 4. AWS account and credentials (you do this — never paste keys into chat or Git)

Recommended: **IAM Identity Center (SSO)** with short-lived credentials, not long-lived access keys.

1. AWS console (root user, once): enable **MFA on the root user**; create a **Budget** alert
   (e.g. US$5/month) with email notification.
2. IAM Identity Center → enable → create a user for yourself → assign the account with the
   `AdministratorAccess` permission set (development account only).
3. On this machine:
   ```powershell
   aws configure sso --profile careloop-dev
   #   SSO start URL: (from Identity Center)   SSO region: ap-southeast-2
   #   default client region: ap-southeast-2       output: json
   aws sts get-caller-identity --profile careloop-dev   # shows account id + role, proves it works
   ```
4. Sessions expire; renew with `aws sso login --profile careloop-dev`.

Fallback if SSO is not possible: an IAM user with an access key, stored only by
`aws configure --profile careloop-dev` (it writes `%USERPROFILE%\.aws\credentials`, outside the repo).

## 5. SES sandbox (blocker B1)

In development, Cognito OTP and notification emails reach only **verified** addresses.
SES console (ap-southeast-2) → **Verified identities** → add each tester's email and click the
link AWS sends. Request production access ~1 week before the evaluation.
