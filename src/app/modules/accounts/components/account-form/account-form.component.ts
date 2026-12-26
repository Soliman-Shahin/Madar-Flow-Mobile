import { ChangeDetectionStrategy, Component, Input, OnInit, inject, signal, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Account, AccountKind, MAX_AMOUNT } from 'src/app/core/accounts/account.types';
import { roundMoney } from 'src/app/core/accounts/account-balance';
import { moneyDecimals } from 'src/app/shared/utils/currencies';
import { CurrencySheetComponent } from 'src/app/shared/components/prompt-sheets/currency-sheet.component';
import { ledgerDetailSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { digitsOnly, typedAmount } from 'src/app/shared/utils/typed-amount';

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
  /** What the account holds now (editing only): the number the person sees and corrects. */
  @Input() currentBalance?: number;

  readonly kinds = ACCOUNT_KINDS;
  readonly kind = signal<AccountKind>('bank');
  readonly name = signal('');
  readonly currency = signal('EGP');
  /** Every kind but a credit card: what the account holds today. The starting point is worked out from it on save. */
  readonly holds = signal('');
  /** Credit card only: what is left to spend and the card's limit. The debt between them is what gets saved. */
  readonly available = signal('');
  readonly limit = signal('');
  readonly isCard = computed(() => this.kind() === 'card');
  /** The big field: a card asks what is still available, every other kind what it holds. */
  readonly amount = computed(() => (this.isCard() ? this.available() : this.holds()));
  /** Only the last 4 digits of a card or account number, never the whole number. */
  readonly last4Text = signal('');
  private nameTouched = false;

  readonly hasDigits = computed(() => HAS_DIGITS.has(this.kind()));
  readonly digitsError = computed(() => (this.hasDigits() && this.parseDigits() === null ? 'ACCOUNTS.ERROR_LAST4' : ''));
  readonly balanceError = computed(() => {
    if (this.isCard()) return this.cardError();
    return this.holdsValue() === null ? 'ACCOUNTS.ERROR_BALANCE' : '';
  });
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
      this.holds.set(String(this.currentBalance ?? this.account.openingBalance));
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

  /** What the account holds, as a number, or null when what was typed is not one (empty means zero). */
  private holdsValue(): number | null {
    const text = String(this.holds()).trim();
    const n = text === '' ? 0 : typedAmount(text);
    return n !== null && Math.abs(n) <= MAX_AMOUNT ? n : null;
  }

  setAmount(value: string | null | undefined): void {
    (this.isCard() ? this.available : this.holds).set(value ?? '');
  }

  private typed(text: string): number | null {
    const n = typedAmount(String(text).trim());
    return n !== null && n >= 0 && n <= MAX_AMOUNT ? n : null;
  }

  private cardError(): string {
    const a = String(this.available()).trim();
    const l = String(this.limit()).trim();
    if (!a && !l) return '';
    if (!a || !l) return 'ACCOUNTS.ERROR_CARD_BOTH';
    const available = this.typed(a);
    const limit = this.typed(l);
    if (available === null || limit === null) return 'ACCOUNTS.ERROR_BALANCE';
    // more available than the limit is almost always the two fields swapped, which would invent money
    return available > limit ? 'ACCOUNTS.ERROR_CARD_OVER' : '';
  }

  /** What is owed on the card as typed, or null until both fields are filled and make sense. */
  private owed(): number | null {
    if (!String(this.limit()).trim() || this.cardError()) return null;
    return roundMoney((this.typed(this.limit()) as number) - (this.typed(this.available()) as number));
  }

  /**
   * The opening balance to save. What was typed is what the account must hold today (for a credit
   * card, minus the debt), so records already on it are taken out of the starting point. Both card
   * fields empty leaves it as it was.
   */
  private savedOpening(): number {
    const before = this.account?.openingBalance ?? 0;
    const owed = this.owed();
    if (this.isCard() && owed === null) return before;
    const today = this.isCard() ? -(owed as number) : (this.holdsValue() as number);
    const records = this.account ? (this.currentBalance ?? before) - before : 0;
    return roundMoney(today - records);
  }

  /** The card digits as a list, or null when a group is not exactly four digits. */
  private parseDigits(): string[] | null {
    const parts = digitsOnly(this.last4Text()).split(/[\s,;،]+/).filter(Boolean);
    if (parts.some((p) => !/^\d{4}$/.test(p))) return null;
    return [...new Set(parts)].slice(0, 10);
  }

  /** The big number grows with what is typed, as the transaction form's amount does. */
  get amountWidthCh(): number {
    const len = this.amount().length ? this.amount().length + 0.5 : 4;
    return Math.min(12, Math.max(4, len));
  }

  get balanceLabel(): string {
    if (this.isCard()) return this.t.instant('ACCOUNTS.FORM_CARD_AVAILABLE');
    return this.t.instant('ACCOUNTS.FORM_BALANCE_NEW');
  }

  get balanceHint(): string {
    if (this.isCard()) {
      const owed = this.owed();
      if (owed !== null) return this.t.instant('ACCOUNTS.FORM_CARD_OWED', { amount: this.money(owed) });
      if (this.isEdit) return this.t.instant('ACCOUNTS.FORM_CARD_EDIT_HINT', { now: this.money(this.currentBalance) });
      return this.t.instant('ACCOUNTS.FORM_CARD_HINT');
    }
    if (!this.isEdit) return this.t.instant('ACCOUNTS.FORM_BALANCE_NEW_HINT');
    return this.t.instant('ACCOUNTS.FORM_BALANCE_EDIT_HINT', { now: this.money(this.currentBalance) });
  }

  private money(value: number | undefined): string {
    if (value === undefined) return '';
    const digits = moneyDecimals(this.currency());
    return new Intl.NumberFormat(this.t.currentLang || undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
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
    const openingBalance = this.savedOpening();
    const last4 = this.hasDigits() ? this.parseDigits() ?? [] : [];
    void this.modalCtrl.dismiss(
      { action: 'save', name: this.name().trim(), kind: this.kind(), currency: this.currency(), openingBalance, last4 } satisfies AccountFormResult,
      'confirm'
    );
  }
}
