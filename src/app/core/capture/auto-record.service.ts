import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ExpenseService } from '../services/expense.service';
import { LocalPlanLimitError, PlanLimitGuardService } from '../services/plan-limit-guard.service';
import { TokenService } from 'src/app/modules/auth/services';
import { CaptureInboxService } from './capture-inbox.service';
import { CaptureItem } from './capture.types';
import { MerchantCategoryService } from './merchant-category.service';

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

  /** True when the payment was recorded (and so no longer waits in Review). */
  async tryRecord(item: CaptureItem, readByBankRules: boolean): Promise<boolean> {
    if (!this.enabled() || !readByBankRules) return false;
    if (item.type !== 'outcome' || item.kind !== 'purchase' || !item.accountId || !item.title) return false;
    if (item.origin !== 'sms' && item.origin !== 'notification' && item.origin !== 'share') return false;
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
