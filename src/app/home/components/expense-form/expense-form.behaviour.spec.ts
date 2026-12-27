import { HttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { MenuController, ModalController, ToastController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { MoneyService } from 'src/app/core/money/money.service';
import { VaultService } from 'src/app/core/vault/vault.service';
import { ReceiptStoreService } from 'src/app/core/receipts/receipt-store.service';
import { ReceiptUpgradeService } from 'src/app/core/receipts/receipt-upgrade.service';
import { ErrorHandlerService } from 'src/app/core/services/error-handler.service';
import { ExpenseDraftService } from 'src/app/core/services/expense-draft.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { LoadingService } from 'src/app/core/services/loading.service';
import { SessionLifecycleService } from 'src/app/core/services/session-lifecycle.service';
import { VoiceEntryService } from 'src/app/core/voice/voice-entry.service';
import { AuthService, TokenService } from 'src/app/modules/auth/services';
import { CategoryService } from 'src/app/modules/categories/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ThemeService } from 'src/app/shared/services';
import { AlertService } from 'src/app/shared/services/alert.service';
import { ComponentStateService } from 'src/app/shared/services/component-state.service';
import { ToastService } from 'src/app/shared/services/toast.service';
import { TranslationService } from 'src/app/shared/services/translation.service';
import { ExpenseFormComponent } from './expense-form.component';

/** Filling and saving the form, without its Ionic markup. */
describe('ExpenseFormComponent', () => {
  const food = { _id: 'food', type: 'outcome', title: 'Food' };
  const shop = { _id: 'shop', type: 'outcome', title: 'Shop' };
  const pay = { _id: 'pay', type: 'income', title: 'Pay' };
  const owner = 'form-owner';
  let expenses: { createExpense: jasmine.Spy; updateExpense: jasmine.Spy; deleteExpense: jasmine.Spy };
  let toast: any;
  let dismiss: jasmine.Spy;
  let receipts: { save: jasmine.Spy };
  let upgrade: { run: jasmine.Spy };
  let confirmDelete: jasmine.Spy;
  let prices: { usdPer: Record<string, number>; ratesDate?: string } | null;
  let askedDay: string;

  function open(inputs: Partial<ExpenseFormComponent> = {}) {
    const f = TestBed.createComponent(ExpenseFormComponent);
    Object.assign(f.componentInstance, inputs);
    f.componentInstance.ngOnInit();
    return f.componentInstance;
  }
  const fill = (c: ExpenseFormComponent, value: object) => c.expenseForm.patchValue(value);
  const drafts = () => TestBed.inject(ExpenseDraftService);

  beforeEach(() => {
    localStorage.clear();
    prices = { usdPer: { USD: 1, EGP: 50 } };
    expenses = {
      createExpense: jasmine.createSpy().and.callFake((e: any) => of({ _id: 'new', ...e })),
      updateExpense: jasmine.createSpy().and.callFake((_id: string, e: any) => of({ _id, ...e })),
      deleteExpense: jasmine.createSpy().and.returnValue(of({})),
    };
    toast = jasmine.createSpyObj(['presentSuccessToast', 'presentErrorToast', 'presentWarningToast', 'presentInfoToast']);
    dismiss = jasmine.createSpy().and.resolveTo(true);
    receipts = { save: jasmine.createSpy().and.resolveTo() };
    upgrade = { run: jasmine.createSpy().and.resolveTo() };
    confirmDelete = jasmine.createSpy().and.callFake(async (_name: string, yes: () => Promise<void>) => {
      await yes();
      return true;
    });
    const loading = signal(false);
    const stub = (token: any, useValue: object = {}) => ({ provide: token, useValue });
    TestBed.configureTestingModule({
      imports: [ExpenseFormComponent, TranslateModule.forRoot()],
      providers: [
        stub(ActivatedRoute), stub(Router), stub(HttpClient), stub(MenuController), stub(ToastController),
        stub(LoadingService), stub(SessionLifecycleService), stub(ThemeService),
        stub(TranslationService, { getCurrentLanguage: () => 'en' }),
        stub(AuthService, { user$: of(null), isLoggedIn$: of(true), currentUser: null }),
        stub(TokenService, { getUserId: () => owner }),
        stub(ErrorHandlerService, { handleError: () => undefined }),
        stub(ComponentStateService, { loading, error: signal(null), setLoading: (v: boolean) => loading.set(v), setError: () => undefined }),
        stub(ToastService, toast),
        stub(ModalController, { dismiss }),
        stub(AlertService, { showDeleteConfirm: confirmDelete }),
        stub(ExpenseService, expenses),
        stub(CategoryService, { getCategories: () => of({ data: [food, shop, pay] }) }),
        stub(AccountService, { load: async () => [] }),
        stub(MoneyService, { defaultAccountId: () => 'bank' }),
        stub(VaultService, { pricesOn: async (day: string) => ((askedDay = day), prices) }),
        stub(ProfileService, { getProfile: () => ({ currency: 'EGP' }) }),
        stub(ReceiptStoreService, receipts),
        stub(ReceiptUpgradeService, upgrade),
        stub(VoiceEntryService, { supported: false }),
      ],
    });
    TestBed.overrideComponent(ExpenseFormComponent, { set: { template: '', imports: [], templateUrl: undefined, styleUrls: [], styles: [] } });
  });
  afterEach(() => localStorage.clear());

  it('creates one transaction from what was typed, on the usual account, even when tapped twice', () => {
    const c = open();
    expect(c.submitHint).toBe('EXPENSE.HINT_AMOUNT');
    fill(c, { amount: '12,5' });
    expect(c.submitHint).toBe('EXPENSE.HINT_CATEGORY');
    c.selectCategory('food');
    expect(c.submitHint).toBe('');
    fill(c, { description: '  Lunch ' });
    // a second tap while the first is on its way
    expenses.createExpense.and.callFake((e: any) => {
      c.onSubmit();
      return of({ _id: 'new', ...e });
    });
    c.onSubmit();
    expect(expenses.createExpense).toHaveBeenCalledTimes(1);
    const sent = expenses.createExpense.calls.first().args[0];
    expect(sent).toEqual(jasmine.objectContaining({ amount: 12.5, category: 'food', accountId: 'bank', description: 'Lunch' }));
    expect('type' in sent).toBeFalse();
    expect(dismiss.calls.mostRecent().args[1]).toBe('confirm');
    expect(c.recentCategories.map((x) => x._id)).toEqual(['food']);
  });

  it('never takes a payment in another currency for the same figure in the own one', fakeAsync(() => {
    const prefill = (over: object = {}) => ({ amount: 22.8, currency: 'USD', date: '2026-12-27T11:11:00Z', accountId: 'visa', type: 'outcome', source: 'sms', captureRef: 'fp', ...over } as any);
    const amount = (c: ExpenseFormComponent) => c.expenseForm.get('amount')?.value;
    const c = open({ prefill: prefill() });
    expect([amount(c), c.foreignKey]).toEqual([null, 'EXPENSE.FOREIGN_WAIT']);
    tick();
    expect([amount(c), c.foreignKey]).toEqual([1140, 'EXPENSE.FOREIGN_CONVERTED']);
    expect(askedDay).toBe('2026-12-27');
    // the rate of the day it was paid, when there is one
    prices = { usdPer: { USD: 1, EGP: 47 }, ratesDate: '2026-12-10' };
    const past = open({ prefill: prefill({ date: '2026-12-10T11:11:00Z' }) });
    tick();
    expect([askedDay, amount(past), past.foreignKey]).toEqual(['2026-12-10', 1071.6, 'EXPENSE.FOREIGN_CONVERTED_ON']);
    // what the bank took wins, unless it is too far from the market to be this payment alone
    for (const [taken, shown, key] of [[1120.5, 1120.5, 'TAKEN'], [1500, 1071.6, 'CONVERTED_ON'], [1000, 1071.6, 'CONVERTED_ON'], [null, 1071.6, 'CONVERTED_ON']] as const) {
      const f = open({ prefill: prefill({ taken }) });
      tick();
      expect([amount(f), f.foreignKey]).toEqual([shown, `EXPENSE.FOREIGN_${key}`]);
    }
    // what the person typed meanwhile stays
    const typed = open({ prefill: prefill() });
    typed.expenseForm.get('amount')?.setValue(1200);
    typed.expenseForm.get('amount')?.markAsDirty();
    tick();
    expect(amount(typed)).toBe(1200);
    // no rate: the person types it
    prices = null;
    const none = open({ prefill: prefill() });
    tick();
    expect([amount(none), none.foreignKey]).toEqual([null, 'EXPENSE.FOREIGN_TYPE']);
    const same = open({ prefill: prefill({ currency: 'EGP' }) });
    expect([amount(same), same.foreign]).toEqual([22.8, null]);
  }));

  it('names a transaction after its category when the description is left empty', () => {
    const c = open();
    fill(c, { amount: 5, description: '   ' });
    c.selectCategory('food');
    c.onSubmit();
    expect(expenses.createExpense.calls.first().args[0].description).toBe(food.title);
  });

  it('renames a transaction that only had its category name when the category changes', () => {
    const edit = (description: string) => {
      const c = open({ expense: { _id: 'e1', amount: 5, category: food, description, date: '2026-05-01T09:00:00.000Z', accountId: 'bank' } as any });
      c.selectCategory('shop');
      return c.expenseForm.get('description')?.value;
    };
    expect(edit(food.title)).toBe(shop.title);
    expect(edit('Tea')).toBe('Tea');
  });

  it('saves an edit that only moves the transaction to another account', () => {
    const c = open({ expense: { _id: 'e1', amount: 5, category: food, description: 'Tea', date: '2026-05-01T09:00:00.000Z', accountId: 'bank' } as any });
    expect(c.hasFormChanges()).toBeFalse();
    c.onSubmit();
    expect(expenses.updateExpense).not.toHaveBeenCalled();
    fill(c, { accountId: 'cash' });
    expect(c.hasFormChanges()).toBeTrue();
    c.onSubmit();
    expect(expenses.updateExpense).toHaveBeenCalledOnceWith('e1', jasmine.objectContaining({ accountId: 'cash', amount: 5 }));
  });

  it('never sends a category of the other type, or one that is gone', () => {
    const c = open();
    fill(c, { amount: 5, description: 'x', category: 'food' });
    c.changeType('income');
    expect(c.expenseForm.value.category).toBe('');
    expect(c.filteredCategories.map((x) => x._id)).toEqual(['pay']);
    for (const category of ['food', 'deleted']) {
      fill(c, { category });
      c.onSubmit();
    }
    expect(expenses.createExpense).not.toHaveBeenCalled();
    fill(c, { category: 'pay' });
    c.onSubmit();
    expect(expenses.createExpense).toHaveBeenCalledTimes(1);
  });

  it('keeps the form open with what was typed when saving fails', () => {
    const c = open();
    fill(c, { amount: 5, description: 'x', category: 'food' });
    expenses.createExpense.and.returnValue(throwError(() => ({ status: 500 })));
    c.onSubmit();
    expect(toast.presentErrorToast).toHaveBeenCalled();
    expenses.createExpense.and.returnValue(throwError(() => ({ code: 'PLAN_LIMIT_EXCEEDED', error: { code: 'PLAN_LIMIT_EXCEEDED' } })));
    c.onSubmit();
    expect(toast.presentWarningToast).toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();
    expect(c.expenseForm.value.amount).toBe(5);
  });

  describe('draft', () => {
    const half = { type: 'outcome' as const, amount: 999, category: 'shop', description: 'Half typed', date: '2026-05-01T09:00:00.000Z' };

    it('brings back what was typed, and is gone once saved or thrown away', fakeAsync(() => {
      const c = open();
      fill(c, { amount: 70, description: 'Taxi' });
      tick(300);
      c.ngOnDestroy();
      const again = open();
      expect(again.expenseForm.value).toEqual(jasmine.objectContaining({ amount: 70, description: 'Taxi' }));
      fill(again, { category: 'food' });
      again.onSubmit();
      tick(300);
      expect(drafts().get(owner)).toBeNull();
      drafts().save(owner, half);
      const third = open();
      third.discardDraft();
      expect(drafts().get(owner)).toBeNull();
      expect(third.expenseForm.value).toEqual(jasmine.objectContaining({ amount: null, accountId: 'bank' }));
      tick(300);
    }));

    it('does not write over a captured payment, and is still there after it is saved', fakeAsync(() => {
      drafts().save(owner, half);
      const c = open({ prefill: { amount: 250, description: 'Carrefour', date: '2026-05-02T09:00:00.000Z', accountId: 'card', type: 'outcome', source: 'sms', captureRef: 'ref-1' } });
      expect(c.expenseForm.value).toEqual(jasmine.objectContaining({ amount: 250, description: 'Carrefour', accountId: 'card' }));
      c.selectCategory('food');
      tick(300);
      c.onSubmit();
      expect(expenses.createExpense).toHaveBeenCalledOnceWith(jasmine.objectContaining({ amount: 250, source: 'sms', captureRef: 'ref-1' }));
      expect(drafts().get(owner)?.amount).toBe(999);
    }));
  });

  describe('receipt', () => {
    const scan = (extraction: object) => ({ thumb: 't', image: 'i', extraction: { items: [], source: 'offline', confidence: {}, ...extraction } }) as any;

    it('replaces what an earlier scan left, and asks to check what was not read', () => {
      const c = open();
      c.onReceiptScanned(scan({ total: 80, merchant: 'Shop A', date: '2026-05-03', source: 'online' }));
      expect(new Date(c.expenseForm.value.date).getDate()).toBe(3);
      expect([c.checkAmount, c.checkDate, c.checkDescription]).toEqual([false, false, false]);
      c.onConvertedAmount(4000);
      expect(c.expenseForm.value.amount).toBe(4000);
      c.onReceiptScanned(scan({}));
      expect(c.expenseForm.value).toEqual(jasmine.objectContaining({ amount: null, description: '' }));
      expect([c.checkAmount, c.checkDate, c.checkDescription]).toEqual([true, true, true]);
      c.onReceiptCleared();
      expect(c.receiptScan).toBeNull();
      expect(c.checkAmount).toBeFalse();
    });

    it('is kept with the saved transaction and suggests the same category next time', async () => {
      const c = open();
      c.onReceiptScanned(scan({ total: 80, merchant: 'Zed Corner', items: [{ name: 'Milk', amount: 80 }] }));
      fill(c, { category: 'shop' });
      c.onSubmit();
      await Promise.resolve();
      expect(receipts.save).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'new', ownerUserId: owner, total: 80, items: [{ name: 'Milk', amount: 80 }] }));
      await Promise.resolve();
      expect(upgrade.run).toHaveBeenCalled();
      const next = open();
      next.onReceiptScanned(scan({ total: 10, merchant: 'Zed Corner' }));
      expect(next.expenseForm.value.category).toBe('shop');
    });
  });

  it('offers favourites, then recent, then the rest, six at most and no repeats', () => {
    localStorage.setItem(`madarflow.transaction-category-shortcuts.v1.${owner}`, JSON.stringify({ favoriteCategoryIds: ['shop', 'gone'], recentCategoryIds: ['shop', 7] }));
    const c = open();
    expect(c.quickCategories.map((x) => x._id)).toEqual(['shop', 'food']);
    c.toggleFavoriteCategory('shop', new Event('click'));
    c.toggleFavoriteCategory('food', new Event('click'));
    expect(c.isFavoriteCategory('food')).toBeTrue();
    expect(c.quickCategories.map((x) => x._id)).toEqual(['food', 'shop']);
  });

  it('deletes only after a yes, and stays open when the delete fails', async () => {
    const expense = { _id: 'e1', _clientId: 'offline_1', amount: 5, category: food, description: 'Tea', date: '2026-05-01' } as any;
    const c = open({ expense });
    confirmDelete.and.resolveTo(false);
    await c.onDelete();
    expect(c.isDeleteSubmitting).toBeFalse();
    expect(expenses.deleteExpense).not.toHaveBeenCalled();
    confirmDelete.and.callFake(async (_n: string, yes: () => Promise<void>) => { await yes(); return true; });
    expenses.deleteExpense.and.returnValue(throwError(() => ({ status: 500 })));
    await c.onDelete();
    expect(dismiss).not.toHaveBeenCalled();
    expenses.deleteExpense.and.returnValue(of({}));
    await c.onDelete();
    expect(expenses.deleteExpense).toHaveBeenCalledWith('e1', 'offline_1');
    expect(dismiss).toHaveBeenCalledWith(null, 'delete');
  });

  it('fills the form from what was said, without changing a chosen category', () => {
    const c = open() as any;
    c.applyVoice(['قبضت 3000 مرتب']);
    expect(c.isIncomeType).toBeTrue();
    expect(c.expenseForm.value.amount).toBe('3000');
    c.applyVoice([]);
    expect(c.expenseForm.value.amount).toBe('3000');
  });
});
