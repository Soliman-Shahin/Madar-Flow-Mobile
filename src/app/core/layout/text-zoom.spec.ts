import { applyTextZoom, measureTextZoom, textZoomVars } from './text-zoom';

describe('text zoom', () => {
  it('never reports less than 1', () => {
    expect(textZoomVars(0.85)).toEqual({ zoom: 1, excess: 1 });
    expect(textZoomVars(NaN)).toEqual({ zoom: 1, excess: 1 });
  });

  it('takes the enlargement back out of the big balance', () => {
    expect(textZoomVars(1).excess).toBe(1);
    expect(textZoomVars(2).zoom).toBe(2);
    expect(textZoomVars(2).excess).toBeCloseTo(2, 2);
  });

  it('measures about 1 where the text is not enlarged, and publishes it', () => {
    expect(measureTextZoom()).toBeGreaterThan(0.9);
    expect(measureTextZoom()).toBeLessThan(1.2);
    applyTextZoom();
    expect(document.documentElement.style.getPropertyValue('--mf-text-zoom')).toBeTruthy();
  });
});
