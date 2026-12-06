# integrations/

Adapters for external services, each behind an interface so domain code stays testable:

- `razorpay` — orders, payment fetch, refunds; signature + webhook verification (Phase 4)
- `ses` — notification emails without medical content (Phase 7)
- `websocket` — API Gateway Management API push (Phase 7)

Secrets come from AWS Secrets Manager at runtime — never from source code or plain env vars.
