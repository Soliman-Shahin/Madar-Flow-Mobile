import { ReceiptExtraction } from './receipt.types';

/**
 * Turns the server reader's answer into a ReceiptExtraction. Null when the
 * answer is unusable or has no total (it helps nobody then).
 */
export function mapOnlineReceipt(res: any): ReceiptExtraction | null {
  const data = res?.data ?? res;
  if (!data || typeof data !== 'object') return null;
  const total = Number(data.total);
  const items = Array.isArray(data.items) ? data.items : [];
  const extraction: ReceiptExtraction = {
    merchant:
      typeof data.merchant === 'string' && data.merchant.trim()
        ? data.merchant.trim().slice(0, 60)
        : undefined,
    date:
      typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
        ? data.date
        : undefined,
    total: Number.isFinite(total) && total > 0 ? total : undefined,
    currency:
      typeof data.currency === 'string' && /^[A-Za-z]{3}$/.test(data.currency)
        ? data.currency.toUpperCase()
        : undefined,
    items: items
      .map((i: any) => ({
        name: String(i?.name ?? '').slice(0, 60),
        amount: Number(i?.amount),
      }))
      .filter((i: any) => i.name && Number.isFinite(i.amount) && i.amount > 0)
      .slice(0, 40),
    confidence: {
      total: Number.isFinite(total) && total > 0 ? 'high' : 'low',
      date: data.date ? 'high' : 'low',
      merchant: data.merchant ? 'high' : 'low',
    },
    source: 'online',
    rawText: '',
  };
  return extraction.total ? extraction : null;
}
