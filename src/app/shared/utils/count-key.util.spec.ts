import { countKey } from './count-key.util';

describe('countKey', () => {
  it('picks the Arabic plural form for the number', () => {
    expect([1, 2, 3, 10, 11, 50, 100, 103, 0].map((n) => countKey('X', n).slice(2))).toEqual(
      ['COUNT_ONE', 'COUNT_TWO', 'COUNT_OTHER', 'COUNT_OTHER', 'COUNT_MANY', 'COUNT_MANY', 'COUNT_MANY', 'COUNT_OTHER', 'COUNT_MANY']
    );
  });
});
