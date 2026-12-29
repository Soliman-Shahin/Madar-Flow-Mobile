import { CategoryTitlePipe, categoryTitle } from 'src/app/shared/pipes/category-title.pipe';
import {
  ledgerDetailSheet,
  ledgerFormSheet,
} from '../../../../shared/ui/sheet/sheet-options';
import {
  expenseSyncAttention,
  expenseSyncLabel,
} from 'src/app/shared/utils/expense-presentation';
import { ExpenseDetailComponent } from 'src/app/home/components/expense-detail/expense-detail.component';
import {
  Component,
  ChangeDetectionStrategy,
  OnInit,
  signal,
  computed,
  effect,
  inject,
  DestroyRef,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  merge,
  Subject,
  debounceTime,
  finalize,
  takeUntil,
} from 'rxjs';
import { Router } from '@angular/router';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { Expense } from 'src/app/shared/models/expense.model';
import { Category } from 'src/app/shared/models/category.model';
import { BaseComponent } from 'src/app/shared/base/base.component';
import { ModalController, IonicModule } from '@ionic/angular';
import { ExpenseFormComponent } from 'src/app/home/components/expense-form/expense-form.component';
import { ComponentStateService } from 'src/app/shared/services/component-state.service';
import { FormsModule } from '@angular/forms';
import { SkeletonBlockComponent } from '../../../../shared/ui/skeleton-block/skeleton-block.component';
import { LowerCasePipe, DecimalPipe, DatePipe } from '@angular/common';
import { LedgerRowComponent } from '../../../../shared/ui/ledger-row/ledger-row.component';
import { LedgerDayHeaderComponent } from '../../../../shared/ui/ledger-day-header/ledger-day-header.component';
import { QuickAddService } from '../../../../shared/services/quick-add.service';
import type { QuickAddStart } from 'src/app/core/launch/launch-action';
import {
  groupByLedgerDay,
  ledgerDayLabel,
} from '../../../../shared/utils/ledger-day.util';
import { TranslateModule } from '@ngx-translate/core';
import { AccountService } from '../../../../core/accounts/account.service';
import { Account } from '../../../../core/accounts/account.types';
import { PlanService } from '../../../../core/services/plan.service';
import { PlanLimitBannerComponent } from '../../../../shared/components/plan-limit-banner/plan-limit-banner.component';

interface TransactionItem {
  _id: string;
  original: Expense;
  title: string;
  amount: number;
  date: Date;
  categoryName: string;
  accountName: string;
  categoryIcon: string;
  categoryColor: string;
  type: 'income' | 'outcome';
  isIncome: boolean;
  formattedDate: string;
}

interface TransactionGroup {
  key: string;
  label: string;
  /** Signed net for the day: income positive, expenses negative. */
  net: number;
  /** What left that day. */
  spent: number;
  items: TransactionItem[];
}
import { AmountComponent } from '../../../../shared/ui/amount/amount.component';
import { roundMoney } from 'src/app/core/accounts/account-balance';
import { dayChanges } from 'src/app/shared/utils/day-changes';
import { SearchLabelDirective } from '../../../../shared/directives/search-label.directive';

