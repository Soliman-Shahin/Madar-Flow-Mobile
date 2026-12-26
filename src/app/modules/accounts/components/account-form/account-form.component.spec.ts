import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Account } from 'src/app/core/accounts/account.types';
import { AccountFormComponent } from './account-form.component';

describe('AccountFormComponent', () => {
  let dismissed: { data: unknown; role?: string }[];

  function make(account?: Account, currentBalance?: number): AccountFormComponent {
    dismissed = [];
    TestBed.configureTestingModule({
      imports: [AccountFormComponent, TranslateModule.forRoot()],
      providers: [{ provide: ModalController, useValue: { dismiss: async (data: unknown, role?: string) => { dismissed.push({ data, role }); return true; }, create: async () => ({}) } }],
    });
    // the logic is under test, not the Ionic markup
    TestBed.overrideComponent(AccountFormComponent, { set: { template: '', imports: [], templateUrl: undefined, styleUrls: [], styles: [] } });
    const f = TestBed.createComponent(AccountFormComponent);
    f.componentInstance.account = account;
    f.componentInstance.currentBalance = currentBalance;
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
    c.holds.set('12abc');
    expect(c.valid()).toBeFalse();
    c.holds.set('');
    expect(c.valid()).toBeTrue();
  });

  it('reads Arabic digits and a decimal comma in the balance', () => {
    const c = make();
    c.onName('CIB');
    c.holds.set('١٢٣٤,٥');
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
      c.holds.set(typed);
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
    expect(c.holds()).toBe('50');
    c.toggleArchive();
    c.remove();
    expect(dismissed.map((d) => (d.data as any).action)).toEqual(['archive', 'delete']);
  });

  describe('a bank account or debit card with records on it', () => {
    // started at 1000, 300 spent since
    const debit = { id: 'a', name: 'Debit', kind: 'bank', currency: 'EGP', openingBalance: 1000 } as Account;
    const saved = () => (dismissed[0].data as { openingBalance: number }).openingBalance;

    it('shows what it holds today, and saves nothing new when that is not touched', () => {
      const c = make(debit, 700);
      expect(c.amount()).toBe('700');
      c.onName('CIB debit');
      c.save();
      expect(saved()).toBe(1000);
    });

    it('holds exactly the number typed, records included', () => {
      const c = make(debit, 700);
      c.setAmount('650.25');
      c.save();
      // 650.25 today = opening - 300
      expect(saved()).toBe(950.25);
    });

    it('keeps its money when a debit card saved as a credit card is moved to Bank', () => {
      const c = make({ ...debit, kind: 'card' }, 700);
      c.pickKind('bank');
      expect(c.amount()).toBe('700');
      c.save();
      expect(saved()).toBe(1000);
    });
  });

  describe('credit card', () => {
    const saved = () => (dismissed[0].data as { openingBalance: number }).openingBalance;

    it('saves the limit minus the available amount as a debt', () => {
      const c = make();
      c.pickKind('card');
      c.setAmount('57665.10');
      c.limit.set('60000');
      c.save();
      expect(saved()).toBe(-2334.9);
    });

    it('needs both numbers, and refuses more available than the limit', () => {
      const c = make();
      c.pickKind('card');
      c.setAmount('5000');
      expect(c.valid()).toBeFalse();
      c.limit.set('4000');
      expect(c.valid()).toBeFalse();
      c.limit.set('6000');
      expect(c.valid()).toBeTrue();
    });

    it('corrects an existing account so today it holds minus the debt, records included', () => {
      // entered as a bank account holding the available amount, with 100 spent since
      const c = make({ id: 'a', name: 'CIB', kind: 'bank', currency: 'EGP', openingBalance: 57765.1 } as Account);
      c.currentBalance = 57665.1;
      c.pickKind('card');
      c.setAmount('57665.10');
      c.limit.set('60000');
      c.save();
      // -2334.90 today = opening - 100
      expect(saved()).toBe(-2234.9);
    });

    it('leaves the balance alone when the two fields are not touched', () => {
      const c = make({ id: 'a', name: 'Visa', kind: 'card', currency: 'EGP', openingBalance: -500 } as Account);
      c.currentBalance = -700;
      c.save();
      expect(saved()).toBe(-500);
    });
  });
});
