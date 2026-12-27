import { TestBed } from '@angular/core/testing';
import { LedgerRowComponent } from './ledger-row.component';

describe('LedgerRowComponent', () => {
  it('keeps the title beside its mark at any text size, and drops the amount under it at a large one', () => {
    for (const zoom of [1, 1.5, 2]) {
      const f = TestBed.createComponent(LedgerRowComponent);
      f.componentRef.setInput('title', 'Monthly salary');
      f.componentRef.setInput('amount', 1185000);
      f.componentRef.setInput('currency', 'EGP');
      const host = f.nativeElement as HTMLElement;
      host.style.cssText = `width:320px;font-size:${16 * zoom}px;--mf-text-zoom:${zoom};--mf-space-3:12px;--mf-text-callout:${15 * zoom}px`;
      document.body.appendChild(host);
      f.detectChanges();
      const box = (s: string) => host.querySelector(s)!.getBoundingClientRect();
      expect(box('.mf-row__text').left).withContext(`${zoom}`).toBeGreaterThan(box('.mf-row__mark').right);
      expect(box('.mf-row__end').top >= box('.mf-row__text').bottom).withContext(`${zoom}`).toBe(zoom > 1);
      host.remove();
    }
  });
});
