import { parseGenericPayment } from './generic-payment-parser';

describe('parseGenericPayment', () => {
  it('reads a debit in English and skips the balance', () => {
    expect(parseGenericPayment('Your card was charged EGP 307.24 at Talabat. Available balance EGP 23932.57')).toEqual({ amount: 307.24, currency: 'EGP', type: 'outcome' });
  });
  it('reads money received', () => {
    expect(parseGenericPayment('You received 1,250.00 SAR from Ahmed')).toEqual({ amount: 1250, currency: 'SAR', type: 'income' });
  });
  it('reads symbols and thousands separators', () => {
    expect(parseGenericPayment('You paid $1,234.50 to Netflix')).toEqual({ amount: 1234.5, currency: 'USD', type: 'outcome' });
    expect(parseGenericPayment('Purchase of 12,50 € at Lidl')).toEqual({ amount: 12.5, currency: 'EUR', type: 'outcome' });
  });
  it('reads Arabic text and Arabic digits', () => {
    expect(parseGenericPayment('تم خصم مبلغ ٢٠٥٫٥٠ جم من حسابك')).toEqual({ amount: 205.5, currency: 'EGP', type: 'outcome' });
    expect(parseGenericPayment('تم استلام 400 جنيه من محمد')).toEqual({ amount: 400, currency: 'EGP', type: 'income' });
  });
  it('does not guess the direction', () => {
    expect(parseGenericPayment('Transaction of EGP 100.00 completed')).toBeNull();
    expect(parseGenericPayment('You paid EGP 100 and received EGP 100 cashback')).toBeNull();
  });
  it('ignores codes, offers and text without an amount', () => {
    expect(parseGenericPayment('Your OTP is 123456. Do not share. Paid EGP 50')).toBeNull();
    expect(parseGenericPayment('Get 20% off, spent more than EGP 500')).toBeNull();
    expect(parseGenericPayment('Your order was paid')).toBeNull();
    expect(parseGenericPayment('')).toBeNull();
  });
  it('never returns an amount that is only a balance or limit', () => {
    expect(parseGenericPayment('Debit alert. Balance: EGP 500.00')).toBeNull();
  });
});
