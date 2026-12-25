export const digitsOnly = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

/** An amount as a person types it, in Arabic or Latin digits, or null when it is not a number. */
export function typedAmount(text: string): number | null {
  let raw = digitsOnly(text).replace(/[\s٬]/g, '').replace('٫', '.').replace('−', '-');
  // "1,000" is a thousand, as the app itself writes it; any other single comma is a decimal one
  if (/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(raw)) raw = raw.replace(/,/g, '');
  else raw = raw.replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(raw) ? Number(raw) : null;
}
