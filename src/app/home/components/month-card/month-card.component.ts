import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { AmountComponent } from 'src/app/shared/ui/amount/amount.component';
import { ExpenseComparison } from 'src/app/shared/models/expense-comparison.model';

/**
 * The month beside the balance: what came in, what went out, and how much of the income is gone.
 * Quiet by design; the balance above it is the one big number.
 */
@Component({
  selector: 'app-month-card',
  standalone: true,
  imports: [DecimalPipe, IonicModule, TranslateModule, AmountComponent],
  templateUrl: './month-card.component.html',
  styleUrls: ['./month-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.on-hero]': 'onHero()' },
})
export class MonthCardComponent {
  readonly income = input<number | null | undefined>(0);
  readonly expenses = input<number | null | undefined>(0);
  /** The part of the income that is listed in the profile and not recorded yet. */
  readonly expected = input(0);
  readonly currency = input<string | null | undefined>(null);
  readonly monthLabel = input<string>('');
  readonly comparison = input<ExpenseComparison | null>(null);
  readonly masked = input(false);
  /** Sits inside the balance field instead of on a card of its own. */
  readonly onHero = input(false);
  /** Days after today in the running month; null for any other month. */
  readonly daysLeft = input<number | null>(null);

  readonly hasIncome = computed(() => (this.income() ?? 0) > 0);
  readonly share = computed(() => (this.hasIncome() ? ((this.expenses() ?? 0) / (this.income() as number)) * 100 : null));
  readonly width = computed(() => Math.min(100, Math.max(0, this.share() ?? 0)));
  readonly rounded = computed(() => Math.round(this.share() ?? 0));
  readonly over = computed(() => (this.share() ?? 0) > 100);
  readonly percent = computed(() => Math.round(Math.abs(this.comparison()?.percentage ?? 0)));
}
