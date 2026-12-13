import { CaptureItem } from './capture.types';
import { sourceName } from './capture-labels';

const item = (over: Partial<CaptureItem>): CaptureItem => ({
  id: 'x', ownerUserId: 'u', origin: 'share', fingerprint: 'f', amount: 1, currency: 'EGP', type: 'outcome', occurredAt: '', state: 'pending', createdAt: '', ...over,
});

describe('sourceName', () => {
  it('names a bank from its sender, without the card digits', () => {
    expect(sourceName(item({ sender: 'FAISAL BANK 0244' }))).toBe('Faisal Bank');
    expect(sourceName(item({ sender: 'CIB 8204' }))).toBe('CIB');
  });
  it('uses the app name for a notification', () => {
    expect(sourceName(item({ sender: 'COM.EGYPTIANBANKS.INSTAPAY', title: 'انستاباي' }))).toBe('انستاباي');
  });
  it('falls back to the package tail, then to nothing', () => {
    expect(sourceName(item({ sender: 'COM.EXAMPLE.WALLET' }))).toBe('WALLET');
    expect(sourceName(item({}))).toBe('');
  });
});
