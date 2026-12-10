import { nameSimilarity } from './receipt-known-items';
import { UNREADABLE_ITEM } from './receipt-parser';

/**
 * A small local dictionary of words common on Egyptian grocery, pharmacy and
 * household receipts. The reader on the device often gets one or two letters of
 * an item name wrong ("اطلفال", "جبله") or glues words together ("فريشب"); a
 * word that is not in the dictionary but is one or two letters from exactly one
 * word that is gets corrected, and a glued word that splits into dictionary
 * words is split. Words the dictionary does not know are left alone.
 */

const WORDS = `
لبن حليب زبادي زبادى رايب قشطة قشطه جبنة جبنه جبن رومي رومى فيتا شيدر موزاريلا كيري كريمي كريمى مثلثات مثلث ملح خفيف خفي
بيض بيضة ابيض ابيض اسمر زبدة زبده سمنة سمن مارجرين كريمة كريمه
لحم لحمة مفروم مستورد بقري بقرى بلدي بلدى كندوز ضأن كبدة كبده فراخ فرخة دجاج دجاجة صدور صدر ورك افخاذ اجنحة كفتة كفته برجر سجق سجك بسطرمة بسطرمه لانشون لانشيون
سمك بلطي بلطى جمبري جمبرى تونة تونه سردين مبروكة
خضار طماطم طماطة بطاطس بطاطا بصل احمر اسود ثوم خيار جزر فلفل رومي حار اخضر اصفر كوسة كوسه باذنجان باذنجان قرنبيط بروكلي كرنب كرنب خس جرجير بقدونس شبت كزبرة كسبر نعناع ملوخية ملوخيه بامية بامية فاصوليا بسلة بسله ذرة سبانخ كرفس ليمون ليمون
فاكهة تفاح موز برتقال يوسفي يوسفى مانجو عنب فراولة فراولة بطيخ شمام جوافة رمان خوخ مشمش كمثرى تمر بلح اناناس كيوي
ارز رز مكرونة مكرونه سباجتي معكرونة عدس فول حمص لوبيا فاصوليا دقيق سميد نشا شعرية برغل فريك قمح
زيت زيوت عباد ذرة زيتون خل صلصة صلصه كاتشب مايونيز مسطردة طحينة طحينه عسل مربى حلاوة حلاوه شوكولاتة شوكولاته نوتيلا
سكر ملح فلفل اسود كمون كركم قرفة قرفه هيل بهارات ينسون شاي كاكاو قهوة قهوه نسكافيه نسكافية بن
بسكويت بسكوت شيبسي شيبس كيك جاتوه بقسماط بقسماط عيش خبز توست رقاق فطير كرواسون كرواسون حلويات حلوى لبان علكة سوداني لب سوبر محمص محمص فول سوداني
مياه مياة ماء معدنية معدنيه صالة بيبسي بيبسى كولا سفن اب فانتا عصير عصائر مشروب مشروبات طاقة ريد بول شويبس
صابون شامبو بلسم معجون اسنان فرشاة منظف منظفات مسحوق غسيل ملطف جو سائل اطباق ديتول كلور ماية جافيل فلاش بريل فيري برسيل اريال تايد اومو
مناديل محارم ورق تواليت حفاضات حفاضات حفاظات اطفال بيبي بامبرز مولفيكس ببرز قطن
كوتون فوط صحية نسائية دايز اولويز
فيينا ويتا
اطفال رجالي حريمي ولادي بناتي شيرت تيشرت بنطلون جاكيت بلوزة قميص فستان جلباب عباية سجادة صلاة موديلات مسك اهل الجنة
علبة عبوة كيس زجاجة زجاجه كرتونة كرتونه باكو باكيت عبوه كيلو جرام لتر
فريش فريشة ماكس ديلوكس كلاسيك سوبر بالوزن كبير صغير وسط متوسط ممتاز عادي
جهينة جهينه المراعي المراعى بيتي بيتى دومتي دومتى لويا ايديال ليبتون ريتش ايزيس امريكانا قها حلواني الاسراء اندومي كوكا بيبسى شيبسي لارا ابو الولد بست دلتا نستله نستلة نيدو بيج ريفر كيري بوك ماجي كنور دينا فرحة هاينز بونجورنو الدوحة الدوحه مافا الوادي العربي العربى
شيبسي بسكويت
مكعبات مكعب شرائح مفروش شوربة شوربه ميكس فطيرة فطيره فطير ماكس
لبنيتا طبيعي حلاوة فيينا خفيف توست
`;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ً-ْـ]/g, '');

