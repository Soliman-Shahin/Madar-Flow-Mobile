import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { DatabaseService } from '../services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { editTimeAfter } from '../accounts/edit-time';
import { Budget, BudgetLimits, OVERALL_BUDGET_ID, budgetIdFor, localBudgetId } from './budget.types';
import { roundMoney } from '../accounts/account-balance';
import { moneyDecimals } from 'src/app/shared/utils/currencies';

interface ServerBudget {
  clientId: string;
  scope: Budget['scope'];
  categoryId: string | null;
  amount: number;
  currency: string;
  isDeleted: boolean;
  updatedAt: string;
}

const EMPTY: BudgetLimits = { overall: null, byCategory: {} };

/**
 * Monthly spending limits, overall and per category. They are written on this phone
 * first and sent to the account when online, so they follow the person to another
 * device (the same way accounts and transfers do).
 */
@Injectable({ providedIn: 'root' })
export class BudgetService {
  private readonly db = inject(DatabaseService);
  private readonly api = inject(ApiService);
  private readonly connection = inject(ConnectionService);
  private readonly token = inject(TokenService);
  private readonly profile = inject(ProfileService);
  private readonly subject = new BehaviorSubject<BudgetLimits>(EMPTY);
  readonly limits$ = this.subject.asObservable();
  private syncing = false;
  private syncAgain = false;
  private pass: Promise<boolean> = Promise.resolve(false);

  private owner(): string | null {
    const id = this.token.getUserId();
    return id ? String(id) : null;
  }

  get limits(): BudgetLimits {
    return this.subject.value;
  }

  /** The currency the limits are in: the person's own. */
  private currency(): string {
    const c = this.profile.getProfile()?.currency ?? '';
    return /^[A-Z]{3}$/.test(c) ? c : 'EGP';
  }

  async load(): Promise<BudgetLimits> {
    const owner = this.owner();
    if (!owner) {
      this.subject.next(EMPTY);
      return EMPTY;
    }
    await this.adoptOldLimits(owner);
    await this.followSyncedCategories(owner);
    const rows = await this.db.budgets.where('ownerUserId').equals(owner).toArray();
    const limits: BudgetLimits = { overall: null, byCategory: {} };
    for (const b of rows) {
      if (b.deleted || !(b.amount > 0)) continue;
      if (b.scope === 'overall') limits.overall = b.amount;
      else if (b.categoryId) limits.byCategory[b.categoryId] = b.amount;
    }
    this.subject.next(limits);
    return limits;
  }

