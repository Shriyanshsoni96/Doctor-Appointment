import { describe, expect, it } from 'vitest';
import { ADMIN_SUB, DOCTOR_SUB, PATIENT_SUB } from '../../test-utils/events.js';
import type { AuthContext } from './auth.js';
import { assertFound, assertOwnership, requireRole } from './rbac.js';

const patient: AuthContext = { userId: PATIENT_SUB, role: 'PATIENT', email: undefined };
const doctor: AuthContext = { userId: DOCTOR_SUB, role: 'DOCTOR', email: undefined };
const admin: AuthContext = { userId: ADMIN_SUB, role: 'ADMIN', email: undefined };

describe('requireRole', () => {
  it('allows listed roles', () => {
    expect(() => {
      requireRole(admin, ['ADMIN']);
    }).not.toThrow();
    expect(() => {
      requireRole(doctor, ['DOCTOR', 'PATIENT']);
    }).not.toThrow();
  });

  it.each([
    [patient, ['ADMIN'] as const],
    [doctor, ['PATIENT'] as const],
    [admin, ['DOCTOR', 'PATIENT'] as const],
  ])('forbids %o for %j', (auth, roles) => {
    expect(() => {
      requireRole(auth, roles);
    }).toThrow(expect.objectContaining({ code: 'FORBIDDEN', status: 403 }));
  });
});

describe('assertOwnership', () => {
  const appointment = { patientId: PATIENT_SUB, doctorId: DOCTOR_SUB };

  it('passes for the owner', () => {
    expect(() => {
      assertOwnership(appointment.patientId === patient.userId, 'Appointment');
    }).not.toThrow();
  });

  it('returns 404 (not 403) for someone else’s record, hiding its existence', () => {
    const otherPatient = '22222222-3333-4444-8555-666666666666';
    expect(() => {
      assertOwnership(appointment.patientId === otherPatient, 'Appointment');
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND', status: 404 }));
  });
});

describe('assertFound', () => {
  it('returns present values', () => {
    expect(assertFound({ id: 1 }, 'Report')).toEqual({ id: 1 });
    expect(assertFound(0, 'Counter')).toBe(0);
  });

  it.each([null, undefined])('throws 404 for %s', (value) => {
    expect(() => assertFound(value, 'Report')).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND', message: 'Report not found' }),
    );
  });
});
