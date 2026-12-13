import { Injectable, inject } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { ToastController } from '@ionic/angular';
import { TranslateService } from '@ngx-translate/core';
import { CaptureIngestService } from './capture-ingest.service';
import { TokenService } from 'src/app/modules/auth/services';

interface NativeItem {
  kind: 'share' | 'notification';
  text: string;
  package?: string;
}
interface CaptureBridgePlugin {
  drain(): Promise<{ items: NativeItem[] }>;
  setConsent(o: { granted: boolean }): Promise<void>;
  setAllowedPackages(o: { packages: string[] }): Promise<void>;
  getStatus(): Promise<{ consent: boolean; accessEnabled: boolean }>;
  openAccessSettings(): Promise<void>;
  addListener(event: 'captureAvailable', cb: () => void): Promise<{ remove(): Promise<void> }>;
}
const Bridge = registerPlugin<CaptureBridgePlugin>('CaptureBridge');

/**
 * Android package ids of the bank apps whose notifications may be read.
 * Left empty on purpose: a package id has to be confirmed on a real device
 * before it is listed, and notification reading stays off until then. Sharing a
 * message to the app does not depend on this list.
 */
export const NOTIFICATION_SOURCE_APPS: string[] = [];

/** Connects what the Android side collected (shared text, consented notifications) to the review inbox. */
@Injectable({ providedIn: 'root' })
export class CaptureNativeService {
  private readonly ingest = inject(CaptureIngestService);
  private readonly toast = inject(ToastController);
  private readonly t = inject(TranslateService);
  private readonly token = inject(TokenService);
  private started = false;
  private draining = false;

  readonly supported = Capacitor.getPlatform() === 'android';
  /** Notification reading is offered only when at least one app is confirmed. */
  readonly notificationsAvailable = this.supported && NOTIFICATION_SOURCE_APPS.length > 0;

  async init(): Promise<void> {
    if (!this.supported || this.started) return;
    this.started = true;
    try {
      await Bridge.setAllowedPackages({ packages: NOTIFICATION_SOURCE_APPS });
      await Bridge.addListener('captureAvailable', () => void this.drain());
      await App.addListener('resume', () => void this.drain());
      await this.drain();
    } catch {
      /* the native side is missing (older build): sharing simply does nothing */
    }
  }

  async drain(): Promise<void> {
    if (!this.supported || this.draining || !this.token.getUserId()) return;
    this.draining = true;
    try {
      const { items } = await Bridge.drain();
      let added = 0;
      let unknown = 0;
      for (const item of items ?? []) {
        const r = await this.ingest.ingest(item.text, item.kind === 'share' ? 'share' : 'notification');
        if (r.status === 'added') added++;
        else if (r.status === 'unrecognised' && item.kind === 'share') unknown++;
      }
      if (added) await this.say('CAPTURE.TOAST_ADDED', { count: added });
      else if (unknown) await this.say('CAPTURE.TOAST_UNRECOGNISED');
    } catch {
      /* nothing to collect */
    } finally {
      this.draining = false;
    }
  }

  getStatus() {
    return Bridge.getStatus();
  }

  /** Called only after the person agreed in the disclosure screen. */
  async enableNotifications(): Promise<void> {
    await Bridge.setConsent({ granted: true });
    await Bridge.openAccessSettings();
  }

  async disableNotifications(): Promise<void> {
    await Bridge.setConsent({ granted: false });
  }

  private async say(key: string, params?: object): Promise<void> {
    const t = await this.toast.create({ message: this.t.instant(key, params), duration: 3500, position: 'bottom' });
    await t.present();
  }
}
