import { normalizeSpeech } from './voice-numbers';

export interface CategoryLike {
  _id?: string;
  _clientId?: string;
  title: string;
  type?: string;
}

/**
 * Everyday words, grouped by what they usually mean, with the names a category of that kind
 * goes by. A guess from these is only a suggestion: the person sees it in the form and can change it.
 */
const GROUPS: { words: string[]; titles: string[] }[] = [
  { words: ['قهوه', 'كوفي', 'كافيه', 'نسكافيه', 'شاي', 'coffee', 'cafe', 'tea', 'latte'], titles: ['coffee', 'cafe', 'قهوه', 'كافيه', 'كوفي'] },
  {
    words: ['اكل', 'غدا', 'عشا', 'فطار', 'مطعم', 'شاورما', 'بيتزا', 'برجر', 'سوبرماركت', 'خضار', 'فاكهه', 'عيش', 'لبن', 'جبنه', 'بقاله', 'هايبر', 'food', 'lunch', 'dinner', 'breakfast', 'restaurant', 'groceries', 'grocery'],
    titles: ['foods', 'food', 'groceries', 'restaurants', 'اكل', 'طعام', 'مطاعم', 'اكل وشرب'],
  },
  { words: ['بنزين', 'موقف', 'اوبر', 'كريم', 'مواصلات', 'تاكسي', 'ميكانيكي', 'عربيه', 'سيارتي', 'gas', 'fuel', 'uber', 'taxi', 'parking'], titles: ['car', 'transport', 'transportation', 'عربيه', 'سياره', 'مواصلات'] },
  { words: ['هدوم', 'ملابس', 'جزمه', 'بنطلون', 'قميص', 'clothes', 'shoes'], titles: ['clothes', 'clothing', 'shopping', 'ملابس', 'هدوم'] },
  { words: ['دكتور', 'دوا', 'صيدليه', 'علاج', 'كشف', 'تحاليل', 'doctor', 'pharmacy', 'medicine'], titles: ['health', 'medical', 'صحه', 'علاج', 'صيدليه'] },
  { words: ['ايجار', 'بيت', 'منزل', 'مياه', 'غاز', 'rent'], titles: ['home', 'house', 'rent', 'بيت', 'منزل', 'ايجار'] },
  { words: ['هديه', 'عيديه', 'gift'], titles: ['gifts', 'gift', 'هدايا', 'هديه'] },
  { words: ['كهربا', 'كهرباء', 'نور', 'electricity'], titles: ['electric', 'electricity', 'bills', 'كهرباء', 'فواتير'] },
  { words: ['موبايل', 'رصيد', 'باقه', 'انترنت', 'فودافون', 'اورنج', 'اتصالات', 'mobile', 'internet'], titles: ['mobile', 'phone', 'internet', 'موبايل', 'انترنت'] },
];

const norm = (s: string) => normalizeSpeech(s);

/** A spoken word with its "ال", "و", "ب" or "ل" front taken off ("الكهرباء" -> "كهرباه"). */
function stems(word: string): string[] {
  const out = [word];
  if (word.length > 3 && word.startsWith('ال')) out.push(word.slice(2));
  if (word.length > 3 && /^[وبل]/.test(word)) {
    out.push(word.slice(1));
    if (word.length > 5 && word.slice(1).startsWith('ال')) out.push(word.slice(3));
  }
  return out;
}

const NORM_GROUPS = GROUPS.map((g) => ({ words: g.words.map(norm), titles: g.titles.map(norm) }));
const wordHits = (spoken: string, known: string): boolean =>
  spoken === known || (known.length >= 3 && spoken.length > known.length && spoken.startsWith(known) && spoken.length - known.length <= 2);

/**
 * The category the person most likely means, or null. A category whose name is in what was said
 * wins; then a word group (coffee, food, car ...) pointing at a category of that kind. null when unsure.
 */
export function suggestCategory<T extends CategoryLike>(description: string, categories: T[], type: 'income' | 'outcome'): T | null {
  const text = norm(description);
  if (!text) return null;
  const words = text.split(' ').flatMap(stems);
  const pool = categories.filter((c) => (c.type || 'outcome') === type);

  const byName = pool.find((c) => {
    const title = norm(c.title);
    return title.length >= 2 && (text.includes(title) || words.some((w) => w.length >= 3 && title.includes(w)));
  });
  if (byName) return byName;

  for (const g of NORM_GROUPS) {
    if (!words.some((w) => g.words.some((k) => wordHits(w, k)))) continue;
    const hit = pool.find((c) => g.titles.includes(norm(c.title)));
    if (hit) return hit;
  }
  return null;
}
