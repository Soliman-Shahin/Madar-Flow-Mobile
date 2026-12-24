import { BehaviorSubject, from, of, throwError } from 'rxjs';
import { DatabaseService } from '../services/database.service';
import { OfflineStorageService } from '../services/offline-storage.service';
import { TransferService } from '../transfers/transfer.service';
import { entriesFromRecords } from '../money/money-entries';
import { VaultService } from '../vault/vault.service';
import { AccountService } from './account.service';

/** The accounts of one phone on a real IndexedDB, and a server that behaves like the real one. */
async function phone() {
  let owner: string = `owner-${Date.now()}-${Math.random()}`;
  const db = new DatabaseService() as any;
  db.name = `MadarFlowDB-accounts-${owner}`;
  await db.open();
  const rows: Record<string, Map<string, any>> = { accounts: new Map(), transfers: new Map(), 'vault/assets': new Map() };
  const server = {
    rows,
    puts: [] as string[],
    limit: null as number | null,
    /** Runs while a request is on its way, before its answer arrives. */
    during: async () => undefined as void,
    put(kind: string, id: string, row: any) {
      rows[kind].set(id, { clientId: id, isDeleted: false, ...row });
    },
  };
  const api = {
    get: (path: string) => {
      if (path === '/vault/usage') return of({ used: rows['vault/assets'].size, limit: server.limit });
      if (path === '/accounts/usage') return of({ used: rows['accounts'].size, limit: server.limit });
      return of([...rows[path.slice(1)].values()]);
    },
    put: (path: string, body: any) => {
      const [, kind, id] = path.match(/^\/(.+)\/([^/]+)$/)!;
      server.puts.push(id);
      const old = rows[kind].get(id);
      if (!old && server.limit !== null && rows[kind].size >= server.limit)
        return throwError(() => ({ status: 403, error: { code: 'PLAN_LIMIT_EXCEEDED' } }));
      if (!old || old.updatedAt <= body.updatedAt) server.put(kind, id, body);
      return from(server.during().then(() => rows[kind].get(id) ?? old));
    },
    delete: (path: string) => {
      const [, kind, id] = path.match(/^\/(.+)\/([^/]+)$/)!;
      const old = rows[kind].get(id);
      if (old) rows[kind].set(id, { ...old, isDeleted: true, updatedAt: new Date().toISOString() });
      return of({});
    },
  };
  const make = (type: any) => {
    const s = Object.create(type.prototype);
    Object.assign(s, {
      db,
      api,
      connection: { isOnline: () => true },
      token: { getUserId: () => owner },
      syncing: false,
      syncAgain: false,
      assetsSubject: new BehaviorSubject([]),
      accountsSubject: new BehaviorSubject([]),
      usageSubject: new BehaviorSubject(null),
      subject: new BehaviorSubject([]),
    });
    return s;
  };
  const accounts: AccountService = make(AccountService);
  const transfers: TransferService = make(TransferService);
  const vault: VaultService = make(VaultService);
  const row = (id: string) => db.accounts.get(id);
  const seed = (id: string, over = {}) =>
    db.accounts.put({ id, ownerUserId: owner, name: id, kind: 'bank', currency: 'EGP', openingBalance: 100, isArchived: false, updatedAt: '2026-01-01T00:00:00.000Z', synced: 1, ...over });
  return {
    db, server, accounts, transfers, vault, row, seed,
    get owner() { return owner; },
    signInAs(id: string) { owner = id; },
    close: async () => { db.close(); await db.delete(); },
  };
}

const serverAccount = (over = {}) => ({ name: 'Bank', kind: 'bank', currency: 'EGP', openingBalance: 100, isArchived: false, updatedAt: '2026-02-01T00:00:00.000Z', ...over });

const asset = (over = {}) => ({ id: 'asset-01', type: 'other' as const, name: 'Watch', status: 'held' as const, purchasedAt: '2026-01-01T00:00:00.000Z', cost: { amount: 80, currency: 'EGP' }, details: { currentValue: 90 }, ...over });

