import { BehaviorSubject, of, throwError } from 'rxjs';
import { AccountService } from 'src/app/core/accounts/account.service';
import { IncomeLinksService } from 'src/app/core/accounts/income-links.service';
import { AutoRecordService } from 'src/app/core/capture/auto-record.service';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { CaptureNativeService } from 'src/app/core/capture/capture-native.service';
import { MerchantCategoryService } from 'src/app/core/capture/merchant-category.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { LocalPlanLimitError, PlanLimitGuardService } from 'src/app/core/services/plan-limit-guard.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { CaptureHomeCardComponent } from 'src/app/home/components/capture-home-card/capture-home-card.component';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { bare, settle, stub } from 'src/testing/bare';
import { CaptureInboxPageComponent } from './capture-inbox-page.component';

const item = (id: string, over: any = {}): any => ({
  id, ownerUserId: 'u1', origin: 'sms', fingerprint: `fp-${id}`, amount: 50, currency: 'EGP', type: 'outcome', title: 'Cafe',
  occurredAt: '2026-05-01T10:00:00Z', accountId: 'bank', state: 'pending', createdAt: '', ...over,
});
const bank = { id: 'bank', name: 'Bank', kind: 'bank', currency: 'EGP' };
const cash = { id: 'cash', name: 'Cash', kind: 'cash', currency: 'EGP' };
let inbox: any;
let accounts: any;
let transfers: any;
let merchants: any;
let native: any;
let guard: any;
let auto: any;

function services(list: any[], held: any[] = [bank, cash]) {
  inbox = {
    pending$: new BehaviorSubject(list), load: async () => undefined, takenByBank: async () => 1200, prune: async () => undefined, resolve: jasmine.createSpy('resolve').and.resolveTo(),
    recentAuto: jasmine.createSpy('recentAuto').and.resolveTo([]), linkLast4: jasmine.createSpy('linkLast4').and.resolveTo(),
  };
  accounts = {
    accounts: held, load: async () => held, noteReportedBalance: jasmine.createSpy('balance').and.resolveTo(),
    save: jasmine.createSpy('save').and.callFake(async (a: any) => ({ id: a.id ?? `new-${a.kind}`, ...a })),
  };
  transfers = { create: jasmine.createSpy('transfer').and.resolveTo({}) };
  merchants = { suggest: jasmine.createSpy('suggest').and.resolveTo('food'), learn: jasmine.createSpy('learn').and.resolveTo() };
  native = { refreshSetup: async () => undefined, openAccessSettings: jasmine.createSpy('access').and.resolveTo(), enableNotifications: jasmine.createSpy('enable').and.resolveTo() };
  guard = { assertCanCreate: jasmine.createSpy('guard').and.returnValue(of(true)) };
  auto = { undo: jasmine.createSpy('undo').and.resolveTo() };
  return [
    stub(CaptureInboxService, inbox), stub(AccountService, accounts), stub(TransferService, transfers), stub(MerchantCategoryService, merchants),
    stub(CaptureNativeService, native), stub(PlanLimitGuardService, guard), stub(AutoRecordService, auto),
    stub(ProfileService, { profile$: of({ currency: 'EGP', salary: [{ label: 'Salary', amount: 9000 }] }) }),
    stub(IncomeLinksService, { accountFor: () => 'bank' }),
  ];
}
const accepted = () => inbox.resolve.calls.allArgs().filter((a: any[]) => a[1] === 'accepted').map((a: any[]) => a[0]);

