import { InjectionToken } from '@angular/core';
import { registerPlugin } from '@capacitor/core';

/** A bank message the "Add a bank message" action left while the app was closed (see ios/App/App/PendingCaptureStore.swift). */
export interface StoredCapture {
  text?: string;
  sender?: string;
  at?: string;
}

export interface MadarCapturePlugin {
  /** Who is signed in: a message the action keeps is kept for this person, and nobody else can receive it. */
  setOwner(options: { userId: string }): Promise<void>;
  /** What waits for this person; the phone forgets everything once it answers (what was left for anyone else is thrown away). */
  drain(options: { userId: string }): Promise<{ items?: StoredCapture[] }>;
}

/** The plugin written inside the iOS app (MadarCapturePlugin.swift). It exists on iOS only. */
export const MADAR_CAPTURE = new InjectionToken<MadarCapturePlugin>('MadarCapture', {
  providedIn: 'root',
  factory: () => registerPlugin<MadarCapturePlugin>('MadarCapture'),
});
