import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Account } from 'src/app/core/accounts/account.types';
import { TransferFormComponent } from './transfer-form.component';

const account = (id: string, currency = 'EGP') => ({ id, name: id, currency } as Account);

describe('TransferFormComponent', () => {
  let saved: any;

  function make(prefill?: TransferFormComponent['prefill'], accounts = [account('cash'), account('usd', 'USD'), account('bank'), account('wallet')]) {
    saved = undefined;
    TestBed.configureTestingModule({
      imports: [TransferFormComponent, TranslateModule.forRoot()],
      providers: [{ provide: ModalController, useValue: { dismiss: async (data: unknown) => (saved = data) } }],
    });
    TestBed.overrideComponent(TransferFormComponent, { set: { template: '', imports: [] } });
    const c = TestBed.createComponent(TransferFormComponent).componentInstance;
    c.accounts = accounts;
    c.prefill = prefill;
    c.ngOnInit();
    return c;
  }

  it('starts from what the bank messages said', () => {
    const c = make({ from: 'wallet', to: 'cash', amount: 250 });
    c.save();
    expect(saved).toEqual(jasmine.objectContaining({ fromAccountId: 'wallet', toAccountId: 'cash', amount: 250, currency: 'EGP' }));
  });

  it('with only the receiving account known, takes the money from another one', () => {
    const c = make({ from: null, to: 'cash', amount: 250 });
    expect([c.from, c.to]).toEqual(['bank', 'cash']);
  });

  it('offers only accounts of the same currency', () => {
    const c = make();
    expect(c.targets.map((a) => a.id)).toEqual(['bank', 'wallet']);
    c.from = 'usd';
    c.fromChanged();
    c.amount = 5;
    c.save();
    expect(c.error).toBe('TRANSFERS.ERROR_ACCOUNTS');
    expect(saved).toBeUndefined();
  });

  it('refuses an amount the server would refuse', () => {
    const c = make();
    for (const amount of ['', 0, -5, 1_000_000_001]) {
      c.error = '';
      c.amount = amount;
      c.save();
      expect(c.error).withContext(String(amount)).not.toBe('');
    }
    expect(saved).toBeUndefined();
  });
});
