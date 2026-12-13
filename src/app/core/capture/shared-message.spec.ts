import { Account } from '../accounts/account.types';
import { matchAccount, parseSharedText } from './shared-message';

const acc = (id: string, hints: Account['matchHints'], extra: Partial<Account> = {}): Account => ({
  id, ownerUserId: 'u', name: id, kind: 'bank', currency: 'EGP', openingBalance: 0, isArchived: false, updatedAt: '', synced: 1, matchHints: hints, ...extra,
});
const p = { sender: 'CIB', last4: '5216', currency: 'EGP' };

describe('shared message', () => {
  it('finds the bank without a sender', () => {
    const r = parseSharedText('تم خصم مبلغ EGP 205.00  من بطاقة الخصم المباشر المنتهية بـ **5216 عند MY FAWRY في 12/12/26 12:09 ، الرصيد المتاح EGP 19722.57');
    expect(r?.sender).toBe('CIB');
    expect(r?.amount).toBe(205);
  });
  it('falls back to the generic reader for other banks and wallets', () => {
    const r = parseSharedText('You received 400 SAR from Sara', 'com.example.wallet');
    expect(r).toEqual(jasmine.objectContaining({ amount: 400, currency: 'SAR', type: 'income', sender: 'COM.EXAMPLE.WALLET' }));
  });
  it('does not let a notification pass as a bank, and marks generic results', () => {
    const bankText = 'تم خصم مبلغ EGP 205.00  من بطاقة الخصم المباشر المنتهية بـ **5216 عند MY FAWRY في 12/12/26 12:09 ، الرصيد المتاح EGP 19722.57';
    expect(parseSharedText(bankText, 'com.evil.app', true)?.generic).toBeTrue();
    expect(parseSharedText(bankText)?.generic).toBeUndefined();
    expect(parseSharedText(bankText, 'com.evil.app', true)?.last4).toBeUndefined();
  });
  it('returns null for text that is not a payment', () => {
    expect(parseSharedText('hello')).toBeNull();
  });
  it('matches by card digits', () => {
    expect(matchAccount([acc('a', { last4: ['5216'] }), acc('b', { last4: ['8204'] })], p)?.id).toBe('a');
  });
  it('does not guess when two accounts match or none does', () => {
    expect(matchAccount([acc('a', { last4: ['5216'] }), acc('b', { last4: ['5216'] })], p)).toBeNull();
    expect(matchAccount([acc('a', {})], p)).toBeNull();
  });
  it('falls back to the sender when the account has no digits', () => {
    expect(matchAccount([acc('a', { senderIds: ['cib'] })], p)?.id).toBe('a');
  });
  it('ignores accounts of another currency or deleted', () => {
    expect(matchAccount([acc('a', { last4: ['5216'] }, { currency: 'USD' }), acc('b', { last4: ['5216'] }, { deleted: true })], p)).toBeNull();
  });
});
