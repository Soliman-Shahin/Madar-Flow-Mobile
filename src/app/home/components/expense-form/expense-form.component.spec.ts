import { FormControl } from '@angular/forms';
import { ExpenseFormComponent } from './expense-form.component';

describe('ExpenseFormComponent data validation', () => {
  const component = Object.create(ExpenseFormComponent.prototype) as any;
  const validator = component.amountValidator();

  it('accepts positive decimal amounts and normalizes comma decimals', () => {
    expect(validator(new FormControl('12,50'))).toBeNull();
    expect(component.normalizeAmount('12,50')).toBe(12.5);
  });

  it('rejects zero, negative, malformed, and non-finite amounts', () => {
    for (const value of ['0', '-1', '1.2.3', '1,2.3', 'NaN', 'Infinity']) {
      expect(validator(new FormControl(value))).toEqual({ amount: true });
    }
  });

  it('normalizes a local calendar date to local noon', () => {
    const date = component.localCalendarIso(new Date(2026, 8, 16, 23, 30));
    const normalized = new Date(date);
    expect(normalized.getFullYear()).toBe(2026);
    expect(normalized.getMonth()).toBe(8);
    expect(normalized.getDate()).toBe(16);
    expect(normalized.getHours()).toBe(12);
  });

  it('gives the calendar the local day, also just after midnight', () => {
    expect(component.calendarDay(new Date(2026, 11, 1, 0, 20).toISOString())).toBe('2026-12-01T12:00:00');
    expect(component.calendarDay(new Date(2026, 11, 1, 23, 50))).toBe('2026-12-01T12:00:00');
  });

  it('keeps the time of an edited record, unless another day was chosen', () => {
    const noon = (day: number) => new Date(2026, 8, day, 12).toISOString();
    const edited = Object.create(ExpenseFormComponent.prototype) as any;
    edited.expense = { date: new Date(2026, 8, 16, 22, 17).toISOString() };
    expect(edited.dateToSave(new Date(noon(16)))).toBe(edited.expense.date);
    expect(edited.dateToSave(new Date(noon(15)))).toBe(noon(15));
    expect(component.dateToSave(new Date(2026, 8, 16, 22, 17))).toBe(noon(16));
  });
});