const ARABIC_WORD = /^[؀-ۿ]+$/;

/** normalised word -> word as written in the dictionary */
const LEXICON = new Map<string, string>();
for (const w of WORDS.split(/\s+/)) {
  if (w.length >= 2 && ARABIC_WORD.test(w) && !LEXICON.has(norm(w))) {
    LEXICON.set(norm(w), w);
  }
}
const KEYS = [...LEXICON.keys()];

/** Letters the reader mixes up (same shape, different dots). */
const CONFUSABLE = ['بتثني', 'جحخ', 'حعغ', 'دذ', 'رز', 'سش', 'صض', 'طظ', 'فق', 'يى', 'اأإآ', 'هة', 'لن', 'كل'];
const confusable = (x: string, y: string) =>
  CONFUSABLE.some((g) => g.includes(x) && g.includes(y));

/**
 * Edit distance where a swap costs 1 only between letters the reader confuses
 * (3 otherwise), and an added or dropped letter costs 1.
 */
function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      const sub = a[i - 1] === b[j - 1] ? 0 : confusable(a[i - 1], b[j - 1]) ? 1 : 3;
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + sub);
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** A vocabulary: normalised word -> word as written. */
export type Vocabulary = Map<string, string>;

/**
 * Words learned from what the online reader read for this person (trusted
 * names of items they really buy, in any shop). The built-in list is only a
 * seed; this is what makes the correction fit each person's own shopping.
 */
export function learnVocabulary(names: string[]): Vocabulary {
  const vocab: Vocabulary = new Map();
  for (const name of names) {
    for (const w of (name ?? '').split(/\s+/)) {
      if (w.length >= 3 && ARABIC_WORD.test(w) && !vocab.has(norm(w))) {
        vocab.set(norm(w), w);
      }
    }
  }
  return vocab;
}

const has = (n: string, extra?: Vocabulary) => LEXICON.has(n) || !!extra?.has(n);
const written = (n: string, extra?: Vocabulary) =>
  extra?.get(n) ?? LEXICON.get(n) ?? n;

/** Splits a glued word into known words (fewest pieces), or null. */
function segment(n: string, extra?: Vocabulary): string[] | null {
  const best: Array<string[] | null> = Array(n.length + 1).fill(null);
  best[0] = [];
  for (let end = 1; end <= n.length; end++) {
    for (let start = 0; start < end; start++) {
      const prev = best[start];
      if (!prev) continue;
      const piece = n.slice(start, end);
      if (piece.length < 3 || !has(piece, extra)) continue;
      if (!best[end] || prev.length + 1 < best[end]!.length) {
        best[end] = [...prev, piece];
      }
    }
  }
  return best[n.length] && best[n.length]!.length > 1 ? best[n.length] : null;
}

/** The closest known word, only when it is clearly the one. */
function closest(n: string, extra?: Vocabulary): string | undefined {
  if (n.length < 4) return undefined;
  const limit = n.length >= 8 ? 2 : 1;
  let bestKey: string | undefined;
  let bestD = limit + 1;
  let tie = false;
  const keys = extra ? [...KEYS, ...extra.keys()] : KEYS;
  for (const k of keys) {
    if (Math.abs(k.length - n.length) > limit || k.length < 4) continue;
    if (k.length !== n.length && n.length < 6) continue;
    const d = editDistance(n, k);
    if (d < bestD) {
      bestD = d;
      bestKey = k;
      tie = false;
    } else if (d === bestD && k !== bestKey) {
      tie = true;
    }
  }
  return bestKey && !tie && bestD <= limit ? written(bestKey, extra) : undefined;
}

export function correctWord(word: string, extra?: Vocabulary): string {
  if (!ARABIC_WORD.test(word) || word.length < 3) return word;
  const n = norm(word);
  if (has(n, extra)) return word;
  const pieces = n.length >= 6 ? segment(n, extra) : null;
  if (pieces) return pieces.map((p) => written(p, extra)).join(' ');
  return closest(n, extra) ?? word;
}

/** Corrects the words of an item name read on the device. */
export function correctItemName(name: string, extra?: Vocabulary): string {
  if (!name || name === UNREADABLE_ITEM) return name;
  const fixed = name
    .split(/\s+/)
    .map((w) => correctWord(w, extra))
    .join(' ');
  // never turn a name into something unrelated: it must stay recognisably itself
  return nameSimilarity(name, fixed) >= 0.6 ? fixed : name;
}
