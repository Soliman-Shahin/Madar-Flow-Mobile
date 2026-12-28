import { RouterLink } from '@angular/router';
import { CategoryTitlePipe } from 'src/app/shared/pipes/category-title.pipe';
import {
  Component,
  ChangeDetectionStrategy,
  inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import {
  ActionSheetController,
  IonSearchbar,
  ItemReorderEventDetail,
  RefresherCustomEvent,
  IonicModule,
} from '@ionic/angular';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  finalize,
  map,
  of,
  merge,
  switchMap,
  takeUntil,
  tap,
} from 'rxjs';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { BaseListComponent } from 'src/app/shared/base';
import { Category, CategoryParams } from '../../models';
import { SkeletonBlockComponent } from '../../../../shared/ui/skeleton-block/skeleton-block.component';
import { AsyncPipe } from '@angular/common';
import { PlanService } from '../../../../core/services/plan.service';
import { PlanLimitBannerComponent } from '../../../../shared/components/plan-limit-banner/plan-limit-banner.component';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { countKey } from 'src/app/shared/utils/count-key.util';
import { AmountComponent } from '../../../../shared/ui/amount/amount.component';
import { OrbitLinesComponent } from '../../../../shared/ui/orbit-lines/orbit-lines.component';
import { monthSpentByCategory, totalOf } from 'src/app/core/budgets/budget-status';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { SearchLabelDirective } from '../../../../shared/directives/search-label.directive';

