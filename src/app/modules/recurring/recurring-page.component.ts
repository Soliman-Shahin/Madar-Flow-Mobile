import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { IonicModule } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { RecurringItem, daysUntil } from 'src/app/core/recurring/recurring-detect';
import { RecurringService } from 'src/app/core/recurring/recurring.service';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ToastService } from 'src/app/shared/services/toast.service';

/** Payments that come back every month, found from what the person recorded. */
@Component({
  selector: 'app-recurring-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule],
  styleUrls: ['../accounts/accounts.shared.scss'],
  template: `
    <ion-header mode="ios" class="mf-page-header" translucent="false">
      <ion-toolbar class="title-toolbar">
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/accounts" [text]="''"></ion-back-button>
        </ion-buttons>
        <ion-title>
          <div class="header-title-container">
            <span class="main-title">{{ 'RECURRING.TITLE' | translate }}</span>
            <span class="sub-title">{{ 'RECURRING.SUB' | translate }}</span>
          </div>
        </ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content [fullscreen]="true" class="ac">
      <div class="ac__body">
        @if (service.supported) {
          <section class="ac__banner">
            <h2>{{ 'RECURRING.REMIND_TITLE' | translate }}</h2>
            <p>{{ 'RECURRING.REMIND_DESC' | translate }}</p>
            <label class="ac__switch">
              <span>{{ 'RECURRING.REMIND_TOGGLE' | translate }}</span>
              <ion-toggle color="primary" [checked]="remind" (ionChange)="setRemind($event.detail.checked)"></ion-toggle>
            </label>
          </section>
        }
        @if (loaded && !items.length) {
          <section class="mf-empty">
            <ion-icon class="mf-empty__icon" name="repeat-outline" aria-hidden="true"></ion-icon>
            <h2 class="mf-empty__title">{{ 'RECURRING.EMPTY_TITLE' | translate }}</h2>
            <p class="mf-empty__hint">{{ 'RECURRING.EMPTY' | translate }}</p>
          </section>
        } @else {
          <ul class="ac__list">
            @for (i of items; track i.key) {
              <li>
                <div class="ac__row" role="group" [attr.aria-label]="i.label">
                  <span class="ac__text">
                    <span class="ac__name">{{ i.label }}</span>
                    <span class="ac__sub">{{ dueText(i) }}</span>
                  </span>
                  <span class="ac__amount" dir="ltr">{{ num(i.amount) }}<small>{{ currency }}</small></span>
                </div>
                <div class="ac__actions">
                  <button type="button" (click)="notRecurring(i)">{{ 'RECURRING.NOT' | translate }}</button>
                </div>
              </li>
            }
          </ul>
          <p class="ac__note">{{ 'RECURRING.HINT' | translate }}</p>
        }
      </div>
    </ion-content>
  `,
})
export class RecurringPageComponent implements OnInit, OnDestroy {
  readonly service = inject(RecurringService);
  private readonly profile = inject(ProfileService);
  private readonly t = inject(TranslateService);
  private readonly toast = inject(ToastService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;

  items: RecurringItem[] = [];
  loaded = false;
  remind = this.service.remindersOn();
  currency = '';

  ngOnInit(): void {
    this.currency = this.profile.getProfile()?.currency ?? '';
    this.sub = this.service.items$.subscribe((list) => {
      this.items = list;
      this.cdr.markForCheck();
    });
    void this.service.refresh().then(() => {
      this.loaded = true;
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  num(n: number): string {
    return new Intl.NumberFormat(this.t.currentLang || undefined, { maximumFractionDigits: 2 }).format(n);
  }

  dueText(i: RecurringItem): string {
    const d = daysUntil(i.next);
    if (d < 0) return this.t.instant('RECURRING.LATE', { n: -d });
    if (d === 0) return this.t.instant('RECURRING.TODAY');
    if (d === 1) return this.t.instant('RECURRING.TOMORROW');
    return this.t.instant('RECURRING.IN_DAYS', { n: d });
  }

  async setRemind(on: boolean): Promise<void> {
    const ok = await this.service.setReminders(on);
    this.remind = ok && on;
    if (!ok) this.toast.presentErrorToast('bottom', this.t.instant('SUMMARY.PERMISSION_DENIED'));
    this.cdr.markForCheck();
  }

  async notRecurring(i: RecurringItem): Promise<void> {
    await this.service.dismiss(i.key);
  }
}
