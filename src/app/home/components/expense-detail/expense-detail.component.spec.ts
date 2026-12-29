import { signal } from '@angular/core';
import { ExpenseDetailComponent } from './expense-detail.component';

describe('ExpenseDetailComponent ticket', () => {
  function withRecord(date: string): any {
    const component = Object.create(ExpenseDetailComponent.prototype) as any;
    Object.assign(component, {
      locale: 'en',
      detailExpense: signal({ date }),
      modal: { dismiss: jasmine.createSpy('dismiss') },
    });
    return component;
  }

  it('leaves the change, the copy and the deletion to the screen that opened it', () => {
    const component = withRecord('2026-12-29T00:00:00.000Z');

    component.edit();
    component.duplicate();
    component.remove();

    expect(component.modal.dismiss.calls.allArgs().map((a: unknown[]) => a[1])).toEqual(['edit', 'duplicate', 'delete']);
  });

  it('shows a time only for a record that has one', () => {
    expect(withRecord('2026-12-29T00:00:00.000Z').formattedDate).not.toMatch(/\d:\d\d/);
    expect(withRecord('2026-12-29T12:00:00').formattedDate).not.toMatch(/\d:\d\d/);
    expect(withRecord('2026-12-29T14:14:05.000Z').formattedDate).toMatch(/\d:\d\d/);
  });
});
