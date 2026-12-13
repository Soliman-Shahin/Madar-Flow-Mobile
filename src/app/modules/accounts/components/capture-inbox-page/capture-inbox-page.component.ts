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
import { firstValueFrom } from 'rxjs';
import { IncomeLinksService } from 'src/app/core/accounts/income-links.service';
import { IncomeSource, matchIncome } from 'src/app/core/accounts/income-match';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { CaptureItem } from 'src/app/core/capture/capture.types';
import { findTransferPairs, TransferPair } from 'src/app/core/capture/transfer-pairs';
import { TransferFormComponent, TransferFormResult } from '../transfer-form/transfer-form.component';
import { ExpenseFormComponent } from 'src/app/home/components/expense-form/expense-form.component';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';

/** Detected payments waiting for the person: accept (opens the form to pick a category) or dismiss. */
@Component({
  selector: 'app-capture-inbox-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink, AsyncPipe],
  styleUrls: ['../../accounts.shared.scss'],
  template: `
    <ion-header mode="ios" class="mf-page-header" translucent="false">
      <ion-toolbar class="title-toolbar">
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/accounts" [text]="''"></ion-back-button>
        </ion-buttons>
        <ion-title>
          <div class="header-title-container">
            <span class="main-title">{{ 'CAPTURE.TITLE' | translate }}</span>
            @if (items.length) {
              <span class="sub-title">{{ 'CAPTURE.WAITING' | translate: { n: items.length } }}</span>
            }
          </div>
        </ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content [fullscreen]="true" class="ac">
      <div class="ac__body">
        @if (items.length === 0) {
          <section class="mf-empty">
            <ion-icon class="mf-empty__icon" name="checkmark-done-outline" aria-hidden="true"></ion-icon>
            <h2 class="mf-empty__title">{{ 'CAPTURE.EMPTY_TITLE' | translate }}</h2>
            <p class="mf-empty__hint">{{ 'CAPTURE.EMPTY' | translate }}</p>
          </section>
        } @else {
          <ul class="ac__list">
            @for (c of items; track c.id) {
              <li>
                <div class="ac__row" role="group" [attr.aria-label]="rowLabel(c)">
                  <span class="ac__text">
                    <span class="ac__name">{{ incomeOf(c)?.label || c.title || ('CAPTURE.UNTITLED' | translate) }}</span>
                    <span class="ac__sub">@if (incomeOf(c)) { {{ 'CAPTURE.IS_INCOME' | translate }} · }{{ when(c) }}@if (accountName(c); as acc) { · {{ acc }} }</span>
                  </span>
                  <span class="ac__amount" [class.ac__amount--in]="c.type === 'income'" dir="ltr">
                    {{ c.type === 'income' ? '+' : '−' }}{{ c.amount }} {{ c.currency }}
                  </span>
                </div>
                <div class="ac__actions">
                  @if (c.kind === 'atm') {
                    <button type="button" class="ac__primary" (click)="recordWithdrawal(c)">{{ 'CAPTURE.ATM_ACCEPT' | translate }}</button>
                  } @else {
                    <button type="button" class="ac__primary" (click)="accept(c)">{{ 'CAPTURE.ACCEPT' | translate }}</button>
                  }
                  @if (c.last4 && !c.accountId) {
                    <button type="button" (click)="linkAccount(c)">{{ 'CAPTURE.LINK' | translate: { last4: c.last4 } }}</button>
                  }
                  <button type="button" (click)="dismiss(c)">{{ 'CAPTURE.DISMISS' | translate }}</button>
                </div>
              </li>
            }
          </ul>
        }

        @if (native.setup$ | async; as setup) {
          @if (setup.state !== 'unsupported') {
            <section class="ac__banner" role="status">
              <span class="ac__tag">{{ 'CAPTURE.NOTIF_BETA' | translate }}</span>
              <h2>{{ ('CAPTURE.STATE_' + setup.state.toUpperCase() + '_TITLE') | translate: { count: setup.apps } }}</h2>
              <p>{{ ('CAPTURE.STATE_' + setup.state.toUpperCase() + '_BODY') | translate: { count: setup.apps } }}</p>
              <div class="ac__actions ion-no-padding">
                @switch (setup.state) {
                  @case ('off') {
                    <button type="button" class="ac__primary" (click)="enableNotifications()">{{ 'CAPTURE.NOTIF_ENABLE' | translate }}</button>
                  }
                  @case ('needsAccess') {
                    <button type="button" class="ac__primary" (click)="openAccess()">{{ 'CAPTURE.OPEN_ACCESS' | translate }}</button>
                  }
                  @case ('needsApps') {
                    <button type="button" class="ac__primary" routerLink="/accounts/capture-apps">{{ 'CAPTURE.APPS_TITLE' | translate }}</button>
                  }
                  @case ('ready') {
                    <button type="button" routerLink="/accounts/capture-apps">{{ 'CAPTURE.APPS_TITLE' | translate }}</button>
                  }
                }
              </div>
            </section>
          }
        }
        <p class="ac__note">{{ 'CAPTURE.SHARE_HINT' | translate }}</p>
      </div>
    </ion-content>
  `,
})
export class CaptureInboxPageComponent implements OnInit, OnDestroy {
  private accountNames = new Map<string, string>();
  private incomeSources: IncomeSource[] = [];
  private profileCurrency = '';
  private readonly profile = inject(ProfileService);
  private readonly incomeLinks = inject(IncomeLinksService);

