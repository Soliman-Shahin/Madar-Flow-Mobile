import { CaptureItem } from './capture.types';
import { pickClearCaptures } from './clear-captures';

let n = 0;
const item = (over: Partial<CaptureItem>): CaptureItem => ({
  id: `c${++n}`, ownerUserId: 'u', origin: 'share', fingerprint: `f${n}`, amount: 10, currency: 'EGP',
  type: 'outcome', occurredAt: '2026-12-13T10:00:00Z', state: 'pending', createdAt: '', title: 'Talabat', ...over,
});
const known = async (name: string) => (name === 'Talabat' ? 'cat-food' : name === 'Salary' ? 'cat-pay' : null);

describe('pickClearCaptures', () => {
  it('keeps payments whose name has a learned category', async () => {
    const r = await pickClearCaptures([item({}), item({ title: 'Unknown shop' })], (i) => i.title, known);
    expect(r.length).toBe(1);
    expect(r[0].categoryId).toBe('cat-food');
    expect(r[0].description).toBe('Talabat');
  });
  it('uses the supplied name, such as a listed income', async () => {
    const r = await pickClearCaptures([item({ type: 'income', title: 'Instapay' })], () => 'Salary', known);
    expect(r[0].categoryId).toBe('cat-pay');
  });
  it('leaves out cash withdrawals, unnamed and already handled items', async () => {
    const r = await pickClearCaptures(
      [item({ kind: 'atm' }), item({ title: undefined }), item({ state: 'accepted' })],
      (i) => i.title,
      known
    );
    expect(r).toEqual([]);
  });
});
