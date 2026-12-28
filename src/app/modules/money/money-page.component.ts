import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmountComponent } from 'src/app/shared/ui/amount/amount.component';
import { amountsMasked, loadAmountsMasked, setAmountsMasked } from 'src/app/shared/utils/amounts-masked';
import { ledgerDayLabel } from 'src/app/shared/utils/ledger-day.util';
import { ActionSheetController, AlertController, IonicModule, ModalController } from '@ionic/angular';
import { AlertService } from 'src/app/shared/services/alert.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { Account, AccountKind } from 'src/app/core/accounts/account.types';
import { BalanceGap, balanceGap } from 'src/app/core/accounts/balance-gap';
import { IncomeLinksService } from 'src/app/core/accounts/income-links.service';
import { normalizeIncomeLabel, receivedThisMonth } from 'src/app/core/accounts/income-received';
import { BudgetService } from 'src/app/core/budgets/budget.service';
import { budgetSummary, monthSpentByCategory } from 'src/app/core/budgets/budget-status';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { MoneyPicture } from 'src/app/core/money/money-picture';
import { MoneyService } from 'src/app/core/money/money.service';
import { RecurringItem, daysUntil } from 'src/app/core/recurring/recurring-detect';
import { RecurringService } from 'src/app/core/recurring/recurring.service';
import { DatabaseService } from 'src/app/core/services/database.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ExpenseFormComponent } from 'src/app/home/components/expense-form/expense-form.component';
import { BalanceHeroComponent } from 'src/app/shared/ui/balance-hero/balance-hero.component';
import { LedgerRowComponent } from 'src/app/shared/ui/ledger-row/ledger-row.component';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { recordedAt, suggestCurrency } from 'src/app/shared/utils';
import { AccountFormComponent, AccountFormResult } from '../accounts/components/account-form/account-form.component';
import { moneyDecimals } from 'src/app/shared/utils/currencies';
import { roundMoney } from 'src/app/core/accounts/account-balance';
import { countKey } from 'src/app/shared/utils/count-key.util';

/** The mark of each kind of account, in the project's own category palette. */
const KIND: Record<AccountKind, { icon: string; color: string }> = {
  cash: { icon: 'cash-outline', color: 'var(--mf-cat-2)' },
  bank: { icon: 'business-outline', color: 'var(--mf-cat-1)' },
  wallet: { icon: 'wallet-outline', color: 'var(--mf-cat-4)' },
  card: { icon: 'card-outline', color: 'var(--mf-cat-3)' },
  other: { icon: 'ellipsis-horizontal-circle-outline', color: 'var(--mf-cat-8)' },
};

/** The newest thing that moved money in one account: a transaction or a transfer. */
interface Movement {
  title: string;
  /** Signed: money in is positive. */
  amount: number;
  /** The day of it, and within the day when it was made. */
  at: number;
  made: number;
  day: string;
}

interface IncomeRow {
  label: string;
  amount: number;
  received: number;
  accountName: string | null;
}

/**
 * Where the person's money is: the total at the top, the accounts under it, the income that
 * feeds them, what is saved in the vault, and the tools that keep watch (budgets, repeating
 * payments, transfers, review). Every figure comes from the one money picture.
 */
@Component({
  selector: 'app-money-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink, AmountComponent, BalanceHeroComponent, LedgerRowComponent],
  templateUrl: './money-page.component.html',
  styleUrls: ['./money-page.component.scss'],
})
export class MoneyPageComponent implements OnInit, OnDestroy {
  readonly accountService = inject(AccountService);
  private readonly money = inject(MoneyService);
  private readonly transfers = inject(TransferService);
  private readonly recurring = inject(RecurringService);
  private readonly budgets = inject(BudgetService);
  private readonly inbox = inject(CaptureInboxService);
  private readonly incomeLinks = inject(IncomeLinksService);
  private readonly profile = inject(ProfileService);
  private readonly token = inject(TokenService);
  private readonly db = inject(DatabaseService);
  private readonly modal = inject(ModalController);
  private readonly alerts = inject(AlertController);
  private readonly alertService = inject(AlertService);
  private readonly sheets = inject(ActionSheetController);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;

  picture: MoneyPicture | null = null;
  loaded = false;
  limitReached = false;
  gaps: BalanceGap[] = [];
  incomes: IncomeRow[] = [];
  pending = 0;
  /** The account card in view. */
  selected = 0;
  private lastByAccount = new Map<string, Movement>();
  showArchived = false;
  archived: Account[] = [];
  private salary: { label: string; amount: number }[] = [];
  private budgetLine = '';
  private nextDue: RecurringItem | null = null;