describe('the vault on two phones', () => {
  let p: Awaited<ReturnType<typeof phone>>;
  beforeEach(async () => (p = await phone()));
  afterEach(async () => p.close());
  const mine = (over = {}) => p.db.assets.put({ ...asset(), ownerUserId: p.owner, updatedAt: '2026-01-01T00:00:00.000Z', synced: 1, ...over });
  const theirs = (over = {}) => p.server.put('vault/assets', 'asset-01', { ...asset(), updatedAt: '2026-02-01T00:00:00.000Z', ...over });
  const settle = () => new Promise((r) => setTimeout(r, 50));

  it('sends an edit made while the previous one was on its way', async () => {
    await mine({ synced: 0 });
    let once = true;
    p.server.during = async () => {
      if (!once) return;
      once = false;
      await p.vault.save(asset({ name: 'Second' }));
    };
    await p.vault.sync();
    expect(p.server.rows['vault/assets'].get('asset-01').name).toBe('Second');
    expect(await p.db.assets.get('asset-01')).toEqual(jasmine.objectContaining({ name: 'Second', synced: 1 }));
  });

  it('drops an item that the other phone deleted before this one could send its older edit', async () => {
    await mine({ synced: 0 });
    theirs({ isDeleted: true });
    await p.vault.sync();
    expect(p.vault.assets).toEqual([]);
  });

  it('an edit from a phone with a slow clock still replaces what it was made on', async () => {
    const ahead = new Date(Date.now() + 3_600_000).toISOString();
    await mine({ updatedAt: ahead });
    theirs({ updatedAt: ahead });
    await p.vault.save(asset({ name: 'Mine' }));
    await settle();
    expect(p.server.rows['vault/assets'].get('asset-01').name).toBe('Mine');
  });

  it('sends an item the plan had refused once there is room for it', async () => {
    p.server.limit = 0;
    await p.vault.save(asset());
    await settle();
    expect((await p.db.assets.get('asset-01')).limited).toBeTrue();
    p.server.limit = 3;
    await p.vault.sync();
    await p.vault.sync();
    expect(p.server.rows['vault/assets'].has('asset-01')).toBeTrue();
    expect((await p.db.assets.get('asset-01')).limited).toBeFalsy();
  });

  it('never sends one person’s items after another one signed in', async () => {
    await mine({ synced: 0 });
    await mine({ id: 'asset-02', synced: 0 });
    p.server.during = async () => p.signInAs('someone-else');
    await p.vault.sync();
    expect(p.server.puts.length).toBe(1);
  });
});

