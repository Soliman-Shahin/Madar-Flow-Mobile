import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Subscription, debounceTime, distinctUntilChanged, firstValueFrom, map, merge } from 'rxjs';
import { AccountService } from '../accounts/account.service';
import { ExpenseService } from '../services/expense.service';
import { DatabaseService } from '../services/database.service';
import { TransferService } from '../transfers/transfer.service';
import { BudgetService } from '../budgets/budget.service';
import { VaultService } from '../vault/vault.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { suggestCurrency } from 'src/app/shared/utils';
import { OfflineStorageService } from '../services/offline-storage.service';
import { SyncService } from '../services/sync.service';
import { pickDefaultAccount } from './default-account';
import { entriesFromRecords } from './money-entries';
import { MoneyPicture, buildMoneyPicture } from './money-picture';

/**
 * The one place that works out "how much do I have": accounts, what is in each, the vault,
 * and the total. Screens read `picture$`; none of them adds anything up for itself.
 */
@Injectable({ providedIn: 'root' })
export class MoneyService {
  private readonly db = inject(DatabaseService);
  private readonly token = inject(TokenService);
  private readonly accounts = inject(AccountService);
  private readonly transfers = inject(TransferService);
  private readonly vault = inject(VaultService);
  private readonly budgets = inject(BudgetService);
  private readonly profile = inject(ProfileService);
  private readonly expenses = inject(ExpenseService);
  private readonly offline = inject(OfflineStorageService);
  private readonly sync = inject(SyncService);
  private readonly subject = new BehaviorSubject<MoneyPicture | null>(null);
  readonly picture$ = this.subject.asObservable();
  private sub?: Subscription;
  private lastEntries: ReturnType<typeof entriesFromRecords>['entries'] = [];
  private pass: Promise<void> | null = null;
  private again = false;

  get picture(): MoneyPicture | null {
    return this.subject.value;
  }

  /** The records as a balance sees them (for checks that need the dates, like the bank's quoted balance). */
  get entries(): ReturnType<typeof entriesFromRecords>['entries'] {
    return this.lastEntries;
  }

  /** The account a new record should start on (see `pickDefaultAccount`). */
  defaultAccountId(): string | null {
    return pickDefaultAccount(this.accounts.accounts, this.lastEntries);
  }

  /**
   * Ties every record that belongs to no account to one account. Each record is saved like any
   * edit, so it syncs and works offline. Returns how many were linked.
   */
  async linkUnlinked(accountId: string): Promise<number> {
    const owner = this.token.getUserId();
    if (!owner) return 0;
    const rows: any[] = await this.db.expenses.where('ownerUserId').equals(String(owner)).toArray();
    const open = rows.filter((r) => !r._isDeleted && !r.accountId);
    let linked = 0;
    for (const r of open) {
      try {
        await firstValueFrom(this.offline.saveEntity('expense', { _id: r._id, accountId } as any, 'UPDATE'));
        linked++;
      } catch {
        /* this one stays unlinked; the rest still get linked */
      }
    }
    await this.refresh();
    return linked;
  }

  /** Starts following the person's records. Safe to call more than once. */
  start(): void {
    if (this.sub) return;
    // what the first picture is built from has to be on hand, not left to whichever screen is opened first
    void Promise.all([this.accounts.load(), this.transfers.load(), this.vault.load()]).then(() => this.refresh());
    this.sub = merge(
      this.accounts.accounts$,
      this.transfers.transfers$,
      this.vault.assets$,
      this.vault.prices$,
      this.profile.profile$,
      this.expenses.expenseReconciled$
    )
      .pipe(debounceTime(150))
      .subscribe(() => void this.refresh());
    // Accounts, transfers and the vault follow every sync of the records (the first one runs at once),
    // so a new phone, or a change made elsewhere, does not wait for the money screen to be opened.
    this.sub.add(
      this.sync.syncMetadata$
        .pipe(
          map((m) => m.lastSyncTime?.getTime()),
          distinctUntilChanged()
        )
        .subscribe(() => void this.syncStores())
    );
    void this.refresh();
  }

  private async syncStores(): Promise<void> {
    await Promise.all([this.accounts.sync(), this.transfers.sync(), this.vault.sync(), this.budgets.sync()]);
    // without today's prices, gold and foreign cash are left out of the total
    if (this.vault.assets.length) await this.vault.refreshPrices();
    await this.refresh();
  }

  stop(): void {
    this.sub?.unsubscribe();
    this.sub = undefined;
    this.lastEntries = [];
    this.subject.next(null);
  }

  /** Works the picture out again from what is on this phone. */
  async refresh(): Promise<MoneyPicture | null> {
    const owner = this.token.getUserId();
    if (!owner) {
      this.subject.next(null);
      return null;
    }
    // one pass at a time; a change that arrives meanwhile triggers one more, and a caller
    // that asks while a pass is running waits for it to finish instead of getting the old picture
    if (this.pass) {
      this.again = true;
      await this.pass;
      return this.subject.value;
    }
    this.pass = this.run(String(owner));
    try {
      await this.pass;
    } finally {
      this.pass = null;
    }
    return this.subject.value;
  }

  private async run(id: string): Promise<void> {
    do {
      this.again = false;
      const [records, categories] = await Promise.all([
        this.db.expenses.where('ownerUserId').equals(id).toArray(),
        this.db.categories.where('ownerUserId').equals(id).toArray(),
      ]);
      const { entries, unlinked } = entriesFromRecords(records as any[], categories as any[]);
      this.lastEntries = entries;
      const currency = this.profile.getProfile()?.currency;
      this.subject.next(
        buildMoneyPicture({
          currency: /^[A-Z]{3}$/.test(currency ?? '') ? (currency as string) : suggestCurrency(),
          accounts: this.accounts.accounts,
          entries,
          transfers: this.transfers.transfers,
          unlinked,
          assets: this.vault.assets,
          prices: this.vault.prices,
          override: this.vault.goldOverride,
        })
      );
    } while (this.again);
  }
}
