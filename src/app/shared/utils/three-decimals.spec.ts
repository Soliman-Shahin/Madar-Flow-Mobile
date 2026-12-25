import { Account } from 'src/app/core/accounts/account.types';
import { accountBalance, roundMoney } from 'src/app/core/accounts/account-balance';
import { parseReceipt } from 'src/app/core/receipts/receipt-parser';
import { toCsv } from 'src/app/modules/settings/export/export-data.util';
import { moneyDecimals } from './currencies';
import { formatCurrency } from './currency.util';
import { formatMoney } from './money-format.util';

describe('three-decimal currencies', () => {
  it('knows which currencies have three decimals', () => {
    for (const c of ['KWD', 'BHD', 'OMR', 'JOD', 'TND', 'kwd']) expect(moneyDecimals(c)).withContext(c).toBe(3);
    for (const c of ['EGP', 'USD', '', null, undefined]) expect(moneyDecimals(c)).withContext(String(c)).toBe(2);
  });

  it('shows the third digit for them, and two digits for the others', () => {
    expect(formatMoney(1234.565, { currency: 'KWD' })).toBe('1,234.565 KWD');
    expect(formatMoney(5, { currency: 'KWD' })).toBe('5.000 KWD');
    expect(formatMoney(1234.5, { currency: 'EGP' })).toBe('1,234.50 EGP');
    expect(formatMoney(1.005)).toBe('1.005');
    expect(formatMoney(1.5)).toBe('1.50');
    expect(formatCurrency(1.255, 'KWD', 'en-US')).toContain('1.255');
    expect(formatCurrency(1.25, 'USD', 'en-US')).toBe('$1.25');
  });

  it('keeps every fils in a balance', () => {
    const account = { id: 'a', openingBalance: 10.005 } as Account;
    const spent = Array.from({ length: 3 }, () => ({ accountId: 'a', amount: 1.115, type: 'outcome' as const }));
    expect(accountBalance(account, spent)).toBe(6.66);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(1.23456, 2)).toBe(1.23);
  });

  it('exports the third digit only when there is one', () => {
    const labels = { date: 'd', type: 't', category: 'c', description: 'n', amount: 'a', income: 'i', expense: 'e' };
    const row = (amount: number) => ({ date: '2026-12-01', type: 'outcome', category: 'x', description: 'y', amount }) as any;
    const csv = toCsv([row(1.255), row(1.1), row(33.33)], labels);
    expect(csv).toContain(',1.255');
    expect(csv).toMatch(/,1\.10\r\n/);
    expect(csv).toMatch(/,33\.33\r\n/);
  });

  it('reads 1.250 on a Kuwaiti receipt as one dinar and a quarter', () => {
    const r = parseReceipt(
      ['AL SALAM MARKET', 'Date: 03/11/2026', 'Milk 1L     1.250', 'Bread       0.350', 'Cheese      2.175', 'TOTAL KWD   3.775'].join('\n'),
      { now: new Date(2026, 10, 10) }
    );
    expect(r.total).toBe(3.775);
    expect(r.currency).toBe('KWD');
    expect(r.date).toBe('2026-11-03');
    expect(r.items.map((i) => i.amount)).toEqual([1.25, 0.35, 2.175]);
    expect(r.rawText).toContain('1.250');
  });

  it('reads thousands of dinars, and leaves 1.250 in pounds a thousand', () => {
    expect(parseReceipt('SHOP\nTOTAL KWD 1,234.500').total).toBe(1234.5);
    expect(parseReceipt('SHOP\nTOTAL EGP 1.250').total).toBe(1250);
  });
});
