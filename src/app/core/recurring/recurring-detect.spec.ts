import { daysUntil, detectRecurring } from './recurring-detect';

const cats = [
  { _id: 'sub', type: 'outcome' },
  { _id: 'pay', type: 'income' },
];
const now = new Date(2026, 11, 14, 9);
const pay = (description: string, amount: number, y: number, m: number, d: number, extra: object = {}) => ({
  description, amount, category: 'sub', date: new Date(y, m, d, 10), ...extra,
});
const netflix = [pay('Netflix', 199, 2026, 8, 5), pay('Netflix', 199, 2026, 9, 5), pay('Netflix', 199, 2026, 10, 5), pay('Netflix', 199, 2026, 11, 5)];

describe('detectRecurring', () => {
  it('finds a payment that repeats monthly at the same amount and says when the next is due', () => {
    const [n] = detectRecurring(netflix, cats, new Date(2026, 11, 20));
    expect(n.key).toBe('netflix');
    expect(n.amount).toBe(199);
    expect(n.count).toBe(4);
    expect(new Date(n.next).getMonth()).toBe(0);
    expect(new Date(n.next).getDate()).toBe(5);
  });

  it('needs three payments', () => {
    expect(detectRecurring(netflix.slice(0, 2), cats, now)).toEqual([]);
  });

  it('ignores spending that is not regular', () => {
    const shop = [pay('Carrefour', 300, 2026, 8, 3), pay('Carrefour', 80, 2026, 8, 20), pay('Carrefour', 450, 2026, 10, 2), pay('Carrefour', 120, 2026, 11, 9)];
    expect(detectRecurring(shop, cats, now)).toEqual([]);
  });

  it('ignores monthly payments whose amount keeps changing', () => {
    const v = [pay('Gym', 100, 2026, 8, 5), pay('Gym', 400, 2026, 9, 5), pay('Gym', 90, 2026, 10, 5), pay('Gym', 700, 2026, 11, 5)];
    expect(detectRecurring(v, cats, now)).toEqual([]);
  });

  it('copes with months of different length', () => {
    const r = [pay('Rent', 5000, 2026, 9, 31), pay('Rent', 5000, 2026, 10, 30), pay('Rent', 5000, 2026, 11, 30)];
    const [x] = detectRecurring(r, cats, now);
    expect(x.key).toBe('rent');
    expect(new Date(x.next).getMonth()).toBe(0);
  });

  it('counts two payments on one day once', () => {
    const d = [...netflix.slice(0, 2), netflix[1], netflix[1]];
    expect(detectRecurring(d, cats, now)).toEqual([]);
  });

  it('drops a pattern that stopped long ago', () => {
    expect(detectRecurring(netflix, cats, new Date(2027, 2, 1))).toEqual([]);
  });

  it('leaves out income, deleted records and dismissed merchants', () => {
    const inc = netflix.map((e) => ({ ...e, category: 'pay' }));
    expect(detectRecurring(inc, cats, now)).toEqual([]);
    expect(detectRecurring(netflix.map((e) => ({ ...e, _isDeleted: true })), cats, now)).toEqual([]);
    expect(detectRecurring(netflix, cats, now, new Set(['netflix']))).toEqual([]);
  });

  it('lists the soonest first', () => {
    const other = [pay('Spotify', 60, 2026, 8, 20), pay('Spotify', 60, 2026, 9, 20), pay('Spotify', 60, 2026, 10, 20)];
    const keys = detectRecurring([...netflix, ...other], cats, now).map((i) => i.key);
    expect(keys[0]).toBe('spotify');
  });
});

describe('daysUntil', () => {
  it('counts whole calendar days', () => {
    expect(daysUntil(new Date(2026, 11, 16, 12).toISOString(), new Date(2026, 11, 14, 23))).toBe(2);
    expect(daysUntil(new Date(2026, 11, 13, 12).toISOString(), new Date(2026, 11, 14, 1))).toBe(-1);
  });
});