  /** Sets a limit (`null` category = the overall one); a missing or non-positive amount removes it. */
  async set(categoryId: string | null, amount: number | null): Promise<void> {
    const owner = this.owner();
    if (!owner) return;
    const id = localBudgetId(owner, budgetIdFor(categoryId));
    const existing = await this.db.budgets.get(id);
    const now = editTimeAfter(existing?.updatedAt);
    if (amount && Number.isFinite(amount) && amount > 0) {
      await this.db.budgets.put({
        id,
        ownerUserId: owner,
        scope: categoryId ? 'category' : 'overall',
        categoryId: categoryId ?? undefined,
        amount: roundMoney(amount, moneyDecimals(this.currency())),
        currency: this.currency(),
        updatedAt: now,
        synced: 0,
      });
    } else if (existing) {
      await this.db.budgets.put({ ...existing, deleted: true, updatedAt: now, synced: 0 });
    }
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
      await this.followSyncedCategories(owner);
      const pending = await this.db.budgets.where('[ownerUserId+synced]').equals([owner, 0]).toArray();
      for (const b of pending) {
        // the token now belongs to whoever is signed in: never send one person's rows as another
        if (this.owner() !== owner) return false;
        try {
          const path = `/budgets/${encodeURIComponent(budgetIdFor(b.categoryId ?? null))}`;
          const saved = b.deleted
            ? await firstValueFrom(this.api.delete(path)).then(() => null)
            : await firstValueFrom(this.api.put<ServerBudget>(path, toServer(b)));
          const now = await this.db.budgets.get(b.id);
          // changed again while this was on its way: that change is still waiting to be sent
          if (now?.updatedAt !== b.updatedAt) this.syncAgain = true;
          else await this.db.budgets.put(saved ? fromServer(saved, owner) : { ...b, synced: 1 });
        } catch {
          /* stays queued for the next attempt */
        }
      }
      const remote = await firstValueFrom(this.api.get<ServerBudget[]>('/budgets'));
      if (this.owner() !== owner) return false;
      for (const r of remote ?? []) {
        const local = await this.db.budgets.get(localBudgetId(owner, r.clientId));
        if (local && local.updatedAt >= r.updatedAt) continue;
        await this.db.budgets.put(fromServer(r, owner));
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
   * Limits set before they were kept in the account lived in this phone's storage.
   * They move into the account's records once, then the old copy is removed.
   */
  private async adoptOldLimits(owner: string): Promise<void> {
    const key = `madarflow.budgets.v1.${owner}`;
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const old = JSON.parse(raw) as Record<string, unknown>;
      // their time is not known: a limit already in the account is the newer one
      const updatedAt = new Date(0).toISOString();
      for (const [categoryId, v] of Object.entries(old ?? {})) {
        if (typeof v !== 'number' || !(v > 0) || !/^[A-Za-z0-9_-]{1,64}$/.test(categoryId)) continue;
        const id = localBudgetId(owner, budgetIdFor(categoryId));
        if (await this.db.budgets.get(id)) continue;
        await this.db.budgets.put({ id, ownerUserId: owner, scope: 'category', categoryId, amount: v, currency: this.currency(), updatedAt, synced: 0 });
      }
      localStorage.removeItem(key);
    } catch {
      /* unreadable: leave it */
    }
  }

  /**
   * A category made offline gets another id once it is in the account, and the screens then ask for
   * its limit by that id: the limit moves along, or it would be gone.
   */
  private async followSyncedCategories(owner: string): Promise<void> {
    const waiting = await this.db.budgets
      .where('ownerUserId')
      .equals(owner)
      .filter((b) => !b.deleted && !!b.categoryId?.startsWith('offline_'))
      .toArray();
    for (const b of waiting) {
      const category = await this.db.categories.where('[_clientId+ownerUserId]').equals([b.categoryId!, owner]).first();
      const categoryId = String(category?._id ?? b.categoryId);
      if (categoryId === b.categoryId) continue;
      const id = localBudgetId(owner, budgetIdFor(categoryId));
      if (!(await this.db.budgets.get(id))) await this.db.budgets.put({ ...b, id, categoryId, synced: 0 });
      await this.db.budgets.put({ ...b, deleted: true, updatedAt: editTimeAfter(b.updatedAt), synced: 0 });
    }
  }

  /**
   * Puts backed-up limits back and queues them for the account. A limit that is set now stays.
   * `categoryIds` says which category here stands for the one in the backup. Runs inside the
   * restore's transaction: the caller loads and syncs.
   */
  async restoreFromBackup(limits: Partial<BudgetLimits> | undefined, categoryIds: Map<string, string>): Promise<void> {
    const owner = this.owner();
    if (!owner || !limits || typeof limits !== 'object') return;
    const wanted: [string | null, unknown][] = [[null, limits.overall]];
    for (const [id, amount] of Object.entries(limits.byCategory ?? {})) {
      const here = categoryIds.get(id);
      if (here) wanted.push([here, amount]);
    }
    for (const [categoryId, amount] of wanted) {
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) continue;
      const id = localBudgetId(owner, budgetIdFor(categoryId));
      const existing = await this.db.budgets.get(id);
      if (existing && !existing.deleted) continue;
      await this.db.budgets.put({
        id,
        ownerUserId: owner,
        scope: categoryId ? 'category' : 'overall',
        categoryId: categoryId ?? undefined,
        amount,
        currency: this.currency(),
        updatedAt: editTimeAfter(existing?.updatedAt),
        synced: 0,
      });
    }
  }

  async clearOwner(ownerUserId: string): Promise<void> {
    await this.db.budgets.where('ownerUserId').equals(ownerUserId).delete();
    this.subject.next(EMPTY);
  }
}

function toServer(b: Budget) {
  return { scope: b.scope, categoryId: b.categoryId, amount: b.amount, currency: b.currency, updatedAt: b.updatedAt };
}

function fromServer(r: ServerBudget, owner: string): Budget {
  return {
    id: localBudgetId(owner, r.clientId),
    ownerUserId: owner,
    scope: r.scope,
    categoryId: r.categoryId ?? undefined,
    amount: r.amount,
    currency: r.currency,
    deleted: r.isDeleted || undefined,
    updatedAt: r.updatedAt,
    synced: 1,
  };
}

export { OVERALL_BUDGET_ID };
