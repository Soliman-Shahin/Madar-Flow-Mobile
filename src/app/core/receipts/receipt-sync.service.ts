import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TokenService } from '../../modules/auth/services/token.service';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { ReceiptStoreService } from './receipt-store.service';
import { StoredReceipt } from './receipt.types';

/** What the server keeps for one receipt (the picture only when asked for). */
export interface RemoteReceipt {
  key: string;
  merchant?: string;
  total?: number;
  currency?: string;
  items: Array<{ name: string; amount: number }>;
  source: 'offline' | 'online';
  reviewed?: boolean;
  scannedAt: string;
  thumb: string;
  image?: string;
  updatedAt?: string;
}

/** The large picture is only sent when it stays small (the server also caps it). */
const MAX_IMAGE_CHARS = 650_000;

const markerKey = (owner: string) => `madarflow.receipt-sync.v1.${owner}`;

/**
 * Decides what a receipt from the server does to the one on this device.
 * A receipt changed here and not yet sent always wins (it is sent next); one
 * already in sync takes the server's newer version (a correction made on
 * another device); a receipt this device never had is added.
 */
export function mergeRemote(
  local: StoredReceipt | undefined,
  remote: RemoteReceipt,
  owner: string
): StoredReceipt | null {
  const incoming: StoredReceipt = {
    id: remote.key,
    ownerUserId: owner,
    thumb: remote.thumb,
    image: remote.image,
    merchant: remote.merchant,
    total: remote.total,
    currency: remote.currency,
    items: remote.items,
    scannedAt: remote.scannedAt,
    source: remote.source,
    reviewed: !!remote.reviewed,
    // the online reader already had its turn on the device that scanned it
    upgradeTried: true,
    synced: true,
    syncedAt: remote.updatedAt ?? new Date().toISOString(),
  };
  if (!local) return incoming;
  if (local.synced === false) return null; // local changes win: sent next
  const localAt = local.syncedAt ?? '';
  if (remote.updatedAt && remote.updatedAt > localAt) {
    // keep the picture this device already has when the server did not send it
    return { ...incoming, image: incoming.image ?? local.image };
  }
  return null;
}

/**
 * Keeps each receipt (items, shop, total, pictures) with its account on the
 * server so a new phone, a reinstall or an update shows the same details. A
 * change made here is sent as soon as there is a connection; the rest of the
 * time it waits in the device's database. The device stays the source of
 * truth when it has unsent changes.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptSyncService {
  private readonly api = inject(ApiService);
  private readonly connection = inject(ConnectionService);
  private readonly store = inject(ReceiptStoreService);
  private readonly tokens = inject(TokenService);

  private started = false;
  private running = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    this.store.changed.subscribe(() => void this.run());
    this.connection.getConnectionStatus().subscribe((s) => {
      if (s.online && s.backendReachable) void this.run();
    });
    void this.run();
  }

  async run(): Promise<void> {
    if (this.running || !this.connection.isOnline()) return;
    const owner = this.tokens.getUserId();
    if (!owner) return;
    this.running = true;
    try {
      await this.pushPending(owner);
      await this.pull(owner);
    } catch {
      /* nothing is lost: it is tried again at the next start or reconnection */
    } finally {
      this.running = false;
    }
  }

  private async pushPending(owner: string): Promise<void> {
    for (const r of await this.store.unsynced(owner)) {
      if (!this.connection.isOnline()) return;
      try {
        const res = await firstValueFrom(
          this.api.put<{ updatedAt?: string }>(
            `/receipts/stored/${encodeURIComponent(r.id)}`,
            {
              merchant: r.merchant,
              total: r.total,
              currency: r.currency,
              items: r.items,
              source: r.source,
              reviewed: !!r.reviewed,
              scannedAt: r.scannedAt,
              thumb: r.thumb,
              image:
                r.image && r.image.length <= MAX_IMAGE_CHARS ? r.image : undefined,
            }
          )
        );
        await this.store.markSynced(owner, r.id, res?.updatedAt);
      } catch {
        /* keep it unsynced; one bad receipt must not block the others */
      }
    }
  }

  private async pull(owner: string): Promise<void> {
    const since = localStorage.getItem(markerKey(owner)) ?? '';
    const list = await firstValueFrom(
      this.api.get<RemoteReceipt[]>(
        '/receipts/stored',
        since ? { since } : undefined
      )
    );
    let newest = since;
    for (const remote of Array.isArray(list) ? list : []) {
      if (!remote?.key) continue;
      const local = await this.store.find(owner, [remote.key]);
      const merged = mergeRemote(local, remote, owner);
      if (merged) await this.store.saveFromServer(merged);
      if (remote.updatedAt && remote.updatedAt > newest) newest = remote.updatedAt;
    }
    if (newest) localStorage.setItem(markerKey(owner), newest);
  }

  /**
   * A transaction was deleted: its receipt is removed here and, when there is a
   * connection, on the server (which also drops it when the delete itself
   * reaches it later, so an offline delete leaves nothing behind either).
   */
  async forget(ids: Array<string | undefined | null>): Promise<void> {
    const owner = this.tokens.getUserId();
    const keys = [...new Set(ids.filter((v): v is string => !!v))];
    if (!owner || !keys.length) return;
    try {
      await this.store.remove(owner, keys);
    } catch {
      /* the transaction is already gone; a stray receipt is harmless */
    }
    if (!this.connection.isOnline()) return;
    for (const key of keys) {
      try {
        await firstValueFrom(
          this.api.delete(`/receipts/stored/${encodeURIComponent(key)}`)
        );
      } catch {
        /* not on the server, or unreachable: the server drops it with the delete */
      }
    }
  }

  /** Fetches the larger picture of a receipt that arrived without it. */
  async ensureImage(receipt: StoredReceipt): Promise<StoredReceipt> {
    if (receipt.image || !this.connection.isOnline()) return receipt;
    const owner = this.tokens.getUserId();
    if (!owner) return receipt;
    try {
      const remote = await firstValueFrom(
        this.api.get<RemoteReceipt>(
          `/receipts/stored/${encodeURIComponent(receipt.id)}`
        )
      );
      if (!remote?.image) return receipt;
      const next = { ...receipt, image: remote.image };
      await this.store.saveFromServer({ ...next, synced: receipt.synced });
      return next;
    } catch {
      return receipt;
    }
  }
}