describe('CaptureInboxPageComponent', () => {
  async function open(list: any[], held?: any[]) {
    const x = bare(CaptureInboxPageComponent, services(list, held));
    await x.c.ngOnInit();
    await settle();
    return x;
  }

  it('says what each message is, in words', async () => {
    const { c } = await open([
      item('a'), item('b', { amount: 70, title: undefined, accountId: null, kind: 'atm' }), item('d', { amount: 9000, type: 'income' }),
      item('e', { amount: 5, origin: 'shortcut' }),
    ]);
    const by = (id: string) => c.events.find((e) => e.main.id === id)!;
    expect([c.headline(by('a')), c.headline(by('b')), c.headline(by('d'))]).toEqual(['Cafe', 'CAPTURE.EV_ATM', 'Salary']);
    expect([c.detail(by('a')), c.detail(by('d'))]).toEqual(['Bank', 'CAPTURE.IS_INCOME · Bank']);
    expect([c.isTextMessageOnly(by('a')), c.isShortcutOnly(by('e')), c.isShortcutOnly(by('a'))]).toEqual([true, true, false]);
    expect(['a', 'b', 'd'].map((id) => c.eventIcon(by(id)))).toEqual(['card-outline', 'cash-outline', 'arrow-down-circle-outline']);
    expect(['a', 'b', 'd'].map((id) => c.eventColor(by(id)))).toEqual(['var(--mf-cat-1)', 'var(--mf-cat-3)', 'var(--mf-cat-2)']);
    expect(c.rowLabel(item('a'))).toBe('Cafe -50 EGP');
    expect([c.when(item('a')).length > 0, c.when(item('a', { occurredAt: 'x' }))]).toEqual([true, '']);
  });

  it('lists money in and out apart from what only moves, and names what the tick does', async () => {
    const { c } = await open([item('a'), item('b', { amount: 70, title: undefined, accountId: null, kind: 'atm' })]);
    expect(c.groups.map((g) => [g.label, g.events.map((e) => e.main.id)])).toEqual([['CAPTURE.GROUP_PAYMENTS', ['a']], ['CAPTURE.GROUP_MOVES', ['b']]]);
    expect(c.groups.map((g) => c.acceptKey(g.events[0]))).toEqual(['CAPTURE.ACCEPT', 'CAPTURE.ATM_ACCEPT']);
  });

  it('adds a payment once, learns its category, and notes the balance the bank quoted', async () => {
    const { c, modal } = await open([item('a', { balance: 400 })]);
    modal.answers = [{ role: 'confirm', data: { category: { _id: 'fun' } } }];
    await Promise.all([c.act(c.events[0]), c.act(c.events[0])]);
    expect(modal.opened.length).toBe(1);
    expect(modal.opened[0].componentProps.prefill).toEqual(jasmine.objectContaining({ amount: 50, accountId: 'bank', source: 'sms', captureRef: 'fp-a', category: 'food' }));
    expect(merchants.learn).toHaveBeenCalledOnceWith('Cafe', 'fun', 50);
    expect(accepted()).toContain('a');
    expect(accounts.noteReportedBalance).toHaveBeenCalledWith('bank', 400, '2026-05-01T10:00:00Z', 'sms');
    // closing the form leaves it waiting
    inbox.resolve.calls.reset();
    await c.act(c.events[0]);
    expect(inbox.resolve).not.toHaveBeenCalled();
  });

  it('opens a payment in another currency on the card it was made with, and says which currency it is', async () => {
    const visa = { id: 'visa', name: 'Visa', kind: 'card', currency: 'EGP', matchHints: { last4: ['6248'] } };
    const usd = { amount: 22.8, currency: 'USD', accountId: null, last4: '6248', sender: 'CIB' };
    const { c, modal } = await open([item('a', usd)], [bank, visa]);
    expect(c.detail(c.events[0])).toBe('Visa');
    await c.act(c.events[0]);
    expect(modal.opened[0].componentProps.prefill).toEqual(jasmine.objectContaining({ amount: 22.8, currency: 'USD', accountId: 'visa', taken: 1200 }));
    // same digits in the own currency still wait to be linked, and an unknown card names no account
    expect([c.accountOf(item('b', { ...usd, currency: 'EGP' })), c.accountOf(item('d', { ...usd, last4: '1111' }))]).toEqual([null, null]);
  });

  it('records money moved between the own accounts as one transfer', async () => {
    const pair = [item('o'), item('i', { type: 'income', accountId: 'cash', sender: 'Other' })];
    const { c, modal } = await open(pair);
    expect([c.events.length, c.events[0].kind, c.detail(c.events[0])]).toEqual([1, 'transfer', null]);
    expect(c.headline(c.events[0])).toBe('CAPTURE.EV_TRANSFER');
    await c.act(c.events[0]); // backed out
    expect(transfers.create).not.toHaveBeenCalled();
    modal.answers = [{ role: 'confirm', data: { fromAccountId: 'bank', toAccountId: 'cash', amount: 50, currency: 'EGP' } }];
    await c.act(c.events[0]);
    expect(transfers.create).toHaveBeenCalledOnceWith(jasmine.objectContaining({ amount: 50, captureRef: 'fp-o', date: '2026-05-01T10:00:00Z' }));
    expect(accepted()).toEqual(['o', 'i']);
    c.keepApart(c.events[0]);
    expect(c.events.length).toBe(2);
    await c.dismissEvent(c.events[0]);
    expect(inbox.resolve).toHaveBeenCalledWith('o', 'dismissed');
  });

  it('records paying a credit card as a transfer to the card', async () => {
    const card = { id: 'visa', name: 'Visa', kind: 'card', currency: 'EGP' };
    const message = item('p', { type: 'income', kind: 'card_payment', accountId: null, title: undefined });
    const { c, modal } = await open([message], [bank, cash, card]);
    expect([c.events[0].kind, c.headline(c.events[0])]).toEqual(['transfer', 'CAPTURE.EV_CARD_PAYMENT']);
    modal.answers = [{ role: 'confirm', data: { fromAccountId: 'bank', toAccountId: 'visa', amount: 50, currency: 'EGP' } }];
    await c.act(c.events[0]);
    expect(modal.opened[0].componentProps.prefill).toEqual(jasmine.objectContaining({ to: 'visa', amount: 50 }));
    expect(transfers.create).toHaveBeenCalledOnceWith(jasmine.objectContaining({ toAccountId: 'visa', captureRef: 'fp-p' }));
    expect(accepted()).toEqual(['p']);
    c.keepApart(c.events[0]);
    expect(c.events[0].kind).toBe('income');
  });

  it('says a transfer needs two accounts instead of guessing', async () => {
    const { c, alert, modal } = await open([item('o'), item('i', { type: 'income', sender: 'Other' })], [bank]);
    await c.act(c.events[0]);
    expect([alert.opened[0].message, modal.opened.length]).toEqual(['TRANSFERS.NEED_TWO', 0]);
  });

  it('turns a cash withdrawal into a move to cash, making the cash account when there is none', async () => {
    const atm = item('w', { kind: 'atm', accountId: null, last4: '1234', sender: 'CIB EG' });
    const { c, alert } = await open([atm], [bank]);
    alert.answers = [{ press: 'COMMON.OK', type: 'bank' }, { press: 'ACCOUNTS.CASH_TIP_ACTION' }];
    await c.act(c.events[0]);
    expect(accounts.save.calls.argsFor(0)[0]).toEqual(jasmine.objectContaining({ id: 'bank', matchHints: { last4: ['1234'] } }));
    expect(inbox.linkLast4).toHaveBeenCalledOnceWith('1234', 'EGP', 'bank');
    expect(transfers.create).toHaveBeenCalledOnceWith(jasmine.objectContaining({ fromAccountId: 'bank', toAccountId: 'new-cash', amount: 50, source: 'atm' }));
    expect(accepted()).toEqual(['w']);
  });

  it('leaves a withdrawal waiting when the person backs out or two cash accounts fit', async () => {
    const { c, alert } = await open([item('w', { kind: 'atm' })], [bank, cash, { ...cash, id: 'cash2' }]);
    await c.act(c.events[0]);
    expect(alert.opened[0].message).toBe('CAPTURE.ATM_NEEDS_CASH');
    accounts.accounts = [bank];
    alert.answers = [{ press: 'COMMON.CANCEL' }];
    await c.act(c.events[0]);
    expect([transfers.create.calls.count(), inbox.resolve.calls.count()]).toEqual([0, 0]);
    expect(await c.linkAccount(item('x'))).toBeNull(); // no digits to link
  });

  it('makes a new account from the message when none fits', async () => {
    const { c, alert } = await open([]);
    alert.answers = [{ press: 'COMMON.OK', type: '__new__' }];
    expect(await c.linkAccount(item('x', { last4: '9999', sender: 'NBE bank' }))).toBe('new-bank');
    expect(accounts.save).toHaveBeenCalledOnceWith({ name: 'NBE', kind: 'bank', currency: 'EGP', openingBalance: 0, matchHints: { last4: ['9999'] } });
  });

  it('keeps the message when the monthly allowance is used up', async () => {
    const { c, alert, modal, router } = await open([item('a')]);
    guard.assertCanCreate.and.returnValue(throwError(() => new LocalPlanLimitError('autoCaptured' as any, 5, 5)));
    alert.answers = [{ press: 'CAPTURE.LIMIT_UPGRADE' }];
    await c.act(c.events[0]);
    expect([modal.opened.length, inbox.resolve.calls.count()]).toEqual([0, 0]);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/subscription');
    guard.assertCanCreate.and.returnValue(throwError(() => new Error('offline')));
    expect(await c.accept(item('a'))).toBeFalse(); // the form still opens
    expect(modal.opened.length).toBe(1);
  });

  it('undoes an automatic record and turns the notifications on after consent only', async () => {
    const { c, modal } = await open([]);
    await c.undoAuto(item('z'));
    expect(auto.undo).toHaveBeenCalled();
    await c.enableNotifications();
    expect(native.enableNotifications).not.toHaveBeenCalled();
    modal.answers = [{ role: 'confirm' }];
    await c.enableNotifications();
    expect(native.enableNotifications).toHaveBeenCalled();
    await c.openAccess();
    await c.dismiss(item('q'));
    expect(inbox.resolve).toHaveBeenCalledWith('q', 'dismissed');
  });
});

