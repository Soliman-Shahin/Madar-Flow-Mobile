import { fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { PlanService } from 'src/app/core/services/plan.service';
import { CategoryService } from 'src/app/modules/categories/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { QuickAddService } from 'src/app/shared/services/quick-add.service';
import { bare, settle, stub } from 'src/testing/bare';
import { TransactionsListComponent } from './transactions-list.component';

describe('TransactionsListComponent', () => {
  const food = { _id: 'food', type: 'outcome', title: 'Food', color: '#111', icon: 'cart' };
  const pay = { _id: 'pay', type: 'income', title: 'Pay' };
  const rows = [
    { _id: 'a', amount: 30, category: 'food', date: '2026-05-02T10:00:00', accountId: 'bank', description: 'Lunch' },
    { _id: 'b', amount: 100, category: pay, date: '2026-05-02T12:00:00', accountId: 'cash' },
    { _id: 'c', amount: 'x', category: null, date: 'nonsense', createdAt: '' },
  ];
  let expenses: any;
  let plan: any;
  let quick: any;

  function open() {
    expenses = {
      expenseReconciled$: new Subject(),
      getExpenses: jasmine.createSpy('getExpenses').and.callFake(() => of({ data: rows })),
      deleteExpense: jasmine.createSpy('deleteExpense').and.returnValue(of({})),
    };
    plan = { currentPlan$: of({ usage: { transactionsThisMonth: { used: 1, limit: 50, percentage: 2 } } }), canAddTransaction: () => true };
    quick = { transactionSaved$: new Subject(), register: jasmine.createSpy('register').and.returnValue(() => undefined) };
    const x = bare(TransactionsListComponent, [
      stub(ExpenseService, expenses), stub(PlanService, plan), stub(QuickAddService, quick),
      stub(CategoryService, { getCategories: () => of({ data: [food, pay] }) }),
      stub(ProfileService, { getProfile: () => ({ currency: 'EGP' }) }),
      stub(AccountService, { accounts$: new BehaviorSubject([{ id: 'bank', name: 'Bank' }]), load: async () => [] }),
    ]);
    x.c.ngOnInit();
    return x;
  }
  const asked = () => expenses.getExpenses.calls.mostRecent().args[0];

  it('shows the month by day, newest first, with names and a signed day total', () => {
    const { c } = open();
    expect(new Date(asked().startDate).getDate()).toBe(1);
    expect(new Date(asked().endDate).getHours()).toBe(23);
    const day = c.transactionGroups().find((g) => g.items.some((i) => i._id === 'a'))!;
    expect(day.items.map((i) => i._id)).toEqual(['b', 'a']);
    expect(day.net).toBe(70);
    expect(c.summary()!.net).toBe(c.summary()!.income - c.summary()!.spent);
    expect(day.spent).toBe(day.items.filter((i) => !i.isIncome).reduce((n, i) => n + i.amount, 0));
    c.selectedType.set('income');
    expect(c.summary()).toBeNull(); // a filtered list is not the month
    c.selectedType.set('');
    const [b, a] = day.items;
    expect([a.categoryName, a.accountName, a.categoryIcon, a.isIncome]).toEqual(['Food', 'Bank', 'cart', false]);
    expect([b.title, b.categoryIcon, b.isIncome]).toEqual(['Pay', 'arrow-down-circle-outline', true]);
    // broken data is shown, never a crash
    expect(c.transactions().find((i) => i._id === 'c')).toEqual(jasmine.objectContaining({ amount: 0, categoryName: '—' }));
    c.selectedAccount.set('bank');
    expect(c.transactions().map((i) => i._id)).toEqual(['a']);
    expect(c.hasActiveFilters()).toBeTrue();
  });

  it('asks the server for exactly the categories and type picked', () => {
    const { c } = open();
    c.toggleCategory('food');
    expect(asked().category).toBe('food');
    expect([c.getSelectedCategoryText(), c.getSelectedCategoryIcon(), c.getSelectedCategoryColor()]).toEqual(['Food', 'cart', '#111']);
    c.toggleCategory('pay');
    expect(asked().categories).toBe('food,pay');
    expect(c.getSelectedCategoryText()).toContain('2');
    expect(c.getSelectedCategoryColor()).toBeNull();
    c.toggleCategory('food');
    expect(asked().category).toBe('pay');
    c.toggleCategory('');
    expect(asked().category).toBeUndefined();
    expect(c.isCategorySelected('')).toBeTrue();
    c.onFilterChange({ target: { value: 'income' } });
    expect(asked().type).toBe('income');
    c.clearAllFilters();
    expect(asked().type).toBeUndefined();
    expect(c.hasActiveFilters()).toBeFalse();
    c.openCategoryPopover(new Event('click'));
    expect(c.showCategoryPopover()).toBeTrue();
    c.closeCategoryPopover();
    expect(c.showCategoryPopover()).toBeFalse();
    c.toggleFilters();
    expect(c.showFilters()).toBeTrue();
  });

  it('searches the same words again after the filters are cleared', fakeAsync(() => {
    const { c } = open();
    const search = (value: string) => { c.onSearchChange({ target: { value } }); tick(300); };
    search(' tea ');
    expect(asked()).toEqual({ search: 'tea', limit: 200 }); // every month, not only this one
    expect(c.getDateRangeText()).toBe('TRANSACTIONS.ALL_TIME');
    c.startDate.set('2026-01-01');
    c.loadTransactions();
    expect(asked().startDate).toBe('2026-01-01');
    expect(asked().limit).toBeUndefined();
    c.clearAllFilters();
    expect(asked().search).toBeUndefined();
    search('tea');
    expect(asked().search).toBe('tea');
    c.toggleSearch();
    c.toggleSearch();
    expect(asked().search).toBeUndefined();
  }));

  it('picks a date range in either order and counts the whole last day', () => {
    const { c } = open();
    c.openDatePicker();
    expect(c.calendarWeeks.every((w) => w.length === 7)).toBeTrue();
    const day = (n: number) => new Date(2026, 4, n);
    c.selectDate(day(10));
    c.selectDate(day(5)); // earlier than the start: it becomes the start
    c.selectDate(day(8));
    expect([c.isDateSelectedStart(day(5)), c.isDateInRange(day(6)), c.isDateSelectedEnd(day(8)), c.isDateInRange(day(9))]).toEqual([true, true, true, false]);
    c.applyDateFilter();
    expect(asked().startDate).toBe(day(5).toISOString());
    expect(asked().endDate).toBe(new Date(2026, 4, 8, 23, 59, 59, 999).toISOString());
    expect(c.getDateRangeText()).toContain('TRANSACTIONS.TO');
    c.openDatePicker(); // opens on the chosen month
    expect(c.currentCalendarDate.getMonth()).toBe(4);
    expect(c.isCurrentMonthDay(day(1))).toBeTrue();
    c.nextMonth();
    expect(c.currentCalendarDate.getMonth()).toBe(5);
    c.prevMonth();
    c.selectDate(day(20)); // a third tap starts over
    expect(c.isDateSelectedEnd(day(8))).toBeFalse();
    c.closeDatePicker();
    expect(c.startDate()).toBe(day(5).toISOString());
    c.clearDateFilter();
    expect(c.getDateRangeText()).toBe('TRANSACTIONS.CURRENT_MONTH');
    expect(c.isToday(new Date())).toBeTrue();
    c.endDate.set(day(8).toISOString());
    expect(c.getDateRangeText()).toContain('TRANSACTIONS.UNTIL');
    c.startDate.set(day(5).toISOString()); c.endDate.set(null);
    expect(c.getDateRangeText()).toContain('TRANSACTIONS.FROM');
  });

  it('opens the details, then the form, and reloads only when something was saved', async () => {
    const { c, modal } = open();
    const item = c.transactions()[0];
    modal.answers = [{ role: 'edit' }, { role: 'confirm' }];
    const before = expenses.getExpenses.calls.count();
    await c.onTransactionClick(item);
    expect(modal.opened.length).toBe(2);
    expect(modal.opened[1].componentProps.expense).toBe(item.original);
    expect(expenses.getExpenses.calls.count()).toBe(before + 1);
    await c.onEdit(item.original); // closed without saving
    expect(expenses.getExpenses.calls.count()).toBe(before + 1);
    // two quick taps open one form
    modal.opened = [];
    await Promise.all([c.openAddTransactionModal(), c.openAddTransactionModal()]);
    expect(modal.opened.length).toBe(1);
  });

  it('deletes after the person confirms, and says so when it fails', async () => {
    const { c, toast, confirm } = open();
    const item = { ...rows[0], _clientId: 'k1' } as any;
    await c.onDelete(item);
    expect(expenses.deleteExpense).toHaveBeenCalledOnceWith('a', 'k1');
    await settle();
    expect(toast.presentSuccessToast).toHaveBeenCalled();
    expenses.deleteExpense.and.returnValue(throwError(() => new Error('no')));
    await c.onDelete(item);
    expect(toast.presentErrorToast).toHaveBeenCalled();
    expenses.deleteExpense.calls.reset();
    confirm.and.resolveTo(false);
    await c.onDelete(item);
    expect(expenses.deleteExpense).not.toHaveBeenCalled();
  });

  it('sends the person to the plans instead of the form once the month is full', async () => {
    const { c, modal, router } = open();
    plan.canAddTransaction = () => false;
    c.ionViewWillEnter();
    await c.openAddTransactionModal();
    expect(modal.opened).toEqual([]);
    expect(router.navigate.calls.mostRecent().args[0]).toEqual(['/subscription']);
  });

  it('keeps the newest answer when an older one arrives late, and reports a failure', () => {
    const { c, error } = open();
    const slow = new Subject<any>();
    expenses.getExpenses.and.returnValues(slow, of({ data: [rows[1]] }));
    c.loadTransactions();
    c.loadTransactions();
    slow.next({ data: rows });
    expect(c.rawTransactions().map((r) => r._id)).toEqual(['b']);
    expenses.getExpenses.and.returnValue(throwError(() => new Error('down')));
    quick.transactionSaved$.next();
    expect(error()).toBe('Failed to load transactions');
    c.ionViewWillEnter();
    c.ionViewWillEnter();
    expect(quick.register).toHaveBeenCalled();
    c.ionViewWillLeave();
  });
});
