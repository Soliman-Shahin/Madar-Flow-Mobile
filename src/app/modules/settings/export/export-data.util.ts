import { localDateKey } from 'src/app/shared/utils/ledger-day.util';
import { roundMoney } from 'src/app/core/accounts/account-balance';

export type ExportPeriod =
  | 'this-month'
  | 'last-month'
  | 'last-3-months'
  | 'this-year'
  | 'all';

export interface ExportRow {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  type: 'income' | 'expense';
  category: string;
  description: string;
  /** Positive magnitude, as stored. */
  amount: number;
  /** Name of the account it belongs to; empty when none. */
  account?: string;
  /** How it got here: manual, receipt, notification, ... */
  source?: string;
}

export interface DateRange {
  /** Inclusive local start of day, or null for no lower bound. */
  start: Date | null;
  /** Exclusive local end, or null for no upper bound. */
  end: Date | null;
}

export interface CategoryTotal {
  category: string;
  total: number;
  share: number;
}

export interface MonthTotal {
  /** YYYY-MM */
  month: string;
  income: number;
  expense: number;
}

export interface AccountTotal {
  /** Empty for records that belong to no account. */
  account: string;
  income: number;
  expense: number;
}

export interface ExportSummary {
  count: number;
  income: number;
  expense: number;
  net: number;
  /** Expense totals, largest first. */
  expenseByCategory: CategoryTotal[];
  /** Chronological. */
  byMonth: MonthTotal[];
  /** Per account, largest total first. Empty when no record belongs to an account. */
  byAccount: AccountTotal[];
}

interface RawCategory {
  _id?: string;
  _clientId?: string;
  title?: string;
  type?: string;
  _isDeleted?: boolean;
}

interface RawExpense {
  _id?: string;
  description?: string;
  amount?: number | string;
  category?: RawCategory | string | null;
  accountId?: string;
  source?: string;
  date?: Date | string;
  _isDeleted?: boolean;
}

/** Resolve a period to a [start, end) range in local time. */
export function periodRange(
  period: ExportPeriod,
  now: Date = new Date()
): DateRange {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (period) {
    case 'this-month':
      return { start: new Date(y, m, 1), end: new Date(y, m + 1, 1) };
    case 'last-month':
      return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
    case 'last-3-months':
      return { start: new Date(y, m - 2, 1), end: new Date(y, m + 1, 1) };
    case 'this-year':
      return { start: new Date(y, 0, 1), end: new Date(y + 1, 0, 1) };
    default:
      return { start: null, end: null };
  }
}

/**
 * Join stored expenses with their categories into flat export rows.
 * Deleted rows and rows without a usable date or amount are skipped; the
 * result is sorted newest first.
 */
