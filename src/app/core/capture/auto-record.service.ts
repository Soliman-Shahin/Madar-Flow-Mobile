import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ExpenseService } from '../services/expense.service';
import { LocalPlanLimitError, PlanLimitGuardService } from '../services/plan-limit-guard.service';
import { TokenService } from 'src/app/modules/auth/services';
import { CaptureInboxService } from './capture-inbox.service';
import { CaptureItem } from './capture.types';
import { MerchantCategoryService } from './merchant-category.service';

/**
 * A text message's sender name can be written by anyone, so a fake one can look like the bank.
 * What a fake can do is limited: it needs a merchant and card the person already trusts, and
 * no more than this many text messages are recorded automatically per day; the rest wait in Review.
 */
export const MAX_AUTO_FROM_SMS_PER_DAY = 5;

/**
 * Records a payment from a merchant the person has confirmed enough times, without
 * asking again. It is off until the person turns it on, never touches a payment the
 * app is unsure about, and every payment it records can be undone from Review.
 *
 * Only a bank's own text message qualifies: it names the merchant, has an amount the
 * bank stated, and belongs to a card already linked to an account. Money coming in,
 * ATM withdrawals and a first-time merchant always wait for the person.
 */
@Injectable({ providedIn: 'root' })
export class AutoRecordService {
  private readonly inbox = inject(CaptureInboxService);
  private readonly merchants = inject(MerchantCategoryService);
  private readonly expenses = inject(ExpenseService);
  private readonly planGuard = inject(PlanLimitGuardService);
  private readonly token = inject(TokenService);

  private key(): string {
    return `madarflow.auto-record.v1.${String(this.token.getUserId() ?? '')}`;
  }

  enabled(): boolean {
    return localStorage.getItem(this.key()) === '1';
  }

  setEnabled(on: boolean): void {
    try {
      if (on) localStorage.setItem(this.key(), '1');
      else localStorage.removeItem(this.key());
    } catch {
      /* storage unavailable: it just will not remember */
    }
  }

  private confirmKey(): string {
    return `madarflow.auto-record-confirm.v1.${String(this.token.getUserId() ?? '')}`;
  }

  /** When on, a text message alone is never recorded automatically: the bank's app (or the person) must confirm it too. */
  requiresAppConfirmation(): boolean {
    return localStorage.getItem(this.confirmKey()) === '1';
  }

  setRequiresAppConfirmation(on: boolean): void {
    try {
      if (on) localStorage.setItem(this.confirmKey(), '1');
      else localStorage.removeItem(this.confirmKey());
    } catch {
      /* storage unavailable: it just will not remember */
    }
  }

  /** True when the payment was recorded (and so no longer waits in Review). */
  async tryRecord(item: CaptureItem, readByBankRules: boolean): Promise<boolean> {
    if (!this.enabled() || !readByBankRules) return false;
    if (item.type !== 'outcome' || item.kind !== 'purchase' || !item.accountId || !item.title) return false;
    if (item.origin !== 'sms' && item.origin !== 'notification' && item.origin !== 'share') return false;
    if (item.origin === 'sms') {
      if ((await this.inbox.autoFromSmsToday()) >= MAX_AUTO_FROM_SMS_PER_DAY) return false;
      // A notification comes from an app the person chose, and an app cannot take another's package name, so it cannot carry a
      // made-up sender. It is read by the plain reader on purpose (a package is not a bank), so it never names an account:
      // amount, currency, direction and time are what tie it to the message. A message the person shared is their own doing,
      // and counts only when it names the same account.
      if (
        this.requiresAppConfirmation() &&
        !(await this.inbox.sameEvent(item)).some((r) => r.origin === 'notification' || (r.origin === 'share' && !!r.accountId && r.accountId === item.accountId))
      )
        return false;
    }
    const category = await this.merchants.trustedCategory(item.title, item.amount);
    if (!category) return false;
    try {
      await firstValueFrom(this.planGuard.assertCanCreate('autoCaptured'));
      const day = new Date(item.occurredAt);
      const saved = await firstValueFrom(
        this.expenses.createExpense({
          description: item.title,
          amount: item.amount,
          category,
          // the same calendar-day convention the form uses
          date: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12).toISOString() as unknown as Date,
          accountId: item.accountId,
          source: item.origin === 'notification' ? 'notification' : 'sms',
          captureRef: item.fingerprint,
        })
      );
      await this.inbox.markAuto(item.id, saved._id, (saved as { _clientId?: string })._clientId);
      return true;
    } catch (e) {
      if (!(e instanceof LocalPlanLimitError)) console.warn('[AutoRecord] left for review');
      return false;
    }
  }

  /** Takes an automatically recorded payment back, and stops trusting that merchant until it is confirmed again. */
  async undo(item: CaptureItem): Promise<void> {
    if (item.expenseId) await firstValueFrom(this.expenses.deleteExpense(item.expenseId, item.expenseClientId));
    await this.inbox.markUndone(item.id);
    await this.merchants.distrust(item.title);
  }
}
