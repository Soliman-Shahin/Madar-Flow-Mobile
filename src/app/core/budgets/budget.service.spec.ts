import { TestBed } from '@angular/core/testing';
import Dexie from 'dexie';
import { defer, of } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { DatabaseService } from '../services/database.service';
import { BudgetService } from './budget.service';
import { Budget } from './budget.types';

/** `set` starts a background sync; let it finish before looking. */
const flush = () => new Promise<void>((r) => setTimeout(r, 40));

describe('BudgetService', () => {
  let service: BudgetService;
  let db: DatabaseService;
  let online = true;
  let remote: any[] = [];
  let puts: { url: string; body: any }[] = [];
  let deletes: string[] = [];
  /** Runs once while a save is on its way, before its answer arrives. */
  let during: (() => Promise<void>) | undefined;

  beforeEach(async () => {
    localStorage.clear();
    online = true;
    remote = [];
    puts = [];
    deletes = [];
    during = undefined;
    TestBed.configureTestingModule({
      providers: [
        { provide: TokenService, useValue: { getUserId: () => 'u1' } },
        { provide: ProfileService, useValue: { getProfile: () => ({ currency: 'EGP' }) } },
        { provide: ConnectionService, useValue: { isOnline: () => online } },
        {
          provide: ApiService,
          useValue: {
            get: () => of(remote),
            put: (url: string, body: any) => {
              puts.push({ url, body });
              const answer = { clientId: decodeURIComponent(url.split('/').pop()!), scope: body.scope, categoryId: body.categoryId ?? null, amount: body.amount, currency: body.currency, isDeleted: false, updatedAt: body.updatedAt };
              return defer(async () => {
                const act = during;
                during = undefined;
                await act?.();
                return answer;
              });
            },
            delete: (url: string) => {
              deletes.push(url);
              return of({});
            },
          },
        },
      ],
    });
    service = TestBed.inject(BudgetService);
    db = TestBed.inject(DatabaseService);
    await db.budgets.clear();
  });

  // a sync still running would answer in the next test
  afterEach(flush);

  it('saves an overall limit and a category limit under ids that say what they are for', async () => {
    await service.set(null, 15000);
    await service.set('cat1', 2000.456);
    expect(service.limits).toEqual({ overall: 15000, byCategory: { cat1: 2000.456 } });
    expect((await db.budgets.get('u1:b_overall'))?.scope).toBe('overall');
    expect((await db.budgets.get('u1:b_cat_cat1'))?.categoryId).toBe('cat1');
  });

  it('removes a limit with a missing or non-positive amount, and tells the account', async () => {
    await service.set('cat1', 500);
    await flush();
    await service.set('cat1', null);
    await flush();
    expect(service.limits.byCategory).toEqual({});
    expect(deletes).toContain('/budgets/b_cat_cat1');
  });

  it('sends what was set offline once back online', async () => {
    online = false;
    await service.set(null, 9000);
    expect(puts.length).toBe(0);
    expect((await db.budgets.get('u1:b_overall'))?.synced).toBe(0);
    online = true;
    await service.sync();
    await flush();
    expect(puts[0].url).toBe('/budgets/b_overall');
    expect(puts[0].body).toEqual(jasmine.objectContaining({ scope: 'overall', amount: 9000, currency: 'EGP' }));
    expect((await db.budgets.get('u1:b_overall'))?.synced).toBe(1);
  });

  it('takes limits set on another device, and a newer local edit is not overwritten by an older one', async () => {
    await service.set('cat1', 700);
    await flush();
    const mine = (await db.budgets.get('u1:b_cat_cat1'))!;
    remote = [
      { clientId: 'b_overall', scope: 'overall', categoryId: null, amount: 12000, currency: 'EGP', isDeleted: false, updatedAt: '2026-12-10T10:00:00.000Z' },
      { clientId: 'b_cat_cat1', scope: 'category', categoryId: 'cat1', amount: 1, currency: 'EGP', isDeleted: false, updatedAt: '2000-01-01T00:00:00.000Z' },
    ];
    await service.sync();
    expect(service.limits.overall).toBe(12000);
    expect(service.limits.byCategory['cat1']).toBe(mine.amount);
  });

  it('drops a limit that was removed on another device', async () => {
    remote = [{ clientId: 'b_overall', scope: 'overall', categoryId: null, amount: 12000, currency: 'EGP', isDeleted: false, updatedAt: '2026-12-10T10:00:00.000Z' }];
    await service.sync();
    expect(service.limits.overall).toBe(12000);
    remote = [{ clientId: 'b_overall', scope: 'overall', categoryId: null, amount: 12000, currency: 'EGP', isDeleted: true, updatedAt: '2026-12-11T10:00:00.000Z' }];
    await service.sync();
    expect(service.limits.overall).toBeNull();
  });

  it('moves limits that were kept only on this phone into the account, once', async () => {
    localStorage.setItem('madarflow.budgets.v1.u1', JSON.stringify({ catA: 300, catB: -4, '../x': 5 }));
    const l = await service.load();
    expect(l.byCategory).toEqual({ catA: 300 });
    expect(localStorage.getItem('madarflow.budgets.v1.u1')).toBeNull();
    expect((await db.budgets.get('u1:b_cat_catA'))?.synced).toBe(0);
  });

  it('keeps people apart', async () => {
    await service.set('cat1', 100);
    await db.budgets.put({ id: 'someone-else:b_overall', ownerUserId: 'someone-else', scope: 'overall', amount: 1, currency: 'EGP', updatedAt: '2026-12-10T10:00:00.000Z', synced: 1 });
    const l = await service.load();
    expect(l.overall).toBeNull();
    await service.set(null, 800);
    expect((await db.budgets.get('someone-else:b_overall'))?.amount).toBe(1);
  });

  it('sends a change made while the previous one was on its way', async () => {
    online = false;
    await service.set(null, 100);
    online = true;
    during = () => service.set(null, 900);
    await service.sync();
    await flush();
    expect(puts.map((p) => p.body.amount)).toEqual([100, 900]);
    expect(await db.budgets.get('u1:b_overall')).toEqual(jasmine.objectContaining({ amount: 900, synced: 1 }));
  });

  it('a limit set on top of one from a phone whose clock is ahead still counts as newer', async () => {
    remote = [{ clientId: 'b_overall', scope: 'overall', categoryId: null, amount: 12000, currency: 'EGP', isDeleted: false, updatedAt: '2099-01-01T00:00:00.000Z' }];
    await service.sync();
    await service.set(null, 50);
    await flush();
    expect(service.limits.overall).toBe(50);
    expect(puts[0].body.updatedAt > remote[0].updatedAt).toBeTrue();
  });

  it('a limit kept only on this phone never replaces the one in the account', async () => {
    localStorage.setItem('madarflow.budgets.v1.u1', JSON.stringify({ catA: 300 }));
    remote = [{ clientId: 'b_cat_catA', scope: 'category', categoryId: 'catA', amount: 700, currency: 'EGP', isDeleted: false, updatedAt: '2026-01-01T00:00:00.000Z' }];
    await service.load();
    await service.sync();
    expect(service.limits.byCategory).toEqual({ catA: 700 });
  });

  it('follows a category made offline to the id it gets in the account', async () => {
    online = false;
    await service.set('offline_1', 250);
    await db.categories.put({ _id: 'server-1', _clientId: 'offline_1', ownerUserId: 'u1' } as any);
    expect((await service.load()).byCategory).toEqual({ 'server-1': 250 });
    online = true;
    await service.sync();
    expect(puts.map((p) => p.url)).toEqual(['/budgets/b_cat_server-1']);
    expect(deletes).toEqual(['/budgets/b_cat_offline_1']);
    await db.categories.delete('server-1');
  });

  it('keeps the budgets of the previous version of the app', async () => {
    const name = `MadarFlowDB-budgets-${Date.now()}`;
    const old = new Dexie(name);
    old.version(9).stores({ budgets: 'id, ownerUserId, [ownerUserId+synced]' });
    await old.table('budgets').put({ id: 'b_overall', ownerUserId: 'u1', scope: 'overall', amount: 5, currency: 'EGP', updatedAt: '2026-01-01T00:00:00.000Z', synced: 0 });
    old.close();
    const upgraded = new DatabaseService();
    (upgraded as any).name = name;
    await upgraded.open();
    const rows: Budget[] = await upgraded.budgets.toArray();
    expect(rows).toEqual([jasmine.objectContaining({ id: 'u1:b_overall', amount: 5, synced: 0 })]);
    await upgraded.delete();
  });
});
