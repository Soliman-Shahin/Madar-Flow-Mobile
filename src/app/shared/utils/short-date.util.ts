/** Day, short month and year in the app language, Western digits. */
export function shortDate(date: Date, lang?: string): string {
  return new Intl.DateTimeFormat(lang || 'en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    numberingSystem: 'latn',
  }).format(date);
}
