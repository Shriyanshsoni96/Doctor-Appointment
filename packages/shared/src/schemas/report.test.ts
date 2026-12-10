import { describe, expect, it } from 'vitest';
import {
  REPORT_CONTENT_TYPES,
  REPORT_MAX_BYTES,
  REPORT_SIGNATURE_BYTES,
  matchesReportSignature,
  uploadReportRequestSchema,
} from './report.js';

const request = (overrides: Record<string, unknown> = {}) => ({
  fileName: 'blood-test.pdf',
  contentType: 'application/pdf',
  sizeBytes: 812_345,
  title: 'Blood test',
  ...overrides,
});
const issuePaths = (body: unknown) =>
  uploadReportRequestSchema.safeParse(body).error?.issues.map((issue) => issue.path.join('.'));

describe('uploadReportRequestSchema', () => {
  it.each([
    ['application/pdf', 'report.pdf'],
    ['image/jpeg', 'scan.jpg'],
    ['image/jpeg', 'scan.jpeg'],
    ['image/png', 'X-RAY.PNG'],
  ])('accepts %s named %s', (contentType, fileName) => {
    expect(uploadReportRequestSchema.safeParse(request({ contentType, fileName })).success).toBe(
      true,
    );
  });

  it.each(['image/gif', 'image/svg+xml', 'text/html', 'application/octet-stream', ''])(
    'rejects content type "%s"',
    (contentType) => {
      expect(issuePaths(request({ contentType }))).toEqual(['contentType']);
    },
  );

  it.each([
    ['image/png', 'report.pdf'],
    ['application/pdf', 'report.pdf.exe'],
    ['application/pdf', 'report'],
    ['image/jpeg', 'scan.png'],
  ])('rejects %s named %s (extension mismatch)', (contentType, fileName) => {
    expect(issuePaths(request({ contentType, fileName }))).toEqual(['fileName']);
  });

  it.each(['../secret.pdf', 'a\\b.pdf', 'a\r\nb.pdf'])(
    'rejects the unsafe file name %j',
    (name) => {
      expect(issuePaths(request({ fileName: name }))).toContain('fileName');
    },
  );

  it('allows 1 byte up to exactly 5 MB', () => {
    expect(REPORT_MAX_BYTES).toBe(5_242_880);
    for (const sizeBytes of [1, REPORT_MAX_BYTES]) {
      expect(uploadReportRequestSchema.safeParse(request({ sizeBytes })).success).toBe(true);
    }
    for (const sizeBytes of [0, -1, 1.5, REPORT_MAX_BYTES + 1]) {
      expect(issuePaths(request({ sizeBytes }))).toEqual(['sizeBytes']);
    }
  });

  it('rejects unknown fields such as a client-chosen patient or S3 key', () => {
    expect(uploadReportRequestSchema.safeParse(request({ patientId: 'x' })).success).toBe(false);
    expect(uploadReportRequestSchema.safeParse(request({ s3Key: 'x' })).success).toBe(false);
  });
});

describe('matchesReportSignature', () => {
  const samples = {
    'application/pdf': new TextEncoder().encode('%PDF-1.7\n'),
    'image/jpeg': Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46),
    'image/png': Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00),
  };

  it('accepts a file only as its real type', () => {
    for (const declared of REPORT_CONTENT_TYPES) {
      for (const actual of REPORT_CONTENT_TYPES) {
        expect(matchesReportSignature(declared, samples[actual]), `${actual} as ${declared}`).toBe(
          declared === actual,
        );
      }
    }
  });

  it('rejects empty, truncated and disguised content', () => {
    const html = new TextEncoder().encode('<html><script>');
    for (const type of REPORT_CONTENT_TYPES) {
      expect(matchesReportSignature(type, new Uint8Array())).toBe(false);
      expect(matchesReportSignature(type, samples[type].slice(0, 2))).toBe(false);
      expect(matchesReportSignature(type, html)).toBe(false);
    }
  });

  it('needs only the first REPORT_SIGNATURE_BYTES bytes', () => {
    expect(REPORT_SIGNATURE_BYTES).toBe(8);
    for (const type of REPORT_CONTENT_TYPES) {
      expect(matchesReportSignature(type, samples[type].slice(0, REPORT_SIGNATURE_BYTES))).toBe(
        true,
      );
    }
  });
});
