import { CaptureItem } from './capture.types';
import { findTransferPairs } from './transfer-pairs';

let n = 0;
const item = (over: Partial<CaptureItem>): CaptureItem => ({
  id: `c${++n}`, ownerUserId: 'u', origin: 'notification', fingerprint: `f${n}`, amount: 100, currency: 'EGP',
  type: 'outcome', occurredAt: '2026-12-13T18:26:00Z', state: 'pending', createdAt: '', ...over,
});

describe('findTransferPairs', () => {
  it('pairs money out and the same amount in, minutes apart', () => {
    const out = item({ type: 'outcome', occurredAt: '2026-12-13T18:26:23Z' });
    const inn = item({ type: 'income', occurredAt: '2026-12-13T18:26:31Z' });
    const pairs = findTransferPairs([out, inn]);
    expect(pairs.length).toBe(1);
    expect(pairs[0].out.id).toBe(out.id);
    expect(pairs[0].in.id).toBe(inn.id);
  });
  it('uses each message once, the closest in time first', () => {
    const out = item({ type: 'outcome', occurredAt: '2026-12-13T18:26:23Z' });
    const near = item({ type: 'income', occurredAt: '2026-12-13T18:26:31Z' });
    const far = item({ type: 'income', occurredAt: '2026-12-13T18:30:00Z' });
    const pairs = findTransferPairs([out, far, near]);
    expect(pairs.length).toBe(1);
    expect(pairs[0].in.id).toBe(near.id);
  });
  it('ignores other amounts, currencies, far-apart times and the same account', () => {
    const out = item({ type: 'outcome', accountId: 'a' });
    expect(findTransferPairs([out, item({ type: 'income', amount: 101 })])).toEqual([]);
    expect(findTransferPairs([out, item({ type: 'income', currency: 'USD' })])).toEqual([]);
    expect(findTransferPairs([out, item({ type: 'income', occurredAt: '2026-12-13T19:00:00Z' })])).toEqual([]);
    expect(findTransferPairs([out, item({ type: 'income', accountId: 'a' })])).toEqual([]);
  });
  it('leaves cash withdrawals and lone payments alone', () => {
    expect(findTransferPairs([item({ type: 'outcome', kind: 'atm' }), item({ type: 'income' })])).toEqual([]);
    expect(findTransferPairs([item({ type: 'income' })])).toEqual([]);
  });
});
