# dto/

Allow-list mappers from stored items to API responses (`docs/API_SPEC.md`).

- Never return raw DynamoDB items.
- Each mapper copies only the documented fields — private account data can never leak into
  doctor search, and admin views omit medical content (D8).