describe('accounts and transfers on two phones', () => {
  let p: Awaited<ReturnType<typeof phone>>;
  beforeEach(async () => (p = await phone()));
  afterEach(async () => p.close());

  it('sends an edit made while the previous one was on its way', async () => {
    await p.seed('account-01', { synced: 0 });
    let once = true;
    p.server.during = async () => {
      if (!once) return;
      once = false;
      await p.accounts.save({ ...(await p.row('account-01')), openingBalance: 777 });
    };
    await p.accounts.sync();
    expect(p.server.rows['accounts'].get('account-01').openingBalance).toBe(777);
    expect(await p.row('account-01')).toEqual(jasmine.objectContaining({ openingBalance: 777, synced: 1 }));
  });

  it('sends a delete made while the create was on its way', async () => {
    const made = (await p.transfers.create({ fromAccountId: 'account-01', toAccountId: 'account-02', amount: 5, currency: 'EGP', date: '2026-01-01T00:00:00.000Z', source: 'manual' }))!;
    let once = true;
    p.server.during = async () => {
      if (!once) return;
      once = false;
      await p.transfers.remove(made.id);
    };
    await p.transfers.sync();
    await new Promise((r) => setTimeout(r, 50));
    await p.transfers.sync();
    expect(p.server.rows['transfers'].get(made.id).isDeleted).toBeTrue();
    expect(await p.db.transfers.count()).toBe(0);
  });

  it('drops a transfer that the other phone deleted before this one could send it again', async () => {
    const t = { id: 'transfer-01', ownerUserId: p.owner, fromAccountId: 'account-01', toAccountId: 'account-02', amount: 5, currency: 'EGP', date: '2026-01-01T00:00:00.000Z', source: 'manual', updatedAt: '2026-01-01T00:00:00.000Z', synced: 0 };
    await p.db.transfers.put(t);
    p.server.put('transfers', t.id, { ...t, isDeleted: true, updatedAt: '2026-01-02T00:00:00.000Z' });
    await p.transfers.sync();
    expect(p.transfers.transfers).toEqual([]);
  });

  it('keeps an account removed elsewhere when a transfer here still uses it', async () => {
    await p.seed('account-01');
    await p.db.transfers.put({ id: 'transfer-01', ownerUserId: p.owner, fromAccountId: 'account-01', toAccountId: 'account-02', amount: 5, synced: 1 });
    p.server.put('accounts', 'account-01', serverAccount({ isDeleted: true }));
    await p.accounts.sync();
    expect(await p.row('account-01')).toEqual(jasmine.objectContaining({ isArchived: true, deleted: false }));
  });

  it('counts what uses an account: transactions and transfers, not the deleted ones', async () => {
    await p.db.expenses.bulkPut([
      { _id: 'e1', ownerUserId: p.owner, accountId: 'account-01' },
      { _id: 'e2', ownerUserId: p.owner, accountId: 'account-01', _isDeleted: true },
      { _id: 'e3', ownerUserId: p.owner, accountId: 'account-02' },
    ]);
    await p.db.transfers.bulkPut([
      { id: 't1', ownerUserId: p.owner, fromAccountId: 'account-02', toAccountId: 'account-01' },
      { id: 't2', ownerUserId: p.owner, fromAccountId: 'account-01', toAccountId: 'account-02', deleted: true },
    ]);
    expect(await p.accounts.useCount('account-01')).toBe(2);
  });

  it('an edit from a phone with a slow clock still replaces what it was made on', async () => {
    const ahead = new Date(Date.now() + 3_600_000).toISOString();
    await p.seed('account-01', { updatedAt: ahead });
    p.server.put('accounts', 'account-01', serverAccount({ updatedAt: ahead }));
    await p.accounts.save({ ...(await p.row('account-01')), openingBalance: 555 });
    await p.accounts.sync();
    await new Promise((r) => setTimeout(r, 50));
    expect(p.server.rows['accounts'].get('account-01').openingBalance).toBe(555);
  });

  it('sends an account the plan had refused once there is room for it', async () => {
    p.server.limit = 0;
    await p.seed('account-01', { synced: 0 });
    await p.accounts.sync();
    expect((await p.row('account-01')).limited).toBeTrue();
    p.server.limit = 3;
    await p.accounts.sync();
    await p.accounts.sync();
    expect(p.server.rows['accounts'].has('account-01')).toBeTrue();
    expect((await p.row('account-01')).limited).toBeFalsy();
  });

  it('never sends one person’s accounts after another one signed in', async () => {
    await p.seed('account-01', { synced: 0 });
    await p.seed('account-02', { synced: 0 });
    p.server.during = async () => p.signInAs('someone-else');
    await p.accounts.sync();
    expect(p.server.puts.length).toBe(1);
  });

  it('income stays income after its category is deleted online', async () => {
    const storage = Object.create(OfflineStorageService.prototype) as any;
    Object.assign(storage, { db: p.db, tokenService: { getUserId: () => p.owner }, syncQueueSubject: new BehaviorSubject({ operations: [] }) });
    await p.db.categories.put({ _id: 'salary', type: 'income', ownerUserId: p.owner });
    storage.removeEntityHard('category', 'salary');
    await new Promise((r) => setTimeout(r, 100));
    const categories = await p.db.categories.toArray();
    const { entries } = entriesFromRecords([{ amount: 1000, category: 'salary', accountId: 'account-01' }], categories);
    expect(entries[0].type).toBe('income');
    expect(categories.filter((c: any) => !c._isDeleted)).toEqual([]);
  });
});
