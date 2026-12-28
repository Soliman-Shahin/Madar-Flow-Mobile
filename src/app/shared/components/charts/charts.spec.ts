import { Type } from '@angular/core';
import { bare } from 'src/testing/bare';
import { BarChartComponent } from './bar-chart/bar-chart.component';

const data = [{ name: 'Food', value: 300 }, { name: 'Fun', value: 100 }, { name: 'Rent', value: 0 }];
/** The class with a real element to draw in, and the animation already over. */
function draw<T>(component: Type<T>, input: any = data) {
  const x = bare<any>(component as any, [], { data: input, animationDuration: 0, chartWrapper: { nativeElement: { clientWidth: 600, getBoundingClientRect: () => new DOMRect(0, 0, 600, 300) } } });
  spyOn(window, 'requestAnimationFrame').and.callFake((f) => (f(performance.now() + 5000), 0));
  x.c.ngOnInit();
  return x;
}

describe('BarChartComponent', () => {
  it('draws one bar for each value', () => {
    const { c } = draw(BarChartComponent);
    expect(c.getBarHeight(300)).not.toBe(c.getBarHeight(100));
    expect(c.getBarColor(c.chartData[0])).not.toBe(c.getBarColor(c.chartData[1]));
    const clicked: any[] = [];
    c.dataPointClick?.subscribe((x: any) => clicked.push(x));
    c.barClick?.subscribe((x: any) => clicked.push(x));
    c.onBarClick(data[1]);
    expect(clicked).toEqual([data[1]]);
    c.onMouseLeave();
    expect(c.tooltipVisible).toBeFalse();
  });

  it('keeps each colour with its bar when right-to-left reverses them', () => {
    const { c } = draw(BarChartComponent);
    const colours = () => Object.fromEntries(c.chartData.map((x: any) => [x.name, c.getBarColor(x)]));
    c.directionService = { currentDirection: 'ltr' };
    c.ngOnChanges({ data: {} });
    const ltr = colours();
    c.directionService = { currentDirection: 'rtl' };
    c.ngOnChanges({ data: {} });
    expect(c.chartData[0].name).toBe('Rent');
    expect(colours()).toEqual(ltr);
    expect(ltr['Food']).toBe('var(--mf-income)');
  });
});
