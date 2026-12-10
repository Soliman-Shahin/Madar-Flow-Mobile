import { Injectable, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { DatabaseService } from '../services/database.service';
import { merchantKey } from './receipt-category';
import { ReceiptItem, StoredReceipt } from './receipt.types';

/**
 * Receipt thumbnails live in the device's own database, next to the offline
 * records. They are not synced: a picture of a till slip is private and large.
 * Each is keyed by the transaction's client id (or its id) plus the owner, so
 * one account never sees another's pictures.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptStoreService {
  private readonly db = inject(DatabaseService);

  /** Emits after a change made on this device, so it can be sent to the server. */
  readonly changed = new Subject<void>();

  private key(ownerUserId: string, id: string): string {
    return `${ownerUserId}:${id}`;
  }

  /** A change made on this device: kept unsynced until it reaches the server. */
  async save(receipt: StoredReceipt): Promise<void> {
    await this.db.receipts.put({
      ...receipt,
      id: this.key(receipt.ownerUserId, receipt.id),
      synced: false,
    });
    this.changed.next();
  }

  /** A receipt that came from the server: stored as it is, already in sync. */
  async saveFromServer(receipt: StoredReceipt): Promise<void> {
    await this.db.receipts.put({
      ...receipt,
      id: this.key(receipt.ownerUserId, receipt.id),
    });
  }

  async markSynced(
    ownerUserId: string,
    id: string,
    syncedAt?: string
  ): Promise<void> {
    await this.db.receipts.update(this.key(ownerUserId, id), {
      synced: true,
      syncedAt: syncedAt ?? new Date().toISOString(),
    });
  }

  /** Receipts changed here that the server does not have yet. */
  async unsynced(ownerUserId: string): Promise<StoredReceipt[]> {
    const all = await this.db.receipts
      .where('ownerUserId')
      .equals(ownerUserId)
      .toArray();
    // receipts saved before syncing existed have no flag: they go up too
    return all
      .filter((r) => r.synced !== true)
      .map((r) => ({ ...r, id: r.id.slice(ownerUserId.length + 1) }));
  }

  /** Looks up by any of the ids a transaction may be known by. */
  async find(
    ownerUserId: string,
    ids: Array<string | undefined | null>
  ): Promise<StoredReceipt | undefined> {
    for (const id of ids) {
      if (!id) continue;
      const hit = await this.db.receipts.get(this.key(ownerUserId, id));
      if (hit) return { ...hit, id };
    }
    return undefined;
  }

  /**
   * Items of this owner's earlier receipts from the same shop that the online
   * reader read: the trusted source for correcting a reading made on the
   * device. Shops match when one name contains the other.
   */
  async knownItems(
    ownerUserId: string,
    merchant: string | undefined
  ): Promise<ReceiptItem[]> {
    const key = merchantKey(merchant);
    if (!ownerUserId || !key) return [];
    const all = await this.db.receipts
      .where('ownerUserId')
      .equals(ownerUserId)
      .toArray();
    const items: ReceiptItem[] = [];
    for (const r of all) {
      if (r.source !== 'online' && !r.reviewed) continue;
      const other = merchantKey(r.merchant);
      if (!other || !(other.includes(key) || key.includes(other))) continue;
      items.push(...r.items);
    }
    return items;
  }

  /** Item names the online reader read or the person corrected, in any shop. */
  async trustedItemNames(ownerUserId: string): Promise<string[]> {
    if (!ownerUserId) return [];
    const all = await this.db.receipts
      .where('ownerUserId')
      .equals(ownerUserId)
      .toArray();
    return all
      .filter((r) => r.source === 'online' || r.reviewed)
      .flatMap((r) => r.items.map((i) => i.name));
  }

  /** Device-read receipts with a picture that the online reader has not tried yet. */
  async pendingUpgrades(ownerUserId: string): Promise<StoredReceipt[]> {
    const all = await this.db.receipts
      .where('ownerUserId')
      .equals(ownerUserId)
      .toArray();
    return all.filter(
      (r) =>
        r.source === 'offline' && !r.upgradeTried && !r.reviewed && !!r.image
    );
  }

  /** Writes a receipt back under its stored key (id is already the stored one). */
  async put(stored: StoredReceipt): Promise<void> {
    await this.db.receipts.put({ ...stored, synced: false });
    this.changed.next();
  }

  async remove(
    ownerUserId: string,
    ids: Array<string | undefined | null>
  ): Promise<void> {
    for (const id of ids) {
      if (id) await this.db.receipts.delete(this.key(ownerUserId, id));
    }
  }

  /** Removes everything this account kept (used when the account is wiped). */
  async clearOwner(ownerUserId: string): Promise<void> {
    await this.db.receipts.where('ownerUserId').equals(ownerUserId).delete();
  }
}
