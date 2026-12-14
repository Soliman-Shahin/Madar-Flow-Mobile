import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { DatabaseService } from '../services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { Account, AccountUsage } from './account.types';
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
    const account: Account = {
      ...input,
      currency: input.currency.toUpperCase(),
      isArchived: input.isArchived ?? false,
      id: input.id ?? newId(),
      limited: undefined,
      ownerUserId: owner,
      updatedAt: new Date().toISOString(),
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
    await this.db.accounts.put({ ...a, deleted: true, updatedAt: new Date().toISOString(), synced: 0 });
    await this.load();
    void this.sync();
  }

  async sync(): Promise<void> {
    const owner = this.owner();
    if (!owner || this.syncing || !this.connection.isOnline()) return;
    this.syncing = true;
    try {
      const pending = await this.db.accounts.where('[ownerUserId+synced]').equals([owner, 0]).toArray();
      for (const a of pending) {
        try {
          if (a.deleted) {
            await firstValueFrom(this.api.delete(`/accounts/${encodeURIComponent(a.id)}`));
            await this.db.accounts.delete(a.id);
          } else {
            const saved = await firstValueFrom(this.api.put<ServerAccount>(`/accounts/${encodeURIComponent(a.id)}`, toServer(a)));
            const fromServer = fromServerAccount(saved, owner);
            if (fromServer.updatedAt > a.updatedAt) await this.db.accounts.put(fromServer);
            else await this.db.accounts.update(a.id, { synced: 1 });
          }
        } catch (e) {
          if (isPlanLimitError(e) || (e as { status?: number })?.status === 403) {
            // allowance reached elsewhere: keep it on the phone, stop retrying
            await this.db.accounts.update(a.id, { synced: 1, limited: true });
          }
        }
      }
      const remote = await firstValueFrom(this.api.get<ServerAccount[]>('/accounts'));
      for (const r of remote ?? []) {
        const local = await this.db.accounts.get(r.clientId);
        if (local && local.ownerUserId !== owner) continue;
        if (local && local.updatedAt >= r.updatedAt) continue;
        if (r.isDeleted) {
          if (local) {
            // removed on another phone: if transactions here still use it, keep it
            // archived so their history and balance are not lost
            const used = await this.db.expenses
              .where('ownerUserId')
              .equals(owner)
              .filter((e: any) => e.accountId === r.clientId && !e._isDeleted)
              .count();
            if (used > 0) {
              await this.db.accounts.put({ ...local, isArchived: true, deleted: false, updatedAt: new Date().toISOString(), synced: 0 });
            } else {
              await this.db.accounts.delete(r.clientId);
            }
          }
          continue;
        }
        await this.db.accounts.put(fromServerAccount(r, owner));
      }
      await this.refreshUsage();
    } catch {
      /* offline or server trouble: the phone copy is complete on its own */
    } finally {
      this.syncing = false;
      await this.load();
    }
  }

  async refreshUsage(): Promise<void> {
    try {
      this.usageSubject.next(await firstValueFrom(this.api.get<AccountUsage>('/accounts/usage')));
    } catch {
      /* keep the last known value */
    }
  }

  /** Puts backed-up accounts back on this phone and queues them for the account. Bad entries are skipped. */
  async restoreFromBackup(list: unknown): Promise<void> {
    const owner = this.owner();
    if (!owner || !Array.isArray(list)) return;
    for (const raw of list) {
      const a = raw as Partial<Account>;
      if (typeof a?.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(a.id) || typeof a.name !== 'string' || !a.name.trim() || !/^[A-Z]{3}$/.test(a.currency ?? '')) continue;
      if (!['cash', 'bank', 'wallet', 'card', 'other'].includes(a.kind as string)) continue;
      const existing = await this.db.accounts.get(a.id);
      if (existing && existing.ownerUserId !== owner) continue;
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
        updatedAt: new Date().toISOString(),
        synced: 0,
      });
    }
    await this.load();
    void this.sync();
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
