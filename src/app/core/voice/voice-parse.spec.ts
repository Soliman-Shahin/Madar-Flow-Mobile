import { bestVoiceEntry, parseVoiceEntry } from './voice-parse';
import { suggestCategory } from './voice-category';
import { findSpokenAmount, normalizeSpeech, splitPricePrefix } from './voice-numbers';

const amountOf = (s: string) => parseVoiceEntry(s).amount;

describe('amounts said in words and digits', () => {
  it('reads digits, Arabic-Indic digits and decimals', () => {
    expect(amountOf('صرفت 50 على قهوة')).toBe(50);
    expect(amountOf('صرفت ٧٥ جنيه على بنزين')).toBe(75);
    expect(amountOf('دفعت 12.5 جنيه')).toBe(12.5);
    expect(amountOf('دفعت 12,5 جنيه')).toBe(12.5);
    expect(amountOf('دفعت 1,500 جنيه')).toBe(1500);
  });

  it('reads Egyptian number words', () => {
    expect(amountOf('صرفت خمسين جنيه')).toBe(50);
    expect(amountOf('دفعت ميتين جنيه')).toBe(200);
    expect(amountOf('دفعت ميتين وخمسين جنيه')).toBe(250);
    expect(amountOf('دفعت تلتميه وخمسه وعشرين جنيه')).toBe(325);
    expect(amountOf('دفعت الف جنيه')).toBe(1000);
    expect(amountOf('دفعت الف وخمسميه جنيه')).toBe(1500);
    expect(amountOf('دفعت الفين وميتين جنيه')).toBe(2200);
    expect(amountOf('دفعت تلات تلاف جنيه')).toBe(3000);
    expect(amountOf('دفعت 5 الاف جنيه')).toBe(5000);
    expect(amountOf('دفعت عشرين الف جنيه')).toBe(20000);
    expect(amountOf('دفعت حداشر جنيه')).toBe(11);
  });

  it('reads halves ("وخمسين ونص")', () => {
    expect(amountOf('دفعت خمسين ونص جنيه')).toBe(50.5);
    expect(amountOf('دفعت عشره ونص')).toBe(10.5);
  });

  it('reads English', () => {
    expect(amountOf('I spent fifty on coffee')).toBe(50);
    expect(amountOf('paid two hundred and fifty pounds for fuel')).toBe(250);
    expect(amountOf('spent one thousand five hundred on rent')).toBe(1500);
    expect(amountOf('I spent 40 on lunch')).toBe(40);
  });

  it('takes the price when other numbers are said', () => {
    expect(amountOf('اشتريت 3 كيلو بطاطس ب 20 جنيه')).toBe(20);
    expect(amountOf('اشتريت بطاطس بعشرين جنيه')).toBe(20);
  });

  it('does not take water or a lady for a hundred or a six', () => {
    expect(amountOf('اشتريت ميه ب خمسه جنيه')).toBe(5);
    expect(amountOf('اشتريت ميه بخمسه')).toBe(5);
  });

  it('finds nothing when no amount was said', () => {
    expect(amountOf('اشتريت قهوه')).toBeNull();
    expect(amountOf('')).toBeNull();
  });
});

describe('what was said, besides the amount', () => {
  it('drops the verb, the amount and the currency, and keeps what it was for', () => {
    expect(parseVoiceEntry('صرفت 50 جنيه على قهوة')).toEqual({ amount: 50, type: 'outcome', description: 'قهوه' });
    expect(parseVoiceEntry('اشتريت لبن ب 30 جنيه').description).toBe('لبن');
    expect(parseVoiceEntry('دفعت 200 في بنزين').description).toBe('بنزين');
    expect(parseVoiceEntry('I spent 40 on lunch')).toEqual({ amount: 40, type: 'outcome', description: 'lunch' });
  });

  it('leaves the description empty when nothing else was said', () => {
    expect(parseVoiceEntry('صرفت 50 جنيه').description).toBe('');
  });

  it('knows money that came in', () => {
    expect(parseVoiceEntry('قبضت 5000 جنيه').type).toBe('income');
    expect(parseVoiceEntry('استلمت مرتب 45000').type).toBe('income');
    expect(parseVoiceEntry('جالي 300 جنيه من احمد')).toEqual({ amount: 300, type: 'income', description: 'احمد' });
    expect(parseVoiceEntry('I received 200 from Ahmed').type).toBe('income');
    expect(parseVoiceEntry('صرفت 50').type).toBe('outcome');
    expect(parseVoiceEntry('50 قهوه').type).toBe('outcome');
  });

  it('keeps a long description short', () => {
    expect(parseVoiceEntry('صرفت 10 على ' + 'كلمه '.repeat(30)).description.length).toBeLessThanOrEqual(60);
  });
});

