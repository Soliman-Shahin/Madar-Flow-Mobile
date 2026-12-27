import { WritableSignal, signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, Subject, firstValueFrom, of, throwError } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';
import { SyncStatus } from 'src/app/shared/models/sync.model';
import { ToastService } from 'src/app/shared/services/toast.service';
import { ApiService } from './api.service';
import { ConnectionService } from './connection.service';
import { ExpenseService } from './expense.service';
import { OfflineStorageService } from './offline-storage.service';
import { PlanService } from './plan.service';
import { SyncService } from './sync.service';
import { TelemetryService } from './telemetry.service';

/** When the engine starts a sync by itself, and what it does with conflicts. */
describe('SyncService engine', () => {
  let connection: BehaviorSubject<any>;
  let queue: BehaviorSubject<any>;
  let user: WritableSignal<any>;
  let limitsIncreased: Subject<void>;
  let api: { get: jasmine.Spy; post: jasmine.Spy };
  let storage: any;
  let syncAll: jasmine.Spy;
  const online = { online: true, backendReachable: true };
  const pending = (n: number) => ({ operations: Array.from({ length: n }, () => ({ status: SyncStatus.PENDING })) });

  function engine(): SyncService {
    const service = TestBed.inject(SyncService);
    syncAll = spyOn(service, 'syncAll').and.returnValue(of(true));
    return service;
  }

  beforeEach(() => {
    localStorage.removeItem('sync_config');
    user = signal<any>(null);
    connection = new BehaviorSubject<any>({ online: false, backendReachable: false });
    queue = new BehaviorSubject<any>(pending(0));
    limitsIncreased = new Subject();
    api = { get: jasmine.createSpy(), post: jasmine.createSpy() };
    storage = {
      syncQueue$: queue,
      getStorageSize: () => of(3),
      requeuePlanLimitedOperations: jasmine.createSpy().and.resolveTo(1),
      finalizeConflictResolution: jasmine.createSpy().and.returnValue(of(true)),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api },
        { provide: OfflineStorageService, useValue: storage },
        { provide: ConnectionService, useValue: { getConnectionStatus: () => connection } },
        { provide: ExpenseService, useValue: {} },
        { provide: TokenService, useValue: { getUserId: () => 'me', user } },
        { provide: TelemetryService, useValue: { track: () => undefined } },
        { provide: ToastService, useValue: {} },
        { provide: PlanService, useValue: { limitsIncreased$: limitsIncreased } },
      ],
    });
  });
  afterEach(() => localStorage.removeItem('sync_config'));

  /** Ends the interval, which would keep fakeAsync open. */
  const quiet = (service: SyncService) => service.updateConfig({ autoSync: false });

  it('syncs when the server is reachable again, not when only the network is', fakeAsync(() => {
    const service = engine();
    connection.next({ online: true, backendReachable: false });
    tick(2000);
    expect(syncAll).not.toHaveBeenCalled();
    connection.next(online);
    connection.next({ ...online });
    tick(2000);
    expect(syncAll).toHaveBeenCalledTimes(1);
    expect(service.isOnlineStatus()).toBeTrue();
    quiet(service);
  }));

  it('fetches everything soon after a sign-in, once', fakeAsync(() => {
    const service = engine();
    connection.next(online);
    tick(2000);
    syncAll.calls.reset();
    localStorage.setItem('sync_lastSyncTime_me', '2026-01-02T03:04:05.000Z');
    user.set({ _id: 'me' });
    TestBed.tick();
    let last: Date | null | undefined;
    service.syncMetadata$.subscribe((m) => (last = m.lastSyncTime)).unsubscribe();
    expect(last?.toISOString()).toBe('2026-01-02T03:04:05.000Z'); // shown offline too
    localStorage.removeItem('sync_lastSyncTime_me');
    user.set({ _id: 'me', name: 'renamed' });
    TestBed.tick();
    tick(3000);
    expect(syncAll).toHaveBeenCalledTimes(1);
    quiet(service);
  }));

  it('sends a burst of edits as one sync, and does not repeat for old work', fakeAsync(() => {
    const service = engine();
    connection.next(online);
    tick(2000);
    syncAll.calls.reset();
    queue.next(pending(1));
    tick(1000);
    queue.next(pending(2));
    tick(3000);
    expect(syncAll).toHaveBeenCalledTimes(1);
    queue.next(pending(1));
    tick(5000);
    expect(syncAll).toHaveBeenCalledTimes(1);
    let waiting = -1;
    service.getPendingCount().subscribe((n) => (waiting = n));
    expect(waiting).toBe(1);
    quiet(service);
  }));

  it('keeps edits on the phone while offline or when automatic sync is off', fakeAsync(() => {
    const service = engine();
    queue.next(pending(1));
    tick(4000);
    quiet(service);
    connection.next(online);
    queue.next(pending(2));
    tick(4000);
    expect(syncAll).not.toHaveBeenCalled();
  }));

  it('syncs on its interval only while connected', fakeAsync(() => {
    const service = engine();
    service.updateConfig({ syncInterval: 60000 });
    tick(60000);
    expect(syncAll).not.toHaveBeenCalled();
    connection.next(online);
    tick(2000);
    syncAll.calls.reset();
    tick(60000);
    expect(syncAll).toHaveBeenCalledTimes(1);
    quiet(service);
  }));

  it('tries refused items again as soon as the plan allows more', fakeAsync(() => {
    const service = engine();
    connection.next(online);
    tick(2000);
    syncAll.calls.reset();
    limitsIncreased.next();
    tick();
    expect(storage.requeuePlanLimitedOperations).toHaveBeenCalled();
    expect(syncAll).toHaveBeenCalledTimes(1);
    quiet(service);
  }));

  it('keeps its settings inside safe limits, also ones stored before', () => {
    localStorage.setItem('sync_config', JSON.stringify({ syncInterval: 5, maxRetries: 99, batchSize: 5000, autoSync: false }));
    const service = engine();
    expect(service.getConfig()).toEqual(jasmine.objectContaining({ syncInterval: 300000, maxRetries: 10, batchSize: 100, autoSync: false }));
    service.updateConfig({ syncInterval: 900000, maxRetries: -4, batchSize: -1 });
    expect(service.getConfig()).toEqual(jasmine.objectContaining({ syncInterval: 900000, maxRetries: 1, batchSize: 1 }));
    expect(JSON.parse(localStorage.getItem('sync_config')!)).toEqual(jasmine.objectContaining({ syncInterval: 900000, batchSize: 1 }));
  });

  describe('conflicts', () => {
    const choice = { conflictId: 'c1', entityId: 'e1', entityType: 'expense', resolution: 'local' };
    let service: SyncService;
    beforeEach(() => {
      localStorage.setItem('sync_config', JSON.stringify({ autoSync: false }));
      service = engine();
      connection.next(online);
      api.get.and.returnValue(of([{}, {}]));
    });
    const left = () => firstValueFrom(service.getConflictCount());

    it('stores the result of a choice here and counts one less', async () => {
      await firstValueFrom(service.getConflicts());
      api.post.and.returnValue(of({ data: { conflictId: 'c1', entity: { _id: 'e1' } } }));
      expect(await firstValueFrom(service.resolveConflict(choice))).toBeTrue();
      expect(storage.finalizeConflictResolution).toHaveBeenCalledWith('expense', 'e1', 'c1', { _id: 'e1' });
      expect(await left()).toBe(1);
    });

    it('keeps the conflict when the choice did not go through', async () => {
      await firstValueFrom(service.getConflicts());
      for (const answer of [throwError(() => ({ status: 500 })), of({}), of({ conflictId: 'c1', entity: {} })]) {
        storage.finalizeConflictResolution.and.returnValue(of(false));
        api.post.and.returnValue(answer);
        expect(await firstValueFrom(service.resolveConflict(choice))).toBeFalse();
      }
      expect(await left()).toBe(2);
      connection.next({ online: false, backendReachable: false });
      api.post.calls.reset();
      expect(await firstValueFrom(service.resolveConflict(choice))).toBeFalse();
      expect(await firstValueFrom(service.getConflicts())).toEqual([]);
      expect(api.post).not.toHaveBeenCalled();
    });
  });
});
