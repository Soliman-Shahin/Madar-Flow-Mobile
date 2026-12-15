import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular';
import { TranslateService } from '@ngx-translate/core';
import { TokenService } from 'src/app/modules/auth/services';
import { CaptureIngestService } from './capture-ingest.service';
import { ShortcutCaptureService } from './shortcut-capture.service';

describe('ShortcutCaptureService', () => {
  let service: ShortcutCaptureService;
  let ingested: { text: string; origin: string; sender?: string }[];
  let status: string;
  let signedIn: boolean;
  let lockRequired: boolean;
  let toasts: string[];

  beforeEach(() => {
    ingested = [];
    status = 'added';
    signedIn = true;
    lockRequired = false;
    toasts = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: CaptureIngestService, useValue: { ingest: async (text: string, origin: string, sender?: string) => { ingested.push({ text, origin, sender }); return { status }; } } },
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
});
