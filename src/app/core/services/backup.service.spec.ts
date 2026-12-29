import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import { SyncStatus } from 'src/app/shared/models/sync.model';
import { AccountService } from '../accounts/account.service';
import { BudgetService } from '../budgets/budget.service';
import { TransferService } from '../transfers/transfer.service';
import { VaultService } from '../vault/vault.service';
import { BackupService } from './backup.service';
import { DatabaseService } from './database.service';
import { EncryptionService } from './encryption.service';
import { OfflineStorageService } from './offline-storage.service';

/** The real services on a real IndexedDB; only the network and the signed-in person are faked. */
async function phone(initialOwner = 'u1') {
  const state = { owner: initialOwner as string | null, online: true };
  const db = new DatabaseService() as any;
  db.name = `MadarFlowDB-backup-${Date.now()}-${Math.random()}`;
  await db.open();
  const token = { getUserId: () => state.owner, user: () => null };
  const make = (type: any, extra = {}) =>
    Object.assign(Object.create(type.prototype), {
      db,
      token,
      tokenService: token,
      api: {},
      connection: { isOnline: () => false },
      profile: { getProfile: () => ({ currency: 'EGP' }) },
      assetsSubject: new BehaviorSubject([]),
      accountsSubject: new BehaviorSubject([]),
      usageSubject: new BehaviorSubject(null),
      subject: new BehaviorSubject([]),
      ...extra,
    });
  const queue = new BehaviorSubject({ operations: [] as any[] });
  const offlineStorage = make(OfflineStorageService, { syncQueueSubject: queue, syncQueue$: queue });
  const stores = [AccountService, TransferService, VaultService, BudgetService].map((t) => make(t));
  stores.forEach((s) => (s.sync = async () => state.online));
  const [accountService, transferService, vaultService, budgetService] = stores;
  const service: BackupService = make(BackupService, {
    BACKUP_VERSION: '1.0.0',
    MAX_BACKUP_HISTORY: 10,
    offlineStorage,
    accountService,
    transferService,
    vaultService,
    budgetService,
    encryptionService: new EncryptionService(),
    storageService: { get: () => null, set: () => undefined },
    expenseService: { notifyExpenseReconciled: () => undefined },
    sync: { syncMetadata$: of({ isSyncing: false }), syncAll: () => of(state.online) },
  });
  const put = (table: string, row: any) => db[table].put({ ownerUserId: state.owner, updatedAt: '2026-01-01T00:00:00.000Z', synced: 1, ...row });
  const live = async (table: string) =>
    (await db[table].where('ownerUserId').equals(state.owner).toArray()).filter((r: any) => !r._isDeleted && !r.deleted);
  return {
    state, db, service, put, live, budgetService,
    backup: (password?: string) => firstValueFrom(service.createFullBackup(!!password, password)).then((b) => JSON.stringify(b)),
    restore: async (file: string, password?: string) => firstValueFrom(service.restoreFromBackup(await service.importBackup(file, password))),
    /** What the server does with everything that waits: each new record gets its id there. */
    pushAll: async () => {
      for (const op of await db.syncOperations.toArray()) {
        await firstValueFrom(offlineStorage.reconcileServerId(op.entityType, op.entityId, `srv-${op.entityId}`));
        await db.syncOperations.delete(op.id);
      }
    },
    close: async () => { db.close(); await db.delete(); },
  };
}
type Phone = Awaited<ReturnType<typeof phone>>;

