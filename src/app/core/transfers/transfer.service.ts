import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { DatabaseService } from '../services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { editTimeAfter } from '../accounts/edit-time';
import { Transfer } from './transfer.types';

interface ServerTransfer {
  clientId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  currency: string;
  date: string;
  note?: string | null;
  source: Transfer['source'];
  captureRef?: string | null;
  isDeleted: boolean;
  updatedAt: string;
}

/** Transfers on this phone: written here first, sent to the account when online. */
@Injectable({ providedIn: 'root' })
export class TransferService {
  private readonly db = inject(DatabaseService);
  private readonly api = inject(ApiService);
  private readonly connection = inject(ConnectionService);
  private readonly token = inject(TokenService);
  private readonly subject = new BehaviorSubject<Transfer[]>([]);
  readonly transfers$ = this.subject.asObservable();
  private syncing = false;
  private syncAgain = false;
  private pass: Promise<boolean> = Promise.resolve(false);

  private owner(): string | null {
    const id = this.token.getUserId();
    return id ? String(id) : null;
  }

  get transfers(): Transfer[] {
    return this.subject.value;
  }

  async load(): Promise<Transfer[]> {
    const owner = this.owner();
    if (!owner) {
      this.subject.next([]);
      return [];
    }
    const rows = await this.db.transfers.where('ownerUserId').equals(owner).toArray();
    const live = rows.filter((t) => !t.deleted).sort((a, b) => b.date.localeCompare(a.date));
    this.subject.next(live);
    return live;
  }

  /** Saves a transfer. A transfer made from the same detected message is never made twice. */
  async create(input: Pick<Transfer, 'fromAccountId' | 'toAccountId' | 'amount' | 'currency' | 'date' | 'note' | 'source' | 'captureRef'>): Promise<Transfer | null> {
    const owner = this.owner();
    if (!owner) throw new Error('Authenticated user is required');
    if (input.fromAccountId === input.toAccountId || !(input.amount > 0)) return null;
    if (input.captureRef) {
      const same = await this.db.transfers.where('ownerUserId').equals(owner).filter((t) => t.captureRef === input.captureRef && !t.deleted).first();
      if (same) return null;
    }
    const t: Transfer = { ...input, id: newId(), ownerUserId: owner, updatedAt: new Date().toISOString(), synced: 0 };
    await this.db.transfers.put(t);
    await this.load();
    void this.sync();
    return t;
  }

  async remove(id: string): Promise<void> {
    const t = await this.db.transfers.get(id);
    if (!t || t.ownerUserId !== this.owner()) return;
    await this.db.transfers.put({ ...t, deleted: true, updatedAt: editTimeAfter(t.updatedAt), synced: 0 });
    await this.load();
    void this.sync();
  }

  sync(): Promise<boolean> {
    if (this.syncing) {
      // a change made meanwhile may have missed this pass
      this.syncAgain = true;
      return this.pass;
    }
    return (this.pass = this.runSync());
  }

