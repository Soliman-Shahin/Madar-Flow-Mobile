export function startOfMonth(year: number, month: number): Date {
  // month is 1-12
  return new Date(year, month - 1, 1, 0, 0, 0, 0);
}

export function endOfMonth(year: number, month: number): Date {
  // end is exclusive end-of-month timestamp
  return new Date(year, month, 1, 0, 0, 0, 0);
}

export function formatMonthYear(
  year: number,
  month: number,
  locale = navigator?.language || 'en-US'
): string {
  const d = new Date(year, month - 1, 1);
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
  }).format(d);
}

/** When a record was made; one the server has not seen yet only has its time on this device. */
export function recordedAt(r: any): number {
  return new Date(r?.createdAt ?? r?._lastModified ?? 0).getTime() || 0;
}

/** Newest day first. A record keeps a day, not a time, so those of one day go by when they were made. */
export function newestFirst(a: any, b: any): number {
  return new Date(b.date).getTime() - new Date(a.date).getTime() || recordedAt(b) - recordedAt(a);
}
