import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { TranslateService } from '@ngx-translate/core';
import { Subscription, debounceTime, firstValueFrom } from 'rxjs';
import { BRAND } from 'src/app/config/brand.config';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { buildDaySummary, nextSummaryTime } from './day-summary';

export interface DailySummarySettings {
  enabled: boolean;
  /** Hour of day, 0-23, local time. */
  hour: number;
}

const DEFAULTS: DailySummarySettings = { enabled: false, hour: 21 };
const NOTIFICATION_ID = 91001;
const CHANNEL_ID = 'madar_flow_daily_summary';
const ROUTE_KEY = 'daily-summary';

/**
 * An evening notification with what the day added up to. It is a local
 * notification (nothing leaves the device) and stays off until the person
 * switches it on.
 *
 * What it says comes from what was recorded when it was scheduled, and it is
 * scheduled again whenever the person records something or opens the app, so
 * the figures are the ones they last saw. When the next evening is tomorrow's,
 * it says nothing about figures it cannot know yet.
 */
@Injectable({ providedIn: 'root' })
export class DailySummaryService {
  private readonly offline = inject(OfflineStorageService);
  private readonly expenses = inject(ExpenseService);
  private readonly profile = inject(ProfileService);
  private readonly token = inject(TokenService);
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);
  private sub?: Subscription;
  private started = false;

  /** Local notifications only exist on the phone's own apps. */
  get supported(): boolean {
    return Capacitor.getPlatform() === 'android';
  }

  private key(): string {
    return `madarflow.daily-summary.v1.${String(this.token.getUserId() ?? '')}`;
  }

  settings(): DailySummarySettings {
    try {
      const raw = JSON.parse(localStorage.getItem(this.key()) ?? 'null');
      if (raw && typeof raw === 'object') {
        return {
          enabled: raw.enabled === true,
          hour: Number.isInteger(raw.hour) && raw.hour >= 0 && raw.hour <= 23 ? raw.hour : DEFAULTS.hour,
        };
      }
    } catch {
      /* unreadable: start from the defaults */
    }
    return { ...DEFAULTS };
  }

  /** Switches it on or off. Returns false when the phone's notification permission was refused. */
  async configure(next: DailySummarySettings): Promise<boolean> {
    if (next.enabled && this.supported) {
      let perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') return false;
    }
    try {
      localStorage.setItem(this.key(), JSON.stringify(next));
    } catch {
      /* storage unavailable: it just will not remember */
    }
    await this.refresh();
    return true;
  }

  /** Starts following the person's day. Safe to call more than once. */
  start(): void {
    if (this.started || !this.supported) return;
    this.started = true;
    this.sub = this.expenses.expenseReconciled$.pipe(debounceTime(2000)).subscribe(() => void this.refresh());
    void App.addListener('resume', () => void this.refresh());
    void LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
      if (a.notification.extra?.routeKey === ROUTE_KEY) void this.router.navigateByUrl('/transactions');
    });
    void this.refresh();
  }

  stop(): void {
    this.sub?.unsubscribe();
    this.sub = undefined;
    this.started = false;
  }

  /** Puts the next evening's notification in place (or removes it when switched off). */
  async refresh(): Promise<void> {
    if (!this.supported || !this.token.getUserId()) return;
    try {
      await LocalNotifications.cancel({ notifications: [{ id: NOTIFICATION_ID }] });
      const s = this.settings();
      if (!s.enabled) return;
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') return;
      await LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: this.translate.instant('SUMMARY.CHANNEL'),
        description: this.translate.instant('SUMMARY.CHANNEL_DESC'),
        importance: 3,
        visibility: 1,
      });
      const { at, today } = nextSummaryTime(new Date(), s.hour);
      await LocalNotifications.schedule({
        notifications: [
          {
            id: NOTIFICATION_ID,
            title: BRAND.productName,
            body: today ? await this.todayBody() : this.translate.instant('SUMMARY.GENERIC'),
            channelId: CHANNEL_ID,
            smallIcon: 'ic_stat_notification',
            schedule: { at, allowWhileIdle: true },
            // A few minutes either way is fine; an exact alarm would need a permission the app does not ask for.
            isExactNotification: false,
            autoCancel: true,
            extra: { routeKey: ROUTE_KEY },
          },
        ],
      });
    } catch {
      console.warn('[Summary] Unable to schedule the daily summary');
    }
  }

  private async todayBody(): Promise<string> {
    const [expenses, categories] = await Promise.all([
      firstValueFrom(this.offline.getEntities<any>('expense')),
      firstValueFrom(this.offline.getEntities<any>('category')),
    ]);
    const s = buildDaySummary(expenses, categories, new Date(), this.translate.instant('EXPORT.UNCATEGORIZED'));
    const currency = this.profile.getProfile()?.currency ?? '';
    const money = (n: number) =>
      `${new Intl.NumberFormat(this.translate.currentLang || undefined, { maximumFractionDigits: 2 }).format(n)}${currency ? ' ' + currency : ''}`;
    if (!s.count) return this.translate.instant('SUMMARY.NOTHING');
    if (!s.expense) return this.translate.instant('SUMMARY.INCOME_ONLY', { count: s.count, income: money(s.income) });
    const top = s.topCategory ? this.translate.instant('SUMMARY.TOP', { name: s.topCategory.name }) : '';
    return this.translate.instant('SUMMARY.BODY', { count: s.count, expense: money(s.expense), top });
  }
}
