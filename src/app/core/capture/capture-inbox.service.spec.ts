import { TestBed } from '@angular/core/testing';
import { TokenService } from 'src/app/modules/auth/services';
import { DatabaseService } from '../services/database.service';
import { CaptureInboxService } from './capture-inbox.service';
import { NewCapture } from './capture.types';

const payment = (over: Partial<NewCapture> = {}): NewCapture => ({
  origin: 'share', amount: 100, currency: 'egp', type: 'outcome', occurredAt: '2026-12-13T10:00:00Z', sender: 'CIB 5216', ...over,
});

describe('CaptureInboxService', () => {
  let service: CaptureInboxService;
  let db: DatabaseService;
  let userId = 'u1';

  beforeEach(async () => {
    userId = 'u1';
    TestBed.configureTestingModule({
      providers: [{ provide: TokenService, useValue: { getUserId: () => userId } }],
    });
    service = TestBed.inject(CaptureInboxService);
    db = TestBed.inject(DatabaseService);
    await db.captureInbox.clear();
  });

  it('adds a pending item and ignores the same payment seen again, whatever its state', async () => {
    const first = await service.add(payment());
    expect(first?.state).toBe('pending');
    expect(first?.currency).toBe('EGP');
    expect(await service.add(payment({ occurredAt: '2026-12-13T10:02:00Z' }))).toBeNull();
    await service.resolve(first!.id, 'dismissed');
    expect(await service.add(payment())).toBeNull();
    expect(await service.load()).toEqual([]);
  });

  it('keeps different payments and lists only pending ones, newest first', async () => {
    await service.add(payment({ amount: 1, occurredAt: '2026-12-13T08:00:00Z' }));
    await service.add(payment({ amount: 2, occurredAt: '2026-12-13T12:00:00Z' }));
    expect((await service.load()).map((i) => i.amount)).toEqual([2, 1]);
  });

  it('does not store the raw message text', async () => {
    const item = await service.add(payment({ rawText: 'secret text' }));
    expect(JSON.stringify(item)).not.toContain('secret text');
  });

  it('keeps one person\'s items away from another', async () => {
    const mine = await service.add(payment());
    userId = 'u2';
    expect(await service.load()).toEqual([]);
    await service.resolve(mine!.id, 'accepted');
    expect((await db.captureInbox.get(mine!.id))?.state).toBe('pending');
    expect(await service.add(payment())).not.toBeNull();
  });

  it('prunes only old resolved items and wipes an owner on request', async () => {
    const old = await service.add(payment({ amount: 5 }));
    await service.resolve(old!.id, 'accepted');
    await db.captureInbox.update(old!.id, { createdAt: '2020-01-01T00:00:00Z' });
    const keep = await service.add(payment({ amount: 6, occurredAt: '2026-12-14T10:00:00Z' }));
    await service.prune(30);
    expect(await db.captureInbox.get(old!.id)).toBeUndefined();
    expect(await db.captureInbox.get(keep!.id)).toBeDefined();
    await service.clearOwner('u1');
    expect(await db.captureInbox.count()).toBe(0);
  });

  it('works out what the bank took from the two messages of one card, and only from those', async () => {
    const card = (time: string, over: Partial<NewCapture> = {}) =>
      service.add(payment({ sender: 'CIB 6248', last4: '6248', amount: Number(time.replace(':', '')), occurredAt: `2026-12-13T${time}:00Z`, ...over }));
    const usd = (time: string, available?: number) => card(time, { currency: 'USD', available });
    const first = await usd('09:00', 100000);
    expect(await service.takenByBank(first!)).toBeNull();
    // other cards and other banks do not count
    await card('09:30', { last4: '1111', available: 5 });
    await card('09:40', { sender: 'OTHER 6248', available: 5 });
    const second = await usd('10:00', 98800.5);
    expect(await service.takenByBank(second!)).toBeCloseTo(1199.5, 2);
    // the card was paid off in between
    expect(await service.takenByBank((await usd('11:00', 99000))!)).toBeNull();
    // the message before says nothing of what was left, and then this one does not
    await card('12:00');
    expect(await service.takenByBank((await usd('13:00', 90000))!)).toBeNull();
    expect(await service.takenByBank((await usd('14:00'))!)).toBeNull();
    // two in one minute: which came first is not known
    await card('15:00', { available: 80000 });
    await card('16:00', { available: 79000 });
    expect(await service.takenByBank((await usd('16:00', 78000))!)).toBeNull();
  });

  it('gives waiting items with the same digits and currency the linked account', async () => {
    const a = await service.add(payment({ last4: '5216', amount: 1 }));
    const b = await service.add(payment({ last4: '5216', amount: 2, occurredAt: '2026-12-13T11:00:00Z' }));
    const other = await service.add(payment({ last4: '9999', amount: 3, occurredAt: '2026-12-13T12:00:00Z' }));
    const usd = await service.add(payment({ last4: '5216', currency: 'USD', amount: 4, occurredAt: '2026-12-13T13:00:00Z' }));
    await service.linkLast4('5216', 'EGP', 'acct-1');
    expect((await db.captureInbox.get(a!.id))?.accountId).toBe('acct-1');
    expect((await db.captureInbox.get(b!.id))?.accountId).toBe('acct-1');
    expect((await db.captureInbox.get(other!.id))?.accountId).toBeUndefined();
    expect((await db.captureInbox.get(usd!.id))?.accountId).toBeUndefined();
  });
});
