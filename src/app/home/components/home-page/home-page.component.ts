import { animate, style, transition, trigger } from '@angular/animations';
import {
  ledgerDetailSheet,
  ledgerFormSheet,
} from 'src/app/shared/ui/sheet/sheet-options';
import { CurrencySheetComponent } from 'src/app/shared/components/prompt-sheets/currency-sheet.component';
import { createInjectors } from './create-injectors';
import {
  Injector,
  inject,
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { Observable, defer } from 'rxjs';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { toObservable } from '@angular/core/rxjs-interop';
import { AlertController, IonicModule } from '@ionic/angular';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { SUPPORTED_CURRENCIES, suggestCurrency } from 'src/app/shared/utils';
import { SyncStatusComponent } from 'src/app/shared/components/sync-status/sync-status.component';
import { TranslateModule } from '@ngx-translate/core';
import { categoryTitle } from '../../../shared/pipes/category-title.pipe';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  forkJoin,
  map,
  of,
  shareReplay,
  startWith,
  switchMap,
  takeUntil,
  tap,
} from 'rxjs';
import { ExpenseFormComponent } from '../expense-form/expense-form.component';
import { TransactionsComponent } from '../transactions/transactions.component';
import { ReactiveFormsModule } from '@angular/forms';
import { formatCurrency } from 'src/app/shared/utils';
import { MonthYear } from '../../models';
import {
  DateRange,
  DateRangeSelectorComponent,
} from 'src/app/shared/components/ui/date-range-selector/date-range-selector.component';
import { BaseComponent } from 'src/app/shared/base';
import { SkeletonBlockComponent } from 'src/app/shared/ui';
import { User } from 'src/app/modules/auth/models';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { DashboardFacade } from 'src/app/shared/facades';
import { Expense } from 'src/app/shared/models';
import { CaptureHomeCardComponent } from '../capture-home-card/capture-home-card.component';
import { RecurringHomeCardComponent } from '../recurring-home-card/recurring-home-card.component';
import { BalanceHeroComponent } from 'src/app/shared/ui/balance-hero/balance-hero.component';
import { MoneyService } from 'src/app/core/money/money.service';
import { MonthCardComponent } from '../month-card/month-card.component';
import { sameDaysEnd } from 'src/app/shared/facades/dashboard.facade';
import { MonthCompareComponent } from 'src/app/shared/components/charts/month-compare/month-compare.component';
import { CategoryBreakdownComponent } from 'src/app/shared/components/charts/category-breakdown/category-breakdown.component';
import { UnlinkedBarComponent } from '../unlinked-bar/unlinked-bar.component';
import { AmountComponent } from 'src/app/shared/ui/amount/amount.component';
import { QuickAddService } from 'src/app/shared/services/quick-add.service';
import type { QuickAddStart } from 'src/app/core/launch/launch-action';
import { MonthsScrollHeaderComponent } from 'src/app/shared/components/months-scroll-header/months-scroll-header.component';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { dayChanges } from 'src/app/shared/utils/day-changes';
import { localDateKey } from 'src/app/shared/utils/ledger-day.util';
import { amountsMasked, loadAmountsMasked, setAmountsMasked } from 'src/app/shared/utils/amounts-masked';