async function fill(p: Phone) {
  await p.put('categories', { _id: 'c-food', title: 'Food', type: 'outcome', icon: 'x', color: '#111' });
  await p.put('categories', { _id: 'c-pay', title: 'Salary', type: 'income', icon: 'x', color: '#222' });
  await p.put('accounts', { id: 'account-1', name: 'Bank', kind: 'bank', currency: 'EGP', openingBalance: 500, isArchived: false });
  await p.put('accounts', { id: 'account-2', name: 'Cash', kind: 'cash', currency: 'EGP', openingBalance: 0, isArchived: false });
  await p.put('transfers', { id: 'transfer-1', fromAccountId: 'account-1', toAccountId: 'account-2', amount: 50, currency: 'EGP', date: '2026-02-01T00:00:00.000Z', source: 'atm' });
  await p.put('assets', { id: 'asset-0001', type: 'gold', name: 'Ring', status: 'held', purchasedAt: '2026-01-01T00:00:00.000Z', cost: { amount: 900, currency: 'EGP' }, details: { grams: 5, karat: 21, form: 'jewelry' }, note: 'gift' });
  await p.put('budgets', { id: 'u1:b_overall', scope: 'overall', amount: 5000, currency: 'EGP' });
  await p.put('budgets', { id: 'u1:b_cat_c-food', scope: 'category', categoryId: 'c-food', amount: 700, currency: 'EGP' });
  // more than one page of the server's list
  for (let i = 0; i < 60; i++)
    await p.put('expenses', { _id: `e${i}`, description: `Expense ${i}`, amount: i + 1, category: { _id: 'c-food', title: 'Food' }, date: '2026-02-01T00:00:00.000Z', accountId: 'account-1', source: 'sms', _syncStatus: SyncStatus.SYNCED });
}

