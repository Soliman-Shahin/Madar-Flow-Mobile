import { ChangeDetectionStrategy, Component, Input, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Account, AccountKind } from 'src/app/core/accounts/account.types';

export type AccountFormResult =
  | { action: 'save'; name: string; kind: AccountKind; currency: string; openingBalance: number; last4: string[] }
  | { action: 'delete' }
  | { action: 'archive'; archived: boolean };

export const ACCOUNT_KINDS: AccountKind[] = ['cash', 'bank', 'wallet', 'card', 'other'];

/** Add or edit one account. Returns the entered values; the page saves them. */
@Component({
  selector: 'app-account-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, FormsModule, TranslateModule],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ (account ? 'ACCOUNTS.EDIT' : 'ACCOUNTS.ADD') | translate }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="close()" [attr.aria-label]="'COMMON.CANCEL' | translate">
            <ion-icon slot="icon-only" name="close-outline"></ion-icon>
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <ion-segment [(ngModel)]="kind" [scrollable]="true" [attr.aria-label]="'ACCOUNTS.KIND_PROMPT' | translate">
        @for (k of kinds; track k) {
          <ion-segment-button [value]="k">
            <ion-label>{{ 'ACCOUNTS.KIND.' + k.toUpperCase() | translate }}</ion-label>
          </ion-segment-button>
        }
      </ion-segment>
      <ion-list lines="full" class="ion-margin-top">
        <ion-item>
          <ion-input
            [label]="'ACCOUNTS.NAME' | translate"
            labelPlacement="stacked"
            [(ngModel)]="name"
            maxlength="60"
            autocomplete="off"
          ></ion-input>
        </ion-item>
        <ion-item>
          <ion-input
            [label]="'ACCOUNTS.CURRENCY' | translate"
            labelPlacement="stacked"
            [(ngModel)]="currency"
            maxlength="3"
            autocapitalize="characters"
            dir="ltr"
          ></ion-input>
        </ion-item>
        <ion-item>
          <ion-input
            [label]="'ACCOUNTS.LAST4' | translate"
            labelPlacement="stacked"
            [(ngModel)]="last4Text"
            inputmode="numeric"
            maxlength="40"
            [helperText]="'ACCOUNTS.LAST4_HELP' | translate"
            dir="ltr"
          ></ion-input>
        </ion-item>
        <ion-item>
          <ion-input
            [label]="'ACCOUNTS.OPENING' | translate"
            labelPlacement="stacked"
            type="number"
            inputmode="decimal"
            [(ngModel)]="opening"
            dir="ltr"
          ></ion-input>
        </ion-item>
      </ion-list>
      @if (error) {
        <ion-text color="danger" role="alert"><p>{{ error | translate }}</p></ion-text>
      }
      <ion-button expand="block" class="ion-margin-top" (click)="save()">{{ 'COMMON.SAVE' | translate }}</ion-button>
      @if (account) {
        <ion-button expand="block" fill="outline" (click)="toggleArchive()">{{ (account.isArchived ? 'ACCOUNTS.UNARCHIVE' : 'ACCOUNTS.ARCHIVE') | translate }}</ion-button>
        <ion-button expand="block" fill="clear" color="danger" (click)="remove()">{{ 'COMMON.DELETE' | translate }}</ion-button>
      }
    </ion-content>
  `,
})
export class AccountFormComponent implements OnInit {
  private readonly modal = inject(ModalController);
  @Input() account?: Account;
  @Input() defaultCurrency = 'EGP';

  readonly kinds = ACCOUNT_KINDS;
  kind: AccountKind = 'bank';
  name = '';
  currency = 'EGP';
  opening: number | string = 0;
  /** Only the last 4 digits of a card or account number, never the whole number. */
  last4Text = '';
  error = '';

  ngOnInit(): void {
    if (this.account) {
      this.kind = this.account.kind;
      this.name = this.account.name;
      this.currency = this.account.currency;
      this.opening = this.account.openingBalance;
      this.last4Text = (this.account.matchHints?.last4 ?? []).join(', ');
    } else {
      this.currency = this.defaultCurrency;
    }
  }

  close(): void {
    void this.modal.dismiss(null, 'cancel');
  }

  toggleArchive(): void {
    void this.modal.dismiss({ action: 'archive', archived: !this.account!.isArchived } satisfies AccountFormResult, 'archive');
  }

  remove(): void {
    void this.modal.dismiss({ action: 'delete' } satisfies AccountFormResult, 'delete');
  }

  save(): void {
    const name = (this.name ?? '').trim();
    const currency = (this.currency ?? '').trim().toUpperCase();
    const openingBalance = Number(this.opening === '' ? 0 : this.opening);
    if (!name) return void (this.error = 'ACCOUNTS.ERROR_NAME');
    if (!/^[A-Z]{3}$/.test(currency)) return void (this.error = 'ACCOUNTS.ERROR_CURRENCY');
    if (!Number.isFinite(openingBalance)) return void (this.error = 'ACCOUNTS.ERROR_OPENING');
    const parts = this.last4Text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).split(/[\s,;،]+/).filter(Boolean);
    if (parts.some((p) => !/^\d{4}$/.test(p))) return void (this.error = 'ACCOUNTS.ERROR_LAST4');
    const last4 = [...new Set(parts)].slice(0, 10);
    void this.modal.dismiss(
      { action: 'save', name, kind: this.kind, currency, openingBalance, last4 } satisfies AccountFormResult,
      'confirm'
    );
  }
}
