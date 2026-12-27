import { ChangeDetectionStrategy, Component, DOCUMENT, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { formatCurrency } from 'src/app/shared/utils/currency.util';

const W = 320;
const H = 130;
const PAD = 6;

let nextChartId = 0;

/** Running total per day. */
export function runningTotals(daily: number[]): number[] {
  let sum = 0;
  return daily.map((v) => Math.round((sum += v) * 1000) / 1000);
}

/**
 * How far this month is from the one before: at the same day while the month is running, whole
 * month against whole month once it is over. Null when there is nothing to compare with.
 */
export function monthGap(current: number[], previous: number[], running: boolean): number | null {
  if (!current.length || !previous[previous.length - 1]) return null;
  const at = running ? Math.min(current.length, previous.length) - 1 : previous.length - 1;
  return Math.round((current[current.length - 1] - previous[at]) * 1000) / 1000;
}

/** This month's spending, day by day, over the month before: one solid line against one dashed. */
@Component({
  selector: 'app-month-compare',
  standalone: true,
  imports: [TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <h3 class="title">{{ 'HOME.COMPARE_TITLE' | translate : { month: previousLabel() } }}</h3>
      @if (gap(); as g) {
        <span class="chip" [class.less]="g < 0" [class.more]="g > 0">
          <span aria-hidden="true">{{ g < 0 ? '↓' : '↑' }}</span>
          {{ (g < 0 ? 'HOME.COMPARE_LESS' : 'HOME.COMPARE_MORE') | translate : { value: money(abs(g)) } }}
          @if (running()) { <span class="visually-hidden">{{ 'HOME.COMPARE_SO_FAR' | translate }}</span> }
        </span>
      }
    </div>
    @if (gap() === null) {
      <p class="headline">{{ 'HOME.COMPARE_NONE' | translate : { month: previousLabel() } }}</p>
    } @else if (gap() === 0) {
      <p class="headline">{{ 'HOME.COMPARE_SAME' | translate }}</p>
    }

    <svg
      [attr.viewBox]="'0 0 ' + w + ' ' + h"
      role="img"
      [attr.aria-label]="'HOME.COMPARE_CHART_ARIA' | translate : { current: money(last(currentTotals())), previous: money(last(previousTotals())), month: previousLabel() }"
      tabindex="0"
      (pointerdown)="pick($event)"
      (pointermove)="pick($event)"
      (keydown)="step($event)"
      (blur)="picked.set(null)"
    >
      <defs>
        <linearGradient [attr.id]="id + '-line'" gradientUnits="userSpaceOnUse" [attr.x1]="x(0)" [attr.x2]="x(lastDay())" y1="0" y2="0">
          <stop class="from" offset="0" />
          <stop class="to" offset="1" />
        </linearGradient>
        <linearGradient [attr.id]="id + '-area'" x1="0" y1="0" x2="0" y2="1">
          <stop class="wash" offset="0" stop-opacity="0.25" />
          <stop class="wash" offset="1" stop-opacity="0" />
        </linearGradient>
      </defs>
      @for (line of [pad, h / 2, h - pad]; track line) {
        <line class="base" x1="0" [attr.x2]="w" [attr.y1]="line" [attr.y2]="line" />
      }
      @if (gap() !== null) {<polyline class="before" [attr.points]="points(previousTotals())" />}
      @if (currentTotals().length) {
        <polygon [attr.fill]="'url(#' + id + '-area)'" [attr.points]="area()" />
      }
      <polyline class="now" [attr.stroke]="'url(#' + id + '-line)'" [attr.points]="points(currentTotals())" />
      @if (picked() !== null) {
        <line class="cursor" [attr.x1]="x(picked()!)" [attr.x2]="x(picked()!)" y1="0" [attr.y2]="h - pad" />
      }
      @if (currentTotals().length) {
        <circle class="dot" [attr.cx]="x(currentTotals().length - 1)" [attr.cy]="y(last(currentTotals()))" r="6" />
        @if (picked() === null) {
          <!-- the figure at today, on the chart's side of the dot -->
          <g class="pill" aria-hidden="true">
            <rect [attr.x]="pill().x" [attr.y]="pill().y" [attr.width]="pill().width" height="24" rx="12" />
            <text [attr.x]="pill().x + pill().width / 2" [attr.y]="pill().y + 16" text-anchor="middle" direction="ltr">{{ pill().text }}</text>
          </g>
        }
      }
    </svg>

    <p class="readout" aria-live="polite">
      @if (picked() !== null) {
        {{ 'HOME.COMPARE_DAY' | translate : { n: picked()! + 1 } }}:
        @if (picked()! < currentTotals().length) { <span dir="ltr">{{ money(currentTotals()[picked()!]) }}</span> ·}
        @if (gap() !== null) { {{ previousLabel() }} <span dir="ltr">{{ money(previousTotals()[min(picked()!, previousTotals().length - 1)]) }}</span> }
      }
    </p>

    <div class="foot">
      <span>{{ 'HOME.COMPARE_DAY' | translate : { n: 1 } }}</span>
      <ul class="legend">
        <li><span class="key key--now"></span>{{ currentLabel() }}</li>
        @if (gap() !== null) {<li><span class="key key--before"></span>{{ previousLabel() }}</li>}
      </ul>
      <span>{{ 'HOME.COMPARE_DAY' | translate : { n: days() } }}</span>
    </div>
  `,
  styles: [
    `
      :host { display: block; }
      .head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--mf-space-2); margin-bottom: var(--mf-space-2); }
      .chip { padding: 2px 10px; border-radius: var(--mf-radius-pill); font-size: var(--mf-text-caption); font-weight: var(--mf-weight-semibold); }
      .chip.less { background: color-mix(in srgb, var(--mf-success) 14%, transparent); }
      .chip.more { background: color-mix(in srgb, var(--mf-warning) 14%, transparent); }
      .foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--mf-space-2); font-size: var(--mf-text-caption); color: var(--mf-ink-2); }
      .from { stop-color: var(--mf-accent-to); }
      .to { stop-color: var(--mf-accent-from); }
      .wash { stop-color: var(--mf-accent-from); }
      .pill rect { fill: var(--mf-surface-raised); }
      .pill text { fill: var(--mf-ink); font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
      .title { margin: 0; font-size: var(--mf-text-callout); font-weight: var(--mf-weight-semibold); color: var(--mf-ink); }
      .headline { margin: var(--mf-space-1) 0 var(--mf-space-3); font-size: var(--mf-text-footnote); color: var(--mf-ink-2); }
      .less { color: var(--mf-success); }
      .more { color: var(--mf-warning); }
      svg { display: block; width: 100%; touch-action: pan-y; overflow: visible; }
      svg:focus { outline: none; }
      svg:focus-visible { outline: 2px solid var(--mf-focus-ring); outline-offset: 2px; border-radius: var(--mf-radius-md); }
      polyline { fill: none; stroke-linecap: round; stroke-linejoin: round; }
      .now { stroke-width: 3; }
      .before { stroke: var(--mf-ink-3); stroke-width: 1.5; stroke-dasharray: 5 4; }
      .base, .cursor { stroke: var(--mf-separator); stroke-width: 1; }
      .dot { fill: var(--mf-primary); stroke: var(--mf-surface); stroke-width: 2; }
      .readout { min-height: 1.4em; margin: var(--mf-space-1) 0; font-size: var(--mf-text-caption); color: var(--mf-ink-2); }
      .legend { display: flex; gap: var(--mf-space-4); margin: 0; padding: 0; list-style: none; font-size: var(--mf-text-caption); color: var(--mf-ink-2); }
      .legend li { display: flex; align-items: center; gap: 6px; }
      .key { width: 16px; border-top: 2.5px solid var(--mf-primary); }
      .key--before { border-top: 1.5px dashed var(--mf-ink-3); }
    `,
  ],
})
export class MonthCompareComponent {
  /** Spending per day; the running month stops at today. */
  readonly current = input<number[]>([]);
  readonly previous = input<number[]>([]);
  readonly running = input(false);
  readonly currentLabel = input('');
  readonly previousLabel = input('');
  readonly currency = input('');
  readonly lang = input<string | undefined>(undefined);

  private readonly document = inject(DOCUMENT);
  readonly w = W;
  readonly h = H;
  readonly pad = PAD;
  /** The day being read. Another month starts with none. Keyed on the names: the arrays are remade on every change detection. */
  readonly picked = linkedSignal<string, number | null>({ source: () => this.currentLabel() + '|' + this.previousLabel(), computation: () => null });
  readonly currentTotals = computed(() => runningTotals(this.current()));
  readonly previousTotals = computed(() => runningTotals(this.previous()));
  readonly gap = computed(() => monthGap(this.currentTotals(), this.previousTotals(), this.running()));
  readonly days = computed(() => Math.max(31, this.current().length, this.previous().length));
  private readonly top = computed(() => Math.max(1, ...this.currentTotals(), ...this.previousTotals()));

  /** Its own gradient ids: two charts can be alive at once. */
  readonly id = `mf-compare-${nextChartId++}`;
  readonly lastDay = computed(() => Math.max(0, this.currentTotals().length - 1));

  abs = Math.abs;
  min = Math.min;
  last = (totals: number[]) => totals[totals.length - 1] ?? 0;
  money = (value: number) => formatCurrency(value, this.currency(), this.lang());

  private rtl(): boolean {
    return this.document.documentElement.dir === 'rtl';
  }

  x(day: number): number {
    const along = PAD + (day / (this.days() - 1)) * (W - PAD * 2);
    return this.rtl() ? W - along : along;
  }

  y(value: number): number {
    return H - PAD - (value / this.top()) * (H - PAD * 2);
  }

  points(totals: number[]): string {
    return totals.map((v, i) => `${this.x(i)},${this.y(v)}`).join(' ');
  }

  area(): string {
    const totals = this.currentTotals();
    return `${this.points(totals)} ${this.x(totals.length - 1)},${H - PAD} ${this.x(0)},${H - PAD}`;
  }

  /** Where the figure at today goes: beside the dot, towards day 1, inside the chart. */
  pill(): { x: number; y: number; width: number; text: string } {
    const total = this.last(this.currentTotals());
    const text = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(total);
    const width = text.length * 8 + 18;
    const dot = this.x(this.lastDay());
    const towardsStart = this.lastDay() > this.days() / 2;
    const x = towardsStart !== this.rtl() ? dot - 8 - width : dot + 8;
    return { x: Math.max(0, Math.min(W - width, x)), y: Math.min(H - PAD - 26, this.y(total) + 8), width, text };
  }

  pick(event: PointerEvent): void {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    let share = (event.clientX - box.left) / box.width;
    if (this.rtl()) share = 1 - share;
    const day = Math.round(((share * W - PAD) / (W - PAD * 2)) * (this.days() - 1));
    this.choose(day);
  }

  /** The keyboard's way to the same figures: arrows move by a day, Escape lets go. */
  step(event: KeyboardEvent): void {
    const forward = this.rtl() ? 'ArrowLeft' : 'ArrowRight';
    const back = this.rtl() ? 'ArrowRight' : 'ArrowLeft';
    if (event.key === 'Escape') {
      this.picked.set(null);
    } else if (event.key === forward || event.key === back) {
      event.preventDefault();
      const from = this.picked() ?? this.lastDay();
      this.choose(this.picked() === null ? from : from + (event.key === forward ? 1 : -1));
    }
  }

  private choose(day: number): void {
    const lastDay = Math.max(this.current().length, this.previous().length) - 1;
    this.picked.set(Math.max(0, Math.min(day, lastDay)));
  }
}
