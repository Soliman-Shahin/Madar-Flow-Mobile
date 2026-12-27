import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { AmountComponent } from '../amount/amount.component';
import { OrbitLinesComponent } from '../orbit-lines/orbit-lines.component';

/**
 * The one big number of a screen: a label, the amount, and whatever quiet facts the screen
 * projects under it. It wears the same flat brand field as the month hero, so Home and the Money
 * tab look like parts of one app. The mask button hides the digits (privacy mode) when asked.
 */
let nextHeroId = 0;

@Component({
  selector: 'app-balance-hero',
  standalone: true,
  imports: [OrbitLinesComponent, IonicModule, TranslateModule, AmountComponent],
  templateUrl: './balance-hero.component.html',
  // the field, the label, the amount and the mask button are the month hero's own
  styleUrls: ['./balance-hero.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BalanceHeroComponent {
  /** Each hero names itself: two pages can be alive at once. */
  readonly labelId = `mf-balance-label-${nextHeroId++}`;
  readonly label = input.required<string>();
  readonly amount = input<number | null | undefined>(null);
  readonly currency = input<string | null | undefined>(null);
  /** Shows the mask button when the screen supports hiding amounts. */
  readonly maskable = input(false);
  readonly masked = input(false);
  readonly maskedChange = output<boolean>();

  toggleMasked(): void {
    this.maskedChange.emit(!this.masked());
  }
}
