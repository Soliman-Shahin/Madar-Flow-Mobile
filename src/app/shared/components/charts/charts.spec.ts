import { Type } from '@angular/core';
import { bare } from 'src/testing/bare';
import { BarChartComponent } from './bar-chart/bar-chart.component';
import { LineChartComponent } from './line-chart/line-chart.component';
import { PieChartComponent } from './pie-chart/pie-chart.component';

const data = [{ name: 'Food', value: 300 }, { name: 'Fun', value: 100 }, { name: 'Rent', value: 0 }];
/** The class with a real element to draw in, and the animation already over. */
function draw<T>(component: Type<T>, input: any = data) {
  const x = bare<any>(component as any, [], { data: input, animationDuration: 0, chartWrapper: { nativeElement: { clientWidth: 600, getBoundingClientRect: () => new DOMRect(0, 0, 600, 300) } } });
  spyOn(window, 'requestAnimationFrame').and.callFake((f) => (f(performance.now() + 5000), 0));
  x.c.ngOnInit();
  return x;
}

describe('LineChartComponent', () => {
  it('draws a point for each value, higher for more', () => {
    const { c } = draw(LineChartComponent);
    expect(c.dataPoints.length).toBe(3);
    expect(c.dataPoints[0].y).toBeLessThan(c.dataPoints[1].y);
    expect(c.dataPoints[2].y).toBeCloseTo(c.chartHeight - c.padding.bottom, 3);
    expect([c.linePath.startsWith('M'), c.areaPath.endsWith('Z'), c.yAxisLabels.length, c.xAxisLabels[0].value]).toEqual([true, true, 6, 'Food']);
    c.data = [data[0]];
    c.ngOnChanges({ data: {} });
    expect([c.dataPoints.length, c.areaPath]).toEqual([1, '']);
    c.data = [];
    c.ngOnChanges({ data: {} });
    expect(c.linePath).toBe('');
  });

  it('shows the value nearest to the finger', () => {
    const { c } = draw(LineChartComponent);
    c.animationFrameId = null;
    const svg = { getBoundingClientRect: () => ({ left: 0, width: c.chartWidth }) };
    const at = (clientX: number) => { const e = new MouseEvent('mousemove', { clientX }); Object.defineProperty(e, 'currentTarget', { value: svg }); return e; };
    c.onMouseMove(at(c.dataPoints[1].x + 2));
    expect([c.tooltipVisible, c.tooltipData.label, c.tooltipData.value]).toEqual([true, 'Fun', 100]);
    c.onMouseLeave();
    expect([c.tooltipVisible, c.activePointIndex]).toEqual([false, null]);
  });
});

describe('PieChartComponent', () => {
  it('shares the ring by value, and again when one is hidden', () => {
    const { c } = draw(PieChartComponent, [...data, { name: 'Bad', value: 'x' }, { name: 'Minus', value: -5 }]);
    expect(c.slices.map((s: any) => s.percentage)).toEqual([75, 25, 0]);
    expect([c.totalValue, c.legendData.length, c.getAriaLabel(c.slices[0], 0)]).toEqual([400, 3, jasmine.stringMatching(/^Food: .*300.*\(75\.0%\)$/)]);
    c.toggleSeries({ label: 'Food', visible: true });
    expect([c.slices[1].percentage, c.slices[0].path, c.totalValue]).toEqual([100, '', 100]);
    c.onSliceHover(1);
    expect([c.centerLabel, c.tooltipData.value]).toEqual(['Fun', 100]);
    c.onSliceLeave();
    expect([c.centerLabel, c.tooltipVisible]).toEqual([c.centerLabelDefault, false]);
    c.toggleSeries({ label: 'Fun', visible: true });
    expect(c.slices).toEqual([]);
  });
});

describe('PieChartComponent colours', () => {
  it('tells apart two categories that share one', () => {
    const { c } = draw(PieChartComponent, [{ name: 'A', value: 1, color: '#123456' }, { name: 'B', value: 1, color: '#123456' }]);
    expect(c.getColor(0)).toBe('#123456');
    expect(c.getColor(1)).not.toBe('#123456');
  });
});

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
