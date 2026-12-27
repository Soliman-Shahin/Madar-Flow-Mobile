import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertController, IonicModule } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription, firstValueFrom } from 'rxjs';
import { IncomeLinksService } from 'src/app/core/accounts/income-links.service';
import { IncomeSource, matchIncome } from 'src/app/core/accounts/income-match';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { CaptureEvent, groupCaptureEvents } from 'src/app/core/capture/capture-events';
import { CaptureItem } from 'src/app/core/capture/capture.types';
import { ClearCapture, pickClearCaptures } from 'src/app/core/capture/clear-captures';
import { MerchantCategoryService } from 'src/app/core/capture/merchant-category.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';

/**
 * Payments found in bank messages that are waiting for the person. Always one
 * tap from the review list; when some are clear (the shop's category was
 * chosen before), they can be added together after one check of the list.
 */
@Component({
  selector: 'app-capture-home-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink],
  styleUrls: ['./capture-home-card.component.scss'],
  template: `
    @if (waiting.length) {
      <section class="chc" [attr.aria-label]="'CAPTURE.TITLE' | translate">
        <a class="chc__row" routerLink="/accounts/inbox">
          <ion-icon name="file-tray-full-outline" aria-hidden="true"></ion-icon>
          <span class="chc__text">
            <strong>{{ 'CAPTURE.WAITING' | translate: { n: waiting.length } }}</strong>
            <span>{{ (clear.length ? 'CAPTURE.HOME_READY' : 'CAPTURE.HOME_HINT') | translate: { n: clear.length } }}</span>
          </span>
          <ion-icon name="chevron-forward" class="chc__go" flip-rtl aria-hidden="true"></ion-icon>
        </a>
        @if (clear.length) {
          <button type="button" class="chc__quick" [disabled]="busy" (click)="addClear()">
            {{ 'CAPTURE.QUICK_ADD' | translate: { n: clear.length } }}
          </button>
        }
      </section>
    }
  `,
})
export class CaptureHomeCardComponent implements OnInit, OnDestroy {
  private readonly inbox = inject(CaptureInboxService);
  private readonly merchants = inject(MerchantCategoryService);
  private readonly profile = inject(ProfileService);
  private readonly incomeLinks = inject(IncomeLinksService);
  private readonly expenses = inject(ExpenseService);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;
  private sources: IncomeSource[] = [];
  private currency = '';

  /** One entry per event, not per message: a transfer seen by three messages counts once. */
  waiting: CaptureEvent[] = [];
  private events = new Map<string, CaptureEvent>();
  clear: ClearCapture[] = [];
  busy = false;

  async ngOnInit(): Promise<void> {
    const p = await firstValueFrom(this.profile.profile$);
    this.sources = (p?.salary ?? []).filter((d) => d?.label && d.amount > 0);
    this.currency = p?.currency ?? '';
    this.sub = this.inbox.pending$.subscribe((list) => void this.update(list));
    await this.inbox.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private nameOf(c: CaptureItem): string | undefined {
    return matchIncome(c, this.sources, this.currency)?.label ?? c.title;
  }

  private async update(list: CaptureItem[]): Promise<void> {
    const events = groupCaptureEvents(list);
    this.waiting = events;
    this.events = new Map(events.map((e) => [e.main.id, e]));
    // transfers and cash withdrawals need their accounts, so they are never added in one go
    // and so does a payment in another currency, whose amount has to be converted and looked at
    const single = events
      .filter((e) => (e.kind === 'income' || e.kind === 'outcome') && (!!e.main.accountId || !this.currency || e.currency === this.currency))
      .map((e) => e.main);
    this.clear = await pickClearCaptures(single, (c) => this.nameOf(c), (name) => this.merchants.suggest(name));
    this.cdr.markForCheck();
  }

  /** One look at the list, then every clear payment is saved with the category chosen for it before. */
  async addClear(): Promise<void> {
    const batch = this.clear;
    if (!batch.length || this.busy) return;
    this.busy = true;
    const lines = batch
      .slice(0, 8)
      .map((b) => `${b.item.type === 'income' ? '+' : '−'}${b.item.amount} ${b.item.currency}  ${b.description}`)
      .join('\n');
    const more = batch.length > 8 ? `\n… +${batch.length - 8}` : '';
    const alert = await this.alerts.create({
      header: this.t.instant('CAPTURE.QUICK_TITLE', { n: batch.length }),
      message: `${this.t.instant('CAPTURE.QUICK_BODY')}\n\n${lines}${more}`,
      cssClass: 'mf-alert-pre',
      buttons: [
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
        { text: this.t.instant('CAPTURE.ACCEPT'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') {
      this.busy = false;
      this.cdr.markForCheck();
      return;
    }

    this.cdr.markForCheck();
    let failed = false;
    for (const b of batch) {
      try {
        const link = this.incomeLinkFor(b);
        await firstValueFrom(
          this.expenses.createExpense({
            description: b.description,
            amount: b.item.amount,
            category: b.categoryId,
            date: b.item.occurredAt as unknown as Date,
            accountId: b.item.accountId ?? link ?? undefined,
            source: b.item.origin === 'share' || b.item.origin === 'shortcut' ? 'manual' : b.item.origin,
            captureRef: b.item.fingerprint,
          } as never)
        );
        // every message about the same event is used up with it
        for (const i of this.events.get(b.item.id)?.items ?? [b.item]) await this.inbox.resolve(i.id, 'accepted');
      } catch {
        failed = true;
        break;
      }
    }
    this.busy = false;
    this.cdr.markForCheck();
    if (failed) {
      const err = await this.alerts.create({
        header: this.t.instant('CAPTURE.QUICK_FAILED_TITLE'),
        message: this.t.instant('CAPTURE.QUICK_FAILED'),
        buttons: [{ text: this.t.instant('COMMON.OK'), role: 'cancel' }],
      });
      await err.present();
    }
  }

  private incomeLinkFor(b: ClearCapture): string | null {
    const income = matchIncome(b.item, this.sources, this.currency);
    return income ? this.incomeLinks.accountFor(income.label) : null;
  }
}
