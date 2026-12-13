import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { AccountService } from 'src/app/core/accounts/account.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { AlertController, IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { RouterLink } from '@angular/router';
import { CaptureNativeService } from 'src/app/core/capture/capture-native.service';
import { CaptureConsentComponent } from '../capture-consent/capture-consent.component';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { CaptureItem } from 'src/app/core/capture/capture.types';
import { ExpenseFormComponent } from 'src/app/home/components/expense-form/expense-form.component';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';

/** Detected payments waiting for the person: accept (opens the form to pick a category) or dismiss. */
@Component({
  selector: 'app-capture-inbox-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink],
  template: `
    <ion-content class="ion-padding">
      <p class="ion-text-wrap" role="note">{{ 'CAPTURE.INTRO' | translate }}</p>
      @if (native.notificationsAvailable) {
        <ion-card>
          <ion-card-content>
            {{ 'CAPTURE.NOTIF_CARD' | translate }}
            <ion-button fill="clear" (click)="enableNotifications()">{{ 'CAPTURE.NOTIF_ENABLE' | translate }}</ion-button>
            <ion-button fill="clear" routerLink="/accounts/capture-apps">{{ 'CAPTURE.APPS_TITLE' | translate }}</ion-button>
          </ion-card-content>
        </ion-card>
      }
      <ion-list lines="full">
        @for (c of items; track c.id) {
          <ion-item class="ion-text-wrap">
            <ion-icon slot="start" [name]="c.type === 'income' ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'" [color]="c.type === 'income' ? 'success' : 'danger'" aria-hidden="true"></ion-icon>
            <ion-label>
              <h2>{{ c.title || ('CAPTURE.UNTITLED' | translate) }}</h2>
              <p dir="ltr" class="ion-text-start">{{ c.type === 'income' ? '+' : '-' }}{{ c.amount }} {{ c.currency }} · {{ c.occurredAt.slice(0, 16).replace('T', ' ') }}</p>
            </ion-label>
            @if (c.kind !== 'atm') {
            <ion-button slot="end" fill="solid" size="small" (click)="accept(c)" [attr.aria-label]="('CAPTURE.ACCEPT' | translate) + ': ' + (c.title || ('CAPTURE.UNTITLED' | translate))">{{ 'CAPTURE.ACCEPT' | translate }}</ion-button>
            } @else {
            <ion-button slot="end" fill="solid" size="small" (click)="recordWithdrawal(c)">{{ 'CAPTURE.ATM_ACCEPT' | translate }}</ion-button>
            }
            <ion-button slot="end" fill="clear" size="small" color="medium" (click)="dismiss(c)" [attr.aria-label]="('CAPTURE.DISMISS' | translate) + ': ' + (c.title || ('CAPTURE.UNTITLED' | translate))">{{ 'CAPTURE.DISMISS' | translate }}</ion-button>
          </ion-item>
        } @empty {
          <p class="ion-text-center ion-padding">{{ 'CAPTURE.EMPTY' | translate }}</p>
        }
      </ion-list>
    </ion-content>
  `,
})
export class CaptureInboxPageComponent implements OnInit, OnDestroy {
  private readonly inbox = inject(CaptureInboxService);
  private readonly modal = inject(ModalController);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly accounts = inject(AccountService);
  private readonly transfers = inject(TransferService);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslateService);
  readonly native = inject(CaptureNativeService);
  private sub?: Subscription;
  items: CaptureItem[] = [];

  async ngOnInit(): Promise<void> {
    this.sub = this.inbox.pending$.subscribe((list) => {
      this.items = list;
      this.cdr.markForCheck();
    });
    await this.inbox.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  dismiss(c: CaptureItem): Promise<void> {
    return this.inbox.resolve(c.id, 'dismissed');
  }

  async accept(c: CaptureItem): Promise<void> {
    const modal = await this.modal.create({
      component: ExpenseFormComponent,
      ...ledgerFormSheet(),
      componentProps: {
        prefill: {
          amount: c.amount,
          description: c.title,
          date: c.occurredAt,
          accountId: c.accountId ?? null,
          type: c.type,
          source: c.origin === 'share' || c.origin === 'shortcut' ? 'manual' : c.origin,
          captureRef: c.fingerprint,
        },
        onClose: () => modal.dismiss(),
      },
    });
    await modal.present();
    const result = await modal.onDidDismiss();
    if (result.role === 'confirm') await this.inbox.resolve(c.id, 'accepted');
  }

  async enableNotifications(): Promise<void> {
    const sheet = await this.modal.create({ component: CaptureConsentComponent, breakpoints: [0, 0.8], initialBreakpoint: 0.8, backdropDismiss: false });
    await sheet.present();
    const { role } = await sheet.onDidDismiss();
    if (role === 'confirm') await this.native.enableNotifications();
  }

  /**
   * A cash withdrawal moves money from the bank account to the cash account; it
   * is not spending. It needs both accounts, so when either cannot be told
   * apart the person is asked instead of the app guessing.
   */
  async recordWithdrawal(c: CaptureItem): Promise<void> {
    const list = this.accounts.accounts.length ? this.accounts.accounts : await this.accounts.load();
    const live = list.filter((a) => !a.deleted && !a.isArchived && a.currency === c.currency);
    const from = live.find((a) => a.id === c.accountId);
    const cash = live.filter((a) => a.kind === 'cash' && a.id !== from?.id);
    if (!from || cash.length !== 1) {
      const alert = await this.alerts.create({
        header: this.t.instant('CAPTURE.ATM_NEEDS_TITLE'),
        message: this.t.instant(!from ? 'CAPTURE.ATM_NEEDS_BANK' : 'CAPTURE.ATM_NEEDS_CASH'),
        buttons: [{ text: this.t.instant('COMMON.OK'), role: 'cancel' }],
      });
      await alert.present();
      return;
    }
    await this.transfers.create({
      fromAccountId: from.id,
      toAccountId: cash[0].id,
      amount: c.amount,
      currency: c.currency,
      date: c.occurredAt,
      source: 'atm',
      captureRef: c.fingerprint,
    });
    await this.inbox.resolve(c.id, 'accepted');
  }
}
