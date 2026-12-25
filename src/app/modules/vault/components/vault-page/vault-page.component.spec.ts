import { BehaviorSubject, of } from 'rxjs';
import { VaultService } from 'src/app/core/vault/vault.service';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { bare, settle, stub } from 'src/testing/bare';
import { AssetFormComponent } from '../asset-form/asset-form.component';
import { VaultPageComponent } from './vault-page.component';

const prices = { updatedAt: '2026-05-01T00:00:00Z', goldUsdPerGram24: 100, usdPer: { USD: 1, EGP: 50, KWD: 0.3 } };
const gold: any = { id: 'g', type: 'gold', name: 'Ring', status: 'held', purchasedAt: '2026-01-01', cost: { amount: 8000, currency: 'EGP' }, details: { grams: 2, karat: 21, form: 'jewelry' } };
const sold: any = { ...gold, id: 's', type: 'other', status: 'sold', saleAmount: 10, details: { currentValue: 5 }, limited: true };

describe('VaultPageComponent', () => {
  let vault: any;
  let profile: any;
  function open(currency = 'EGP') {
    vault = {
      assets$: new BehaviorSubject([gold, sold]), prices$: new BehaviorSubject(prices), usage$: new BehaviorSubject({ used: 2, limit: 5 }),
      goldOverride: null, load: async () => [], sync: async () => true,
      refreshPrices: jasmine.createSpy('prices').and.resolveTo(prices), refreshUsage: jasmine.createSpy('usage').and.resolveTo(),
    };
    profile = { profile$: new BehaviorSubject({ currency }), updateProfile: jasmine.createSpy('update').and.returnValue(of({})) };
    const x = bare(VaultPageComponent, [stub(VaultService, vault), stub(ProfileService, profile)]);
    x.c.ngOnInit();
    return x;
  }

  it('lists what is saved, by kind, and refreshes prices when pulled', async () => {
    const { c } = open();
    expect(c.presentTypes).toEqual(['gold', 'other']);
    c.setFilter('gold');
    expect(c.shown.map((r) => r.asset.id)).toEqual(['g']);
    expect(c.rows[1].subtitle).toContain('ACCOUNTS.NOT_SYNCED');
    expect([c.soldCount, c.hasHeld, c.limitPercent]).toEqual([1, true, 40]);
    const complete = jasmine.createSpy();
    await c.onRefresh({ target: { complete } } as any);
    expect(vault.refreshPrices).toHaveBeenCalledWith(true);
    expect([complete.calls.count(), c.loading, c.pricesBusy]).toEqual([1, false, false]);
  });

  it('opens the form with the item, the prices and the chosen kind', async () => {
    const { c, modal } = open();
    await c.edit(c.rows[0]);
    expect(modal.opened[0].componentProps).toEqual(jasmine.objectContaining({ existing: gold, base: 'EGP', initialType: 'gold' }));
    c.setFilter('other');
    await c.add();
    expect(modal.opened[1].componentProps).toEqual(jasmine.objectContaining({ existing: undefined, initialType: 'other' }));
    expect(vault.refreshUsage).toHaveBeenCalledTimes(2);
  });

  it('asks for a currency first, and offers the plans when the vault is full', async () => {
    const { c, modal, alert, router } = open('');
    modal.answers = [{ role: 'save', data: 'KWD' }];
    await c.add();
    expect(profile.updateProfile).toHaveBeenCalledOnceWith({ currency: 'KWD' });
    vault.usage$.next({ used: 2, limit: 2 });
    alert.answers = [{ role: 'cancel' }, { role: 'upgrade' }];
    await c.add();
    expect(router.navigate).not.toHaveBeenCalled();
    await c.add();
    expect(router.navigate).toHaveBeenCalledWith(['/subscription']);
    expect(modal.opened.length).toBe(1);
  });

  it('says when the currency was not saved', async () => {
    const { c, modal, toast } = open('');
    profile.updateProfile.and.returnValue(of(null));
    modal.answers = [{ role: 'save', data: 'KWD' }];
    await c.chooseCurrency();
    expect(toast.presentErrorToast).toHaveBeenCalledOnceWith('top', 'MOBILE.CURRENCY_NOT_SAVED');
  });

  it('uses the price a person typed for their karat, then goes back to the market', async () => {
    const { c, alert } = open();
    const market = c.rows[0].valuation.value;
    alert.answers = [{ role: 'confirm', data: { values: 21 } }, { role: 'confirm', data: { values: { price: '7000' } } }];
    await c.setGoldPrice();
    expect(c.rows[0].valuation.value).toBe(14000);
    expect(vault.goldOverride).toEqual(jasmine.objectContaining({ perGram24: 8000, karat: 21, entered: 7000, currency: 'EGP' }));
    expect(c.goldRows.find((r) => r.key === 21)!.local).toBe(7000);
    alert.answers = [{ role: 'confirm', data: { values: 21 } }, { role: 'confirm', data: { values: { price: '0' } } }];
    await c.setGoldPrice(); // not a price: the last one stays
    expect(vault.goldOverride.entered).toBe(7000);
    alert.answers = [{ role: 'clear' }];
    await c.setGoldPrice();
    expect([vault.goldOverride, c.rows[0].valuation.value]).toEqual([null, market]);
    c.useMarketPrice();
    expect(c.override).toBeNull();
  });
});

