import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { TranslateService } from '@ngx-translate/core';
import { ToastController } from '@ionic/angular';
import { TokenService } from 'src/app/modules/auth/services';
import { CaptureIngestService } from './capture-ingest.service';
import { CaptureUrl, cleanCapture, parseCaptureUrl } from './capture-url';
import { MADAR_CAPTURE } from './shortcut-intent';

/** A few addresses opening together is normal; more than this waiting at once is not. */
const MAX_WAITING = 5;
/** The action keeps at most this many while the app is closed (the same number on the phone's side). */
const MAX_FROM_ACTION = 20;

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
  private readonly plugin = inject(MADAR_CAPTURE);
  private waiting: (CaptureUrl & { at?: string })[] = [];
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
      await App.addListener('resume', () => void this.collect());
      const launch = await App.getLaunchUrl();
      if (launch?.url) await this.accept(launch.url);
    } catch {
      /* no URL events here: nothing to collect */
    }
    await this.collect();
  }

  /** True when a signed-in person can see the app (after the app lock). */
  private get ready(): boolean {
    return !this.locked && !this.token.isBiometricUnlockRequired() && !!this.token.getUserId();
  }

  /** Tells the phone who is signed in, also while the app lock is up, so a message the action keeps is kept for them. */
  private async tellOwner(): Promise<void> {
    const userId = String(this.token.getUserId() ?? '');
    if (!userId) return;
    try {
      await this.plugin.setOwner({ userId });
    } catch {
      /* an older build without the action */
    }
  }

  /**
   * Takes the messages the "Add a bank message" action left while the app was closed. Only when they can be
   * filed right away: the phone forgets them once handed over, so they stay there until then.
   */
  async collect(): Promise<void> {
    if (!this.supported) return;
    await this.tellOwner();
    if (!this.ready) return;
    const userId = String(this.token.getUserId() ?? '');
    let items: { text?: string; sender?: string; at?: string }[] = [];
    try {
      ({ items = [] } = await this.plugin.drain({ userId }));
    } catch {
      return; // an older build without the action: nothing waits
    }
    for (const item of items.slice(0, MAX_FROM_ACTION)) {
      const m = cleanCapture(item?.text, item?.sender);
      if (m) this.enqueue({ ...m, at: item.at }, MAX_FROM_ACTION);
    }
    await this.runWaiting();
  }

  /** An address the app was opened with: kept only if it is a capture address, then run when possible. */
  async accept(url: string | null | undefined): Promise<void> {
    const parsed = parseCaptureUrl(url);
    if (!parsed) return;
    this.enqueue(parsed, MAX_WAITING);
    await this.tryRun();
  }

  /** Keeps a message to run, once, and no more than `max` of them at a time. */
  private enqueue(m: CaptureUrl & { at?: string }, max: number): void {
    if (this.waiting.length < max && !this.waiting.some((w) => w.text === m.text)) this.waiting.push(m);
  }

  /** Runs what is waiting, and takes what the action left, if the person can see the app; called again after an unlock or a sign-in. */
  async tryRun(): Promise<void> {
    if (this.supported) await this.collect();
    else await this.runWaiting();
  }

  private async runWaiting(): Promise<void> {
    if (this.running || !this.waiting.length || !this.ready) return;
    this.running = true;
    try {
      const batch = this.waiting;
      this.waiting = [];
      let added = 0;
      let unknown = 0;
      for (const m of batch) {
        const r = await this.ingest.ingest(m.text, 'shortcut', m.sender, undefined, m.at);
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
