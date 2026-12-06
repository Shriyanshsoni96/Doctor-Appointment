# repositories/

The **only** code that knows DynamoDB keys (`PK`, `SK`, `GSI*`) and S3 object keys.

- One repository per entity group (accounts, doctors, appointments, payments, reports, …).
- Implements interfaces consumed by `domain/` and middleware (e.g. `AccountStatusLookup`).
- No business rules; conditional expressions and transactions follow `docs/DATABASE.md §6`.
- No `Scan` in request paths.
