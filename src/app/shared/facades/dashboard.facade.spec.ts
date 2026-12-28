import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, throwError } from 'rxjs';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { CategoryService } from 'src/app/modules/categories/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ChartDataService } from 'src/app/shared/services/chart-data.service';
import { DashboardFacade, sameDaysEnd } from './dashboard.facade';

describe('DashboardFacade', () => {
  let list: any[];
  let totals: jasmine.Spy;
  let facade: DashboardFacade;
  const day = (m: number, d: number, h = 12) => new Date(2026, m - 1, d, h).toISOString();
  const pay = { title: 'Pay', type: 'income' };

  beforeEach(() => {
    list = [
      { amount: 10, date: day(10, 1, 0), category: 'food' }, { amount: 5, date: day(10, 31, 0), category: { title: 'Food', type: 'outcome', color: '#1' } },
      { amount: 7, date: day(10, 31, 23), category: null }, { amount: 100, date: day(10, 2), category: pay, description: 'Salary' }, { amount: 30, date: day(9, 5), category: 'food' }, { amount: 'x', date: day(10, 3) }, { amount: 1 },
    ];
    totals = jasmine.createSpy().and.returnValue(of({ income: 0, expenses: 0 }));
    const chart = () => of([{ name: 'Income', value: 9 }, { name: 'Expenses', value: 4 }]);
    TestBed.configureTestingModule({
      providers: [
        DashboardFacade,
        { provide: ChartDataService, useValue: { getIncomeVsExpense: chart, getExpenseByCategory: chart, getMonthlyExpenses: chart, getSalaryBreakdown: chart } },
        { provide: ProfileService, useValue: { profile$: of(null) } },
        { provide: ExpenseService, useValue: { getExpenses: () => of(list), getTotals: totals } },
        { provide: CategoryService, useValue: { getCategories: () => of({ data: [{ _id: 'food', title: 'Food', type: 'outcome' }] }) } },
      ],
    });
    facade = TestBed.inject(DashboardFacade);
  });

  // October has the end of summer time in Cairo: run with TZ=Africa/Cairo to see the old code repeat a day.
  it('has each day of the month once, with what was spent that day', async () => {
    const days = await firstValueFrom(facade.monthlyExpensesForRange(new Date(2026, 9, 1), new Date(2026, 9, 31, 23, 59, 59, 999)));
    expect(new Set(days.map((d) => d.name)).size).toBe(31);
    expect(days.filter((d) => d.value)).toEqual([{ name: '1/10', value: 10, date: new Date(2026, 9, 1) }, { name: '31/10', value: 12, date: new Date(2026, 9, 31) }]);
    const month = await firstValueFrom(facade.monthlyExpensesForMonth(10, 2026));
    expect(month.filter((d) => d.value)).toEqual([{ name: '1', value: 10 }, { name: '31', value: 12 }]);
  });

  it('stops the trend at today instead of showing days to come as zero', async () => {
    jasmine.clock().mockDate(new Date(2026, 8, 10, 12));
    try {
      expect((await firstValueFrom(facade.monthlyExpensesForMonth(9, 2026))).length).toBe(10);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('groups spending by category and leaves income out', async () => {
    expect(await firstValueFrom(facade.expenseByCategoryForMonth(10, 2026))).toEqual([{ name: 'Food', value: 15, color: '#1' }, { name: 'Uncategorized', value: 7, color: undefined }]);
  });

  it('adds up what is on the phone when the server has no totals', async () => {
    expect(await firstValueFrom(facade.totalsForMonth(10, 2026))).toEqual({ income: 100, expenses: 22, balance: 78 });
    totals.and.returnValue(throwError(() => new Error('offline')));
    expect((await firstValueFrom(facade.totalsForMonth(9, 2026))).expenses).toBe(30);
    totals.and.returnValue(of({ income: '5', expenses: 'x' }));
    expect(await firstValueFrom(facade.totalsForMonth(9, 2026))).toEqual({ income: 5, expenses: 0, balance: 5 });
    expect(await firstValueFrom(facade.totals$)).toEqual({ income: 9, expenses: 4, balance: 5 });
  });

  it('counts a salary once when it was already deposited', async () => {
    const income = await firstValueFrom(facade.incomeTransactionsForRange(new Date(2026, 9, 1), new Date(2026, 10, 1)));
    expect([income.count, income.sum]).toEqual([1, 100]);
    const profile = { salary: [{ label: 'Salary', amount: 90 }, { label: 'Rent', amount: 20 }] };
    const october = { start: new Date(2026, 9, 1), end: new Date(2026, 10, 1) };
    const totals = { income: 100, expenses: 10, balance: 90 };
    expect(facade.withProfileIncome(totals, profile, income.labels, october, new Date(2026, 9, 15))).toEqual({ income: 120, expenses: 10, balance: 110, expected: 20 });
    // once the month is over, what never arrived is not income
    expect(facade.withProfileIncome(totals, profile, income.labels, october, new Date(2026, 10, 1))).toEqual({ income: 100, expenses: 10, balance: 90, expected: 0 });
  });

  it('compares a running month with the same days of the one before', () => {
    const end = (now: Date, month = 11) => sameDaysEnd(new Date(2026, month - 1, 1), new Date(2026, month, 1), now);
    expect(end(new Date(2026, 11, 10))).toEqual(new Date(2026, 10, 11));
    // a month that is over is compared whole
    expect(end(new Date(2027, 0, 5))).toEqual(new Date(2026, 11, 1));
    // the 31st of March has no 31st of February
    expect(end(new Date(2026, 2, 31), 2)).toEqual(new Date(2026, 2, 1));
  });

  it('compares the month with the one before', async () => {
    const compare = () => firstValueFrom(facade.expenseComparisonForMonth(10, 2026));
    expect(await compare()).toEqual(jasmine.objectContaining({ current: 22, previous: 30, direction: 'less' }));
    list = list.filter((e) => e.amount !== 30);
    expect((await compare()).direction).toBe('new');
    list = [{ amount: 4, date: day(10, 1) }, { amount: 4, date: day(9, 1) }];
    expect((await compare()).direction).toBe('same');
    list = [];
    expect((await compare()).direction).toBe('none');
  });
});
