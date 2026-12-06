/** Success envelopes (docs/API_SPEC.md §1). */
export interface ApiSuccess<T> {
  data: T;
}

export interface PageMeta {
  /** Opaque, server-signed. `null` means there are no more pages. */
  nextCursor: string | null;
}

/**
 * A page may contain fewer than `limit` items — even zero — while `nextCursor`
 * is not null (DynamoDB FilterExpression behaviour, DATABASE.md §8).
 */
export interface ApiList<T> {
  data: T[];
  meta: PageMeta;
}
