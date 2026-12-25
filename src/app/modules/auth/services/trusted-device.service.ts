import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { NativeBiometric } from '@capgo/capacitor-native-biometric';

const SERVER = 'com.orbitmadar.madarflow.auth.trusted.v1';

/**
 * The token that lets this phone skip the two-factor code for 30 days, kept in
 * the protected native store. A browser never gets one.
 */
@Injectable({ providedIn: 'root' })
export class TrustedDeviceService {
  isSupported(): boolean {
    return Capacitor.isNativePlatform();
  }

  /** The token for this account, or for whoever signs in with Google. */
  async read(email?: string): Promise<string | undefined> {
    if (!this.isSupported()) return undefined;
    try {
      if (!(await NativeBiometric.isCredentialsSaved({ server: SERVER })).isSaved)
        return undefined;
      const saved = await NativeBiometric.getCredentials({ server: SERVER });
      if (email && saved.username !== email.trim().toLowerCase())
        return undefined;
      return saved.password || undefined;
    } catch {
      return undefined;
    }
  }

  async save(email: string, token: string): Promise<void> {
    if (!this.isSupported()) return;
    try {
      await NativeBiometric.setCredentials({
        server: SERVER,
        username: email.trim().toLowerCase(),
        password: token,
      });
    } catch {
      /* the code is simply asked for again */
    }
  }
}
