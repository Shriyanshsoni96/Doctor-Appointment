# domain/

**All business rules live here** — and only here (instructions.md rule 5).

- Pure TypeScript: no AWS SDK imports, no `new Date()` (use `Clock`), no DynamoDB keys.
- Receives plain objects and repository interfaces; returns results or throws `AppError`.
- The most heavily tested layer (coverage target ≥ 80 % lines, 100 % of state transitions).

Implemented: `refund-policy.ts` (D9 + B3 refund percentages).
Planned: `appointment-state-machine.ts` (Phase 3), `slot-generation.ts` (Phase 2), …
