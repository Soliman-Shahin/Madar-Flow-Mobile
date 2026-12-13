import { captureFingerprint } from './capture-fingerprint';

const base = { amount: 150.5, currency: 'egp', type: 'outcome' as const, occurredAt: '2026-12-13T10:01:00Z', sender: 'CIB ' };

describe('captureFingerprint', () => {
  it('is the same for the same payment seen twice close together', () => {
    expect(captureFingerprint(base)).toBe(captureFingerprint({ ...base, currency: 'EGP', sender: 'cib', occurredAt: '2026-12-13T10:02:30Z' }));
  });
  it('differs for another amount, direction or time', () => {
    const f = captureFingerprint(base);
    expect(captureFingerprint({ ...base, amount: 150.6 })).not.toBe(f);
    expect(captureFingerprint({ ...base, type: 'income' })).not.toBe(f);
    expect(captureFingerprint({ ...base, occurredAt: '2026-12-13T12:00:00Z' })).not.toBe(f);
  });
});

describe('captureFingerprint with a bank reference', () => {
  const base = { amount: 10, currency: 'EGP', type: 'outcome' as const, occurredAt: '2026-12-13T10:04:59Z', sender: 'CIB 8204', reference: 'f0fb8987' };
  it('matches the same reference even across a time-window edge or different text times', () => {
    expect(captureFingerprint(base)).toBe(captureFingerprint({ ...base, occurredAt: '2026-12-13T10:05:01Z' }));
  });
  it('differs for another reference', () => {
    expect(captureFingerprint(base)).not.toBe(captureFingerprint({ ...base, reference: 'eb6528e8' }));
  });
});
