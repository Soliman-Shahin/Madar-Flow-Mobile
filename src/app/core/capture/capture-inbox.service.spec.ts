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
