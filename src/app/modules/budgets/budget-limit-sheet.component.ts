import { ChangeDetectionStrategy, Component, ElementRef, Input, OnInit, ViewChild, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';

/**
 * Asks for a monthly limit. One field, a clear save, and a quiet way to remove an
 * existing limit, in the same bottom sheet the other short questions use.
 */
@Component({
  selector: 'app-budget-limit-sheet',
  standalone: true,
  // FormsModule is what keeps the <form> from being sent by the browser (which reloads the app)
  imports: [IonicModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../shared/components/prompt-sheets/prompt-sheets.scss', './budget-limit-sheet.component.scss'],
  template: `
    <div class="mf-sheet__grabber" aria-hidden="true"></div>
    <form class="mf-prompt" role="dialog" aria-labelledby="bl-title" (ngSubmit)="save()">
      <div class="mf-prompt__icon">
        <ion-icon [name]="icon" aria-hidden="true"></ion-icon>
      </div>
      <h2 id="bl-title" class="mf-prompt__title">{{ heading }}</h2>
      <p class="mf-prompt__lead">{{ 'BUDGET.SET_HINT' | translate }}</p>

      <label class="mf-limit">
        <input
          #field
          class="mf-limit__input"
          type="number"
          inputmode="decimal"
          min="0"
          step="any"
          name="amount"
          dir="ltr"
          [value]="value()"
          (input)="value.set($any($event.target).value)"
          [attr.aria-label]="heading"
        />
        <span class="mf-limit__currency" dir="ltr">{{ currency }}</span>
      </label>

      <div class="mf-prompt__actions">
        <button type="submit" class="mf-prompt__primary" [disabled]="!valid()">{{ 'COMMON.SAVE' | translate }}</button>
        @if (hasLimit) {
          <button type="button" class="mf-prompt__secondary" (click)="remove()">{{ 'BUDGET.REMOVE' | translate }}</button>
        }
      </div>
    </form>
  `,
})
export class BudgetLimitSheetComponent implements OnInit {
  // not named `modal`: Ionic puts the sheet element on a property of that name
  private readonly modalCtrl = inject(ModalController);
  @ViewChild('field') field?: ElementRef<HTMLInputElement>;

  @Input() heading = '';
  @Input() icon = 'pie-chart-outline';
  @Input() currency = '';
  @Input() amount: number | null = null;

  readonly value = signal('');

  get hasLimit(): boolean {
    return !!this.amount;
  }

  ngOnInit(): void {
    this.value.set(this.amount ? String(this.amount) : '');
    setTimeout(() => this.field?.nativeElement.focus(), 300);
  }

  valid(): boolean {
    const n = Number(this.value());
    return Number.isFinite(n) && n > 0;
  }

  save(): void {
    if (this.valid()) void this.modalCtrl.dismiss({ amount: Number(this.value()) }, 'save');
  }

  remove(): void {
    void this.modalCtrl.dismiss({ amount: null }, 'save');
  }
}
