import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ExpenseService } from '../services/expense.service';
import { LocalPlanLimitError, PlanLimitGuardService } from '../services/plan-limit-guard.service';
import { TokenService } from 'src/app/modules/auth/services';
import { AutoRecordService } from './auto-record.service';
import { CaptureInboxService } from './capture-inbox.service';
import { CaptureItem } from './capture.types';
import { MerchantCategoryService } from './merchant-category.service';

const item = (extra: Partial<CaptureItem> = {}): CaptureItem => ({
  id: 'i1', ownerUserId: 'u1', origin: 'sms', fingerprint: 'fp1', amount: 90, currency: 'EGP', type: 'outcome',
  title: 'Talabat', occurredAt: '2026-12-10T21:05:00.000Z', accountId: 'a1', kind: 'purchase', state: 'pending', createdAt: '2026-12-10T21:06:00.000Z', ...extra,
});

describe('AutoRecordService', () => {
  let service: AutoRecordService;
  let created: any[];
  let marked: any[];
  let trusted: string | null;
  let guardFails: boolean;
  let smsToday: number;
  let nearby: any[];

  beforeEach(() => {
    localStorage.clear();
    created = [];
    marked = [];
    trusted = 'food';
    guardFails = false;
    smsToday = 0;
    nearby = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: TokenService, useValue: { getUserId: () => 'u1' } },
        { provide: CaptureInboxService, useValue: { sameEvent: async () => nearby, autoFromSmsToday: async () => smsToday, markAuto: async (...a: any[]) => { marked.push(a); }, markUndone: async () => undefined } },
        { provide: MerchantCategoryService, useValue: { trustedCategory: async () => trusted, distrust: async () => undefined } },
        { provide: ExpenseService, useValue: { createExpense: (e: any) => { created.push(e); return of({ _id: 'e1', _clientId: 'c1' }); }, deleteExpense: () => of(null) } },
        { provide: PlanLimitGuardService, useValue: { assertCanCreate: () => (guardFails ? (() => { throw new LocalPlanLimitError('autoCaptured', 5, 5); })() : of(void 0)) } },
      ],
    });
    service = TestBed.inject(AutoRecordService);
  });

  it('does nothing until the person turns it on', async () => {
    expect(await service.tryRecord(item(), true)).toBeFalse();
    expect(created.length).toBe(0);
  });

  describe('when on', () => {
    beforeEach(() => service.setEnabled(true));

    it('never records a message that came from a Shortcut', async () => {
      expect(await service.tryRecord(item({ origin: 'shortcut' }), true)).toBeFalse();
      expect(created.length).toBe(0);
    });

    it('leaves a text message for Review once five were recorded automatically today', async () => {
      smsToday = 5;
      expect(await service.tryRecord(item(), true)).toBeFalse();
      expect(created.length).toBe(0);
      expect(await service.tryRecord(item({ origin: 'notification' }), true)).toBeTrue();
    });

    describe('asking the bank\'s app to confirm', () => {
      beforeEach(() => service.setRequiresAppConfirmation(true));

      it('keeps a lone text message waiting', async () => {
        expect(await service.tryRecord(item(), true)).toBeFalse();
        expect(created.length).toBe(0);
      });

      it('records it once the bank\'s app has sent a notification for the same payment', async () => {
        nearby = [{ id: 'n1', origin: 'notification' }];
        expect(await service.tryRecord(item(), true)).toBeTrue();
      });

      it('also accepts a message the person shared themselves', async () => {
        nearby = [{ id: 's1', origin: 'share', accountId: 'a1' }];
        expect(await service.tryRecord(item(), true)).toBeTrue();
      });

      it('counts a shared message only when it names the same account', async () => {
        nearby = [{ id: 's2', origin: 'share' }];
        expect(await service.tryRecord(item(), true)).toBeFalse();
        nearby = [{ id: 's3', origin: 'share', accountId: 'other' }];
        expect(await service.tryRecord(item(), true)).toBeFalse();
      });

      it('does not count another text message as a confirmation', async () => {
        nearby = [{ id: 'm1', origin: 'sms' }];
        expect(await service.tryRecord(item(), true)).toBeFalse();
      });

      it('does not hold back a notification from the bank\'s app', async () => {
        expect(await service.tryRecord(item({ origin: 'notification' }), true)).toBeTrue();
      });
    });

    it('records a trusted merchant from a bank message and remembers the expense', async () => {
      expect(await service.tryRecord(item(), true)).toBeTrue();
      expect(created[0]).toEqual(jasmine.objectContaining({ description: 'Talabat', amount: 90, category: 'food', accountId: 'a1', source: 'sms', captureRef: 'fp1' }));
      expect(marked[0]).toEqual(['i1', 'e1', 'c1']);
    });

    it('never records what only the plain reader understood', async () => {
      expect(await service.tryRecord(item(), false)).toBeFalse();
    });

    it('leaves money coming in, ATM withdrawals and unlinked cards for the person', async () => {
      expect(await service.tryRecord(item({ type: 'income' }), true)).toBeFalse();
      expect(await service.tryRecord(item({ kind: 'atm' }), true)).toBeFalse();
      expect(await service.tryRecord(item({ accountId: null }), true)).toBeFalse();
      expect(await service.tryRecord(item({ title: undefined }), true)).toBeFalse();
      expect(created.length).toBe(0);
    });

    it('leaves a merchant that is not trusted yet', async () => {
      trusted = null;
      expect(await service.tryRecord(item(), true)).toBeFalse();
      expect(created.length).toBe(0);
    });

    it('leaves the payment for review when the plan allowance is used up', async () => {
      guardFails = true;
      expect(await service.tryRecord(item(), true)).toBeFalse();
      expect(created.length).toBe(0);
    });
  });
});
