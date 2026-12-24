import { BehaviorSubject, firstValueFrom, of, throwError } from 'rxjs';
import { DatabaseService } from './database.service';
import { OfflineStorageService, lastSyncKey } from './offline-storage.service';
import { SyncService } from './sync.service';
import { SyncStatus } from 'src/app/shared/models/sync.model';

/**
 * One device of an account that is used on two: the real sync engine on a real IndexedDB, and a
 * scripted server that answers as if the other device had been busy.
 */
async function device() {
  const owner = `owner-${Date.now()}-${Math.random()}`;
  const tokenService = { getUserId: () => owner, user: () => null };
  const db = new DatabaseService() as any;
  db.name = `MadarFlowDB-two-devices-${owner}`;
  await db.open();

  const storage = Object.create(OfflineStorageService.prototype) as any;
  storage.db = db;
  storage.tokenService = tokenService;
  storage.syncQueueSubject = new BehaviorSubject({ operations: [] });
  storage.syncQueue$ = storage.syncQueueSubject.asObservable();

  const server = {
    pulls: [] as any[],
    pushes: [] as any[],
    pull: (_params: any): any => ({ entities: [], conflicts: [] }),
    push: (_entities: any[]): any => ({}),
  };
  const sync = Object.create(SyncService.prototype) as any;
  Object.assign(sync, {
    isOnline: true,
    syncInProgress: false,
    syncConfig: { batchSize: 50 },
    PULL_PAGE_SIZE: 100,
    tokenService,
    offlineStorage: storage,
    expenseService: { notifyExpenseReconciled: () => undefined },
    telemetry: { track: () => undefined },
    syncMetadataSubject: new BehaviorSubject<any>({ lastSyncTime: null }),
    syncProgressSubject: new BehaviorSubject<any>({}),
    apiService: {
      get: (_path: string, params: any) => {
        server.pulls.push(params);
        return of(server.pull(params));
      },
      post: (_path: string, body: any) => {
        server.pushes.push(body.entities);
        const result = server.push(body.entities);
        return result instanceof Error
          ? throwError(() => result)
          : of({ success: true, conflicts: [], errors: [], ...result });
      },
    },
  });

  return {
    owner,
    storage,
    server,
    sync: () => firstValueFrom<boolean>(sync.syncAll()),
    save: (row: any, type = 'UPDATE') =>
      firstValueFrom<any>(storage.saveEntity('expense', row, type)),
    remove: (id: string) =>
      firstValueFrom<boolean>(storage.deleteEntity('expense', id)),
    merge: (...rows: any[]) =>
      firstValueFrom<boolean>(storage.mergeEntities('expense', rows)),
    row: (id: string) => db.expenses.get(id),
    operations: () => db.syncOperations.toArray(),
    close: async () => {
      localStorage.removeItem(lastSyncKey(owner));
      db.close();
      await db.delete();
    },
  };
}

const fromServer = (id: string, version: number, extra = {}) => ({
  _id: id,
  _entityType: 'expense',
  description: id,
  amount: version * 10,
  _version: version,
  _lastModified: '2026-01-01T00:00:00.000Z',
  ...extra,
});

