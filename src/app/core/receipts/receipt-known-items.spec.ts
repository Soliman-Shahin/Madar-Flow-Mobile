import { nameSimilarity, refineItems } from './receipt-known-items';
import { UNREADABLE_ITEM } from './receipt-parser';

describe('refineItems', () => {
  const known = [
    { name: 'دجاج ابيض فريش', amount: 172.8 },
    { name: 'البيضه الذهبيه', amount: 144.5 },
    { name: 'بيك رولز ميكس جبن', amount: 20 },
    { name: 'بيك رولز زبدة وتوم', amount: 20 },
    { name: 'بست فريش كوسه حشو', amount: 56.5 },
    { name: 'خيار سوبر', amount: 41.75 },
    { name: 'اللؤلؤة بصل احمر', amount: 110 },
  ];

  it('rates alike names high and different ones low', () => {
    expect(nameSimilarity('بيك رلوز ميكس جبن', 'بيك رولز ميكس جبن')).toBeGreaterThan(0.8);
    expect(nameSimilarity('خيار سوبر', 'ماما كرنب')).toBeLessThan(0.4);
  });

  it('names unreadable items by their price and fixes garbled names', () => {
    const out = refineItems(
      [
        { name: 'دجاج ابيض فريش با', amount: 172.8 },
        { name: 'الم الذهبييه', amount: 144.5 },
        { name: UNREADABLE_ITEM, amount: 56.5 },
        { name: UNREADABLE_ITEM, amount: 41.75 },
        { name: 'اللولوه احمر', amount: 110 },
      ],
      known
    );
    expect(out.map((i) => i.name)).toEqual([
      'دجاج ابيض فريش',
      'البيضه الذهبيه',
      'بست فريش كوسه حشو',
      'خيار سوبر',
      'اللؤلؤة بصل احمر',
    ]);
  });

  it('undoes a quantity glued in front of a known price', () => {
    const out = refineItems([{ name: 'بيكرولز زبدة وتو', amount: 120 }], known);
    expect(out[0]).toEqual({ name: 'بيك رولز زبدة وتوم', amount: 20 });
  });

  it('keeps an item that matches nothing known', () => {
    const item = { name: 'منتج جديد تماما', amount: 99.9 };
    expect(refineItems([item], known)).toEqual([item]);
    expect(refineItems([item], [])).toEqual([item]);
  });

  it('corrects a badly garbled name when its price is unique on both sides', () => {
    const known = [
      { name: 'مافا كزبرة', amount: 34 },
      { name: 'اللؤلؤة بصل احمر', amount: 110 },
      { name: 'جزر سوبر', amount: 38.92 },
    ];
    const out = refineItems(
      [
        { name: 'كسبر اق', amount: 34 },
        { name: 'اللرلو', amount: 110 },
        { name: 'جزر سوبر بالوزن', amount: 38.92 },
      ],
      known
    );
    expect(out.map((i) => i.name)).toEqual([
      'مافا كزبرة',
      'اللؤلؤة بصل احمر',
      'جزر سوبر',
    ]);
  });

  it('does not take another product name by price when the line reads as a known one', () => {
    const known = [
      { name: 'لبن جهينة', amount: 20 },
      { name: 'جبنة رومي', amount: 55 },
    ];
    const out = refineItems([{ name: 'جبنة رومي ٥٠٠', amount: 20 }], known);
    expect(out[0]).toEqual({ name: 'جبنة رومي', amount: 20 });
  });
});
