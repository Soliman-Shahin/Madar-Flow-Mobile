import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Account } from 'src/app/core/accounts/account.types';
import { AccountFormComponent } from './account-form.component';

describe('AccountFormComponent', () => {
  let dismissed: { data: unknown; role?: string }[];

  function make(account?: Account): AccountFormComponent {
    dismissed = [];
    TestBed.configureTestingModule({
      imports: [AccountFormComponent, TranslateModule.forRoot()],
      providers: [{ provide: ModalController, useValue: { dismiss: async (data: unknown, role?: string) => { dismissed.push({ data, role }); return true; }, create: async () => ({}) } }],
    });
    // the logic is under test, not the Ionic markup
    TestBed.overrideComponent(AccountFormComponent, { set: { template: '', imports: [], templateUrl: undefined, styleUrls: [], styles: [] } });
    const f = TestBed.createComponent(AccountFormComponent);
    f.componentInstance.account = account;
    f.componentInstance.defaultCurrency = 'EGP';
    f.componentInstance.ngOnInit();
    return f.componentInstance;
  }

  it('starts on the person\'s currency with a name that follows the kind until they type one', () => {
    const c = make();
    expect(c.currency()).toBe('EGP');
    const first = c.name();
    c.pickKind('cash');
    expect(c.name()).not.toBe(first);
    c.onName('My wallet');
    c.pickKind('bank');
    expect(c.name()).toBe('My wallet');
  });

  it('cannot be saved without a name, or with an amount that is not a number', () => {
    const c = make();
    c.onName('   ');
    expect(c.valid()).toBeFalse();
    c.onName('CIB');
    c.opening.set('12abc');
    expect(c.valid()).toBeFalse();
    c.opening.set('');
    expect(c.valid()).toBeTrue();
  });

  it('reads Arabic digits and a decimal comma in the balance', () => {
    const c = make();
    c.onName('CIB');
    c.opening.set('١٢٣٤,٥');
    c.save();
    expect((dismissed[0].data as any).openingBalance).toBe(1234.5);
    expect(dismissed[0].role).toBe('confirm');
  });

  it('reads grouped amounts as they are written, and refuses what the server would refuse', () => {
    const c = make();
    c.onName('CIB');
    const read: [string, number | null][] = [
      ['1,000', 1000], ['12,345.50', 12345.5], ['1,234,567', 1234567], ['١٬٢٣٤٫٥', 1234.5], ['12,5', 12.5],
      ['-250', -250], ['−250.75', -250.75], ['1 000', 1000], ['1,2,3', null], ['1e5', null], ['0x10', null], ['2000000000', null],
    ];
    for (const [typed, expected] of read) {
      dismissed.length = 0;
      c.opening.set(typed);
      expect(c.valid()).withContext(typed).toBe(expected !== null);
      c.save();
      expect((dismissed[0]?.data as any)?.openingBalance ?? null).withContext(typed).toBe(expected);
    }
  });

  it('takes card digits only for kinds that bank messages can name, in groups of four', () => {
    const c = make();
    c.onName('CIB');
    c.pickKind('card');
    c.last4Text.set('٨٢٠٤ 6248 8204');
    expect(c.digitsError()).toBe('');
    c.save();
    expect((dismissed[0].data as any).last4).toEqual(['8204', '6248']);

    c.last4Text.set('82');
    expect(c.digitsError()).toBe('ACCOUNTS.ERROR_LAST4');
    expect(c.valid()).toBeFalse();

    c.pickKind('cash');
    expect(c.hasDigits()).toBeFalse();
    expect(c.digitsError()).toBe('');
    expect(c.valid()).toBeTrue();
    dismissed.length = 0;
    c.save();
    expect((dismissed[0].data as any).last4).toEqual([]);
  });

  it('keeps an existing account\'s currency, and offers archive and delete as results', () => {
    const acc: Account = { id: 'a1', ownerUserId: 'u', name: 'USD box', kind: 'cash', currency: 'USD', openingBalance: 50, isArchived: false, updatedAt: '2026-12-01T00:00:00Z', synced: 1 };
    const c = make(acc);
    expect(c.isEdit).toBeTrue();
    expect(c.currency()).toBe('USD');
    expect(c.opening()).toBe('50');
    c.toggleArchive();
    c.remove();
    expect(dismissed.map((d) => (d.data as any).action)).toEqual(['archive', 'delete']);
  });
});
