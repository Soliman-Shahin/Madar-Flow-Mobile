import { Injectable, inject } from '@angular/core';
import { ConnectionService } from '../services/connection.service';
import { TokenService } from '../../modules/auth/services/token.service';
import { ReceiptPrefsService } from './receipt-prefs.service';
import { ReceiptScanService } from './receipt-scan.service';
import { ReceiptStoreService } from './receipt-store.service';
import { StoredReceipt } from './receipt.types';

/**
 * Receipts read on the device (no connection at the time, or the server
 * reader failed) are read again by the online reader once the phone is back
 * online, so the saved details end up as good as an online scan for every
 * shop and every receipt. It only runs when the person allowed online
 * reading, never alters the transaction itself (amount, description, date),
 * and gives up quietly: a failed try is retried at the next start.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptUpgradeService {
  private readonly connection = inject(ConnectionService);
  private readonly tokens = inject(TokenService);
  private readonly prefs = inject(ReceiptPrefsService);
  private readonly scanner = inject(ReceiptScanService);
  private readonly store = inject(ReceiptStoreService);

  private started = false;
  private running = false;

  /** Call once at app start; also reacts to the connection coming back. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.connection.getConnectionStatus().subscribe((s) => {
      if (s.online && s.backendReachable) void this.run();
    });
    void this.run();
  }

  /** Also called right after a device-read receipt is saved. */
  async run(): Promise<void> {
    if (this.running || !this.prefs.onlineAllowed || !this.connection.isOnline()) {
      return;
    }
    const owner = this.tokens.getUserId();
    if (!owner) return;
    this.running = true;
    try {
      const pending = await this.store.pendingUpgrades(owner);
      if (!pending.length || !(await this.scanner.onlineReady())) return;
      for (const receipt of pending) {
        if (!this.connection.isOnline()) break;
        await this.upgradeOne(receipt);
      }
    } catch {
      /* nothing to lose: the device reading stays */
    } finally {
      this.running = false;
    }
  }

  private async upgradeOne(receipt: StoredReceipt): Promise<void> {
    let online;
    try {
      online = await this.scanner.readOnlineImage(receipt.image!);
    } catch {
      return; // network / server trouble: try again later
    }
    if (!online) {
      // the reader answered but found nothing usable: do not ask again
      await this.store.put({ ...receipt, upgradeTried: true });
      return;
    }
    const sameTotal =
      receipt.total === undefined ||
      online.total === undefined ||
      Math.abs(receipt.total - online.total) < 0.005;
    await this.store.put({
      ...receipt,
      merchant: online.merchant ?? receipt.merchant,
      currency: online.currency ?? receipt.currency,
      items: online.items.length ? online.items : receipt.items,
      source: 'online',
      upgradeTried: true,
      upgradedAt: new Date().toISOString(),
      onlineTotal: sameTotal ? undefined : online.total,
    });
  }
}
