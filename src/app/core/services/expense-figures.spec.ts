import { Subject, firstValueFrom, of, throwError } from 'rxjs';
import { SyncStatus } from 'src/app/shared/models/sync.model';
import { ExpenseService } from './expense.service';

/** What the lists and figures read: the server's records and the ones that wait on this phone. */
describe('ExpenseService figures', () => {
  const food = { _id: 'food', type: 'outcome', title: 'Food' };
  const pay = { _id: 'pay-server', _clientId: 'offline_pay', type: 'income', title: 'Pay' };
  const start = new Date('2026-05-01');
  const end = new Date('2026-05-31');
  let local: any[];
  let server: any;
  let merged: any[];
  let service: any;
  const waiting = (row: any) => ({ date: '2026-05-10', _syncStatus: SyncStatus.PENDING, ...row });

  beforeEach(() => {
    local = [];
    merged = [];
    service = Object.create(ExpenseService.prototype);
    Object.assign(service, {
      endpoint: '/expenses',
      expensesCache$: null,
      totalsCache: new Map(),
      expenseReconciledSubject: new Subject<void>(),
      apiService: { get: () => server },
      offlineStorage: {
        getEntities: (type: string) => of(type === 'category' ? [food, pay] : local),
        getEntity: (_t: string, id: string) => of(local.find((e) => e._id === id) ?? null),
        mergeEntities: (_t: string, rows: any[]) => of(merged.push(...rows)),
      },
    });
  });
  const list = (params?: any): Promise<any[]> => firstValueFrom(service.getExpenses(params));

  it('counts an income as income without a connection, by either id of its category', async () => {
    server = throwError(() => ({ status: 0 }));
    local = [
      waiting({ _id: 'a', amount: 1000, category: 'pay-server' }),
      waiting({ _id: 'b', amount: 500, category: 'offline_pay' }),
      waiting({ _id: 'c', amount: 40, category: 'food' }),
      waiting({ _id: 'd', amount: 3, category: food }),
      waiting({ _id: 'e', amount: 9, category: 'food', _isDeleted: true }),
      waiting({ _id: 'f', amount: 9, category: 'food', date: '2026-06-02' }),
    ];
    expect(await firstValueFrom(service.getTotals(start, end))).toEqual({ income: 1500, expenses: 43 });
  });

  for (const params of [undefined, { startDate: start.toISOString(), endDate: end.toISOString() }]) {
    const name = params ? 'a date range' : 'everything';

    it(`shows what waits on this phone over what the server has (${name})`, async () => {
      server = of({
        data: [
          { _id: 's1', amount: 1, date: '2026-05-01', category: food },
          { _id: 's2', amount: 2, date: '2026-05-02', category: food },
          { _id: 's3', _clientId: 'offline_3', amount: 3, date: '2026-05-03', category: food },
        ],
      });
      local = [
        waiting({ _id: 's1', amount: 10, category: 'food' }),
        waiting({ _id: 's2', amount: 2, category: 'food', _isDeleted: true }),
        waiting({ _id: 'offline_3', amount: 30, category: 'food' }),
        waiting({ _id: 'offline_4', amount: 40, category: 'offline_pay', date: '2026-05-20' }),
        { _id: 'old', amount: 5, date: '2026-05-05', category: 'food', _syncStatus: SyncStatus.SYNCED },
      ];
      const rows = await list(params);
      expect(rows.map((e) => [e._id, e.amount])).toEqual([['offline_4', 40], ['s1', 10], ['s3', 30]]);
      expect(rows[0].category.type).toBe('income');
      expect(merged.map((e) => e._id)).toEqual(['s1', 's2', 's3']);
    });

    it(`reads the phone when the network fails, and passes on a refusal (${name})`, async () => {
      local = [waiting({ _id: 'x', amount: 1, category: 'food' }), waiting({ _id: 'y', amount: 2, category: 'food', _isDeleted: true })];
      server = throwError(() => ({ status: 0 }));
      expect((await list(params)).map((e) => e._id)).toEqual(['x']);
      server = throwError(() => ({ status: 500 }));
      await expectAsync(list(params)).toBeRejected();
    });
  }

  it('keeps a filter on category and dates for what waits on this phone', async () => {
    local = [
      waiting({ _id: 'in', amount: 1, category: 'food' }),
      waiting({ _id: 'other', amount: 1, category: 'pay-server' }),
      waiting({ _id: 'late', amount: 1, category: 'food', date: '2026-07-01' }),
    ];
    const params = { category: 'food', startDate: start.toISOString(), endDate: end.toISOString() };
    server = of([]);
    expect((await list(params)).map((e) => e._id)).toEqual(['in']);
    server = throwError(() => ({ status: 0 }));
    expect((await list(params)).map((e) => e._id)).toEqual(['in']);
  });

  it('counts how often each category is used, deleted records left out', async () => {
    server = of([]);
    local = [waiting({ _id: '1', category: 'food' }), waiting({ _id: '2', category: food }), waiting({ _id: '3', category: 'food', _isDeleted: true })];
    expect(((await firstValueFrom(service.getCategoryUsage())) as { counts: unknown }).counts).toEqual({ food: 2 });
  });

  it('opens one record from the phone when it was made there or the network fails', async () => {
    local = [waiting({ _id: 'offline_1' }), waiting({ _id: 's1' })];
    server = throwError(() => ({ status: 0 }));
    expect((await firstValueFrom<any>(service.getExpense('offline_1')))._id).toBe('offline_1');
    expect((await firstValueFrom<any>(service.getExpense('s1')))._id).toBe('s1');
    await expectAsync(firstValueFrom(service.getExpense('gone'))).toBeRejected();
    server = throwError(() => ({ status: 404 }));
    await expectAsync(firstValueFrom(service.getExpense('s1'))).toBeRejected();
  });
});
