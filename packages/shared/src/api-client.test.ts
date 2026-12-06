import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from './api-client.js';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? '' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createClient(fetchImpl: typeof fetch, token: string | null = 'id-token') {
  return new ApiClient({
    baseUrl: 'https://api.example.com/dev/',
    getIdToken: () => Promise.resolve(token),
    fetchImpl,
  });
}

describe('ApiClient', () => {
  it('sends bearer token, JSON body and idempotency key', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(201, { data: { id: 'x' } }));
    const client = createClient(fetchImpl);

    const result = await client.send<{ id: string }>('POST', '/appointments', {
      body: { a: 1 },
      idempotencyKey: '7f0c6a1e-5b9d-4c1a-9a5e-2f3b4c5d6e7f',
    });

    expect(result).toEqual({ id: 'x' });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/dev/appointments');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers).toMatchObject({
      Authorization: 'Bearer id-token',
      'Content-Type': 'application/json',
      'Idempotency-Key': '7f0c6a1e-5b9d-4c1a-9a5e-2f3b4c5d6e7f',
    });
  });

  it('omits Authorization when signed out and skips undefined query values', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { data: 1 }));
    const client = createClient(fetchImpl, null);

    await client.getData('health', { query: { a: 'b', skip: undefined, n: 2 } });

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/dev/health?a=b&n=2');
    expect(init?.headers).not.toHaveProperty('Authorization');
  });

  it('maps API error bodies to ApiError', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(409, {
        error: {
          code: 'SLOT_UNAVAILABLE',
          message: 'Taken',
          details: [{ path: 'slotStartAt', issue: 'taken' }],
          requestId: 'req-1',
        },
      }),
    );
    const error = await createClient(fetchImpl)
      .getData('/x')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: 'SLOT_UNAVAILABLE',
      message: 'Taken',
      requestId: 'req-1',
      isRetryable: false,
    });
  });

  it('falls back to a status-based code for non-standard error bodies', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('{"message":"Too Many Requests"}', { status: 429 }));
    const error = (await createClient(fetchImpl)
      .getData('/x')
      .catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.isRetryable).toBe(true);
  });

  it.each([
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [400, 'VALIDATION_ERROR'],
    [503, 'UPSTREAM_ERROR'],
    [500, 'INTERNAL_ERROR'],
  ])('maps bare status %i to %s', async (status, code) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('oops', { status }));
    const error = (await createClient(fetchImpl)
      .getData('/x')
      .catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe(code);
  });

  it('reports network failures as retryable NETWORK_ERROR', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    const error = (await createClient(fetchImpl)
      .getData('/x')
      .catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('NETWORK_ERROR');
    expect(error.status).toBe(0);
    expect(error.isRetryable).toBe(true);
  });

  it('rethrows aborts unchanged', async () => {
    const abort = new DOMException('Aborted', 'AbortError');
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(abort);
    await expect(createClient(fetchImpl).getData('/x')).rejects.toBe(abort);
  });

  it('paginates until nextCursor is null, including empty intermediate pages', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(200, { data: [1, 2], meta: { nextCursor: 'c1' } }))
      .mockResolvedValueOnce(jsonResponse(200, { data: [], meta: { nextCursor: 'c2' } }))
      .mockResolvedValueOnce(jsonResponse(200, { data: [3], meta: { nextCursor: null } }));
    const client = createClient(fetchImpl);

    const items: number[] = [];
    for await (const item of client.paginate<number>('/doctors', { limit: 2 })) items.push(item);

    expect(items).toEqual([1, 2, 3]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls[1]![0]).toBe(
      'https://api.example.com/dev/doctors?limit=2&cursor=c1',
    );
  });

  it('returns undefined for empty success bodies', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(createClient(fetchImpl).request('DELETE', '/x')).resolves.toBeUndefined();
  });
});
