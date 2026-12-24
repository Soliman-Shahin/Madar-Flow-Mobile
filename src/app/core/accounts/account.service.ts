import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { DatabaseService } from '../services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { Account, AccountUsage } from './account.types';
import { editTimeAfter } from './edit-time';
import { isPlanLimitError } from '../services/plan-limit-guard.service';

interface ServerAccount {
  clientId: string;
  name: string;
  kind: Account['kind'];
  currency: string;
  openingBalance: number;
  icon?: string | null;
  color?: string | null;
  reportedBalance?: Account['reportedBalance'] | null;
  matchHints?: Account['matchHints'] | null;
  isArchived: boolean;
  isDeleted: boolean;
  updatedAt: string;
}

/**
 * Accounts on this phone. Written here first (works offline), pushed to the
 * account when online; the copy with the newer edit time wins.
 */
@Injectable({ providedIn: 'root' })
export class AccountService {
  private readonly db = inject(DatabaseService);
  private readonly api = inject(ApiService);
  private readonly connection = inject(ConnectionService);
  private readonly token = inject(TokenService);

  private readonly accountsSubject = new BehaviorSubject<Account[]>([]);
  readonly accounts$ = this.accountsSubject.asObservable();
  private readonly usageSubject = new BehaviorSubject<AccountUsage | null>(null);
  readonly usage$ = this.usageSubject.asObservable();
  private syncing = false;
  private syncAgain = false;
  private pass: Promise<boolean> = Promise.resolve(false);

  private owner(): string | null {
    const id = this.token.getUserId();
    return id ? String(id) : null;
  }

  get accounts(): Account[] {
    return this.accountsSubject.value;
  }

  async load(): Promise<Account[]> {
    const owner = this.owner();
    if (!owner) {
      this.accountsSubject.next([]);
      return [];
    }
    const rows = await this.db.accounts.where('ownerUserId').equals(owner).toArray();
    const live = rows.filter((a) => !a.deleted).sort((x, y) => x.name.localeCompare(y.name));
    this.accountsSubject.next(live);
    return live;
  }

  async save(
    input: Omit<Account, 'id' | 'ownerUserId' | 'updatedAt' | 'synced' | 'isArchived'> & {
      id?: string;
      isArchived?: boolean;
    }
  ): Promise<Account> {
    const owner = this.owner();
    if (!owner) throw new Error('Authenticated user is required');
    const previous = input.id ? await this.db.accounts.get(input.id) : undefined;
    const account: Account = {
      ...input,
      currency: input.currency.toUpperCase(),
      isArchived: input.isArchived ?? false,
      id: input.id ?? newId(),
      limited: undefined,
      ownerUserId: owner,
      updatedAt: editTimeAfter(previous?.updatedAt),
      synced: 0,
    };
    await this.db.accounts.put(account);
    await this.load();
    void this.sync();
    return account;
  }

  /**
   * Remembers the balance a bank message quoted. Only a newer quote replaces the
   * one kept, so an old message read late cannot overwrite a fresh figure.
   */
  async noteReportedBalance(
    id: string,
    amount: number,
    at: string,
    source: 'notification' | 'sms'
  ): Promise<void> {
    const a = this.accounts.find((x) => x.id === id);
    if (!a || a.deleted || !Number.isFinite(amount)) return;
    const when = new Date(at).getTime();
    if (!Number.isFinite(when)) return;
    const kept = a.reportedBalance ? new Date(a.reportedBalance.at).getTime() : -Infinity;
    if (kept >= when) return;
    await this.save({ ...a, reportedBalance: { amount, at: new Date(when).toISOString(), source } });
  }

  async remove(id: string): Promise<void> {
    const a = await this.db.accounts.get(id);
    if (!a || a.ownerUserId !== this.owner()) return;
    await this.db.accounts.put({ ...a, deleted: true, updatedAt: editTimeAfter(a.updatedAt), synced: 0 });
    await this.load();
    void this.sync();
  }

  /** How many transactions and transfers use this account. One that is used is archived, never deleted. */
  async useCount(id: string): Promise<number> {
    const owner = this.owner();
    if (!owner) return 0;
    const [records, transfers] = await Promise.all([
      this.db.expenses
        .where('ownerUserId')
        .equals(owner)
        .filter((e: any) => e.accountId === id && !e._isDeleted)
        .count(),
      this.db.transfers
        .where('ownerUserId')
        .equals(owner)
        .filter((t) => !t.deleted && (t.fromAccountId === id || t.toAccountId === id))
        .count(),
    ]);
    return records + transfers;
  }