export function buildExportRows(
  expenses: RawExpense[],
  categories: RawCategory[],
  range: DateRange = { start: null, end: null },
  uncategorizedLabel = 'Uncategorized',
  accountNames: ReadonlyMap<string, string> = new Map()
): ExportRow[] {
  const byId = new Map<string, RawCategory>();
  // Deleted categories stay in: their records still need the name, and the type that says income.
  for (const c of categories) {
    if (c._id) byId.set(String(c._id), c);
    if (c._clientId) byId.set(String(c._clientId), c);
  }

  const rows: ExportRow[] = [];
  for (const e of expenses) {
    if (e._isDeleted) continue;
    const when = e.date ? new Date(e.date) : null;
    const amount = Number(e.amount);
    if (!when || isNaN(when.getTime()) || !isFinite(amount)) continue;
    if (range.start && when < range.start) continue;
    if (range.end && when >= range.end) continue;

    const ref = e.category;
    // The copy inside a record keeps the name the category had then: the category itself wins.
    const copy = ref && typeof ref === 'object' ? ref : undefined;
    const cat = byId.get(String(copy ? copy._id ?? copy._clientId : ref ?? '')) ?? copy;
    rows.push({
      date: localDateKey(when),
      type: cat?.type === 'income' ? 'income' : 'expense',
      category: (cat?.title ?? '').trim() || uncategorizedLabel,
      description: (e.description ?? '').trim(),
      amount,
      account: e.accountId ? accountNames.get(e.accountId) ?? '' : '',
      source: e.source ?? 'manual',
    });
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return rows;
}

/** The first rows, with everything after them added up in a last one, so a short table still sums to the total. */
export function topWithRest<T>(rows: T[], max: number, merge: (rest: T[]) => T): T[] {
  return rows.length <= max ? rows : [...rows.slice(0, max - 1), merge(rows.slice(max - 1))];
}

export function summarize(rows: ExportRow[]): ExportSummary {
  let income = 0;
  let expense = 0;
  const cats = new Map<string, number>();
  const months = new Map<string, MonthTotal>();
  const accounts = new Map<string, AccountTotal>();

  for (const r of rows) {
    const month = r.date.slice(0, 7);
    const bucket = months.get(month) ?? { month, income: 0, expense: 0 };
    if (r.type === 'income') {
      income += r.amount;
      bucket.income += r.amount;
    } else {
      expense += r.amount;
      bucket.expense += r.amount;
      cats.set(r.category, (cats.get(r.category) ?? 0) + r.amount);
    }
    months.set(month, bucket);
    const acc = accounts.get(r.account ?? '') ?? { account: r.account ?? '', income: 0, expense: 0 };
    if (r.type === 'income') acc.income += r.amount;
    else acc.expense += r.amount;
    accounts.set(acc.account, acc);
  }

  const expenseByCategory = [...cats.entries()]
    .map(([category, total]) => ({
      category,
      total,
      share: expense > 0 ? total / expense : 0,
    }))
    .sort((a, b) => b.total - a.total);

  return {
    count: rows.length,
    income,
    expense,
    net: income - expense,
    expenseByCategory,
    byMonth: [...months.values()].sort((a, b) =>
      a.month < b.month ? -1 : a.month > b.month ? 1 : 0
    ),
    byAccount: [...accounts.keys()].some((k) => k)
      ? [...accounts.values()].sort((a, b) => b.income + b.expense - (a.income + a.expense))
      : [],
  };
}

/**
 * Neutralize spreadsheet formula injection and escape for CSV.
 * Values that a spreadsheet would treat as a formula (leading = + - @ tab or
 * CR) are prefixed with an apostrophe, then every field is quoted.
 */
export function csvCell(value: string | number): string {
  let text = typeof value === 'number' ? String(value) : value;
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = "'" + text;
  }
  return '"' + text.replace(/"/g, '""') + '"';
}

export interface CsvLabels {
  date: string;
  type: string;
  category: string;
  description: string;
  amount: string;
  income: string;
  expense: string;
  account?: string;
  source?: string;
  /** How each `ExportRow.source` is written; an unknown one stays as stored. */
  sources?: Record<string, string>;
}

/** UTF-8 CSV with a BOM so Excel reads Arabic text correctly. */
export function toCsv(rows: ExportRow[], labels: CsvLabels): string {
  const header = [
    labels.date,
    labels.type,
    labels.category,
    labels.description,
    labels.amount,
    ...(labels.account ? [labels.account] : []),
    ...(labels.source ? [labels.source] : []),
  ]
    .map(csvCell)
    .join(',');
  const lines = rows.map((r) =>
    [
      csvCell(r.date),
      csvCell(r.type === 'income' ? labels.income : labels.expense),
      csvCell(r.category),
      csvCell(r.description),
      // Numbers are written plain (no quotes) so spreadsheets keep them numeric.
      r.amount.toFixed(Number.isInteger(roundMoney(r.amount * 100)) ? 2 : 3),
      ...(labels.account ? [csvCell(r.account ?? '')] : []),
      ...(labels.source ? [csvCell(labels.sources?.[r.source ?? 'manual'] ?? r.source ?? 'manual')] : []),
    ].join(',')
  );
  return '﻿' + [header, ...lines].join('\r\n') + '\r\n';
}

export function exportFileName(
  ext: 'csv' | 'pdf',
  period: ExportPeriod,
  now: Date = new Date()
): string {
  return `madar-flow-${period}-${localDateKey(now)}.${ext}`;
}
