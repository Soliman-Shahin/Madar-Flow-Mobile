import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular';
import { TranslateService } from '@ngx-translate/core';
import { TokenService } from 'src/app/modules/auth/services';
import { CaptureIngestService } from './capture-ingest.service';
import { ShortcutCaptureService } from './shortcut-capture.service';
import { MADAR_CAPTURE } from './shortcut-intent';

describe('ShortcutCaptureService', () => {
  let service: ShortcutCaptureService;
  let ingested: { text: string; origin: string; sender?: string }[];
  let status: string;
  let signedIn: boolean;
  let lockRequired: boolean;
  let toasts: string[];
  let stored: { text?: string; sender?: string }[];
  let drains: number;
  let owners: string[];
  let drainedFor: string[];

  beforeEach(() => {
    ingested = [];
    status = 'added';
    signedIn = true;
    lockRequired = false;
    toasts = [];
    stored = [];
    drains = 0;
    owners = [];
    drainedFor = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: CaptureIngestService, useValue: { ingest: async (text: string, origin: string, sender?: string) => { ingested.push({ text, origin, sender }); return { status }; } } },
        { provide: MADAR_CAPTURE, useValue: { setOwner: async (o: { userId: string }) => void owners.push(o.userId), drain: async (o: { userId: string }) => { drains++; drainedFor.push(o.userId); const items = stored; stored = []; return { items }; } } },
        { provide: TokenService, useValue: { getUserId: () => (signedIn ? 'u1' : null), isBiometricUnlockRequired: () => lockRequired } },
        { provide: TranslateService, useValue: { instant: (k: string) => k } },
        { provide: ToastController, useValue: { create: async (o: any) => ({ present: async () => { toasts.push(o.message); } }) } },
      ],
    });
    service = TestBed.inject(ShortcutCaptureService);
  });

  it('files a message from a capture address in Review as a Shortcut message, with its sender', async () => {
    await service.accept('madarflow://capture?sender=CIB&text=paid%2050');
    expect(ingested).toEqual([{ text: 'paid 50', origin: 'shortcut', sender: 'CIB' }]);
    expect(toasts).toEqual(['CAPTURE.TOAST_ADDED']);
  });

  it('ignores every other address', async () => {
    await service.accept('madarflow://login?text=paid%2050');
    await service.accept('https://example.com/?text=paid%2050');
    expect(ingested.length).toBe(0);
  });

  it('waits while the app lock is up, and runs after the unlock', async () => {
    service.setLocked(true);
    await service.accept('madarflow://capture?text=paid%2050');
    expect(ingested.length).toBe(0);
    service.setLocked(false);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r));
    expect(ingested.length).toBe(1);
  });

  it('waits while the lock screen is still required, and while nobody is signed in', async () => {
    lockRequired = true;
    await service.accept('madarflow://capture?text=paid%2050');
    expect(ingested.length).toBe(0);
    lockRequired = false;
    signedIn = false;
    await service.tryRun();
    expect(ingested.length).toBe(0);
  });

  it('drops what is waiting when the person signs out', async () => {
    signedIn = false;
    await service.accept('madarflow://capture?text=paid%2050');
    service.clear();
    signedIn = true;
    await service.tryRun();
    expect(ingested.length).toBe(0);
  });

  it('takes the same message once and no more than five at a time', async () => {
    lockRequired = true;
    await service.accept('madarflow://capture?text=a%201');
    await service.accept('madarflow://capture?text=a%201');
    for (let i = 2; i <= 9; i++) await service.accept(`madarflow://capture?text=a%20${i}`);
    lockRequired = false;
    await service.tryRun();
    expect(ingested.length).toBe(5);
  });

  it('says so when the message was not a bank payment', async () => {
    status = 'unrecognised';
    await service.accept('madarflow://capture?text=hello');
    expect(toasts).toEqual(['CAPTURE.TOAST_UNRECOGNISED']);
  });

  describe('on an iPhone, the messages the "Add a bank message" action left', () => {
    beforeEach(() => spyOnProperty(service, 'supported', 'get').and.returnValue(true));

    it('are filed in Review as Shortcut messages, and the phone forgets them', async () => {
      stored = [{ text: 'paid 50 EGP at Talabat', sender: 'CIB' }, { text: 'received 900 EGP' }];
      await service.collect();
      expect(ingested).toEqual([
        { text: 'paid 50 EGP at Talabat', origin: 'shortcut', sender: 'CIB' },
        { text: 'received 900 EGP', origin: 'shortcut', sender: undefined },
      ]);
      expect(stored.length).toBe(0);
    });

    it('stay on the phone while the app lock is up or nobody is signed in, and come in once the app can show them', async () => {
      stored = [{ text: 'paid 50 EGP' }];
      lockRequired = true;
      await service.tryRun();
      expect(owners).toEqual(['u1']); // the phone still learns who is signed in
      expect(drains).toBe(0);
      expect(ingested.length).toBe(0);
      lockRequired = false;
      signedIn = false;
      await service.tryRun();
      expect(drains).toBe(0);
      signedIn = true;
      await service.tryRun();
      expect(ingested.length).toBe(1);
    });

    it('are asked for as the signed-in person, who is also told to the phone first', async () => {
      stored = [{ text: 'paid 50 EGP' }];
      await service.collect();
      expect(owners).toEqual(['u1']);
      expect(drainedFor).toEqual(['u1']);
    });

    it('are cleaned like an address: no empty text, no control characters, none too long', async () => {
      stored = [{ text: '  ' }, { text: 'a\u0000b', sender: 'S'.repeat(80) }, { text: 'x'.repeat(2001) }, {}];
      await service.collect();
      expect(ingested.length).toBe(1);
      expect(ingested[0].text).toBe('a b');
      expect(ingested[0].sender?.length).toBe(40);
    });

    it('take no more than twenty at once', async () => {
      stored = Array.from({ length: 30 }, (_, i) => ({ text: `paid ${i + 1} EGP` }));
      await service.collect();
      expect(ingested.length).toBe(20);
    });

    it('survive a build that does not have the action', async () => {
      TestBed.inject(MADAR_CAPTURE).drain = async () => { throw new Error('not implemented'); };
      await expectAsync(service.collect()).toBeResolved();
      expect(ingested.length).toBe(0);
    });
  });
});
