import { parseBankMessage } from './bank-message-parser';
import { isSmsApp, splitSmsNotification } from './sms-notification';

const CIB = 'يرجى العلم انه تم تنفيذ عملية شراء لحظي من حسابك المنتهي بـ ********8204 بمبلغ 214.29 جم من شحن موبايل برقم مرجعي 610a29bf بتاريخ 2026-12-10 16:15 الرصيد المتاح 24454.1 جم للمزيد، برجاء الاتصال بـ 19666.';

describe('sms-notification', () => {
  it('knows the system messages apps and nothing else', () => {
    expect(isSmsApp('com.google.android.apps.messaging')).toBeTrue();
    expect(isSmsApp('COM.GOOGLE.ANDROID.APPS.MESSAGING')).toBeTrue();
    expect(isSmsApp('com.evil.cib')).toBeFalse();
    expect(isSmsApp(undefined)).toBeFalse();
  });

  it('takes the sender from the first line and the message from the rest', () => {
    const r = splitSmsNotification(`CIB\n${CIB}`, 'com.google.android.apps.messaging')!;
    expect(r.sender).toBe('CIB');
    expect(parseBankMessage(r.sender, r.body)?.amount).toBe(214.29);
  });

  it('does not trust a title from any other app', () => {
    expect(splitSmsNotification(`CIB\n${CIB}`, 'com.evil.app')).toBeNull();
  });

  it('gives up when there is no sender line or it is not a sender', () => {
    expect(splitSmsNotification(CIB, 'com.google.android.apps.messaging')).toBeNull();
    expect(splitSmsNotification(`${'x'.repeat(60)}\n${CIB}`, 'com.google.android.apps.messaging')).toBeNull();
  });
});
