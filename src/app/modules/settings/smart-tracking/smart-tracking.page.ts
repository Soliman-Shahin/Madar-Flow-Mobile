import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AutoRecordService } from 'src/app/core/capture/auto-record.service';
import { CaptureNativeService } from 'src/app/core/capture/capture-native.service';
import { RecurringService } from 'src/app/core/recurring/recurring.service';
import { DailySummaryService } from 'src/app/core/summary/daily-summary.service';
import { CaptureConsentComponent } from 'src/app/modules/accounts/components/capture-consent/capture-consent.component';
import { ToastService } from 'src/app/shared/services/toast.service';

/**
 * Everything that watches the person's money for them, in one place: reading payment
 * notifications, recording known merchants, the evening summary, repeating-payment reminders.
 */
@Component({
  selector: 'app-smart-tracking-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink, AsyncPipe],
  templateUrl: './smart-tracking.page.html',
  styleUrls: ['./smart-tracking.page.scss'],
})
export class SmartTrackingPage implements OnInit {
  readonly native = inject(CaptureNativeService);
  private readonly auto = inject(AutoRecordService);
  private readonly summary = inject(DailySummaryService);
  private readonly recurring = inject(RecurringService);
  private readonly modal = inject(ModalController);
  private readonly toast = inject(ToastService);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly android = this.summary.supported;
  readonly hours = [18, 19, 20, 21, 22];
  autoOn = this.auto.enabled();
  confirmOn = this.auto.requiresAppConfirmation();
  summaryOn = this.summary.settings().enabled;
  summaryHour = this.summary.settings().hour;
  remindOn = this.recurring.remindersOn();
  busy = false;

  ngOnInit(): void {
    void this.native.refreshSetup();
  }

  hourLabel(h: number): string {
    return new Intl.DateTimeFormat(this.t.currentLang || undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, h, 0));
  }

  setAuto(on: boolean): void {
    this.auto.setEnabled(on);
    this.autoOn = on;
  }

  setConfirm(on: boolean): void {
    this.auto.setRequiresAppConfirmation(on);
    this.confirmOn = on;
  }

  async setSummary(on: boolean, hour: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.summaryOn = on; // follow the switch, so a refusal moves it back
    const ok = await this.summary.configure({ enabled: on, hour });
    this.busy = false;
    if (!ok) this.toast.presentErrorToast('bottom', this.t.instant('SUMMARY.PERMISSION_DENIED'));
    else {
      this.summaryOn = on;
      this.summaryHour = hour;
    }
    if (!ok) this.summaryOn = false;
    this.cdr.markForCheck();
  }

  async setRemind(on: boolean): Promise<void> {
    this.remindOn = on; // follow the switch, so a refusal moves it back
    const ok = await this.recurring.setReminders(on);
    this.remindOn = ok && on;
    if (!ok) this.toast.presentErrorToast('bottom', this.t.instant('SUMMARY.PERMISSION_DENIED'));
    this.cdr.markForCheck();
  }

  openAccess(): Promise<void> {
    return this.native.openAccessSettings();
  }

  async enableNotifications(): Promise<void> {
    const sheet = await this.modal.create({ component: CaptureConsentComponent, breakpoints: [0, 0.8], initialBreakpoint: 0.8, backdropDismiss: false });
    await sheet.present();
    const { role } = await sheet.onDidDismiss();
    if (role === 'confirm') await this.native.enableNotifications();
  }
}
