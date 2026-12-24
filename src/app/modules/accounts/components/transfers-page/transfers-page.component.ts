import { AsyncPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActionSheetController, IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { Account } from 'src/app/core/accounts/account.types';
import { Transfer } from 'src/app/core/transfers/transfer.types';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { LedgerRowComponent } from 'src/app/shared/ui/ledger-row/ledger-row.component';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';
import { TransferFormComponent, TransferFormResult } from '../transfer-form/transfer-form.component';

/** Money moved between the person's accounts. A transfer is not spending and not income. */
@Component({
  selector: 'app-transfers-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, AsyncPipe, DatePipe, LedgerRowComponent],
  templateUrl: './transfers-page.component.html',
  styleUrls: ['./transfers-page.component.scss'],
})
export class TransfersPageComponent implements OnInit, OnDestroy {
  readonly transfers = inject(TransferService);
  private readonly accounts = inject(AccountService);
  private readonly modal = inject(ModalController);
  private readonly sheets = inject(ActionSheetController);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;
  private all: Account[] = [];
  active: Account[] = [];
  loaded = false;

  async ngOnInit(): Promise<void> {
    this.sub = this.accounts.accounts$.subscribe(() => this.refresh());
    await Promise.all([this.accounts.load(), this.transfers.load()]);
    this.refresh();
    this.loaded = true;
    this.cdr.markForCheck();
    void this.transfers.sync();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get canAdd(): boolean {
    return this.active.length >= 2;
  }

  private refresh(): void {
    this.all = this.accounts.accounts;
    this.active = this.all.filter((a) => !a.isArchived);
    this.cdr.markForCheck();
  }

  name(id: string): string {
    return this.all.find((a) => a.id === id)?.name ?? '—';
  }

  get lang(): string {
    return this.t.currentLang || 'en';
  }

  title(t: Transfer): string {
    return this.t.instant('TRANSFERS.FROM_TO', { from: this.name(t.fromAccountId), to: this.name(t.toAccountId) });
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

  /** What can be done with one transfer (the swipe shortcut does the same). */
  async actions(t: Transfer): Promise<void> {
    const sheet = await this.sheets.create({
      header: this.title(t),
      buttons: [
        { text: this.t.instant('COMMON.DELETE'), role: 'destructive', handler: () => void this.transfers.remove(t.id) },
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }
}