@Component({
  selector: 'app-categories',
  templateUrl: './categories.component.html',
  styleUrls: ['./categories.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [
    SearchLabelDirective,
    IonicModule,
    SkeletonBlockComponent,
    AsyncPipe,
    TranslateModule,
    PlanLimitBannerComponent,
    CategoryTitlePipe,
    RouterLink,
    AmountComponent,
    OrbitLinesComponent,
  ],
})
export class CategoriesComponent
  extends BaseListComponent<Category>
  implements OnInit
{
  readonly countKey = countKey;
  private actionSheetController = inject(ActionSheetController);
  private translate = inject(TranslateService);
  private planService = inject(PlanService);
  private categoryExpenseService = inject(ExpenseService);

  private readonly loading = new BehaviorSubject<boolean>(false);
  private readonly errorMessage = new BehaviorSubject<string>('');
  private readonly usageRefresh = new BehaviorSubject<void>(undefined);
  readonly usage$ = new BehaviorSubject<{ counts: Record<string, number>; expenses: any[] }>({ counts: {}, expenses: [] });
  private readonly profile = inject(ProfileService);

  readonly vm$ = combineLatest({
    response: this.response$,
    isLoading: this.loading.asObservable(),
    errorMessage: this.errorMessage.asObservable(),
    usage: this.usage$,
  }).pipe(map((vm) => ({ ...vm, month: this.monthSummary(vm.response?.data ?? [], vm.usage.expenses) })));

  get currency(): string {
    return this.profile.getProfile()?.currency ?? '';
  }

  get monthName(): string {
    return new Intl.DateTimeFormat(this.translate.currentLang || 'en', { month: 'long' }).format(new Date());
  }

  /** This month's spending split by category; null over a search or the income tab, where it would not be the month. */
  monthSummary(categories: Category[], expenses: any[]) {
    if (this.searchQuery || this.activeType === 'income') return null;
    const spent = monthSpentByCategory(expenses, categories as any[]);
    const total = totalOf(spent);
    if (total <= 0) return null;
    // from what was spent, not from the list: a deleted category is part of the total too
    const parts = Object.entries(spent)
      .map(([id, value]) => ({ id, value, color: categories.find((c) => String(c._id) === id)?.color || null }))
      .filter((p) => p.value > 0)
      .sort((a, b) => b.value - a.value);
    return { total, spent, parts, share: (id: string | undefined) => Math.round(((spent[String(id)] ?? 0) / total) * 100) };
  }

  sortOptions = {
    sortBy: 'order',
  };

  readonly #defaultParams: CategoryParams = {
    skip: 0,
    // the whole list at once: the row order can only be saved for a list that is all here
    limit: 1000,
    sort: this.sortOptions?.sortBy as string,
  };

  readonly #paramsSub = new BehaviorSubject<CategoryParams>({
    ...this.#defaultParams,
  });

  get activatedParams() {
    return this.#paramsSub.getValue();
  }

  selectedCategory: Category | null = null;
  searchQuery = '';
  activeType: 'all' | 'income' | 'outcome' = 'all';

  @ViewChild('categorySearch') categorySearch?: IonSearchbar;

  // Plan Limits State
  canAddCategory = true;
  categoriesLimitInfo = { used: 0, limit: 0 as number | null, percentage: 0 };

  constructor() {
    super();
  }

  override ngOnInit() {
    this.setupSubscription();
    this.setupUsageCounts();
    this.checkPlanLimits();
  }

  private hasEntered = false;

  ionViewWillEnter() {
    this.checkPlanLimits();
    if (this.hasEntered) {
      // Force a refresh by re-emitting the current params
      const currentParams = this.#paramsSub.getValue();
      this.#paramsSub.next({ ...currentParams });
      this.usageRefresh.next();
    }
    this.hasEntered = true;
  }

  private setupUsageCounts(): void {
    merge(this.usageRefresh, this.categoryExpenseService.expenseReconciled$)
      .pipe(
        takeUntil(this.destroy$),
        switchMap(() =>
          this.categoryExpenseService
            .getCategoryUsage()
            .pipe(catchError(() => of({ counts: {} as Record<string, number>, expenses: [] })))
        )
      )
      .subscribe((usage) => {
        this.usage$.next(usage);
        this.cdr.markForCheck();
      });
  }

  usageCount(categoryId: string | undefined): number {
    return this.usage$.value.counts[String(categoryId ?? '')] || 0;
  }

  usageLabelKey(count: number): string {
    return countKey('CATEGORIES', count, 'USAGE');
  }

  private checkPlanLimits() {
    this.planService.currentPlan$
      .pipe(takeUntil(this.destroy$))
      .subscribe((planData) => {
        if (planData) {
          this.canAddCategory = this.planService.canAddCategory();
          this.categoriesLimitInfo = planData.usage.categories;
          this.cdr.markForCheck();
        }
      });
  }

  private setupSubscription() {
    this.#paramsSub
      .pipe(
        takeUntil(this.destroy$),
        tap(() => {
          this.loading.next(true);
          this.errorMessage.next('');
        }),
        switchMap((params) =>
          this.categoryService.getCategories(params, true).pipe(
            // forceRefresh = true
            finalize(() => this.loading.next(false)),
            catchError((err) => {
              this.errorMessage.next('COMMON.ERRORS.LOAD_DATA');
              return of(null);
            })
          )
        )
      )
      .subscribe((res: any) => {
        if (res) {
          this._responseSub.next(res);
        }
      });
  }

  doRefresh(ev: RefresherCustomEvent) {
    this.#paramsSub.next({ ...this.#paramsSub.getValue() });
    setTimeout(() => ev.target.complete(), 600);
  }

  navigateToAdd() {
    if (!this.canAddCategory) {
      this.router.navigate(['/subscription'], {
        queryParams: {
          reason: 'limit_reached',
          limitType: 'SUBSCRIPTION.CATEGORIES_LIMIT',
        },
      });
      return;
    }
    this.router.navigate(['/categories/create']);
  }

  /** Reordering is an explicit mode so rows show one affordance at a time. */
  reorderMode = false;

  toggleReorder(): void {
    this.reorderMode = !this.reorderMode;
    this.cdr.markForCheck();
  }

  handleReorder(ev: CustomEvent<ItemReorderEventDetail>) {
    const currentResponse = this._responseSub.getValue();
    if (currentResponse) {
      const movedItem = currentResponse.data.splice(ev.detail.from, 1)[0];
      currentResponse.data.splice(ev.detail.to, 0, movedItem);
      const reorderedCategories = currentResponse.data.map(
        (category, index) => ({
          categoryId: category._id as string,
          order: index,
        })
      );
      this._responseSub.next({ ...currentResponse });
      this.categoryService.updateOrder(reorderedCategories).subscribe({
        error: () => {
          this.toastService.presentErrorToast(
            'bottom',
            this.translateService.instant('COMMON.ERRORS.DEFAULT')
          );
          this.#paramsSub.next({ ...this.#paramsSub.getValue() });
        },
      });
    }
    ev.detail.complete();
  }

  async presentActionSheet(category: Category) {
    this.selectedCategory = category;
    const selectedId = category._id as string;
    const actionSheet = await this.actionSheetController.create({
      header: this.translateService.instant('MOBILE_UI.CATEGORY_ACTIONS'),
      buttons: [
        {
          text: this.translateService.instant('CATEGORY.EDIT'),
          icon: 'create-outline',
          handler: () => this.router.navigate(['/categories/edit', selectedId]),
        },
        {
          text: this.translateService.instant('COMMON.DELETE'),
          icon: 'trash-outline',
          role: 'destructive',
          handler: () => {
            setTimeout(() => void this.presentDeleteConfirm(selectedId));
          },
        },
        {
          text: this.translateService.instant('COMMON.CANCEL'),
          role: 'cancel',
        },
      ],
    });

    await actionSheet.present();
  }

  async presentDeleteConfirm(id: string) {
    const categoryName = this.selectedCategory?.title || '';
    await this.alertService.showDeleteConfirm(categoryName, async () => {
      this.deleteCategory(id);
    });
  }

  deleteCategory(id: string) {
    if (this.loading.getValue()) return;
    this.loading.next(true);
    this.errorMessage.next('');
    this.categoryService
      .deleteCategory(id)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => this.loading.next(false)),
        catchError((err) => {
          this.errorMessage.next('COMMON.ERRORS.DEFAULT');
          return of(null);
        })
      )
      .subscribe((result) => {
        if (result !== null) {
          const currentResponse = this._responseSub.getValue();
          if (currentResponse) {
            const filteredData = currentResponse.data.filter(
              (c) => c._id !== id
            );
            const newTotal = currentResponse.total - 1;
            this._responseSub.next({
              ...currentResponse,
              data: filteredData,
              total: newTotal,
            });
            this.toastService.presentSuccessToast(
              'bottom',
              this.translateService.instant('CATEGORY.SUCCESSFULLY_DELETED')
            );
          }
        }
      });
  }

  filter(event: any) {
    const query = String(event.target.value ?? '')
      .trim()
      .toLowerCase();
    this.searchQuery = query;
    this.reorderMode = false;
    const currentParams = this.#paramsSub.getValue();
    this.#paramsSub.next({
      ...currentParams,
      skip: 0,
      q: query,
    });
  }

  filterByType(event: any) {
    const type = event.detail.value;
    this.activeType = type;
    this.reorderMode = false;
    const currentParams = this.#paramsSub.getValue();
    this.#paramsSub.next({
      ...currentParams,
      skip: 0,
      type: type === 'all' ? undefined : type,
    });
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || this.activeType !== 'all';
  }

  clearFilters(): void {
    if (!this.hasActiveFilters()) return;
    if (this.categorySearch) {
      this.categorySearch.value = '';
      void this.categorySearch.getInputElement().then((input) => {
        input.value = '';
      });
    }
    this.searchQuery = '';
    this.activeType = 'all';
    this.#paramsSub.next({ ...this.#defaultParams });
  }
}
