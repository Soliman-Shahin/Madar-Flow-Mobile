import { RemoteReceipt, mergeRemote } from './receipt-sync.service';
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
