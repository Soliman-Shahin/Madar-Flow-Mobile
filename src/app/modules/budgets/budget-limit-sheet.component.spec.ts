import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { BudgetLimitSheetComponent } from './budget-limit-sheet.component';

describe('BudgetLimitSheetComponent', () => {
  let dismissed: { data: unknown; role?: string }[];

  function open() {
    dismissed = [];
    TestBed.configureTestingModule({
      imports: [BudgetLimitSheetComponent, TranslateModule.forRoot()],
    });
    // IonicModule, imported by the component, brings its own ModalController: replace that one
    TestBed.overrideProvider(ModalController, { useValue: { dismiss: async (data: unknown, role?: string) => { dismissed.push({ data, role }); return true; } } });
    const fixture = TestBed.createComponent(BudgetLimitSheetComponent);
    fixture.componentInstance.heading = 'Coffee';
    fixture.componentInstance.currency = 'EGP';
    fixture.detectChanges();
    return fixture;
  }

  // The sheet is a <form>. If the app does not handle its submit, the browser sends it
  // (a GET to /budgets?amount=..) and the whole app reloads, which looked like a restart.
  it('keeps the form from being sent by the browser and saves the limit instead', () => {
    const fixture = open();
    fixture.componentInstance.value.set('2500');
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    const event = new Event('submit', { cancelable: true, bubbles: true });
    form.dispatchEvent(event);
    expect(event.defaultPrevented).toBeTrue();
    expect(dismissed).toEqual([{ data: { amount: 2500 }, role: 'save' }]);
  });

  it('does not save an empty or zero limit', () => {
    const fixture = open();
    fixture.componentInstance.value.set('0');
    const event = new Event('submit', { cancelable: true, bubbles: true });
    fixture.nativeElement.querySelector('form').dispatchEvent(event);
    expect(event.defaultPrevented).toBeTrue();
    expect(dismissed).toEqual([]);
  });
});
