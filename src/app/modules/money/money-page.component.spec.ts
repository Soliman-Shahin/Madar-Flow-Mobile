import { BehaviorSubject } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { IncomeLinksService } from 'src/app/core/accounts/income-links.service';
import { BudgetService } from 'src/app/core/budgets/budget.service';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { MoneyService } from 'src/app/core/money/money.service';
import { RecurringService } from 'src/app/core/recurring/recurring.service';
import { DatabaseService } from 'src/app/core/services/database.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { UnlinkedBarComponent } from 'src/app/home/components/unlinked-bar/unlinked-bar.component';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { bare, settle, stub } from 'src/testing/bare';
import { LinkOldSheetComponent } from './components/link-old-sheet.component';
import { MoneyPageComponent } from './money-page.component';

describe('MoneyPageComponent', () => {
  const bank: any = { id: 'bank', name: 'Bank', kind: 'bank', currency: 'EGP', openingBalance: 100, isArchived: false, matchHints: { senderIds: ['CIB'], last4: ['1111'] }, reportedBalance: { amount: 80, at: '2026-05-02T00:00:00Z', source: 'sms' } };
  let accounts: any;
  let money: any;
  let links: any;
  async function open() {
    localStorage.removeItem('madarflow.gap-dismissed.v1.u1');
    accounts = {
      accounts$: new BehaviorSubject([bank, { ...bank, id: 'old', isArchived: true }]), usage$: new BehaviorSubject({ used: 2, limit: 2 }), load: async () => [], sync: async () => true,
      save: jasmine.createSpy('save').and.resolveTo({}), remove: jasmine.createSpy('remove').and.resolveTo(), useCount: jasmine.createSpy('uses').and.resolveTo(3),
    };
    money = { picture$: new BehaviorSubject({ currency: 'EGP', accounts: [{ account: bank, balance: 100 }], balances: { bank: 100 }, accountsTotal: 100, netWorth: 150, assets: { value: 50 } }), entries: [], refresh: jasmine.createSpy('refresh').and.resolveTo() };
    links = { accountFor: () => 'bank', set: jasmine.createSpy('set').and.resolveTo() };
    const none = () => ({ equals: () => ({ toArray: async () => [] }) });
    const service = (key: string, list: any[] = []) => ({ [key]: new BehaviorSubject(list), load: async () => [], sync: async () => true });
    const x = bare(MoneyPageComponent, [
      stub(AccountService, accounts), stub(MoneyService, money), stub(IncomeLinksService, links),
      stub(TransferService, { ...service('transfers$'), transfers: [] }), stub(BudgetService, { ...service('limits$'), limits: { overall: null, byCategory: {} } }),
      stub(CaptureInboxService, service('pending$', [{}])), stub(RecurringService, service('items$')),
      stub(ProfileService, { profile$: new BehaviorSubject({ salary: [{ label: 'Salary', amount: 9000 }] }) }),
      stub(DatabaseService, { expenses: { where: none }, categories: { where: none } }),
    ]);
    x.c.ngOnInit();
    await settle();
    await settle();
    return x;
  }

  it('sums the accounts, the income and what the bank says differently', async () => {
    const { c } = await open();
    expect([c.loaded, c.heroAmount, c.heroLabel, c.limitReached, c.pending, c.archived.length, c.hasCash]).toEqual([true, 150, 'MONEY.NET_WORTH', true, 1, 1, false]);
    expect(c.incomes).toEqual([{ label: 'Salary', amount: 9000, received: 0, accountName: 'Bank' }]);
    expect(c.gaps).toEqual([jasmine.objectContaining({ accountId: 'bank', gap: -20 })]);
    expect(c.accountMeta({ account: bank })).toBe('ACCOUNTS.KIND.BANK · \u2066••1111\u2069');
    expect([c.accountsFact(), c.parts.map((x: any) => x.label), c.budgetsLine, c.recurringLine, c.transfersLine, c.reviewLine]).toEqual(['ACCOUNTS.COUNT_ONE', ['MONEY.PART_ACCOUNTS', 'MONEY.PART_ASSETS'], 'MONEY.BUDGETS_NONE', 'MONEY.RECURRING_NONE', 'MONEY.TRANSFERS_NONE', 'CAPTURE.WAITING']);
    expect(c.incomeMeta(c.incomes[0])).toBe('MONEY.INCOME_LANDS · MONEY.INCOME_WAIT');
    expect([c.nameOf('bank'), c.currencyOf('bank'), c.nameOf('x')]).toEqual(['Bank', 'EGP', '']);
  });

  it('says the last movement of the card in view, and hides figures with the eye', async () => {
    const c: any = (await open()).c; // the movement list is private
    const records = [
      { accountId: 'bank', date: '2026-05-01', description: 'Old', amount: 5 },
      { accountId: 'bank', date: '2026-05-03', description: 'Uber', amount: 92 },
      { accountId: 'bank', date: '2026-05-04', description: 'Gone', amount: 1, _isDeleted: true },
    ];
    c.lastByAccount = c.lastMovements(records, []);
    expect([c.movement.title, c.movement.amount]).toEqual(['Uber', -92]);
    c.transfers.transfers.push({ fromAccountId: 'x', toAccountId: 'bank', amount: 10, date: '2026-05-05T00:00:00Z' });
    c.lastByAccount = c.lastMovements(records, []);
    expect(c.movement.amount).toBe(10);
    const today = { accountId: 'bank', date: '2026-05-06T09:00:00Z' };
    c.lastByAccount = c.lastMovements([
      { ...today, description: 'Second', amount: 1, createdAt: '2026-05-06T09:50:00Z' },
      { ...today, description: 'First', amount: 100, createdAt: '2026-05-06T09:29:00Z' },
    ], []);
    expect(c.movement.title).toBe('Second');
    c.setMasked(true);
    expect([c.shown(5), c.masked, localStorage.getItem('home.amountsMasked')]).toEqual(['•••••', true, '1']);
    c.setMasked(false);
  });

  it('settles a difference: record it, move the starting point, or hide this quote only', async () => {
    const { c, modal } = await open();
    const gap = c.gaps[0];
    await c.recordGap(gap);
    expect(modal.opened[0].componentProps.prefill).toEqual(jasmine.objectContaining({ amount: 20, type: 'outcome', accountId: 'bank', date: gap.at }));
    expect(money.refresh).toHaveBeenCalled();
    await c.adjustOpening(gap);
    expect(accounts.save).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'bank', openingBalance: 80 }));
    c.dismissGap(gap);
    await settle();
    expect(c.gaps).toEqual([]);
    money.picture$.next({ ...money.picture$.value, accounts: [{ account: { ...bank, reportedBalance: { ...bank.reportedBalance, at: '2026-05-03T00:00:00Z' } }, balance: 100 }] });
    await settle();
    expect(c.gaps.length).toBe(1);
  });

  it('keeps what the form does not show when an account is edited, and never deletes a used one', async () => {
    const { c, modal, alert, confirm } = await open();
    modal.answers = [{ data: { action: 'save', name: 'New', kind: 'bank', currency: 'EGP', openingBalance: 5, last4: ['2222'] } }];
    await c.edit(bank);
    expect(accounts.save.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ id: 'bank', name: 'New', reportedBalance: bank.reportedBalance, matchHints: { senderIds: ['CIB'], last4: ['2222'] } }));
    modal.answers = [{ data: { action: 'delete' } }];
    alert.answers = [{ press: 'ACCOUNTS.ARCHIVE' }];
    await c.edit(bank);
    expect(accounts.remove).not.toHaveBeenCalled();
    expect(accounts.save.calls.mostRecent().args[0].isArchived).toBeTrue();
    accounts.useCount.and.resolveTo(0);
    confirm.and.resolveTo(false);
    modal.answers = [{ data: { action: 'delete' } }];
    await c.edit(bank);
    expect(accounts.remove).not.toHaveBeenCalled();
    confirm.and.resolveTo(true);
    modal.answers = [{ data: { action: 'delete' } }, { data: { action: 'archive', archived: false } }];
    await c.edit(bank);
    expect(accounts.remove).toHaveBeenCalledOnceWith('bank');
    await c.edit(bank);
    expect(accounts.save.calls.mostRecent().args[0].isArchived).toBeFalse();
    accounts.save.calls.reset();
    await c.add();
    expect(accounts.save).not.toHaveBeenCalled();
    await c.addCash();
    expect(accounts.save).toHaveBeenCalledOnceWith({ name: 'ACCOUNTS.KIND.CASH', kind: 'cash', currency: 'EGP', openingBalance: 0 });
  });

  it('links an income to the account it lands in, or to none', async () => {
    const { c, sheet } = await open();
    sheet.answers = [{ press: 'Bank' }, { press: 'ACCOUNTS.NONE' }];
    await c.chooseIncomeAccount('Salary');
    await c.chooseIncomeAccount('Salary');
    expect(links.set.calls.allArgs()).toEqual([['Salary', 'bank'], ['Salary', null]]);
  });
});

