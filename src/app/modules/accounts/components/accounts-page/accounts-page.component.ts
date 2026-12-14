import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AlertController, IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription, firstValueFrom } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { Account, AccountKind } from 'src/app/core/accounts/account.types';
import { accountBalance, BalanceEntry, totalInCurrency } from 'src/app/core/accounts/account-balance';
import { AccountFlow, monthFlowByAccount } from 'src/app/core/accounts/account-flow';
import { BalanceGap, balanceGap } from 'src/app/core/accounts/balance-gap';
import { ExpenseFormComponent } from 'src/app/home/components/expense-form/expense-form.component';
import { normalizeIncomeLabel } from 'src/app/core/accounts/income-received';
import { IncomeLinksService } from 'src/app/core/accounts/income-links.service';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { DatabaseService } from 'src/app/core/services/database.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { suggestCurrency } from 'src/app/shared/utils';
import { AccountFormComponent, AccountFormResult } from '../account-form/account-form.component';
import { TransfersViewComponent } from '../transfers-view/transfers-view.component';

const KIND_ICON: Record<AccountKind, string> = {
  cash: 'cash-outline',
  bank: 'business-outline',
  wallet: 'wallet-outline',
  card: 'card-outline',
  other: 'ellipsis-horizontal-circle-outline',
};

