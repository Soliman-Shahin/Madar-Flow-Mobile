import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { ApiService } from '../services/api.service';
import { ConnectionService } from '../services/connection.service';
import { DatabaseService } from '../services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { editTimeAfter } from '../accounts/edit-time';
import { isPlanLimitError } from '../services/plan-limit-guard.service';
import { GoldPriceOverride } from './vault-valuation';
import { AssetType, MarketPrices, VaultAsset } from './vault.types';

const PRICES_KEY = 'madarflow_vault_prices';
const OVERRIDE_KEY = 'madarflow_vault_gold_override';
const PRICE_MAX_AGE_MS = 15 * 60 * 1000;

/** What an item of each kind cannot be valued without. */
const NEEDED_NUMBERS: Record<AssetType, string[]> = {
  gold: ['grams', 'karat'],
  currency: ['amount', 'rate'],
  certificate: ['principal', 'annualRate', 'termMonths'],
  investment: ['quantity', 'buyPrice'],
  other: ['currentValue'],
};

interface ServerAsset {
  clientId: string;
  type: VaultAsset['type'];
  name: string;
  status: 'held' | 'sold';
  purchasedAt: string;
  cost: { amount: number; currency: string };
  details: VaultAsset['details'];
  note: string | null;
  soldAt: string | null;
  saleAmount: number | null;
  isDeleted: boolean;
  updatedAt: string;
}

export interface VaultUsage {
  used: number;
  /** null = unlimited */
  limit: number | null;
}

/**
 * The vault on this phone. Everything is written here first (so it works
 * offline) and pushed to the account when there is a connection. The copy with
 * the newer edit time wins when the same item changed in two places.
 */
@Injectable({ providedIn: 'root' })
export class VaultService {
  private readonly db = inject(DatabaseService);
  private readonly api = inject(ApiService);
  private readonly connection = inject(ConnectionService);
  private readonly token = inject(TokenService);

  private readonly assetsSubject = new BehaviorSubject<VaultAsset[]>([]);
  readonly assets$ = this.assetsSubject.asObservable();
  private readonly pricesSubject = new BehaviorSubject<MarketPrices | null>(this.readCachedPrices());
  readonly prices$ = this.pricesSubject.asObservable();
  private readonly usageSubject = new BehaviorSubject<VaultUsage | null>(null);
  readonly usage$ = this.usageSubject.asObservable();

  private syncing = false;
  private syncAgain = false;
  private pass: Promise<boolean> = Promise.resolve(false);

  private owner(): string | null {
    const id = this.token.getUserId();
    return id ? String(id) : null;
  }

  /** Items that are not deleted, newest first. */
  get assets(): VaultAsset[] {
    return this.assetsSubject.value;
  }

  get prices(): MarketPrices | null {
    return this.pricesSubject.value;
  }

  get usage(): VaultUsage | null {
    return this.usageSubject.value;
  }

  // ---- local store -----------------------------------------------------

  async load(): Promise<VaultAsset[]> {
    const owner = this.owner();
    if (!owner) {
      this.assetsSubject.next([]);
      return [];
    }
    const rows = await this.db.assets.where('ownerUserId').equals(owner).toArray();
    const live = rows
      .filter((a) => !a.deleted)
      .sort((x, y) => y.purchasedAt.localeCompare(x.purchasedAt));
    this.assetsSubject.next(live);
    return live;
  }

  async get(id: string): Promise<VaultAsset | undefined> {
    const owner = this.owner();
    const a = await this.db.assets.get(id);
    return a && a.ownerUserId === owner && !a.deleted ? a : undefined;
  }

  /** Saves an item (new or edited) on the phone and queues it for the account. */
  async save(
    input: Omit<VaultAsset, 'id' | 'ownerUserId' | 'updatedAt' | 'synced'> & { id?: string }
  ): Promise<VaultAsset> {
    const owner = this.owner();
    if (!owner) throw new Error('Authenticated user is required');
    const previous = input.id ? await this.db.assets.get(input.id) : undefined;
    const asset: VaultAsset = {
      ...input,
      id: input.id ?? newId(),
      limited: undefined,
      ownerUserId: owner,
      updatedAt: editTimeAfter(previous?.updatedAt),
      synced: 0,
    };
    await this.db.assets.put(asset);
    await this.load();
    void this.sync();
    return asset;
  }

