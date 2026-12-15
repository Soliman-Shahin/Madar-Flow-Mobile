import { InjectionToken } from '@angular/core';
import { registerPlugin } from '@capacitor/core';

/** A bank message the "Add a bank message" action left while the app was closed (see ios/App/App/PendingCaptureStore.swift). */
export interface StoredCapture {
  text?: string;
  sender?: string;
  at?: string;
}

export interface MadarCapturePlugin {
  /** Everything waiting; the phone forgets it once returned. */
  drain(): Promise<{ items?: StoredCapture[] }>;
}

/** The plugin written inside the iOS app (MadarCapturePlugin.swift). It exists on iOS only. */
export const MADAR_CAPTURE = new InjectionToken<MadarCapturePlugin>('MadarCapture', {
  providedIn: 'root',
  factory: () => registerPlugin<MadarCapturePlugin>('MadarCapture'),
});