/** Where the person's money is kept. The question: how much do I have, and where. */
@Component({
  selector: 'app-accounts-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink, AsyncPipe, TransfersViewComponent],
  styleUrls: ['../../accounts.shared.scss'],
  template: `
    <ion-header mode="ios" class="mf-page-header" translucent="false">
      <ion-toolbar class="title-toolbar">
        <ion-title>
          <div class="header-title-container">
            <span class="main-title">{{ 'ACCOUNTS.TITLE' | translate }}</span>
            @if (accounts.length) {
              <span class="sub-title">{{ (accounts.length === 1 ? 'ACCOUNTS.COUNT_ONE' : 'ACCOUNTS.COUNT_OTHER') | translate: { n: accounts.length } }}</span>
            }
          </div>
        </ion-title>
        <ion-buttons slot="end">
          <ion-button
            (click)="onAdd()"
            [disabled]="tab === 'transfers' && activeCount < 2"
            [attr.aria-label]="(tab === 'transfers' ? 'TRANSFERS.NEW' : 'ACCOUNTS.ADD') | translate"
          >
            <ion-icon slot="icon-only" name="add"></ion-icon>
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar class="ac__tabs-bar">
        <div class="ac__tabs" role="tablist">
          <button type="button" role="tab" class="ac__tab" [class.ac__tab--on]="tab === 'accounts'" [attr.aria-selected]="tab === 'accounts'" (click)="tab = 'accounts'">
            {{ 'ACCOUNTS.TAB_ACCOUNTS' | translate }}
          </button>
          <button type="button" role="tab" class="ac__tab" [class.ac__tab--on]="tab === 'transfers'" [attr.aria-selected]="tab === 'transfers'" (click)="tab = 'transfers'">
            {{ 'TRANSFERS.TITLE' | translate }}
          </button>
        </div>
      </ion-toolbar>
    </ion-header>

    <ion-content [fullscreen]="true" class="ac">
      @if (tab === 'transfers') {
        <app-transfers-view></app-transfers-view>
      } @else if (loaded && !accounts.length) {
        <section class="mf-empty mf-empty--page">
          <ion-icon class="mf-empty__icon" name="wallet-outline" aria-hidden="true"></ion-icon>
          <h2 class="mf-empty__title">{{ 'ACCOUNTS.EMPTY_TITLE' | translate }}</h2>
          <p class="mf-empty__hint">{{ 'ACCOUNTS.EMPTY' | translate }}</p>
          <ion-button class="mf-empty__action" (click)="addCash()">{{ 'ACCOUNTS.CASH_TIP_ACTION' | translate }}</ion-button>
        </section>
      } @else if (accounts.length) {
        <div class="ac__body">
          @if (base) {
            <section class="ac__hero" aria-labelledby="ac-total">
              <span class="ac__label" id="ac-total">{{ 'ACCOUNTS.TOTAL' | translate: { currency: base } }}</span>
              <strong class="ac__total" dir="ltr">{{ num(totalBase) }}<small>{{ base }}</small></strong>
              @if (cashTotal !== 0 || bankTotal !== 0) {
                <div class="ac__tiles">
                  <div class="ac__tile">
                    <span>{{ 'ACCOUNTS.SPLIT_CASH' | translate }}</span>
                    <strong dir="ltr">{{ num(cashTotal) }}</strong>
                  </div>
                  <div class="ac__tile">
                    <span>{{ 'ACCOUNTS.SPLIT_BANK' | translate }}</span>
                    <strong dir="ltr">{{ num(bankTotal) }}</strong>
                  </div>
                </div>
              }
              @if (service.usage$ | async; as usage) {
                <p class="ac__meta">
                  {{ (usage.limit === null ? 'ACCOUNTS.USAGE_UNLIMITED' : 'ACCOUNTS.USAGE') | translate: { used: usage.used, limit: usage.limit } }}
                </p>
              }
            </section>
          }
          @if (limitReached) {
            <p class="ac__note ac__note--warn" role="alert">{{ 'ACCOUNTS.LIMIT_REACHED' | translate }}</p>
          }

          @if (unlinked.count && !oldHidden) {
            <section class="ac__gap" role="group" [attr.aria-label]="'ACCOUNTS.OLD_TITLE' | translate: { n: unlinked.count }">
              <h3 class="ac__gap-title">{{ 'ACCOUNTS.OLD_TITLE' | translate: { n: unlinked.count } }}</h3>
              <p class="ac__gap-text">{{ 'ACCOUNTS.OLD_TEXT' | translate }}</p>
              <div class="ac__gap-actions">
                <button type="button" class="ac__primary" (click)="linkOld()">{{ 'ACCOUNTS.OLD_ACTION' | translate }}</button>
                <button type="button" (click)="hideOld()">{{ 'ACCOUNTS.GAP_LATER' | translate }}</button>
              </div>
            </section>
          }
          @for (g of gaps; track g.accountId) {
            <section class="ac__gap" role="group" [attr.aria-label]="'ACCOUNTS.GAP_TITLE' | translate">
              <h3 class="ac__gap-title">{{ 'ACCOUNTS.GAP_TITLE' | translate: { name: nameOf(g.accountId) } }}</h3>
              <p class="ac__gap-text">
                {{ (g.gap < 0 ? 'ACCOUNTS.GAP_LESS' : 'ACCOUNTS.GAP_MORE') | translate: { bank: num(g.reported), app: num(g.expected), diff: num(abs(g.gap)), currency: currencyOf(g.accountId) } }}
              </p>
              <div class="ac__gap-actions">
                <button type="button" class="ac__primary" (click)="recordGap(g)">{{ (g.gap < 0 ? 'ACCOUNTS.GAP_RECORD_OUT' : 'ACCOUNTS.GAP_RECORD_IN') | translate }}</button>
                <button type="button" (click)="adjustOpening(g)">{{ 'ACCOUNTS.GAP_ADJUST' | translate }}</button>
                <button type="button" (click)="dismissGap(g)">{{ 'ACCOUNTS.GAP_LATER' | translate }}</button>
              </div>
            </section>
          }

          <ul class="ac__list">
            @for (a of accounts; track a.id) {
              <li>
                <button type="button" class="ac__row" (click)="edit(a)" [attr.aria-label]="a.name + ', ' + balanceText(a)">
                  <span class="ac__mark" [attr.data-kind]="a.kind" aria-hidden="true"><ion-icon [name]="icon(a.kind)"></ion-icon></span>
                  <span class="ac__text">
                    <span class="ac__name">{{ a.name }}</span>
                    <span class="ac__sub">
                      {{ 'ACCOUNTS.KIND.' + a.kind.toUpperCase() | translate }}@if (a.matchHints?.last4?.length) { · <bdi dir="ltr">••{{ a.matchHints!.last4![0] }}</bdi> }@if (a.isArchived) { · {{ 'ACCOUNTS.ARCHIVED' | translate }} }@if (a.limited) { · {{ 'ACCOUNTS.NOT_SYNCED' | translate }} }
                    </span>
                  </span>
                  <span class="ac__amount" dir="ltr">{{ num(balances[a.id] ?? a.openingBalance) }}<small>{{ a.currency }}</small></span>
                </button>
                @if (flows[a.id]; as f) {
                  <p class="ac__flow">{{ 'ACCOUNTS.MONTH_FLOW' | translate: { income: num(f.income), spent: num(f.spent), currency: a.currency } }}</p>
                }
              </li>
            }
          </ul>

          @if (incomes.length) {
            <h2 class="ac__h">{{ 'ACCOUNTS.INCOME_TITLE' | translate }}</h2>
            <ul class="ac__list">
              @for (i of incomes; track i.label) {
                <li>
                  <button type="button" class="ac__row" (click)="chooseIncomeAccount(i.label)">
                    <span class="ac__text">
                      <span class="ac__name">{{ i.label }}</span>
                      <span class="ac__sub">{{ (i.received > 0 ? 'ACCOUNTS.INCOME_RECEIVED' : 'ACCOUNTS.INCOME_EXPECTED') | translate: { amount: format(i.received, base) } }} · {{ (i.accountName ? 'ACCOUNTS.INCOME_LANDS' : 'ACCOUNTS.INCOME_PICK') | translate: { account: i.accountName } }}</span>
                    </span>
                    <span class="ac__amount ac__amount--in" dir="ltr">{{ format(i.amount, base) }}</span>
                  </button>
                </li>
              }
            </ul>
            <p class="ac__note">{{ 'ACCOUNTS.INCOME_HINT' | translate }}</p>
          }

          @if (loaded && !hasCash) {
            <section class="ac__banner">
              <h2>{{ 'ACCOUNTS.CASH_TIP_TITLE' | translate }}</h2>
              <p>{{ 'ACCOUNTS.CASH_TIP_BODY' | translate }}</p>
              <div class="ac__actions ion-no-padding">
                <button type="button" class="ac__primary" (click)="addCash()">{{ 'ACCOUNTS.CASH_TIP_ACTION' | translate }}</button>
              </div>
            </section>
          }

          <ul class="ac__list">
            <li>
              <button type="button" class="ac__row" routerLink="/recurring">
                <span class="ac__text">
                  <span class="ac__name">{{ 'RECURRING.TITLE' | translate }}</span>
                  <span class="ac__sub">{{ 'RECURRING.SUB' | translate }}</span>
                </span>
                <ion-icon class="ac__chev" name="chevron-forward" flip-rtl aria-hidden="true"></ion-icon>
              </button>
            </li>
            <li>
              <button type="button" class="ac__row" routerLink="/accounts/inbox">
                <span class="ac__text">
                  <span class="ac__name">{{ 'CAPTURE.TITLE' | translate }}</span>
                  <span class="ac__sub">{{ (pending ? 'CAPTURE.WAITING' : 'CAPTURE.NONE_WAITING') | translate: { n: pending } }}</span>
                </span>
                @if (pending) {
                  <span class="ac__tag">{{ pending }}</span>
                }
                <ion-icon class="ac__chev" name="chevron-forward" flip-rtl aria-hidden="true"></ion-icon>
              </button>
            </li>
          </ul>
        </div>
      }
    </ion-content>
  `,
})
export class AccountsPageComponent implements OnInit, OnDestroy {
  readonly service = inject(AccountService);
  private readonly db = inject(DatabaseService);
  private readonly token = inject(TokenService);
  private readonly profile = inject(ProfileService);
  private readonly transferService = inject(TransferService);
  private readonly inbox = inject(CaptureInboxService);
  private readonly offline = inject(OfflineStorageService);
  private readonly incomeLinks = inject(IncomeLinksService);
  private readonly modal = inject(ModalController);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;
  private readonly route = inject(ActivatedRoute);

