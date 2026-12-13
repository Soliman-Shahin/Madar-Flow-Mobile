import { Injectable, inject } from '@angular/core';
import { AccountService } from '../accounts/account.service';
import { CaptureInboxService } from '../capture/capture-inbox.service';
import { CaptureNativeService } from '../capture/capture-native.service';
import { MerchantCategoryService } from '../capture/merchant-category.service';
import { TransferService } from '../transfers/transfer.service';
import { VaultService } from '../vault/vault.service';
import { DatabaseService } from './database.service';

/**
 * The one place that knows how to remove everything kept on this phone for one
 * person. A store does not have to be listed by hand to be covered:
 *
 * - every database table that has an `ownerUserId` index is swept, so a table
 *   added later is erased without anyone remembering to wire it in;
 * - every browser-storage key whose name contains the person's id is removed
 *   (drafts, merchant memory, sync markers, plan limits all carry it);
 * - the services that hold the data in memory are told to let go of it;
 * - what the native side collected is purged.
 *
 * A step that fails never stops the others; the names of the failed steps come
 * back so the caller can say so.
 */
@Injectable({ providedIn: 'root' })
export class LocalDataRegistry {
  private readonly db = inject(DatabaseService);
  private readonly accounts = inject(AccountService);
  private readonly transfers = inject(TransferService);
  private readonly captureInbox = inject(CaptureInboxService);
  private readonly merchants = inject(MerchantCategoryService);
  private readonly vault = inject(VaultService);
  private readonly captureNative = inject(CaptureNativeService);

  async clearOwner(ownerId: string): Promise<string[]> {
    if (!ownerId) return [];
    const steps: Array<[string, () => Promise<unknown> | unknown]> = [
      ['database', () => this.sweepDatabase(ownerId)],
      ['browser-storage', () => this.sweepBrowserStorage(ownerId)],
      ['accounts', () => this.accounts.clearOwner(ownerId)],
      ['transfers', () => this.transfers.clearOwner(ownerId)],
      ['capture-inbox', () => this.captureInbox.clearOwner(ownerId)],
      ['merchant-categories', () => this.merchants.clearOwner(ownerId)],
      ['vault', () => this.vault.clearOwner(ownerId)],
      ['native-capture', () => this.captureNative.clearAll()],
    ];
    const results = await Promise.allSettled(steps.map(([, run]) => Promise.resolve().then(run)));
    return results.flatMap((r, i) => (r.status === 'rejected' ? [steps[i][0]] : []));
  }

  /** Every table that is kept per person, found from the schema rather than from a list. */
  private async sweepDatabase(ownerId: string): Promise<void> {
    const tables = this.db.tables.filter((t) => t.schema.idxByName['ownerUserId']);
    await Promise.all(tables.map((t) => t.where('ownerUserId').equals(ownerId).delete()));
  }

  private sweepBrowserStorage(ownerId: string): void {
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.includes(ownerId)) doomed.push(key);
    }
    doomed.forEach((k) => localStorage.removeItem(k));
  }
}
