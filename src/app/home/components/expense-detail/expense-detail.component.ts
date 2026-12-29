import {
  Component,
  Input,
  inject,
  ChangeDetectionStrategy,
  DestroyRef,
  OnInit,
  signal,
  computed,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { Expense } from 'src/app/shared/models/expense.model';
import { ReceiptStoreService } from 'src/app/core/receipts/receipt-store.service';
import { ReceiptSyncService } from 'src/app/core/receipts/receipt-sync.service';
import { ReceiptViewerComponent } from 'src/app/shared/components/receipt-viewer/receipt-viewer.component';
import { ReceiptItem, StoredReceipt } from 'src/app/core/receipts/receipt.types';
import { AmountComponent } from 'src/app/shared/ui/amount/amount.component';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { AuthService } from 'src/app/modules/auth/services/auth.service';
import { SyncStatus } from 'src/app/shared/models/sync.model';
import { merge, skip, startWith, switchMap, tap } from 'rxjs';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AccountService } from 'src/app/core/accounts/account.service';
import { OrbitLinesComponent } from 'src/app/shared/ui/orbit-lines/orbit-lines.component';
import { typedAmount } from 'src/app/shared/utils/typed-amount';

@Component({
  selector: 'app-expense-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule, TranslateModule, AmountComponent, OrbitLinesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './expense-detail.component.html',
  styleUrls: ['./expense-detail.component.scss'],
})
export class ExpenseDetailComponent implements OnInit {
  private readonly offlineStorage = inject(OfflineStorageService);
  private readonly expenseService = inject(ExpenseService);
  private readonly authService = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly ownerId = this.authService.getUserId();
  readonly detailExpense = signal<Expense>(null as unknown as Expense);
  private readonly accountService = inject(AccountService);
  private readonly accounts = toSignal(this.accountService.accounts$, { initialValue: [] });
  readonly accountName = computed(
    () => this.accounts().find((a) => a.id === this.detailExpense()?.accountId)?.name ?? ''
  );
  private readonly receiptStore = inject(ReceiptStoreService);
  private readonly receiptSync = inject(ReceiptSyncService);
  // Not named `modal`: Ionic sets a `modal` property on components it presents.
  private readonly modals = inject(ModalController);
  /** The picture kept from a scanned receipt, if this transaction has one. */
  readonly receipt = signal<StoredReceipt | null>(null);
  readonly showReceiptItems = signal(false);
  /** Editing the items read from the receipt (the person's fixes are learned). */
  readonly editingItems = signal(false);
  readonly draftItems = signal<Array<{ name: string; amount: string }>>([]);

  startEditItems(): void {
    const r = this.receipt();
    if (!r) return;
    this.draftItems.set(
      r.items.map((i) => ({ name: i.name, amount: String(i.amount) }))
    );
    this.showReceiptItems.set(true);
    this.editingItems.set(true);
  }

  cancelEditItems(): void {
    this.editingItems.set(false);
  }

  setDraft(index: number, field: 'name' | 'amount', value: string): void {
    this.draftItems.update((list) =>
      list.map((it, i) => (i === index ? { ...it, [field]: value } : it))
    );
  }

  removeDraft(index: number): void {
    this.draftItems.update((list) => list.filter((_, i) => i !== index));
  }

  addDraft(): void {
    this.draftItems.update((list) => [...list, { name: '', amount: '' }]);
  }

  /** Saves the person's version of the items; it is trusted from now on. */
  async saveItems(): Promise<void> {
    const r = this.receipt();
    if (!r) return;
    const items: ReceiptItem[] = this.draftItems()
      .map((d) => ({
        name: d.name.trim().slice(0, 60),
        amount: typedAmount(String(d.amount)) ?? 0,
      }))
      .filter((d) => d.name && d.amount > 0);
    const next: StoredReceipt = { ...r, items, reviewed: true };
    try {
      await this.receiptStore.save(next);
      this.receipt.set(next);
    } catch {
      /* keep the previous items */
    }
    this.editingItems.set(false);
  }
  readonly isUnavailable = signal(false);
  private logicalId = '';
  private syncOperations: any[] = [];
  private hasSeenCanonicalEntity = false;
  syncState: 'synced' | 'pending' | 'issue' = 'synced';
  get categoryVisual(): any {
    return typeof this.detailExpense().category === 'object'
      ? this.detailExpense().category
      : null;
  }
  @Input({ required: true }) expense!: Expense;
  @Input() currency = '';
  @Input() categoryName = '';
  @Input() locale = 'en';
  private readonly modal = inject(ModalController);

  /** Opens the receipt picture full screen (pinch to zoom). */
  async openReceipt(): Promise<void> {
    let r = this.receipt();
    if (!r) return;
    // a receipt that came from another device has no large picture yet
    if (!r.image) {
      r = await this.receiptSync.ensureImage(r);
      this.receipt.set(r);
    }
    const viewer = await this.modals.create({
      component: ReceiptViewerComponent,
      componentProps: { src: r.image ?? r.thumb, title: r.merchant ?? '' },
      cssClass: 'mf-receipt-viewer',
      backdropDismiss: false,
      showBackdrop: false,
      animated: true,
    });
    await viewer.present();
  }

