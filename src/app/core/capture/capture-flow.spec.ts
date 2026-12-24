import { TestBed } from '@angular/core/testing';
import { TokenService } from 'src/app/modules/auth/services';
import { AccountService } from '../accounts/account.service';
import { DatabaseService } from '../services/database.service';
import { AutoRecordService } from './auto-record.service';
import { groupCaptureEvents } from './capture-events';
import { CaptureInboxService } from './capture-inbox.service';
import { CaptureIngestService } from './capture-ingest.service';

const SMS_APP = 'com.google.android.apps.messaging';
const card = (time: string, balance: string) =>
  `CIB\nتم خصم مبلغ EGP 20.00  من بطاقة الخصم المباشر المنتهية بـ **5216 عند Metro في 11/12/26 ${time} ، الرصيد المتاح EGP ${balance}`;

/** Real reader, inbox and database: how many payments the person ends up being asked about. */
describe('one payment, one item', () => {
  let ingest: CaptureIngestService;
  let inbox: CaptureInboxService;
  let accounts: any[];
  const sms = (text: string) => ingest.ingest(text, 'notification', SMS_APP);
  const app = (text: string, at?: string) => ingest.ingest(text, 'notification', 'com.wallet', 'Wallet', at);
  const waiting = async () => groupCaptureEvents(await inbox.load());

  beforeEach(async () => {
    accounts = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: TokenService, useValue: { getUserId: () => 'u1' } },
        { provide: AutoRecordService, useValue: { tryRecord: async () => false } },
        { provide: AccountService, useValue: { get accounts() { return accounts; }, load: async () => accounts } },
      ],
    });
    ingest = TestBed.inject(CaptureIngestService);
    inbox = TestBed.inject(CaptureInboxService);
    await TestBed.inject(DatabaseService).captureInbox.clear();
  });

  it('a message seen again is ignored, also after its card was linked to an account', async () => {
    const first = await sms(card('02:05', '980.00'));
    expect((await sms(card('02:05', '980.00'))).status).toBe('duplicate');
    await inbox.linkLast4('5216', 'EGP', 'a1');
    await inbox.resolve((first as any).item.id, 'accepted');
    accounts = [{ id: 'a1', currency: 'EGP', matchHints: { last4: ['5216'] } }];
    expect((await sms(card('02:05', '980.00'))).status).toBe('duplicate');
    expect((await ingest.ingest(card('02:05', '980.00').slice(4), 'share')).status).toBe('duplicate');
  });

  it('two real payments of the same amount minutes apart stay two', async () => {
    await sms(card('02:05', '980.00'));
    await sms(card('02:06', '960.00'));
    await sms(card('02:06', '940.00'));
    expect((await waiting()).length).toBe(3);
  });

  it('is dated when the notification arrived, and joins the bank message about it', async () => {
    const at = new Date(2026, 11, 11, 2, 5, 20).toISOString();
    await sms(card('02:05', '980.00'));
    await app('You paid EGP 20.00 at Metro', at);
    const events = await waiting();
    expect(events.length).toBe(1);
    expect(events[0].items.map((i) => i.occurredAt)).toContain(at);
  });

  it('equal payments hours apart, collected together, are not taken for one', async () => {
    await app('You paid EGP 20.00 at Metro', '2026-12-11T08:00:00.000Z');
    await app('You paid EGP 20.00 at Metro', '2026-12-11T17:00:00.000Z');
    expect((await waiting()).length).toBe(2);
  });
});
