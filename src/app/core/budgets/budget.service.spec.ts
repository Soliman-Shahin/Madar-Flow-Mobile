import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { DatabaseService } from '../services/database.service';
import { BudgetService } from './budget.service';

/** `set` starts a background sync; let it finish before looking. */
const flush = () => new Promise<void>((r) => setTimeout(r, 40));

describe('BudgetService', () => {
  let service: BudgetService;
  let db: DatabaseService;
  let online = true;
  let remote: any[] = [];
  let puts: { url: string; body: any }[] = [];
  let deletes: string[] = [];

  beforeEach(async () => {
    localStorage.clear();
    online = true;
    remote = [];
    puts = [];
    deletes = [];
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
              return of({ clientId: decodeURIComponent(url.split('/').pop()!), scope: body.scope, categoryId: body.categoryId ?? null, amount: body.amount, currency: body.currency, isDeleted: false, updatedAt: body.updatedAt });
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

  it('saves an overall limit and a category limit under ids that say what they are for', async () => {
    await service.set(null, 15000);
    await service.set('cat1', 2000.456);
    expect(service.limits).toEqual({ overall: 15000, byCategory: { cat1: 2000.46 } });
    expect((await db.budgets.get('b_overall'))?.scope).toBe('overall');
    expect((await db.budgets.get('b_cat_cat1'))?.categoryId).toBe('cat1');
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
    expect((await db.budgets.get('b_overall'))?.synced).toBe(0);
    online = true;
    await service.sync();
    await flush();
    expect(puts[0].url).toBe('/budgets/b_overall');
    expect(puts[0].body).toEqual(jasmine.objectContaining({ scope: 'overall', amount: 9000, currency: 'EGP' }));
    expect((await db.budgets.get('b_overall'))?.synced).toBe(1);
  });

  it('takes limits set on another device, and a newer local edit is not overwritten by an older one', async () => {
    await service.set('cat1', 700);
    await flush();
    const mine = (await db.budgets.get('b_cat_cat1'))!;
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
    expect((await db.budgets.get('b_cat_catA'))?.synced).toBe(0);
  });

  it('keeps people apart', async () => {
    await service.set('cat1', 100);
    await db.budgets.put({ id: 'b_overall', ownerUserId: 'someone-else', scope: 'overall', amount: 1, currency: 'EGP', updatedAt: '2026-12-10T10:00:00.000Z', synced: 1 });
    const l = await service.load();
    expect(l.overall).toBeNull();
  });
});
