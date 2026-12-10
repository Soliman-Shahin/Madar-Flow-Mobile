import { Subject } from 'rxjs';
import { DatabaseService } from '../services/database.service';
import { ReceiptStoreService } from './receipt-store.service';
import { StoredReceipt } from './receipt.types';

async function harness() {
  const db = new DatabaseService() as any;
  db.name = `MadarFlowDB-receipt-spec-${Date.now()}-${Math.random()}`;
  await db.open();
  const store = Object.create(ReceiptStoreService.prototype) as any;
  store.db = db;
  store.changed = new Subject<void>();
  return store as ReceiptStoreService;
}

const base = (over: Partial<StoredReceipt>): StoredReceipt => ({
  id: 'x',
  ownerUserId: 'owner',
  thumb: 't',
  merchant: 'بيت الجملة',
  items: [],
  scannedAt: new Date().toISOString(),
  source: 'offline',
  ...over,
});

describe('ReceiptStoreService trust', () => {
  it('trusts online readings and items the person corrected, not raw device readings', async () => {
    const store = await harness();
    await store.save(base({ id: 'a', source: 'online', items: [{ name: 'لبن جهينة', amount: 20 }] }));
    await store.save(base({ id: 'b', reviewed: true, items: [{ name: 'جبنة رومي', amount: 55 }] }));
    await store.save(base({ id: 'c', items: [{ name: 'غلط', amount: 1 }] }));
    const known = await store.knownItems('owner', 'بيت الجملة');
    expect(known.map((i) => i.name).sort()).toEqual(['جبنة رومي', 'لبن جهينة']);
    const names = await store.trustedItemNames('owner');
    expect(names.sort()).toEqual(['جبنة رومي', 'لبن جهينة']);
  });

  it('never upgrades over a receipt the person has already corrected', async () => {
    const store = await harness();
    await store.save(base({ id: 'a', image: 'img' }));
    await store.save(base({ id: 'b', image: 'img', reviewed: true }));
    const pending = await store.pendingUpgrades('owner');
    expect(pending.length).toBe(1);
    expect(pending[0].id).toContain('a');
  });
});

describe('ReceiptStoreService sync flags', () => {
  it('keeps a change made here unsynced until it is marked sent, and not for server copies', async () => {
    const store = await harness();
    await store.save(base({ id: 'a' }));
    await store.saveFromServer(base({ id: 'b', synced: true, syncedAt: 'x' }));
    let pending = await store.unsynced('owner');
    expect(pending.map((r) => r.id)).toEqual(['a']);
    await store.markSynced('owner', 'a', '2026-12-08T12:00:00.000Z');
    pending = await store.unsynced('owner');
    expect(pending).toEqual([]);
    const found = await store.find('owner', ['a']);
    expect(found?.syncedAt).toBe('2026-12-08T12:00:00.000Z');
  });

  it('announces local changes so they are sent', async () => {
    const store = await harness();
    let n = 0;
    (store as any).changed.subscribe(() => n++);
    await store.save(base({ id: 'a' }));
    await store.put({ ...base({ id: 'b' }), id: 'owner:b' });
    await store.saveFromServer(base({ id: 'c' }));
    expect(n).toBe(2);
  });
});
