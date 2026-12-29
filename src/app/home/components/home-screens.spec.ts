import { signal } from '@angular/core';
import { fakeAsync, flush, tick } from '@angular/core/testing';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { MoneyService } from 'src/app/core/money/money.service';
import { ReceiptStoreService } from 'src/app/core/receipts/receipt-store.service';
import { ReceiptSyncService } from 'src/app/core/receipts/receipt-sync.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { AuthService } from 'src/app/modules/auth/services';
import { CategoryService } from 'src/app/modules/categories/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { QuickAddService } from 'src/app/shared/services/quick-add.service';
import { bare, settle, stub } from 'src/testing/bare';
import { DashboardFacade } from 'src/app/shared/facades';
import { ExpenseDetailComponent } from './expense-detail/expense-detail.component';
import { HomePageComponent } from './home-page/home-page.component';
import { TransactionsComponent } from './transactions/transactions.component';

describe('HomePageComponent', () => {
  let dash: any; let quick: any; let profile: any;
  function open(p: any = { currency: 'EGP', salary: [{ label: 'Salary', amount: 900 }, { label: 'Rent', amount: 100 }] }) {
    ['home.activeTab', 'home.amountsMasked'].forEach((k) => localStorage.removeItem(k));
    (HomePageComponent as any).currencyPromptShown = false;
    const totals = { income: 1000, expenses: 300, balance: 700 };
    dash = {
      profile$: new BehaviorSubject(p), profile: { fetchProfile: () => of(p) }, totalsForMonth: jasmine.createSpy().and.returnValue(of(totals)), totalsForRange: jasmine.createSpy().and.returnValue(of(totals)),
      incomeTransactionsForRange: () => of({ sum: 1000, labels: new Set() }), withProfileIncome: (b: any) => b, expenseComparisonForMonth: () => of({ percentage: 5 }),
      expenseByCategoryForRange: () => of([{ name: 'Food', value: 200 }, { name: 'Fun', value: 100 }]), monthlyExpensesForRange: () => of([{ name: 'Apr', value: 100 }, { name: 'May', value: 200 }]),
    };
    quick = { transactionSaved$: new Subject(), register: jasmine.createSpy().and.callFake((f: any) => { quick.open = f; return () => (quick.open = null); }) };
    profile = { profile$: dash.profile$, updateProfile: jasmine.createSpy().and.returnValue(of({})) };
    const x = bare(HomePageComponent, [
      stub(DashboardFacade, dash), stub(QuickAddService, quick), stub(MoneyService), stub(ProfileService, profile), stub(ExpenseService, { expenseReconciled$: new Subject() }),
      stub(AuthService, { user$: new BehaviorSubject({ username: 'Sara' }), isLoggedIn$: of(true), isLoggedIn: true, sessionRestored: signal(true) }),
    ]);
    x.fixture.detectChanges();
    return x;
  }

  it('describes the month in words with the right figures', () => {
    const { c } = open();
    expect(c.latestVm.totals).toEqual({ income: 1000, expenses: 300, balance: 700 });
    const s = c.latestVm.chartSummaries;
    expect([s.incomeExpense.income.includes('1,000'), s.incomeExpense.expenses.includes('300')]).toEqual([true, true]);
    expect([c.hasRenderedHomeContent, c.sessionRestored, c.isSelectedMonthCurrent, c.displayUsername]).toEqual([true, true, true, 'Sara']);
  });

  it('calls the income of the chart expected while part of it was not received', () => {
    const { c } = open();
    const label = () => [c.latestVm.incomeVsExpense[0].name, c.latestVm.chartSummaries.incomeExpense.label];
    expect(label()).toEqual(['HOME.INCOME', 'HOME.INCOME']);
    dash.withProfileIncome = (b: any) => ({ ...b, expected: 900 });
    c.onRangeChange('1y');
    expect(label()).toEqual(['LEDGER.EXPECTED_INCOME', 'LEDGER.EXPECTED_INCOME']);
  });

  it('moves on to the new month when the app stayed open, but leaves a picked month alone', () => {
    jasmine.clock().install().mockDate(new Date(2026, 10, 30, 23, 40));
    try {
      const { c } = open();
      jasmine.clock().mockDate(new Date(2026, 11, 1, 0, 20));
      c.ionViewWillEnter();
      c.ionViewWillEnter();
      expect(c.selectedMonth).toEqual({ month: 12, year: 2026 });
      c.onMonthChange({ month: 10, year: 2026 });
      jasmine.clock().mockDate(new Date(2027, 0, 1, 0, 20));
      c.ionViewWillEnter();
      expect(c.selectedMonth).toEqual({ month: 10, year: 2026 });
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('asks for the month and the range that were picked', () => {
    const { c } = open();
    c.onMonthChange({ month: 2, year: 2026 });
    expect([c.selectedMonthLabel, c.isSelectedMonthCurrent]).toEqual(['February 2026', false]);
    expect(dash.totalsForMonth.calls.mostRecent().args).toEqual([2, 2026]);
    const range = () => dash.totalsForRange.calls.mostRecent().args.map((d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
    expect(range()).toEqual(['2026-2-1', '2026-2-28']);
    c.onRangeChange('6m');
    expect(range()).toEqual(['2025-9-1', '2026-2-28']);
    c.onRangeChange('1y');
    expect(range()[0]).toBe('2025-3-1');
    c.setActiveTab('charts');
    c.onHomeContentScroll();
    expect([localStorage.getItem('home.activeTab'), c.isChartsScrolling]).toEqual(['charts', true]);
    c.onHomeContentScrollEnd();
    c.setAmountsMasked(true);
    expect([localStorage.getItem('home.amountsMasked'), c.isChartsScrolling]).toEqual(['1', false]);
    c.onMonthScroll({ isAtStart: false, isAtEnd: true });
    expect([c.isScrolledToStart, c.isScrolledToEnd]).toEqual([false, true]);
  });

  it('says a figure is unavailable instead of showing zero, and tries again', () => {
    const { c } = open();
    dash.totalsForMonth.and.returnValue(throwError(() => new Error('x')));
    dash.totalsForRange.and.returnValue(throwError(() => new Error('x')));
    c.onTransactionsDataChanged();
    expect([c.latestVm.totals, c.summaryError, c.chartsError]).toEqual([null, 'HOME.WIDGET_UNAVAILABLE', 'HOME.WIDGET_UNAVAILABLE']);
    dash.totalsForMonth.and.returnValue(of({ income: 1, expenses: 0, balance: 1 }));
    dash.totalsForRange.and.returnValue(of({ expenses: 0 }));
    c.retry();
    expect([c.latestVm.totals.income, c.summaryError, c.chartsError]).toEqual([1, null, null]);
  });

  it('opens one form from the add button and refreshes only after a save', async () => {
    const { c, modal } = open();
    c.ionViewWillEnter();
    const list = { refreshTransactions: jasmine.createSpy() };
    c.transactionsComponent = list as any;
    modal.answers = [{ role: 'confirm' }];
    await Promise.all([quick.open('income'), quick.open('income')]);
    expect([modal.opened.length, modal.opened[0].componentProps.start, list.refreshTransactions.calls.count()]).toEqual([1, 'income', 1]);
    await c.openExpenseModal();
    expect(list.refreshTransactions).toHaveBeenCalledTimes(1);
    quick.transactionSaved$.next();
    c.ionViewWillEnter(); // coming back
    expect(list.refreshTransactions).toHaveBeenCalledTimes(3);
    c.ionViewWillLeave();
    expect(quick.open).toBeNull();
  });

  it('asks once for a currency when the account has none', async () => {
    const { c, modal } = open({ currency: '', salary: [] });
    modal.answers = [{ role: 'save', data: 'SAR' }];
    (HomePageComponent as any).currencyPromptShown = false;
    await (c as any).promptForCurrency({ currency: '' });
    expect(profile.updateProfile).toHaveBeenCalledOnceWith({ currency: 'SAR' });
    const count = modal.opened.length;
    c.retrySummary();
    await settle();
    expect(modal.opened.length).toBe(count);
  });

  it('says when the currency was not saved, and asks again', async () => {
    const { c, modal, toast } = open();
    profile.updateProfile.and.returnValue(of(null));
    modal.answers = [{ role: 'save', data: 'SAR' }];
    await (c as any).promptForCurrency({ currency: '' });
    expect(toast.presentErrorToast).toHaveBeenCalledOnceWith('top', 'MOBILE.CURRENCY_NOT_SAVED');
    await (c as any).promptForCurrency({ currency: '' });
    expect(modal.opened.length).toBe(2);
  });
});

describe('TransactionsComponent on the home screen', () => {
  const rows = [{ _id: 'a', amount: 5, category: 'food', date: '2026-05-01T08:00:00', description: 'Tea' }, { _id: 'b', amount: 9, category: { title: 'Pay', type: 'income' }, date: '2026-05-03T08:00:00' }, { _id: 'c', amount: 'x', date: 'nope' }];
  let expenses: any;
  function open() {
    expenses = { expenseReconciled$: new Subject(), getExpenses: jasmine.createSpy().and.callFake(() => of({ data: [...rows] })), deleteExpense: jasmine.createSpy().and.returnValue(of({})) };
    const x = bare(TransactionsComponent, [
      stub(ExpenseService, expenses), stub(ProfileService, { getProfile: () => ({ currency: 'EGP' }) }),
      stub(QuickAddService, { requestAdd: jasmine.createSpy() }), stub(CategoryService, { getCategories: () => of({ data: [{ _id: 'food', title: 'Food', type: 'outcome', icon: 'cart', color: '#1' }] }) }),
    ], { month: 5, year: 2026, limit: 5 });
    x.c.ngOnChanges({ month: {} } as any);
    tick(60);
    return x;
  }
  const calls = () => expenses.getExpenses.calls.count();

  it('lists the newest first and names each one', fakeAsync(() => {
    const { c } = open();
    expect(new Date(expenses.getExpenses.calls.mostRecent().args[0].endDate).getDate()).toBe(31);
    const by = (id: string) => c.transactions.find((t) => t._id === id)!;
    expect(c.transactions.findIndex((t) => t._id === 'b')).toBeLessThan(c.transactions.findIndex((t) => t._id === 'a'));
    expect([by('a'), by('b'), by('c')].map((t) => [c.getOperationName(t), c.getCategoryName(t), c.getCategoryIcon(t), c.getCategoryColor(t), c.getCategoryType(t), c.getAmountValue(t)])).toEqual([
      ['Tea', 'Food', 'cart', '#1', 'outcome', 5], ['—', 'Pay', 'arrow-down-circle-outline', '#ccc', 'income', 9], ['—', '—', 'pricetag-outline', '#ccc', 'outcome', 0],
    ]);
    c.addFirst();
    expect((c as any).quickAdd.requestAdd).toHaveBeenCalled();
    flush();
  }));

  it('shows a time only for what was entered today for today, else the day', fakeAsync(() => {
    const { c } = open();
    const now = new Date(2026, 4, 10, 18, 0);
    const when = (date: Date, createdAt?: Date) => c.getWhen({ date, createdAt } as any, now);
    expect(when(new Date(2026, 4, 10, 12), new Date(2026, 4, 10, 14, 15))).toMatch(/2:15/);
    expect(when(new Date(2026, 4, 10, 12))).toBe('TRANSACTIONS.DATE_GROUP_TODAY');
    expect(when(new Date(2026, 4, 9, 12), new Date(2026, 4, 10, 14, 15))).toBe('TRANSACTIONS.DATE_GROUP_YESTERDAY');
    flush();
  }));

  it('edits and deletes, then tells the page to refresh its totals', fakeAsync(() => {
    const { c, modal, toast } = open();
    const changed = jasmine.createSpy();
    c.dataChanged.subscribe(changed);
    modal.answers = [{ role: 'edit' }, { role: 'confirm' }];
    const before = calls();
    void c.onDetail(c.transactions[0]);
    void c.onDetail(c.transactions[0]);
    tick(60);
    expect([modal.opened.length, changed.calls.count(), calls()]).toEqual([2, 1, before + 1]);
    void c.onDelete(rows[0] as any);
    tick(60);
    expect(expenses.deleteExpense).toHaveBeenCalledOnceWith('a', undefined);
    expect([changed.calls.count(), toast.presentSuccessToast.calls.count()]).toEqual([2, 1]);
    expenses.deleteExpense.and.returnValue(throwError(() => new Error()));
    void c.onDelete(rows[0] as any);
    expenses.getExpenses.and.returnValue(throwError(() => new Error()));
    c.refreshTransactions();
    tick(60);
    expect([toast.presentErrorToast.calls.count(), c.loadError, c.txLoading, changed.calls.count()]).toEqual([1, 'Failed to load transactions', false, 2]);
    flush();
  }));
});

describe('ExpenseDetailComponent', () => {
  const expense: any = { _id: 'local-1', _clientId: 'k1', amount: -12, date: '2026-05-01T10:00:00', category: { type: 'income' } };
  let entities: any[]; let queue: Subject<any>; let user$: Subject<any>; let store: any;
  async function open() {
    entities = [{ ...expense, _id: 's1', _syncStatus: 'pending' }];
    queue = new Subject();
    user$ = new Subject();
    store = { find: async () => ({ items: [{ name: 'Tea', amount: 5 }], thumb: 't', image: '' }), save: jasmine.createSpy().and.resolveTo() };
    const x = bare(ExpenseDetailComponent, [
      stub(OfflineStorageService, { syncQueue$: queue, getEntities: () => of(entities) }), stub(ExpenseService, { expenseReconciled$: new Subject() }),
      stub(AuthService, { getUserId: () => 'u1', userChanges: user$ }), stub(ReceiptStoreService, store), stub(ReceiptSyncService, { ensureImage: async (r: any) => ({ ...r, image: 'big' }) }),
    ], { expense });
    x.fixture.detectChanges();
    await settle();
    return x;
  }

  it('follows the record while it is sent, refused or deleted elsewhere', async () => {
    const { c, modal } = await open();
    expect([c.detailExpense()._id, c.syncState, c.syncIcon, c.syncLabelKey]).toEqual(['s1', 'pending', 'time-outline', 'SYNC.DETAIL_PENDING']);
    expect([c.isIncome, c.absoluteAmount, c.isValidDate, c.formattedDate]).toEqual([true, 12, true, 'Friday, May 1, 2026 at 10:00 AM']);
    const push = (operations: any[]) => queue.next({ operations });
    push([]); // the first value is what is already known
    push([{ entityType: 'expense', entityId: 'k1', status: 'error', error: 'PLAN_LIMIT_EXCEEDED' }]);
    expect([c.syncState, c.syncLabelKey, c.syncDescriptionKey, c.syncIcon]).toEqual(['issue', 'SYNC.DETAIL_LIMIT', 'SYNC.DETAIL_LIMIT_DESCRIPTION', 'alert-circle-outline']);
    entities[0]._syncStatus = 'synced';
    push([]);
    expect([c.syncState, c.syncDescriptionKey, c.syncIcon]).toEqual(['synced', 'SYNC.DETAIL_SYNCED_DESCRIPTION', 'checkmark-circle-outline']);
    entities[0]._isDeleted = true;
    push([]);
    expect(modal.dismissed).toEqual([[null, 'deleted']]);
    entities = [];
    push([]);
    expect(c.isUnavailable()).toBeTrue();
    await c.edit();
    await c.close();
    expect(modal.dismissed.slice(1)).toEqual([[null, 'edit'], []]);
  });

  it('is closed to the next person who signs in', async () => {
    const { c } = await open();
    user$.next({ _id: 'u1' });
    expect(c.isUnavailable()).toBeFalse();
    user$.next({ _id: 'u2' });
    expect(c.isUnavailable()).toBeTrue();
  });

  it('saves the corrected receipt lines, without the empty ones', async () => {
    const { c, modal } = await open();
    c.startEditItems();
    c.setDraft(0, 'amount', '6.5');
    c.addDraft(); c.addDraft(); c.addDraft();
    c.setDraft(1, 'name', ' Cake ');
    c.setDraft(1, 'amount', '٣');
    c.setDraft(2, 'name', 'No price');
    c.removeDraft(3);
    await c.saveItems();
    expect(store.save).toHaveBeenCalledOnceWith(jasmine.objectContaining({ reviewed: true, items: [{ name: 'Tea', amount: 6.5 }, { name: 'Cake', amount: 3 }] }));
    c.startEditItems();
    c.cancelEditItems();
    expect(c.editingItems()).toBeFalse();
    await c.openReceipt();
    expect(modal.opened[0].componentProps.src).toBe('big');
  });
});
