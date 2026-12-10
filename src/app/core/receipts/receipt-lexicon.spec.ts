import { correctItemName, correctWord, learnVocabulary } from './receipt-lexicon';

describe('receipt lexicon', () => {
  it('fixes one wrong letter in a known word', () => {
    expect(correctWord('اطلفال')).toBe('اطفال');
    expect(correctWord('جبله')).toBe('جبنة');
    expect(correctWord('بقسماطم')).toBe('بقسماط');
  });

  it('leaves known words and unknown words alone', () => {
    expect(correctWord('زبادي')).toBe('زبادي');
    expect(correctWord('زبادى')).toBe('زبادى');
    expect(correctWord('xyz')).toBe('xyz');
    expect(correctWord('كزبرة')).toBe('كزبرة');
    expect(correctWord('سبينر')).toBe('سبينر');
  });

  it('splits words glued together by the reader', () => {
    expect(correctWord('ابيضفريش')).toBe('ابيض فريش');
  });

  it('corrects item names word by word and keeps them recognisable', () => {
    expect(correctItemName('جبله رومى وسط بال')).toBe('جبنة رومى وسط بال');
    expect(correctItemName('سبينر شيرت اطلفال محير')).toContain('اطفال');
    expect(correctItemName('Whi 30.00')).toBe('Whi 30.00');
  });

  it('does not rename correct words that are only near another word', () => {
    expect(correctItemName('بيك رولز ميكس جبن')).toBe('بيك رولز ميكس جبن');
    expect(correctItemName('فطيرة سجق كيري')).toBe('فطيرة سجق كيري');
    expect(correctItemName('بيل فرامل حلفى')).toBe('بيل فرامل حلفى');
  });

  it('learns the words of items the online reader read, so any shop works', () => {
    const vocab = learnVocabulary(['بريل سائل اطباق', 'حاجة غريبة تماما', 'x']);
    expect(correctWord('غريتة', vocab)).toBe('غريبة');
    expect(correctItemName('بريل سائن اطباق', vocab)).toBe('بريل سائل اطباق');
    // without that vocabulary nothing is guessed
    expect(correctWord('غريتة')).toBe('غريتة');
  });

  it('knows the extra seed words', () => {
    expect(correctWord('طبيع')).toBe('طبيع'); // too short a neighbour: left alone
    expect(correctItemName('لبنيتا زبادي طبيعي')).toBe('لبنيتا زبادي طبيعي');
  });
});
