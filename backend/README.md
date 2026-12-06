# @medicare/backend

AWS Lambda backend (Node.js 22, TypeScript). One Lambda per domain; each request flows:

```
API Gateway (Cognito authorizer verifies JWT)
  → handlers/<domain>.ts          thin entry point: createHandler({ access, handle })
  → middleware/handler.ts         request id, auth context, role check, account-status check,
                                  error mapping, security/CORS headers, structured logging
  → middleware/validation.ts      zod schemas from @medicare/shared (body / query / path)
  → domain/                       business rules (pure, unit-tested)
  → repositories/                 DynamoDB / S3 access (only place that knows keys)
  → dto/                          allow-list response mapping
```

| Folder                                                              | Purpose                                                                 |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `src/handlers/`                                                     | Lambda entry points (`health.ts` is the reference example)              |
| `src/middleware/`                                                   | `handler`, `auth`, `rbac`, `validation`, `error-handler`, `idempotency` |
| `src/lib/`                                                          | `app-error`, `config`, `clock`, `ids`, `cursor`, `http`, `logger`       |
| `src/domain/`, `src/repositories/`, `src/dto/`, `src/integrations/` | Filled from Phase 1 onward (see READMEs)                                |
| `test-utils/`                                                       | API Gateway event fixtures for tests                                    |

## Commands

```bash
npm run typecheck -w @medicare/backend
npm run test -w @medicare/backend
npm run test:coverage -w @medicare/backend
```

Configuration: see `.env.example`. Infrastructure (SAM) arrives in Phase 1 under `infra/`.
