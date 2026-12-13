import { merchantKey } from './merchant-key';

describe('merchantKey', () => {
  it('treats the same merchant written differently as one', () => {
    expect(merchantKey('Carrefour Maadi 123')).toBe('carrefour maadi');
    expect(merchantKey('CARREFOUR - MAADI #45')).toBe('carrefour maadi');
  });
  it('works with Arabic names and Arabic digits', () => {
    expect(merchantKey('كارفور ٢٣')).toBe('كارفور');
  });
  it('keeps only the first two words', () => {
    expect(merchantKey('Talabat Egypt Cairo Branch')).toBe('talabat egypt');
  });
  it('gives nothing for empty, tiny or number-only text', () => {
    expect(merchantKey(undefined)).toBeNull();
    expect(merchantKey('')).toBeNull();
    expect(merchantKey('A1')).toBeNull();
    expect(merchantKey('12345')).toBeNull();
  });
});
