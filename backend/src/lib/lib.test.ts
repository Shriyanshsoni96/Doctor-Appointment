import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppError } from './app-error.js';
import { fixedClock, systemClock } from './clock.js';
import { getDataConfig, loadConfig, loadDataConfig } from './config.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { corsHeaders, getHeader, jsonResponse } from './http.js';
import { newId } from './ids.js';

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    const config = loadConfig({});
    expect(config).toMatchObject({
      stage: 'local',
      region: 'ap-southeast-2',
      allowedOrigins: ['http://localhost:3000'],
      userPoolClientId: undefined,
      bookingLeadMinutes: 60,
      holdMinutes: 10,
      maxBodyBytes: 65536,
    });
  });

  it('parses comma-separated origins and numbers', () => {
    const config = loadConfig({
      STAGE: 'dev',
      TABLE_NAME: 'careloop-dev',
      ALLOWED_ORIGINS: 'https://a.example, https://b.example ,',
      COGNITO_USER_POOL_CLIENT_ID: 'abc123',
      BOOKING_LEAD_MINUTES: '30',
    });
    expect(config.allowedOrigins).toEqual(['https://a.example', 'https://b.example']);
    expect(config.userPoolClientId).toBe('abc123');
    expect(config.bookingLeadMinutes).toBe(30);
  });

  it.each(['dev', 'demo'])(
    'requires COGNITO_USER_POOL_CLIENT_ID in the deployed %s stage (aud check must not be skipped)',
    (STAGE) => {
      const TABLE_NAME = `careloop-${STAGE}`;
      expect(() => loadConfig({ STAGE, TABLE_NAME })).toThrow(
        /Invalid backend configuration: COGNITO_USER_POOL_CLIENT_ID$/,
      );
      expect(() => loadConfig({ STAGE, TABLE_NAME, COGNITO_USER_POOL_CLIENT_ID: '' })).toThrow(
        /COGNITO_USER_POOL_CLIENT_ID/,
      );
    },
  );

  it('defaults the table name to careloop-{stage} outside deployed stages', () => {
    expect(loadConfig({}).tableName).toBe('careloop-local');
    expect(loadConfig({ STAGE: 'test' }).tableName).toBe('careloop-test');
  });

  it.each(['dev', 'demo'])('requires TABLE_NAME in the deployed %s stage', (STAGE) => {
    expect(() => loadConfig({ STAGE, COGNITO_USER_POOL_CLIENT_ID: 'abc' })).toThrow(
      /Invalid backend configuration: TABLE_NAME$/,
    );
    expect(() => loadDataConfig({ STAGE })).toThrow(/TABLE_NAME/);
  });

  it('fails fast on invalid configuration without echoing values', () => {
    expect(() => loadConfig({ STAGE: 'prod', HOLD_MINUTES: '0' })).toThrow(
      /Invalid backend configuration: STAGE, HOLD_MINUTES/,
    );
  });
});

describe('loadDataConfig', () => {
  it('needs no HTTP settings (used by the Cognito trigger, which cannot know the client id)', () => {
    expect(loadDataConfig({ STAGE: 'dev', TABLE_NAME: 'careloop-dev' })).toEqual({
      stage: 'dev',
      region: 'ap-southeast-2',
      tableName: 'careloop-dev',
    });
  });

  it('is cached per container', () => {
    expect(getDataConfig()).toBe(getDataConfig());
  });
});

describe('clock', () => {
  it('fixedClock always returns the same instant (as a fresh Date)', () => {
    const clock = fixedClock('2026-12-06T10:00:00Z');
    const a = clock.now();
    a.setFullYear(2000);
    expect(clock.now().toISOString()).toBe('2026-12-06T10:00:00.000Z');
  });

  it('rejects invalid fixed times', () => {
    expect(() => fixedClock('not a date')).toThrow();
  });

  it('systemClock returns the current time', () => {
    expect(Math.abs(systemClock.now().getTime() - Date.now())).toBeLessThan(1000);
  });
});

describe('newId', () => {
  it('creates unique 26-character ULIDs', () => {
    const a = newId();
    const b = newId();
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a).not.toBe(b);
  });
});

describe('cursor signing', () => {
  const ctx = { secret: 'test-secret', scope: 'user-1:appointments' };
  const key = { PK: 'APPT#01', SK: 'META' };

  it('round-trips a key', () => {
    expect(decodeCursor(encodeCursor(key, ctx), ctx)).toEqual(key);
  });

  function expectInvalid(cursor: string, context = ctx) {
    try {
      decodeCursor(cursor, context);
      expect.unreachable();
    } catch (error) {
      expect((error as AppError).code).toBe('INVALID_CURSOR');
    }
  }

  it('rejects a tampered payload', () => {
    const [, sig] = encodeCursor(key, ctx).split('.');
    const forged = Buffer.from(JSON.stringify({ k: { PK: 'USER#other' }, s: ctx.scope })).toString(
      'base64url',
    );
    expectInvalid(`${forged}.${sig!}`);
  });

  it('rejects a cursor from another scope (another user or query)', () => {
    const cursor = encodeCursor(key, ctx);
    expectInvalid(cursor, { ...ctx, scope: 'user-2:appointments' });
  });

  it('rejects a cursor signed with another secret', () => {
    expectInvalid(encodeCursor(key, { ...ctx, secret: 'other' }));
  });

  it.each(['', 'abc', 'a.b.c', 'a.b'])('rejects malformed cursor %j', (cursor) => {
    expectInvalid(cursor);
  });

  it('rejects a validly signed but structurally wrong payload', () => {
    const payload = Buffer.from('not json').toString('base64url');
    const sig = createHmac('sha256', ctx.secret).update(payload).digest('base64url');
    expectInvalid(`${payload}.${sig}`);
  });
});

describe('http helpers', () => {
  it('only echoes allow-listed origins', () => {
    expect(corsHeaders('https://app.example', ['https://app.example'])).toMatchObject({
      'Access-Control-Allow-Origin': 'https://app.example',
    });
    expect(corsHeaders('https://evil.example', ['https://app.example'])).toEqual({
      Vary: 'Origin',
    });
    expect(corsHeaders(undefined, ['https://app.example'])).toEqual({ Vary: 'Origin' });
  });

  it('adds security headers to JSON responses', () => {
    const response = jsonResponse(200, { data: 1 });
    expect(response.headers).toMatchObject({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    expect(response.body).toBe('{"data":1}');
    expect(jsonResponse(204, undefined).body).toBe('');
  });

  it('looks up headers case-insensitively', () => {
    expect(getHeader({ Origin: 'x' }, 'origin')).toBe('x');
    expect(getHeader(null, 'origin')).toBeUndefined();
    expect(getHeader({ a: 'b' }, 'origin')).toBeUndefined();
  });
});