  /** The income from the person's profile that this deposit is, if it is one. */
  incomeOf(c: CaptureItem): IncomeSource | null {
    return matchIncome(c, this.incomeSources, this.profileCurrency);
  }
  private separate = new Set<string>();

  get pairs(): TransferPair[] {
    return findTransferPairs(this.items).filter((p) => !this.separate.has(p.out.id));
  }

  keepSeparate(p: TransferPair): void {
    this.separate.add(p.out.id);
    this.cdr.markForCheck();
  }

  /**
   * One transfer instead of an expense and an income: money that only moved
   * between the person's own accounts. They confirm which accounts; both
   * waiting messages are then used up.
   */
  async recordPair(p: TransferPair): Promise<void> {
    const list = this.accounts.accounts.length ? this.accounts.accounts : await this.accounts.load();
    const active = list.filter((a) => !a.deleted && !a.isArchived && a.currency === p.out.currency);
    if (active.length < 2) {
      const alert = await this.alerts.create({
        header: this.t.instant('CAPTURE.PAIR_TITLE'),
        message: this.t.instant('TRANSFERS.NEED_TWO'),
        buttons: [{ text: this.t.instant('COMMON.OK'), role: 'cancel' }],
      });
      await alert.present();
      return;
    }
    const sheet = await this.modal.create({
      component: TransferFormComponent,
      ...ledgerFormSheet(),
      componentProps: {
        accounts: active,
        prefill: { from: p.out.accountId, to: p.in.accountId, amount: p.out.amount, title: 'CAPTURE.PAIR_ACTION' },
      },
    });
    await sheet.present();
    const { data, role } = await sheet.onDidDismiss<TransferFormResult>();
    if (role !== 'confirm' || !data) return;
    await this.transfers.create({
      ...data,
      date: p.out.occurredAt,
      source: 'manual',
      captureRef: p.out.fingerprint,
    });
    await this.inbox.resolve(p.out.id, 'accepted');
    await this.inbox.resolve(p.in.id, 'accepted');
  }


  rowLabel(c: CaptureItem): string {
    return `${c.title ?? ''} ${c.type === 'income' ? '+' : '-'}${c.amount} ${c.currency}`.trim();
  }

  when(c: CaptureItem): string {
    const d = new Date(c.occurredAt);
    return Number.isNaN(d.getTime())
      ? ''
      : new Intl.DateTimeFormat(this.t.currentLang || undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
  }

  accountName(c: CaptureItem): string | null {
    return c.accountId ? this.accountNames.get(c.accountId) ?? null : null;
  }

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
    void firstValueFrom(this.profile.profile$).then((p) => {
      this.incomeSources = (p?.salary ?? []).filter((d) => d?.label && d.amount > 0);
      this.profileCurrency = p?.currency ?? '';
      this.cdr.markForCheck();
    });
    void this.accounts.load().then((list) => {
      this.accountNames = new Map(list.map((a) => [a.id, a.name]));
      this.cdr.markForCheck();
    });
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
    const income = this.incomeOf(c);
    const merchant = income?.label ?? c.title;
    const suggested = await this.merchants.suggest(merchant);
    const accountId = c.accountId ?? (income ? this.incomeLinks.accountFor(income.label) : null);
    const modal = await this.modal.create({
      component: ExpenseFormComponent,
      ...ledgerFormSheet(),
      componentProps: {
        prefill: {
          amount: c.amount,
          description: income?.label ?? c.title,
          date: c.occurredAt,
          accountId: accountId ?? null,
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
      await this.merchants.learn(merchant, typeof chosen === 'string' ? chosen : chosen?._id);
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
