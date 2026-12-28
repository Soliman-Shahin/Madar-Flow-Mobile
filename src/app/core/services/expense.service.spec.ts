import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { ExpenseService } from './expense.service';

/** Offline-first routing of the expense service: when to call the API, when to save locally. */
function harness(options: { online?: boolean } = {}) {
  const calls = { post: [] as any[], put: [] as any[], delete: [] as string[], tracked: [] as string[], savedOffline: [] as any[], hardRemoved: [] as string[], forgotten: [] as any[] };
  const service = Object.create(ExpenseService.prototype) as any;
  service.endpoint = '/expenses';
  service.expensesCache$ = 'stale-cache';
  service.totalsCache = new Map([['k', 'stale']]);
  service.expenseReconciledSubject = new Subject<void>();
  service.reconciled = 0;
  service.expenseReconciledSubject.subscribe(() => service.reconciled++);
  service.telemetry = { track: (name: string) => calls.tracked.push(name) };
  service.connectionService = { isOnline: () => options.online !== false };
  service.offlineStorage = {
    saveSyncedEntity: () => of(null),
    removeEntityHard: (_type: string, id: string) => {
      calls.hardRemoved.push(id);
      return Promise.resolve();
    },
    deleteEntity: (_type: string, id: string) => {
      calls.delete.push(id);
      return of(true);
    },
  };
  service.receiptSync = {
    forget: (ids: any[]) => {
      calls.forgotten.push(ids);
      return Promise.resolve();
    },
  };
  service.apiService = {
    post: (_p: string, body: any) => {
      calls.post.push(body);
      return service.nextResponse ?? of({ _id: 'server-1', ...body });
    },
    put: (_p: string, body: any) => {
      calls.put.push(body);
      return service.nextResponse ?? of({ _id: 'server-1', ...body });
    },
    delete: (p: string) => {
      calls.delete.push(p);
      return service.nextResponse ?? of({ success: true });
    },
  };
  service._saveOffline = (type: string, data: any) => {
    calls.savedOffline.push({ type, data });
    return of({ ...data, _id: data._id ?? 'offline_x' });
  };
  return { service, calls };
}

