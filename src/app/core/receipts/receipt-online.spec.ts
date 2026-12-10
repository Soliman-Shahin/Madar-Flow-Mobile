import { mapOnlineReceipt } from './receipt-online';

describe('mapOnlineReceipt', () => {
  it('maps a good answer', () => {
    const r = mapOnlineReceipt({
      data: {
        merchant: ' بيت الجملة ',
        date: '2026-12-07',
        total: 1414.45,
        currency: 'egp',
        items: [
          { name: 'دجاج', amount: 172.8 },
          { name: '', amount: 5 },
          { name: 'x', amount: -1 },
        ],
      },
    });
    expect(r?.merchant).toBe('بيت الجملة');
    expect(r?.total).toBe(1414.45);
    expect(r?.currency).toBe('EGP');
    expect(r?.items).toEqual([{ name: 'دجاج', amount: 172.8 }]);
    expect(r?.source).toBe('online');
  });

  it('rejects an answer without a total or without data', () => {
    expect(mapOnlineReceipt({ data: { merchant: 'x', items: [] } })).toBeNull();
    expect(mapOnlineReceipt(null)).toBeNull();
    expect(mapOnlineReceipt('nope')).toBeNull();
  });
});
