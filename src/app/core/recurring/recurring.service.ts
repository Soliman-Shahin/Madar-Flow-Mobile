import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Subscription, debounceTime, firstValueFrom } from 'rxjs';
import { BRAND } from 'src/app/config/brand.config';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { RecurringItem, daysUntil, detectRecurring } from './recurring-detect';

const CHANNEL_ID = 'madar_flow_recurring_private';
const ID_BASE = 93000;
const ID_SPAN = 900;
/** How far ahead a reminder is placed. */
const HORIZON_DAYS = 14;
/** The morning hour a reminder arrives. */
const REMIND_HOUR = 9;

/**
 * Payments that repeat monthly, found from what the person has recorded, and an
 * optional reminder the morning before each is due. Everything stays on this phone.
 */
@Injectable({ providedIn: 'root' })
export class RecurringService {
  private readonly offline = inject(OfflineStorageService);
  private readonly expenses = inject(ExpenseService);
  private readonly token = inject(TokenService);
  private readonly translate = inject(TranslateService);
  private readonly profile = inject(ProfileService);
  private readonly subject = new BehaviorSubject<RecurringItem[]>([]);
  readonly items$ = this.subject.asObservable();
  private sub?: Subscription;

  get supported(): boolean {
    return Capacitor.getPlatform() === 'android';
  }

  private key(name: string): string {
    return `madarflow.recurring-${name}.v1.${String(this.token.getUserId() ?? '')}`;
  }

  private dismissed(): Set<string> {
    try {
      const v = JSON.parse(localStorage.getItem(this.key('dismissed')) ?? '[]');
      return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  }

  remindersOn(): boolean {
    return localStorage.getItem(this.key('remind')) === '1';
  }

  async setReminders(on: boolean): Promise<boolean> {
    if (on && this.supported) {
      let perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') return false;
    }
    try {
      if (on) localStorage.setItem(this.key('remind'), '1');
      else localStorage.removeItem(this.key('remind'));
    } catch {
      /* storage unavailable: it just will not remember */
    }
    await this.refresh();
    return true;
  }

  /** The person says this one is not a repeating payment. */
  async dismiss(key: string): Promise<void> {
    const set = this.dismissed();
    set.add(key);
    try {
      localStorage.setItem(this.key('dismissed'), JSON.stringify([...set]));
    } catch {
      /* storage unavailable: it comes back */
    }
    await this.refresh();
  }

  start(): void {
    if (this.sub) return;
    this.sub = this.expenses.expenseReconciled$.pipe(debounceTime(3000)).subscribe(() => void this.refresh());
    void this.refresh();
  }

  stop(): void {
    this.sub?.unsubscribe();
    this.sub = undefined;
    this.subject.next([]);
    // by the id range, not by a list kept in memory: that list is gone after a restart
    void this.cancelAll();
  }

  /** Takes down every reminder this feature placed, whatever happened to the app since. */
  private async cancelAll(): Promise<void> {
    if (!this.supported) return;
    try {
      const { notifications } = await LocalNotifications.getPending();
      const mine = notifications.filter((n) => n.id >= ID_BASE && n.id < ID_BASE + ID_SPAN);
      if (mine.length) await LocalNotifications.cancel({ notifications: mine.map((n) => ({ id: n.id })) });
    } catch {
      /* nothing to take down */
    }
  }

  /** Finds the repeating payments again and puts the reminders in place. */
  async refresh(now: Date = new Date()): Promise<RecurringItem[]> {
    if (!this.token.getUserId()) return [];
    const [expenses, categories] = await Promise.all([
      firstValueFrom(this.offline.getEntities<any>('expense')),
      firstValueFrom(this.offline.getEntities<any>('category')),
    ]);
    const items = detectRecurring(expenses, categories, now, this.dismissed());
    this.subject.next(items);
    await this.remind(items, now);
    return items;
  }

  private async remind(items: RecurringItem[], now: Date): Promise<void> {
    if (!this.supported) return;
    try {
      const owner = this.token.getUserId();
      await this.cancelAll();
      if (!this.remindersOn()) return;
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') return;
      const due = items
        .map((i) => ({ i, at: dayBefore(i.next) }))
        .filter(({ i, at }) => daysUntil(i.next, now) <= HORIZON_DAYS && at.getTime() > now.getTime());
      if (!due.length) return;
      await LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: this.translate.instant('RECURRING.CHANNEL'),
        description: this.translate.instant('RECURRING.CHANNEL_DESC'),
        importance: 3,
        visibility: 0,
      });
      const currency = this.profile.getProfile()?.currency ?? '';
      const money = (n: number) => `${new Intl.NumberFormat(this.translate.currentLang || undefined, { maximumFractionDigits: 2 }).format(n)}${currency ? ' ' + currency : ''}`;
      const notifications = due.map(({ i, at }, n) => ({
        id: ID_BASE + (n % ID_SPAN),
        title: BRAND.productName,
        body: this.translate.instant('RECURRING.REMINDER', { name: i.label, amount: money(i.amount) }),
        channelId: CHANNEL_ID,
        smallIcon: 'ic_stat_notification',
        schedule: { at, allowWhileIdle: true },
        isExactNotification: false,
        autoCancel: true,
        extra: { routeKey: 'recurring' },
      }));
      // signed out, or someone else signed in, while this was being worked out: place nothing
      if (!this.sub || this.token.getUserId() !== owner) return;
      await LocalNotifications.schedule({ notifications });
    } catch {
      console.warn('[Recurring] Unable to place the reminders');
    }
  }
}

/** 9 in the morning, the day before the payment. */
function dayBefore(iso: string): Date {
  const d = new Date(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, REMIND_HOUR, 0, 0, 0);
}
