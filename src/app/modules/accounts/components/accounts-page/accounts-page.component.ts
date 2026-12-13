import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { AlertController, IonicModule } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AccountService } from 'src/app/core/accounts/account.service';
import { Account, AccountKind } from 'src/app/core/accounts/account.types';
import { accountBalance, BalanceEntry } from 'src/app/core/accounts/account-balance';
import { DatabaseService } from 'src/app/core/services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { suggestCurrency } from 'src/app/shared/utils';
import { Subscription, firstValueFrom } from 'rxjs';
import { RouterLink } from '@angular/router';

const KINDS: AccountKind[] = ['cash', 'bank', 'wallet', 'card', 'other'];
const KIND_ICON: Record<AccountKind, string> = {
  cash: 'cash-outline', bank: 'business-outline', wallet: 'wallet-outline', card: 'card-outline', other: 'ellipsis-horizontal-circle-outline',
};

@Component({
  selector: 'app-accounts-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink],
  template: `
    <ion-content class="ion-padding">
      @if (loaded && !hasCash) {
        <ion-card>
          <ion-card-header><ion-card-title>{{ 'ACCOUNTS.CASH_TIP_TITLE' | translate }}</ion-card-title></ion-card-header>
          <ion-card-content>
            {{ 'ACCOUNTS.CASH_TIP_BODY' | translate }}
            <ion-button fill="clear" (click)="addCash()">{{ 'ACCOUNTS.CASH_TIP_ACTION' | translate }}</ion-button>
          </ion-card-content>
        </ion-card>
      }
      @for (a of accounts; track a.id) {
        <ion-item [button]="true" (click)="edit(a)">
          <ion-icon slot="start" [name]="icon(a.kind)"></ion-icon>
          <ion-label>
            <h2>{{ a.name }}</h2>
            <p>{{ 'ACCOUNTS.KIND.' + a.kind.toUpperCase() | translate }} · {{ a.currency }}</p>
          </ion-label>
          <ion-note slot="end" dir="ltr">{{ balances[a.id] ?? a.openingBalance }}</ion-note>
        </ion-item>
      } @empty {
        <p class="ion-text-center">{{ 'ACCOUNTS.EMPTY' | translate }}</p>
      }
      <ion-button expand="block" fill="outline" routerLink="/accounts/inbox">{{ 'CAPTURE.TITLE' | translate }}</ion-button>
      <ion-button expand="block" (click)="add()">{{ 'ACCOUNTS.ADD' | translate }}</ion-button>
    </ion-content>
  `,
})
export class AccountsPageComponent implements OnInit, OnDestroy {
  private readonly service = inject(AccountService);
  private readonly db = inject(DatabaseService);
  private readonly token = inject(TokenService);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly profile = inject(ProfileService);
  private sub?: Subscription;

  accounts: Account[] = [];
  balances: Record<string, number> = {};
  loaded = false;

  get hasCash(): boolean {
    return this.accounts.some((a) => a.kind === 'cash');
  }

  async addCash(): Promise<void> {
    const profile = await firstValueFrom(this.profile.profile$);
    const currency = /^[A-Z]{3}$/.test(profile?.currency ?? '') ? (profile!.currency as string) : suggestCurrency();
    await this.service.save({ name: this.t.instant('ACCOUNTS.KIND.CASH'), kind: 'cash', currency, openingBalance: 0 });
  }

  async ngOnInit(): Promise<void> {
    this.sub = this.service.accounts$.subscribe((list) => {
      this.accounts = list;
      void this.computeBalances();
    });
    await this.service.load();
    this.loaded = true;
    this.cdr.markForCheck();
    void this.service.sync();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  icon(kind: AccountKind): string {
    return KIND_ICON[kind];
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
    this.balances = Object.fromEntries(this.accounts.map((a) => [a.id, accountBalance(a, entries)]));
    this.cdr.markForCheck();
  }

  async add(): Promise<void> {
    const sheet = await this.alerts.create({
      header: this.t.instant('ACCOUNTS.KIND_PROMPT'),
      inputs: KINDS.map((k, i) => ({ type: 'radio' as const, label: this.t.instant('ACCOUNTS.KIND.' + k.toUpperCase()), value: k, checked: i === 1 })),
      buttons: [
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
        { text: this.t.instant('COMMON.OK'), handler: (kind: AccountKind) => void this.form(kind) },
      ],
    });
    await sheet.present();
  }

  edit(a: Account): Promise<void> {
    return this.form(a.kind, a);
  }

  private async form(kind: AccountKind, existing?: Account): Promise<void> {
    const alert = await this.alerts.create({
      header: this.t.instant(existing ? 'ACCOUNTS.EDIT' : 'ACCOUNTS.ADD'),
      inputs: [
        { name: 'name', type: 'text', value: existing?.name ?? '', placeholder: this.t.instant('ACCOUNTS.NAME'), attributes: { maxlength: 60 } },
        { name: 'currency', type: 'text', value: existing?.currency ?? 'EGP', placeholder: 'EGP', attributes: { maxlength: 3 } },
        { name: 'opening', type: 'number', value: existing?.openingBalance ?? 0, placeholder: this.t.instant('ACCOUNTS.OPENING') },
      ],
      buttons: [
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
        ...(existing ? [{ text: this.t.instant('COMMON.DELETE'), role: 'destructive', handler: () => void this.service.remove(existing.id) }] : []),
        {
          text: this.t.instant('COMMON.SAVE'),
          handler: (v: { name: string; currency: string; opening: string }) => {
            const name = (v.name ?? '').trim();
            const currency = (v.currency ?? '').trim().toUpperCase();
            const opening = Number(v.opening);
            if (!name || !/^[A-Z]{3}$/.test(currency) || !Number.isFinite(opening)) return false;
            void this.service.save({ ...(existing ?? {}), id: existing?.id, name, kind, currency, openingBalance: opening });
            return true;
          },
        },
      ],
    });
    await alert.present();
  }
}
