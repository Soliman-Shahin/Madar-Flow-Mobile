import { ReceiptPrefsService } from 'src/app/core/receipts/receipt-prefs.service';
import { ReceiptScanService } from 'src/app/core/receipts/receipt-scan.service';
import { ConnectionService } from 'src/app/core/services/connection.service';
import { VaultService } from 'src/app/core/vault/vault.service';
import { VoiceEntryService, VoiceError } from 'src/app/core/voice/voice-entry.service';
import { bare, settle, stub } from 'src/testing/bare';
import { ConsentSheetComponent } from './prompt-sheets/consent-sheet.component';
import { ReceiptScanComponent } from './receipt-scan/receipt-scan.component';
import { VoiceSheetComponent } from './voice-sheet/voice-sheet.component';

describe('ReceiptScanComponent', () => {
  const read = { extraction: { total: 10, currency: 'USD', merchant: 'Shop' } };
  function open() {
    const scanner = { onlineReady: async () => true, scan: jasmine.createSpy().and.callFake(async (_: any, on: any) => { on.onStage('reading'); on.onProgress(0.5); return read; }) };
    const prefs = { onlineReading: null as string | null };
    const vault = { refreshPrices: jasmine.createSpy().and.resolveTo({ usdPer: { USD: 1, KWD: 0.3 } }) };
    const x = bare(ReceiptScanComponent, [stub(ReceiptScanService, scanner), stub(ReceiptPrefsService, prefs), stub(ConnectionService, { isOnline: () => true }), stub(VaultService, vault)], { currency: 'kwd' });
    const amounts: number[] = [];
    x.c.convertedAmount.subscribe((n) => amounts.push(n));
    return { ...x, scanner, prefs, vault, amounts, pick: () => x.c.onFile({ target: { files: [new File(['x'], 'r.png')], value: 'x' } } as any) };
  }

  it('asks once before sending a picture, reads it, and converts the total both ways', async () => {
    const { c, alert, prefs, vault, amounts, pick, scanner } = open();
    alert.answers = [{ role: 'device' }];
    const seen: any[] = [];
    c.scanned.subscribe((r) => seen.push(r));
    await Promise.all([pick(), pick()]);
    expect([scanner.scan.calls.count(), prefs.onlineReading, seen, c.currencyMismatch, c.stageKey]).toEqual([1, 'off', [read as any], true, 'RECEIPT.READING_DEVICE']);
    await pick();
    expect(alert.opened.length).toBe(1);
    await c.convert();
    c.undoConvert();
    expect([amounts, c.converted]).toEqual([[3, 10], null]);
    vault.refreshPrices.and.resolveTo(null);
    await c.convert();
    expect([c.convertError, c.converting, amounts.length]).toEqual([true, false, 2]);
    c.clear();
    expect([c.result, c.convertError]).toEqual([null, false]);
  });

  it('says when nothing could be read', async () => {
    const { c, scanner, pick, sheet } = open();
    scanner.scan.and.resolveTo({ extraction: {} });
    await pick();
    expect([c.error, c.result, c.busy]).toEqual(['RECEIPT.NOT_FOUND', null, false]);
    scanner.scan.and.rejectWith(new Error());
    await pick();
    expect(c.error).toBe('RECEIPT.FAILED');
    sheet.answers = [{ press: 'RECEIPT.TAKE_PHOTO' }, { press: 'RECEIPT.FROM_GALLERY' }];
    await c.openPicker();
    await c.openPicker();
    expect(sheet.opened.length).toBe(2);
  });
});

describe('VoiceSheetComponent', () => {
  function open(consent: boolean) {
    const voice = { consentBodyKey: () => 'k', hasConsent: () => consent, giveConsent: jasmine.createSpy(), prepare: async () => undefined, listen: jasmine.createSpy().and.resolveTo(['tea 5']), stop: jasmine.createSpy().and.resolveTo() };
    const x = bare(VoiceSheetComponent, [stub(VoiceEntryService, voice)]);
    x.c.ngOnInit();
    return { ...x, voice };
  }
  it('listens only after consent and hands over what it heard', async () => {
    const { c, voice, modal } = open(false);
    expect([c.state, voice.listen.calls.count()]).toEqual(['consent', 0]);
    c.agree();
    await settle();
    expect(voice.giveConsent).toHaveBeenCalled();
    expect(modal.dismissed).toEqual([[{ matches: ['tea 5'] }, 'heard']]);
  });
  it('offers another try when it did not catch the words, and lets go of the microphone', async () => {
    const { c, voice, modal } = open(true);
    voice.listen.and.rejectWith(new VoiceError('nomatch'));
    c.retry();
    await settle();
    expect([c.state, c.canRetry, c.messageKey]).toEqual(['failed', true, 'VOICE.NO_MATCH']);
    voice.listen.and.rejectWith(new VoiceError('denied'));
    c.retry();
    await settle();
    expect([c.canRetry, c.messageKey]).toEqual([false, 'VOICE.DENIED']);
    c.cancel();
    expect(voice.stop).toHaveBeenCalled();
    expect(modal.dismissed[modal.dismissed.length - 1]).toEqual([null, 'cancel']);
  });
});

describe('ConsentSheetComponent', () => {
  it('hands back the answer', () => {
    const { c, modal } = bare(ConsentSheetComponent);
    c.answer(true); c.answer(false);
    expect(modal.dismissed).toEqual([[true, 'answer'], [false, 'answer']]);
  });
});
