import { TestBed } from '@angular/core/testing';
import { AmountComponent } from './amount.component';

describe('AmountComponent', () => {
  function draw(value: number, size: 'hero' | 'lg', width: number, masked = false) {
    const f = TestBed.createComponent(AmountComponent);
    f.componentRef.setInput('value', value);
    f.componentRef.setInput('currency', 'EGP');
    f.componentRef.setInput('size', size);
    f.componentRef.setInput('masked', masked);
    const box = document.createElement('div');
    box.style.cssText = `width:${width}px;container-type:inline-size;--mf-amount-hero-size:40px;--mf-text-title-1:28px`;
    document.body.appendChild(box);
    box.appendChild(f.nativeElement);
    f.detectChanges();
    const run = f.nativeElement.querySelector('.mf-amount__run') as HTMLElement;
    const seen = { width: run.getBoundingClientRect().width, font: parseFloat(getComputedStyle(f.nativeElement).fontSize) };
    box.remove();
    return seen;
  }

  it('makes a long figure smaller so it stays whole inside its card', () => {
    for (const [value, size, width] of [[2251336.3, 'hero', 310], [-987654321.99, 'hero', 280], [1234567.89, 'lg', 208]] as const) {
      expect(draw(value, size, width).width).withContext(`${value}`).toBeLessThanOrEqual(width);
    }
  });

  it('leaves a usual figure, and a hidden one, at the full size', () => {
    expect(draw(850, 'hero', 310).font).toBe(40);
    expect(draw(2251336.3, 'hero', 310, true).font).toBe(40);
  });
});