@Component({
  selector: 'app-transactions-list',
  templateUrl: './transactions-list.component.html',
  styleUrls: ['./transactions-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ComponentStateService],
  standalone: true,
  imports: [
    SearchLabelDirective,
    IonicModule,
    FormsModule,
    SkeletonBlockComponent,
    LedgerRowComponent,
    LedgerDayHeaderComponent,
    AmountComponent,
    DecimalPipe,
    DatePipe,
    TranslateModule,
    PlanLimitBannerComponent,
    CategoryTitlePipe,
  ],
})
export class TransactionsListComponent extends BaseComponent implements OnInit {
  readonly syncLabel = expenseSyncLabel;
  readonly syncAttention = expenseSyncAttention;
  // Signals for state management
  rawTransactions = signal<Expense[]>([]);
  /** Show only one account's transactions; '' = all. Filtered on the device. */
  selectedAccount = signal<string>('');
  private readonly accountService = inject(AccountService);
  readonly accountList = toSignal(this.accountService.accounts$, {
    initialValue: [] as Account[],
  });
  transactions = computed(() => {
    const acc = this.selectedAccount();
    const raw = this.rawTransactions().filter(
      (e) => !acc || (e as any).accountId === acc
    );
    const items = raw.map((e) => this.mapToViewModel(e));
    return items.sort((a, b) => b.date.getTime() - a.date.getTime());
  });
  private readonly languageVersion = signal(0);
  transactionGroups = computed<TransactionGroup[]>(() => {
    this.languageVersion();
    return groupByLedgerDay(
      this.transactions(),
      (item) => item.date,
      (item) => (item.isIncome ? 1 : -1) * (Number(item.amount) || 0),
      (date) => this.getDateGroupLabel(date)
    ).map((g) => ({ ...g, spent: roundMoney(g.items.reduce((n, i) => n + (i.isIncome ? 0 : i.amount), 0)) }));
  });
  /** Income, spending and what is left of the period listed. Not shown over a search or a type or
   *  category filter: those figures would look like the month's and not be. */
  readonly summary = computed(() => {
    const items = this.transactions();
    if (!items.length || this.searchTerm() || this.selectedType() || this.selectedCategories().length) return null;
    const total = (income: boolean) => roundMoney(items.reduce((n, i) => n + (i.isIncome === income ? i.amount : 0), 0));
    const income = total(true);
    const spent = total(false);
    return { income, spent, net: roundMoney(income - spent), share: income > 0 ? Math.min(100, (spent / income) * 100) : null };
  });
  categories = signal<Category[]>([]);
  userCurrency = signal<string>('');
  hasLoadedTransactions = false;
  contentLoading = signal(false);
  private loadSequence = 0;

  // Filters signals
  searchTerm = signal<string>('');
  selectedCategories = signal<string[]>([]);
  selectedType = signal<string>('');
  startDate = signal<string | null>(null);
  endDate = signal<string | null>(null);

  // UI state signals
  showSearch = signal<boolean>(false);
  showFilters = signal<boolean>(false);
  showDatePicker = signal<boolean>(false);
  showCategoryPopover = signal<boolean>(false);

  tempStartDate: string | null = null;
  tempEndDate: string | null = null;
  categoryPopoverEvent: any = null;

  private searchSubject = new Subject<string>();
  private isOpeningModal = false;
  private isProcessingAction = false;

  currentCalendarDate: Date = new Date();
  calendarWeeks: Date[][] = [];
  weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  constructor(
    private readonly profileService: ProfileService,
    private readonly modalController: ModalController
  ) {
    super();
    this.searchSubject
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe((term) => {
        this.searchTerm.set(term);
        this.loadTransactions();
      });
    this.quickAdd.transactionSaved$
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.loadTransactions());
    inject(DestroyRef).onDestroy(() => this.unregisterQuickAdd?.());
    merge(this.expenseService.expenseReconciled$, dayChanges())
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.loadTransactions();
        this.cdr.markForCheck();
      });
  }

  override ngOnInit() {
    super.ngOnInit();
    this.loadUserCurrency();

    // accounts load on their own page; the list needs them for names and the filter too
    void this.accountService.load();
    this.loadCategories();
    this.loadTransactions();
    this.checkPlanLimits();
  }

  protected override onLanguageChanged(): void {
    this.languageVersion.update((version) => version + 1);
    this.cdr.markForCheck();
  }

  private getDateGroupLabel(date: Date): string {
    return ledgerDayLabel(date, this.currentLang || 'en', {
      today: this.translateService.instant('TRANSACTIONS.DATE_GROUP_TODAY'),
      yesterday: this.translateService.instant(
        'TRANSACTIONS.DATE_GROUP_YESTERDAY'
      ),
    });
  }

  private hasEntered = false;
  private readonly quickAdd = inject(QuickAddService);
  private unregisterQuickAdd?: () => void;

  ionViewWillLeave() {
    this.unregisterQuickAdd?.();
    this.unregisterQuickAdd = undefined;
  }

  ionViewWillEnter() {
    // "Account statement" on My money arrives filtered, with the filter open so it is seen
    const account = new URLSearchParams(this.router?.url?.split('?')[1] ?? '').get('account');
    if (account) {
      this.selectedAccount.set(account);
      this.showFilters.set(true);
      // used once: coming back to this tab must not bring back a filter the person cleared
      void this.router.navigateByUrl(this.router.url.split('?')[0], { replaceUrl: true });
    }
    this.unregisterQuickAdd?.();
    this.unregisterQuickAdd = this.quickAdd.register((start) =>
      this.openAddTransactionModal(start)
    );
    this.checkPlanLimits();
    if (this.hasEntered) {
      this.loadTransactions();
    }
    this.hasEntered = true;
  }

  // Plan Limits State
  canAddTransaction = true;
  transactionsLimitInfo = { used: 0, limit: 0 as number | null, percentage: 0 };
  private planService = inject(PlanService);

  private checkPlanLimits() {
    this.planService.currentPlan$
      .pipe(takeUntil(this.destroy$))
      .subscribe((planData) => {
        if (planData) {
          this.canAddTransaction = this.planService.canAddTransaction();
          this.transactionsLimitInfo = planData.usage.transactionsThisMonth;
          this.cdr.markForCheck();
        }
      });
  }

  async openAddTransactionModal(start?: QuickAddStart) {
    if (!this.canAddTransaction) {
      this.router.navigate(['/subscription'], {
        queryParams: {
          reason: 'limit_reached',
          limitType: 'SUBSCRIPTION.TRANSACTIONS_LIMIT',
        },
      });
      return;
    }
    if (this.isOpeningModal) return;
    this.isOpeningModal = true;
    try {
      const modal = await this.modalController.create({
        component: ExpenseFormComponent,
        ...ledgerFormSheet(),
        componentProps: { start },
      });
      await modal.present();
      const { role } = await modal.onDidDismiss();
      if (role === 'confirm' || role === 'delete') {
        this.loadTransactions();
      }
    } finally {
      this.isOpeningModal = false;
    }
  }

  loadUserCurrency() {
    const profile = this.profileService.getProfile();
    this.userCurrency.set(profile?.currency || '');
  }

  loadCategories() {
    this.categoryService
      .getCategories({ skip: 0, limit: 100, sort: 'createdAt' })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (response: any) => {
          const arr = Array.isArray(response)
            ? response
            : (response as any)?.data?.data || (response as any)?.data || [];
          this.categories.set(arr);
        },
        error: () => undefined,
      });
  }

  loadTransactions() {
    const requestSequence = ++this.loadSequence;
    this.contentLoading.set(true);
    this.setError(null);

    const params: any = {};
    if (this.searchTerm()) params.search = this.searchTerm();

    const selectedCats = this.selectedCategories();
    if (selectedCats.length === 1) {
      params.category = selectedCats[0];
    } else if (selectedCats.length > 1) {
      params.categories = selectedCats.join(',');
    }

    if (this.selectedType()) params.type = this.selectedType();

    if (this.searchesAllTime()) params.limit = 200; // shortcut: the newest 200 matches, load more on scroll if people miss older ones
    else if (this.startDate()) params.startDate = this.startDate();
    else {
      const now = new Date();
      params.startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        1
      ).toISOString();
    }

    if (this.endDate()) params.endDate = this.endDate();
    else if (!this.searchesAllTime()) {
      const now = new Date();
      params.endDate = new Date(
        now.getFullYear(),
        now.getMonth() + 1,
        0,
        23,
        59,
        59,
        999
      ).toISOString();
    }

    this.expenseService
      .getExpenses(params, true)
      .pipe(
        finalize(() => {
          if (requestSequence === this.loadSequence) {
            this.contentLoading.set(false);
            this.cdr.markForCheck();
          }
        }),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: (response: any) => {
          try {
            let rawExpenses: Expense[] = [];
            if (response?.data && Array.isArray(response.data)) {
              rawExpenses = response.data;
            } else {
              rawExpenses = Array.isArray(response)
                ? response
                : (response as any)?.data?.data ||
                  (response as any)?.data ||
                  [];
            }
            if (requestSequence === this.loadSequence) {
              this.rawTransactions.set(rawExpenses);
              this.hasLoadedTransactions = true;
            }
          } catch {
            this.setError('Failed to process data');
          }
        },
        error: (err: any) => {
          if (requestSequence === this.loadSequence) {
            this.setError('Failed to load transactions');
            this.hasLoadedTransactions = true;
          }
        },
      });
  }

  private mapToViewModel(e: Expense): TransactionItem {
    const dateVal = e.date || e.createdAt || new Date();
    let dateObj = new Date(dateVal);
    if (isNaN(dateObj.getTime())) dateObj = new Date();

    let cat = e.category;

    // Extract ID if it's an object (can happen during offline sync or API variations)
    const catId =
      typeof cat === 'object' && cat
        ? (cat as any)._id || (cat as any).id
        : cat;

    // Try to find it in our loaded categories list using the ID
    if (typeof catId === 'string') {
      const foundCat = this.categories().find((c) => c._id === catId);
      if (foundCat) {
        cat = foundCat;
      }
    }

    const isPopulated = cat && typeof cat !== 'string';
    const categoryName = isPopulated ? categoryTitle((cat as Category).title, this.translateService) : '—';
    const categoryColor = isPopulated
      ? (cat as Category).color || '#ccc'
      : '#ccc';

    let categoryIcon = 'pricetag-outline';
    let type: 'income' | 'outcome' = 'outcome';

    if (isPopulated) {
      const c = cat as Category;
      type = c.type;
      if (c.icon) categoryIcon = c.icon;
      else {
        if (c.type === 'income') categoryIcon = 'arrow-down-circle-outline';
        else if (c.type === 'outcome') categoryIcon = 'arrow-up-circle-outline';
      }
    }

    const amount = Number(e.amount) || 0;
    const title =
      e.description ||
      (isPopulated
        ? (cat as Category).title
        : this.translateService.instant('TRANSACTIONS.UNTITLED'));

    return {
      _id: e._id,
      original: e,
      title,
      amount,
      date: dateObj,
      formattedDate: dateObj.toISOString(),
      categoryName,
      accountName:
        this.accountList().find((a) => a.id === (e as any).accountId)?.name ??
        '',
      categoryIcon,
      categoryColor,
      type,
      isIncome: type === 'income',
    };
  }

  onSearchChange(event: any) {
    this.searchSubject.next(String(event.target.value ?? '').trim());
  }

  onFilterChange(event?: any) {
    if (event?.target) {
      this.selectedType.set(event.target.value || '');
    }
    this.loadTransactions();
  }

  openCategoryPopover(event: Event) {
    this.categoryPopoverEvent = event;
    this.showCategoryPopover.set(true);
  }

  closeCategoryPopover() {
    this.showCategoryPopover.set(false);
    this.categoryPopoverEvent = null;
  }

  toggleCategory(catId: string) {
    const current = this.selectedCategories();
    if (catId === '') {
      this.selectedCategories.set([]);
    } else {
      const idx = current.indexOf(catId);
      if (idx === -1) {
        this.selectedCategories.set([...current, catId]);
      } else {
        this.selectedCategories.set(current.filter((id) => id !== catId));
      }
    }
    this.loadTransactions();
  }

  isCategorySelected(catId: string): boolean {
    const current = this.selectedCategories();
    if (catId === '') return current.length === 0;
    return current.includes(catId);
  }

  getSelectedCategoryText(): string {
    const current = this.selectedCategories();
    if (current.length === 0)
      return this.translateService.instant('TRANSACTIONS.ALL_CATEGORIES');
    if (current.length === 1) {
      const cat = this.categories().find((c) => c._id === current[0]);
      return (
        cat?.title || this.translateService.instant('TRANSACTIONS.CATEGORY')
      );
    }
    return `${current.length} ${this.translateService.instant(
      'COMMON.SELECTED'
    )}`;
  }

  getSelectedCategoryIcon(): string {
    const current = this.selectedCategories();
    if (current.length === 1) {
      const cat = this.categories().find((c) => c._id === current[0]);
      return cat?.icon || 'pricetag-outline';
    }
    return 'pricetag-outline';
  }

  getSelectedCategoryColor(): string | null {
    const current = this.selectedCategories();
    if (current.length === 1) {
      const cat = this.categories().find((c) => c._id === current[0]);
      return cat?.color || null;
    }
    return null;
  }

  toggleFilters() {
    this.showFilters.set(!this.showFilters());
  }

  toggleSearch() {
    this.showSearch.set(!this.showSearch());
    if (!this.showSearch()) {
      this.searchTerm.set('');
      this.loadTransactions();
    }
  }

  generateCalendar(baseDate: Date) {
    const year = baseDate.getFullYear();
    const month = baseDate.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    const startDate = new Date(firstDayOfMonth);
    startDate.setDate(startDate.getDate() - startDate.getDay());

    const endDate = new Date(lastDayOfMonth);
    if (endDate.getDay() !== 6) {
      endDate.setDate(endDate.getDate() + (6 - endDate.getDay()));
    }

    const weeks: Date[][] = [];
    let currentWeek: Date[] = [];
    let currentDate = new Date(startDate);

    while (currentDate <= endDate) {
      currentWeek.push(new Date(currentDate));
      if (currentWeek.length === 7) {
        weeks.push(currentWeek);
        currentWeek = [];
      }
      currentDate.setDate(currentDate.getDate() + 1);
    }
    this.calendarWeeks = weeks;
  }

  prevMonth() {
    this.currentCalendarDate = new Date(
      this.currentCalendarDate.getFullYear(),
      this.currentCalendarDate.getMonth() - 1,
      1
    );
    this.generateCalendar(this.currentCalendarDate);
  }

  nextMonth() {
    this.currentCalendarDate = new Date(
      this.currentCalendarDate.getFullYear(),
      this.currentCalendarDate.getMonth() + 1,
      1
    );
    this.generateCalendar(this.currentCalendarDate);
  }

  selectDate(date: Date) {
    if (this.tempStartDate && this.tempEndDate) {
      this.tempStartDate = date.toISOString();
      this.tempEndDate = null;
      return;
    }
    if (this.tempStartDate && !this.tempEndDate) {
      const start = new Date(this.tempStartDate);
      if (date < start) {
        this.tempStartDate = date.toISOString();
      } else {
        const end = new Date(date);
        end.setHours(23, 59, 59, 999);
        this.tempEndDate = end.toISOString();
      }
      return;
    }
    this.tempStartDate = date.toISOString();
  }

  isDateSelectedStart(date: Date): boolean {
    if (!this.tempStartDate) return false;
    const start = new Date(this.tempStartDate);
    return (
      date.getFullYear() === start.getFullYear() &&
      date.getMonth() === start.getMonth() &&
      date.getDate() === start.getDate()
    );
  }

  isDateSelectedEnd(date: Date): boolean {
    if (!this.tempEndDate) return false;
    const end = new Date(this.tempEndDate);
    return (
      date.getFullYear() === end.getFullYear() &&
      date.getMonth() === end.getMonth() &&
      date.getDate() === end.getDate()
    );
  }

  isDateInRange(date: Date): boolean {
    if (!this.tempStartDate || !this.tempEndDate) return false;
    const start = new Date(this.tempStartDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(this.tempEndDate);
    end.setHours(23, 59, 59, 999);
    return date > start && date < end;
  }

  isToday(date: Date): boolean {
    const today = new Date();
    return (
      date.getFullYear() === today.getFullYear() &&
      date.getMonth() === today.getMonth() &&
      date.getDate() === today.getDate()
    );
  }

  isCurrentMonthDay(date: Date): boolean {
    return date.getMonth() === this.currentCalendarDate.getMonth();
  }

  openDatePicker() {
    this.tempStartDate = this.startDate();
    this.tempEndDate = this.endDate();

    if (this.tempStartDate) {
      this.currentCalendarDate = new Date(this.tempStartDate);
    } else {
      this.currentCalendarDate = new Date();
    }
    this.generateCalendar(this.currentCalendarDate);
    this.showDatePicker.set(true);
  }

  closeDatePicker() {
    this.showDatePicker.set(false);
  }

  applyDateFilter() {
    this.startDate.set(this.tempStartDate);
    this.endDate.set(this.tempEndDate);
    this.showDatePicker.set(false);
    this.loadTransactions();
  }

  clearDateFilter() {
    this.startDate.set(null);
    this.endDate.set(null);
    this.tempStartDate = null;
    this.tempEndDate = null;
    this.showDatePicker.set(false);
    this.loadTransactions();
  }

  clearAllFilters() {
    this.searchTerm.set('');
    this.selectedCategories.set([]);
    this.selectedType.set('');
    this.selectedAccount.set('');
    this.startDate.set(null);
    this.endDate.set(null);
    this.loadTransactions();
  }

  hasActiveFilters(): boolean {
    return (
      !!this.searchTerm() ||
      this.selectedCategories().length > 0 ||
      !!this.selectedType() ||
      !!this.selectedAccount() ||
      !!this.startDate() ||
      !!this.endDate()
    );
  }

  /** A search is not limited to the month shown, unless dates were picked. */
  private searchesAllTime(): boolean {
    return !!this.searchTerm() && !this.startDate() && !this.endDate();
  }

  summaryTitle(): string {
    if (this.startDate() || this.endDate()) return this.getDateRangeText();
    return new Intl.DateTimeFormat(this.currentLang || 'en', { month: 'long', year: 'numeric', numberingSystem: 'latn' }).format(new Date());
  }

  getDateRangeText(): string {
    if (this.searchesAllTime())
      return this.translateService.instant('TRANSACTIONS.ALL_TIME');
    const sDate = this.startDate();
    const eDate = this.endDate();
    if (sDate && eDate) {
      return `${new Date(
        sDate
      ).toLocaleDateString(this.translateService.currentLang)} ${this.translateService.instant(
        'TRANSACTIONS.TO'
      )} ${new Date(eDate).toLocaleDateString(this.translateService.currentLang)}`;
    } else if (sDate) {
      return `${this.translateService.instant('TRANSACTIONS.FROM')} ${new Date(
        sDate
      ).toLocaleDateString(this.translateService.currentLang)}`;
    } else if (eDate) {
      return `${this.translateService.instant('TRANSACTIONS.UNTIL')} ${new Date(
        eDate
      ).toLocaleDateString(this.translateService.currentLang)}`;
    }
    return this.translateService.instant('TRANSACTIONS.CURRENT_MONTH');
  }

  addTransaction() {
    this.router.navigate(['/categories/create']);
  }

  onRefresh(event: any) {
    this.loadTransactions();
    setTimeout(() => event.target.complete(), 1000);
  }

  trackById(_: number, item: TransactionItem) {
    return item._id;
  }

  async onTransactionClick(item: TransactionItem) {
    if (this.isOpeningModal) return;
    this.isOpeningModal = true;
    let role: string | undefined;
    try {
      const modal = await this.modalController.create({
        component: ExpenseDetailComponent,
        ...ledgerDetailSheet(),
        componentProps: {
          expense: item.original,
          categoryName: item.categoryName,
          currency: this.userCurrency(),
          locale: this.currentLang,
        },
      });
      await modal.present();
      role = (await modal.onDidDismiss()).role;
    } finally {
      this.isOpeningModal = false;
    }
    if (role === 'edit') await this.onEdit(item.original);
    if (role === 'duplicate') await this.onDuplicate(item.original);
    if (role === 'delete') await this.onDelete(item.original);
  }

  async onEdit(item: Expense) {
    if (this.isOpeningModal) return;
    this.isOpeningModal = true;
    try {
      const modal = await this.modalController.create({
        component: ExpenseFormComponent,
        ...ledgerFormSheet(),
        componentProps: { expense: item },
      });
      await modal.present();
      const { role } = await modal.onDidDismiss();
      if (role === 'confirm' || role === 'delete') {
        this.loadTransactions();
      }
    } finally {
      this.isOpeningModal = false;
    }
  }

  /** A new record filled from this one, dated today. */
  async onDuplicate(item: Expense) {
    if (this.isOpeningModal) return;
    this.isOpeningModal = true;
    try {
      const modal = await this.modalController.create({
        component: ExpenseFormComponent,
        ...ledgerFormSheet(),
        componentProps: { copyOf: item },
      });
      await modal.present();
      if ((await modal.onDidDismiss()).role === 'confirm') {
        this.loadTransactions();
      }
    } finally {
      this.isOpeningModal = false;
    }
  }

  async onDelete(item: Expense) {
    if (this.isProcessingAction) return;
    this.isProcessingAction = true;
    try {
      const transactionName = item.description || 'Transaction';
      await this.alertService.showDeleteConfirm(transactionName, async () => {
        this.expenseService.deleteExpense(item._id, (item as any)._clientId).subscribe({
          next: async () => {
            await this.toastService.presentSuccessToast(
              'bottom',
              this.translateService.instant('EXPENSE.DELETE_SUCCESS_TOAST')
            );
            this.loadTransactions();
          },
          error: async () => {
            await this.toastService.presentErrorToast(
              'bottom',
              this.translateService.instant('EXPENSE.DELETE_ERROR_TOAST')
            );
          },
        });
      });
    } finally {
      this.isProcessingAction = false;
    }
  }
}
