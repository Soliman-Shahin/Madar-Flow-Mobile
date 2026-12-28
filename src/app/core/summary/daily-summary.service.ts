import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { TranslateService } from '@ngx-translate/core';
import { Subscription, debounceTime, firstValueFrom } from 'rxjs';
import { BRAND } from 'src/app/config/brand.config';
import { LaunchActionService } from 'src/app/core/launch/launch-action.service';
import { clearLocalNotifications } from 'src/app/core/notifications/clear-local';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { buildDaySummary, nextSummaryTime } from './day-summary';
import { moneyDecimals } from 'src/app/shared/utils/currencies';

export interface DailySummarySettings {
  enabled: boolean;
  /** Hour of day, 0-23, local time. */
  hour: number;
}

const DEFAULTS: DailySummarySettings = { enabled: false, hour: 21 };
/** The phone may deliver it up to an hour late, so the last choice is 10 pm: it never slips into the next day. */
const LAST_HOUR = 22;
const NOTIFICATION_ID = 91001;
// Private on the lock screen: the body has the day's spending in it. (A channel's
// visibility cannot be changed once created, hence a new id.)
const CHANNEL_ID = 'madar_flow_daily_summary_private';
/** The first version of the channel, which showed the amounts on a locked screen; removed so it is not listed twice. */
const LEGACY_CHANNEL_ID = 'madar_flow_daily_summary';
const ROUTE_KEY = 'daily-summary';
const ICON_COLOR = '#2e6fe0';
const ADD_ACTION = 'add';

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
  private readonly launchAction = inject(LaunchActionService);
  private sub?: Subscription;
  private listeners: PluginListenerHandle[] = [];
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
          hour: Number.isInteger(raw.hour) && raw.hour >= 0 ? Math.min(raw.hour, LAST_HOUR) : DEFAULTS.hour,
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
    void App.addListener('resume', () => void this.refresh()).then((h) => this.keep(h));
    void LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
      if (a.notification.extra?.routeKey !== ROUTE_KEY) return;
      // the add form waits for the app lock, like the home-screen widget's buttons
      if (a.actionId === ADD_ACTION) void this.launchAction.accept('expense');
      else void this.router.navigateByUrl('/transactions');
    }).then((h) => this.keep(h));
    void this.refresh();
  }

  /** Signed out: stop following and take down a notification that holds this person's figures. */
  stop(): void {
    this.sub?.unsubscribe();
    this.sub = undefined;
    const gone = this.listeners.splice(0);
    gone.forEach((h) => void h.remove());
    this.started = false;
    if (this.supported) void clearLocalNotifications(NOTIFICATION_ID, 1);
  }

  private keep(handle: PluginListenerHandle): void {
    if (this.started) this.listeners.push(handle);
    else void handle.remove();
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
      await LocalNotifications.deleteChannel({ id: LEGACY_CHANNEL_ID }).catch(() => undefined);
      await LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: this.translate.instant('SUMMARY.CHANNEL'),
        description: this.translate.instant('SUMMARY.CHANNEL_DESC'),
        importance: 3,
        visibility: 0,
      });
      await LocalNotifications.registerActionTypes({
        types: [
          {
            id: ROUTE_KEY,
            actions: [
              { id: ADD_ACTION, title: this.translate.instant('SUMMARY.ADD') },
              { id: 'view', title: this.translate.instant('SUMMARY.VIEW') },
            ],
          },
        ],
      });
      const { at, today } = nextSummaryTime(new Date(), Math.min(s.hour, LAST_HOUR));
      await LocalNotifications.schedule({
        notifications: [
          {
            id: NOTIFICATION_ID,
            ...(today ? await this.todayText() : { title: BRAND.productName, body: this.translate.instant('SUMMARY.GENERIC') }),
            channelId: CHANNEL_ID,
            smallIcon: 'ic_stat_notification',
            iconColor: ICON_COLOR,
            actionTypeId: ROUTE_KEY,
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

  /** The amount is the title, so it reads without opening the notification. */
  private async todayText(): Promise<{ title: string; body: string }> {
    const [expenses, categories] = await Promise.all([
      firstValueFrom(this.offline.getEntities<any>('expense')),
      firstValueFrom(this.offline.getEntities<any>('category')),
    ]);
    const s = buildDaySummary(expenses, categories, new Date(), this.translate.instant('EXPORT.UNCATEGORIZED'));
    const currency = this.profile.getProfile()?.currency ?? '';
    const money = (n: number) =>
      `${new Intl.NumberFormat(this.translate.currentLang || undefined, { maximumFractionDigits: moneyDecimals(currency) }).format(n)}${currency ? ' ' + currency : ''}`;
    if (!s.count) return { title: BRAND.productName, body: this.translate.instant('SUMMARY.NOTHING') };
    const count = this.countText(s.count);
    if (!s.expense) return { title: this.translate.instant('SUMMARY.INCOME_TITLE', { income: money(s.income) }), body: count };
    const top = s.topCategory ? this.translate.instant('SUMMARY.TOP', { name: s.topCategory.name }) : '';
    return { title: this.translate.instant('SUMMARY.TITLE', { expense: money(s.expense) }), body: `${count}${top}` };
  }

  private countText(count: number): string {
    // Arabic counts change the noun: one, two, a few, many
    const form = new Intl.PluralRules(this.translate.currentLang || 'en').select(count);
    return this.translate.instant(`SUMMARY.COUNT_${form === 'zero' ? 'OTHER' : form.toUpperCase()}`, { count });
  }
}
