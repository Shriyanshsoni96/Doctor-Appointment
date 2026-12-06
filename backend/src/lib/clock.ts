/**
 * All business time comes from a Clock so rules such as the 24-hour refund
 * boundary can be tested deterministically. Never call `new Date()` in domain code.
 */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export function fixedClock(iso: string): Clock {
  const fixed = new Date(iso);
  if (Number.isNaN(fixed.getTime())) throw new Error(`Invalid fixed clock time: ${iso}`);
  return { now: () => new Date(fixed.getTime()) };
}
