# Postman collection

- `medicare.postman_collection.json` — folders mirror `docs/API_SPEC.md`; requests are added phase by phase.
  Collection-level tests check that every error response follows `{ error: { code, message, requestId } }`.
- `medicare-dev.postman_environment.json` — set `baseUrl` after the first deploy (Phase 1) and paste a
  Cognito **ID token** into `idToken` locally. **Never commit a real token.**

Run from the command line (Newman is not a project dependency; `npx` downloads it on demand):

```bash
npx newman run postman/medicare.postman_collection.json \
  -e postman/medicare-dev.postman_environment.json \
  --env-var idToken="$ID_TOKEN"
```
