import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { BudgetService } from 'src/app/core/budgets/budget.service';
import { RecurringService } from 'src/app/core/recurring/recurring.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { DatabaseService } from 'src/app/core/services/database.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { MonthsScrollHeaderComponent } from 'src/app/shared/components/months-scroll-header/months-scroll-header.component';
import { bare, settle, stub } from 'src/testing/bare';
import { TransfersPageComponent } from '../accounts/components/transfers-page/transfers-page.component';
import { RecurringPageComponent } from '../recurring/recurring-page.component';
import { ShortcutsPage } from '../settings/shortcuts/shortcuts.page';
import { BudgetLimitSheetComponent } from './budget-limit-sheet.component';
import { BudgetsPageComponent } from './budgets-page.component';

const profile = stub(ProfileService, { getProfile: () => ({ currency: 'EGP' }) });

describe('BudgetsPageComponent', () => {
  it('shows what is left of each limit and saves the one that was edited', async () => {
    const now = new Date().toISOString();
    const table = (rows: any[]) => ({ where: () => ({ equals: () => ({ toArray: async () => rows }) }) });
    const saved = new Subject<void>();
    const spent = [{ _id: 'e1', amount: 80, category: 'food', date: now }, { _id: 'e2', amount: 500, category: 'fun', date: now }];
    const db = {
      categories: table([{ _id: 'food', title: 'Food', type: 'outcome' }, { _id: 'fun', title: 'Fun', type: 'outcome' }, { _id: 'pay', type: 'income' }, { _id: 'old', _isDeleted: true }]),
      expenses: table(spent),
    };
    const budgets = { limits: { overall: 1000, byCategory: { food: 100 } }, limits$: new BehaviorSubject(null), load: async () => undefined, sync: async () => true, set: jasmine.createSpy().and.resolveTo() };
    const { c, modal } = bare(BudgetsPageComponent, [stub(DatabaseService, db), stub(BudgetService, budgets), stub(ExpenseService, { expenseReconciled$: saved }), profile]);
    c.ngOnInit();
    await settle();
    expect(c.rows.map((r) => [r.id, r.spent, r.limit])).toEqual([['food', 80, 100], ['fun', 500, null]]);
    expect([c.total.spent, c.pct(c.total), c.pct(c.rows[0]), c.rows[0].level !== 'ok', c.describe(c.rows[0]), c.describe(c.rows[1])]).toEqual([580, 58, 80, true, 'BUDGET.USED', 'BUDGET.NO_LIMIT']);
    expect(c.describe({ ...c.rows[0], spent: 130 })).toBe('BUDGET.OVER_BY');
    await c.edit(c.rows[0]);
    expect(budgets.set).not.toHaveBeenCalled();
    modal.answers = [{ role: 'save', data: { amount: 200 } }, { role: 'save', data: { amount: null } }];
    await c.edit(c.rows[1]);
    await c.edit(c.total);
    expect(budgets.set.calls.allArgs()).toEqual([['fun', 200], [null, null]]);
    spent.push({ _id: 'e3', amount: 40, category: 'food', date: now });
    saved.next();
    await settle();
    expect([c.total.spent, c.rows[0].spent, c.rows[0].level]).toEqual([620, 120, 'over']);
    c.ngOnDestroy();
  });

  it('shows what was spent without a minus sign', () => {
    TestBed.configureTestingModule({ imports: [BudgetsPageComponent, TranslateModule.forRoot()], providers: [provideIonicAngular(), provideRouter([]), stub(DatabaseService, {}), stub(BudgetService, {}), profile] });
    spyOn(BudgetsPageComponent.prototype, 'ngOnInit');
    const f = TestBed.createComponent(BudgetsPageComponent);
    const c = f.componentInstance;
    Object.assign(c, { loaded: true, currency: 'EGP', total: { id: null, title: '', spent: 80, limit: 100, level: 'near' }, rows: [] });
    f.detectChanges();
    expect(f.nativeElement.querySelector('app-amount').textContent).not.toContain('\u2212');
  });

  it('accepts only a real limit', () => {
    const { c, modal } = bare(BudgetLimitSheetComponent, [], { amount: 50 });
    c.ngOnInit();
    expect([c.value(), c.hasLimit]).toEqual(['50', true]);
    for (const bad of ['', '0', '-3', 'x']) { c.value.set(bad); c.save(); }
    expect(modal.dismissed).toEqual([]);
    c.value.set('75.5');
    c.save();
    c.remove();
    expect(modal.dismissed).toEqual([[{ amount: 75.5 }, 'save'], [{ amount: null }, 'save']]);
  });
});

