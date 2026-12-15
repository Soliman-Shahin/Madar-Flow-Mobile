import { TestBed } from '@angular/core/testing';
import { AccountService } from '../accounts/account.service';
import { CaptureIngestService } from './capture-ingest.service';
import { AutoRecordService } from './auto-record.service';
import { CaptureInboxService } from './capture-inbox.service';

const CIB = 'يرجى العلم انه تم تنفيذ عملية شراء لحظي من حسابك المنتهي بـ ********8204 بمبلغ 214.29 جم من شحن موبايل برقم مرجعي 610a29bf بتاريخ 2026-12-10 16:15 الرصيد المتاح 24454.1 جم للمزيد، برجاء الاتصال بـ 19666.';

describe('CaptureIngestService: notifications', () => {
  let added: any[];
  let service: CaptureIngestService;
  let autoResult = false;
  let nearby: any[] = [];
  let resolved: string[] = [];

  beforeEach(() => {
    added = [];
    autoResult = false;
    nearby = [];
    resolved = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: AutoRecordService, useValue: { tryRecord: async () => autoResult } },
        {
          provide: CaptureInboxService,
          useValue: {
            add: async (i: any) => { added.push(i); return { ...i, id: 'x', state: 'pending' }; },
            sameEvent: async () => nearby,
            resolve: async (id: string) => { resolved.push(id); },
          },
        },
        { provide: AccountService, useValue: { accounts: [], load: async () => [] } },
      ],
    });
    service = TestBed.inject(CaptureIngestService);
  });

  it('reads a text message shown by the phone\'s messages app as that bank\'s SMS', async () => {
    const r = await service.ingest(`CIB\n${CIB}`, 'notification', 'com.google.android.apps.messaging', 'Messages');
    expect(r.status).toBe('added');
    expect(added[0].origin).toBe('sms');
    expect(added[0].amount).toBe(214.29);
    expect(added[0].last4).toBe('8204');
    expect(added[0].title).toBe('شحن موبايل');
    expect(added[0].balance).toBe(24454.1);
  });

  describe('a text message waiting for the bank\'s app', () => {
    const waiting = { id: 'w1', origin: 'sms', state: 'pending', accountId: 'a1' };
    let tried: string[];

    beforeEach(() => {
      tried = [];
      nearby = [waiting];
      TestBed.inject(AutoRecordService).tryRecord = async (i: any) => { tried.push(i.id); return i.id === 'w1'; };
    });

    it('is recorded when a notification for the same payment arrives', async () => {
      const r = await service.ingest('Some Shop\nYou paid EGP 214.29 at Some Shop', 'notification', 'com.cibeg.app', 'CIB app');
      expect(r.status).toBe('auto');
      expect(tried).toContain('w1');
      expect(resolved).toContain('x');
    });

    it('is left waiting when nothing about it is recognised in the notification', async () => {
      const r = await service.ingest('Welcome back to the app', 'notification', 'com.cibeg.app', 'CIB app');
      expect(r.status).toBe('unrecognised');
      expect(tried).not.toContain('w1');
    });

    it('is not touched by a message the person shares', async () => {
      const r = await service.ingest('Some Shop\nYou paid EGP 214.29 at Some Shop', 'share');
      expect(tried).not.toContain('w1');
      expect(r.status).not.toBe('auto');
    });
  });

  it('does not let another app pass itself off as a bank', async () => {
    const r = await service.ingest(`CIB\n${CIB}`, 'notification', 'com.evil.app', 'Evil');
    // at most the generic reader's guess: never the bank's rules, never an account match
    if (r.status === 'added') {
      expect(added[0].origin).toBe('notification');
      expect(added[0].last4).toBeUndefined();
    }
  });

  it('falls back to the plain reader when the sender is not a known bank', async () => {
    const r = await service.ingest('Some Shop\nYou paid EGP 50.00 at Some Shop', 'notification', 'com.google.android.apps.messaging', 'Messages');
    if (r.status === 'added') expect(added[0].origin).toBe('notification');
  });

  it('reports a payment recorded automatically, and covers the other messages about it', async () => {
    autoResult = true;
    nearby = [{ id: 'other', state: 'pending' }];
    const r = await service.ingest(`CIB\n${CIB}`, 'notification', 'com.google.android.apps.messaging');
    expect(r.status).toBe('auto');
    expect(resolved).toEqual(['other']);
  });

  it('treats a message about an already auto-recorded payment as the same payment', async () => {
    nearby = [{ id: 'old', state: 'accepted', auto: true }];
    const r = await service.ingest(`CIB\n${CIB}`, 'notification', 'com.google.android.apps.messaging');
    expect(r.status).toBe('duplicate');
    expect(resolved).toEqual(['x']);
  });
});
