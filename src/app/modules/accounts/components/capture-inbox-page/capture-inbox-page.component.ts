import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { AccountService } from 'src/app/core/accounts/account.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { AlertController, IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { Router, RouterLink } from '@angular/router';
import {
  LocalPlanLimitError,
  PlanLimitGuardService,
} from 'src/app/core/services/plan-limit-guard.service';
import { CaptureNativeService } from 'src/app/core/capture/capture-native.service';
import { CaptureConsentComponent } from '../capture-consent/capture-consent.component';
import { MerchantCategoryService } from 'src/app/core/capture/merchant-category.service';
import { firstValueFrom } from 'rxjs';
import { IncomeLinksService } from 'src/app/core/accounts/income-links.service';
import { IncomeSource, matchIncome } from 'src/app/core/accounts/income-match';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { AutoRecordService } from 'src/app/core/capture/auto-record.service';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { CaptureItem } from 'src/app/core/capture/capture.types';
import { CaptureEvent, groupCaptureEvents } from 'src/app/core/capture/capture-events';
import { originKey, sourceName } from 'src/app/core/capture/capture-labels';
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
            @if (events.length) {
              <span class="sub-title">{{ 'CAPTURE.WAITING' | translate: { n: events.length } }}</span>
            }
          </div>
        </ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content [fullscreen]="true" class="ac">
      <div class="ac__body">
        @if (events.length === 0) {
          <section class="mf-empty mf-empty--page">
            <ion-icon class="mf-empty__icon" name="checkmark-done-outline" aria-hidden="true"></ion-icon>
            <h2 class="mf-empty__title">{{ 'CAPTURE.EMPTY_TITLE' | translate }}</h2>
            <p class="mf-empty__hint">{{ 'CAPTURE.EMPTY' | translate }}</p>
          </section>
        } @else {
          <ul class="ac__list">
            @for (e of events; track e.id) {
              <li>
                <div class="ac__row" role="group" [attr.aria-label]="headline(e)">
                  <span class="ac__text">
                    <span class="ac__name">{{ headline(e) }}</span>
                    <span class="ac__sub">{{ when(e.main) }}@if (detail(e); as d) { · {{ d }} }</span>
                  </span>
                  <span class="ac__amount" [class.ac__amount--in]="e.kind === 'income'" dir="ltr">
                    {{ e.kind === 'income' ? '+' : e.kind === 'transfer' ? '' : '−' }}{{ e.amount }} {{ e.currency }}
                  </span>
                </div>
                @if (e.items.length > 1) {
                  <p class="ac__evidence">
                    {{ 'CAPTURE.FROM_MESSAGES' | translate: { n: e.items.length } }}
                    @for (i of e.items; track i.id; let last = $last) {
                      <bdi>{{ sourceOf(i) }} ({{ originKey(i.origin) | translate }})</bdi>@if (!last) {, }
                    }
                  </p>
                } @else {
                  <p class="ac__evidence"><bdi>{{ sourceOf(e.main) }} ({{ originKey(e.main.origin) | translate }})</bdi></p>
                }
                <div class="ac__actions">
                  @switch (e.kind) {
                    @case ('transfer') {
                      <button type="button" class="ac__primary" (click)="recordEvent(e)">{{ 'CAPTURE.PAIR_ACTION' | translate }}</button>
                      <button type="button" (click)="keepApart(e)">{{ 'CAPTURE.PAIR_NOT' | translate }}</button>
                    }
                    @case ('atm') {
                      <button type="button" class="ac__primary" (click)="recordWithdrawal(e.main)">{{ 'CAPTURE.ATM_ACCEPT' | translate }}</button>
                    }
                    @default {
                      <button type="button" class="ac__primary" (click)="acceptEvent(e)">{{ 'CAPTURE.ACCEPT' | translate }}</button>
                    }
                  }
                  @if (e.main.last4 && !e.main.accountId && e.kind !== 'transfer') {
                    <button type="button" (click)="linkAccount(e.main)">{{ 'CAPTURE.LINK' | translate: { last4: e.main.last4 } }}</button>
                  }
                  <button type="button" (click)="dismissEvent(e)">{{ 'CAPTURE.DISMISS' | translate }}</button>
                </div>
              </li>
            }
          </ul>
        }

        <ion-list class="mf-ledger__group" lines="none">
          <ion-item class="mf-ledger__item" lines="none">
            <ion-toggle justify="space-between" color="primary" [checked]="autoOn" (ionChange)="setAuto($event.detail.checked)">
              <span class="ac__toggle-text">
                <span class="ac__toggle-title">{{ 'CAPTURE.AUTO_TOGGLE' | translate }}</span>
                <span class="ac__toggle-hint">{{ 'CAPTURE.AUTO_DESC' | translate }}</span>
              </span>
            </ion-toggle>
          </ion-item>
        </ion-list>
        @if (autoItems.length) {
          <section aria-labelledby="auto-recent">
            <h2 id="auto-recent" class="ac__section-title">{{ 'CAPTURE.AUTO_RECENT' | translate }}</h2>
            <ul class="ac__list">
              @for (i of autoItems; track i.id) {
                <li>
                  <div class="ac__row" role="group">
                    <span class="ac__text">
                      <span class="ac__name">{{ i.title }}</span>
                      <span class="ac__sub">{{ when(i) }}</span>
                    </span>
                    <span class="ac__amount" dir="ltr">−{{ i.amount }} {{ i.currency }}</span>
                  </div>
                  <div class="ac__actions">
                    <button type="button" (click)="undoAuto(i)">{{ 'CAPTURE.AUTO_UNDO' | translate }}</button>
                  </div>
                </li>
              }
            </ul>
          </section>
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
  events: CaptureEvent[] = [];
  readonly originKey = originKey;
  private readonly autoRecord = inject(AutoRecordService);
  autoOn = this.autoRecord.enabled();
  autoItems: CaptureItem[] = [];

  setAuto(on: boolean): void {
    this.autoRecord.setEnabled(on);
    this.autoOn = on;
  }

  async undoAuto(i: CaptureItem): Promise<void> {
    await this.autoRecord.undo(i);
    await this.refreshAuto();
  }

  private async refreshAuto(): Promise<void> {
    this.autoItems = await this.inbox.recentAuto();
    this.cdr.markForCheck();
  }

  sourceOf(i: CaptureItem): string {
    return sourceName(i) || this.t.instant('CAPTURE.UNTITLED');
  }

  /** What happened, in plain words. */
  headline(e: CaptureEvent): string {
    if (e.kind === 'transfer') {
      return this.t.instant('CAPTURE.EV_TRANSFER', {
        amount: e.amount,
        currency: e.currency,
        from: this.accountName(e.out!) ?? this.sourceOf(e.out!),
        to: this.accountName(e.in!) ?? this.sourceOf(e.in!),
      });
    }
    if (e.kind === 'atm') return this.t.instant('CAPTURE.EV_ATM', { from: this.accountName(e.main) ?? this.sourceOf(e.main) });
    const income = this.incomeOf(e.main);
    if (e.kind === 'income') return income?.label ?? this.t.instant('CAPTURE.EV_INCOME', { from: e.main.title || this.sourceOf(e.main) });
    return e.main.title || this.t.instant('CAPTURE.EV_PAYMENT', { from: this.sourceOf(e.main) });
  }

  /** The account line under the headline, when it is not already in it. */
  detail(e: CaptureEvent): string | null {
    if (e.kind === 'transfer') return null;
    const acc = this.accountName(e.main);
    const income = this.incomeOf(e.main);
    return [income ? this.t.instant('CAPTURE.IS_INCOME') : null, acc].filter(Boolean).join(' · ') || null;
  }

  keepApart(e: CaptureEvent): void {
    this.separate.add(e.id);
    this.refreshEvents();
  }

  private refreshEvents(): void {
    this.events = groupCaptureEvents(this.items, this.separate);
    this.cdr.markForCheck();
  }

  async dismissEvent(e: CaptureEvent): Promise<void> {
    for (const i of e.items) await this.inbox.resolve(i.id, 'dismissed');
  }

  async acceptEvent(e: CaptureEvent): Promise<void> {
    if (await this.accept(e.main)) {
      for (const i of e.items) {
        if (i.id === e.main.id) await this.noteBalance(i);
        else {
          await this.inbox.resolve(i.id, 'accepted');
          await this.noteBalance(i);
        }
      }
    }
  }

  /**
   * One transfer instead of an expense and an income: money that only moved
   * between the person's own accounts. They confirm which accounts; every
   * message about it is then used up, so nothing is counted twice.
   */
  async recordEvent(e: CaptureEvent): Promise<void> {
    const out = e.out!;
    const inn = e.in!;
    const list = this.accounts.accounts.length ? this.accounts.accounts : await this.accounts.load();
    const active = list.filter((a) => !a.deleted && !a.isArchived && a.currency === e.currency);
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
        prefill: { from: out.accountId, to: inn.accountId, amount: e.amount, title: 'CAPTURE.PAIR_ACTION' },
      },
    });
    await sheet.present();
    const { data, role } = await sheet.onDidDismiss<TransferFormResult>();
    if (role !== 'confirm' || !data) return;
    await this.transfers.create({ ...data, date: out.occurredAt, source: 'manual', captureRef: out.fingerprint });
    for (const i of e.items) {
      await this.inbox.resolve(i.id, 'accepted');
      await this.noteBalance(i);
    }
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
  private readonly planGuard = inject(PlanLimitGuardService);
  private readonly router = inject(Router);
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
    void this.refreshAuto();
    this.sub = this.inbox.pending$.subscribe((list) => {
      void this.refreshAuto();
      this.items = list;
      this.refreshEvents();
    });
    await this.inbox.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  dismiss(c: CaptureItem): Promise<void> {
    return this.inbox.resolve(c.id, 'dismissed');
  }

  /** Opens the transaction form for one message; true when the person saved it. */
  async accept(c: CaptureItem): Promise<boolean> {
    if (!(await this.withinAutoAllowance(c))) return false;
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
      await this.merchants.learn(merchant, typeof chosen === 'string' ? chosen : chosen?._id, c.amount);
      await this.inbox.resolve(c.id, 'accepted');
      await this.noteBalance(c);
      return true;
    }
    return false;
  }

  /**
   * Captured items have their own monthly allowance. When it is used up the
   * item stays here and the person is offered an upgrade, nothing is lost.
   */
  private async withinAutoAllowance(c: CaptureItem): Promise<boolean> {
    if (c.origin !== 'notification' && c.origin !== 'sms') return true;
    try {
      await firstValueFrom(this.planGuard.assertCanCreate('autoCaptured'));
      return true;
    } catch (e) {
      if (!(e instanceof LocalPlanLimitError)) return true;
      const alert = await this.alerts.create({
        header: this.t.instant('CAPTURE.LIMIT_TITLE'),
        message: this.t.instant('CAPTURE.LIMIT_BODY', { n: e.maxAllowed }),
        buttons: [
          { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
          {
            text: this.t.instant('CAPTURE.LIMIT_UPGRADE'),
            handler: () => void this.router.navigateByUrl('/subscription'),
          },
        ],
      });
      await alert.present();
      return false;
    }
  }

  /** A bank message that quotes the balance lets the app notice money it never heard about. */
  private async noteBalance(c: CaptureItem): Promise<void> {
    if (c.balance === undefined || !c.accountId) return;
    if (c.origin !== 'notification' && c.origin !== 'sms' && c.origin !== 'share') return;
    const a = this.accounts.accounts.find((x) => x.id === c.accountId);
    if (!a || a.currency !== c.currency) return;
    await this.accounts.noteReportedBalance(c.accountId, c.balance, c.occurredAt, c.origin === 'notification' ? 'notification' : 'sms');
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
