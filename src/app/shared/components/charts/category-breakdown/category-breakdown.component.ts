import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { formatCurrency } from 'src/app/shared/utils/currency.util';

export interface CategorySpend {
  name: string;
  value: number;
  color?: string;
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
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 class="title">{{ 'HOME.WHERE_IT_WENT' | translate }}</h3>
    @if (!rows().length) {
      <p class="meta" role="status">{{ 'NO_DATA' | translate }}</p>
    }
    <ul>
      @for (r of rows(); track r.name) {
        <li>
          <div class="line">
            <span class="name">{{ r.name }}</span>
            <span class="amount" dir="ltr">{{ money(r.value) }}</span>
          </div>
          <div class="track" aria-hidden="true"><span [style.inline-size.%]="r.share" [style.background]="r.color || null"></span></div>
          <div class="line meta">
            <span>{{ r.share }}%</span>
            @if (r.isNew) {
              <span>{{ 'HOME.CATEGORY_NEW' | translate }}</span>
            } @else if (r.change === 0) {
              <span>{{ 'HOME.COMPARE_SAME' | translate }}</span>
            } @else if (r.change !== null) {
              <span [class.less]="r.change < 0" [class.more]="r.change > 0">
                {{ (r.change < 0 ? 'HOME.COMPARE_LESS' : 'HOME.COMPARE_MORE') | translate : { value: money(abs(r.change)) } }}
              </span>
            }
          </div>
        </li>
      }
    </ul>
  `,
  styles: [
    `
      :host { display: block; }
      .title { margin: 0 0 var(--mf-space-3); font-size: var(--mf-text-callout); font-weight: var(--mf-weight-semibold); color: var(--mf-ink); }
      ul { display: flex; flex-direction: column; gap: var(--mf-space-4); margin: 0; padding: 0; list-style: none; }
      .line { display: flex; justify-content: space-between; gap: var(--mf-space-3); align-items: baseline; }
      .name { min-width: 0; overflow-wrap: anywhere; color: var(--mf-ink); font-size: var(--mf-text-callout); }
      .amount { flex: 0 0 auto; color: var(--mf-ink); font-weight: var(--mf-weight-semibold); font-variant-numeric: tabular-nums; }
      .track { height: 6px; margin: 6px 0 4px; border-radius: var(--mf-radius-pill); background: var(--mf-surface-sunken); overflow: hidden; }
      .track span { display: block; height: 100%; border-radius: inherit; background: var(--mf-primary); }
      .meta { font-size: var(--mf-text-caption); color: var(--mf-ink-2); }
      .less { color: var(--mf-success); }
      .more { color: var(--mf-warning); }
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
