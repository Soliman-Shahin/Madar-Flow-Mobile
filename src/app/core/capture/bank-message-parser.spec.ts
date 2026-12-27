import { parseBankMessage, toNewCapture } from './bank-message-parser';

const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi).toISOString();

describe('parseBankMessage', () => {
  it('hands the quoted balance on to the inbox item', () => {
    const p = parseBankMessage('CIB', 'يرجى العلم انه تم تنفيذ عملية شراء لحظي من حسابك المنتهي بـ ********8204 بمبلغ 214.29 جم من شحن موبايل برقم مرجعي 610a29bf بتاريخ 2026-12-10 16:15 الرصيد المتاح 24454.1 جم للمزيد، برجاء الاتصال بـ 19666.')!;
    expect(toNewCapture(p, 'a1').balance).toBe(24454.1);
  });
  it('CIB instant purchase', () => {
    const p = parseBankMessage('CIB', 'يرجى العلم انه تم تنفيذ عملية شراء لحظي من حسابك المنتهي بـ ********8204 بمبلغ 214.29 جم من شحن موبايل برقم مرجعي 610a29bf بتاريخ 2026-12-10 16:15 الرصيد المتاح 24454.1 جم للمزيد، برجاء الاتصال بـ 19666.');
    expect(p).toEqual({ sender: 'CIB', kind: 'purchase', type: 'outcome', last4: '8204', amount: 214.29, currency: 'EGP', title: 'شحن موبايل', reference: '610a29bf', occurredAt: at(2026, 12, 10, 16, 15), balance: 24454.1 });
  });
  it('CIB instant transfer out and in', () => {
    const out = parseBankMessage('CIB', 'يرجى العلم انه تم تنفيذ تحويل لحظي بمبلغ 880.00 جم من حسابك المنتهي بـ ********8204 برقم مرجعي f0fb8987 بتاريخ 2026-12-13 00:24 للمزيد، برجاء الاتصال بـ 19666');
    expect(out).toEqual(jasmine.objectContaining({ type: 'outcome', kind: 'transfer', amount: 880, reference: 'f0fb8987', occurredAt: at(2026, 12, 13, 0, 24) }));
    const inn = parseBankMessage('CIB', 'يرجى العلم انه تم تنفيذ تحويل لحظي بمبلغ 400.00 جم إلى حسابك المنتهي بـ ********8204 من [SENDER NAME] برقم مرجعي eb6528e8 بتاريخ 2026-12-09 00:51 للمزيد، برجاء الاتصال بـ 19666');
    expect(inn).toEqual(jasmine.objectContaining({ type: 'income', amount: 400, title: '[SENDER NAME]', last4: '8204' }));
  });
  it('CIB debit card purchase (DD/MM/YY) and ATM withdrawal', () => {
    const buy = parseBankMessage('CIB', 'تم خصم مبلغ EGP 307.24  من بطاقة الخصم المباشر المنتهية بـ **5216 عند Talabat في 11/12/26 02:05 ، الرصيد المتاح EGP 23932.57');
    expect(buy).toEqual(jasmine.objectContaining({ kind: 'purchase', amount: 307.24, title: 'Talabat', last4: '5216', balance: 23932.57, occurredAt: at(2026, 12, 11, 2, 5) }));
    const atm = parseBankMessage('CIB', 'تم سحب مبلغ EGP 4000.00  من بطاقة الخصم المباشر المنتهية بـ **5216 من [ATM LOCATION] في 11/12/26 13:57 ، الرصيد المتاح EGP 19927.57');
    expect(atm).toEqual(jasmine.objectContaining({ kind: 'atm', amount: 4000, balance: 19927.57 }));
    expect(atm!.title).toBeUndefined();
  });
  it('CIB credit card, EGP and foreign currency, without a balance', () => {
    const egp = parseBankMessage('CIB', 'Your credit card ending with#6248 was charged for EGP 1050.00 at CHILL OUT - SHE on 12/12/26  at 14:43. Card available limit is EGP  99055.10. For more details, please visit https://cib.eg/mb');
    expect(egp).toEqual(jasmine.objectContaining({ amount: 1050, currency: 'EGP', title: 'CHILL OUT - SHE', last4: '6248', occurredAt: at(2026, 12, 12, 14, 43) }));
    expect(egp!.balance).toBeUndefined();
    expect(toNewCapture(egp!).available).toBe(99055.1);
    const usd = parseBankMessage('CIB', 'Your credit card #6248 was charged for USD 5.23 at RAILWAY on 09/12/26  at 17:17. Available limit is  100105.58 and the available international limit to use is EGP 151626');
    expect(usd).toEqual(jasmine.objectContaining({ amount: 5.23, currency: 'USD', title: 'RAILWAY', available: 100105.58 }));
    const short = parseBankMessage('CIB', 'Your credit card #6248 was charged for USD 5.23 at RAILWAY on 09/12/26  at 17:17.');
    expect([short?.amount, short?.available]).toEqual([5.23, undefined]);
  });
  it('Faisal Bank card withdrawal and IPN transfer, with missing spaces', () => {
    const w = parseBankMessage('FAISAL BANK', 'تمت عملية سحب بمبلغ700.00 EGPبطاقة0033** في27/11/26-02:22 رصيدك الحالي68.12للإستفسار19851');
    expect(w).toEqual(jasmine.objectContaining({ kind: 'atm', amount: 700, currency: 'EGP', balance: 68.12, occurredAt: at(2026, 11, 27, 2, 22) }));
    const t = parseBankMessage('faisal bank', 'تم تحويل IPN من حسابكم رقم 0244 بمبلغ680.00 جم رقم مرجعي 242602445817 في27/11/26-14:07 للإستفسار19851');
    expect(t).toEqual(jasmine.objectContaining({ kind: 'transfer', type: 'outcome', amount: 680, last4: '0244', reference: '242602445817' }));
  });
  it('reads the newer CIB date written day-month-year', () => {
    const p = parseBankMessage('CIB', 'يرجى العلم انه تم تنفيذ تحويل لحظي بمبلغ 100.00 جم إلى حسابك المنتهي بـ ********8204 من سليمانسامي برقم مرجعي 075aa82c بتاريخ 13-12-2026 20:26 للمزيد، برجاء الاتصال بـ 19666');
    expect(p).toEqual(jasmine.objectContaining({ type: 'income', amount: 100, last4: '8204', reference: '075aa82c', occurredAt: at(2026, 12, 13, 20, 26) }));
  });
  it('returns null for unknown senders and unrecognised text', () => {
    expect(parseBankMessage('SOMEONE', 'تم خصم مبلغ EGP 5.00')).toBeNull();
    expect(parseBankMessage('CIB', 'Your OTP is 123456')).toBeNull();
  });
});
