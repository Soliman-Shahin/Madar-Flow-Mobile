import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { categoryRows } from '../category-breakdown/category-breakdown.component';
import { MonthCompareComponent, monthGap, runningTotals } from './month-compare.component';

describe('month against month', () => {
  const previous = runningTotals([10, 0, 30, 100]);

  it('compares a running month at the same day and a finished one whole', () => {
    const now = runningTotals([5, 5]);
    expect([monthGap(now, previous, true), monthGap(now, previous, false)]).toEqual([0, -130]);
  });

  it('says nothing when the month before had no spending', () => {
    expect(monthGap([5], [0, 0], true)).toBeNull();
    expect(monthGap([], previous, true)).toBeNull();
  });

  it('reads a day by keyboard and lets go of it when the month changes', () => {
    TestBed.configureTestingModule({ imports: [MonthCompareComponent, TranslateModule.forRoot()] });
    const f = TestBed.createComponent(MonthCompareComponent);
    const show = (current: number[], label: string) => {
      f.componentRef.setInput('current', current);
      f.componentRef.setInput('currentLabel', label);
      f.detectChanges();
    };
    const press = (key: string) => f.componentInstance.step(new KeyboardEvent('keydown', { key }));
    const back = document.documentElement.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    show([1, 2, 3], 'December');
    press(back);
    expect(f.componentInstance.picked()).toBe(2);
    press(back);
    expect(f.componentInstance.picked()).toBe(1);
    show([1, 2, 3], 'December'); // the parent remakes the array on every change detection
    expect(f.componentInstance.picked()).toBe(1);
    show([4], 'November');
    expect(f.componentInstance.picked()).toBeNull();
  });

  it('ranks categories with their share and movement', () => {
    const rows = categoryRows([{ name: 'Food', value: 25 }, { name: 'Rent', value: 75 }], [{ name: 'Rent', value: 80 }]);
    expect(rows.map((r) => [r.name, r.share, r.change, r.isNew])).toEqual([['Rent', 75, -5, false], ['Food', 25, 25, true]]);
    expect(categoryRows([{ name: 'Food', value: 1 }], [])[0].change).toBeNull();
  });
});
