import { Capacitor } from '@capacitor/core';
import { environment } from 'src/environments/environment';

/**
 * The Google client this platform signs in with, or null when it has none. iOS needs a client of its own,
 * with its reversed form as a URL scheme in Info.plist: given the web one, Google's SDK crashes the app.
 */
export function googleClientId(
  google: { webClientId: string; iosClientId: string } = environment.google
): string | null {
  return (
    (Capacitor.getPlatform() === 'ios'
      ? google.iosClientId
      : google.webClientId) || null
  );
}
