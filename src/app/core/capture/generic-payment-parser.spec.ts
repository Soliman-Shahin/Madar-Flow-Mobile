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
  it('takes the money, not a card, terminal or balance figure next to it', () => {
    const paid = (amount: number) => ({ amount, currency: 'EGP', type: 'outcome' as const });
    expect(parseGenericPayment('Purchase at POS 1234 of EGP 50.00')).toEqual(paid(50));
    expect(parseGenericPayment('Your card 5216 EGP 307.24 was debited')).toEqual(paid(307.24));
    expect(parseGenericPayment('Your balance is EGP 900.00 after you paid EGP 50.00')).toEqual(paid(50));
    expect(parseGenericPayment('رصيدك الحالي 500 جم بعد خصم 50 جم')).toEqual(paid(50));
    expect(parseGenericPayment('تم خصم 50 جنيه 12/12/2026')).toEqual(paid(50));
  });
  it('ignores payments that did not happen or are only asked for', () => {
    for (const text of ['Your purchase of EGP 500.00 at Noon was declined', 'Payment of EGP 90 failed', 'You have an unpaid bill of EGP 300', 'Your payment of EGP 300 is due on 5 Dec', 'تم رفض عملية شراء بمبلغ 500 جنيه', 'يرجى دفع فاتورة بمبلغ 300 جنيه'])
      expect(parseGenericPayment(text)).withContext(text).toBeNull();
  });
  it('still reads a payment whose message ends with advice or a card bill', () => {
    expect(parseGenericPayment('تم خصم 50 جنيه، إذا لم تتم العملية بواسطتك اتصل بنا')?.amount).toBe(50);
    expect(parseGenericPayment('تم خصم 50 جنيه من بطاقتك، المبلغ المستحق 900 جنيه')?.amount).toBe(50);
  });
  it('reads a transfer into the account as money in, and one out of it as money out', () => {
    expect(parseGenericPayment('EGP 500 was transferred to your account')?.type).toBe('income');
    expect(parseGenericPayment('تم تحويل 500 جنيه إلى حسابك')?.type).toBe('income');
    expect(parseGenericPayment('تم تحويل 500 جنيه من حسابك إلى أحمد')?.type).toBe('outcome');
  });
  it('reads paying off a credit card as that, not as income or spending', () => {
    for (const [text, type] of [
      ['Payment of EGP 500.00 received on your credit card ending 1234', 'income'],
      ['Thank you for your payment of EGP 500 to your credit card **1234', 'income'],
      ['EGP 500.00 was credited to your credit card ending with 1234', 'income'],
      ['Your credit card #1234 payment of EGP 500.00 has been received. Available limit EGP 9,500.00', 'income'],
      ['EGP 500 received towards your credit card ending 1234', 'income'],
      ['Your account was debited EGP 500 for credit card payment', 'outcome'],
      ['تم سداد مبلغ 500 جنيه لبطاقتك الائتمانية المنتهية بـ 1234', 'income'],
      ['تم استلام سداد بمبلغ 500 جم على بطاقتك الائتمانية المنتهية بـ **1234', 'income'],
      ['تم إيداع مبلغ 500 جم في بطاقتك الائتمانية المنتهية بـ 1234', 'income'],
      ['تم خصم 500 جم من حسابك لسداد بطاقة الائتمان', 'outcome'],
    ] as const)
      expect(parseGenericPayment(text)).withContext(text).toEqual({ amount: 500, currency: 'EGP', type, cardPayment: true });
  });
  it('does not take buying with a credit card, a refund or a statement for paying the card', () => {
    for (const text of [
      'Your credit card was charged EGP 500 at Noon',
      'You paid EGP 500 to Noon with your credit card',
      'Purchase of EGP 500 on your credit card ending 1234',
      'EGP 500 refund credited to your credit card',
      'Your credit card statement is ready, minimum payment EGP 500',
      'تم سداد فاتورة فودافون بمبلغ 500 جم ببطاقتك الائتمانية',
      'تم دفع 500 جم من بطاقتك الائتمانية لدى نون',
      'تم خصم 500 جم من بطاقتك الائتمانية عند نون',
      'تم استرداد مبلغ 500 جم على بطاقتك الائتمانية من نون',
    ])
      expect(parseGenericPayment(text)?.cardPayment).withContext(text).toBeUndefined();
  });
  it('never returns an amount that is only a balance or limit', () => {
    expect(parseGenericPayment('Debit alert. Balance: EGP 500.00')).toBeNull();
  });
});