  sync(): Promise<boolean> {
    if (this.syncing) {
      // an edit made meanwhile may have missed this pass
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
      const pending = await this.db.accounts.where('[ownerUserId+synced]').equals([owner, 0]).toArray();
      for (const a of pending) {
        // the token now belongs to whoever is signed in: never send one person's rows as another
        if (this.owner() !== owner) return false;
        try {
          if (a.deleted) {
            await firstValueFrom(this.api.delete(`/accounts/${encodeURIComponent(a.id)}`));
            await this.db.accounts.delete(a.id);
          } else {
            const saved = await firstValueFrom(this.api.put<ServerAccount>(`/accounts/${encodeURIComponent(a.id)}`, toServer(a)));
            const now = await this.db.accounts.get(a.id);
            // edited again while this was on its way: that edit is still waiting to be sent
            if (now?.updatedAt !== a.updatedAt) this.syncAgain = true;
            else await this.keepServerCopy(saved, owner);
          }
        } catch (e) {
          if (isPlanLimitError(e) || (e as { status?: number })?.status === 403) {
            // allowance reached elsewhere: keep it on the phone, stop retrying
            await this.db.accounts.update(a.id, { synced: 1, limited: true });
          }
        }
      }
      const remote = await firstValueFrom(this.api.get<ServerAccount[]>('/accounts'));
      if (this.owner() !== owner) return false;
      for (const r of remote ?? []) {
        const local = await this.db.accounts.get(r.clientId);
        if (local && local.ownerUserId !== owner) continue;
        if (local && local.updatedAt >= r.updatedAt) continue;
        await this.keepServerCopy(r, owner);
      }
      await this.refreshUsage();
      await this.retryLimited(owner);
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

  private async keepServerCopy(r: ServerAccount, owner: string): Promise<void> {
    if (!r.isDeleted) {
      await this.db.accounts.put(fromServerAccount(r, owner));
      return;
    }
    const local = await this.db.accounts.get(r.clientId);
    if (!local) return;
    // removed on another phone: if something here still uses it, keep it archived so
    // its history and balance are not lost
    if ((await this.useCount(r.clientId)) > 0) {
      await this.db.accounts.put({ ...local, isArchived: true, deleted: false, updatedAt: editTimeAfter(r.updatedAt), synced: 0 });
    } else {
      await this.db.accounts.delete(r.clientId);
    }
  }

  /** Accounts the plan had refused go out with the next sync once it has room for them. */
  private async retryLimited(owner: string): Promise<void> {
    const usage = this.usageSubject.value;
    if (!usage || (usage.limit !== null && usage.used >= usage.limit)) return;
    await this.db.accounts
      .where('ownerUserId')
      .equals(owner)
      .filter((a) => !!a.limited && !a.deleted)
      .modify({ limited: false, synced: 0 });
  }

  async refreshUsage(): Promise<void> {
    try {
      this.usageSubject.next(await firstValueFrom(this.api.get<AccountUsage>('/accounts/usage')));
    } catch {
      /* keep the last known value */
    }
  }

  /**
   * Puts backed-up accounts back and queues them for the account. One that is here now stays as it
   * is; bad entries are skipped. Runs inside the restore's transaction: the caller loads and syncs.
   */
  async restoreFromBackup(list: unknown): Promise<void> {
    const owner = this.owner();
    if (!owner || !Array.isArray(list)) return;
    for (const raw of list) {
      const a = raw as Partial<Account>;
      if (typeof a?.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(a.id) || typeof a.name !== 'string' || !a.name.trim() || !/^[A-Z]{3}$/.test(a.currency ?? '')) continue;
      if (!['cash', 'bank', 'wallet', 'card', 'other'].includes(a.kind as string)) continue;
      const existing = await this.db.accounts.get(a.id);
      if (existing && (existing.ownerUserId !== owner || !existing.deleted)) continue;
      await this.db.accounts.put({
        id: a.id,
        ownerUserId: owner,
        name: a.name.trim().slice(0, 60),
        kind: a.kind as Account['kind'],
        currency: a.currency as string,
        openingBalance: Number.isFinite(a.openingBalance) ? (a.openingBalance as number) : 0,
        icon: a.icon,
        color: a.color,
        reportedBalance: a.reportedBalance,
        matchHints: a.matchHints,
        isArchived: !!a.isArchived,
        updatedAt: editTimeAfter(existing?.updatedAt),
        synced: 0,
      });
    }
  }

  async clearOwner(ownerUserId: string): Promise<void> {
    await this.db.accounts.where('ownerUserId').equals(ownerUserId).delete();
    this.accountsSubject.next([]);
  }
}

function toServer(a: Account) {
  return {
    name: a.name,
    kind: a.kind,
    currency: a.currency,
    openingBalance: a.openingBalance,
    icon: a.icon,
    color: a.color,
    isArchived: a.isArchived,
    reportedBalance: a.reportedBalance,
    matchHints: a.matchHints,
    updatedAt: a.updatedAt,
  };
}

function fromServerAccount(r: ServerAccount, owner: string): Account {
  return {
    id: r.clientId,
    ownerUserId: owner,
    name: r.name,
    kind: r.kind,
    currency: r.currency,
    openingBalance: r.openingBalance,
    icon: r.icon ?? undefined,
    color: r.color ?? undefined,
    reportedBalance: r.reportedBalance ?? undefined,
    matchHints: r.matchHints ?? undefined,
    isArchived: r.isArchived,
    updatedAt: r.updatedAt,
    synced: 1,
  };
}

function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
