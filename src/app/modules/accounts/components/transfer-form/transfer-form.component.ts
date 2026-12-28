import { ChangeDetectionStrategy, Component, Input, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Account, MAX_AMOUNT } from 'src/app/core/accounts/account.types';

export interface TransferFormResult {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  currency: string;
  note?: string;
}

/** Move money between two of the person's accounts (same currency). */
@Component({
  selector: 'app-transfer-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, FormsModule, TranslateModule],
  // the app's page titles carry no side space of their own
  styles: 'ion-title { padding-inline: var(--mf-gutter); }',
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ (prefill?.title ?? 'TRANSFERS.NEW') | translate }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="close()" [attr.aria-label]="'COMMON.CANCEL' | translate">
            <ion-icon slot="icon-only" name="close-outline"></ion-icon>
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <ion-list lines="full">
        <ion-item>
          <ion-select [label]="'TRANSFERS.FROM' | translate" labelPlacement="stacked" interface="popover" [(ngModel)]="from" (ngModelChange)="fromChanged()">
            @for (a of accounts; track a.id) {
              <ion-select-option [value]="a.id">{{ a.name }} ({{ a.currency }})</ion-select-option>
            }
          </ion-select>
        </ion-item>
        <ion-item>
          <ion-select [label]="'TRANSFERS.TO' | translate" labelPlacement="stacked" interface="popover" [(ngModel)]="to">
            @for (a of targets; track a.id) {
              <ion-select-option [value]="a.id">{{ a.name }}</ion-select-option>
            }
          </ion-select>
        </ion-item>
        <ion-item>
          <ion-input [label]="'TRANSFERS.AMOUNT' | translate" labelPlacement="stacked" type="number" inputmode="decimal" [(ngModel)]="amount" dir="ltr"></ion-input>
        </ion-item>
        <ion-item>
          <ion-input [label]="'TRANSFERS.NOTE' | translate" labelPlacement="stacked" [(ngModel)]="note" maxlength="200"></ion-input>
        </ion-item>
      </ion-list>
      @if (error) {
        <ion-text color="danger" role="alert"><p>{{ error | translate }}</p></ion-text>
      }
      <ion-button expand="block" class="ion-margin-top" (click)="save()">{{ 'COMMON.SAVE' | translate }}</ion-button>
    </ion-content>
  `,
})
export class TransferFormComponent implements OnInit {
  // not named `modal`: Ionic puts the sheet element on a property of that name
  private readonly modalCtrl = inject(ModalController);
  /** Active accounts only. */
  @Input() accounts: Account[] = [];
  /** Starting values, for example from two bank messages that are one transfer. */
  @Input() prefill?: { from?: string | null; to?: string | null; amount?: number; note?: string; title?: string };
  from = '';
  to = '';
  amount: number | string = '';
  note = '';
  error = '';

  get targets(): Account[] {
    const src = this.accounts.find((a) => a.id === this.from);
    return this.accounts.filter((a) => a.id !== this.from && a.currency === src?.currency);
  }

  ngOnInit(): void {
    const known = (id?: string | null) => this.accounts.find((a) => a.id === id);
    const to = known(this.prefill?.to);
    const from = known(this.prefill?.from) ?? this.accounts.find((a) => a.id !== to?.id && (!to || a.currency === to.currency));
    this.from = from?.id ?? '';
    this.to = to?.id ?? '';
    this.amount = this.prefill?.amount ?? '';
    this.note = this.prefill?.note ?? '';
    this.fromChanged();
  }

  fromChanged(): void {
    if (!this.targets.some((a) => a.id === this.to)) this.to = this.targets[0]?.id ?? '';
  }

  close(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  save(): void {
    const src = this.accounts.find((a) => a.id === this.from);
    const amount = Number(this.amount);
    if (!src || !this.to) return void (this.error = 'TRANSFERS.ERROR_ACCOUNTS');
    if (!Number.isFinite(amount) || amount <= 0) return void (this.error = 'TRANSFERS.ERROR_AMOUNT');
    if (amount > MAX_AMOUNT) return void (this.error = 'ACCOUNTS.ERROR_BALANCE');
    const result: TransferFormResult = {
      fromAccountId: this.from,
      toAccountId: this.to,
      amount,
      currency: src.currency,
      note: this.note.trim() || undefined,
    };
    void this.modalCtrl.dismiss(result, 'confirm');
  }
}
