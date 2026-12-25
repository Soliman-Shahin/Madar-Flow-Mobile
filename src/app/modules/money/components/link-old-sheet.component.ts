import { ChangeDetectionStrategy, Component, Input, OnInit, inject, signal } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Account } from 'src/app/core/accounts/account.types';
import { moneyDecimals } from 'src/app/shared/utils/currencies';

/**
 * Picks the account the records made before accounts existed belong to, and says plainly what
 * that does to its balance before anything is changed. Opens as a bottom sheet, like the other
 * short questions.
 */
@Component({
  selector: 'app-link-old-sheet',
  standalone: true,
  imports: [IonicModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../../shared/components/prompt-sheets/prompt-sheets.scss', './link-old-sheet.component.scss'],
  template: `
    <div class="mf-sheet__grabber" aria-hidden="true"></div>
    <div class="mf-prompt" role="dialog" aria-labelledby="lo-title">
      <div class="mf-prompt__icon"><ion-icon name="link-outline" aria-hidden="true"></ion-icon></div>
      <h2 id="lo-title" class="mf-prompt__title">{{ 'ACCOUNTS.OLD_TITLE' | translate: { n: count } }}</h2>
      <p class="mf-prompt__lead">{{ 'ACCOUNTS.OLD_TEXT' | translate }}</p>

      <div class="mf-pick" role="radiogroup" [attr.aria-label]="'ACCOUNTS.OLD_PICK' | translate">
        @for (a of accounts; track a.id) {
          <button type="button" role="radio" class="mf-pick__row" [class.is-selected]="selected() === a.id" [attr.aria-checked]="selected() === a.id" (click)="selected.set(a.id)">
            <span class="mf-pick__name">{{ a.name }}</span>
            <span class="mf-pick__sub">{{ 'ACCOUNTS.KIND.' + a.kind.toUpperCase() | translate }}</span>
          </button>
        }
      </div>

      <p class="mf-pick__effect" role="status">{{ effect() }}</p>

      <div class="mf-prompt__actions">
        <button type="button" class="mf-prompt__primary" [disabled]="!selected()" (click)="link()">{{ 'ACCOUNTS.OLD_ACTION' | translate }}</button>
        <button type="button" class="mf-prompt__secondary" (click)="later()">{{ 'ACCOUNTS.GAP_LATER' | translate }}</button>
      </div>
    </div>
  `,
})
export class LinkOldSheetComponent implements OnInit {
  // not named `modal`: Ionic puts the sheet element on a property of that name
  private readonly modalCtrl = inject(ModalController);
  private readonly t = inject(TranslateService);

  @Input() accounts: Account[] = [];
  @Input() count = 0;
  @Input() net = 0;
  @Input() defaultId: string | null = null;

  readonly selected = signal<string | null>(null);

  ngOnInit(): void {
    this.selected.set(this.defaultId ?? this.accounts[0]?.id ?? null);
  }

  effect(): string {
    const a = this.accounts.find((x) => x.id === this.selected());
    if (!a) return '';
    const net = new Intl.NumberFormat(this.t.currentLang || undefined, { maximumFractionDigits: moneyDecimals(a.currency), signDisplay: 'exceptZero' }).format(this.net);
    return this.t.instant('ACCOUNTS.OLD_CONFIRM', { n: this.count, name: a.name, net, currency: a.currency });
  }

  link(): void {
    const id = this.selected();
    if (id) void this.modalCtrl.dismiss({ accountId: id }, 'link');
  }

  later(): void {
    void this.modalCtrl.dismiss(null, 'later');
  }
}
