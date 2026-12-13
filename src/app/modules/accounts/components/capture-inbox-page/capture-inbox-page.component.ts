import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { AccountService } from 'src/app/core/accounts/account.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { AlertController, IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { RouterLink } from '@angular/router';
import { CaptureNativeService } from 'src/app/core/capture/capture-native.service';
import { CaptureConsentComponent } from '../capture-consent/capture-consent.component';
import { MerchantCategoryService } from 'src/app/core/capture/merchant-category.service';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { CaptureItem } from 'src/app/core/capture/capture.types';
import { ExpenseFormComponent } from 'src/app/home/components/expense-form/expense-form.component';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';

/** Detected payments waiting for the person: accept (opens the form to pick a category) or dismiss. */
@Component({
  selector: 'app-capture-inbox-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink, AsyncPipe],
  template: `
    <ion-content class="ion-padding">
      <p class="ion-text-wrap" role="note">{{ 'CAPTURE.INTRO' | translate }}</p>
      @if (native.setup$ | async; as setup) {
        @if (setup.state !== 'unsupported') {
          <ion-card [color]="setup.state === 'ready' ? 'success' : undefined" role="status">
            <ion-card-header>
              <ion-card-subtitle>{{ 'CAPTURE.NOTIF_BETA' | translate }}</ion-card-subtitle>
              <ion-card-title>{{ ('CAPTURE.STATE_' + setup.state.toUpperCase() + '_TITLE') | translate }}</ion-card-title>
            </ion-card-header>
            <ion-card-content>
              {{ ('CAPTURE.STATE_' + setup.state.toUpperCase() + '_BODY') | translate: { count: setup.apps } }}
              @switch (setup.state) {
                @case ('off') {
                  <ion-button fill="clear" (click)="enableNotifications()">{{ 'CAPTURE.NOTIF_ENABLE' | translate }}</ion-button>
                }
                @case ('needsAccess') {
                  <ion-button fill="clear" (click)="openAccess()">{{ 'CAPTURE.OPEN_ACCESS' | translate }}</ion-button>
                }
                @case ('needsApps') {
                  <ion-button fill="clear" routerLink="/accounts/capture-apps">{{ 'CAPTURE.APPS_TITLE' | translate }}</ion-button>
                }
                @case ('ready') {
                  <ion-button fill="clear" routerLink="/accounts/capture-apps">{{ 'CAPTURE.APPS_TITLE' | translate }}</ion-button>
                }
              }
            </ion-card-content>
          </ion-card>
        }
      }
      <ion-list lines="full">
        @for (c of items; track c.id) {
          <ion-item class="ion-text-wrap">
            <ion-icon slot="start" [name]="c.type === 'income' ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline'" [color]="c.type === 'income' ? 'success' : 'danger'" aria-hidden="true"></ion-icon>
            <ion-label>
              <h2>{{ c.title || ('CAPTURE.UNTITLED' | translate) }}</h2>
              <p dir="ltr" class="ion-text-start">{{ c.type === 'income' ? '+' : '-' }}{{ c.amount }} {{ c.currency }} · {{ c.occurredAt.slice(0, 16).replace('T', ' ') }}</p>
              @if (c.last4 && !c.accountId) {
                <ion-button fill="clear" size="small" class="ion-no-padding" (click)="linkAccount(c)">{{ 'CAPTURE.LINK' | translate: { last4: c.last4 } }}</ion-button>
              }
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
  private readonly merchants = inject(MerchantCategoryService);
  private readonly accounts = inject(AccountService);
  private readonly transfers = inject(TransferService);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslateService);
  readonly native = inject(CaptureNativeService);
  private sub?: Subscription;
  items: CaptureItem[] = [];

  async ngOnInit(): Promise<void> {
    void this.native.refreshSetup();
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
    const suggested = await this.merchants.suggest(c.title);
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
          category: suggested ?? undefined,
        },
        onClose: () => modal.dismiss(),
      },
    });
    await modal.present();
    const result = await modal.onDidDismiss();
    if (result.role === 'confirm') {
      // remember the category the person finally chose for this merchant
      const chosen = (result.data as { category?: { _id?: string } | string } | undefined)?.category;
      await this.merchants.learn(c.title, typeof chosen === 'string' ? chosen : chosen?._id);
      await this.inbox.resolve(c.id, 'accepted');
    }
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

  /**
   * Links the card or account digits in a message to one of the person's
   * accounts (or a new one), so the person never has to type the digits.
   * Returns the chosen account id, or null when they back out.
   */
  async linkAccount(c: CaptureItem): Promise<string | null> {
    if (!c.last4) return null;
    const list = this.accounts.accounts.length ? this.accounts.accounts : await this.accounts.load();
    const options = list.filter((a) => !a.deleted && !a.isArchived && a.currency === c.currency);
    const chosen = await new Promise<string | null>(async (resolve) => {
      const alert = await this.alerts.create({
        header: this.t.instant('CAPTURE.LINK_TITLE', { last4: c.last4 }),
        inputs: [
          ...options.map((a) => ({ type: 'radio' as const, label: a.name, value: a.id })),
          { type: 'radio' as const, label: this.t.instant('CAPTURE.LINK_NEW'), value: '__new__', checked: options.length === 0 },
        ],
        buttons: [
          { text: this.t.instant('COMMON.CANCEL'), role: 'cancel', handler: () => resolve(null) },
          { text: this.t.instant('COMMON.OK'), handler: (v: string) => resolve(v ?? null) },
        ],
      });
      alert.onDidDismiss().then(() => resolve(null));
      await alert.present();
    });
    if (!chosen) return null;
    let account = options.find((a) => a.id === chosen);
    if (account) {
      const last4 = [...new Set([...(account.matchHints?.last4 ?? []), c.last4])].slice(0, 10);
      account = await this.accounts.save({ ...account, id: account.id, matchHints: { ...account.matchHints, last4 } });
    } else {
      const bank = (c.sender ?? '').split(' ')[0];
      account = await this.accounts.save({
        name: bank || this.t.instant('ACCOUNTS.KIND.BANK'),
        kind: 'bank',
        currency: c.currency,
        openingBalance: 0,
        matchHints: { last4: [c.last4] },
      });
    }
    await this.inbox.linkLast4(c.last4, c.currency, account.id);
    return account.id;
  }

  /**
   * A cash withdrawal moves money from the bank account to the cash account; it
   * is not spending. It needs both accounts. A missing bank account is linked
   * from the message, and a missing cash account is created in one tap; when
   * the choice is unclear the person is asked instead of the app guessing.
   */
  async recordWithdrawal(c: CaptureItem): Promise<void> {
    let fromId: string | null | undefined = c.accountId;
    if (!fromId) fromId = await this.linkAccount(c);
    if (!fromId) return;
    const list = this.accounts.accounts.length ? this.accounts.accounts : await this.accounts.load();
    const live = list.filter((a) => !a.deleted && !a.isArchived && a.currency === c.currency);
    const from = live.find((a) => a.id === fromId);
    if (!from) return;
    let cash = live.filter((a) => a.kind === 'cash' && a.id !== from.id);
    if (cash.length === 0) {
      const create = await new Promise<boolean>(async (resolve) => {
        const alert = await this.alerts.create({
          header: this.t.instant('CAPTURE.ATM_NEEDS_TITLE'),
          message: this.t.instant('CAPTURE.ATM_CREATE_CASH'),
          buttons: [
            { text: this.t.instant('COMMON.CANCEL'), role: 'cancel', handler: () => resolve(false) },
            { text: this.t.instant('ACCOUNTS.CASH_TIP_ACTION'), handler: () => resolve(true) },
          ],
        });
        alert.onDidDismiss().then(() => resolve(false));
        await alert.present();
      });
      if (!create) return;
      const made = await this.accounts.save({ name: this.t.instant('ACCOUNTS.KIND.CASH'), kind: 'cash', currency: c.currency, openingBalance: 0 });
      cash = [made];
    }
    if (cash.length !== 1) {
      const alert = await this.alerts.create({
        header: this.t.instant('CAPTURE.ATM_NEEDS_TITLE'),
        message: this.t.instant('CAPTURE.ATM_NEEDS_CASH'),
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