describe('ExpenseService offline-first routing', () => {
  it('saves locally when the device is offline and never calls the API', async () => {
    const { service, calls } = harness({ online: false });
    await firstValueFrom(service.createExpense({ description: 'a', amount: 1 }));
    expect(calls.post.length).toBe(0);
    expect(calls.savedOffline.map((c) => c.type)).toEqual(['CREATE']);
    expect(calls.tracked).toEqual(['transaction_added']);
  });

  it('posts online, drops stale caches and announces the change', async () => {
    const { service, calls } = harness();
    const created = (await firstValueFrom(service.createExpense({ description: 'a', amount: 1 }))) as any;
    expect(created._id).toBe('server-1');
    expect(calls.post.length).toBe(1);
    expect(service.expensesCache$).toBeNull();
    expect(service.totalsCache.size).toBe(0);
    expect(service.reconciled).toBe(1);
    expect(calls.savedOffline.length).toBe(0);
  });

  it('announces a change only once it is written on this device, where the screens read it', async () => {
    const { service } = harness();
    for (const change of [() => service.createExpense({ amount: 5 }), () => service.updateExpense('server-1', { amount: 6 })]) {
      service.reconciled = 0;
      const written = new Subject<null>();
      service.offlineStorage.saveSyncedEntity = () => written;
      await firstValueFrom(change());
      expect(service.reconciled).toBe(0);
      written.complete();
      expect(service.reconciled).toBe(1);
    }
    let removed = () => {};
    service.offlineStorage.removeEntityHard = () => new Promise<void>((done) => (removed = done));
    service.reconciled = 0;
    await firstValueFrom(service.deleteExpense('server-1'));
    expect(service.reconciled).toBe(0);
    removed();
    await Promise.resolve();
    expect(service.reconciled).toBe(1);
  });

  it('keeps an expense whose category was created offline in the local queue', async () => {
    const { service, calls } = harness();
    await firstValueFrom(service.createExpense({ description: 'a', amount: 1, category: 'offline_cat' }));
    expect(calls.post.length).toBe(0);
    expect(calls.savedOffline.length).toBe(1);
  });

  it('falls back to the local queue on a network failure (status 0)', async () => {
    const { service, calls } = harness();
    service.nextResponse = throwError(() => ({ status: 0 }));
    await firstValueFrom(service.createExpense({ description: 'a', amount: 1 }));
    expect(calls.savedOffline.map((c) => c.type)).toEqual(['CREATE']);
  });

  it('keeps the id it sent, so a lost answer does not make a second record', async () => {
    const { service, calls } = harness();
    service.nextResponse = throwError(() => ({ status: 0 }));
    await firstValueFrom(service.createExpense({ description: 'a', amount: 1 }));
    const sent = calls.post[0]._clientId;
    expect(sent).toMatch(/^offline_/);
    expect(calls.savedOffline[0].data).toEqual(jasmine.objectContaining({ _id: sent, _clientId: sent }));
  });

  it('surfaces a server error instead of hiding it in the offline queue', async () => {
    const { service, calls } = harness();
    service.nextResponse = throwError(() => ({ status: 400, error: { message: 'bad' } }));
    await expectAsync(firstValueFrom(service.createExpense({ description: 'a', amount: 1 }))).toBeRejected();
    expect(calls.savedOffline.length).toBe(0);
  });

  it('updates locally for offline ids and online for server ids', async () => {
    const { service, calls } = harness();
    await firstValueFrom(service.updateExpense('offline_7', { amount: 3 }));
    expect(calls.put.length).toBe(0);
    expect(calls.savedOffline[0]).toEqual({ type: 'UPDATE', data: jasmine.objectContaining({ _id: 'offline_7', amount: 3 }) });

    await firstValueFrom(service.updateExpense('abc123', { amount: 4 }));
    expect(calls.put.length).toBe(1);
  });

  it('updates fall back offline only on network failure', async () => {
    const net = harness();
    net.service.nextResponse = throwError(() => ({ status: 0 }));
    await firstValueFrom(net.service.updateExpense('abc123', { amount: 4 }));
    expect(net.calls.savedOffline.length).toBe(1);

    const srv = harness();
    srv.service.nextResponse = throwError(() => ({ status: 403 }));
    await expectAsync(firstValueFrom(srv.service.updateExpense('abc123', { amount: 4 }))).toBeRejected();
    expect(srv.calls.savedOffline.length).toBe(0);
  });

  it('soft-deletes locally when offline, and reports an offline result', async () => {
    const { service, calls } = harness({ online: false });
    const result = await firstValueFrom(service.deleteExpense('abc123'));
    expect(result).toEqual({ success: true, offline: true });
    expect(calls.delete).toEqual(['abc123']);
    expect(service.reconciled).toBe(1);
  });

  it('deletes through the API when online and falls back only on network failure', async () => {
    const ok = harness();
    await firstValueFrom(ok.service.deleteExpense('abc123'));
    expect(ok.calls.delete).toContain('/expenses/abc123');
    // the server already removed it, so nothing is left waiting to sync
    expect(ok.calls.hardRemoved).toEqual(['abc123']);
    expect(ok.calls.delete).not.toContain('abc123');

    const net = harness();
    net.service.nextResponse = throwError(() => ({ status: 0 }));
    const result = await firstValueFrom(net.service.deleteExpense('abc123'));
    expect(result).toEqual({ success: true, offline: true });

    const srv = harness();
    srv.service.nextResponse = throwError(() => ({ status: 404 }));
    await expectAsync(firstValueFrom(srv.service.deleteExpense('abc123'))).toBeRejected();
  });

  it('drops the receipt kept with a deleted transaction under both of its ids', async () => {
    const { service, calls } = harness();
    await firstValueFrom(service.deleteExpense('server-id-1', 'client-id-1'));
    expect(calls.forgotten).toEqual([['server-id-1', 'client-id-1']]);
  });

  it('filters the records of this device like the server does while offline', async () => {
    const { service } = harness();
    service.apiService.get = () => throwError(() => ({ status: 0 }));
    const row = (_id: string, description: string, category: string, date: string) => ({ _id, description, category, date, amount: 1 });
    service.offlineStorage.getEntities = (type: string) => of(type === 'category'
      ? [{ _id: 'food', type: 'outcome' }, { _id: 'pay', type: 'income' }]
      : [row('a', 'Tea shop', 'food', '2026-01-05'), row('b', 'Rent', 'food', '2026-03-05'), row('c', 'tea refund', 'pay', '2026-03-06')]);
    const ids = async (params: any) => ((await firstValueFrom(service.getExpenses(params, true))) as any[]).map((e) => e._id);
    expect(await ids({ search: 'TEA' })).toEqual(['c', 'a']);
    expect(await ids({ search: 'tea', type: 'outcome' })).toEqual(['a']);
    expect(await ids({ startDate: '2026-03-01', endDate: '2026-03-31' })).toEqual(['c', 'b']);
    expect(await ids({ search: 'tea', limit: 1 })).toEqual(['c']);
    expect(await ids({ categories: 'food,other' })).toEqual(['b', 'a']);
    // one day: the last one made comes first, also while it waits to be sent
    service.offlineStorage.getEntities = (type: string) => of(type === 'category' ? [] : [
      { ...row('first', '', 'food', '2026-03-05'), createdAt: '2026-03-05T05:29:00Z', _lastModified: '2026-03-05T09:00:00Z' },
      { ...row('offline_x', '', 'food', '2026-03-05'), _lastModified: '2026-03-05T05:53:00Z' },
    ]);
    expect(await ids({ limit: 9 })).toEqual(['offline_x', 'first']);
  });

  it('reads every page, with or without a filter, and only the newest when asked for a few', async () => {
    const { service } = harness();
    const asked: any[] = [];
    const all = Array.from({ length: 2300 }, (_, i) => ({ _id: `e${i}`, date: '2026-01-01', amount: 1 }));
    service.expensesCache$ = null;
    service.offlineStorage.getEntities = () => of([]);
    service.offlineStorage.mergeEntities = () => of(true);
    service.apiService.get = (_path: string, params: any) => {
      const skip = Number(params.get('skip'));
      const limit = Number(params.get('limit') ?? 50); // what the server does
      asked.push([params.get('startDate'), skip]);
      return of({ data: all.slice(skip, skip + limit), total: all.length, hasMore: skip + limit < all.length });
    };
    const got = (await firstValueFrom(service.getExpenses())) as any[];
    expect(new Set(got.map((e) => e._id)).size).toBe(2300);
    expect(got.length).toBe(2300);
    asked.length = 0;
    expect((await firstValueFrom(service.getExpenses({ startDate: 'x' }, true)) as any[]).length).toBe(2300);
    expect(asked).toEqual([['x', 0], ['x', 1000], ['x', 2000]]);
    expect((await firstValueFrom(service.getExpenses({ limit: 5 }, true)) as any[]).length).toBe(5);
  });
});