describe('the recogniser gives several guesses', () => {
  it('uses the first one that has an amount', () => {
    expect(bestVoiceEntry(['صرفت على قهوة', 'صرفت 50 على قهوة'])?.amount).toBe(50);
  });
  it('falls back to the first guess when none has an amount', () => {
    expect(bestVoiceEntry(['اشتريت قهوه', 'اشتريت كوفي'])?.description).toBe('قهوه');
    expect(bestVoiceEntry([])).toBeNull();
    expect(bestVoiceEntry(['   '])).toBeNull();
  });
});

describe('suggesting a category', () => {
  const cats = [
    { _id: '1', title: 'Coffee', type: 'outcome' },
    { _id: '2', title: 'Foods', type: 'outcome' },
    { _id: '3', title: 'Car', type: 'outcome' },
    { _id: '4', title: 'Salary', type: 'income' },
    { _id: '5', title: 'مواصلات', type: 'outcome' },
  ];
  it('matches a category named in what was said', () => {
    expect(suggestCategory('coffee with Ahmed', cats, 'outcome')?._id).toBe('1');
    expect(suggestCategory('مواصلات الشغل', cats, 'outcome')?._id).toBe('5');
  });
  it('maps everyday Arabic words to the usual category names', () => {
    expect(suggestCategory('قهوه', cats, 'outcome')?._id).toBe('1');
    expect(suggestCategory('غدا', cats, 'outcome')?._id).toBe('2');
    expect(suggestCategory('بنزين', cats, 'outcome')?._id).toBe('3');
  });
  it('stays quiet when unsure, and keeps income and spending apart', () => {
    expect(suggestCategory('حاجه غريبه', cats, 'outcome')).toBeNull();
    expect(suggestCategory('', cats, 'outcome')).toBeNull();
    expect(suggestCategory('قهوه', cats, 'income')).toBeNull();
  });
});

describe('number helpers', () => {
  it('normalises Arabic spellings', () => {
    expect(normalizeSpeech('خَمسة وعشرين  جنيهٌ')).toBe('خمسه وعشرين جنيه');
    expect(normalizeSpeech('٥٠')).toBe('50');
  });
  it('splits the price prefix', () => {
    expect(splitPricePrefix(['بخمسين', 'جنيه'])).toEqual(['ب', 'خمسين', 'جنيه']);
    expect(splitPricePrefix(['ب50'])).toEqual(['ب', '50']);
    expect(splitPricePrefix(['بنزين'])).toEqual(['بنزين']);
  });
  it('gives the place of the amount', () => {
    expect(findSpokenAmount(['صرفت', '50', 'جنيه'])).toEqual({ value: 50, from: 1, length: 1 });
  });

  it('reads thousands spoken as one word', () => {
    expect(parseVoiceEntry('قبضت خمستلاف').amount).toBe(5000);
    expect(parseVoiceEntry('قبضت تلاتلاف جنيه').amount).toBe(3000);
    expect(parseVoiceEntry('دفعت اربعتلاف ايجار').amount).toBe(4000);
    expect(parseVoiceEntry('قبضت خمستلاف').type).toBe('income');
  });

  it('finds a category from a word with "ال" or a suffix', () => {
    const cats = [{ _id: 'e', title: 'Electric', type: 'outcome' }, { _id: 'f', title: 'Foods', type: 'outcome' }];
    expect(suggestCategory('الكهرباء', cats, 'outcome')?._id).toBe('e');
    expect(suggestCategory('عشاء', cats, 'outcome')?._id).toBe('f');
    expect(suggestCategory('حاجة غريبة', cats, 'outcome')).toBeNull();
  });
});