describe('one account on two devices', () => {
  let d: Awaited<ReturnType<typeof device>>;
  beforeEach(async () => (d = await device()));
  afterEach(async () => d.close());

  it('pulls every page of the other device changes', async () => {
    d.server.pull = ({ offset }) => ({
      entities: Array.from({ length: offset < 200 ? 100 : 30 }, (_, i) =>
        fromServer(`e${offset + i}`, 1)
      ),
      conflicts: [],
      hasMore: offset < 200,
    });
    expect(await d.sync()).toBeTrue();
    expect(d.server.pulls.map((p) => p.offset)).toEqual([0, 100, 200]);
    expect(await d.storage.db.expenses.count()).toBe(230);
  });

  it('asks next time from the time of the server, not of this device', async () => {
    d.server.pull = () => ({
      entities: [],
      conflicts: [],
      lastSyncTime: '2026-01-05T10:00:00.000Z',
    });
    await d.sync();
    await d.sync();
    expect(d.server.pulls.map((p) => p.lastSyncTime)).toEqual([
      undefined,
      '2026-01-05T10:00:00.000Z',
    ]);
  });

  it('fetches everything again after the offline data was cleared', async () => {
    d.server.pull = () => ({
      entities: [],
      lastSyncTime: '2026-01-05T10:00:00.000Z',
    });
    await d.sync();
    await firstValueFrom(d.storage.clearOfflineData());
    await d.sync();
    expect(d.server.pulls[1].lastSyncTime).toBeUndefined();
  });

  it('does not move the sync time when the push fails', async () => {
    await d.merge(fromServer('e1', 1));
    await d.save({ _id: 'e1', amount: 99 });
    d.server.push = () => new Error('offline');
    expect(await d.sync()).toBeFalse();
    expect(localStorage.getItem(lastSyncKey(d.owner))).toBeNull();
    expect((await d.operations()).length).toBe(1);
  });

  it('takes the newer revision even when the clock of this device is ahead', async () => {
    await d.merge(
      fromServer('e1', 1, { _lastModified: '2030-01-01T00:00:00.000Z' })
    );
    await d.merge(fromServer('e1', 2));
    expect((await d.row('e1')).amount).toBe(20);
  });

  it('ignores a list answer that is older than what it already has', async () => {
    await d.merge(fromServer('e1', 3));
    await d.merge(
      fromServer('e1', 2, { _lastModified: '2030-01-01T00:00:00.000Z' })
    );
    expect((await d.row('e1')).amount).toBe(30);
  });

  it('keeps an offline edit, and what it was based on, until it is pushed', async () => {
    await d.merge(fromServer('e1', 1));
    await d.save({ _id: 'e1', amount: 99 });
    await d.merge(
      fromServer('e1', 2, { _lastModified: '2030-01-01T00:00:00.000Z' })
    );
    expect(await d.row('e1')).toEqual(
      jasmine.objectContaining({ amount: 99, _syncStatus: SyncStatus.PENDING })
    );
    d.server.push = () => ({
      conflicts: [{ _id: 'e1', conflictId: 'c1' }],
    });
    d.server.pull = () => ({
      entities: [fromServer('e1', 2)],
      conflicts: [{ conflictId: 'c1' }],
    });
    await d.sync();
    expect(d.server.pushes[0][0]._baseVersion).toBe(1);
    expect(await d.row('e1')).toEqual(
      jasmine.objectContaining({ amount: 99, _syncStatus: SyncStatus.CONFLICT })
    );
  });

  it('replaces the open conflict when the item is edited again', async () => {
    await d.merge(fromServer('e1', 1));
    await d.save({ _id: 'e1', amount: 98 });
    d.server.push = () => ({ conflicts: [{ _id: 'e1', conflictId: 'c1' }] });
    d.server.pull = () => ({ entities: [], conflicts: [{ conflictId: 'c1' }] });
    await d.sync();
    await d.save({ _id: 'e1', amount: 99 });
    await d.sync();
    expect(d.server.pushes[1][0]).toEqual(
      jasmine.objectContaining({
        amount: 99,
        _baseVersion: 1,
        _supersedesConflictId: 'c1',
      })
    );
    expect((await d.operations()).length).toBe(1);
  });

  it('is released when the conflict was settled on the other device', async () => {
    await d.merge(fromServer('e1', 1));
    await d.save({ _id: 'e1', amount: 99 });
    d.server.push = () => ({ conflicts: [{ _id: 'e1', conflictId: 'c1' }] });
    d.server.pull = () => ({ entities: [], conflicts: [{ conflictId: 'c1' }] });
    await d.sync();
    d.server.pull = () => ({ entities: [fromServer('e1', 3)], conflicts: [] });
    await d.sync();
    expect(await d.operations()).toEqual([]);
    expect(await d.row('e1')).toEqual(
      jasmine.objectContaining({ amount: 30, _syncStatus: SyncStatus.SYNCED })
    );
  });

  it('keeps an edit made while the push of the previous one is running', async () => {
    await d.merge(fromServer('e1', 1));
    await d.save({ _id: 'e1', amount: 98 });
    const [sent] = await d.operations();
    await d.save({ _id: 'e1', amount: 99 });
    // now the answer to the first edit arrives
    await d.storage.removeFromSyncQueue(sent.id);
    await d.storage.markSynced('expense', 'e1', 2);

    await d.sync();
    expect(d.server.pushes[0]).toEqual([
      jasmine.objectContaining({ amount: 99, _baseVersion: 2 }),
    ]);
    expect(await d.operations()).toEqual([]);
  });

  it('turns an edit made while the create is running into an update', async () => {
    await d.save({ _id: 'offline_1', amount: 1 }, 'CREATE');
    const [sent] = await d.operations();
    await d.save({ _id: 'offline_1', amount: 2 });
    await d.storage.removeFromSyncQueue(sent.id);
    await firstValueFrom(
      d.storage.reconcileServerId('expense', 'offline_1', 'server-1')
    );
    await d.storage.markSynced('expense', 'server-1', 1, 'offline_1');
    expect(await d.operations()).toEqual([
      jasmine.objectContaining({
        type: 'UPDATE',
        entityId: 'server-1',
        baseServerVersion: 1,
      }),
    ]);
  });

  it('sends only the delete when an item was edited and then deleted offline', async () => {
    await d.merge(fromServer('e1', 4));
    await d.save({ _id: 'e1', amount: 99 });
    await d.remove('e1');
    await d.sync();
    expect(d.server.pushes[0]).toEqual([
      jasmine.objectContaining({
        _id: 'e1',
        _operationType: 'DELETE',
        _baseVersion: 4,
      }),
    ]);
  });

  it('sends nothing for an item that was created and deleted offline', async () => {
    await d.save({ _id: 'offline_1', amount: 1 }, 'CREATE');
    await d.remove('offline_1');
    await d.sync();
    expect(d.server.pushes).toEqual([]);
    expect(await d.row('offline_1')).toBeUndefined();
  });

  it('keeps a plan refusal when editing, but still sends the delete', async () => {
    await d.merge(fromServer('e1', 1));
    await d.save({ _id: 'e1', amount: 98 });
    const [refused] = await d.operations();
    await d.storage.recordSyncFailure(refused.id, 'PLAN_LIMIT_EXCEEDED');
    await d.save({ _id: 'e1', amount: 99 });
    expect((await d.operations())[0]).toEqual(
      jasmine.objectContaining({
        status: SyncStatus.ERROR,
        error: 'PLAN_LIMIT_EXCEEDED',
      })
    );
    await d.remove('e1');
    await d.sync();
    expect(d.server.pushes[0][0]._operationType).toBe('DELETE');
  });

  it('forgets an offline edit once the item was saved online', async () => {
    await d.merge(fromServer('e1', 1));
    await d.save({ _id: 'e1', amount: 99 });
    await firstValueFrom(
      d.storage.saveSyncedEntity('expense', fromServer('e1', 2))
    );
    await d.sync();
    expect(d.server.pushes).toEqual([]);
  });

  it('learns about a delete, and an old list cannot bring the item back', async () => {
    await d.merge(fromServer('e1', 1));
    await d.merge(fromServer('e1', 2, { _isDeleted: true }));
    await d.merge(fromServer('e1', 1));
    expect((await d.row('e1'))._isDeleted).toBeTrue();
  });
});
