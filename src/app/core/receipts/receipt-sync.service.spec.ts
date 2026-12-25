import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { TokenService } from 'src/app/modules/auth/services';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { ReceiptStoreService } from './receipt-store.service';
import { ReceiptSyncService, RemoteReceipt, mergeRemote } from './receipt-sync.service';
import { StoredReceipt } from './receipt.types';

const remote = (over: Partial<RemoteReceipt> = {}): RemoteReceipt => ({
  key: 'client-1',
  merchant: 'بيت الجملة',
  total: 100,
  currency: 'EGP',
  items: [{ name: 'لبن', amount: 100 }],
  source: 'offline',
  reviewed: true,
  scannedAt: '2026-12-08T10:00:00.000Z',
  thumb: 'thumb',
  updatedAt: '2026-12-08T11:00:00.000Z',
  ...over,
});

const local = (over: Partial<StoredReceipt> = {}): StoredReceipt => ({
  id: 'client-1',
  ownerUserId: 'owner',
  thumb: 'old',
  image: 'bigpic',
  items: [{ name: 'قديم', amount: 1 }],
  scannedAt: '2026-12-08T10:00:00.000Z',
  source: 'offline',
  synced: true,
  syncedAt: '2026-12-08T10:30:00.000Z',
  ...over,
});

describe('mergeRemote', () => {
  it('adds a receipt this device never had, marked as in sync', () => {
    const merged = mergeRemote(undefined, remote(), 'owner');
    expect(merged?.id).toBe('client-1');
    expect(merged?.items[0].name).toBe('لبن');
    expect(merged?.synced).toBe(true);
    expect(merged?.reviewed).toBe(true);
    expect(merged?.upgradeTried).toBe(true);
  });

  it('takes a newer server version of a receipt already in sync, keeping the local picture', () => {
    const merged = mergeRemote(local(), remote(), 'owner');
    expect(merged?.items[0].name).toBe('لبن');
    expect(merged?.image).toBe('bigpic');
  });

  it('ignores an older or equal server version', () => {
    expect(
      mergeRemote(local(), remote({ updatedAt: '2026-12-08T10:00:00.000Z' }), 'owner')
    ).toBeNull();
  });

  it('never overwrites changes made here that were not sent yet', () => {
    expect(mergeRemote(local({ synced: false }), remote(), 'owner')).toBeNull();
  });
});

describe('ReceiptSyncService', () => {
  let stored: Map<string, StoredReceipt>;
  let api: { get: jasmine.Spy; put: jasmine.Spy; delete: jasmine.Spy };
  let state: { owner: string | null; online: boolean };
  let sync: ReceiptSyncService;

  beforeEach(() => {
    localStorage.clear();
    stored = new Map();
    state = { owner: 'owner', online: true };
    api = {
      get: jasmine.createSpy().and.returnValue(of([])),
      put: jasmine.createSpy().and.returnValue(of({ updatedAt: '2026-12-09T00:00:00.000Z' })),
      delete: jasmine.createSpy().and.returnValue(of({})),
    };
    const store = {
      changed: new Subject<void>(),
      unsynced: async () => [...stored.values()].filter((r) => !r.synced),
      markSynced: async (_o: string, id: string, syncedAt: string) => void stored.set(id, { ...stored.get(id)!, synced: true, syncedAt }),
      find: async (_o: string, ids: string[]) => stored.get(ids[0]),
      saveFromServer: async (r: StoredReceipt) => void stored.set(r.id, r),
      remove: async (_o: string, ids: string[]) => ids.forEach((id) => stored.delete(id)),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api },
        { provide: ConnectionService, useValue: { isOnline: () => state.online, getConnectionStatus: () => of({ online: true, backendReachable: true }) } },
        { provide: ReceiptStoreService, useValue: store },
        { provide: TokenService, useValue: { getUserId: () => state.owner } },
      ],
    });
    sync = TestBed.inject(ReceiptSyncService);
  });
  afterEach(() => localStorage.clear());

  it('sends what waits here; one refused receipt does not hold back the others', async () => {
    for (const id of ['bad', 'good']) stored.set(id, local({ id, synced: false }));
    stored.set('big', local({ id: 'big', synced: false, image: 'x'.repeat(5_000_000) }));
    api.put.and.callFake((path: string) => (path.endsWith('/bad') ? throwError(() => ({ status: 400 })) : of({})));
    await sync.run();
    expect([...stored.values()].map((r) => [r.id, r.synced])).toEqual([['bad', false], ['good', true], ['big', true]]);
    expect(api.put.calls.mostRecent().args[1].image).toBeUndefined();
  });

  it('brings the receipts of another phone, then asks only for newer ones', async () => {
    api.get.and.returnValue(of([remote(), {}, remote({ key: 'client-2', updatedAt: '2026-12-08T12:00:00.000Z' })]));
    await sync.run();
    expect([...stored.keys()]).toEqual(['client-1', 'client-2']);
    await sync.run();
    expect(api.get.calls.mostRecent().args[1]).toEqual({ since: '2026-12-08T12:00:00.000Z' });
  });

  it('does nothing offline or signed out', async () => {
    state.online = false;
    await sync.run();
    state = Object.assign(state, { online: true, owner: null });
    await sync.run();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('removes the receipt of a deleted transaction here, and on the server when it can', async () => {
    stored.set('client-1', local());
    state.online = false;
    await sync.forget(['client-1', undefined, 'client-1']);
    expect(stored.size).toBe(0);
    expect(api.delete).not.toHaveBeenCalled();
    state.online = true;
    api.delete.and.returnValue(throwError(() => ({ status: 404 })));
    await sync.forget(['client-1', 'e1']);
    expect(api.delete).toHaveBeenCalledTimes(2);
  });

  it('fetches the large picture once, and keeps the small one when it cannot', async () => {
    const small = local({ image: undefined });
    api.get.and.returnValue(throwError(() => ({ status: 500 })));
    expect(await sync.ensureImage(small)).toBe(small);
    api.get.and.returnValue(of(remote({ image: 'large' })));
    const got = await sync.ensureImage(small);
    expect(got.image).toBe('large');
    api.get.calls.reset();
    await sync.ensureImage(got);
    expect(api.get).not.toHaveBeenCalled();
  });
});
