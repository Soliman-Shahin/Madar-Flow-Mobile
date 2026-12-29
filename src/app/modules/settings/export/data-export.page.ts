import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { IonicModule } from '@ionic/angular';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PlanService } from 'src/app/core/services/plan.service';
import { Permission, PlanSlug } from 'src/app/shared/models/plan.model';
import { ToastService } from 'src/app/shared/services/toast.service';
import { UpgradePromptComponent } from 'src/app/shared/components/upgrade-prompt/upgrade-prompt.component';
import {
  DataExportService,
  ExportFormat,
  NothingToExportError,
} from './data-export.service';
import { ExportPeriod } from './export-data.util';

@Component({
  selector: 'app-data-export',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterModule, UpgradePromptComponent],
  styleUrls: ['data-export.page.scss'],
  template: `
    <ion-header mode="ios" class="settings-header" translucent="false">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button
            routerLink="/settings/list"
            class="modern-back-btn"
            [attr.aria-label]="'COMMON.BACK' | translate"
          >
            <ion-icon name="chevron-back"></ion-icon>
          </ion-button>
        </ion-buttons>
        <ion-title>{{ 'EXPORT.TITLE' | translate }}</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="settings-content" [fullscreen]="true">
      <div class="settings-container mf-export">
        @if (!allowed) {
        <app-upgrade-prompt
          title="SUBSCRIPTION.FEATURE_LOCKED"
          message="EXPORT.LOCKED_MSG"
          icon="download-outline"
          [requiredPlan]="PlanSlug.PRO"
        ></app-upgrade-prompt>
        }

        <h2 class="section-label" id="ex-format">{{ 'EXPORT.FORMAT' | translate }}</h2>
        <div class="ex-formats" role="group" aria-labelledby="ex-format">
          @for (opt of formats; track opt.value) {
          <button
            type="button"
            class="ex-format"
            [attr.aria-pressed]="format === opt.value"
            [disabled]="!allowed || !!busy"
            (click)="format = opt.value"
          >
            <ion-icon [name]="opt.icon" aria-hidden="true"></ion-icon>
            <strong>{{ opt.label | translate }}</strong>
            <span>{{ opt.label + '_DESC' | translate }}</span>
          </button>
          }
        </div>

        <h2 class="section-label" id="ex-period">{{ 'EXPORT.PERIOD' | translate }}</h2>
        <div class="ex-periods" role="group" aria-labelledby="ex-period">
          @for (opt of periods; track opt.value) {
          <button
            type="button"
            class="ex-period"
            [attr.aria-pressed]="period === opt.value"
            [disabled]="!allowed || !!busy"
            (click)="onPeriodChange(opt.value)"
          >
            {{ opt.label | translate }}
          </button>
          }
        </div>

        <div class="ex-run">
          <p class="section-note">{{ 'EXPORT.PRIVACY_NOTE' | translate }}</p>
          <ion-button
            expand="block"
            class="ex-run__button"
            [disabled]="!allowed || !!busy"
            [attr.aria-busy]="!!busy"
            (click)="run(format)"
          >
            @if (busy) {
            <span class="mf-orbit" slot="start" aria-hidden="true"></span>
            } @else {
            <ion-icon slot="start" name="download-outline" aria-hidden="true"></ion-icon>
            }
            {{ 'EXPORT.RUN' | translate : { format: format.toUpperCase() } }}
          </ion-button>
        </div>
      </div>
    </ion-content>
  `,
})
export class DataExportPage {
  private readonly planService = inject(PlanService);
  private readonly exporter = inject(DataExportService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly PlanSlug = PlanSlug;
  readonly periods: { value: ExportPeriod; label: string }[] = [
    { value: 'this-month', label: 'EXPORT.PERIOD_THIS_MONTH' },
    { value: 'last-month', label: 'EXPORT.PERIOD_LAST_MONTH' },
    { value: 'last-3-months', label: 'EXPORT.PERIOD_LAST_3_MONTHS' },
    { value: 'this-year', label: 'EXPORT.PERIOD_THIS_YEAR' },
    { value: 'all', label: 'EXPORT.PERIOD_ALL' },
  ];

  readonly formats: { value: ExportFormat; label: string; icon: string }[] = [
    { value: 'pdf', label: 'EXPORT.PDF', icon: 'document-text-outline' },
    { value: 'csv', label: 'EXPORT.CSV', icon: 'grid-outline' },
  ];

  format: ExportFormat = 'pdf';
  period: ExportPeriod = 'this-month';
  allowed = false;
  busy: ExportFormat | null = null;

  constructor() {
    // Follow the plan stream so a late-loading plan unlocks the page too.
    this.planService.currentPlan$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => {
        this.allowed = this.planService.hasKnownPermission(
          Permission.EXPENSE_EXPORT
        );
        this.cdr.markForCheck();
      });
  }

  async ionViewWillEnter(): Promise<void> {
    try {
      await this.planService.getMyPlan();
    } catch {
      /* keep the cached decision when offline */
    }
    this.allowed = this.planService.hasKnownPermission(
      Permission.EXPENSE_EXPORT
    );
    this.cdr.markForCheck();
  }

  onPeriodChange(period: ExportPeriod): void {
    this.period = period;
    this.cdr.markForCheck();
  }

  async run(format: ExportFormat): Promise<void> {
    // Re-check at the moment of action; the UI state is only a convenience.
    if (!this.allowed || this.busy) return;
    this.busy = format;
    this.cdr.markForCheck();
    try {
      const outcome = await this.exporter.export(format, this.period);
      if (outcome !== 'cancelled') {
        void this.toast.presentSuccessToast(
          'bottom',
          this.translate.instant(
            outcome === 'shared' ? 'EXPORT.READY_SHARED' : 'EXPORT.READY_DOWNLOADED'
          )
        );
      }
    } catch (error) {
      const message =
        error instanceof NothingToExportError
          ? 'EXPORT.NOTHING'
          : 'EXPORT.FAILED';
      void this.toast.presentErrorToast(
        'bottom',
        this.translate.instant(message)
      );
    } finally {
      this.busy = null;
      this.cdr.markForCheck();
    }
  }
}