describe('AssetFormComponent', () => {
  let vault: any;
  function open(inputs: any = {}) {
    vault = { save: jasmine.createSpy('save').and.callFake(async (d: any) => d), remove: jasmine.createSpy('remove').and.resolveTo() };
    const x = bare(AssetFormComponent, [stub(VaultService, vault)], { base: 'EGP', prices, ...inputs });
    x.c.ngOnInit();
    return x;
  }

  it('saves each kind with what it cost, and nothing while a field is missing', async () => {
    const cases: [any, any, number, any][] = [
      ['gold', { grams: 2, karat: 21, pricePerGram: 4000, making: 100 }, 8100, { grams: 2, karat: 21, form: 'jewelry', pricePerGram: 4000, makingCharge: 100 }],
      ['currency', { code: 'USD', amount: 10, rate: 49.5 }, 495, { code: 'USD', amount: 10, rate: 49.5 }],
      ['certificate', { principal: 1000, annualRate: 20, termMonths: 12, bank: ' CIB ' }, 1000, { principal: 1000, annualRate: 20, termMonths: 12, bank: 'CIB' }],
      ['investment', { symbol: 'X', quantity: 3, buyPrice: 10 }, 30, { symbol: 'X', quantity: 3, buyPrice: 10, currentPrice: undefined }],
      ['other', { paid: 50, currentValue: 70 }, 50, { currentValue: 70 }],
    ];
    const { c } = open();
    c.name = ' My item ';
    for (const [type, fields, cost, details] of cases) {
      c.setType(type);
      expect(c.valid).withContext(type).toBeFalse();
      Object.assign(c, fields);
      expect(c.valid).withContext(type).toBeTrue();
      expect(c.preview!.cost).withContext(type).toBe(cost);
      await c.save();
      const sent = vault.save.calls.mostRecent().args[0];
      expect(sent).withContext(type).toEqual(jasmine.objectContaining({ type, name: 'My item', cost: { amount: cost, currency: 'EGP' }, details }));
      // and it comes back the same when opened for editing
      const again = Object.assign(Object.create(Object.getPrototypeOf(c)), c, { existing: { ...sent, id: 'i1' }, name: '' });
      again.ngOnInit();
      expect(again.draft).withContext(type).toEqual(jasmine.objectContaining({ id: 'i1', type, name: 'My item', details }));
    }
    c.setType('currency'); c.code = 'EGP';
    expect(c.valid).toBeFalse(); // the base currency is not an asset
  });

  it('fills in the price of today', async () => {
    const { c, modal } = open();
    c.karat = 21;
    c.useTodayGold();
    expect(c.pricePerGram).toBe(4375);
    modal.answers = [{ role: 'select', data: 'KWD' }];
    await c.pickCurrency();
    c.useTodayRate();
    expect([c.code, c.rate]).toEqual(['KWD', 166.6667]);
  });

  it('marks an item sold for the amount typed, never for nothing when the field is empty', async () => {
    const { c, alert } = open({ existing: gold });
    alert.answers = [{ role: 'confirm', data: { values: { amount: '' } } }];
    await c.toggleSold();
    expect(c.status).toBe('held');
    alert.answers = [{ role: 'confirm', data: { values: { amount: '9000.5' } } }];
    await c.toggleSold();
    expect([c.status, c.saleAmount]).toEqual(['sold', 9000.5]);
    await c.toggleSold();
    expect([c.status, c.saleAmount, c.soldAt]).toEqual(['held', undefined, undefined]);
  });

  it('deletes only after the person says so', async () => {
    const { c, alert, modal } = open({ existing: gold });
    await c.confirmDelete();
    expect(vault.remove).not.toHaveBeenCalled();
    alert.answers = [{ role: 'destructive' }];
    await c.confirmDelete();
    expect(vault.remove).toHaveBeenCalledOnceWith('g');
    expect(modal.dismissed).toEqual([[null, 'delete']]);
    c.cancel();
    await settle();
    expect(modal.dismissed.length).toBe(2);
    expect([c.signed(5)[0], c.signed(-5)[0], c.pct(0.125), c.pct(-0.1)[0]]).toEqual(['+', '−', '+12.5%', '−']);
  });
});