@Component({
  standalone: true,
  selector: 'app-home-page',
  templateUrl: './home-page.component.html',
  styleUrls: ['./home-page.component.scss'],
  imports: [
    CommonModule,
    RouterModule,
    IonicModule,

    ReactiveFormsModule,
    TranslateModule,
    TransactionsComponent,
    DateRangeSelectorComponent,
    SkeletonBlockComponent,
    BalanceHeroComponent,
    MonthCardComponent,
    MonthCompareComponent,
    CategoryBreakdownComponent,
    UnlinkedBarComponent,
    AmountComponent,
    MonthsScrollHeaderComponent,
    CaptureHomeCardComponent,
    RecurringHomeCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  animations: [
    trigger('tabAnimation', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(10px)' }),
        animate(
          '300ms ease-out',
          style({ opacity: 1, transform: 'translateY(0)' })
        ),
      ]),
    ]),
  ],
})
export class HomePageComponent
  extends BaseComponent
  implements OnInit, OnDestroy
{
  // Lazy-loaded chart component references
  barChartComponent: Observable<any> = defer(() =>
    import(
      'src/app/shared/components/charts/bar-chart/bar-chart.component'
    ).then((m) => m.BarChartComponent)
  );
  lineChartComponent: Observable<any> = defer(() =>
    import(
      'src/app/shared/components/charts/line-chart/line-chart.component'
    ).then((m) => m.LineChartComponent)
  );

  private _injector = inject(Injector);

  barChartInjector!: Injector;
  lineChartInjector!: Injector;

  latestVm: any;
  hasRenderedHomeContent = false;

  // Subscribe to vm$ for latest values (for injectors)
  // (Removed duplicate ngOnInit here)

  @ViewChild('transactionsComponent')
  transactionsComponent?: TransactionsComponent;
  selectedMonth: MonthYear = this.getCurrentMonthYear();
  // Keep simple fallbacks where needed
  percentageChange: number | null = null;
  selectedRange: DateRange = '1m';
  currency = '';

  // UI state
  activeTab: 'charts' | 'summary' = 'summary';
  isChartsScrolling = false;

  // Scroll position state
  isScrolledToStart = true;
  isScrolledToEnd = false;

  // Header configuration
  private headerConfig = {
    title: 'HOME.TITLE',
    icon: 'home-outline',
  };

  // Card interaction states
  cardStates: { [key: string]: boolean } = {
    balance: false,
    income: false,
    expenses: false,
    salary: false,
    quickActions: false,
    monthlySummary: false,
    recentTransactions: false,
  };

  // Privacy: hide amounts on the hero (remembered per device).
  get amountsMasked(): boolean {
    return amountsMasked();
  }
  readonly money = inject(MoneyService);
  private readonly quickAdd = inject(QuickAddService);
  private readonly alertController = inject(AlertController);
  private readonly profileData = inject(ProfileService);
  /** Asked at most once per app session; "Later" must not nag on every home visit. */
  private static currencyPromptShown = false;
  private unregisterQuickAdd?: () => void;

  constructor() {
    super();
  }

  get isSelectedMonthCurrent(): boolean {
    const now = new Date();
    return (
      this.selectedMonth.year === now.getFullYear() &&
      this.selectedMonth.month === now.getMonth() + 1
    );
  }

  get selectedMonthLabel(): string {
    return new Intl.DateTimeFormat(this.currentLang || 'en', {
      month: 'long',
      year: 'numeric',
      numberingSystem: 'latn',
    }).format(
      new Date(this.selectedMonth.year, this.selectedMonth.month - 1, 1)
    );
  }

  get daysLeft(): number | null {
    if (!this.isSelectedMonthCurrent) return null;
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate();
  }

  setAmountsMasked(masked: boolean): void {
    setAmountsMasked(masked);
  }

  // Reactive month selection for Summary tab (current month only)
  private readonly summaryMonthSelection$ = new BehaviorSubject<MonthYear>(
    this.selectedMonth
  );
  private readonly summaryRefresh$ = new BehaviorSubject<number>(0);
  summaryError: string | null = null;
  chartsError: string | null = null;

  // Reactive month selection for Charts tab (supports custom date ranges)
  private readonly chartsMonthSelection$ = new BehaviorSubject<MonthYear>({
    ...this.selectedMonth,
    ...this.getChartsDateRange(this.selectedMonth, this.selectedRange),
  });

  private readonly dashboard = inject(DashboardFacade);
  private readonly homeExpenseService = inject(ExpenseService);

  createInjectors = createInjectors;

  // Auth state for UI
  protected override readonly authService = inject(AuthService);

  private readonly dashboardProfile$ = this.authService.user$.pipe(
    switchMap((user) => {
      if (!user) {
        return of(null);
      }
      return this.dashboard.profile$.pipe(
        switchMap((profile) => {
          if (!this.authService.isLoggedIn) return of(null);
          if (profile) {
            return of(profile);
          }
          return this.dashboard.profile
            .fetchProfile()
            .pipe(catchError(() => of(null)));
        })
      );
    }),
    takeUntil(this.destroy$),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  // Totals for Summary tab (always current month)
  private readonly totalsByMonth$ = combineLatest([
    this.summaryMonthSelection$,
    this.dashboardProfile$,
    this.summaryRefresh$,
  ]).pipe(
    switchMap(([month, profile]) => {
      if (!profile) {
        return of({ income: 0, expenses: 0, balance: 0 });
      }

      // Summary tab always uses month/year (no custom ranges)
      const totals$ = this.dashboard.totalsForMonth(month.month, month.year);
      // incomes already recorded as deposits this month count as received, not as expected
      const received$ = this.dashboard
        .incomeTransactionsForRange(
          new Date(month.year, month.month - 1, 1),
          new Date(month.year, month.month, 1)
        )
        .pipe(
          map((r) => r.labels),
          catchError(() => of(new Set<string>()))
        );

      return forkJoin({ totals: totals$, received: received$ }).pipe(
        map(({ totals, received }) => {
          const base = totals ?? { income: 0, expenses: 0, balance: 0 };
          const result = this.dashboard.withProfileIncome(base, profile, received);
          return result;
        }),
        tap(() => (this.summaryError = null)),
        catchError(() => {
          this.summaryError = 'HOME.WIDGET_UNAVAILABLE';
          return of(null);
        })
      );
    }),
    catchError(() => {
      this.summaryError = 'HOME.WIDGET_UNAVAILABLE';
      return of(null);
    }),
    shareReplay(1)
  );

  private readonly expenseComparisonByMonth$ = combineLatest([
    this.summaryMonthSelection$,
    this.dashboardProfile$,
    this.summaryRefresh$,
  ]).pipe(
    switchMap(([month, profile]) => {
      if (!profile) return of({ status: 'unavailable' as const });
      return this.dashboard
        .expenseComparisonForMonth(month.month, month.year)
        .pipe(
          map((comparison) => ({ status: 'ready' as const, ...comparison })),
          catchError(() => of({ status: 'unavailable' as const }))
        );
    }),
    startWith({ status: 'loading' as const }),
    shareReplay(1)
  );

  // Totals for Charts tab (supports custom date ranges)
  private readonly totalsByCharts$ = combineLatest([
    this.chartsMonthSelection$,
    this.dashboardProfile$,
  ]).pipe(
    switchMap(([month, profile]) => {
      if (!profile) {
        return of({ income: 0, expenses: 0, balance: 0 });
      }

      // Use custom date range if provided, otherwise use month/year
      const startDate =
        month.startDate && month.endDate
          ? new Date(month.startDate)
          : new Date(month.year, month.month - 1, 1);
      const endDate =
        month.startDate && month.endDate
          ? new Date(month.endDate)
          : new Date(month.year, month.month, 1);

      return forkJoin({
        totals: this.dashboard.totalsForRange(startDate, endDate),
        income: this.dashboard.incomeTransactionsForRange(startDate, endDate),
      })
        .pipe(
          map(({ totals, income }) => {
            const base = {
              income: income.sum,
              expenses: Number(totals?.expenses ?? 0),
              balance: income.sum - Number(totals?.expenses ?? 0),
            };
            return this.dashboard.withProfileIncome(base, profile, income.labels);
          })
        )
        .pipe(
          tap(() => (this.chartsError = null)),
          catchError(() => {
            this.chartsError = 'HOME.WIDGET_UNAVAILABLE';
            return of(null);
          })
        );
    }),
    catchError(() => {
      this.chartsError = 'HOME.WIDGET_UNAVAILABLE';
      return of(null);
    }),
    shareReplay(1)
  );

  /** Profile photo for the header avatar; the initial is the fallback. */
  readonly avatarUrl$ = this.profileData.profile$.pipe(
    map((p) => p?.avatarUrl || null)
  );
  avatarFailed = false;

  openMenu(): void {
    void this.menuCtrl.open('main-menu');
  }

  private readonly expenseByCategoryByMonth$ = combineLatest([
    this.chartsMonthSelection$,
    this.dashboardProfile$,
  ]).pipe(
    switchMap(([m, profile]) => {
      if (!profile) {
        return of([]);
      }
      // Use custom date range if provided
      if (m.startDate && m.endDate) {
        return this.dashboard.expenseByCategoryForRange(
          new Date(m.startDate),
          new Date(m.endDate)
        );
      }
      return this.dashboard.expenseByCategoryForMonth(m.month, m.year);
    }),
    // Starter categories are stored in English; show them in the app language.
    map((rows) =>
      (rows as Array<{ name: string; value: number; color?: string }>).map((row) => ({
        ...row,
        name: categoryTitle(row.name, this.translateService),
      }))
    ),
    catchError(() => of([])),
    startWith([])
  );

  private readonly monthlyExpensesByMonth$ = combineLatest([
    this.chartsMonthSelection$,
    this.dashboardProfile$,
  ]).pipe(
    switchMap(([m, profile]) => {
      if (!profile) {
        return of([]);
      }
      // Use custom date range if provided
      if (m.startDate && m.endDate) {
        return this.dashboard.monthlyExpensesForRange(
          new Date(m.startDate),
          new Date(m.endDate)
        );
      }
      return this.dashboard.monthlyExpensesForMonth(m.month, m.year);
    }),
    catchError(() => of([])),
    startWith([])
  );
  /** The month before the one shown, for the one-month view: by day, and by category to the same day. */
  private readonly lastMonth$ = combineLatest([
    this.chartsMonthSelection$,
    this.dashboardProfile$,
  ]).pipe(
    switchMap(([m, profile]) => {
      if (!profile) return of(null);
      const start = new Date(m.year, m.month - 1, 1);
      const before = new Date(m.year, m.month - 2, 1);
      const until = sameDaysEnd(before, start);
      return forkJoin({
        daily: this.dashboard.monthlyExpensesForRange(before, start),
        categories: this.dashboard.expenseByCategoryForRange(before, until),
      }).pipe(
        map(({ daily, categories }) => ({
          daily: this.dailyValues(daily),
          categories: categories.map((c) => ({ ...c, name: categoryTitle(c.name, this.translateService) })),
          running: until < start,
        }))
      );
    }),
    catchError(() => of(null)),
    startWith(null)
  );

  dailyValues(rows: Array<{ value: number }> | null | undefined): number[] {
    return (rows ?? []).map((r) => r.value);
  }

  /** The name of the month shown, or of one `offset` months away. */
  monthName(offset: number): string {
    return new Intl.DateTimeFormat(this.currentLang || 'en', { month: 'long' }).format(
      new Date(this.selectedMonth.year, this.selectedMonth.month - 1 + offset, 1)
    );
  }

  // Derive income vs expenses for Charts tab from totalsByCharts$
  private readonly incomeVsExpenseByMonth$ = combineLatest([
    this.totalsByCharts$,
    this.translateService.onLangChange.pipe(
      startWith({ lang: this.translateService.currentLang })
    ),
  ]).pipe(
    map(([t, langEvent]) => {
      if (!t) return [];
      return [
        {
          name: 'HOME.INCOME',
          value: t.income,
        },
        {
          name: 'HOME.EXPENSES',
          value: t.expenses,
        },
      ];
    })
  );

  readonly vm$ = combineLatest({
    loading: toObservable(this.state.loading),
    profile: this.dashboardProfile$.pipe(startWith(null)),
    totals: this.totalsByMonth$,
    expenseComparison: this.expenseComparisonByMonth$,
    incomeVsExpense: this.incomeVsExpenseByMonth$,
    expenseByCategory: this.expenseByCategoryByMonth$,
    monthlyExpenses: this.monthlyExpensesByMonth$,
    lastMonth: this.lastMonth$,
  }).pipe(
    map((data) => {
      return {
        ...data,
        currency: data.profile?.currency || '',
        chartSummaries: this.buildChartSummaries(
          data,
          data.profile?.currency || ''
        ),
      };
    }),
    shareReplay(1)
  );

  // trackBy helpers
  trackByIndex(index: number): number {
    return index;
  }

  formatAmount(amount: number | null | undefined): string {
    return formatCurrency(amount ?? 0, this.currency);
  }

  private buildChartSummaries(data: any, currency: string) {
    // Isolate each amount as left-to-right so "US$ 2,888.50" does not get
    // reordered into "$US" inside an Arabic sentence.
    const format = (value: number) =>
      // Arabic formatting embeds a right-to-left mark; drop it so the whole
      // amount reads as one left-to-right run.
      `⁦${formatCurrency(value, currency, this.currentLang).replace(
        /[‎‏؜]/g,
        ''
      )}⁩`;
    const incomeExpense = (data.incomeVsExpense || []) as Array<{
      name: string;
      value: number;
    }>;
    const income =
      incomeExpense.find((item) => item.name === 'HOME.INCOME')?.value ?? 0;
    const expenses =
      incomeExpense.find((item) => item.name === 'HOME.EXPENSES')?.value ?? 0;
    const trendData = (data.monthlyExpenses || []) as Array<{
      name: string;
      value: number;
    }>;
    const highestPoint = trendData.reduce<{
      name: string;
      value: number;
    } | null>(
      (highest, item) =>
        highest === null || Number(item.value) > highest.value ? item : highest,
      null
    );
    const lowestPoint = trendData.reduce<{
      name: string;
      value: number;
    } | null>(
      (lowest, item) =>
        lowest === null || Number(item.value) < lowest.value ? item : lowest,
      null
    );
    const firstPoint = trendData[0];
    const lastPoint = trendData[trendData.length - 1];
    const trendDirection =
      trendData.length < 2 || !firstPoint || !lastPoint
        ? 'single'
        : lastPoint.value > firstPoint.value
        ? 'increase'
        : lastPoint.value < firstPoint.value
        ? 'decrease'
        : 'same';
    return {
      incomeExpense: incomeExpense.length
        ? { income: format(income), expenses: format(expenses) }
        : null,
      trend:
        highestPoint && lowestPoint
          ? {
              kind: trendDirection,
              highestName: highestPoint.name,
              highestValue: format(highestPoint.value),
              lowestName: lowestPoint.name,
              lowestValue: format(lowestPoint.value),
            }
          : null,
    };
  }

  // Switch between Charts and Summary tabs
  setActiveTab(tab: string | number | null | undefined) {
    // Normalize to a valid key; default to 'charts'
    const val = tab != null ? String(tab) : '';
    this.activeTab = val === 'summary' ? 'summary' : 'charts';
    // Active tab is now managed by the component state
    try {
      localStorage.setItem('home.activeTab', this.activeTab);
    } catch {}
    this.cdr.markForCheck();
  }

  get displayUsername(): string {
    return (
      this.user?.['username'] ||
      this.user?.['fullName'] ||
      this.translateService.instant('USER.DEFAULT_NAME')
    );
  }

  /**
   * Initializes the component with additional setup
   */
  /** An account with no currency (new, or created before currencies were required) is asked once. */
  private async promptForCurrency(profile: { currency?: string } | null): Promise<void> {
    if (!profile || profile.currency || HomePageComponent.currencyPromptShown) return;
    HomePageComponent.currencyPromptShown = true;
    const suggested = suggestCurrency();
    const modal = await this.modalCtrl.create({
      component: CurrencySheetComponent,
      componentProps: { suggested, locale: this.currentLang },
      backdropDismiss: false,
      ...ledgerDetailSheet(),
    });
    await modal.present();
    const { data, role } = await modal.onDidDismiss<string | null>();
    if (role === 'save' && data) {
      this.profileData.updateProfile({ currency: data }).subscribe((saved) => {
        if (saved) return;
        HomePageComponent.currencyPromptShown = false; // still no currency: ask again
        void this.toastService.presentErrorToast('top', this.translateService.instant('MOBILE.CURRENCY_NOT_SAVED'));
      });
    }
  }

  /** The saved session has been looked for (see AuthService.sessionRestored). */
  get sessionRestored(): boolean {
    return this.authService.sessionRestored();
  }

  override ngOnInit(): void {
    super.ngOnInit();
    this.vm$.pipe(takeUntil(this.destroy$)).subscribe((vm) => {
      this.latestVm = vm;
      if (vm.profile) {
        this.hasRenderedHomeContent = true;
        void this.promptForCurrency(vm.profile);
      }
      // vm.loading observes shared state; writing it back can replay stale
      // loading after logout/navigation clears the operation that owns it.
      this.createInjectors(vm);
      this.cdr.markForCheck();
    });
    loadAmountsMasked();
    this.destroy$.subscribe(() => this.unregisterQuickAdd?.());
    this.quickAdd.transactionSaved$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.refreshData());
    // Restore last selected tab
    try {
      const savedTab = localStorage.getItem('home.activeTab');
      if (savedTab === 'summary' || savedTab === 'charts') {
        this.activeTab = savedTab;
      }
    } catch {}
    this.setupRouteDataSubscription();
    dayChanges()
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.followCalendar();
        this.refreshData();
      });
    this.homeExpenseService.expenseReconciled$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.followCalendar();
        this.summaryRefresh$.next(this.summaryRefresh$.value + 1);
        this.chartsMonthSelection$.next({
          ...this.chartsMonthSelection$.value,
        });
        this.cdr.markForCheck();
      });
  }

  private hasEntered = false;
  /** The day this page was last brought up to. */
  private shownDay = localDateKey(new Date());

  /** The app stays open for days: a page on the current month moves on with the calendar. */
  private followCalendar(): void {
    const today = localDateKey(new Date());
    if (today === this.shownDay) return;
    const [year, month] = this.shownDay.split('-').map(Number);
    this.shownDay = today;
    if (this.selectedMonth.year === year && this.selectedMonth.month === month) {
      this.onMonthChange(this.getCurrentMonthYear());
    }
  }

  /**
   * Refresh data when returning to the page
   */
  ionViewWillEnter(): void {
    this.unregisterQuickAdd?.();
    this.unregisterQuickAdd = this.quickAdd.register((start) =>
      this.openExpenseModal(undefined, start)
    );
    if (this.hasEntered) {
      this.followCalendar();
      this.refreshData();
    }
    this.hasEntered = true;
  }

  ionViewWillLeave(): void {
    this.unregisterQuickAdd?.();
    this.unregisterQuickAdd = undefined;
  }

  /**
   * Handles month change from the month selector
   */
  onMonthChange(monthYear: MonthYear): void {
    this.selectedMonth = monthYear;
    // Notify Summary tab stream only
    this.summaryMonthSelection$.next(monthYear);
    this.chartsMonthSelection$.next({
      ...monthYear,
      ...this.getChartsDateRange(monthYear, this.selectedRange),
    });
  }

  /**
   * Handles scroll events from the months scroll header
   */
  onMonthScroll(event: { isAtStart: boolean; isAtEnd: boolean }): void {
    this.isScrolledToStart = event.isAtStart;
    this.isScrolledToEnd = event.isAtEnd;
    this.cdr.markForCheck();
  }

  /**
   * Handles date range change from the selector
   */
  onRangeChange(range: DateRange): void {
    // Save the selected range so it persists when switching tabs
    this.selectedRange = range;

    const rangeDates = this.getChartsDateRange(this.selectedMonth, range);
    this.chartsMonthSelection$.next({
      ...this.selectedMonth,
      ...rangeDates,
    });

    this.cdr.markForCheck();
  }

  /**
   * Handles user data changes
   */
  protected override onUserChanged(user: User | null): void {
    super.onUserChanged(user);
    this.setError(null);
    this.cdr.markForCheck();
  }

  /**
   * Gets current month and year
   */
  private getCurrentMonthYear(): MonthYear {
    const now = new Date();
    return {
      month: now.getMonth() + 1,
      year: now.getFullYear(),
    };
  }

  /**
   * Sets up subscription to route data changes
   */
  private setupRouteDataSubscription(): void {
    this.activatedRoute.data
      .pipe(
        takeUntil(this.destroy$),
        tap((data: any) => {
          this.headerConfig = { ...this.headerConfig, ...data };
        }),
        catchError((error: any) => {
          this.handleError('COMMON.ERRORS.LOAD_DATA', error, true);
          return of(null);
        })
      )
      .subscribe();
  }

  // Card interaction methods
  onCardHover(cardName: string, isHovering: boolean) {
    this.cardStates[cardName] = isHovering;
    this.cdr.markForCheck();
  }

  onCardClick(cardName: string) {
    // Add specific click behavior for each card if needed

    // Trigger a subtle animation
    this.cardStates[cardName] = true;
    setTimeout(() => (this.cardStates[cardName] = false), 150);
  }

  // Retry handler from template: re-emit current month to refresh streams
  retry(): void {
    this.retrySummary();
    this.retryCharts();
  }

  retrySummary(): void {
    this.summaryError = null;
    this.summaryMonthSelection$.next({ ...this.selectedMonth });
    this.cdr.markForCheck();
  }
  retryCharts(): void {
    this.chartsError = null;
    this.chartsMonthSelection$.next({
      ...this.chartsMonthSelection$.getValue(),
    });
    this.cdr.markForCheck();
  }

  private isOpeningModal = false;

  // FAB: open expense form modal
  async openExpenseModal(expense?: Expense, start?: QuickAddStart): Promise<void> {
    if (this.isOpeningModal) return;
    this.isOpeningModal = true;
    try {
      const modal = await this.modalCtrl.create({
        component: ExpenseFormComponent,
        ...ledgerFormSheet(),
        componentProps: { expense, start, onClose: () => modal.dismiss() },
      });

      await modal.present();

      const result = await modal.onDidDismiss();
      if (result.role === 'confirm' || result.role === 'delete') {
        this.refreshData();
      }
    } catch (err) {
      this.handleError('COMMON.ERRORS.DEFAULT', err, true);
    } finally {
      this.isOpeningModal = false;
    }
  }

  // Refresh data method
  private refreshData(): void {
    // Explicitly invalidate the current-month totals without changing the
    // selected month or relying on same-value stream emissions.
    this.summaryRefresh$.next(this.summaryRefresh$.value + 1);
    // Also refresh charts with current selection
    const currentCharts = this.chartsMonthSelection$.getValue();
    this.chartsMonthSelection$.next({ ...currentCharts });

    // Also refresh transactions component if available
    if (this.transactionsComponent) {
      this.transactionsComponent.refreshTransactions();
    }

    this.cdr.markForCheck();
  }

  onHomeContentScroll(): void {
    if (this.activeTab === 'charts') {
      this.isChartsScrolling = true;
    }
  }

  onHomeContentScrollEnd(): void {
    this.isChartsScrolling = false;
  }

  private getChartsDateRange(
    anchor: MonthYear,
    range: DateRange
  ): { startDate: string; endDate: string } {
    const endDate = new Date(anchor.year, anchor.month, 0, 23, 59, 59, 999);
    const monthCount =
      range === '1m' ? 1 : range === '6m' ? 6 : range === '1y' ? 12 : 0;
    const startDate =
      monthCount > 0
        ? new Date(anchor.year, anchor.month - monthCount, 1, 0, 0, 0, 0)
        : new Date(0);
    return {
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
    };
  }

  refreshSummaryTotals(): void {
    this.summaryRefresh$.next(this.summaryRefresh$.value + 1);
    this.cdr.markForCheck();
  }

  onTransactionsDataChanged(): void {
    this.refreshSummaryTotals();
    const currentCharts = this.chartsMonthSelection$.getValue();
    this.chartsMonthSelection$.next({ ...currentCharts });
  }

  // Toggle language between Arabic and English
  toggleLanguage(): void {
    const newLang = this.currentLang === 'ar' ? 'en' : 'ar';
    this.translationService?.setLanguage(newLang);
    this.cdr.markForCheck();
  }
}
