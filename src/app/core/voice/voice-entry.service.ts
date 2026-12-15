import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { TranslateService } from '@ngx-translate/core';
import { TokenService } from 'src/app/modules/auth/services';

export type VoiceFailure = 'denied' | 'unavailable' | 'nomatch' | 'failed';

export class VoiceError extends Error {
  constructor(readonly reason: VoiceFailure) {
    super(reason);
  }
}

/** What the speech service says when it fails, in the few kinds the person can act on. */
/** Whose speech service turns the voice into words on this platform: it is who the audio may be sent to. */
export function speechProviderOf(platform: string): 'google' | 'apple' {
  return platform === 'ios' ? 'apple' : 'google';
}

export function voiceFailureOf(error: unknown): VoiceFailure {
  const text = String((error as { message?: string })?.message ?? error ?? '');
  if (/permission|denied/i.test(text)) return 'denied';
  if (/not available|unavailable/i.test(text)) return 'unavailable';
  if (/no match|no speech|understand|timeout|empty/i.test(text)) return 'nomatch';
  return 'failed';
}

/**
 * Listens for one spoken sentence with the phone's own speech service (the one the keyboard's
 * microphone uses). Nothing is recorded or kept by the app: it only gets the words back.
 * The first use asks the person first, because that service may send the audio to its provider.
 */
@Injectable({ providedIn: 'root' })
export class VoiceEntryService {
  private readonly translate = inject(TranslateService);
  private readonly token = inject(TokenService);

  get supported(): boolean {
    const platform = Capacitor.getPlatform();
    return platform === 'android' || platform === 'ios';
  }

  /** The consent text names the provider that really receives the audio. */
  consentBodyKey(): string {
    return speechProviderOf(Capacitor.getPlatform()) === 'apple' ? 'VOICE.CONSENT_BODY_IOS' : 'VOICE.CONSENT_BODY';
  }

  /** Egyptian Arabic for the Arabic app, US English otherwise. */
  languageTag(): string {
    return (this.translate.currentLang || 'en').startsWith('ar') ? 'ar-EG' : 'en-US';
  }

  private consentKey(): string {
    return `madarflow.voice-consent.v1.${String(this.token.getUserId() ?? '')}`;
  }

  hasConsent(): boolean {
    try {
      return localStorage.getItem(this.consentKey()) === '1';
    } catch {
      return false;
    }
  }

  giveConsent(): void {
    try {
      localStorage.setItem(this.consentKey(), '1');
    } catch {
      /* it will ask again */
    }
  }

  /** Throws a VoiceError when the phone cannot listen: no speech service, or the microphone is refused. */
  async prepare(): Promise<void> {
    try {
      const { available } = await SpeechRecognition.available();
      if (!available) throw new VoiceError('unavailable');
      let status = await SpeechRecognition.checkPermissions();
      if (status.speechRecognition !== 'granted') status = await SpeechRecognition.requestPermissions();
      if (status.speechRecognition !== 'granted') throw new VoiceError('denied');
    } catch (e) {
      throw e instanceof VoiceError ? e : new VoiceError(voiceFailureOf(e));
    }
  }

  /** Listens until the person stops speaking; the guesses of the speech service, best first. */
  async listen(): Promise<string[]> {
    try {
      const { matches } = await SpeechRecognition.start({ language: this.languageTag(), maxResults: 5, partialResults: false, popup: false });
      return (matches ?? []).filter((m) => typeof m === 'string' && m.trim());
    } catch (e) {
      throw new VoiceError(voiceFailureOf(e));
    }
  }

  async stop(): Promise<void> {
    try {
      await SpeechRecognition.stop();
    } catch {
      /* it was not listening */
    }
  }
}