describe('TransfersPageComponent', () => {
  it('names the accounts, adds a transfer once confirmed and deletes from the menu', async () => {
    const list = [{ id: 'a', name: 'Bank' }, { id: 'b', name: 'Cash' }, { id: 'c', name: 'Old', isArchived: true }];
    const transfers = { load: async () => [], sync: jasmine.createSpy().and.resolveTo(true), create: jasmine.createSpy().and.resolveTo({}), remove: jasmine.createSpy().and.resolveTo() };
    const { c, modal, sheet } = bare(TransfersPageComponent, [stub(TransferService, transfers), stub(AccountService, { accounts: list, accounts$: new BehaviorSubject(list), load: async () => list })]);
    await c.ngOnInit();
    expect([c.loaded, c.canAdd, c.name('c'), c.name('gone'), transfers.sync.calls.count()]).toEqual([true, true, 'Old', '—', 1]);
    await c.add();
    expect(transfers.create).not.toHaveBeenCalled();
    modal.answers = [{ role: 'confirm', data: { fromAccountId: 'a', toAccountId: 'b', amount: 5, currency: 'EGP' } }];
    await c.add();
    expect(modal.opened[1].componentProps.accounts.length).toBe(2);
    expect(transfers.create).toHaveBeenCalledOnceWith(jasmine.objectContaining({ amount: 5, source: 'manual' }));
    await c.actions({ id: 't1' } as any);
    expect(transfers.remove).not.toHaveBeenCalled();
    sheet.answers = [{ press: 'COMMON.DELETE' }];
    await c.actions({ id: 't1' } as any);
    expect(transfers.remove).toHaveBeenCalledOnceWith('t1');
    c.ngOnDestroy();
  });
});

describe('RecurringPageComponent', () => {
  it('says when each one is due and forgets the ones that are not', async () => {
    const items$ = new Subject<any[]>();
    const service = { items$, refresh: async () => undefined, dismiss: jasmine.createSpy().and.resolveTo() };
    const { c } = bare(RecurringPageComponent, [stub(RecurringService, service), profile]);
    c.ngOnInit();
    const due = (days: number): any => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(12); return { key: `k${days}`, next: d }; };
    items$.next([due(0)]);
    await settle();
    expect([c.items.length, c.loaded, c.num(1234.5)]).toEqual([1, true, '1,234.5']);
    expect([-2, 0, 1, 5].map((n) => c.dueText(due(n)))).toEqual(['RECURRING.LATE', 'RECURRING.TODAY', 'RECURRING.TOMORROW', 'RECURRING.IN_DAYS']);
    await c.notRecurring(due(5));
    expect(service.dismiss).toHaveBeenCalledOnceWith('k5');
    c.ngOnDestroy();
  });
});

describe('ShortcutsPage', () => {
  it('copies the link, or says it could not', async () => {
    const { c, toast } = bare(ShortcutsPage);
    const write = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    await c.copy();
    expect(write).toHaveBeenCalledOnceWith(c.link);
    expect(toast.presentInfoToast).toHaveBeenCalled();
    write.and.rejectWith(new Error());
    await c.copy();
    expect(toast.presentErrorToast).toHaveBeenCalled();
  });
});

describe('MonthsScrollHeaderComponent', () => {
  it('offers the last twelve months and picks one by tap or keyboard', async () => {
    const strip = document.createElement('div');
    strip.style.cssText = 'width:200px;overflow:auto;display:flex';
    strip.innerHTML = '<i style="flex:0 0 100px;height:9px"></i>'.repeat(12);
    document.body.append(strip);
    const { c } = bare(MonthsScrollHeaderComponent, [], { locale: 'en' });
    Object.defineProperty(c, 'monthsContainer', { get: () => ({ nativeElement: strip }), set: () => undefined }); // the empty template has none
    const picked: any[] = []; const scrolled: any[] = [];
    c.monthSelected.subscribe((m) => picked.push(m));
    c.scrolled.subscribe((s) => scrolled.push(s));
    c.ngOnInit();
    c.ngAfterViewInit();
    const now = new Date();
    expect([c.months.length, c.months[11]]).toEqual([12, { month: now.getMonth() + 1, year: now.getFullYear() }]);
    expect(c.isSelected(c.months[11])).toBeTrue();
    await new Promise((r) => setTimeout(r, 400));
    expect(strip.scrollLeft).toBeGreaterThan(900); // this month is in view
    c.selectMonth(c.months[3]);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    c.onKeydown(enter, c.months[5]);
    c.onKeydown(new KeyboardEvent('keydown', { key: 'a' }), c.months[6]);
    expect([picked, enter.defaultPrevented]).toEqual([[c.months[3], c.months[5]], true]);
    c.onPointerDown();
    c.onPointerUp();
    c.onUserWheel();
    strip.scrollLeft = 0;
    c.onScroll();
    expect(scrolled[scrolled.length - 1]).toEqual({ isAtStart: true, isAtEnd: false });
    expect(c.getAriaLabel({ month: 2, year: 2026 })).toBe('February 2026');
    c.ngOnChanges({ locale: { firstChange: false }, selectedDate: {} } as any);
    await new Promise((r) => setTimeout(r, 350));
    c.ngOnDestroy();
    strip.remove();
  });
});