  private async runSync(): Promise<boolean> {
    const owner = this.owner();
    if (!owner || !this.connection.isOnline()) return false;
    let done = false;
    this.syncing = true;
    this.syncAgain = false;
    try {
      const pending = await this.db.transfers.where('[ownerUserId+synced]').equals([owner, 0]).toArray();
      for (const t of pending) {
        // the token now belongs to whoever is signed in: never send one person's rows as another
        if (this.owner() !== owner) return false;
        try {
          const id = encodeURIComponent(t.id);
          if (t.deleted) {
            await firstValueFrom(this.api.delete(`/transfers/${id}`));
            await this.db.transfers.delete(t.id);
          } else {
            const saved = await firstValueFrom(this.api.put<ServerTransfer>(`/transfers/${id}`, toServer(t)));
            const now = await this.db.transfers.get(t.id);
            if (now?.updatedAt !== t.updatedAt) {
              // deleted while this was on its way: that is still waiting to be sent
              this.syncAgain = true;
              continue;
            }
            // under another id when the account already had this transfer, or deleted by another phone
            if (saved.clientId !== t.id || saved.isDeleted) await this.db.transfers.delete(t.id);
            if (!saved.isDeleted) await this.db.transfers.put(fromServer(saved, owner));
          }
        } catch {
          /* stays queued for the next attempt */
        }
      }
      const remote = await firstValueFrom(this.api.get<ServerTransfer[]>('/transfers'));
      if (this.owner() !== owner) return false;
      for (const r of remote ?? []) {
        const local = await this.db.transfers.get(r.clientId);
        if (local && (local.ownerUserId !== owner || local.updatedAt >= r.updatedAt)) continue;
        if (r.isDeleted) {
          if (local) await this.db.transfers.delete(r.clientId);
          continue;
        }
        await this.db.transfers.put(fromServer(r, owner));
      }
      done = true;
    } catch {
      /* offline or server trouble: the phone copy is complete on its own */
    } finally {
      this.syncing = false;
      await this.load();
      if (this.syncAgain) done = await this.sync();
    }
    return done;
  }

  /**
   * Puts backed-up transfers back and queues them for the account. One that is here now stays as it
   * is; bad entries are skipped. Runs inside the restore's transaction: the caller loads and syncs.
   */
  async restoreFromBackup(list: unknown): Promise<void> {
    const owner = this.owner();
    if (!owner || !Array.isArray(list)) return;
    const idOk = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);
    for (const raw of list) {
      const t = raw as Partial<Transfer>;
      if (!idOk(t?.id) || !idOk(t.fromAccountId) || !idOk(t.toAccountId) || t.fromAccountId === t.toAccountId) continue;
      if (typeof t.amount !== 'number' || !(t.amount > 0) || !Number.isFinite(t.amount)) continue;
      if (!/^[A-Z]{3}$/.test(t.currency ?? '') || Number.isNaN(Date.parse(t.date ?? ''))) continue;
      const existing = await this.db.transfers.get(t.id);
      if (existing && (existing.ownerUserId !== owner || !existing.deleted)) continue;
      // the same detected message, saved again under another id
      if (t.captureRef && (await this.db.transfers.where('ownerUserId').equals(owner).filter((x) => x.captureRef === t.captureRef && !x.deleted).first())) continue;
      await this.db.transfers.put({
        id: t.id,
        ownerUserId: owner,
        fromAccountId: t.fromAccountId,
        toAccountId: t.toAccountId,
        amount: t.amount,
        currency: t.currency as string,
        date: t.date as string,
        note: typeof t.note === 'string' ? t.note.slice(0, 200) : undefined,
        source: t.source === 'atm' ? 'atm' : 'manual',
        captureRef: typeof t.captureRef === 'string' ? t.captureRef.slice(0, 64) : undefined,
        updatedAt: editTimeAfter(existing?.updatedAt),
        synced: 0,
      });
    }
  }

  async clearOwner(ownerUserId: string): Promise<void> {
    await this.db.transfers.where('ownerUserId').equals(ownerUserId).delete();
    this.subject.next([]);
  }
}

function toServer(t: Transfer) {
  return {
    fromAccountId: t.fromAccountId,
    toAccountId: t.toAccountId,
    amount: t.amount,
    currency: t.currency,
    date: t.date,
    note: t.note,
    source: t.source,
    captureRef: t.captureRef,
    updatedAt: t.updatedAt,
  };
}

function fromServer(r: ServerTransfer, owner: string): Transfer {
  return {
    id: r.clientId,
    ownerUserId: owner,
    fromAccountId: r.fromAccountId,
    toAccountId: r.toAccountId,
    amount: r.amount,
    currency: r.currency,
    date: r.date,
    note: r.note ?? undefined,
    source: r.source,
    captureRef: r.captureRef ?? undefined,
    updatedAt: r.updatedAt,
    synced: 1,
  };
}

function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
