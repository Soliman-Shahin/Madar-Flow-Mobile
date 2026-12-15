import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { TranslateService } from '@ngx-translate/core';
import { ToastController } from '@ionic/angular';
import { TokenService } from 'src/app/modules/auth/services';
import { CaptureIngestService } from './capture-ingest.service';
import { CaptureUrl, parseCaptureUrl } from './capture-url';

/** A few Shortcuts firing together is normal; more than this waiting at once is not. */
const MAX_WAITING = 5;

/**
 * Takes a bank message from a Shortcut on an iPhone (iOS cannot read notifications or text messages, so
 * the person's own Shortcut opens `madarflow://capture?text=...`) and puts it in Review.
 *
 * It waits until a signed-in person is looking at the app (after the app lock, never before) and is
 * dropped when nobody is signed in. It never records anything: a message from here is untrusted, because
 * any web page or app can open such an address.
 */
@Injectable({ providedIn: 'root' })
export class ShortcutCaptureService {
  private readonly ingest = inject(CaptureIngestService);
  private readonly token = inject(TokenService);
  private readonly t = inject(TranslateService);
  private readonly toast = inject(ToastController);
  private waiting: CaptureUrl[] = [];
  private started = false;
  private locked = false;
  private running = false;

  get supported(): boolean {
    return Capacitor.getPlatform() === 'ios';
  }

  async init(): Promise<void> {
    if (!this.supported || this.started) return;
    this.started = true;
    try {
      await App.addListener('appUrlOpen', (e) => void this.accept(e.url));
      const launch = await App.getLaunchUrl();
      if (launch?.url) await this.accept(launch.url);
    } catch {
      /* no URL events here: nothing to collect */
    }
  }

  /** An address the app was opened with: kept only if it is a capture address, then run when possible. */
  async accept(url: string | null | undefined): Promise<void> {
    const parsed = parseCaptureUrl(url);
    if (!parsed) return;
    if (this.waiting.length < MAX_WAITING && !this.waiting.some((w) => w.text === parsed.text)) this.waiting.push(parsed);
    await this.tryRun();
  }

  /** Runs what is waiting if the person can see the app; called again after an unlock or a sign-in. */
  async tryRun(): Promise<void> {
    if (this.running || !this.waiting.length) return;
    if (this.locked || this.token.isBiometricUnlockRequired() || !this.token.getUserId()) return;
    this.running = true;
    try {
      const batch = this.waiting;
      this.waiting = [];
      let added = 0;
      let unknown = 0;
      for (const m of batch) {
        const r = await this.ingest.ingest(m.text, 'shortcut', m.sender);
        if (r.status === 'added') added++;
        else if (r.status === 'unrecognised') unknown++;
      }
      if (added) await this.say('CAPTURE.TOAST_ADDED', { count: added });
      else if (unknown) await this.say('CAPTURE.TOAST_UNRECOGNISED');
    } finally {
      this.running = false;
    }
  }

  /** The app's lock screen went up or came down; what was waiting runs when it comes down. */
  setLocked(locked: boolean): void {
    this.locked = locked;
    if (!locked) void this.tryRun();
  }

  /** Forgets what is waiting (sign-out): it must not be filed for the next person. */
  clear(): void {
    this.waiting = [];
  }

  private async say(key: string, params?: object): Promise<void> {
    const t = await this.toast.create({ message: this.t.instant(key, params), duration: 3500, position: 'bottom' });
    await t.present();
  }
}
