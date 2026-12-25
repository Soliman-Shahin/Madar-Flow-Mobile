import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { TokenService } from 'src/app/modules/auth/services';
import { AccountService } from '../accounts/account.service';
import { BudgetService } from '../budgets/budget.service';
import { DatabaseService } from '../services/database.service';
import { ExpenseService } from '../services/expense.service';
import { OfflineStorageService } from '../services/offline-storage.service';
import { SyncService } from '../services/sync.service';
import { TransferService } from '../transfers/transfer.service';
import { VaultService } from '../vault/vault.service';
import { MoneyService } from './money.service';

describe('MoneyService', () => {
  const bank = { id: 'bank', name: 'Bank', kind: 'bank', currency: 'EGP', openingBalance: 100, isArchived: false };
  let owner: string | null;
  let expenses: any[];
  let money: MoneyService;
  let stores: Record<'accounts' | 'transfers' | 'vault' | 'budgets', any>;
  let reconciled: Subject<void>;
  let syncMetadata: BehaviorSubject<any>;
  let saveEntity: jasmine.Spy;
  const table = (rows: () => any[]) => ({
    where: () => ({ equals: (id: string) => ({ toArray: async () => rows().filter((r) => r.ownerUserId === id) }) }),
  });
  const settle = () => new Promise((done) => setTimeout(done, 250));

  beforeEach(() => {
    owner = 'me';
    expenses = [
      { _id: 'e1', ownerUserId: 'me', accountId: 'bank', amount: 40, category: 'food' },
      { _id: 'e2', ownerUserId: 'me', accountId: 'bank', amount: 500, category: 'pay' },
      { _id: 'e3', ownerUserId: 'me', accountId: null, amount: 7, category: 'food' },
      { _id: 'e4', ownerUserId: 'me', accountId: null, amount: 9, category: 'food', _isDeleted: true },
      { _id: 'e5', ownerUserId: 'other', accountId: 'bank', amount: 9999, category: 'food' },
    ];
    const store = (extra: object) => ({
      load: jasmine.createSpy().and.resolveTo([]),
      sync: jasmine.createSpy().and.resolveTo(true),
      ...extra,
    });
    stores = {
      accounts: store({ accounts: [bank], accounts$: of([bank]) }),
      transfers: store({ transfers: [], transfers$: of([]) }),
      vault: store({ assets: [], assets$: of([]), prices: null, prices$: of(null), goldOverride: null, refreshPrices: jasmine.createSpy().and.resolveTo(null) }),
      budgets: store({}),
    };
    reconciled = new Subject();
    syncMetadata = new BehaviorSubject<any>({ lastSyncTime: null });
    saveEntity = jasmine.createSpy().and.callFake((_type: string, change: any) => {
      Object.assign(expenses.find((e) => e._id === change._id), change);
      return of(change);
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: DatabaseService, useValue: { expenses: table(() => expenses), categories: table(() => [{ _id: 'food', ownerUserId: 'me', type: 'outcome' }, { _id: 'pay', ownerUserId: 'me', type: 'income' }]) } },
        { provide: TokenService, useValue: { getUserId: () => owner } },
        { provide: AccountService, useValue: stores.accounts },
        { provide: TransferService, useValue: stores.transfers },
        { provide: VaultService, useValue: stores.vault },
        { provide: BudgetService, useValue: stores.budgets },
        { provide: ProfileService, useValue: { getProfile: () => ({ currency: 'EGP' }), profile$: of(null) } },
        { provide: ExpenseService, useValue: { expenseReconciled$: reconciled } },
        { provide: OfflineStorageService, useValue: { saveEntity } },
        { provide: SyncService, useValue: { syncMetadata$: syncMetadata } },
      ],
    });
    money = TestBed.inject(MoneyService);
  });
  afterEach(() => money.stop());

  it('adds up the signed-in person records only', async () => {
    const picture = await money.refresh();
    expect(picture?.balances).toEqual({ bank: 560 });
    expect(picture?.unlinked).toEqual({ count: 1, net: -7 });
    owner = null;
    expect(await money.refresh()).toBeNull();
    expect(money.picture).toBeNull();
  });

  it('gives a caller that asks during a pass the new figures, not the old ones', async () => {
    const first = money.refresh();
    expenses.push({ _id: 'e6', ownerUserId: 'me', accountId: 'bank', amount: 60, category: 'food' });
    const second = await money.refresh();
    await first;
    expect(second?.balances['bank']).toBe(500);
  });

  it('ties the records of no account to the chosen one, and skips one that cannot be saved', async () => {
    expenses.push({ _id: 'bad', ownerUserId: 'me', accountId: null, amount: 1, category: 'food' });
    const save = saveEntity.and.callFake((_t: string, c: any) => {
      if (c._id === 'bad') return throwError(() => new Error('full'));
      Object.assign(expenses.find((e) => e._id === c._id), c);
      return of(c);
    });
    expect(await money.linkUnlinked('bank')).toBe(1);
    expect(save.calls.allArgs().map((a) => a[1]._id)).toEqual(['e3', 'bad']);
    expect(money.picture?.balances['bank']).toBe(553);
    expect(money.picture?.unlinked.count).toBe(1);
  });

  it('follows record changes and every sync, once per sync', async () => {
    money.start();
    money.start();
    await settle();
    expect(stores.accounts.sync).toHaveBeenCalledTimes(1);
    expenses.push({ _id: 'e7', ownerUserId: 'me', accountId: 'bank', amount: 10, category: 'food' });
    reconciled.next();
    await settle();
    expect(money.picture?.balances['bank']).toBe(550);

    const at = new Date();
    syncMetadata.next({ lastSyncTime: at });
    syncMetadata.next({ lastSyncTime: new Date(at) });
    await settle();
    for (const s of Object.values(stores)) expect(s.sync).toHaveBeenCalledTimes(2);

    money.stop();
    expect(money.picture).toBeNull();
  });
});