  @ViewChild(TransfersViewComponent) transfersView?: TransfersViewComponent;
  tab: 'accounts' | 'transfers' = this.route.snapshot.data['tab'] === 'transfers' ? 'transfers' : 'accounts';

  get activeCount(): number {
    return this.accounts.filter((a) => !a.isArchived).length;
  }

  onAdd(): void {
    if (this.tab === 'transfers') void this.transfersView?.add();
    else void this.add();
  }

  accounts: Account[] = [];
  balances: Record<string, number> = {};
  /** This month's income and spending per account. */
  flows: Record<string, AccountFlow> = {};
  /** Records made before accounts existed: they belong to no account yet. */
  unlinked = { count: 0, net: 0 };
  private unlinkedRows: any[] = [];
  oldHidden = false;
  /** Accounts whose bank-quoted balance does not match what the app adds up to. */
  gaps: BalanceGap[] = [];
  totalBase = 0;
  cashTotal = 0;
  bankTotal = 0;
  base = '';
  pending = 0;
  limitReached = false;
  loaded = false;
  incomes: { label: string; amount: number; received: number; accountName: string | null }[] = [];
  private receivedThisMonth = new Map<string, number>();
  private entries: BalanceEntry[] = [];
  private salary: { label: string; amount: number }[] = [];

