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
  styleUrls: ['../../accounts.shared.scss'],
  template: `
    <ion-header mode="ios" class="mf-page-header" translucent="false">
      <ion-toolbar class="title-toolbar">
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/accounts" [text]="''"></ion-back-button>
        </ion-buttons>
        <ion-title>
          <div class="header-title-container">
            <span class="main-title">{{ 'TRANSFERS.TITLE' | translate }}</span>
          </div>
        </ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="add()" [disabled]="active.length < 2" [attr.aria-label]="'TRANSFERS.NEW' | translate">
            <ion-icon slot="icon-only" name="add"></ion-icon>
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content [fullscreen]="true" class="ac">
      <div class="ac__body">
        @if ((transfers.transfers$ | async)?.length) {
          <ul class="ac__list">
            @for (t of transfers.transfers$ | async; track t.id) {
              <li>
                <div class="ac__row" role="group">
                  <span class="ac__text">
                    <span class="ac__name">{{ name(t.fromAccountId) }} → {{ name(t.toAccountId) }}</span>
                    <span class="ac__sub">{{ t.date | date: 'mediumDate' }}@if (t.note) { · {{ t.note }} }</span>
                  </span>
                  <span class="ac__amount" dir="ltr">{{ t.amount }} {{ t.currency }}</span>
                </div>
                <div class="ac__actions">
                  <button type="button" (click)="transfers.remove(t.id)"
                    [attr.aria-label]="('COMMON.DELETE' | translate) + ': ' + name(t.fromAccountId) + ' → ' + name(t.toAccountId)">
                    {{ 'COMMON.DELETE' | translate }}
                  </button>
                </div>
              </li>
            }
          </ul>
        } @else {
          <section class="mf-empty">
            <ion-icon class="mf-empty__icon" name="swap-horizontal-outline" aria-hidden="true"></ion-icon>
            <h2 class="mf-empty__title">{{ 'TRANSFERS.EMPTY' | translate }}</h2>
            <p class="mf-empty__hint">{{ (active.length < 2 ? 'TRANSFERS.NEED_TWO' : 'TRANSFERS.INTRO') | translate }}</p>
          </section>
        }
        @if ((transfers.transfers$ | async)?.length) {
          <p class="ac__note">{{ 'TRANSFERS.INTRO' | translate }}</p>
        }
      </div>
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
