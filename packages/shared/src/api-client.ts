import type { ApiList, ApiSuccess } from './envelope.js';
import { isErrorCode, NETWORK_ERROR, type ClientErrorCode, type ErrorDetail } from './errors.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiClientOptions {
  /** e.g. https://abc.execute-api.ap-southeast-2.amazonaws.com/dev */
  baseUrl: string;
  /** Returns the current Cognito ID token, or null when signed out. */
  getIdToken: () => Promise<string | null>;
  /** Injected for tests / React Native; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

export type QueryValue = string | number | boolean | undefined;

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, QueryValue>;
  /** Required by the server on mutating POSTs marked 🔁 in API_SPEC. Caller generates a UUID v4. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/** Every failure surfaces as ApiError, so UI and the offline outbox handle one shape. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ClientErrorCode;
  readonly details: ErrorDetail[] | Record<string, unknown> | undefined;
  readonly requestId: string | undefined;

  constructor(params: {
    status: number;
    code: ClientErrorCode;
    message: string;
    details?: ErrorDetail[] | Record<string, unknown> | undefined;
    requestId?: string | undefined;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.details = params.details;
    this.requestId = params.requestId;
  }

  /** True when retrying later may succeed (used by the mobile outbox). */
  get isRetryable(): boolean {
    return (
      this.code === NETWORK_ERROR ||
      this.code === 'RATE_LIMITED' ||
      this.code === 'IDEMPOTENCY_IN_PROGRESS' ||
      this.status >= 500
    );
  }
}

/** Fallback code when a response is not in our error format (e.g. raw API Gateway errors). */
function codeForStatus(status: number): ClientErrorCode {
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 413) return 'PAYLOAD_TOO_LARGE';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 502 || status === 503 || status === 504) return 'UPSTREAM_ERROR';
  if (status >= 400 && status < 500) return 'VALIDATION_ERROR';
  return 'INTERNAL_ERROR';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly getIdToken: () => Promise<string | null>;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.getIdToken = options.getIdToken;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  buildUrl(path: string, query?: Record<string, QueryValue>): string {
    const normalized = path.startsWith('/') ? path : `/${path}`;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) params.append(key, String(value));
    }
    const qs = params.toString();
    return `${this.baseUrl}${normalized}${qs ? `?${qs}` : ''}`;
  }

  async request<T>(method: HttpMethod, path: string, options: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = await this.getIdToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

    const init: RequestInit = { method, headers };
    if (options.body !== undefined) init.body = JSON.stringify(options.body);
    if (options.signal) init.signal = options.signal;

    let response: Response;
    try {
      response = await this.fetchImpl(this.buildUrl(path, options.query), init);
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') throw cause;
      throw new ApiError({
        status: 0,
        code: NETWORK_ERROR,
        message: 'Network request failed',
      });
    }

    const text = await response.text();
    let payload: unknown = undefined;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = undefined;
      }
    }

    if (!response.ok) {
      const error = isRecord(payload) && isRecord(payload.error) ? payload.error : undefined;
      const code = error && isErrorCode(error.code) ? error.code : codeForStatus(response.status);
      throw new ApiError({
        status: response.status,
        code,
        message:
          error && typeof error.message === 'string'
            ? error.message
            : `Request failed with status ${response.status}`,
        details: error?.details as ErrorDetail[] | Record<string, unknown> | undefined,
        requestId: error && typeof error.requestId === 'string' ? error.requestId : undefined,
      });
    }

    return payload as T;
  }

  /** Unwraps `{ data }` for single-resource endpoints. */
  async getData<T>(path: string, options?: Omit<RequestOptions, 'body'>): Promise<T> {
    const result = await this.request<ApiSuccess<T>>('GET', path, options);
    return result.data;
  }

  async send<T>(
    method: Exclude<HttpMethod, 'GET'>,
    path: string,
    options?: RequestOptions,
  ): Promise<T> {
    const result = await this.request<ApiSuccess<T>>(method, path, options);
    return result.data;
  }

  /**
   * Iterates every item of a paginated list. Keeps paging while `nextCursor` is
   * not null — short or empty pages are NOT treated as the end (DATABASE.md §8).
   */
  async *paginate<T>(
    path: string,
    query: Record<string, QueryValue> = {},
    maxPages = 100,
  ): AsyncGenerator<T, void, undefined> {
    let cursor: string | undefined;
    for (let page = 0; page < maxPages; page += 1) {
      const result = await this.request<ApiList<T>>('GET', path, {
        query: { ...query, cursor },
      });
      yield* result.data;
      if (!result.meta.nextCursor) return;
      cursor = result.meta.nextCursor;
    }
  }
}
