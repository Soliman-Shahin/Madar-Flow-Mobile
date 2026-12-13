import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertController, IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription, firstValueFrom } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { Account, AccountKind } from 'src/app/core/accounts/account.types';
import { accountBalance, BalanceEntry } from 'src/app/core/accounts/account-balance';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { DatabaseService } from 'src/app/core/services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { suggestCurrency } from 'src/app/shared/utils';
import { AccountFormComponent, AccountFormResult } from '../account-form/account-form.component';

const KIND_ICON: Record<AccountKind, string> = {
  cash: 'cash-outline', bank: 'business-outline', wallet: 'wallet-outline', card: 'card-outline', other: 'ellipsis-horizontal-circle-outline',
};

@Component({
  selector: 'app-accounts-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink, AsyncPipe],
  template: `
    <ion-content class="ion-padding">
      @if (service.usage$ | async; as usage) {
        <p class="accounts-usage" role="status">
          {{ 'ACCOUNTS.USAGE' | translate: { used: usage.used, limit: usage.limit ?? ('ACCOUNTS.UNLIMITED' | translate) } }}
        </p>
        @if (usage.limit !== null && usage.used >= usage.limit) {
          <ion-card color="warning" role="alert">
            <ion-card-content>{{ 'ACCOUNTS.LIMIT_REACHED' | translate }}</ion-card-content>
          </ion-card>
        }
      }

      @if (loaded && !hasCash) {
        <ion-card>
          <ion-card-header><ion-card-title>{{ 'ACCOUNTS.CASH_TIP_TITLE' | translate }}</ion-card-title></ion-card-header>
          <ion-card-content>
            {{ 'ACCOUNTS.CASH_TIP_BODY' | translate }}
            <ion-button fill="clear" (click)="addCash()">{{ 'ACCOUNTS.CASH_TIP_ACTION' | translate }}</ion-button>
          </ion-card-content>
        </ion-card>
      }

      <ion-list lines="full">
        @for (a of accounts; track a.id) {
          <ion-item class="ion-text-wrap" [class.account-archived]="a.isArchived"
            [button]="true"
            [detail]="false"
            (click)="edit(a)"
            [attr.aria-label]="a.name + ', ' + balanceText(a)"
          >
            <ion-icon slot="start" [name]="icon(a.kind)" aria-hidden="true"></ion-icon>
            <ion-label>
              <h2>{{ a.name }}</h2>
              <p>
                {{ 'ACCOUNTS.KIND.' + a.kind.toUpperCase() | translate }} · {{ a.currency }}
                @if (a.isArchived) {
                  · {{ 'ACCOUNTS.ARCHIVED' | translate }}
                }
                @if (a.limited) {
                  · <ion-text color="danger">{{ 'ACCOUNTS.NOT_SYNCED' | translate }}</ion-text>
                }
              </p>
            </ion-label>
            <ion-note slot="end" dir="ltr">{{ balanceText(a) }}</ion-note>
          </ion-item>
        } @empty {
          <p class="ion-text-center ion-padding">{{ 'ACCOUNTS.EMPTY' | translate }}</p>
        }
      </ion-list>

      <ion-button expand="block" class="ion-margin-top" (click)="add()">{{ 'ACCOUNTS.ADD' | translate }}</ion-button>
      <ion-button expand="block" fill="outline" routerLink="/accounts/transfers">{{ 'TRANSFERS.TITLE' | translate }}</ion-button>
      <ion-button expand="block" fill="outline" routerLink="/accounts/inbox">{{ 'CAPTURE.TITLE' | translate }}</ion-button>
    </ion-content>
  `,
})
export class AccountsPageComponent implements OnInit, OnDestroy {
  readonly service = inject(AccountService);
  private readonly db = inject(DatabaseService);
  private readonly transferService = inject(TransferService);
  private readonly token = inject(TokenService);
  private readonly profile = inject(ProfileService);
  private readonly modal = inject(ModalController);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;

  accounts: Account[] = [];
  balances: Record<string, number> = {};
  loaded = false;

  get hasCash(): boolean {
    return this.accounts.some((a) => a.kind === 'cash');
  }