  async remove(id: string): Promise<void> {
    const a = await this.get(id);
    if (!a) return;
    await this.db.assets.put({
      ...a,
      deleted: true,
      updatedAt: editTimeAfter(a.updatedAt),
      synced: 0,
    });
    await this.load();
    void this.sync();
  }

  // ---- account sync ----------------------------------------------------

  /** Pushes unsynced changes, then pulls what the account has. Safe to call often. */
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
      const pending = await this.db.assets
        .where('[ownerUserId+synced]')
        .equals([owner, 0])
        .toArray();
      for (const a of pending) {
        // the token now belongs to whoever is signed in: never send one person's rows as another
        if (this.owner() !== owner) return false;
        try {
          if (a.deleted) {
            await firstValueFrom(this.api.delete(`/vault/assets/${a.id}`));
            await this.db.assets.delete(a.id);
          } else {
            const saved = await firstValueFrom(
              this.api.put<ServerAsset>(`/vault/assets/${a.id}`, toServer(a))
            );
            const now = await this.db.assets.get(a.id);
            // edited again while this was on its way: that edit is still waiting to be sent
            if (now?.updatedAt !== a.updatedAt) this.syncAgain = true;
            else await this.keepServerCopy(saved, owner);
          }
        } catch (e) {
          if (isPlanLimitError(e) || (e as { status?: number })?.status === 403) {
            // the account's allowance was reached on another device: keep it
            // on this phone, and send it once there is room
            await this.db.assets.update(a.id, { synced: 1, limited: true });
          }
          // other failures: leave it queued for the next attempt
        }
      }
      const remote = await firstValueFrom(this.api.get<ServerAsset[]>('/vault/assets'));
      if (this.owner() !== owner) return false;
      for (const r of remote ?? []) {
        const local = await this.db.assets.get(r.clientId);
        if (local && (local.ownerUserId !== owner || local.updatedAt >= r.updatedAt)) continue;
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

  private async keepServerCopy(r: ServerAsset, owner: string): Promise<void> {
    if (r.isDeleted) await this.db.assets.delete(r.clientId);
    else await this.db.assets.put(fromServerAsset(r, owner));
  }

  /** Items the plan had refused go out with the next sync once it has room for them. */
  private async retryLimited(owner: string): Promise<void> {
    const usage = this.usage;
    if (!usage || (usage.limit !== null && usage.used >= usage.limit)) return;
    await this.db.assets
      .where('ownerUserId')
      .equals(owner)
      .filter((a) => !!a.limited && !a.deleted)
      .modify({ limited: false, synced: 0 });
  }

  async refreshUsage(): Promise<void> {
    try {
      this.usageSubject.next(await firstValueFrom(this.api.get<VaultUsage>('/vault/usage')));
    } catch {
      /* keep the last known value */
    }
  }

  /**
   * Puts backed-up items back and queues them for the account. One that is here now stays as it
   * is; bad entries are skipped. Runs inside the restore's transaction: the caller loads and syncs.
   */
  async restoreFromBackup(list: unknown): Promise<void> {
    const owner = this.owner();
    if (!owner || !Array.isArray(list)) return;
    for (const raw of list) {
      const a = raw as Partial<VaultAsset>;
      const numbers = NEEDED_NUMBERS[a?.type as AssetType];
      const details = a?.details as unknown as Record<string, unknown> | undefined;
      if (typeof a?.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(a.id) || typeof a.name !== 'string' || !a.name.trim()) continue;
      if (!numbers || !details || !numbers.every((k) => Number.isFinite(details[k]))) continue;
      if (Number.isNaN(Date.parse(a.purchasedAt ?? '')) || !(Number.isFinite(a.cost?.amount) && a.cost!.amount >= 0) || !/^[A-Z]{3}$/.test(a.cost!.currency ?? '')) continue;
      const existing = await this.db.assets.get(a.id);
      if (existing && (existing.ownerUserId !== owner || !existing.deleted)) continue;
      await this.db.assets.put({
        id: a.id,
        ownerUserId: owner,
        type: a.type as AssetType,
        name: a.name.trim().slice(0, 80),
        status: a.status === 'sold' ? 'sold' : 'held',
        purchasedAt: a.purchasedAt as string,
        cost: { amount: a.cost!.amount, currency: a.cost!.currency },
        details: a.details as VaultAsset['details'],
        note: typeof a.note === 'string' ? a.note.slice(0, 200) : undefined,
        soldAt: Number.isNaN(Date.parse(a.soldAt ?? '')) ? undefined : a.soldAt,
        saleAmount: Number.isFinite(a.saleAmount) ? a.saleAmount : undefined,
        updatedAt: editTimeAfter(existing?.updatedAt),
        synced: 0,
      });
    }
  }

  /** Removes everything this account kept on the phone (used when the account is wiped). */
  async clearOwner(ownerUserId: string): Promise<void> {
    await this.db.assets.where('ownerUserId').equals(ownerUserId).delete();
    this.assetsSubject.next([]);
  }

  // ---- prices ----------------------------------------------------------

  /** Latest prices: the cache while fresh, otherwise the server; the old copy if offline. */
  async refreshPrices(force = false): Promise<MarketPrices | null> {
    const cached = this.pricesSubject.value;
    const age = cached ? Date.now() - new Date(cached.updatedAt).getTime() : Infinity;
    if (!force && cached && age < PRICE_MAX_AGE_MS) return cached;
    if (!this.connection.isOnline()) return cached;
    try {
      const fresh = await firstValueFrom(this.api.get<MarketPrices>('/vault/prices'));
      if (fresh?.usdPer && fresh.goldUsdPerGram24 > 0) {
        this.pricesSubject.next(fresh);
        try {
          localStorage.setItem(PRICES_KEY, JSON.stringify(fresh));
        } catch {
          /* storage unavailable */
        }
        return fresh;
      }
    } catch {
      /* keep what we have */
    }
    return cached;
  }

  /** Prices with the exchange rates of a day (YYYY-MM-DD); today's, without `ratesDate`, when that day is not to be had. */
  async pricesOn(day: string): Promise<MarketPrices | null> {
    try {
      const prices = this.connection.isOnline() && (await firstValueFrom(this.api.get<MarketPrices>('/vault/prices', { date: day })));
      if (prices && prices.usdPer) return prices;
    } catch {
      /* today's will do */
    }
    return this.refreshPrices();
  }

  private readCachedPrices(): MarketPrices | null {
    try {
      const raw = localStorage.getItem(PRICES_KEY);
      return raw ? (JSON.parse(raw) as MarketPrices) : null;
    } catch {
      return null;
    }
  }

  // ---- the person's own gold price --------------------------------------

  get goldOverride(): GoldPriceOverride | null {
    try {
      const raw = localStorage.getItem(OVERRIDE_KEY);
      if (!raw) return null;
      const v = JSON.parse(raw);
      return v && v.perGram24 > 0 && typeof v.currency === 'string' ? v : null;
    } catch {
      return null;
    }
  }

  set goldOverride(value: GoldPriceOverride | null) {
    try {
      if (value) localStorage.setItem(OVERRIDE_KEY, JSON.stringify(value));
      else localStorage.removeItem(OVERRIDE_KEY);
    } catch {
      /* storage unavailable */
    }
  }
}

function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function toServer(a: VaultAsset) {
  return {
    type: a.type,
    name: a.name,
    status: a.status,
    purchasedAt: a.purchasedAt,
    cost: a.cost,
    details: a.details,
    note: a.note || undefined,
    soldAt: a.soldAt || undefined,
    saleAmount: a.saleAmount,
    updatedAt: a.updatedAt,
  };
}

function fromServerAsset(r: ServerAsset, ownerUserId: string): VaultAsset {
  return {
    id: r.clientId,
    ownerUserId,
    type: r.type,
    name: r.name,
    status: r.status,
    purchasedAt: r.purchasedAt,
    cost: r.cost,
    details: r.details,
    note: r.note ?? undefined,
    soldAt: r.soldAt ?? undefined,
    saleAmount: r.saleAmount ?? undefined,
    updatedAt: r.updatedAt,
    synced: 1,
  };
}
