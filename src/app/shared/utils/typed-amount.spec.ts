import { typedAmount } from './typed-amount';

it('reads an amount the way a person writes it', () => {
  const read: [string, number | null][] = [
    ['1,250', 1250], ['1,250.5', 1250.5], ['12,5', 12.5], ['1.125', 1.125],
    ['٥٠', 50], ['١٬٢٥٠٫٥', 1250.5], [' 7 ', 7], ['', null], ['12abc', null], ['1.2.3', null],
  ];
  for (const [text, amount] of read) expect(typedAmount(text)).withContext(text).toBe(amount);
});
