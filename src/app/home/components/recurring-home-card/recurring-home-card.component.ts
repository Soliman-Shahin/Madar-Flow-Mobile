import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { RecurringItem, daysUntil } from 'src/app/core/recurring/recurring-detect';
import { RecurringService } from 'src/app/core/recurring/recurring.service';

/** Shown only when a repeating payment falls due in the next few days. */
@Component({
  selector: 'app-recurring-home-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, RouterLink],
  styleUrls: ['../capture-home-card/capture-home-card.component.scss'],
  template: `
    @if (soon.length) {
      <section class="chc" [attr.aria-label]="'RECURRING.TITLE' | translate">
        <a class="chc__row" routerLink="/recurring">
          <ion-icon name="repeat-outline" aria-hidden="true"></ion-icon>
          <span class="chc__text">
            <strong>{{ 'RECURRING.SOON' | translate: { n: soon.length } }}</strong>
            <span>{{ names }}</span>
          </span>
          <ion-icon name="chevron-forward" class="chc__go" flip-rtl aria-hidden="true"></ion-icon>
        </a>
      </section>
    }
  `,
})
export class RecurringHomeCardComponent implements OnInit, OnDestroy {
  private readonly service = inject(RecurringService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;
  soon: RecurringItem[] = [];
  names = '';

  ngOnInit(): void {
    this.sub = this.service.items$.subscribe((list) => {
      this.soon = list.filter((i) => daysUntil(i.next) <= 3);
      this.names = this.soon.slice(0, 3).map((i) => i.label).join('، ');
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }
}