describe('CaptureHomeCardComponent', () => {
  let create: jasmine.Spy;
  async function open(list: any[]) {
    create = jasmine.createSpy('create').and.returnValue(of({}));
    const x = bare(CaptureHomeCardComponent, [...services(list), stub(ExpenseService, { createExpense: create })]);
    await x.c.ngOnInit();
    await settle();
    return x;
  }

  it('adds every clear payment once, however often the button is tapped', async () => {
    const { c, alert } = await open([item('a'), item('b', { amount: 9000, type: 'income', origin: 'share', accountId: null }), item('w', { kind: 'atm', amount: 1 })]);
    expect(c.clear.map((x) => x.item.id)).toEqual(['a', 'b']);
    alert.answers = [{ press: 'CAPTURE.ACCEPT' }, { press: 'CAPTURE.ACCEPT' }];
    await Promise.all([c.addClear(), c.addClear()]);
    expect(create.calls.allArgs().map(([e]) => [e.captureRef, e.source, e.accountId, e.description])).toEqual([['fp-a', 'sms', 'bank', 'Cafe'], ['fp-b', 'manual', 'bank', 'Salary']]);
    expect(accepted()).toEqual(['a', 'b']);
    expect(c.busy).toBeFalse();
  });

  it('leaves a payment in another currency out of the ones added in one go', async () => {
    const { c } = await open([item('a', { currency: 'USD', accountId: null })]);
    expect([c.waiting.length, c.clear.length]).toEqual([1, 0]);
  });

  it('stops at the first failure and says so; cancelling records nothing', async () => {
    const { c, alert } = await open([item('a'), item('b', { amount: 7 })]);
    alert.answers = [{ press: 'COMMON.CANCEL' }];
    await c.addClear();
    expect(create).not.toHaveBeenCalled();
    create.and.returnValue(throwError(() => new Error('limit')));
    alert.answers = [{ press: 'CAPTURE.ACCEPT' }];
    await c.addClear();
    expect(create).toHaveBeenCalledTimes(1);
    expect(inbox.resolve).not.toHaveBeenCalled();
    expect(alert.opened[2].message).toBe('CAPTURE.QUICK_FAILED');
  });
});
