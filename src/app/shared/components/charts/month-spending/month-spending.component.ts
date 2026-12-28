import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { NamedValue } from 'src/app/shared/models';
import { formatCurrency } from 'src/app/shared/utils/currency.util';

export interface MonthSpend {
  year: number;
  month: number;
  value: number;
}

/** Days summed into months, starting from the first month with spending. */
export function monthlyTotals(days: Array<{ value: number; date?: Date }>): MonthSpend[] {
  const months: MonthSpend[] = [];
  for (const { value, date } of days) {
    if (!date) continue;
    const last = months[months.length - 1];
    if (last && last.year === date.getFullYear() && last.month === date.getMonth() + 1) last.value += value;
    else months.push({ year: date.getFullYear(), month: date.getMonth() + 1, value });
  }
  const first = months.findIndex((m) => m.value > 0);
  return first < 0 ? [] : months.slice(first).map((m) => ({ ...m, value: Math.round(m.value * 1000) / 1000 }));
}

/** The usual month: the running one is not finished, so it does not pull the figure down. */
export function monthlyAverage(months: MonthSpend[], now = new Date()): number | null {
  const full = months.filter((m) => m.year !== now.getFullYear() || m.month !== now.getMonth() + 1);
  return full.length ? Math.round((full.reduce((n, m) => n + m.value, 0) / full.length) * 100) / 100 : null;
}

/** Spending by month, one column each, against the usual month. */
@Component({
  selector: 'app-month-spending',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3 class="title">{{ 'HOME.MONTHLY_EXPENSES' | translate }}</h3>
    @if (!columns().length) {
      <p class="meta" role="status">{{ 'NO_DATA' | translate }}</p>
    } @else {
      <p class="meta">
        @if (average() !== null) {
          {{ 'HOME.SPEND_AVERAGE' | translate }} <span dir="ltr">{{ money(average()!) }}</span>
        }
      </p>
      <div class="plot">
        @if (average() !== null) {
          <span class="average" aria-hidden="true" [style.bottom.%]="height(average()!)"></span>
        }
        @for (c of columns(); track c.key; let i = $index) {
          <button type="button" [attr.aria-pressed]="picked() === i" [attr.aria-label]="c.long + ': ' + money(c.value)" (click)="picked.set(picked() === i ? null : i)">
            @if (shown(i)) {
              <span class="value" dir="ltr" aria-hidden="true">{{ short(c.value) }}</span>
            }
            <span class="bar" [class.current]="i === columns().length - 1" [style.height.%]="height(c.value)"></span>
          </button>
        }
      </div>
      <div class="names" aria-hidden="true">
        @for (c of columns(); track c.key; let i = $index) {
          <span [class.current]="i === columns().length - 1">{{ named(i) ? c.short : '' }}</span>
        }
      </div>
      <p class="meta readout" aria-live="polite">
        @if (picked() !== null) { {{ columns()[picked()!].long }}: <span dir="ltr">{{ money(columns()[picked()!].value) }}</span> }
      </p>
    }
  `,
  styles: [
    `
      :host { display: block; padding: var(--mf-space-4); border-radius: 20px; background: var(--mf-surface); }
      .title { margin: 0 0 var(--mf-space-1); font-size: var(--mf-text-callout); font-weight: var(--mf-weight-semibold); color: var(--mf-ink); }
      .meta { margin: 0; min-height: 1.4em; font-size: var(--mf-text-footnote); color: var(--mf-ink-2); }
      .readout { margin-top: var(--mf-space-1); }
      .plot, .names { display: flex; gap: 2px; }
      .plot { position: relative; height: 150px; margin-top: var(--mf-space-6); border-bottom: 1px solid var(--mf-separator); }
      button { flex: 1; min-width: 0; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; padding: 0; border: 0; background: none; cursor: pointer; }
      button:focus-visible { outline: 2px solid var(--mf-focus-ring); border-radius: var(--mf-radius-md); }
      /* above the average line, on the card's own colour, so the line never runs through a figure */
      .value { position: relative; z-index: 1; padding: 0 2px; margin-bottom: 4px; border-radius: 4px; background: var(--mf-surface); font-size: 11px; font-weight: var(--mf-weight-bold); line-height: 1.3; color: var(--mf-ink); white-space: nowrap; }
      .bar { width: 58%; border-radius: 6px 6px 0 0; background: color-mix(in srgb, var(--mf-spend) 55%, var(--mf-surface)); }
      .bar.current, button[aria-pressed='true'] .bar { background: var(--mf-spend); }
      .average { position: absolute; inset-inline: 0; border-top: 1.5px dashed var(--mf-ink-2); pointer-events: none; }
      .names { margin-top: 6px; }
      .names span { flex: 1; min-width: 0; display: flex; justify-content: center; font-size: var(--mf-text-caption); color: var(--mf-ink-2); white-space: nowrap; }
      .names span.current { color: var(--mf-ink); }
    `,
  ],
})
export class MonthSpendingComponent {
  /** Spending per day, each with its date. */
  readonly days = input<NamedValue[]>([]);
  readonly currency = input('');
  readonly lang = input<string | undefined>(undefined);

  private readonly months = computed(() => monthlyTotals(this.days()));
  readonly average = computed(() => monthlyAverage(this.months()));
  private readonly top = computed(() => Math.max(1, ...this.months().map((m) => m.value)));
  private readonly peak = computed(() => this.months().findIndex((m) => m.value === this.top()));
  readonly columns = computed(() => {
    const locale = this.lang() || 'en';
    const years = new Set(this.months().map((m) => m.year)).size > 1 && this.months().length > 12;
    const long = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
    const short = new Intl.DateTimeFormat(locale, { month: 'short', ...(years && { year: '2-digit' }) });
    return this.months().map((m) => {
      const date = new Date(m.year, m.month - 1, 1);
      return { key: `${m.year}-${m.month}`, value: m.value, long: long.format(date), short: short.format(date) };
    });
  });
  /** The column whose figure is read out; another period starts with none. */
  readonly picked = linkedSignal<string, number | null>({ source: () => this.columns().map((c) => c.key).join(), computation: () => null });

  money = (value: number) => formatCurrency(value, this.currency(), this.lang());
  short = (value: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  /** Room for the top tenth is left for the figure above the tallest column. */
  height = (value: number) => Math.max(value > 0 ? 2 : 0, (value / this.top()) * 86);
  /** Six columns can all carry a figure; more than that, only those that matter. */
  shown = (i: number) => this.columns().length <= 6 || i === this.columns().length - 1 || i === this.peak() || i === this.picked();
  /** About six names fit; counted from the newest, which is always named. */
  named = (i: number) => (this.columns().length - 1 - i) % Math.ceil(this.columns().length / 6) === 0;
}
