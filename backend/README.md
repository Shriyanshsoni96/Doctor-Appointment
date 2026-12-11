# @careloop/backend

AWS Lambda backend (Node.js 22, TypeScript). One Lambda per domain; each request flows:

```
API Gateway (Cognito authorizer verifies JWT)
  → handlers/<domain>.ts          thin entry point: createHandler({ access, handle })
  → middleware/handler.ts         request id, auth context, role check, account-status check,
                                  error mapping, security/CORS headers, structured logging
  → middleware/validation.ts      zod schemas from @careloop/shared (body / query / path)
  → domain/                       business rules (pure, unit-tested)
  → repositories/                 DynamoDB / S3 access (only place that knows keys)
  → dto/                          allow-list response mapping
```

| Folder                          | Purpose                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------- |
| `src/handlers/`                 | Lambda entry points: `health`, `users` (GET/PATCH /me), `complete-sign-up`, `post-confirmation` |
| `src/middleware/`               | `handler`, `auth`, `rbac`, `validation`, `error-handler`, `idempotency`                         |
| `src/lib/`                      | `app-error`, `config`, `clock`, `ids`, `cursor`, `http`, `logger`                               |
| `src/domain/`                   | `account-service`, `refund-policy`                                                              |
| `src/repositories/`             | `keys` (only key builder), `account-repository`, `audit-feed`                                   |
| `src/dto/`, `src/integrations/` | `account` DTO; Cognito adapter                                                                  |
| `src/scripts/`                  | `seed-admin` (first admin; run by a developer with their AWS profile)                           |
| `test-utils/`                   | API Gateway event fixtures for tests                                                            |

## Commands

```bash
npm run typecheck -w @careloop/backend
npm run test -w @careloop/backend
npm run test:coverage -w @careloop/backend
npm run build -w @careloop/backend      # bundles Lambdas + seed CLI into dist/
```

Configuration: see `.env.example`. Infrastructure: `infra/template.yaml`; deployment: `docs/DEPLOYMENT.md`.