  async ngOnInit(): Promise<void> {
    this.sub = this.service.accounts$.subscribe((list) => {
      this.accounts = list;
      void this.computeBalances();
    });
    await Promise.all([this.service.load(), this.transferService.load()]);
    this.sub?.add(this.transferService.transfers$.subscribe(() => void this.computeBalances()));
    this.loaded = true;
    this.cdr.markForCheck();
    await Promise.all([this.service.sync(), this.transferService.sync()]);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  icon(kind: AccountKind): string {
    return KIND_ICON[kind];
  }

  balanceText(a: Account): string {
    const value = this.balances[a.id] ?? a.openingBalance;
    return `${new Intl.NumberFormat(this.t.currentLang || undefined, { maximumFractionDigits: 2 }).format(value)} ${a.currency}`;
  }

  private async computeBalances(): Promise<void> {
    const owner = String(this.token.getUserId() ?? '');
    const rows: any[] = await this.db.expenses.where('ownerUserId').equals(owner).toArray();
    const cats: any[] = await this.db.categories.where('ownerUserId').equals(owner).toArray();
    const type = new Map(cats.map((c) => [c._id, c.type]));
    const entries: BalanceEntry[] = rows.map((r) => ({
      accountId: r.accountId,
      amount: Number(r.amount) || 0,
      type: (type.get(typeof r.category === 'string' ? r.category : r.category?._id) ?? 'outcome') === 'income' ? 'income' : 'outcome',
      isDeleted: !!r._isDeleted,
    }));
    this.balances = Object.fromEntries(this.accounts.map((a) => [a.id, accountBalance(a, entries, this.transferService.transfers)]));
    this.cdr.markForCheck();
  }

  private async defaultCurrency(): Promise<string> {
    const profile = await firstValueFrom(this.profile.profile$);
    return /^[A-Z]{3}$/.test(profile?.currency ?? '') ? (profile!.currency as string) : suggestCurrency();
  }

  async addCash(): Promise<void> {
    await this.service.save({
      name: this.t.instant('ACCOUNTS.KIND.CASH'),
      kind: 'cash',
      currency: await this.defaultCurrency(),
      openingBalance: 0,
    });
  }

  async add(): Promise<void> {
    await this.open(undefined);
  }

  async edit(a: Account): Promise<void> {
    await this.open(a);
  }

  private async open(account?: Account): Promise<void> {
    const modal = await this.modal.create({
      component: AccountFormComponent,
      ...ledgerFormSheet(),
      componentProps: { account, defaultCurrency: await this.defaultCurrency() },
    });
    await modal.present();
    const { data } = await modal.onDidDismiss<AccountFormResult | null>();
    if (!data) return;
    if (data.action === 'archive' && account) await this.archive(account, data.archived);
    if (data.action === 'delete' && account) await this.confirmDelete(account);
    if (data.action === 'save') {
      await this.service.save({
        id: account?.id,
        name: data.name,
        kind: data.kind,
        currency: data.currency,
        openingBalance: data.openingBalance,
        isArchived: account?.isArchived,
        icon: account?.icon,
        color: account?.color,
        reportedBalance: account?.reportedBalance,
        matchHints: { ...(account?.matchHints ?? {}), last4: data.last4 },
      });
    }
  }

  private async archive(a: Account, archived: boolean): Promise<void> {
    await this.service.save({ ...a, id: a.id, isArchived: archived });
  }

  /**
   * An account with transactions is never deleted: its balance would silently
   * change and those transactions would point at nothing. Archiving hides it
   * from new entries and keeps everything intact.
   */
  private async confirmDelete(a: Account): Promise<void> {
    const owner = String(this.token.getUserId() ?? '');
    const used = await this.db.expenses
      .where('ownerUserId')
      .equals(owner)
      .filter((e: any) => e.accountId === a.id && !e._isDeleted)
      .count();
    if (used === 0) {
      await this.service.remove(a.id);
      return;
    }
    const alert = await this.alerts.create({
      header: this.t.instant('ACCOUNTS.HAS_TRANSACTIONS_TITLE'),
      message: this.t.instant('ACCOUNTS.HAS_TRANSACTIONS_BODY', { count: used }),
      buttons: [
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
        { text: this.t.instant('ACCOUNTS.ARCHIVE'), handler: () => void this.archive(a, true) },
      ],
    });
    await alert.present();
  }
}
