import { CategoryTitlePipe, categoryTitle } from 'src/app/shared/pipes/category-title.pipe';
import { expenseSyncLabel } from 'src/app/shared/utils/expense-presentation';
import {
  AfterViewInit,
  Component,
  Input,
  OnInit,
  OnDestroy,
  ElementRef,
  ViewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import {
  FormGroup,
  AbstractControl,
  ValidationErrors,
  ValidatorFn,
  Validators,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import { Observable, combineLatest, BehaviorSubject } from 'rxjs';
import {
  map,
  debounceTime,
  distinctUntilChanged,
  finalize,
  takeUntil,
} from 'rxjs/operators';

import { BaseComponent } from 'src/app/shared/base/base.component';
import { Expense, Category } from 'src/app/shared/models';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { trapFocus, releaseFocus } from 'src/app/shared/utils/focus-trap';
import { IonicModule } from '@ionic/angular';
import { AccountService } from 'src/app/core/accounts/account.service';
import { MoneyService } from 'src/app/core/money/money.service';
import { roundMoney } from 'src/app/core/accounts/account-balance';
import { VaultService } from 'src/app/core/vault/vault.service';
import { convert } from 'src/app/core/vault/vault-valuation';
import { localDateKey } from 'src/app/shared/utils/ledger-day.util';
import { moneyDecimals } from 'src/app/shared/utils/currencies';
import { AsyncPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { ExpenseDraftService } from 'src/app/core/services/expense-draft.service';
import { isPlanLimitError } from 'src/app/core/services/plan-limit-guard.service';
import { ReceiptScanComponent } from 'src/app/shared/components/receipt-scan/receipt-scan.component';
import { ScanResult } from 'src/app/core/receipts/receipt-scan.service';
import type { QuickAddStart } from 'src/app/core/launch/launch-action';
import { VoiceEntryService } from 'src/app/core/voice/voice-entry.service';
import { bestVoiceEntry } from 'src/app/core/voice/voice-parse';
import { suggestCategory as suggestSpokenCategory } from 'src/app/core/voice/voice-category';
import { VoiceSheetComponent } from 'src/app/shared/components/voice-sheet/voice-sheet.component';
import { ledgerDetailSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { rememberMerchantName } from 'src/app/core/receipts/receipt-corrections';
import { ReceiptStoreService } from 'src/app/core/receipts/receipt-store.service';
import { ReceiptUpgradeService } from 'src/app/core/receipts/receipt-upgrade.service';
import { inject } from '@angular/core';
import {
  readMerchantMemory,
  rememberMerchantCategory,
  suggestCategory,
} from 'src/app/core/receipts/receipt-category';
import { OrbitLinesComponent } from 'src/app/shared/ui/orbit-lines/orbit-lines.component';

@Component({
  selector: 'app-expense-form',
  templateUrl: './expense-form.component.html',
  styleUrls: ['./expense-form.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [
    OrbitLinesComponent,
    IonicModule,
    FormsModule,
    ReactiveFormsModule,
    AsyncPipe,
    DatePipe,
    NgTemplateOutlet,
    TranslateModule,
    CategoryTitlePipe,
    ReceiptScanComponent,
  ],
})
export class ExpenseFormComponent
  extends BaseComponent
  implements OnInit, AfterViewInit, OnDestroy
{
  readonly syncLabel = expenseSyncLabel;
  private readonly receiptStore = inject(ReceiptStoreService);
  readonly accountService = inject(AccountService);
  private readonly money = inject(MoneyService);
  private readonly vault = inject(VaultService);
  private readonly receiptUpgrade = inject(ReceiptUpgradeService);
  /** The receipt this transaction was filled from (picture kept after saving). */
  receiptScan: ScanResult | null = null;
  /** Fields the reader was not sure about, shown with a "check this" note. */
  checkAmount = false;
  checkDate = false;
  checkDescription = false;
  /** True while the selected category was suggested by a scan, not chosen. */
  categoryFromScan = false;
  @ViewChild(ReceiptScanComponent) scanner?: ReceiptScanComponent;

  /** Width of the amount field in characters, so the currency sits right after the figure. */
  get amountWidthCh(): number {
    const v = this.expenseForm?.get('amount')?.value;
    const len = v === null || v === undefined || v === '' ? 4 : String(v).length + 0.5;
    return Math.min(12, Math.max(4, len));
  }

  /** The first thing still missing before a new transaction can be created. */
  get submitHint(): string {
    if (this.isEditMode || !this.expenseForm) return '';
    const f = this.expenseForm;
    if (f.get('amount')?.invalid) return 'EXPENSE.HINT_AMOUNT';
    if (f.get('category')?.invalid || !f.get('category')?.value) {
      return 'EXPENSE.HINT_CATEGORY';
    }
    return '';
  }
  @Input() expense?: Expense;
  /** A record to start a new one from: everything but its date. */
  @Input() copyOf?: Expense;
  /** Starting values for a new transaction (e.g. a payment detected from a bank message). */
  @Input() prefill?: { amount: number; /** Of the amount, when it may not be the person's own. */ currency?: string; /** What the bank seems to have taken for it, in the person's currency. */ taken?: number | null; description?: string; date: string; accountId?: string | null; type: 'income' | 'outcome'; source: NonNullable<Expense['source']>; captureRef: string; category?: string };
  /** How the home-screen widget asked for the form: as an income, or straight to a receipt photo. */
  @Input() start?: QuickAddStart;
  @Input() onClose: () => void = () => {};

  @ViewChild('formContainer', { read: ElementRef })
  formContainerRef!: ElementRef<HTMLElement>;

  expenseForm!: FormGroup;
  isEditMode = false;
  maxDate = this.calendarDay(new Date());
  userCurrency = '';
  /** A captured payment in another currency: shown as it was, and converted for the record. */
  foreign: { amount: number; currency: string } | null = null;
  /** Undefined while the rate is on its way, null when there is none and the person types the amount. */
  foreignRate: number | null | undefined;
  /** The past day the rate is of, when it is not today's. */
  private foreignRateDay?: string;
  /** The amount is what the bank took, not a conversion. */
  private foreignTaken = false;

  allCategories: Category[] = [];
  filteredCategories: Category[] = [];
  favoriteCategories: Category[] = [];
  recentCategories: Category[] = [];
  remainingCategories: Category[] = [];
  showCategoryPopover = false;
  private typeSubject$ = new BehaviorSubject<'income' | 'outcome'>('outcome');
  private categoriesLoaded = false;
  private categoriesResolved = false;
  private initialized = false;
  private initialFormValue: Record<string, unknown> | null = null;
  isDeleteSubmitting = false;
  hasDraft = false;
  /** Set once the transaction is saved, so a pending debounced draft write cannot resurrect it. */
  private saved = false;
  private readonly ownerId = this.tokenService.getUserId();
  private readonly shortcutStoragePrefix =
    'madarflow.transaction-category-shortcuts.v1.';
  private readonly recentCategoryCap = 5;
  private recentCategoryIds: string[] = [];
  private favoriteCategoryIds: string[] = [];

  vm$ = combineLatest([toObservable(this.state.loading)]).pipe(
    map(([isLoading]) => ({ isLoading }))
  );

  constructor(
    private profileService: ProfileService,
    private draftService: ExpenseDraftService
  ) {
    super();
  }

  override ngOnInit() {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    super.ngOnInit();
    void this.accountService.load();
    this.isEditMode = !!this.expense;
    this.userCurrency = this.profileService.getProfile()?.currency || '';
    this.loadCategoryShortcuts();
    const paidIn = this.prefill?.currency?.toUpperCase();
    if (!this.isEditMode && paidIn && this.userCurrency && paidIn !== this.userCurrency.toUpperCase()) {
      this.foreign = { amount: this.prefill!.amount, currency: paidIn };
    }
    this.initForm();
    if (this.foreign) void this.convertForeign(this.foreign);
    if (this.usesDraft) this.restoreDraft();
    // the widget's income button: start as an income (a draft that was an expense does not win over a tap)
    if (this.start === 'income' && !this.isEditMode && !this.prefill && this.typeSubject$.value !== 'income') {
      this.changeType('income');
    }
    this.watchDraft();
    if (!this.categoriesLoaded) {
      this.loadCategories();
    }
  }

  /** Fills in the amount in the person's own currency, unless they already typed what the bank took. */
  private async convertForeign(paid: { amount: number; currency: string }): Promise<void> {
    const own = this.userCurrency.toUpperCase();
    // the bank converts at the rate of the payment, not of the day it is added here
    const prices = await this.vault.pricesOn(this.localCalendarIso(new Date(this.prefill!.date)).slice(0, 10));
    this.foreignRateDay = prices?.ratesDate;
    this.foreignRate = prices ? convert(1, paid.currency, own, prices.usdPer) : null;
    const amount = this.expenseForm.get('amount');
    if (this.foreignRate !== null && amount?.pristine) {
      const market = paid.amount * this.foreignRate;
      const taken = this.prefill!.taken ?? 0;
      // the market rate plus a bank's fee; anything else has another payment in it, or is in another currency
      this.foreignTaken = taken >= market * 0.97 && taken <= market * 1.15;
      amount.setValue(roundMoney(this.foreignTaken ? taken : market, moneyDecimals(own)));
    }
    this.cdr.markForCheck();
  }

  /** The line under the amount of a payment in another currency. */
  get foreignKey(): string {
    if (this.foreignRate === undefined) return 'EXPENSE.FOREIGN_WAIT';
    if (this.foreignRate === null) return 'EXPENSE.FOREIGN_TYPE';
    if (this.foreignTaken) return 'EXPENSE.FOREIGN_TAKEN';
    return this.foreignRateDay ? 'EXPENSE.FOREIGN_CONVERTED_ON' : 'EXPENSE.FOREIGN_CONVERTED';
  }

  get foreignText(): Record<string, string | number> {
    return { amount: this.foreign!.amount, currency: this.foreign!.currency, own: this.userCurrency, rate: Math.round((this.foreignRate ?? 0) * 10000) / 10000, day: this.foreignRateDay ?? '' };
  }

  /** Only a transaction the person types: a captured payment has its own amount, and must not take or replace the draft. */
  private get usesDraft(): boolean {
    return !this.isEditMode && !this.prefill && !this.copyOf;
  }

  private restoreDraft(): void {
    const draft = this.draftService.get(this.ownerId);
    if (!draft) return;
    this.expenseForm.patchValue(draft, { emitEvent: false });
    this.typeSubject$.next(draft.type);
    this.hasDraft = true;
    this.cdr.markForCheck();
  }

  private watchDraft(): void {
    if (!this.usesDraft) return;
    this.expenseForm.valueChanges
      .pipe(
        debounceTime(250),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        takeUntil(this.destroy$)
      )
      .subscribe((value) => {
        if (this.saved) return;
        const meaningful =
          !!String(value.amount ?? '').trim() ||
          !!String(value.category ?? '').trim() ||
          !!String(value.description ?? '').trim();
        if (!meaningful) {
          this.draftService.clear(this.ownerId);
          this.hasDraft = false;
          return;
        }
        this.draftService.save(this.ownerId, {
          type: value.type === 'income' ? 'income' : 'outcome',
          amount:
            value.amount === '' || value.amount == null
              ? null
              : Number(value.amount),
          category: value.category || null,
          description: String(value.description || ''),
          date: new Date(value.date).toISOString(),
        });
        this.hasDraft = true;
      });
  }

  override ngOnDestroy() {
    super.ngOnDestroy();
  }

  ngAfterViewInit() {
    // the widget's receipt button goes straight to the camera or gallery choice (the tap on it stays the person's)
    if (this.start === 'scan' && !this.expense && !this.prefill) {
      setTimeout(() => void this.scanner?.openPicker(), 450);
    }
    setTimeout(() => {
      if (this.formContainerRef?.nativeElement) {
        trapFocus(
          this.formContainerRef.nativeElement.closest(
            'ion-modal, .main-modal, .modal-wrapper'
          ) || this.formContainerRef.nativeElement
        );
      }
    }, 400);
  }

  private initForm(): void {
    const from = this.expense ?? this.copyOf;
    const categoryObj =
      from?.category && typeof from.category !== 'string'
        ? from.category
        : null;
    const type = categoryObj?.type || this.prefill?.type || 'outcome';
    const categoryId =
      categoryObj?._id ||
      (typeof from?.category === 'string'
        ? from.category
        : this.prefill?.category ?? null);

    this.expenseForm = this.fb.group({
      type: [type],
      amount: [
        from?.amount ?? (this.foreign ? null : this.prefill?.amount),
        [Validators.required, this.amountValidator()],
      ],
      category: [categoryId, Validators.required],
      // a new record starts on the account the person used last; editing or a captured payment keeps its own
      accountId: [
        from
          ? from.accountId ?? null
          : this.prefill
          ? this.prefill.accountId ?? null
          : this.money.defaultAccountId(),
      ],
      description: [
        from?.description ?? this.prefill?.description,
        Validators.maxLength(500),
      ],
      date: [
        this.expense?.date || this.prefill?.date || new Date().toISOString(),
        Validators.required,
      ],
    });

    this.initialFormValue = this.expenseForm.getRawValue();

    // Initialize typeSubject with the initial type
    this.typeSubject$.next(type);

    // Subscribe to type changes to update filtered categories
    this.typeSubject$.pipe(takeUntil(this.destroy$)).subscribe((t) => {
      this.filteredCategories = this.allCategories.filter(
        (c) => c.type === t || (!c.type && t === 'outcome')
      );
      this.refreshCategoryShortcuts();

      // Reset category if current selection doesn't match new type
      const currentCategoryId = this.expenseForm.get('category')?.value;
      if (currentCategoryId) {
        const currentCategory = this.allCategories.find(
          (c) => c._id === currentCategoryId
        );
        if (currentCategory && currentCategory.type !== t) {
          this.expenseForm.get('category')?.setValue('');
        }
      }
      this.cdr.markForCheck();
    });
  }

  private loadCategories(): void {
    if (this.categoriesLoaded) {
      return;
    }
    this.categoriesLoaded = true;

    this.categoryService
      .getCategories({ skip: 0, limit: 200, sort: 'order' })
      .pipe(
        map((res) => res.data || []),
        takeUntil(this.destroy$)
      )
      .subscribe((categories) => {
        this.allCategories = categories;
        this.categoriesResolved = true;
        if (!this.isEditMode) {
          const category = this.expenseForm.get('category');
          if (
            category?.value &&
            !categories.some((c) => c._id === category.value)
          ) {
            category.setValue('', { emitEvent: false });
          }
        }
        this.validateSelectedCategory();
        this.typeSubject$.next(this.typeSubject$.value); // Trigger filtering again now that we have data
        this.cdr.markForCheck();
      });
  }

  async onDelete(): Promise<void> {
    if (this.isDeleteSubmitting || this.state.loading()) return;
    this.isDeleteSubmitting = true;
    const confirmed = await this.alertService.showDeleteConfirm(
      this.expense?.description || '',
      async () => this.deleteExpense()
    );
    if (!confirmed) {
      this.isDeleteSubmitting = false;
    }
  }

  private deleteExpense(): void {
    this.setLoading(true);
    this.expenseService
      .deleteExpense(this.expense!._id, (this.expense as any)?._clientId)
      .pipe(
        finalize(() => {
          this.setLoading(false);
          this.isDeleteSubmitting = false;
        })
      )
      .subscribe({
        next: () => {
          this.toastService.presentSuccessToast(
            'bottom',
            this.translateService.instant('EXPENSE.DELETE_SUCCESS')
          );
          this.modalCtrl?.dismiss(null, 'delete');
        },
        error: (error) =>
          this.handleError(
            this.translateService.instant('EXPENSE.DELETE_ERROR'),
            error,
            true
          ),
      });
  }

  private isSubmitting = false;

  onSubmit(event?: Event): void {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }

    this.expenseForm
      .get('description')
      ?.setValue(
        String(this.expenseForm.get('description')?.value ?? '').trim(),
        { emitEvent: false }
      );
    this.validateSelectedCategory();
    this.expenseForm.updateValueAndValidity();
    // Do not submit an ID before the authoritative owner-scoped category
    // snapshot has arrived; a required-looking stale ID is not sufficient.
    if (!this.categoriesResolved) return;
    if (
      this.expenseForm.invalid ||
      this.isSubmitting ||
      (this.isEditMode && !this.hasFormChanges())
    ) {
      return;
    }
    this.isSubmitting = true;
    this.setLoading(true);
    const formValue = this.expenseForm.value;

    // Remove 'type' from payload - backend determines type from category
    const { type, ...payloadData } = formValue;

    const amount = this.normalizeAmount(payloadData.amount);
    const payload: Partial<Expense> = {
      ...payloadData,
      amount,
      // the server needs a description; left empty, the category names the record
      description: String(payloadData.description ?? '').trim() || this.getSelectedCategoryText(),
      date: this.dateToSave(new Date(payloadData.date)),
      ...(this.prefill && !this.isEditMode ? { source: this.prefill.source, captureRef: this.prefill.captureRef } : {}),
    };

    const action$ = this.isEditMode
      ? this.expenseService.updateExpense(this.expense!._id, payload)
      : this.expenseService.createExpense(payload);

    action$
      .pipe(
        finalize(() => {
          this.setLoading(false);
          this.isSubmitting = false;
        }),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: (response) => {
          this.saved = true;
          void this.keepReceipt(response as Expense).catch(() => undefined);
          if (this.usesDraft) this.draftService.clear(this.ownerId);
          this.recordRecentCategory(String(payloadData.category));
          const message = this.isEditMode
            ? this.translateService.instant('EXPENSE.UPDATE_SUCCESS')
            : this.translateService.instant('EXPENSE.CREATE_SUCCESS');
          this.toastService.presentSuccessToast('bottom', message);
          this.modalCtrl?.dismiss(response, 'confirm');
        },
        error: (error) => {
          if (isPlanLimitError(error)) {
            // Refused before saving: nothing was stored, the form stays open.
            this.toastService.presentWarningToast(
              'bottom',
              this.translateService.instant('PLAN_LIMIT.TRANSACTIONS_REACHED')
            );
            return;
          }
          const message = this.isEditMode
            ? this.translateService.instant('EXPENSE.UPDATE_ERROR')
            : this.translateService.instant('EXPENSE.CREATE_ERROR');
          this.handleError(message, error, true);
        },
      });
  }

  /** Fills the form from a scanned receipt; the person reviews and saves. */
  /** The receipt total converted to the account currency (or put back as read). */
  onConvertedAmount(amount: number): void {
    this.expenseForm.patchValue({ amount });
    this.expenseForm.markAsDirty();
    this.cdr.markForCheck();
  }

  onReceiptScanned(result: ScanResult): void {
    this.receiptScan = result;
    const e = result.extraction;
    // A new scan replaces what an earlier scan or draft left in these fields,
    // so a number from a previous receipt is never kept by mistake.
    this.expenseForm.patchValue({
      amount: e.total ?? null,
      description: e.merchant ?? '',
    });
    if (e.date) {
      const [y, m, d] = e.date.split('-').map(Number);
      const noon = new Date(y, m - 1, d, 12, 0, 0);
      this.expenseForm.patchValue({ date: noon.toISOString() });
    }
    // A reading made on the device can be one digit off without any sign of
    // it, so the amount is always flagged for a look; an online reading only
    // when it was unsure.
    // Suggest a category from this person's own habit and the kind of shop.
    const suggestion = suggestCategory(
      e,
      this.allCategories,
      this.ownerId ? readMerchantMemory(this.ownerId) : {}
    );
    if (suggestion) {
      this.expenseForm.patchValue({ category: suggestion.id });
      this.categoryFromScan = true;
    } else if (this.categoryFromScan) {
      // an earlier scan's suggestion must not stay for a different receipt
      this.expenseForm.patchValue({ category: '' });
      this.categoryFromScan = false;
    }
    this.checkAmount =
      e.total === undefined ||
      e.confidence.total === 'low' ||
      e.source === 'offline';
    this.checkDate = !e.date;
    this.checkDescription = !e.merchant;
    this.expenseForm.markAsDirty();
    this.cdr.markForCheck();
  }

  onReceiptCleared(): void {
    this.receiptScan = null;
    this.checkAmount = this.checkDate = this.checkDescription = false;
    this.cdr.markForCheck();
  }

  private async keepReceipt(saved: Expense): Promise<void> {
    const scan = this.receiptScan;
    if (!scan || !this.ownerId) return;
    // next time this shop is scanned, the same category is suggested
    rememberMerchantCategory(
      this.ownerId,
      scan.extraction.merchant,
      String(this.expenseForm.get('category')?.value ?? '')
    );
    // a shop name the reader got wrong and the person typed over is learned
    rememberMerchantName(
      this.ownerId,
      scan.extraction.merchant,
      String(this.expenseForm.get('description')?.value ?? '')
    );
    const id = (saved as any)?._clientId || saved?._id;
    if (!id) return;
    await this.receiptStore.save({
      id: String(id),
      ownerUserId: this.ownerId,
      thumb: scan.thumb,
      image: scan.image,
      merchant: scan.extraction.merchant,
      total: scan.extraction.total,
      currency: scan.extraction.currency,
      items: scan.extraction.items,
      scannedAt: new Date().toISOString(),
      source: scan.extraction.source,
    });
    // read on the device: let the online reader improve it when it can
    if (scan.extraction.source === 'offline') void this.receiptUpgrade.run();
  }

  discardDraft(): void {
    if (this.isEditMode) return;
    this.draftService.clear(this.ownerId);
    this.expenseForm.reset({
      type: 'outcome',
      amount: null,
      category: '',
      accountId: this.money.defaultAccountId(),
      description: '',
      date: new Date().toISOString(),
    });
    this.expenseForm.markAsPristine();
    this.hasDraft = false;
    this.toastService.presentSuccessToast(
      'bottom',
      this.translateService.instant('EXPENSE.DRAFT_DISCARDED')
    );
  }

  hasFormChanges(): boolean {
    if (!this.isEditMode || !this.initialFormValue) return true;
    const current = this.expenseForm.getRawValue();
    return ['type', 'amount', 'category', 'accountId', 'description', 'date'].some(
      (key) =>
        String(current[key] ?? '') !==
        String(this.initialFormValue?.[key] ?? '')
    );
  }

  close(): void {
    releaseFocus();
    this.modalCtrl?.dismiss();
  }

  /** These buttons leave the focus in the field, and Android then opens its keyboard again over the form. */
  closeKeyboard(): void {
    const field = document.activeElement;
    if (field instanceof HTMLInputElement) field.blur();
  }

  // --- Custom Category Popover Logic ---
  openCategoryPopover(event: Event) {
    this.showCategoryPopover = true;
  }

  closeCategoryPopover() {
    this.showCategoryPopover = false;
  }

  selectCategory(id: string) {
    this.expenseForm.get('category')?.setValue(id);
    this.expenseForm.get('category')?.markAsDirty();
    this.renameWithCategory();
    this.closeCategoryPopover();
  }

  /** A saved transaction that only carries its category's name takes the name of the new category. */
  private renameWithCategory(): void {
    if (!this.isEditMode) return;
    const first = this.allCategories.find((c) => c._id === this.initialFormValue?.['category'])?.title;
    const description = this.expenseForm.get('description');
    const named = first && [first, categoryTitle(first, this.translateService)].includes(String(this.initialFormValue?.['description']));
    if (named && description?.pristine) description.setValue(this.getSelectedCategoryText());
  }

  isFavoriteCategory(id: string): boolean {
    return this.favoriteCategoryIds.includes(id);
  }

  toggleFavoriteCategory(id: string, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.favoriteCategoryIds = this.isFavoriteCategory(id)
      ? this.favoriteCategoryIds.filter((categoryId) => categoryId !== id)
      : [...this.favoriteCategoryIds, id];
    this.persistCategoryShortcuts();
    this.refreshCategoryShortcuts();
  }

  private categoryShortcutKey(): string | null {
    return this.ownerId ? `${this.shortcutStoragePrefix}${this.ownerId}` : null;
  }

  private loadCategoryShortcuts(): void {
    const key = this.categoryShortcutKey();
    if (!key) return;
    try {
      const stored = JSON.parse(localStorage.getItem(key) || '{}');
      this.recentCategoryIds = Array.isArray(stored.recentCategoryIds)
        ? stored.recentCategoryIds
            .filter((id: unknown) => typeof id === 'string')
            .slice(0, this.recentCategoryCap)
        : [];
      this.favoriteCategoryIds = Array.isArray(stored.favoriteCategoryIds)
        ? stored.favoriteCategoryIds.filter(
            (id: unknown) => typeof id === 'string'
          )
        : [];
    } catch {
      this.recentCategoryIds = [];
      this.favoriteCategoryIds = [];
    }
    this.persistCategoryShortcuts();
  }

  private persistCategoryShortcuts(): void {
    const key = this.categoryShortcutKey();
    if (!key) return;
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          recentCategoryIds: this.recentCategoryIds.slice(
            0,
            this.recentCategoryCap
          ),
          favoriteCategoryIds: this.favoriteCategoryIds,
        })
      );
    } catch {
      // Local preferences are optional and must not affect transaction saves.
    }
  }

  private recordRecentCategory(id: string): void {
    if (!id || !this.allCategories.some((category) => category._id === id)) {
      return;
    }
    this.recentCategoryIds = [
      id,
      ...this.recentCategoryIds.filter((categoryId) => categoryId !== id),
    ].slice(0, this.recentCategoryCap);
    this.persistCategoryShortcuts();
    this.refreshCategoryShortcuts();
  }

  private refreshCategoryShortcuts(): void {
    const canonicalIds = new Set(
      this.allCategories.map((category) => category._id).filter(Boolean)
    );
    const validFavorites = this.categoriesResolved
      ? this.favoriteCategoryIds.filter((id) => canonicalIds.has(id))
      : this.favoriteCategoryIds;
    const validRecents = this.categoriesResolved
      ? this.recentCategoryIds.filter((id) => canonicalIds.has(id))
      : this.recentCategoryIds;
    if (
      this.categoriesResolved &&
      (validFavorites.length !== this.favoriteCategoryIds.length ||
        validRecents.length !== this.recentCategoryIds.length)
    ) {
      this.favoriteCategoryIds = validFavorites;
      this.recentCategoryIds = validRecents;
      this.persistCategoryShortcuts();
    }

    const byId = new Map(
      this.filteredCategories.map((category) => [category._id, category])
    );
    const favoriteIds = new Set(validFavorites);
    const recentIds = new Set(validRecents);
    this.favoriteCategories = validFavorites
      .map((id) => byId.get(id))
      .filter((category): category is Category => !!category);
    this.recentCategories = validRecents
      .filter((id) => !favoriteIds.has(id))
      .map((id) => byId.get(id))
      .filter((category): category is Category => !!category);
    this.remainingCategories = this.filteredCategories.filter(
      (category) =>
        !favoriteIds.has(category._id || '') &&
        !recentIds.has(category._id || '')
    );
  }

  /**
   * Up to four one-tap category tiles: favorites first, then recents, then
   * the remaining categories of the current type.
   */
  get quickCategories(): Category[] {
    const seen = new Set<string>();
    const result: Category[] = [];
    for (const category of [
      ...this.favoriteCategories,
      ...this.recentCategories,
      ...this.remainingCategories,
    ]) {
      const id = category._id || '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      result.push(category);
    }
    // four tiles, and the chosen one is always among them
    const tiles = result.slice(0, 4);
    const chosen = result.find((c) => c._id === this.expenseForm?.get('category')?.value);
    if (chosen && !tiles.includes(chosen)) tiles[3] = chosen;
    return tiles;
  }

  get isIncomeType(): boolean {
    return this.expenseForm?.get('type')?.value === 'income';
  }




  getSelectedCategoryText(): string {
    const id = this.expenseForm.get('category')?.value;
    if (!id) return this.translateService.instant('EXPENSE.CATEGORY');
    const category = this.allCategories.find((c) => c._id === id);
    return category?.title
      ? categoryTitle(category.title, this.translateService)
      : this.translateService.instant('EXPENSE.CATEGORY');
  }

  onDateChange(event: any): void {
    const value = event.detail?.value;
    if (value) {
      this.expenseForm
        .get('date')
        ?.setValue(this.localCalendarIso(new Date(value)), {
          emitEvent: false,
        });
      this.cdr.markForCheck();
    }
  }

  /** The microphone button shows on a phone that can listen. */
  readonly voiceSupported = inject(VoiceEntryService).supported;

  /** Say it instead of typing it: "صرفت 50 على قهوة" fills the amount, what it was for and, when sure, the category. */
  async startVoice(): Promise<void> {
    const sheet = await this.modalCtrl.create({ component: VoiceSheetComponent, ...ledgerDetailSheet() });
    await sheet.present();
    const { data, role } = await sheet.onDidDismiss<{ matches: string[] }>();
    if (role !== 'heard' || !data) return;
    this.applyVoice(data.matches);
  }

  private applyVoice(matches: string[]): void {
    const heard = bestVoiceEntry(matches);
    if (!heard) return;
    // only an income changes the type: a person on the income tab who says nothing about it stays there
    if (heard.type === 'income' && this.typeSubject$.value !== 'income') this.changeType('income');
    if (heard.amount !== null) {
      this.expenseForm.get('amount')?.setValue(String(heard.amount));
      this.expenseForm.get('amount')?.markAsDirty();
    }
    if (heard.description) {
      this.expenseForm.get('description')?.setValue(heard.description);
      this.expenseForm.get('description')?.markAsDirty();
    }
    const category = suggestSpokenCategory(heard.description, this.allCategories, this.typeSubject$.value);
    if (category?._id && !this.expenseForm.get('category')?.value) this.selectCategory(category._id);
    const needsCategory = !this.expenseForm.get('category')?.value;
    const text = heard.amount !== null
      ? this.translateService.instant(needsCategory ? 'VOICE.HEARD_PICK_CATEGORY' : 'VOICE.HEARD', { amount: heard.amount, what: heard.description || '' })
      : this.translateService.instant('VOICE.NO_AMOUNT');
    void this.toastService.presentInfoToast('bottom', text);
    this.cdr.markForCheck();
  }

  changeType(type: 'income' | 'outcome'): void {
    // Update form value and clear category
    this.expenseForm.patchValue({ type, category: '' });
    // Emit the new type to trigger filtering
    this.typeSubject$.next(type);
    this.cdr.markForCheck();
  }

  private amountValidator(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const raw = control.value;
      if (raw === null || raw === undefined || String(raw).trim() === '') {
        return { required: true };
      }
      const text = String(raw).trim();
      if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text)) return { amount: true };
      if (text.includes(',') && text.includes('.')) return { amount: true };
      const normalized = text.replace(',', '.');
      const value = Number(normalized);
      return Number.isFinite(value) && value > 0 ? null : { amount: true };
    };
  }

  private normalizeAmount(value: unknown): number {
    const normalized = String(value ?? '')
      .trim()
      .replace(',', '.');
    return Number(normalized);
  }

  private validateSelectedCategory(): void {
    const control = this.expenseForm?.get('category');
    if (!control || !this.categoriesResolved) return;
    const category = this.allCategories.find((c) => c._id === control.value);
    const valid =
      !!category && (category.type || 'outcome') === this.typeSubject$.value;
    control.setErrors(valid ? null : { category: true });
  }

  /** The day chosen, with the time an existing record or bank message already had on that day. */
  private dateToSave(chosen: Date): string {
    const day = this.localCalendarIso(chosen);
    const known = new Date(this.expense?.date ?? this.prefill?.date ?? NaN);
    return this.localCalendarIso(known) === day ? known.toISOString() : day;
  }

  /** ion-datetime reads the digits and ignores the time zone: it gets the local day, never a UTC time. */
  calendarDay(date: Date | string): string {
    return `${localDateKey(new Date(date))}T12:00:00`;
  }

  private localCalendarIso(date: Date): string {
    if (Number.isNaN(date.getTime())) return '';
    return new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      12
    ).toISOString();
  }
}
