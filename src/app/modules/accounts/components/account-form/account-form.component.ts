import { ChangeDetectionStrategy, Component, Input, OnInit, inject, signal, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Account, AccountKind, MAX_AMOUNT } from 'src/app/core/accounts/account.types';
import { CurrencySheetComponent } from 'src/app/shared/components/prompt-sheets/currency-sheet.component';
import { ledgerDetailSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { moneyDecimals } from 'src/app/shared/utils/currencies';

export type AccountFormResult =
  | { action: 'save'; name: string; kind: AccountKind; currency: string; openingBalance: number; last4: string[] }
  | { action: 'delete' }
  | { action: 'archive'; archived: boolean };

export const ACCOUNT_KINDS: AccountKind[] = ['cash', 'bank', 'wallet', 'card', 'other'];

/** The mark of each kind of account: the same icon and colour the account list uses. */
const MARK: Record<AccountKind, { icon: string; color: string }> = {
  cash: { icon: 'cash-outline', color: 'var(--mf-cat-2)' },
  bank: { icon: 'business-outline', color: 'var(--mf-cat-1)' },
  wallet: { icon: 'wallet-outline', color: 'var(--mf-cat-4)' },
  card: { icon: 'card-outline', color: 'var(--mf-cat-3)' },
  other: { icon: 'ellipsis-horizontal-circle-outline', color: 'var(--mf-cat-8)' },
};

/** Kinds that bank messages can name by the last digits of a card or account. */
const HAS_DIGITS = new Set<AccountKind>(['bank', 'card', 'wallet']);

const digitsOnly = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

/**
 * Add or edit one account, in the same sheet shape as the transaction form: what it is, how much
 * is in it (the big number), what to call it, and, for a bank or card, the card digits so bank
 * messages find their account. Returns the entered values; the page saves them.
 */
@Component({
  selector: 'app-account-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, FormsModule, TranslateModule],
  templateUrl: './account-form.component.html',
  // the sheet's own parts (header, big amount, chips, fields, footer) are the transaction form's
  styleUrls: ['../../../../home/components/expense-form/expense-form.component.scss', './account-form.component.scss'],
})
export class AccountFormComponent implements OnInit {
  // not named `modal`: Ionic puts the sheet element on a property of that name
  private readonly modalCtrl = inject(ModalController);
  private readonly t = inject(TranslateService);
  @Input() account?: Account;
  @Input() defaultCurrency = 'EGP';
  /** What the account holds now (editing only), so the person sees how the starting point relates. */
  @Input() currentBalance?: number;

  readonly kinds = ACCOUNT_KINDS;
  readonly kind = signal<AccountKind>('bank');
  readonly name = signal('');
  readonly currency = signal('EGP');
  readonly opening = signal('');
  /** Only the last 4 digits of a card or account number, never the whole number. */
  readonly last4Text = signal('');
  private nameTouched = false;

  readonly hasDigits = computed(() => HAS_DIGITS.has(this.kind()));
  readonly digitsError = computed(() => (this.hasDigits() && this.parseDigits() === null ? 'ACCOUNTS.ERROR_LAST4' : ''));
  readonly balanceError = computed(() => (this.openingValue() === null ? 'ACCOUNTS.ERROR_BALANCE' : ''));
  readonly valid = computed(() => !!this.name().trim() && !this.balanceError() && !this.digitsError());

  get isEdit(): boolean {
    return !!this.account;
  }

  get rtl(): boolean {
    return (this.t.currentLang || 'en').startsWith('ar');
  }

  ngOnInit(): void {
    if (this.account) {
      this.kind.set(this.account.kind);
      this.name.set(this.account.name);
      this.currency.set(this.account.currency);
      this.opening.set(String(this.account.openingBalance));
      this.last4Text.set((this.account.matchHints?.last4 ?? []).join(' '));
      this.nameTouched = true;
    } else {
      this.currency.set(this.defaultCurrency);
      this.name.set(this.suggestedName(this.kind()));
    }
  }

  mark(k: AccountKind): { icon: string; color: string } {
    return MARK[k];
  }

  kindLabel(k: AccountKind): string {
    return this.t.instant('ACCOUNTS.KIND.' + k.toUpperCase());
  }

  private suggestedName(k: AccountKind): string {
    return this.kindLabel(k);
  }

  pickKind(k: AccountKind): void {
    this.kind.set(k);
    // a name the person has not typed follows the kind they chose
    if (!this.nameTouched) this.name.set(this.suggestedName(k));
  }

  onName(value: string | null | undefined): void {
    this.nameTouched = true;
    this.name.set(value ?? '');
  }

  /** The opening balance as a number, or null when what was typed is not one (empty means zero). */
  private openingValue(): number | null {
    let raw = digitsOnly(String(this.opening())).replace(/[\s٬]/g, '').replace('٫', '.').replace('−', '-');
    if (raw === '') return 0;
    // "1,000" is a thousand, as the app itself writes it; any other single comma is a decimal one
    if (/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(raw)) raw = raw.replace(/,/g, '');
    else raw = raw.replace(',', '.');
    if (!/^-?(\d+\.?\d*|\.\d+)$/.test(raw)) return null;
    const n = Number(raw);
    return Math.abs(n) <= MAX_AMOUNT ? n : null;
  }

  /** The card digits as a list, or null when a group is not exactly four digits. */
  private parseDigits(): string[] | null {
    const parts = digitsOnly(this.last4Text()).split(/[\s,;،]+/).filter(Boolean);
    if (parts.some((p) => !/^\d{4}$/.test(p))) return null;
    return [...new Set(parts)].slice(0, 10);
  }

  /** The big number grows with what is typed, as the transaction form's amount does. */
  get amountWidthCh(): number {
    const len = this.opening().length ? this.opening().length + 0.5 : 4;
    return Math.min(12, Math.max(4, len));
  }

  get balanceLabel(): string {
    return this.t.instant(this.isEdit ? 'ACCOUNTS.FORM_BALANCE_EDIT' : 'ACCOUNTS.FORM_BALANCE_NEW');
  }

  get balanceHint(): string {
    if (!this.isEdit) return this.t.instant('ACCOUNTS.FORM_BALANCE_NEW_HINT');
    const now = this.currentBalance;
    const digits = moneyDecimals(this.currency());
    const text = now === undefined ? '' : new Intl.NumberFormat(this.t.currentLang || undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(now);
    return this.t.instant('ACCOUNTS.FORM_BALANCE_EDIT_HINT', { now: text });
  }

  async pickCurrency(): Promise<void> {
    if (this.isEdit) return;
    const sheet = await this.modalCtrl.create({
      component: CurrencySheetComponent,
      componentProps: { suggested: this.currency(), locale: this.t.currentLang || 'en' },
      backdropDismiss: true,
      ...ledgerDetailSheet(),
    });
    await sheet.present();
    const { data, role } = await sheet.onDidDismiss<string | null>();
    if (role === 'save' && data) this.currency.set(data);
  }

  close(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  toggleArchive(): void {
    void this.modalCtrl.dismiss({ action: 'archive', archived: !this.account!.isArchived } satisfies AccountFormResult, 'archive');
  }

  remove(): void {
    void this.modalCtrl.dismiss({ action: 'delete' } satisfies AccountFormResult, 'delete');
  }

  save(): void {
    if (!this.valid()) return;
    const openingBalance = this.openingValue() as number;
    const last4 = this.hasDigits() ? this.parseDigits() ?? [] : [];
    void this.modalCtrl.dismiss(
      { action: 'save', name: this.name().trim(), kind: this.kind(), currency: this.currency(), openingBalance, last4 } satisfies AccountFormResult,
      'confirm'
    );
  }
}
