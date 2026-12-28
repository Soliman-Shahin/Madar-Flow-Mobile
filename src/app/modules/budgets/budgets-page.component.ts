import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription, merge } from 'rxjs';
import { BudgetService } from 'src/app/core/budgets/budget.service';
import { BudgetLevel, budgetLevel, monthSpentByCategory, totalOf } from 'src/app/core/budgets/budget-status';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { DatabaseService } from 'src/app/core/services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { categoryTitle } from 'src/app/shared/pipes/category-title.pipe';
import { LedgerRowComponent } from 'src/app/shared/ui/ledger-row/ledger-row.component';
import { ledgerDetailSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { BudgetLimitSheetComponent } from './budget-limit-sheet.component';
import { moneyDecimals } from 'src/app/shared/utils/currencies';
import { OrbitLinesComponent } from 'src/app/shared/ui/orbit-lines/orbit-lines.component';
import { AmountComponent } from 'src/app/shared/ui/amount/amount.component';

interface Row {
  /** The category id, or null for the monthly total. */
  id: string | null;
  title: string;
  icon: string;
  color: string | null;
  spent: number;
  limit: number | null;
  ratio: number;
  level: BudgetLevel;
}

/** A monthly limit for everything and for each spending category, and how much of it is used. */
@Component({
  selector: 'app-budgets-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, LedgerRowComponent, OrbitLinesComponent, AmountComponent],
  templateUrl: './budgets-page.component.html',
  styleUrls: ['./budgets-page.component.scss'],
})
export class BudgetsPageComponent implements OnInit, OnDestroy {
  private readonly db = inject(DatabaseService);
  private readonly token = inject(TokenService);
  private readonly budgets = inject(BudgetService);
  private readonly expenses = inject(ExpenseService);
  private readonly profile = inject(ProfileService);
  private readonly modals = inject(ModalController);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;

  rows: Row[] = [];
  /** What needs a look comes first; a category with no limit comes last. */
  get groups(): Array<{ label: string; rows: Row[]; cards: boolean; share: boolean }> {
    return [
      { label: 'BUDGET.ATTENTION', rows: this.rows.filter((r) => r.limit && r.level !== 'ok'), cards: true, share: false },
      { label: 'BUDGET.FINE', rows: this.rows.filter((r) => r.limit && r.level === 'ok'), cards: false, share: true },
      { label: 'BUDGET.WITHOUT', rows: this.rows.filter((r) => !r.limit), cards: false, share: false },
    ].filter((g) => g.rows.length);
  }
  readonly abs = Math.abs;

  get month(): string {
    return new Intl.DateTimeFormat(this.t.currentLang || 'en', { month: 'long' }).format(new Date());
  }

  /** Days still to come in this month, today not counted. */
  get daysLeft(): number {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate();
  }

  share(r: Row): number {
    return Math.round(r.ratio * 100);
  }

  total: Row = this.row(null, '', 'wallet-outline', null, 0, null);
  loaded = false;
  currency = '';

  ngOnInit(): void {
    this.currency = this.profile.getProfile()?.currency ?? '';
    // the add button is on this page too: what was just spent counts at once
    this.sub = merge(this.budgets.limits$, this.expenses.expenseReconciled$).subscribe(() => void this.refresh());
    void this.budgets.load().then(() => this.budgets.sync());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  num(n: number): string {
    return new Intl.NumberFormat(this.t.currentLang || undefined, { maximumFractionDigits: moneyDecimals(this.currency) }).format(n);
  }

  pct(r: Row): number {
    return Math.min(100, Math.round(r.ratio * 100));
  }

  /** The line under a name: how much of the limit is used, or that there is none. */
  describe(r: Row): string {
    if (!r.limit) return this.t.instant('BUDGET.NO_LIMIT');
    const limit = this.num(r.limit);
    return r.spent > r.limit
      ? this.t.instant('BUDGET.OVER_BY', { limit, over: this.num(r.spent - r.limit) })
      : this.t.instant('BUDGET.USED', { limit, left: this.num(r.limit - r.spent) });
  }

  private row(id: string | null, title: string, icon: string, color: string | null, spent: number, limit: number | null): Row {
    return { id, title, icon, color, spent, limit, ratio: limit ? spent / limit : 0, level: limit ? budgetLevel(spent, limit) : 'ok' };
  }

  private async refresh(): Promise<void> {
    const owner = String(this.token.getUserId() ?? '');
    const [cats, exps] = await Promise.all([
      this.db.categories.where('ownerUserId').equals(owner).toArray(),
      this.db.expenses.where('ownerUserId').equals(owner).toArray(),
    ]);
    const spent = monthSpentByCategory(exps as any[], cats as any[]);
    const { overall, byCategory } = this.budgets.limits;
    const seen = new Set<string>();
    this.total = this.row(null, this.t.instant('BUDGET.TOTAL'), 'wallet-outline', null, totalOf(spent), overall);
    this.rows = (cats as any[])
      .filter((c) => !c._isDeleted && c.type !== 'income' && c._id && !seen.has(String(c._id)) && seen.add(String(c._id)))
      .map((c) => {
        const id = String(c._id);
        return this.row(id, categoryTitle(String(c.title ?? ''), this.t), c.icon || 'pricetag-outline', c.color || null, spent[id] ?? 0, byCategory[id] ?? null);
      })
      .sort((a, b) => Number(!!b.limit) - Number(!!a.limit) || b.spent - a.spent);
    this.loaded = true;
    this.cdr.markForCheck();
  }

  async edit(r: Row): Promise<void> {
    const modal = await this.modals.create({
      component: BudgetLimitSheetComponent,
      componentProps: { heading: r.title, icon: r.icon, currency: this.currency, amount: r.limit },
      backdropDismiss: true,
      ...ledgerDetailSheet(),
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<{ amount: number | null }>();
    if (role === 'save' && data) await this.budgets.set(r.id, data.amount);
  }
}
