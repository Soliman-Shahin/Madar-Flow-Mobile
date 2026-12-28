import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { IonicModule } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { RecurringItem, daysUntil } from 'src/app/core/recurring/recurring-detect';
import { RecurringService } from 'src/app/core/recurring/recurring.service';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { LedgerRowComponent } from 'src/app/shared/ui/ledger-row/ledger-row.component';
import { moneyDecimals } from 'src/app/shared/utils/currencies';
import { AmountComponent } from 'src/app/shared/ui/amount/amount.component';
import { OrbitLinesComponent } from 'src/app/shared/ui/orbit-lines/orbit-lines.component';
import { roundMoney } from 'src/app/core/accounts/account-balance';

/** Payments that come back every month, found from what the person recorded. */
@Component({
  selector: 'app-recurring-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, LedgerRowComponent, AmountComponent, OrbitLinesComponent],
  templateUrl: './recurring-page.component.html',
  styleUrls: ['./recurring-page.component.scss'],
})
export class RecurringPageComponent implements OnInit, OnDestroy {
  readonly service = inject(RecurringService);
  private readonly profile = inject(ProfileService);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;

  items: RecurringItem[] = [];
  loaded = false;
  currency = '';

  ngOnInit(): void {
    this.currency = this.profile.getProfile()?.currency ?? '';
    this.sub = this.service.items$.subscribe((list) => {
      this.items = list;
      this.cdr.markForCheck();
    });
    void this.service.refresh().then(() => {
      this.loaded = true;
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  /** What the found payments add up to in a month. */
  get total(): number {
    return roundMoney(this.items.reduce((sum, i) => sum + i.amount, 0), moneyDecimals(this.currency));
  }

  get nearest(): RecurringItem | undefined {
    return [...this.items].sort((a, b) => daysUntil(a.next) - daysUntil(b.next))[0];
  }

  num(n: number): string {
    return new Intl.NumberFormat(this.t.currentLang || undefined, { maximumFractionDigits: moneyDecimals(this.currency) }).format(n);
  }

  dueText(i: RecurringItem): string {
    const d = daysUntil(i.next);
    if (d < 0) return this.t.instant('RECURRING.LATE', { n: -d });
    if (d === 0) return this.t.instant('RECURRING.TODAY');
    if (d === 1) return this.t.instant('RECURRING.TOMORROW');
    return this.t.instant('RECURRING.IN_DAYS', { n: d });
  }

  async notRecurring(i: RecurringItem): Promise<void> {
    await this.service.dismiss(i.key);
  }
}