  ngOnInit(): void {
    loadAmountsMasked();
    this.sub = this.money.picture$.subscribe((p) => {
      this.picture = p;
      void this.compute();
    });
    this.sub.add(
      this.accountService.accounts$.subscribe((list) => {
        this.archived = list.filter((a) => a.isArchived && !a.deleted);
        void this.compute();
      })
    );
    this.sub.add(this.accountService.usage$.subscribe((u) => {
      this.limitReached = !!u && u.limit !== null && u.used >= u.limit;
      this.cdr.markForCheck();
    }));
    this.sub.add(this.inbox.pending$.subscribe((l) => { this.pending = l.length; this.cdr.markForCheck(); }));
    this.sub.add(this.recurring.items$.subscribe((l) => { this.nextDue = l[0] ?? null; this.cdr.markForCheck(); }));
    this.sub.add(this.transfers.transfers$.subscribe(() => this.cdr.markForCheck()));
    this.sub.add(this.profile.profile$.subscribe((p) => {
      this.salary = (p?.salary ?? []).filter((d) => d?.label && d.amount > 0);
      void this.compute();
    }));
    void this.start();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private async start(): Promise<void> {
    await Promise.all([this.accountService.load(), this.transfers.load(), this.inbox.load(), this.budgets.load()]);
    await this.money.refresh();
    this.loaded = true;
    await this.compute();
    await Promise.all([this.accountService.sync(), this.transfers.sync(), this.budgets.sync()]);
  }

  // ---- what the page says ----------------------------------------------------------------

  get masked(): boolean {
    return amountsMasked();
  }

  setMasked(masked: boolean): void {
    setAmountsMasked(masked);
  }

  /** The net figure drawn as one bar: each part by its size, debts included. */
  get bar(): { label: string; size: number }[] {
    return this.parts.map((p) => ({ label: p.label, size: Math.abs(p.value) })).filter((p) => p.size > 0);
  }

  get current(): { account: Account; balance: number } | null {
    const list = this.picture?.accounts ?? [];
    return list[Math.min(this.selected, list.length - 1)] ?? null;
  }

  get movement(): Movement | null {
    const id = this.current?.account.id;
    return id ? this.lastByAccount.get(id) ?? null : null;
  }

  /** The card nearest the start of the strip is the one being looked at, in either direction. */
  onCardsScroll(event: Event): void {
    const strip = event.target as HTMLElement;
    const rtl = getComputedStyle(strip).direction === 'rtl';
    const edge = (r: DOMRect) => (rtl ? r.right : r.left);
    const start = edge(strip.getBoundingClientRect());
    const gaps = Array.from(strip.querySelectorAll('.mp__bank'), (card) => Math.abs(edge(card.getBoundingClientRect()) - start));
    const nearest = gaps.indexOf(Math.min(...gaps));
    if (nearest >= 0 && nearest !== this.selected) {
      this.selected = nearest;
      this.cdr.markForCheck();
    }
  }

  private lastMovements(records: any[], categories: any[]): Map<string, Movement> {
    const types = new Map<string, string>();
    for (const c of categories) {
      for (const id of [c._id, c._clientId]) if (id) types.set(String(id), String(c.type ?? ''));
    }
    const out = new Map<string, Movement>();
    const keep = (account: string | null | undefined, date: unknown, title: string, amount: number, made: number) => {
      const when = new Date(date as string);
      const at = new Date(when).setHours(0, 0, 0, 0);
      const last = account ? out.get(account) : undefined;
      // records keep a day, not a time: within one day the last one made is the newest
      if (!account || Number.isNaN(at) || (last && (at < last.at || (at === last.at && made <= last.made)))) return;
      const day = ledgerDayLabel(when, this.t.currentLang || 'en', {
        today: this.t.instant('TRANSACTIONS.DATE_GROUP_TODAY'),
        yesterday: this.t.instant('TRANSACTIONS.DATE_GROUP_YESTERDAY'),
      });
      out.set(account, { title, amount, at, made, day });
    };
    for (const r of records) {
      if (r._isDeleted) continue;
      const ref = r.category;
      const id = ref && typeof ref === 'object' ? ref._id ?? ref._clientId : ref;
      const income = (types.get(String(id ?? '')) ?? ref?.type) === 'income';
      keep(r.accountId, r.date, r.description || '—', (income ? 1 : -1) * (Number(r.amount) || 0), recordedAt(r));
    }
    for (const x of this.transfers.transfers) {
      if (x.deleted) continue;
      const title = this.t.instant('TRANSFERS.TITLE');
      keep(x.fromAccountId, x.date, title, -x.amount, Date.parse(x.date));
      keep(x.toAccountId, x.date, title, x.amount, Date.parse(x.date));
    }
    return out;
  }

  get currency(): string {
    return this.picture?.currency ?? '';
  }

  get hasAssets(): boolean {
    return !!this.picture?.assets;
  }

  /** The line of facts under the hero. */
  get heroLabel(): string {
    return this.t.instant(this.parts.length ? 'MONEY.NET_WORTH' : 'MONEY.ACCOUNTS_TOTAL');
  }

  get heroAmount(): number {
    const p = this.picture;
    return p ? (p.netWorth ?? p.accountsTotal) : 0;
  }

  accountsFact(): string {
    const n = this.picture?.accounts.length ?? 0;
    return this.t.instant(countKey('ACCOUNTS', n), { n });
  }

  /** What the big number is made of; empty when it is the accounts alone. */
  get parts(): { label: string; value: number }[] {
    const p = this.picture;
    if (!p) return [];
    const debt = roundMoney(
      p.accounts
        .filter((l) => l.account.currency === p.currency && l.account.kind === 'card' && l.balance < 0)
        .reduce((n, l) => n + l.balance, 0)
    );
    if (!p.assets && !debt) return [];
    const parts = [{ label: 'MONEY.PART_ACCOUNTS', value: roundMoney(p.accountsTotal - debt) }];
    if (p.assets) parts.push({ label: 'MONEY.PART_ASSETS', value: p.assets.value });
    if (debt) parts.push({ label: 'MONEY.PART_DEBTS', value: debt });
    return parts;
  }

  num(n: number, currency = this.currency): string {
    const digits = moneyDecimals(currency);
    return new Intl.NumberFormat(this.t.currentLang || undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  }

  /** A figure as the page shows it: dots while the eye is closed. */
  shown(n: number, currency = this.currency): string {
    return this.masked ? '•••••' : this.num(n, currency);
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  mark(kind: AccountKind): { icon: string; color: string } {
    return KIND[kind];
  }

  /** The line under an account's name: its kind and the card digits. */
  accountMeta(l: { account: Account }): string {
    const a = l.account;
    const kind = this.t.instant('ACCOUNTS.KIND.' + a.kind.toUpperCase());
    // the kind is left out when it is the very name ("Cash" the cash account)
    const parts = kind.trim().toLowerCase() === a.name.trim().toLowerCase() ? [] : [kind];
    const last4 = a.matchHints?.last4?.[0];
    // isolated left-to-right, or an Arabic line shows the dots after the digits
    if (last4) parts.push(`\u2066••${last4}\u2069`);
    if (a.limited) parts.push(this.t.instant('ACCOUNTS.NOT_SYNCED'));
    return parts.join(' · ');
  }

  incomeMeta(i: IncomeRow): string {
    const where = i.accountName ? this.t.instant('MONEY.INCOME_LANDS', { account: i.accountName }) : this.t.instant('MONEY.INCOME_PICK');
    const state = this.t.instant(i.received > 0 ? 'MONEY.INCOME_GOT' : 'MONEY.INCOME_WAIT');
    return `${where} · ${state}`;
  }

  get budgetsLine(): string {
    return this.budgetLine;
  }

  get recurringLine(): string {
    const n = this.nextDue;
    if (!n) return this.t.instant('MONEY.RECURRING_NONE');
    const d = daysUntil(n.next);
    const when = d < 0 ? this.t.instant('RECURRING.LATE', { n: -d }) : d === 0 ? this.t.instant('RECURRING.TODAY') : d === 1 ? this.t.instant('RECURRING.TOMORROW') : this.t.instant('RECURRING.IN_DAYS', { n: d });
    return this.t.instant('MONEY.RECURRING_NEXT', { name: n.label, when });
  }

  get transfersLine(): string {
    const last = this.transfers.transfers[0];
    return last ? this.t.instant('MONEY.TRANSFERS_LAST', { amount: this.shown(last.amount, last.currency), currency: last.currency }) : this.t.instant('MONEY.TRANSFERS_NONE');
  }

  get reviewLine(): string {
    return this.t.instant(this.pending ? 'CAPTURE.WAITING' : 'CAPTURE.NONE_WAITING', { n: this.pending });
  }

  get hasCash(): boolean {
    return (this.picture?.accounts ?? []).some((l) => l.account.kind === 'cash');
  }

  private computeSeq = 0;

  private async compute(): Promise<void> {
    const seq = ++this.computeSeq;
    const p = this.picture;
    const names = new Map((p?.accounts ?? []).map((l) => [l.account.id, l.account.name]));
    const owner = String(this.token.getUserId() ?? '');
    const [records, categories] = owner
      ? await Promise.all([
          this.db.expenses.where('ownerUserId').equals(owner).toArray(),
          this.db.categories.where('ownerUserId').equals(owner).toArray(),
        ])
      : [[], []];
    // a newer pass has started while this one was reading: let it have the last word
    if (seq !== this.computeSeq) return;
    this.lastByAccount = this.lastMovements(records as any[], categories as any[]);
    const received = receivedThisMonth(records as any[], categories as any[]);
    this.incomes = this.salary.map((d) => ({
      label: d.label,
      amount: d.amount,
      received: received.get(normalizeIncomeLabel(d.label)) ?? 0,
      accountName: names.get(this.incomeLinks.accountFor(d.label) ?? '') ?? null,
    }));
    const summary = budgetSummary(this.budgets.limits, monthSpentByCategory(records as any[], categories as any[]));
    this.budgetLine = !summary.set
      ? this.t.instant('MONEY.BUDGETS_NONE')
      : this.t.instant(summary.atRisk ? 'MONEY.BUDGETS_RISK' : 'MONEY.BUDGETS_OK', { set: summary.set, risk: summary.atRisk });
    const dismissed = this.dismissedGaps();
    this.gaps = (p?.accounts ?? [])
      .map((l) => balanceGap(l.account, this.money.entries, this.transfers.transfers))
      .filter((g): g is BalanceGap => !!g && dismissed[g.accountId] !== g.at);
    this.cdr.markForCheck();
  }

  // ---- accounts ---------------------------------------------------------------------------

  async add(): Promise<void> {
    await this.open(undefined);
  }

  async edit(a: Account): Promise<void> {
    await this.open(a);
  }

  async addCash(): Promise<void> {
    await this.accountService.save({ name: this.t.instant('ACCOUNTS.KIND.CASH'), kind: 'cash', currency: this.currency || suggestCurrency(), openingBalance: 0 });
  }

  private async open(account?: Account): Promise<void> {
    const modal = await this.modal.create({
      component: AccountFormComponent,
      ...ledgerFormSheet(),
      componentProps: { account, defaultCurrency: this.currency || suggestCurrency(), currentBalance: account ? this.picture?.balances[account.id] : undefined },
    });
    await modal.present();
    const { data } = await modal.onDidDismiss<AccountFormResult | null>();
    if (!data) return;
    if (data.action === 'archive' && account) await this.archive(account, data.archived);
    if (data.action === 'delete' && account) await this.confirmDelete(account);
    if (data.action === 'save') {
      await this.accountService.save({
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
    await this.accountService.save({ ...a, id: a.id, isArchived: archived });
  }

  /**
   * An account with transactions or transfers is never deleted: balances would silently change and
   * they would point at nothing. Archiving hides it from new entries and keeps everything.
   */
  private async confirmDelete(a: Account): Promise<void> {
    const used = await this.accountService.useCount(a.id);
    if (used === 0) {
      await this.alertService.showDeleteConfirm(a.name, () => this.accountService.remove(a.id));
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

  // ---- income ------------------------------------------------------------------------------

  /** Where this income is paid into, so a matching deposit knows its account. */
  async chooseIncomeAccount(label: string): Promise<void> {
    const options = (this.picture?.accounts ?? []).filter((l) => l.account.currency === this.currency).map((l) => l.account);
    const current = this.incomeLinks.accountFor(label);
    const sheet = await this.sheets.create({
      header: this.t.instant('ACCOUNTS.INCOME_PICK_TITLE', { label }),
      buttons: [
        ...options.map((a) => ({ text: a.name, role: a.id === current ? 'selected' : undefined, handler: () => void this.linkIncome(label, a.id) })),
        { text: this.t.instant('ACCOUNTS.NONE'), handler: () => void this.linkIncome(label, null) },
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  private async linkIncome(label: string, accountId: string | null): Promise<void> {
    await this.incomeLinks.set(label, accountId);
    await this.compute();
  }

  // ---- the bank's own balance --------------------------------------------------------------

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

  nameOf(id: string): string {
    return this.picture?.accounts.find((l) => l.account.id === id)?.account.name ?? '';
  }

  currencyOf(id: string): string {
    return this.picture?.accounts.find((l) => l.account.id === id)?.account.currency ?? '';
  }

  /** Hides this particular quote; a newer bank message brings the question back. */
  dismissGap(g: BalanceGap): void {
    try {
      localStorage.setItem(this.gapKey(), JSON.stringify({ ...this.dismissedGaps(), [g.accountId]: g.at }));
    } catch {
      /* storage unavailable: the card just comes back */
    }
    void this.compute();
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
    await this.money.refresh();
  }

  /** The records are right and the starting point was off: move it by the difference. */
  async adjustOpening(g: BalanceGap): Promise<void> {
    const a = this.picture?.accounts.find((l) => l.account.id === g.accountId)?.account;
    if (!a) return;
    await this.accountService.save({ ...a, openingBalance: roundMoney(a.openingBalance + g.gap) });
  }

  trackId = (_: number, l: { account: Account }) => l.account.id;
  trackLabel = (_: number, i: IncomeRow) => i.label;
}
