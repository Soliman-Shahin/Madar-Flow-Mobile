import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { TranslateService } from '@ngx-translate/core';
import { Subscription, debounceTime, firstValueFrom } from 'rxjs';
import { BRAND } from 'src/app/config/brand.config';
import { clearLocalNotifications } from 'src/app/core/notifications/clear-local';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { BudgetService } from './budget.service';
import { BudgetLevel, budgetLevel, monthKey, monthSpentByCategory, totalOf, worsened } from './budget-status';
import { moneyDecimals } from 'src/app/shared/utils/currencies';

const CHANNEL_ID = 'madar_flow_budget_private';
const ID_BASE = 92000;
const ID_SPAN = 1000;

/**
 * Tells the person, once per level and month, when a category reaches 80% of its
 * limit and when it goes over. It looks again whenever something is recorded, so it
 * only speaks about what the person has already seen in the app. Local notification,
 * private on the lock screen (it names an amount).
 */
@Injectable({ providedIn: 'root' })
export class BudgetAlertService {
  private readonly budgets = inject(BudgetService);
  private readonly offline = inject(OfflineStorageService);
  private readonly expenses = inject(ExpenseService);
  private readonly token = inject(TokenService);
  private readonly translate = inject(TranslateService);
  private readonly profile = inject(ProfileService);
  private sub?: Subscription;

  get supported(): boolean {
    return Capacitor.getPlatform() === 'android';
  }

  start(): void {
    if (this.sub || !this.supported) return;
    this.sub = this.expenses.expenseReconciled$.pipe(debounceTime(2000)).subscribe(() => void this.check());
    void this.budgets.sync();
    void this.check();
  }

  stop(): void {
    this.sub?.unsubscribe();
    this.sub = undefined;
    // what was already shown names a category and an amount: take it down on sign-out
    if (this.supported) void clearLocalNotifications(ID_BASE, ID_SPAN);
  }

  private alertedKey(): string {
    return `madarflow.budget-alerted.v1.${String(this.token.getUserId() ?? '')}`;
  }

  private alerted(): Record<string, BudgetLevel> {
    try {
      return JSON.parse(localStorage.getItem(this.alertedKey()) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  async check(now: Date = new Date()): Promise<void> {
    if (!this.supported || !this.token.getUserId()) return;
    try {
      const loaded = await this.budgets.load();
      // the overall limit is keyed `overall`; a category's by its own id
      const limits: Record<string, number> = { ...loaded.byCategory, ...(loaded.overall ? { overall: loaded.overall } : {}) };
      const ids = Object.keys(limits);
      if (!ids.length) return;
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') return;
      const [expenses, categories] = await Promise.all([
        firstValueFrom(this.offline.getEntities<any>('expense')),
        firstValueFrom(this.offline.getEntities<any>('category')),
      ]);
      const byCategory = monthSpentByCategory(expenses, categories, now);
      const spent: Record<string, number> = { ...byCategory, overall: totalOf(byCategory) };
      const month = monthKey(now);
      const seen = this.alerted();
      // only this month's marks are kept, so the file never grows
      const next: Record<string, BudgetLevel> = {};
      for (const [k, v] of Object.entries(seen)) if (k.startsWith(month + ':')) next[k] = v;
      const currency = this.profile.getProfile()?.currency ?? '';
      const due: { id: string; level: BudgetLevel; title: string; spent: number; limit: number }[] = [];
      for (const id of ids) {
        const level = budgetLevel(spent[id] ?? 0, limits[id]);
        const key = `${month}:${id}`;
        if (worsened(next[key], level)) {
          const cat = categories.find((c: any) => String(c._id) === id || String(c._clientId) === id);
          due.push({ id, level, title: id === 'overall' ? '' : String(cat?.title ?? ''), spent: spent[id] ?? 0, limit: limits[id] });
        }
        if (level !== 'ok') next[key] = level;
        else delete next[key];
      }
      try {
        localStorage.setItem(this.alertedKey(), JSON.stringify(next));
      } catch {
        /* storage unavailable: it may repeat */
      }
      if (!due.length) return;
      await LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: this.translate.instant('BUDGET.CHANNEL'),
        description: this.translate.instant('BUDGET.CHANNEL_DESC'),
        importance: 3,
        visibility: 0,
      });
      const money = (n: number) => `${new Intl.NumberFormat(this.translate.currentLang || undefined, { maximumFractionDigits: moneyDecimals(currency) }).format(n)}${currency ? ' ' + currency : ''}`;
      await LocalNotifications.schedule({
        notifications: due.map((d) => ({
          id: ID_BASE + (hash(d.id) % ID_SPAN),
          title: BRAND.productName,
          body: this.translate.instant(`${d.level === 'over' ? 'BUDGET.OVER' : 'BUDGET.NEAR'}${d.id === 'overall' ? '_ALL' : ''}`, { name: d.title, spent: money(d.spent), limit: money(d.limit) }),
          channelId: CHANNEL_ID,
          smallIcon: 'ic_stat_notification',
          isExactNotification: false,
          autoCancel: true,
          extra: { routeKey: 'budgets' },
        })),
      });
    } catch {
      console.warn('[Budget] Unable to check the budgets');
    }
  }
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
