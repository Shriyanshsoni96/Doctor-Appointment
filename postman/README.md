# Postman collection

- `careloop.postman_collection.json` — folders mirror `docs/API_SPEC.md`; requests are added phase by phase.
  Collection-level tests check that every error response follows `{ error: { code, message, requestId } }`.
- `careloop-dev.postman_environment.json` — set `baseUrl` after the first deploy (Phase 1) and paste a
  Cognito **ID token** into `idToken` locally. **Never commit a real token.**

Run from the command line (Newman is not a project dependency; `npx` downloads it on demand):

```bash
npx newman run postman/careloop.postman_collection.json \
  -e postman/careloop-dev.postman_environment.json \
  --env-var idToken="$ID_TOKEN"
```

## Getting an ID token for `idToken` (Phase 1+)

Easiest: sign in on the web app, then in the browser dev tools → Application → Local Storage, copy the
value ending in `.idToken`. Or with the AWS CLI (passwordless email code — the app client allows
`USER_AUTH`, not plain `USER_PASSWORD_AUTH`):

```bash
aws cognito-idp initiate-auth --region ap-southeast-2 --client-id <UserPoolClientId> \
  --auth-flow USER_AUTH --auth-parameters USERNAME=<email>,PREFERRED_CHALLENGE=EMAIL_OTP
# → returns Session; Cognito emails a code
aws cognito-idp respond-to-auth-challenge --region ap-southeast-2 --client-id <UserPoolClientId> \
  --challenge-name EMAIL_OTP --session <Session> \
  --challenge-responses USERNAME=<email>,EMAIL_OTP_CODE=<code>
# → AuthenticationResult.IdToken
```

ID tokens expire after 60 minutes. Run the **Me** folder in order: `GET /me` stores `meVersion`, which
the next `PATCH` uses as `expectedVersion`.
