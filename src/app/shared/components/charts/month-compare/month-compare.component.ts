import { ChangeDetectionStrategy, Component, DOCUMENT, computed, inject, input, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { formatCurrency } from 'src/app/shared/utils/currency.util';

const W = 320;
const H = 130;
const PAD = 6;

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
    <h3 class="title">{{ 'HOME.COMPARE_TITLE' | translate : { month: previousLabel() } }}</h3>
    <p class="headline">
      @if (gap() === null) {
        {{ 'HOME.COMPARE_NONE' | translate : { month: previousLabel() } }}
      } @else if (gap() === 0) {
        {{ 'HOME.COMPARE_SAME' | translate }}
      } @else {
        <strong [class.less]="gap()! < 0" [class.more]="gap()! > 0">
          {{ (gap()! < 0 ? 'HOME.COMPARE_LESS' : 'HOME.COMPARE_MORE') | translate : { value: money(abs(gap()!)) } }}
        </strong>
        @if (running()) { {{ 'HOME.COMPARE_SO_FAR' | translate }} }
      }
    </p>

    <svg
      [attr.viewBox]="'0 0 ' + w + ' ' + h"
      role="img"
      [attr.aria-label]="'HOME.COMPARE_CHART_ARIA' | translate : { current: money(last(currentTotals())), previous: money(last(previousTotals())), month: previousLabel() }"
      (pointerdown)="pick($event)"
      (pointermove)="pick($event)"
    >
      <line class="base" x1="0" [attr.x2]="w" [attr.y1]="h - pad" [attr.y2]="h - pad" />
      @if (gap() !== null) {<polyline class="before" [attr.points]="points(previousTotals())" />}
      <polyline class="now" [attr.points]="points(currentTotals())" />
      @if (picked() !== null) {
        <line class="cursor" [attr.x1]="x(picked()!)" [attr.x2]="x(picked()!)" y1="0" [attr.y2]="h - pad" />
      }
      @if (currentTotals().length) {
        <circle class="dot" [attr.cx]="x(currentTotals().length - 1)" [attr.cy]="y(last(currentTotals()))" r="5" />
      }
    </svg>

    <p class="readout" aria-live="polite">
      @if (picked() !== null) {
        {{ 'HOME.COMPARE_DAY' | translate : { n: picked()! + 1 } }}:
        @if (picked()! < currentTotals().length) { <span dir="ltr">{{ money(currentTotals()[picked()!]) }}</span> ·}
        @if (gap() !== null) { {{ previousLabel() }} <span dir="ltr">{{ money(previousTotals()[min(picked()!, previousTotals().length - 1)]) }}</span> }
      }
    </p>

    <ul class="legend">
      <li><span class="key key--now"></span>{{ currentLabel() }}</li>
      @if (gap() !== null) {<li><span class="key key--before"></span>{{ previousLabel() }}</li>}
    </ul>
  `,
  styles: [
    `
      :host { display: block; }
      .title { margin: 0; font-size: var(--mf-text-callout); font-weight: var(--mf-weight-semibold); color: var(--mf-ink); }
      .headline { margin: var(--mf-space-1) 0 var(--mf-space-3); font-size: var(--mf-text-footnote); color: var(--mf-ink-2); }
      .less { color: var(--mf-success); }
      .more { color: var(--mf-warning); }
      svg { display: block; width: 100%; touch-action: pan-y; overflow: visible; }
      polyline { fill: none; stroke-linecap: round; stroke-linejoin: round; }
      .now { stroke: var(--mf-primary); stroke-width: 2.5; }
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
  readonly picked = signal<number | null>(null);
  readonly currentTotals = computed(() => runningTotals(this.current()));
  readonly previousTotals = computed(() => runningTotals(this.previous()));
  readonly gap = computed(() => monthGap(this.currentTotals(), this.previousTotals(), this.running()));
  private readonly days = computed(() => Math.max(31, this.current().length, this.previous().length));
  private readonly top = computed(() => Math.max(1, ...this.currentTotals(), ...this.previousTotals()));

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

  pick(event: PointerEvent): void {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    let share = (event.clientX - box.left) / box.width;
    if (this.rtl()) share = 1 - share;
    const day = Math.round(((share * W - PAD) / (W - PAD * 2)) * (this.days() - 1));
    const lastDay = Math.max(this.current().length, this.previous().length) - 1;
    this.picked.set(Math.max(0, Math.min(day, lastDay)));
  }
}
