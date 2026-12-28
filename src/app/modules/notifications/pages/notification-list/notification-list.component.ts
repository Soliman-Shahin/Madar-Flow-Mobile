import { NotificationTextPipe } from 'src/app/shared/pipes/notification-text.pipe';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NotificationService } from 'src/app/core/services/notification.service';
import {
  AppNotification,
  notificationTypePresentation,
} from 'src/app/core/models/app-notification.model';
import { Subscription } from 'rxjs';
import { shouldOpenSyncConflict } from '../notification-detail/notification-detail.component';
import { SkeletonBlockComponent } from 'src/app/shared/ui/skeleton-block/skeleton-block.component';

/** Where an unread notification sends the person to deal with it. */
export interface NotificationAction {
  label: string;
  url: string;
}

/** The card on top stays short: the rest wait in the list below. */
const MAX_PENDING = 3;

@Component({
  selector: 'app-notification-list',
  standalone: true,
  imports: [
    CommonModule,
    IonicModule,
    RouterModule,
    TranslateModule,
    SkeletonBlockComponent,
    NotificationTextPipe,
  ],
  templateUrl: './notification-list.component.html',
  styleUrls: ['./notification-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationListComponent implements OnInit, OnDestroy {
  notifications: AppNotification[] = [];
  loading = true;
  error = false;
  markAllError = false;
  /** Unread ones with something to do, then everything else. */
  pending: { item: AppNotification; action: NotificationAction }[] = [];
  rest: AppNotification[] = [];
  private stateSubscription?: Subscription;
  constructor(
    public service: NotificationService,
    private cdr: ChangeDetectorRef,
    private translate: TranslateService,
    private router: Router
  ) {}

  get hasUnread(): boolean {
    return this.notifications.some((item) => !item.isRead);
  }

  /** Time for today, short date otherwise; Western digits in both languages. */
  timeLabel(value: string | Date | undefined): string {
    if (!value) return '';
    const date = new Date(value);
    if (isNaN(date.getTime())) return '';
    const lang = this.translate.currentLang || 'en';
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    return new Intl.DateTimeFormat(lang, {
      ...(sameDay
        ? { hour: 'numeric', minute: '2-digit' }
        : {
            day: 'numeric',
            month: 'short',
            ...(date.getFullYear() !== now.getFullYear()
              ? { year: 'numeric' }
              : {}),
          }),
      numberingSystem: 'latn',
    }).format(date);
  }
  ngOnInit(): void {
    this.stateSubscription = this.service.notifications$.subscribe((items) => {
      this.notifications = items;
      if (items.length) this.loading = false;
      this.split();
      this.cdr.markForCheck();
    });
    this.load();
  }
  ngOnDestroy(): void {
    this.stateSubscription?.unsubscribe();
  }
  load(force = false, event?: any): void {
    this.loading = this.notifications.length === 0;
    this.error = false;
    this.service.load(force).subscribe({
      next: (items) => {
        this.notifications = items;
        this.split();
        this.loading = false;
        event?.target?.complete();
        this.cdr.markForCheck();
      },
      error: () => {
        this.loading = false;
        // A failed refresh keeps what is already on screen.
        this.error = this.notifications.length === 0;
        event?.target?.complete();
        this.cdr.markForCheck();
      },
    });
  }
  loadMore(event: any): void {
    this.service.loadMore().subscribe({
      next: (items) => {
        this.notifications = items;
        this.split();
        event?.target?.complete();
        this.cdr.markForCheck();
      },
      error: () => {
        event?.target?.complete();
        this.cdr.markForCheck();
      },
    });
  }
  markAllRead(): void {
    this.markAllError = false;
    this.service.markAllRead().subscribe({
      error: () => {
        this.markAllError = true;
        this.cdr.markForCheck();
      },
    });
  }
  private split(): void {
    this.pending = [];
    this.rest = [];
    for (const item of this.notifications) {
      const action = item.isRead ? null : this.actionFor(item);
      if (action && this.pending.length < MAX_PENDING) this.pending.push({ item, action });
      else this.rest.push(item);
    }
  }
  actionFor(item: AppNotification): NotificationAction | null {
    switch (item.event) {
      case 'security.new_login':
      case 'security.session_limit':
        return { label: 'MOBILE_UI.REVIEW_DEVICES', url: '/settings/sessions' };
      case 'subscription.expiring':
        return { label: 'MOBILE_UI.VIEW_SUBSCRIPTION', url: '/subscription' };
      case 'sync.repeated_failure':
        return { label: 'MOBILE_UI.OPEN_SYNC', url: '/settings/sync' };
      default:
        return shouldOpenSyncConflict(item) ? { label: 'SYNC.REVIEW_CONFLICT', url: '/settings/conflicts' } : null;
    }
  }
  act(item: AppNotification, action: NotificationAction): void {
    this.markRead(item);
    void this.router.navigateByUrl(action.url);
  }
  markRead(item: AppNotification): void {
    if (!item.isRead)
      this.service.markRead(item.id).subscribe({ error: () => undefined });
  }
  trackById(_: number, item: AppNotification): string {
    return item.id;
  }
  iconFor(type: AppNotification['type'], event?: string): string {
    // Sign-in events are security notes, not warnings.
    if (event?.startsWith('security.')) return 'shield-checkmark-outline';
    return notificationTypePresentation(type).icon;
  }
  toneFor(type: AppNotification['type']): string {
    return notificationTypePresentation(type).tone;
  }
}