describe('Old transactions without an account', () => {
  it('offers them once and links them to the account picked', async () => {
    localStorage.removeItem('madarflow.old-link-hidden.v1.u1');
    const money = { picture$: new BehaviorSubject({ accounts: [{ account: { id: 'bank' } }], unlinked: { count: 3, net: -5 } }), picture: { accounts: [] }, defaultAccountId: () => 'bank', refresh: async () => undefined, linkUnlinked: jasmine.createSpy('link').and.resolveTo() };
    const { c, modal } = bare(UnlinkedBarComponent, [stub(MoneyService, money)]);
    let view: any;
    c.view$.subscribe((v) => (view = v));
    expect(view).toEqual({ count: 3, net: -5, show: true });
    modal.answers = [{ role: 'link', data: { accountId: 'bank' } }, { role: 'later' }];
    await c.open(3, -5);
    expect(money.linkUnlinked).toHaveBeenCalledOnceWith('bank');
    await c.open(3, -5);
    money.picture$.next(money.picture$.value);
    expect(view.show).toBeFalse();
    localStorage.removeItem('madarflow.old-link-hidden.v1.u1');
  });

  it('closes the sheet with the chosen account', () => {
    const { c, modal } = bare(LinkOldSheetComponent, [], { accounts: [{ id: 'a', name: 'A', currency: 'EGP' }] as any, count: 2, net: 7 });
    c.ngOnInit();
    expect(c.effect()).toBe('ACCOUNTS.OLD_CONFIRM');
    c.link();
    c.later();
    expect(modal.dismissed).toEqual([[{ accountId: 'a' }, 'link'], [null, 'later']]);
  });
});
