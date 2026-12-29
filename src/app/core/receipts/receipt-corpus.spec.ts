import { boxesToText } from './paddle-text';
import { looksLikeReceipt, parseReceipt } from './receipt-parser';
import {
  BAIT_BOXES,
  DEMSHKY_BOXES,
  GHALLAB_BOXES,
  KFC_BOXES,
} from './receipt-corpus.fixtures';

/**
 * Regression corpus: the real OCR boxes of receipts of different shops and
 * layouts (Arabic supermarket, right-to-left restaurant, English electronics
 * with discounts, Saudi fast food). Each must keep reading right. Add a new
 * fixture here whenever a receipt shows a new layout.
 */
describe('receipt corpus (boxes -> text -> parser)', () => {
  const read = (boxes: Parameters<typeof boxesToText>[0]) =>
    parseReceipt(boxesToText(boxes), { source: 'offline' });

  it('tells a receipt from a photo of something else', () => {
    for (const boxes of [BAIT_BOXES, DEMSHKY_BOXES, GHALLAB_BOXES, KFC_BOXES])
      expect(looksLikeReceipt(boxesToText(boxes))).toBeTrue();
    expect(looksLikeReceipt('Emergency calls only OS CG)\n7 19\nWed, Dec 29\n14')).toBeFalse();
    // what the phone's reader made of that lock screen: an icon came out as "$"
    expect(looksLikeReceipt('8:24calls only   $ A   100\n)rgency calls only OS CG   X\n7\n19\n Dec 28,Mon\nSwioe up-to unlock\nتحويل شعيرات القطط إلي مجوهرات تذكارية')).toBeFalse();
    expect(looksLikeReceipt('KOSHK\nWater 10 EGP')).toBeTrue();
    expect(looksLikeReceipt('مياه ١٠ جنيه')).toBeTrue();
  });

  it('Arabic supermarket: 18 items and the card total', () => {
    const r = read(BAIT_BOXES);
    expect(r.merchant).toContain('الجملة');
    expect(r.total).toBe(1414.45);
    expect(r.currency).toBe('EGP');
    expect(r.items.length).toBe(18);
    expect(r.items.reduce((a, i) => a + i.amount, 0)).toBeCloseTo(1459.7, 1);
  });

  it('right-to-left restaurant slip: one item, total 245', () => {
    const r = read(DEMSHKY_BOXES);
    expect(r.merchant).toBe('EL DEMSHKY');
    expect(r.total).toBe(245);
    expect(r.currency).toBe('EGP');
    expect(r.items.map((i) => i.amount)).toEqual([245]);
  });

  it('English electronics slip: payment after discounts, wrapped name', () => {
    const r = read(GHALLAB_BOXES);
    expect(r.merchant).toBe('GHALLAB');
    expect(r.total).toBe(485);
    expect(r.items.length).toBe(1);
    expect(r.items[0].amount).toBe(600);
    expect(r.items[0].name).toContain('IRON SAM');
  });

  it('Saudi fast food slip: SAR, two items', () => {
    const r = read(KFC_BOXES);
    expect(r.merchant).toContain('KFC');
    expect(r.total).toBe(48);
    expect(r.currency).toBe('SAR');
    expect(r.items.map((i) => i.amount)).toEqual([43, 5]);
  });
});