  get hasCash(): boolean {
    return this.accounts.some((a) => a.kind === 'cash');
  }

  async ngOnInit(): Promise<void> {
    this.sub = this.service.accounts$.subscribe((list) => {
      this.accounts = list;
      this.recompute();
    });
    this.sub.add(this.transferService.transfers$.subscribe(() => this.recompute()));
    this.sub.add(
      this.inbox.pending$.subscribe((list) => {
        this.pending = list.length;
        this.cdr.markForCheck();
      })
    );
    this.sub.add(
      this.service.usage$.subscribe((u) => {
        this.limitReached = !!u && u.limit !== null && u.used >= u.limit;
        this.cdr.markForCheck();
      })
    );
    const profile = await firstValueFrom(this.profile.profile$);
    this.salary = (profile?.salary ?? []).filter((d) => d?.label && d.amount > 0);
    this.base = /^[A-Z]{3}$/.test(profile?.currency ?? '') ? (profile!.currency as string) : suggestCurrency();
    await Promise.all([this.service.load(), this.transferService.load(), this.inbox.load(), this.loadEntries()]);
    this.loaded = true;
    this.recompute();
    await Promise.all([this.service.sync(), this.transferService.sync()]);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  icon(kind: AccountKind): string {
    return KIND_ICON[kind];
  }

  format(value: number, currency: string): string {
    return `${new Intl.NumberFormat(this.t.currentLang || undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} ${currency}`;
  }

  /** A figure with thousands separators and two decimals; the currency is shown beside it, smaller. */
  num(value: number): string {
    return new Intl.NumberFormat(this.t.currentLang || undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  nameOf(id: string): string {
    return this.accounts.find((a) => a.id === id)?.name ?? '';
  }

  currencyOf(id: string): string {
    return this.accounts.find((a) => a.id === id)?.currency ?? '';
  }

  private gapKey(): string {
    return `madarflow.gap-dismissed.v1.${String(this.token.getUserId() ?? '')}`;
  }

  private dismissedGaps(): Record<string, string> {
    try {
      return JSON.parse(localStorage.getItem(this.gapKey()) ?? '{}');
    } catch {
      return {};
    }
  }

  /** Hides this particular quote; a newer bank message brings the question back. */
  dismissGap(g: BalanceGap): void {
    try {
      localStorage.setItem(this.gapKey(), JSON.stringify({ ...this.dismissedGaps(), [g.accountId]: g.at }));
    } catch {
      /* storage unavailable: the card just comes back */
    }
    this.recompute();
  }

  /** Opens the normal form for the missing amount; the person picks the category. */
  async recordGap(g: BalanceGap): Promise<void> {
    const modal = await this.modal.create({
      component: ExpenseFormComponent,
      ...ledgerFormSheet(),
      componentProps: {
        prefill: {
          amount: Math.abs(g.gap),
          description: this.t.instant(g.gap < 0 ? 'ACCOUNTS.GAP_NOTE_OUT' : 'ACCOUNTS.GAP_NOTE_IN'),
          date: g.at,
          accountId: g.accountId,
          type: g.gap < 0 ? 'outcome' : 'income',
          source: 'manual',
        },
        onClose: () => modal.dismiss(),
      },
    });
    await modal.present();
    await modal.onDidDismiss();
    await this.loadEntries();
    this.recompute();
  }

  /** The records are right and the starting point was off: move it by the difference. */
  async adjustOpening(g: BalanceGap): Promise<void> {
    const a = this.accounts.find((x) => x.id === g.accountId);
    if (!a) return;
    await this.service.save({ ...a, openingBalance: Math.round((a.openingBalance + g.gap) * 100) / 100 });
  }

  private oldKey(): string {
    return `madarflow.old-link-hidden.v1.${String(this.token.getUserId() ?? '')}`;
  }

  hideOld(): void {
    try {
      localStorage.setItem(this.oldKey(), '1');
    } catch {
      /* storage unavailable: the card just comes back */
    }
    this.oldHidden = true;
    this.cdr.markForCheck();
  }

  /**
   * Ties the records made before accounts existed to one account the person picks.
   * It shows how much that changes the account's balance and asks first.
   */
  async linkOld(): Promise<void> {
    const options = this.accounts.filter((a) => !a.deleted && !a.isArchived);
    if (!options.length || !this.unlinkedRows.length) return;
    const picked = await new Promise<Account | null>(async (resolve) => {
      const alert = await this.alerts.create({
        header: this.t.instant('ACCOUNTS.OLD_PICK'),
        inputs: options.map((a, i) => ({ type: 'radio' as const, label: a.name, value: a.id, checked: i === 0 })),
        buttons: [
          { text: this.t.instant('COMMON.CANCEL'), role: 'cancel', handler: () => resolve(null) },
          { text: this.t.instant('COMMON.OK'), handler: (id: string) => resolve(options.find((a) => a.id === id) ?? null) },
        ],
      });
      alert.onDidDismiss().then(() => resolve(null));
      await alert.present();
    });
    if (!picked) return;
    const sure = await new Promise<boolean>(async (resolve) => {
      const alert = await this.alerts.create({
        header: this.t.instant('ACCOUNTS.OLD_CONFIRM_TITLE'),
        message: this.t.instant('ACCOUNTS.OLD_CONFIRM', { n: this.unlinked.count, name: picked.name, net: this.num(this.unlinked.net), currency: picked.currency }),
        buttons: [
          { text: this.t.instant('COMMON.CANCEL'), role: 'cancel', handler: () => resolve(false) },
          { text: this.t.instant('ACCOUNTS.OLD_ACTION'), handler: () => resolve(true) },
        ],
      });
      alert.onDidDismiss().then(() => resolve(false));
      await alert.present();
    });
    if (!sure) return;
    // each record is saved like any edit, so it syncs and works offline
    for (const r of this.unlinkedRows) {
      await firstValueFrom(this.offline.saveEntity('expense', { _id: r._id, accountId: picked.id } as any, 'UPDATE'));
    }
    await this.loadEntries();
    this.recompute();
  }

  balanceText(a: Account): string {
    return this.format(this.balances[a.id] ?? a.openingBalance, a.currency);
  }

  private async loadEntries(): Promise<void> {
    const owner = String(this.token.getUserId() ?? '');
    const rows: any[] = await this.db.expenses.where('ownerUserId').equals(owner).toArray();
    const cats: any[] = await this.db.categories.where('ownerUserId').equals(owner).toArray();
    const type = new Map(cats.map((c) => [c._id, c.type]));
    // deposits recorded this month, by the income they were named after
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const to = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
    this.receivedThisMonth = new Map();
    for (const r of rows) {
      const cat = typeof r.category === 'string' ? type.get(r.category) : r.category?.type ?? type.get(r.category?._id);
      const at = new Date(r.date).getTime();
      const key = normalizeIncomeLabel(r.description);
      if (r._isDeleted || cat !== 'income' || !key || !(at >= from && at < to)) continue;
      this.receivedThisMonth.set(key, (this.receivedThisMonth.get(key) ?? 0) + (Number(r.amount) || 0));
    }
    const kindOf = (r: any) => (type.get(typeof r.category === 'string' ? r.category : r.category?._id) ?? 'outcome') === 'income' ? 1 : -1;
    this.unlinkedRows = rows.filter((r) => !r._isDeleted && !r.accountId);
    this.unlinked = {
      count: this.unlinkedRows.length,
      net: Math.round(this.unlinkedRows.reduce((n, r) => n + kindOf(r) * (Number(r.amount) || 0), 0) * 100) / 100,
    };
    this.oldHidden = localStorage.getItem(this.oldKey()) === '1';
    this.entries = rows.map((r) => ({
      accountId: r.accountId,
      amount: Number(r.amount) || 0,
      type: (type.get(typeof r.category === 'string' ? r.category : r.category?._id) ?? 'outcome') === 'income' ? 'income' : 'outcome',
      isDeleted: !!r._isDeleted,
      date: r.date,
    }));
  }

  private recompute(): void {
    const transfers = this.transferService.transfers;
    this.balances = Object.fromEntries(this.accounts.map((a) => [a.id, accountBalance(a, this.entries, transfers)]));
    this.flows = monthFlowByAccount(this.entries);
    this.refreshIncomes();
    const dismissed = this.dismissedGaps();
    this.gaps = this.accounts
      .filter((a) => !a.isArchived)
      .map((a) => balanceGap(a, this.entries, transfers))
      .filter((g): g is BalanceGap => !!g && dismissed[g.accountId] !== g.at);
    const live = this.accounts.filter((a) => !a.isArchived && a.currency === this.base);
    this.cashTotal = live.filter((a) => a.kind === 'cash').reduce((n, a) => n + (this.balances[a.id] ?? 0), 0);
    this.bankTotal = live.filter((a) => a.kind !== 'cash').reduce((n, a) => n + (this.balances[a.id] ?? 0), 0);
    this.totalBase = this.base ? totalInCurrency(this.accounts, this.entries, this.base, transfers) : 0;
    this.cdr.markForCheck();
  }

  async addCash(): Promise<void> {
    await this.service.save({
      name: this.t.instant('ACCOUNTS.KIND.CASH'),
      kind: 'cash',
      currency: this.base || suggestCurrency(),
      openingBalance: 0,
    });
  }

  async add(): Promise<void> {
    await this.open(undefined);
  }

  async edit(a: Account): Promise<void> {
    await this.open(a);
  }

  private async open(account?: Account): Promise<void> {
    const modal = await this.modal.create({
      component: AccountFormComponent,
      ...ledgerFormSheet(),
      componentProps: { account, defaultCurrency: this.base || suggestCurrency() },
    });
    await modal.present();
    const { data } = await modal.onDidDismiss<AccountFormResult | null>();
    if (!data) return;
    if (data.action === 'archive' && account) await this.archive(account, data.archived);
    if (data.action === 'delete' && account) await this.confirmDelete(account);
    if (data.action === 'save') {
      await this.service.save({
        id: account?.id,
        name: data.name,
        kind: data.kind,
        currency: data.currency,
        openingBalance: data.openingBalance,
        isArchived: account?.isArchived,
        icon: account?.icon,
        color: account?.color,
        reportedBalance: account?.reportedBalance,
        matchHints: { ...(account?.matchHints ?? {}), last4: data.last4 },
      });
    }
  }

  private async archive(a: Account, archived: boolean): Promise<void> {
    await this.service.save({ ...a, id: a.id, isArchived: archived });
  }

  /**
   * An account with transactions is never deleted: its balance would silently
   * change and those transactions would point at nothing. Archiving hides it
   * from new entries and keeps everything intact.
   */
  private async confirmDelete(a: Account): Promise<void> {
    const owner = String(this.token.getUserId() ?? '');
    const used = await this.db.expenses
      .where('ownerUserId')
      .equals(owner)
      .filter((e: any) => e.accountId === a.id && !e._isDeleted)
      .count();
    if (used === 0) {
      await this.service.remove(a.id);
      return;
    }
    const alert = await this.alerts.create({
      header: this.t.instant('ACCOUNTS.HAS_TRANSACTIONS_TITLE'),
      message: this.t.instant('ACCOUNTS.HAS_TRANSACTIONS_BODY', { count: used }),
      buttons: [
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
        { text: this.t.instant('ACCOUNTS.ARCHIVE'), handler: () => void this.archive(a, true) },
      ],
    });
    await alert.present();
  }

  private refreshIncomes(): void {
    const names = new Map(this.accounts.map((a) => [a.id, a.name]));
    this.incomes = this.salary.map((d) => ({
      label: d.label,
      amount: d.amount,
      received: this.receivedThisMonth.get(normalizeIncomeLabel(d.label)) ?? 0,
      accountName: names.get(this.incomeLinks.accountFor(d.label) ?? '') ?? null,
    }));
  }

  /** Where this income is paid into, so a matching deposit knows its account. */
  async chooseIncomeAccount(label: string): Promise<void> {
    const options = this.accounts.filter((a) => !a.isArchived && (!this.base || a.currency === this.base));
    const current = this.incomeLinks.accountFor(label);
    const alert = await this.alerts.create({
      header: this.t.instant('ACCOUNTS.INCOME_PICK_TITLE', { label }),
      inputs: [
        ...options.map((a) => ({ type: 'radio' as const, label: a.name, value: a.id, checked: a.id === current })),
        { type: 'radio' as const, label: this.t.instant('ACCOUNTS.NONE'), value: '', checked: !current },
      ],
      buttons: [
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
        {
          text: this.t.instant('COMMON.OK'),
          handler: (v: string) => {
            this.incomeLinks.set(label, v || null);
            this.refreshIncomes();
            this.cdr.markForCheck();
          },
        },
      ],
    });
    await alert.present();
  }
}
