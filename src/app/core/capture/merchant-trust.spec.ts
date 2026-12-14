import { afterConfirm, isTrusted } from './merchant-trust';

describe('merchant trust', () => {
  it('counts confirmations with the same category and remembers the largest amount', () => {
    let h = afterConfirm(undefined, 'food', 80);
    expect(h).toEqual({ category: 'food', confirms: 1, maxAmount: 80 });
    h = afterConfirm(h, 'food', 120);
    h = afterConfirm(h, 'food', 60);
    expect(h).toEqual({ category: 'food', confirms: 3, maxAmount: 120 });
  });

  it('starts over when the category changes', () => {
    const h = afterConfirm({ category: 'food', confirms: 5, maxAmount: 200 }, 'fun', 50);
    expect(h).toEqual({ category: 'fun', confirms: 1, maxAmount: 50 });
  });

  it('trusts only after enough confirmations', () => {
    expect(isTrusted({ category: 'food', confirms: 2, maxAmount: 100 }, 90)).toBeFalse();
    expect(isTrusted({ category: 'food', confirms: 3, maxAmount: 100 }, 90)).toBeTrue();
  });

  it('sends an unusually large payment to review', () => {
    const h = { category: 'food', confirms: 4, maxAmount: 100 };
    expect(isTrusted(h, 150)).toBeTrue();
    expect(isTrusted(h, 151)).toBeFalse();
  });

  it('never trusts without history or with a bad amount', () => {
    expect(isTrusted(undefined, 10)).toBeFalse();
    expect(isTrusted({ category: 'a', confirms: 9, maxAmount: 100 }, 0)).toBeFalse();
    expect(isTrusted({ category: 'a', confirms: 9 }, 10)).toBeFalse();
  });

  it('old memories without counts are not trusted', () => {
    expect(isTrusted({ category: 'a' }, 10)).toBeFalse();
  });
});
