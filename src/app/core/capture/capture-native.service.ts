import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { ToastController } from '@ionic/angular';
import { TranslateService } from '@ngx-translate/core';
import { CaptureIngestService } from './capture-ingest.service';
import { isSmsApp } from './sms-notification';
import { TokenService } from 'src/app/modules/auth/services';

interface NativeItem {
  kind: 'share' | 'notification';
  text: string;
  package?: string;
  label?: string;
  /** When it reached the phone. */
  at?: number;
}
interface CaptureBridgePlugin {
  drain(): Promise<{ items: NativeItem[] }>;
  setConsent(o: { granted: boolean }): Promise<void>;
  setAllowedPackages(o: { packages: string[] }): Promise<void>;
  clearAll(): Promise<void>;
  getSeenApps(): Promise<{ apps: SeenApp[] }>;
  getStatus(): Promise<{ consent: boolean; accessEnabled: boolean }>;
  openAccessSettings(): Promise<void>;
  addListener(event: 'captureAvailable' | 'launchAction', cb: () => void): Promise<{ remove(): Promise<void> }>;
  /** What a tap on the home-screen widget asked for, once. */
  takeLaunchAction(): Promise<{ kind?: string }>;
  /** Asks the launcher to offer pinning the quick-add widget. */
  requestPinWidget(): Promise<{ requested: boolean }>;
}
const Bridge = registerPlugin<CaptureBridgePlugin>('CaptureBridge');
/** The one native bridge: the widget and the capture service share it (a plugin is registered once). */
export const NativeBridge = Bridge;

const APPS_KEY = 'madarflow_capture_apps';
const OWNER_KEY = 'madarflow_capture_owner';

export interface SeenApp {
  package: string;
  label: string;
  at: number;
}

/** Where the person is in turning on notification reading. */
export type NotificationSetupState = 'unsupported' | 'off' | 'needsAccess' | 'needsApps' | 'ready';

/** Connects what the Android side collected (shared text, consented notifications) to the review inbox. */
@Injectable({ providedIn: 'root' })
export class CaptureNativeService {
  private readonly ingest = inject(CaptureIngestService);
  private readonly toast = inject(ToastController);
  private readonly t = inject(TranslateService);
  private readonly token = inject(TokenService);
  private readonly statusSubject = new BehaviorSubject<{ state: NotificationSetupState; apps: number }>({ state: this.supportedNow() ? 'off' : 'unsupported', apps: 0 });
  readonly setup$ = this.statusSubject.asObservable();
  private readonly bridge = Bridge;
  private started = false;
  private draining = false;

  readonly supported = this.supportedNow();

  private supportedNow(): boolean {
    return Capacitor.getPlatform() === 'android';
  }
  readonly notificationsAvailable = this.supported;

  async init(): Promise<void> {
    if (!this.supported || this.started) return;
    this.started = true;
    try {
      await Bridge.setAllowedPackages({ packages: this.allowedApps() });
      await Bridge.addListener('captureAvailable', () => void this.drain());
      await App.addListener('resume', () => {
        void this.drain();
        void this.refreshSetup();
      });
      await this.drain();
    } catch {
      /* the native side is missing (older build): sharing simply does nothing */
    }
  }

  async drain(): Promise<void> {
    const owner = String(this.token.getUserId() ?? '');
    if (!this.supported || this.draining || !owner) return;
    this.draining = true;
    try {
      const { items } = await this.bridge.drain();
      // what waited while someone else was the last one signed in is thrown away, never handed to this person
      const last = localStorage.getItem(OWNER_KEY);
      localStorage.setItem(OWNER_KEY, owner);
      if (last && last !== owner) return;
      let added = 0;
      let auto = 0;
      let unknown = 0;
      for (const item of items ?? []) {
        if (item.kind === 'notification' && isSmsApp(item.package)) continue; // left waiting by an older version
        // the phone has already forgotten these: one that fails must not take the rest with it
        const r = await this.ingest
          .ingest(item.text, item.kind === 'share' ? 'share' : 'notification', item.kind === 'notification' ? item.package : undefined, item.label, item.at)
          .catch(() => null);
        if (!r) continue;
        if (r.status === 'added') added++;
        else if (r.status === 'auto') auto++;
        else if (r.status === 'unrecognised' && item.kind === 'share') unknown++;
      }
      if (auto) await this.say('CAPTURE.TOAST_AUTO', { count: auto });
      if (added) await this.say('CAPTURE.TOAST_ADDED', { count: added });
      else if (unknown) await this.say('CAPTURE.TOAST_UNRECOGNISED');
    } catch {
      /* nothing to collect */
    } finally {
      this.draining = false;
    }
  }

  /** The apps the person chose; only these have their notifications read. */
  allowedApps(): string[] {
    try {
      const v = JSON.parse(localStorage.getItem(APPS_KEY) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && !isSmsApp(x)).slice(0, 50) : [];
    } catch {
      return [];
    }
  }

  async setAllowedApps(list: string[]): Promise<void> {
    const clean = [...new Set(list)].slice(0, 50);
    try {
      localStorage.setItem(APPS_KEY, JSON.stringify(clean));
    } catch {
      /* storage unavailable */
    }
    await Bridge.setAllowedPackages({ packages: clean });
  }

  async seenApps(): Promise<SeenApp[]> {
    const { apps } = await Bridge.getSeenApps();
    return (apps ?? []).sort((a, b) => b.at - a.at);
  }

  /** Works out the next step for the person: agree, turn on Notification access, choose apps, or done. */
  async refreshSetup(): Promise<void> {
    if (!this.supported) return;
    try {
      const { consent, accessEnabled } = await Bridge.getStatus();
      const apps = this.allowedApps().length;
      const state: NotificationSetupState = !consent ? 'off' : !accessEnabled ? 'needsAccess' : apps === 0 ? 'needsApps' : 'ready';
      this.statusSubject.next({ state, apps });
    } catch {
      /* keep the last known state */
    }
  }

  async openAccessSettings(): Promise<void> {
    await Bridge.openAccessSettings();
  }

  getStatus() {
    return Bridge.getStatus();
  }

  /** Called only after the person agreed in the disclosure screen. */
  async enableNotifications(): Promise<void> {
    await Bridge.setConsent({ granted: true });
    await Bridge.openAccessSettings();
  }

  /** Used when an account is deleted: nothing collected for it may reach whoever signs in next. */
  async clearAll(): Promise<void> {
    try {
      localStorage.removeItem(APPS_KEY);
    } catch {
      /* storage unavailable */
    }
    if (this.supported) await Bridge.clearAll();
  }

  async disableNotifications(): Promise<void> {
    await Bridge.setConsent({ granted: false });
  }

  private async say(key: string, params?: object): Promise<void> {
    const t = await this.toast.create({ message: this.t.instant(key, params), duration: 3500, position: 'bottom' });
    await t.present();
  }
}
