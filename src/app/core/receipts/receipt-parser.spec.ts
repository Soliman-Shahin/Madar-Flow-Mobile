import { fixKnownNames, UNREADABLE_ITEM, splitQtyValue, fixOcrNumbers, normalizeDigits, parseAmount, parseReceipt } from './receipt-parser';

const NOW = new Date('2026-11-03T12:00:00Z');

describe('receipt parser', () => {
  describe('parseAmount', () => {
    it('reads the common separator styles', () => {
      expect(parseAmount('1,234.50')).toBe(1234.5);
      expect(parseAmount('1.234,50')).toBe(1234.5);
      expect(parseAmount('12,50')).toBe(12.5);
      expect(parseAmount('12.50')).toBe(12.5);
      expect(parseAmount('1,234')).toBe(1234);
      expect(parseAmount('1 234')).toBe(1234);
      expect(parseAmount('45000')).toBe(45000);
    });
    it('rejects text without digits', () => {
      expect(parseAmount('abc')).toBeNull();
    });
  });

  it('turns Arabic-Indic digits and decimal marks into Latin', () => {
    expect(normalizeDigits('٣٤٫٥٠')).toBe('34.50');
    expect(normalizeDigits('۱۲٬۳۴۵')).toBe('12,345');
  });

  it('reads an English supermarket receipt', () => {
    const r = parseReceipt(
      [
        'FRESH MARKET',
        'Tel: 0123456789',
        'Date: 03/11/2026 14:22',
        'Milk 1L            32.00',
        'Bread              10.00',
        'Cheese            58.50',
        'Subtotal         100.50',
        'VAT 14%           14.07',
        'TOTAL            114.57',
        'Cash             120.00',
        'Change             5.43',
      ].join('\n'),
      { now: NOW }
    );
    expect(r.total).toBe(114.57);
    expect(r.date).toBe('2026-11-03');
    expect(r.merchant).toBe('FRESH MARKET');
    expect(r.confidence.total).toBe('medium');
    expect(r.items.map((i) => i.name)).toEqual(['Milk 1L', 'Bread', 'Cheese']);
  });

  it('never takes tax, change or cash as the total', () => {
    const r = parseReceipt(
      ['Cafe Roma', 'Latte 55.00', 'Tax 7.70', 'Total 62.70', 'Cash 100.00', 'Change 37.30'].join('\n'),
      { now: NOW }
    );
    expect(r.total).toBe(62.7);
  });

  it('reads an Arabic receipt with Arabic-Indic digits', () => {
    const r = parseReceipt(
      [
        'سوبر ماركت النور',
        'التاريخ: ٠٣/١١/٢٠٢٦',
        'لبن ٣٢٫٠٠',
        'خبز ١٠٫٠٠',
        'الإجمالي ٤٢٫٠٠ جنيه',
        'المدفوع ٥٠٫٠٠',
        'الباقي ٨٫٠٠',
      ].join('\n'),
      { now: NOW }
    );
    expect(r.total).toBe(42);
    expect(r.date).toBe('2026-11-03');
    expect(r.merchant).toBe('سوبر ماركت النور');
    expect(r.currency).toBe('EGP');
  });

  it('never trusts Arabic-Indic digits read from a photo', () => {
    const text = ['سوبر ماركت', 'الإجمالي ٤٢٫٠٠'].join('\n');
    expect(parseReceipt(text, { now: NOW, source: 'offline' }).confidence.total).toBe('low');
    expect(parseReceipt(text, { now: NOW, source: 'online' }).confidence.total).not.toBe('low');
  });

  it('reads a crumpled Egyptian receipt as the device reader sees it', () => {
    // Real Tesseract output for a photographed receipt: noise tokens, a total
    // box that wraps ("المطلوب بعد" / "الخصم"), a phone number, and a
    // "remaining" figure that must not be taken for the total.
    const ocr = [
      '1',
      'ظ سنتر المجد 7',
      "س .ت :108211 ب.ض : 758-306-504 '",
      'Order. #:21214 Date. 2026/11/02',
      'ah Time. 21:09:26 الكاشير Cashler,',
      'إسم الصنف الكمية السعر القيمة',
      '| بلال شبشب رجالى ايفا 1 460.00 414.00',
      'الدولى كوتشى رجالى )1 1275.00 1147.50',
      'الدولى كوإتشى رجالى 1 1750.00 1575.00',
      'قبل الخصم 3485.00[ المطلوب بعد 3136.50 2',
      'عدد ese Ls ol 4 3 whol 31',
      '| عمولة Ino = 0.00 المتبقى 3.50',
      'الاستبدال خلال 30 بوم ol الفاتورة',
      'وتكون في حالتها الاصلية',
      'شبين الكوم - ش Goll حرب بجوار سيف للسياحة',
      'ا uy : 2322263/048',
    ].join('\n');
    const r = parseReceipt(ocr, { now: NOW });
    expect(r.total).toBe(3136.5);
    expect(r.merchant).toBe('سنتر المجد');
    expect(r.date).toBe('2026-11-02');
    expect(r.currency).toBeUndefined();
    expect(r.items.map((i) => i.amount)).toEqual([414, 1147.5, 1575]);
  });

  it('replaces an absurd total with the items sum, marked unsure', () => {
    const r = parseReceipt(
      ['Shop', 'Shirt 460.00 414.00', 'Shoes 1275.00 1147.50', 'Total 2322263'].join('\n'),
      { now: NOW }
    );
    expect(r.total).toBe(1561.5);
    expect(r.confidence.total).toBe('low');
  });

  it('never takes a phone number for the total when nothing else is found', () => {
    const r = parseReceipt(['Some Shop', 'Tel: 2322263/048', '010 1234 5678'].join('\n'), { now: NOW });
    expect(r.total).toBeUndefined();
  });

  it('finds an amount printed on the line under the word', () => {
    const r = parseReceipt(['Pharmacy 24', 'الإجمالي', '١٢٥٫٥٠'].join('\n'), { now: NOW });
    expect(r.total).toBe(125.5);
  });

  it('prefers an explicit grand total over a smaller total line', () => {
    const r = parseReceipt(
      ['Shop', 'Total items 3', 'Total 80.00', 'Grand Total 92.00'].join('\n'),
      { now: NOW }
    );
    expect(r.total).toBe(92);
    expect(r.confidence.total).toBe('high');
  });

  it('falls back to the largest plain amount, marked low confidence', () => {
    const r = parseReceipt(['Some Shop', 'Item A 10.00', 'Item B 25.00', 'Thank you', '35.00'].join('\n'), { now: NOW });
    expect(r.total).toBe(35);
    expect(r.confidence.total).toBe('low');
  });

  it('reads dates: day-first, ISO, and month names; rejects implausible ones', () => {
    expect(parseReceipt('x\n03/11/2026', { now: NOW }).date).toBe('2026-11-03');
    expect(parseReceipt('x\n2026-11-02', { now: NOW }).date).toBe('2026-11-02');
    expect(parseReceipt('x\n5 Oct 2026', { now: NOW }).date).toBe('2026-10-05');
    // month-first is only used when the "day" cannot be a month
    expect(parseReceipt('x\n10/25/2026', { now: NOW }).date).toBe('2026-10-25');
    // a date in the future is not a receipt date
    expect(parseReceipt('x\n11/25/2026', { now: NOW }).date).toBeUndefined();
    expect(parseReceipt('x\n01/01/2010', { now: NOW }).date).toBeUndefined();
  });

  it('returns empty fields instead of guessing on unreadable text', () => {
    const r = parseReceipt('~~ ..', { now: NOW });
    expect(r.total).toBeUndefined();
    expect(r.date).toBeUndefined();
    expect(r.confidence.total).toBe('low');
  });

  describe('fixOcrNumbers', () => {
    it('repairs letters read as digits inside prices', () => {
      expect(fixOcrNumbers('TOTAL 1O5.5O')).toBe('TOTAL 105.50');
      expect(fixOcrNumbers('Milk l2.OO')).toBe('Milk 12.00');
    });
    it('closes spaces around the decimal mark', () => {
      expect(fixOcrNumbers('Total 114 .57')).toBe('Total 114.57');
      expect(fixOcrNumbers('Total 114. 57')).toBe('Total 114.57');
    });
    it('leaves ordinary words alone', () => {
      expect(fixOcrNumbers('Boss Store SOLD')).toBe('Boss Store SOLD');
    });
    it('lets the parser read a total garbled by OCR', () => {
      const r = parseReceipt('Shop\nBread 12 .50\nGrand Total 1O2.5O\n', { now: NOW });
      expect(r.total).toBe(102.5);
    });
  });

  it('ignores a lone dollar sign and a stray dot in an Arabic shop name', () => {
    const r = parseReceipt('بيت .الجملة\nSHBEEN\nTotal 1414.45\nx $ y\n', { now: NOW });
    expect(r.merchant).toBe('بيت الجملة');
    expect(r.currency).toBeUndefined();
    expect(parseReceipt('Shop\nTotal $ 14.50\n', { now: NOW }).currency).toBe('USD');
  });

  it('finds EGP glued to digits and ignores a "$" that is not a price', () => {
    const r = parseReceipt('Shop\nلسعر وض EGP063\n13946 $C) x\nTotal 14.50\n', { now: NOW });
    expect(r.currency).toBe('EGP');
    expect(parseReceipt('Shop\n13946 $C)\nTotal 14.50\n', { now: NOW }).currency).toBeUndefined();
  });

  describe('Arabic item columns', () => {
    it('splits a quantity glued to its value using price x qty', () => {
      expect(splitQtyValue(135, '1.280172.80')).toEqual({ qty: 1.28, value: 172.8 });
      expect(splitQtyValue(144.5, '1144.50')).toEqual({ qty: 1, value: 144.5 });
      expect(splitQtyValue(32, '0.37812.10')).toEqual({ qty: 0.378, value: 12.1 });
      expect(splitQtyValue(20, '5.00')).toBeNull();
    });

    it('reads the items of a real hypermarket receipt as the device saw it', () => {
      const text = [
        'بيت .الجملة - شبينالكوم',
        'السهر الكميةالقيمة',
        ' مكحبات لهم ركبة ب541.95 0.966523.52',
        '5   خسم-26.03',
        ' دجاج ابيض فريش با 135.00 1.280172.80',
        ' يوسيفى سوبر gj sy thy  35.00  1.39448.79',
        ' بيك رلوز ميكس جبن 20.00     120.00',
        ' جزر سوبر بالوزن 29.00 1.34238.92',
        ' الم aa, الذهبييه   144.500      1144.50',
        ' بريل سائل اطباق ل 47.00     147.00',
        'كارت التمان:1414.45',
      ].join('\n');
      const r = parseReceipt(text, { now: NOW });
      expect(r.total).toBe(1414.45);
      const amounts = r.items.map((i) => i.amount);
      expect(amounts).toEqual([523.52, 172.8, 48.79, 20, 38.92, 144.5, 47]);
      expect(r.items[2].name).toBe('يوسيفى سوبر');
    });
  });

  it('fixes glued place names in the shop name', () => {
    expect(fixKnownNames('بيت الجملة - شبينالكوم')).toBe('بيت الجملة - شبين الكوم');
  });

  it('keeps an item with garbled or missing name when its amounts add up', () => {
    const text = [
      'بيت الجملة',
      ' aa  32.00 0.37812.10',
      ' ays GL 1 17.00      117.00',
      '  56.50     156.50',
      '  30.00 0.70621.18',
      'كارت التمان:1414.45',
    ].join('\n');
    const r = parseReceipt(text, { now: NOW });
    expect(r.items.map((i) => i.amount)).toEqual([12.1, 17, 56.5, 21.18]);
    expect(r.items.every((i) => i.name === UNREADABLE_ITEM)).toBeTrue();
  });

  it('reads the odd column layouts the online reader gets right', () => {
    const text = [
      'بيت الجملة',
      ' اللولوه ches احمر 110.00     P110.00',
      ' خيار سوبر 41.75   1.228 34.00',
      ' مافا كزبرة 34.00      2 17.00 4',
      'كارت التمان:1414.45',
    ].join('\n');
    const r = parseReceipt(text, { now: NOW });
    expect(r.items.map((i) => i.amount)).toEqual([110, 41.75, 34]);
  });

  it('takes the value of a weighed item whose unit price was not read', () => {
    const text = [
      'بيت الجملة',
      'دجا ج ابيض فريش با  1.280 172.80',
      'يوسفى سوبر بالوزن  1.394  48.79',
      'كارت التمان:221.59',
    ].join('\n');
    const r = parseReceipt(text, { now: NOW });
    expect(r.items.map((i) => i.amount)).toEqual([172.8, 48.79]);
  });

  it('keeps an item whose quantity was misread but value repeats the price', () => {
    const text = [
      'بيت الجملة',
      'شبت  17.00  5  17.00',
      'جزر سوبر  29.00  1.342  38.92',
      'كارت التمان:55.92',
    ].join('\n');
    const r = parseReceipt(text, { now: NOW });
    expect(r.items.map((i) => i.amount)).toEqual([17, 38.92]);
  });

  it('does not list the payment line as an item', () => {
    const text = [
      'بيت الجملة',
      'جزر سوبر  29.00  1.342  38.92',
      'شبت  17.00  1  17.00',
      'لبن  20.00  1  20.00',
      'كارت النمان  75.92',
    ].join('\n');
    const r = parseReceipt(text, { now: NOW, source: 'offline' });
    expect(r.items.length).toBe(3);
    expect(r.total).toBe(75.92);
  });

  it('reads a right-to-left table: price, then the name, then the quantity', () => {
    const lines = [
      'EL DEMSHKY',
      'الدمشقي باريس',
      '2026/12/01 10:14:55',
      'السعر            المنتج الكمية',
      'EGP 245.00       وجبه شرائج شاورما لحمه 1',
      '00,EGP 245        الإجمالي',
      'EGP 190.00         الدفع',
      'EGP 55.00          الدفعCash',
      'عدد المنتجات1',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.merchant).toBe('EL DEMSHKY');
    expect(r.total).toBe(245);
    expect(r.items).toEqual([{ name: 'وجبه شرائج شاورما لحمه', amount: 245 }]);
  });

  it('skips noisy first lines for the merchant and totals the payment after discounts', () => {
    const lines = [
      '2xK*            MAKY',
      'GHALLAB',
      'Date: 19-11-2026 21:40',
      'Total quantity Price',
      '600.00 600.00   1     Description IRON SAM',
      '600.00            Gross salas',
      '115.00            Items dlscounts',
      '115.00            Total discounts',
      '0.00',
      '485.00            Cash',
      '485.00            Pald amount Bank',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.merchant).toBe('GHALLAB');
    expect(r.total).toBe(485);
    expect(r.items).toEqual([{ name: 'IRON SAM', amount: 600 }]);
  });

  it('survives a misread price column and logo noise (phone reading)', () => {
    const lines = [
      'KXA*',
      '1            XNKX',
      'GHALLAB',
      'Date : 19-11-2026 21:40',
      'Total  Prlce quantity   Description',
      '609.00 600.00    1        IRON SAM',
      '600.00',
      '115.00            Gross salas',
      '115.00            Items dlscounts Total dlecounts',
      '0.00',
      '485.00            Cash',
      '485.00            Bank',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.merchant).toBe('GHALLAB');
    expect(r.total).toBe(485);
    expect(r.items).toEqual([{ name: 'IRON SAM', amount: 600 }]);
  });

  it('reads a price-first row whose quantity was read as a letter', () => {
    const lines = [
      'EL DEMSHKY',
      'السعر            المنتج الكمية',
      'EGP 245.00       وجبه شرائح شاورما لحمه Y',
      '00,EGP 245         الإجمالي',
      'EGP 190.00          الدفعisa٧',
      'EGP 55.00           الدفعCash',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.items).toEqual([{ name: 'وجبه شرائح شاورما لحمه', amount: 245 }]);
  });

  it('joins the lines of a wrapped item name and drops the part number', () => {
    const lines = [
      'GHALLAB',
      'Total  Prlce quantity   Description',
      '609.00 600.00    1        IRON SAM',
      'S25ultra ecreen',
      '5322454010          protactor- HD',
      'Part number',
      '600.00            Gross salas',
      '485.00            Cash',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.items).toEqual([
      { name: 'IRON SAM S25ultra ecreen protactor- HD', amount: 600 },
    ]);
  });

  it('reads a Saudi restaurant slip: Latin names after the price, SR currency', () => {
    const lines = [
      'رقم خدمة العملاء',
      'Site No. 12805',
      'KFC- KSA Manakha',
      'Simplified Tax Invoice',
      '05/11/2026            3:57 PM',
      '43.00            Mighty Combo M',
      'Mighty Original',
      'Medium Fries',
      '5.00            Sweet Chilli Sauce',
      'Order Type: Take Out',
      '41.74          )VAT-Exclusive(SubTotal',
      '6.26            VAT 15%',
      '48.00            Take Out Total Take Out Total',
      'SR500.00            Cash',
      'SR 452.00            Change',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.merchant).toBe('KFC- KSA Manakha');
    expect(r.currency).toBe('SAR');
    expect(r.total).toBe(48);
    expect(r.date).toBe('2026-11-05');
    expect(r.items.map((x) => x.amount)).toEqual([43, 5]);
  });

  it('skips an unreadable logo line and reads SR. as the Saudi riyal (phone reading)', () => {
    const lines = [
      'KAC SENSG',
      'E',
      'N',
      'رقم خدمة العملاء111١92002',
      'Site No. i2805',
      'KFC KSA Manakha',
      'Simplified Tax Invoice',
      '05/11/2026            3:57 PM',
      '43.00            Mighty Combo M',
      '48.00            Take Out Total',
      'SR.500.00            Cash',
      'SR.452.00            Change',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.merchant).toBe('KFC KSA Manakha');
    expect(r.currency).toBe('SAR');
  });

  it('does not list the net sales or service lines of a restaurant check as items', () => {
    const lines = [
      'at الا',
      'Din-In',
      'صفيحة لحم بالطماطم   92.10',
      'طبق حمص كبير   30.71',
      'Net Sales            123.00',
      'Service 12%            14.76',
      'Tax            18.00',
      'Min. Charge            0.00',
      'TOTAL DUE      155.76',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.items.map((x) => x.amount)).toEqual([92.1, 30.71]);
    expect(r.total).toBe(155.76);
    expect(r.merchant).toBeUndefined();
  });

  const clothes = [
    'الهدي و النور',
    'اسم الصنف الكمية السعر القيمة',
    'سبينر شيرت اطفال حرير 1 790.00 671.50',
    'اهل الجنة مسك 12 12.00 122.40',
    'النور سجادة صلاة موديلات 10 115.00 977.50',
    'قبل الخصم 2084.00',
  ];

  it('takes the payable figure when the total was read before the discount', () => {
    const text = [...clothes, 'المطلوب بعد الخصم 1771.40', 'قيمة الخصم 312.60'].join('\n');
    expect(parseReceipt(text, { now: NOW, source: 'offline' }).total).toBe(1771.4);
  });

  it('explains the total by a printed discount even when the payable figure was missed', () => {
    const text = [...clothes, 'اجمالي 2084.00', 'قيمة الخصم 312.60', 'المتبقي 0.60'].join('\n');
    expect(parseReceipt(text, { now: NOW, source: 'offline' }).total).toBe(1771.4);
  });

  it('keeps a quantity-one row with a stray digit and drops the credit-card payment line', () => {
    const lines = [
      'بيت الجملة شبين الكوم',
      'لحم مفروم مستورد 1.002 325.65',
      'ابو الولد جبنه مث ٥ 1 94.00',
      'ريتش بيك بقسماط م 1 30.00',
      'عدد الأصناف 3 القيمة المستحقة 450.65',
      'كارن التمان 450.65',
      'الباقي 0.00',
    ];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.items.map((x) => x.amount)).toEqual([325.65, 94, 30]);
    expect(r.total).toBe(450.65);
  });

  it('keeps a shop name followed by a dash and the city on the next line', () => {
    const lines = ['بيت الجملة', '-', 'شبين الكوم', 'الصنف الكمية السعر', 'لبن 1 20.00', 'كارت التمان 20.00'];
    const r = parseReceipt(lines.join('\n'), { now: NOW, source: 'offline' });
    expect(r.merchant).toBe('بيت الجملة');
  });
});
