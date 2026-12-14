import { buildExportRows } from 'src/app/modules/settings/export/export-data.util';

export interface DaySummary {
  /** Recorded transactions dated today, income and spending. */
  count: number;
  income: number;
  expense: number;
  /** The category that took the most spending, if anything was spent. */
  topCategory?: { name: string; total: number };
}

/** What was recorded on `now`'s calendar day (local time). */
export function buildDaySummary(
  expenses: unknown[],
  categories: unknown[],
  now: Date = new Date(),
  uncategorized = 'Uncategorized'
): DaySummary {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const rows = buildExportRows(expenses as any[], categories as any[], { start, end }, uncategorized);
  let income = 0;
  let expense = 0;
  const byCat = new Map<string, number>();
  for (const r of rows) {
    if (r.type === 'income') income += r.amount;
    else {
      expense += r.amount;
      byCat.set(r.category, (byCat.get(r.category) ?? 0) + r.amount);
    }
  }
  const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    count: rows.length,
    income: Math.round(income * 100) / 100,
    expense: Math.round(expense * 100) / 100,
    topCategory: top ? { name: top[0], total: Math.round(top[1] * 100) / 100 } : undefined,
  };
}

/** The next time the clock reads `hour`:00 — later today, or tomorrow if that has passed. */
export function nextSummaryTime(now: Date, hour: number): { at: Date; today: boolean } {
  const h = Math.min(23, Math.max(0, Math.trunc(hour)));
  const todayAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, 0, 0, 0);
  if (todayAt.getTime() > now.getTime()) return { at: todayAt, today: true };
  return { at: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, h, 0, 0, 0), today: false };
}
