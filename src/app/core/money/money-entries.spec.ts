import { entriesFromRecords } from './money-entries';

const cats = [
  { _id: 'pay', type: 'income' },
  { _id: 'food', type: 'outcome' },
  { _id: 'srv', _clientId: 'offline_cat1', type: 'income' },
];

describe('entriesFromRecords', () => {
  it('reads the type from the category, however the record refers to it', () => {
    const { entries } = entriesFromRecords(
      [
        { amount: 100, category: 'pay', accountId: 'a' },
        { amount: '40', category: 'food', accountId: 'a' },
        { amount: 7, category: { _id: 'pay', type: 'income' }, accountId: 'a' },
        { amount: 5, category: 'offline_cat1', accountId: 'a' },
        { amount: 9, category: 'missing', accountId: 'a' },
      ],
      cats
    );
    expect(entries.map((e) => e.type)).toEqual(['income', 'outcome', 'income', 'income', 'outcome']);
    expect(entries[1].amount).toBe(40);
  });

  it('counts the live records with no account, with their net effect', () => {
    const { unlinked } = entriesFromRecords(
      [
        { amount: 1000, category: 'pay' },
        { amount: 250.5, category: 'food' },
        { amount: 80, category: 'food', accountId: 'a' },
        { amount: 999, category: 'food', _isDeleted: true },
      ],
      cats
    );
    expect(unlinked).toEqual({ count: 2, net: 749.5 });
  });

  it('keeps deleted records marked so a balance ignores them', () => {
    const { entries } = entriesFromRecords([{ amount: 5, category: 'food', accountId: 'a', _isDeleted: true }], cats);
    expect(entries[0].isDeleted).toBeTrue();
  });
});
