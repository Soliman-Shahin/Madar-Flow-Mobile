import {
  buildExportRows,
  csvCell,
  exportFileName,
  periodRange,
  summarize,
  toCsv,
  topWithRest,
} from './export-data.util';

const labels = {
  date: 'Date',
  type: 'Type',
  category: 'Category',
  description: 'Description',
  amount: 'Amount',
  income: 'Income',
  expense: 'Expense',
};

const categories = [
  { _id: 'c-food', title: 'Foods', type: 'outcome' },
  { _id: 'c-salary', title: 'Salary', type: 'income' },
  { _id: 'c-gone', title: 'Old', type: 'outcome', _isDeleted: true },
];

describe('export data util', () => {
  describe('periodRange', () => {
    const now = new Date(2026, 9, 30, 15, 0); // 30 Oct 2026, local

    it('resolves calendar periods in local time', () => {
      expect(periodRange('this-month', now)).toEqual({
        start: new Date(2026, 9, 1),
        end: new Date(2026, 10, 1),
      });
      expect(periodRange('last-month', now)).toEqual({
        start: new Date(2026, 8, 1),
        end: new Date(2026, 9, 1),
      });
      expect(periodRange('last-3-months', now).start).toEqual(
        new Date(2026, 7, 1)
      );
      expect(periodRange('this-year', now)).toEqual({
        start: new Date(2026, 0, 1),
        end: new Date(2027, 0, 1),
      });
    });

    it('rolls back across a year boundary', () => {
      expect(periodRange('last-month', new Date(2026, 0, 15)).start).toEqual(
        new Date(2025, 11, 1)
      );
    });

    it('has no bounds for all time', () => {
      expect(periodRange('all', now)).toEqual({ start: null, end: null });
    });
  });

  describe('buildExportRows', () => {
    it('carries the account name and how the record was added', () => {
      const rows = buildExportRows(
        [
          { description: 'Coffee', amount: 30, category: 'c-food', date: new Date(2026, 9, 2), accountId: 'a1', source: 'notification' },
          { description: 'Gone', amount: 5, category: 'c-food', date: new Date(2026, 9, 1), accountId: 'deleted' },
        ],
        categories,
        { start: null, end: null },
        'Uncategorized',
        new Map([['a1', 'CIB']])
      );
      expect(rows[0].account).toBe('CIB');
      expect(rows[0].source).toBe('notification');
      expect(rows[1].account).toBe('');
      expect(rows[1].source).toBe('manual');
    });

    it('joins categories, skips deleted/invalid rows and sorts newest first', () => {
      const rows = buildExportRows(
        [
          { description: ' Lunch ', amount: 80, category: 'c-food', date: new Date(2026, 9, 2) },
          { description: 'Pay', amount: '5000', category: 'c-salary', date: new Date(2026, 9, 5) },
          { description: 'Deleted', amount: 1, category: 'c-food', date: new Date(2026, 9, 6), _isDeleted: true },
          { description: 'No date', amount: 1, category: 'c-food' },
          { description: 'NaN', amount: 'abc', category: 'c-food', date: new Date(2026, 9, 7) },
          { description: 'Orphan', amount: 3, category: 'missing', date: new Date(2026, 9, 3) },
        ],
        categories,
        { start: null, end: null },
        'Uncategorized'
      );
      expect(rows.map((r) => r.description)).toEqual(['Pay', 'Orphan', 'Lunch']);
      expect(rows[0]).toEqual({ date: '2026-10-05', type: 'income', category: 'Salary', description: 'Pay', amount: 5000, account: '', source: 'manual' });
      expect(rows[1].category).toBe('Uncategorized');
      expect(rows[2].description).toBe('Lunch');
    });

    it('uses the current name of a renamed category, and keeps the type of a deleted one', () => {
      const date = new Date(2026, 9, 10);
      const rows = buildExportRows(
        [
          { amount: 1, category: { _id: 'c-food', title: 'Old name', type: 'outcome' }, date },
          { amount: 2, category: 'c-bonus', date },
          { amount: 3, category: { _id: 'unknown', title: 'Copy', type: 'income' }, date },
        ],
        [...categories, { _id: 'c-bonus', title: 'Bonus', type: 'income', _isDeleted: true }]
      );
      expect(rows.map((r) => [r.category, r.type])).toEqual([['Foods', 'expense'], ['Bonus', 'income'], ['Copy', 'income']]);
    });

    it('accepts a populated category object and filters by range', () => {
      const rows = buildExportRows(
        [
          { description: 'In', amount: 1, category: { title: 'Pop', type: 'income' }, date: new Date(2026, 9, 10) },
          { description: 'Out', amount: 1, category: 'c-food', date: new Date(2026, 8, 30) },
        ],
        categories,
        { start: new Date(2026, 9, 1), end: new Date(2026, 10, 1) }
      );
      expect(rows.length).toBe(1);
      expect(rows[0].type).toBe('income');
    });
  });

  describe('summarize', () => {
    it('totals each account, largest first, and counts records without one', () => {
      const row = (account: string, type: 'income' | 'expense', amount: number) => ({ date: '2026-10-02', type, category: 'c', description: '', amount, account });
      const s = summarize([row('CIB', 'expense', 100), row('CIB', 'income', 500), row('Cash', 'expense', 20), row('', 'expense', 5)]);
      expect(s.byAccount).toEqual([
        { account: 'CIB', income: 500, expense: 100 },
        { account: 'Cash', income: 0, expense: 20 },
        { account: '', income: 0, expense: 5 },
      ]);
    });

    it('has no account section when nothing belongs to an account', () => {
      const s = summarize([{ date: '2026-10-02', type: 'expense', category: 'c', description: '', amount: 5 }]);
      expect(s.byAccount).toEqual([]);
    });

    it('totals income/expense, ranks categories and groups by month', () => {
      const s = summarize([
        { date: '2026-10-05', type: 'income', category: 'Salary', description: '', amount: 1000 },
        { date: '2026-10-06', type: 'expense', category: 'Foods', description: '', amount: 300 },
        { date: '2026-10-07', type: 'expense', category: 'Car', description: '', amount: 100 },
        { date: '2026-09-07', type: 'expense', category: 'Foods', description: '', amount: 100 },
      ]);
      expect(s.income).toBe(1000);
      expect(s.expense).toBe(500);
      expect(s.net).toBe(500);
      expect(s.count).toBe(4);
      expect(s.expenseByCategory.map((c) => c.category)).toEqual(['Foods', 'Car']);
      expect(s.expenseByCategory[0].share).toBeCloseTo(0.8);
      expect(s.byMonth.map((m) => m.month)).toEqual(['2026-09', '2026-10']);
    });

    it('adds up what does not fit in a short table', () => {
      const sum = (rest: number[]) => rest.reduce((a, b) => a + b, 0);
      expect(topWithRest([5, 4, 3, 2], 3, sum)).toEqual([5, 4, 5]);
      expect(topWithRest([5, 4, 3], 3, sum)).toEqual([5, 4, 3]);
    });

    it('is safe on empty input', () => {
      const s = summarize([]);
      expect(s).toEqual({ count: 0, income: 0, expense: 0, net: 0, expenseByCategory: [], byMonth: [], byAccount: [] });
    });
  });

  describe('CSV', () => {
    it('escapes quotes and neutralizes formula injection', () => {
      expect(csvCell('say "hi"')).toBe('"say ""hi"""');
      expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
      expect(csvCell('+1')).toBe('"\'+1"');
      expect(csvCell('-2')).toBe('"\'-2"');
      expect(csvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"');
      expect(csvCell('safe')).toBe('"safe"');
    });

    it('writes a BOM, a header, CRLF rows and plain numeric amounts', () => {
      const csv = toCsv(
        [
          { date: '2026-10-05', type: 'income', category: 'Salary', description: 'a,b', amount: 1000 },
          { date: '2026-10-06', type: 'expense', category: 'قهوة', description: '=1+1', amount: 12.5 },
        ],
        labels
      );
      expect(csv.charCodeAt(0)).toBe(0xfeff);
      const lines = csv.slice(1).split('\r\n');
      expect(lines[0]).toBe('"Date","Type","Category","Description","Amount"');
      expect(lines[1]).toBe('"2026-10-05","Income","Salary","a,b",1000.00');
      expect(lines[2]).toBe('"2026-10-06","Expense","قهوة","\'=1+1",12.50');
      expect(lines[3]).toBe('');
    });
  });

  it('writes how a record was added in words, and an unknown way as stored', () => {
    const row = { date: '2026-10-05', type: 'expense' as const, category: 'c', description: '', amount: 1 };
    const csv = toCsv([row, { ...row, source: 'sms' }, { ...row, source: 'new' }], { ...labels, source: 'Source', sources: { manual: 'By hand', sms: 'Bank message' } });
    expect(csv.split('\r\n').slice(1, 4).map((l) => l.split(',').pop())).toEqual(['"By hand"', '"Bank message"', '"new"']);
  });

  it('builds a dated file name', () => {
    expect(exportFileName('csv', 'this-month', new Date(2026, 9, 30))).toBe(
      'madar-flow-this-month-2026-10-30.csv'
    );
  });
});
