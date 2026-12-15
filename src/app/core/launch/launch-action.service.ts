import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { NativeBridge } from 'src/app/core/capture/capture-native.service';
import { TokenService } from 'src/app/modules/auth/services';
import { QuickAddService } from 'src/app/shared/services/quick-add.service';
import { QuickAddStart, parseAddUrl, parseLaunchKind } from './launch-action';

/**
 * Opens the add form when the person taps a button of the home-screen widget.
 *
 * The request waits until a signed-in person is looking at the app: with the app lock on
 * it runs after the fingerprint, never before, so the widget is not a way around the lock.
 * It runs once; if nobody is signed in it is dropped.
 */
@Injectable({ providedIn: 'root' })
export class LaunchActionService {
  private readonly quickAdd = inject(QuickAddService);
  private readonly token = inject(TokenService);
  private pending: QuickAddStart | null = null;
  private started = false;
  private locked = false;

  get supported(): boolean {
    return Capacitor.getPlatform() === 'android';
  }

  async init(): Promise<void> {
    if (this.started) return;
    if (Capacitor.getPlatform() === 'ios') {
      this.started = true;
      await this.initIos();
      return;
    }
    if (!this.supported) return;
    this.started = true;
    try {
      await NativeBridge.addListener('launchAction', () => void this.collect());
      await App.addListener('resume', () => void this.collect());
      await this.collect();
    } catch {
      /* an older build without the widget: nothing to collect */
    }
  }

  /** On an iPhone the widget's buttons open an address (madarflow://add?kind=...), which arrives as a URL event. */
  private async initIos(): Promise<void> {
    try {
      await App.addListener('appUrlOpen', (e) => void this.accept(parseAddUrl(e.url)));
      const launch = await App.getLaunchUrl();
      if (launch?.url) await this.accept(parseAddUrl(launch.url));
    } catch {
      /* no URL events here: the widget simply does nothing */
    }
  }

  /** Takes what the native side is holding, then tries to run it. */
  async collect(): Promise<void> {
    let kind: string | undefined;
    try {
      ({ kind } = await NativeBridge.takeLaunchAction());
    } catch {
      return;
    }
    await this.accept(kind);
  }

  /** A request from the widget: kept only if it is one of the known three, then run when possible. */
  async accept(kind: unknown): Promise<void> {
    const parsed = parseLaunchKind(kind);
    if (parsed) this.pending = parsed;
    await this.tryRun();
  }

  /** Runs the waiting request if the person can see the app; called again after an unlock. */
  async tryRun(): Promise<void> {
    if (!this.pending) return;
    // while the app lock is up (or the session is not available) wait: it runs after the unlock
    if (this.locked || this.token.isBiometricUnlockRequired() || !this.token.getUserId()) return;
    const start = this.pending;
    this.pending = null;
    await this.quickAdd.requestAdd(start);
  }

  /** The app's lock screen went up or came down; a request that was waiting runs when it comes down. */
  setLocked(locked: boolean): void {
    this.locked = locked;
    if (!locked) void this.tryRun();
  }

  /** Forgets a waiting request (sign-out): it must not open for the next person. */
  clear(): void {
    this.pending = null;
  }
}
