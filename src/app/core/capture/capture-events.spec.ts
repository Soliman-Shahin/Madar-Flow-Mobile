import { CaptureItem } from './capture.types';
import { groupCaptureEvents } from './capture-events';

let n = 0;
const item = (over: Partial<CaptureItem>): CaptureItem => ({
  id: `c${++n}`, ownerUserId: 'u', origin: 'notification', fingerprint: `f${n}`, amount: 100, currency: 'EGP',
  type: 'outcome', occurredAt: '2026-12-13T18:26:00Z', state: 'pending', createdAt: '', ...over,
});

describe('groupCaptureEvents', () => {
  it('turns the three messages of one 100 EGP transfer into one event', () => {
    const faisal = item({ type: 'outcome', occurredAt: '2026-12-13T18:26:23Z', last4: '0244', sender: 'FAISAL BANK 0244', kind: 'transfer' });
    const cib = item({ type: 'income', occurredAt: '2026-12-13T18:26:31Z' });
    const instapay = item({ type: 'income', occurredAt: '2026-12-13T18:26:12Z', title: 'InstaPay' });
    const events = groupCaptureEvents([cib, faisal, instapay]);
    expect(events.length).toBe(1);
    expect(events[0].kind).toBe('transfer');
    expect(events[0].items.length).toBe(3);
    expect(events[0].out!.id).toBe(faisal.id);
  });
  it('prefers the bank message over a generic notification as the money-in side', () => {
    const out = item({ type: 'outcome' });
    const generic = item({ type: 'income', occurredAt: '2026-12-13T18:26:10Z' });
    const bank = item({ type: 'income', occurredAt: '2026-12-13T18:26:20Z', last4: '8204', kind: 'transfer' });
    const e = groupCaptureEvents([out, generic, bank])[0];
    expect(e.in!.id).toBe(bank.id);
  });
  it('keeps different amounts, currencies and far-apart times as separate events', () => {
    const events = groupCaptureEvents([
      item({ amount: 100 }),
      item({ amount: 101, type: 'income' }),
      item({ currency: 'USD', type: 'income' }),
      item({ type: 'income', occurredAt: '2026-12-13T19:30:00Z' }),
    ]);
    expect(events.length).toBe(4);
  });
  it('a lone message is a payment or a deposit', () => {
    expect(groupCaptureEvents([item({ type: 'outcome' })])[0].kind).toBe('outcome');
    expect(groupCaptureEvents([item({ type: 'income' })])[0].kind).toBe('income');
  });
  it('never merges cash withdrawals', () => {
    const events = groupCaptureEvents([item({ kind: 'atm' }), item({ type: 'income' })]);
    expect(events.map((e) => e.kind).sort()).toEqual(['atm', 'income']);
  });
  it('takes one message about paying a credit card for a transfer, unless the person says it is not', () => {
    const paid = item({ type: 'income', kind: 'card_payment' });
    const [e] = groupCaptureEvents([paid]);
    expect([e.kind, e.main.id, e.in?.id, e.out]).toEqual(['transfer', paid.id, paid.id, undefined]);
    expect(groupCaptureEvents([paid], new Set([e.id]))[0].kind).toBe('income');
    // with the bank's own message about the same money it is still one transfer
    const both = groupCaptureEvents([paid, item({ type: 'outcome', last4: '0244' })]);
    expect([both.length, both[0].kind, !!both[0].out]).toEqual([1, 'transfer', true]);
  });
  it('lets the person keep a group apart', () => {
    const out = item({ type: 'outcome' });
    const inn = item({ type: 'income', occurredAt: '2026-12-13T18:26:30Z' });
    const grouped = groupCaptureEvents([out, inn]);
    expect(grouped.length).toBe(1);
    expect(groupCaptureEvents([out, inn], new Set([grouped[0].id])).length).toBe(2);
  });
});