describe('backup and restore', () => {
  let p: Phone;
  beforeEach(async () => {
    p = await phone();
    await fill(p);
  });
  afterEach(async () => p.close());

  it('lists a file in the history only when it was kept', async () => {
    const saved = jasmine.createSpy();
    let outcome = 'cancelled';
    Object.assign(p.service as any, { storageService: { get: () => null, set: saved }, fileShare: { deliver: async () => outcome } });
    const file = JSON.parse(await p.backup());
    await p.service.exportBackup(file, 't');
    expect(saved).not.toHaveBeenCalled();
    outcome = 'shared';
    await p.service.exportBackup(file, 't');
    expect(saved.calls.mostRecent().args[1].length).toBe(1);
  });

  it('brings everything back into an empty account, linked as it was', async () => {
    const file = await p.backup();
    for (const t of ['expenses', 'categories', 'accounts', 'transfers', 'assets', 'budgets']) await p.db[t].clear();

    expect(await p.restore(file)).toBeTrue();

    const categories = await p.live('categories');
    const food = categories.find((c: any) => c.title === 'Food');
    const expenses = await p.live('expenses');
    expect(expenses.length).toBe(60);
    expect(new Set(expenses.map((e: any) => e.category))).toEqual(new Set([food._id]));
    expect(expenses[0]).toEqual(jasmine.objectContaining({ accountId: 'account-1', source: 'sms', _syncStatus: SyncStatus.PENDING }));
    expect((await p.live('accounts')).map((a: any) => [a.id, a.openingBalance, a.synced])).toEqual([['account-1', 500, 0], ['account-2', 0, 0]]);
    expect((await p.live('transfers'))[0]).toEqual(jasmine.objectContaining({ id: 'transfer-1', amount: 50, source: 'atm', synced: 0 }));
    expect((await p.live('assets'))[0]).toEqual(jasmine.objectContaining({ name: 'Ring', note: 'gift', synced: 0 }));
    expect(p.budgetService.limits).toEqual({ overall: 5000, byCategory: { [food._id]: 700 } });

    // every record waits to be sent, categories before what needs them
    const ops = (await p.db.syncOperations.toArray()).sort((a: any, b: any) => a.timestamp - b.timestamp);
    expect(ops.length).toBe(62);
    expect(ops.slice(0, 2).every((o: any) => o.entityType === 'category' && o.type === 'CREATE')).toBeTrue();
  });

  it('brings back what was deleted after the backup and keeps newer changes', async () => {
    const file = await p.backup();
    await p.db.expenses.update('e1', { _isDeleted: true });
    await p.db.expenses.update('e2', { amount: 999 });
    await p.db.accounts.update('account-1', { openingBalance: 800 });
    await p.db.budgets.update('u1:b_overall', { amount: 6000 });
    await p.db.assets.update('asset-0001', { name: 'New name' });
    await p.db.transfers.update('transfer-1', { deleted: true });

    await p.restore(file);

    const expenses = await p.live('expenses');
    expect(expenses.length).toBe(60);
    expect(expenses.filter((e: any) => e.description === 'Expense 1').length).toBe(1);
    expect(expenses.find((e: any) => e._id === 'e2').amount).toBe(999);
    expect((await p.db.accounts.get('account-1')).openingBalance).toBe(800);
    expect((await p.db.budgets.get('u1:b_overall')).amount).toBe(6000);
    expect((await p.db.assets.get('asset-0001')).name).toBe('New name');
    expect((await p.live('transfers')).length).toBe(1);
    expect(await p.db.syncOperations.count()).toBe(1);
  });

  it('never makes a second copy, however often a backup is restored', async () => {
    const file = await p.backup();
    await p.db.expenses.update('e1', { _isDeleted: true });
    await p.restore(file);
    await p.restore(file);
    await p.pushAll();
    await p.restore(file);
    const later = await p.backup();
    await p.restore(later);
    expect((await p.live('expenses')).length).toBe(60);

    // deleted once more: both files bring back the same one
    const again = (await p.live('expenses')).find((e: any) => e.description === 'Expense 1');
    await p.db.expenses.update(again._id, { _isDeleted: true });
    await p.restore(file);
    await p.pushAll();
    await p.restore(later);
    expect((await p.live('expenses')).length).toBe(60);
  });

  it('keeps income as income when its category was deleted', async () => {
    await p.put('expenses', { _id: 'pay', description: 'Pay', amount: 100, category: 'c-pay', date: '2026-02-01T00:00:00.000Z' });
    await p.db.categories.update('c-pay', { _isDeleted: true });
    const file = await p.backup();
    await p.db.expenses.clear();
    await p.restore(file);
    const pay = (await p.live('expenses')).find((e: any) => e.description === 'Pay');
    expect((await p.db.categories.get(pay.category)).type).toBe('income');
  });

  it('changes nothing when it fails half way', async () => {
    const file = await p.backup();
    await p.db.expenses.clear();
    spyOn(p.budgetService, 'restoreFromBackup').and.rejectWith(new Error('disk full'));
    spyOn(console, 'error');
    expect(await p.restore(file)).toBeFalse();
    expect(await p.db.expenses.count()).toBe(0);
    expect(await p.db.syncOperations.count()).toBe(0);
  });

  it('does not restore without the latest data of the account', async () => {
    const file = await p.backup();
    p.state.online = false;
    await expectAsync(p.restore(file)).toBeRejectedWith(jasmine.objectContaining({ code: 'BACKUP_NEEDS_CONNECTION' }));
  });

  it('refuses a backup of another account and touches nothing', async () => {
    const file = await p.backup();
    p.state.owner = 'u2';
    await expectAsync(p.restore(file)).toBeRejectedWith(jasmine.objectContaining({ code: 'BACKUP_OWNER_MISMATCH' }));
    expect((await p.live('expenses')).length).toBe(0);
  });

  it('opens an encrypted backup with its password only', async () => {
    const file = await p.backup('sesame');
    expect(file).not.toContain('Ring');
    await expectAsync(p.service.importBackup(file, 'wrong')).toBeRejectedWith(jasmine.objectContaining({ code: 'BACKUP_CRYPTO_FAILURE' }));
    await p.db.assets.clear();
    expect(await p.restore(file, 'sesame')).toBeTrue();
    expect((await p.live('assets')).length).toBe(1);
  });

  it('refuses damaged files', async () => {
    const good = JSON.parse(await p.backup());
    const files = [
      '{"version":"1.0.0"',
      '{}',
      JSON.stringify({ ...good, version: '9' }),
      JSON.stringify({ ...good, data: { ...good.data, expenses: undefined } }),
      JSON.stringify({ ...good, data: { ...good.data, expenses: [{ _id: 'x', amount: 'ten' }] } }),
    ];
    for (const f of files) await expectAsync(p.service.importBackup(f)).toBeRejectedWith(jasmine.objectContaining({ code: 'BACKUP_INVALID' }));
  });

  it('restores a file from before accounts, the vault and budgets, and skips bad entries', async () => {
    const old = JSON.parse(await p.backup());
    delete old.data.accounts;
    delete old.data.transfers;
    delete old.data.budgets;
    old.data.vault = [null, { id: 'asset-bad1', type: 'gold', name: 'No grams', details: {} }];
    await p.db.expenses.clear();
    expect(await p.restore(JSON.stringify(old))).toBeTrue();
    expect((await p.live('expenses')).length).toBe(60);
    expect((await p.live('assets')).length).toBe(1);
  });
});