  private async loadReceipt(): Promise<void> {
    const e = this.expense as Expense & { _clientId?: string };
    if (!this.ownerId) return;
    try {
      this.receipt.set(
        (await this.receiptStore.find(this.ownerId, [e._clientId, e._id])) ?? null
      );
    } catch {
      this.receipt.set(null);
    }
  }

  ngOnInit(): void {
    this.detailExpense.set(this.expense);
    this.logicalId =
      (this.expense as Expense & { _clientId?: string })._clientId ||
      this.expense._id;

    void this.loadReceipt();
    void this.accountService.load();

    this.authService.userChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((user) => {
        if (!user || String(user._id) !== String(this.ownerId)) {
          this.markUnavailable();
        }
      });

    merge(
      this.offlineStorage.syncQueue$.pipe(skip(1)),
      this.expenseService.expenseReconciled$
    )
      .pipe(
        startWith(null),
        tap((event: any) => {
          if (event?.operations) this.syncOperations = event.operations;
        }),
        switchMap(() => this.offlineStorage.getEntities<any>('expense')),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((entities) =>
        this.updateFromAuthoritativeLocalState(entities)
      );
  }

  /** True when the server refused this record because of the plan limit. */
  planLimitHit = false;

  get syncLabelKey(): string {
    if (this.planLimitHit) return 'SYNC.DETAIL_LIMIT';
    return `SYNC.DETAIL_${this.syncState.toUpperCase()}`;
  }

  get syncDescriptionKey(): string {
    if (this.planLimitHit) return 'SYNC.DETAIL_LIMIT_DESCRIPTION';
    return `SYNC.DETAIL_${this.syncState.toUpperCase()}_DESCRIPTION`;
  }

  get syncIcon(): string {
    if (this.syncState === 'pending') return 'time-outline';
    if (this.syncState === 'issue') return 'alert-circle-outline';
    return 'checkmark-circle-outline';
  }

  private updateFromAuthoritativeLocalState(entities: any[]): void {
    if (!Array.isArray(entities)) return;
    const currentId = this.detailExpense()?._id;
    const entity = entities.find(
      (candidate) =>
        candidate._id === currentId ||
        candidate._id === this.logicalId ||
        candidate._clientId === this.logicalId
    );

    if (!entity) {
      if (this.hasSeenCanonicalEntity) this.markUnavailable();
      return;
    }
    if (entity._isDeleted) {
      void this.modal.dismiss(null, 'deleted');
      return;
    }

    this.hasSeenCanonicalEntity = true;
    this.isUnavailable.set(false);
    this.detailExpense.set(entity as Expense);
    const operations = this.syncOperations.filter(
      (operation) =>
        operation.entityType === 'expense' &&
        [this.logicalId, entity._id, entity._clientId].includes(
          operation.entityId
        )
    );
    const status = entity._syncStatus;
    this.planLimitHit = operations.some(
      (operation) =>
        operation.status === SyncStatus.ERROR &&
        operation.error === 'PLAN_LIMIT_EXCEEDED'
    );
    this.syncState =
      operations.some((operation) => operation.status === SyncStatus.ERROR) ||
      [SyncStatus.ERROR, SyncStatus.CONFLICT].includes(status)
        ? 'issue'
        : status === SyncStatus.PENDING ||
          (status !== SyncStatus.SYNCED &&
            operations.some(
              (operation) => operation.status === SyncStatus.PENDING
            ))
        ? 'pending'
        : 'synced';
  }

  private markUnavailable(): void {
    this.isUnavailable.set(true);
  }
  close() {
    return this.modal.dismiss();
  }
  edit() {
    return this.modal.dismiss(null, 'edit');
  }
  duplicate() {
    return this.modal.dismiss(null, 'duplicate');
  }
  /** The screen that opened the sheet asks for confirmation and deletes. */
  remove() {
    return this.modal.dismiss(null, 'delete');
  }

  get isIncome(): boolean {
    const categoryType = (this.categoryVisual as any)?.type;
    return (
      categoryType === 'income' ||
      (this.detailExpense() as any)?.type === 'income'
    );
  }

  get absoluteAmount(): number | null {
    const amount = Number(this.detailExpense()?.amount);
    return Number.isFinite(amount) ? Math.abs(amount) : null;
  }

  /** Full date in the record language, with Western digits. */
  get formattedDate(): string {
    const date = new Date(this.detailExpense()?.date);
    // a day with no time is stored as UTC midnight (picked) or local noon (read from a receipt)
    const noon = date.getHours() === 12 && !date.getMinutes() && !date.getSeconds();
    const timed = date.getTime() % 86_400_000 !== 0 && !noon;
    return new Intl.DateTimeFormat(this.locale || 'en', {
      dateStyle: 'full',
      ...(timed ? { timeStyle: 'short' as const } : {}),
      numberingSystem: 'latn',
    }).format(date);
  }

  get isValidDate(): boolean {
    const timestamp = new Date(this.detailExpense()?.date).getTime();
    return Number.isFinite(timestamp);
  }
}
