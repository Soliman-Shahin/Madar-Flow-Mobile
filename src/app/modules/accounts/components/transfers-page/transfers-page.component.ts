import { AsyncPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { AccountService } from 'src/app/core/accounts/account.service';
import { Account } from 'src/app/core/accounts/account.types';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { TransferFormComponent, TransferFormResult } from '../transfer-form/transfer-form.component';

/** Money moved between accounts. A transfer is not spending and not income. */
@Component({
  selector: 'app-transfers-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, AsyncPipe, DatePipe],
  template: `
    <ion-content class="ion-padding">
      <p class="ion-text-wrap" role="note">{{ 'TRANSFERS.INTRO' | translate }}</p>
      <ion-list lines="full">
        @for (t of transfers.transfers$ | async; track t.id) {
          <ion-item class="ion-text-wrap">
            <ion-icon slot="start" name="swap-horizontal-outline" aria-hidden="true"></ion-icon>
            <ion-label>
              <h2>{{ name(t.fromAccountId) }} → {{ name(t.toAccountId) }}</h2>
              <p dir="ltr" class="ion-text-start">{{ t.amount }} {{ t.currency }} · {{ t.date | date: 'mediumDate' }}@if (t.note) { · {{ t.note }} }</p>
            </ion-label>
            <ion-button slot="end" fill="clear" color="danger" size="small" (click)="transfers.remove(t.id)"
              [attr.aria-label]="('COMMON.DELETE' | translate) + ': ' + name(t.fromAccountId) + ' → ' + name(t.toAccountId)">
              <ion-icon slot="icon-only" name="trash-outline"></ion-icon>
            </ion-button>
          </ion-item>
        } @empty {
          <p class="ion-text-center ion-padding">{{ 'TRANSFERS.EMPTY' | translate }}</p>
        }
      </ion-list>
      <ion-button expand="block" class="ion-margin-top" (click)="add()" [disabled]="active.length < 2">{{ 'TRANSFERS.NEW' | translate }}</ion-button>
      @if (active.length < 2) {
        <p class="ion-text-center ion-text-wrap">{{ 'TRANSFERS.NEED_TWO' | translate }}</p>
      }
    </ion-content>
  `,
})
export class TransfersPageComponent implements OnInit {
  readonly transfers = inject(TransferService);
  private readonly accounts = inject(AccountService);
  private readonly modal = inject(ModalController);
  active: Account[] = [];
  private all: Account[] = [];

  async ngOnInit(): Promise<void> {
    await Promise.all([this.accounts.load(), this.transfers.load()]);
    this.refresh();
    this.accounts.accounts$.subscribe(() => this.refresh());
  }

  private refresh(): void {
    this.all = this.accounts.accounts;
    this.active = this.all.filter((a) => !a.isArchived);
  }

  name(id: string): string {
    return this.all.find((a) => a.id === id)?.name ?? '—';
  }

  async add(): Promise<void> {
    const sheet = await this.modal.create({
      component: TransferFormComponent,
      ...ledgerFormSheet(),
      componentProps: { accounts: this.active },
    });
    await sheet.present();
    const { data, role } = await sheet.onDidDismiss<TransferFormResult>();
    if (role !== 'confirm' || !data) return;
    await this.transfers.create({ ...data, date: new Date().toISOString(), source: 'manual' });
  }
}
