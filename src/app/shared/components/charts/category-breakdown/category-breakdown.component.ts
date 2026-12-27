import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { formatCurrency } from 'src/app/shared/utils/currency.util';

export interface CategorySpend {
  name: string;
  value: number;
  color?: string;
  icon?: string;
}

export interface CategoryRow extends CategorySpend {
  share: number;
  /** Against the period before; null when there is no period to compare with. */
  change: number | null;
  isNew: boolean;
}

export function categoryRows(current: CategorySpend[], previous: CategorySpend[] | null): CategoryRow[] {
  const total = current.reduce((n, c) => n + c.value, 0);
  const before = new Map((previous ?? []).map((c) => [c.name, c.value]));
  return [...current]
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value)
    .map((c) => ({
      ...c,
      share: total > 0 ? Math.round((c.value / total) * 100) : 0,
      change: before.size ? Math.round((c.value - (before.get(c.name) ?? 0)) * 1000) / 1000 : null,
      isNew: before.size > 0 && !before.has(c.name),
    }));
}

/** Where the money went: categories from the largest, each with its share and how it moved. */
@Component({
  selector: 'app-category-breakdown',
  standalone: true,
  imports: [IonicModule, RouterLink, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <h3 class="title">{{ 'HOME.WHERE_IT_WENT' | translate }}</h3>
      @if (rows().length) {
        <a class="all" routerLink="/transactions">{{ 'LEDGER.VIEW_ALL' | translate }}</a>
      }
    </div>
    @if (!rows().length) {
      <p class="meta" role="status">{{ 'NO_DATA' | translate }}</p>
    }
    <ul>
      @for (r of rows(); track r.name) {
        <li [style.--cat]="r.color || null">
          <span class="mark" aria-hidden="true"><ion-icon [name]="r.icon || 'pricetag-outline'"></ion-icon></span>
          <span class="text">
            <span class="name">{{ r.name }}</span>
            <span class="meta">{{ r.share }}%</span>
          </span>
          <span class="end">
            <span class="amount" dir="ltr">{{ money(r.value) }}</span>
            @if (r.isNew) {
              <span class="chip">{{ 'HOME.CATEGORY_NEW' | translate }}</span>
            } @else if (r.change === 0) {
              <span class="chip">{{ 'HOME.COMPARE_SAME' | translate }}</span>
            } @else if (r.change !== null) {
              <span class="chip" [class.less]="r.change < 0" [class.more]="r.change > 0">
                <span aria-hidden="true">{{ r.change < 0 ? '↓' : '↑' }}</span>
                {{ (r.change < 0 ? 'HOME.COMPARE_LESS' : 'HOME.COMPARE_MORE') | translate : { value: money(abs(r.change)) } }}
              </span>
            }
          </span>
          <span class="share" aria-hidden="true" [style.inline-size.%]="r.share"></span>
        </li>
      }
    </ul>
  `,
  styles: [
    `
      :host { display: block; }
      .head { display: flex; justify-content: space-between; align-items: center; gap: var(--mf-space-3); margin-bottom: var(--mf-space-2); }
      .title { margin: 0; font-size: var(--mf-text-callout); font-weight: var(--mf-weight-semibold); color: var(--mf-ink); }
      .all { display: inline-flex; align-items: center; min-height: var(--mf-touch-target); color: var(--mf-primary); font-size: var(--mf-text-footnote); font-weight: var(--mf-weight-semibold); text-decoration: none; }
      ul { display: flex; flex-direction: column; gap: var(--mf-space-2); margin: 0; padding: 0; list-style: none; }
      li { --cat: var(--mf-cat-8); position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: var(--mf-space-1) var(--mf-space-3); padding: 10px 10px 12px; border-radius: 16px; background: var(--mf-row-tint); overflow: hidden; }
      .mark { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 14px; background: color-mix(in srgb, var(--cat) 14%, transparent); color: color-mix(in srgb, var(--cat) 82%, var(--mf-ink)); }
      .mark ion-icon { font-size: 20px; }
      .text { display: flex; flex: 1 1 5em; flex-direction: column; min-width: 0; }
      .name { overflow-wrap: anywhere; color: var(--mf-ink); font-size: var(--mf-text-callout); }
      .end { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; margin-inline-start: auto; }
      .amount { color: var(--mf-ink); font-weight: var(--mf-weight-semibold); font-variant-numeric: tabular-nums; }
      .meta { font-size: var(--mf-text-caption); color: var(--mf-ink-2); }
      .chip { padding: 2px 8px; border-radius: var(--mf-radius-pill); background: color-mix(in srgb, var(--mf-ink-2) 12%, transparent); color: var(--mf-ink-2); font-size: var(--mf-text-caption); font-weight: var(--mf-weight-semibold); }
      .chip.less { background: color-mix(in srgb, var(--mf-success) 14%, transparent); color: var(--mf-success); }
      .chip.more { background: color-mix(in srgb, var(--mf-warning) 14%, transparent); color: var(--mf-warning); }
      .share { position: absolute; inset-block-end: 0; inset-inline-start: 0; height: 4px; border-start-end-radius: 4px; border-end-end-radius: 4px; background: var(--cat); }
    `,
  ],
})
export class CategoryBreakdownComponent {
  readonly current = input<CategorySpend[]>([]);
  /** The same categories over the period before; null when the range has none. */
  readonly previous = input<CategorySpend[] | null>(null);
  readonly currency = input('');
  readonly lang = input<string | undefined>(undefined);

  readonly rows = computed(() => categoryRows(this.current(), this.previous()));
  abs = Math.abs;
  money = (value: number) => formatCurrency(value, this.currency(), this.lang());
}
