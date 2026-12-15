import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { VoiceEntryService, VoiceError, VoiceFailure } from 'src/app/core/voice/voice-entry.service';

type State = 'consent' | 'listening' | 'failed';

/**
 * One question to the microphone, in the app's bottom sheet: it asks once before the first use,
 * listens, and hands back what the speech service heard (or says why it could not).
 */
@Component({
  selector: 'app-voice-sheet',
  standalone: true,
  imports: [IonicModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../prompt-sheets/prompt-sheets.scss', './voice-sheet.component.scss'],
  template: `
    <div class="mf-sheet__grabber" aria-hidden="true"></div>
    <div class="mf-prompt" role="dialog" aria-labelledby="vs-title">
      @switch (state) {
        @case ('consent') {
          <div class="mf-prompt__icon"><ion-icon name="mic-outline" aria-hidden="true"></ion-icon></div>
          <h2 id="vs-title" class="mf-prompt__title">{{ 'VOICE.CONSENT_TITLE' | translate }}</h2>
          <p class="mf-prompt__lead">{{ consentBodyKey | translate }}</p>
          <div class="mf-prompt__actions">
            <button type="button" class="mf-prompt__primary" (click)="agree()">{{ 'VOICE.CONSENT_AGREE' | translate }}</button>
            <button type="button" class="mf-prompt__secondary" (click)="cancel()">{{ 'COMMON.CANCEL' | translate }}</button>
          </div>
        }
        @case ('listening') {
          <div class="mf-prompt__icon vs__live" aria-hidden="true"><ion-icon name="mic" aria-hidden="true"></ion-icon></div>
          <h2 id="vs-title" class="mf-prompt__title" role="status">{{ 'VOICE.LISTENING' | translate }}</h2>
          <p class="mf-prompt__lead">{{ 'VOICE.EXAMPLE' | translate }}</p>
          <div class="mf-prompt__actions">
            <button type="button" class="mf-prompt__secondary" (click)="cancel()">{{ 'COMMON.CANCEL' | translate }}</button>
          </div>
        }
        @case ('failed') {
          <div class="mf-prompt__icon"><ion-icon name="mic-off-outline" aria-hidden="true"></ion-icon></div>
          <h2 id="vs-title" class="mf-prompt__title" role="alert">{{ messageKey | translate }}</h2>
          <div class="mf-prompt__actions">
            @if (canRetry) {
              <button type="button" class="mf-prompt__primary" (click)="retry()">{{ 'VOICE.TRY_AGAIN' | translate }}</button>
            }
            <button type="button" class="mf-prompt__secondary" (click)="cancel()">{{ 'COMMON.CLOSE' | translate }}</button>
          </div>
        }
      }
    </div>
  `,
})
export class VoiceSheetComponent implements OnInit, OnDestroy {
  // not named `modal`: Ionic puts the sheet element on a property of that name
  private readonly modalCtrl = inject(ModalController);
  private readonly voice = inject(VoiceEntryService);
  readonly consentBodyKey = this.voice.consentBodyKey();
  private readonly cdr = inject(ChangeDetectorRef);

  state: State = 'consent';
  messageKey = '';
  canRetry = false;
  private done = false;

  ngOnInit(): void {
    if (this.voice.hasConsent()) void this.listen();
  }

  ngOnDestroy(): void {
    // closed while the microphone is open: let go of it
    if (!this.done) void this.voice.stop();
  }

  agree(): void {
    this.voice.giveConsent();
    void this.listen();
  }

  retry(): void {
    void this.listen();
  }

  private async listen(): Promise<void> {
    this.state = 'listening';
    this.cdr.markForCheck();
    try {
      await this.voice.prepare();
      const matches = await this.voice.listen();
      if (this.done) return;
      this.done = true;
      void this.modalCtrl.dismiss({ matches }, 'heard');
    } catch (e) {
      if (this.done) return;
      this.fail(e instanceof VoiceError ? e.reason : 'failed');
    }
  }

  private fail(reason: VoiceFailure): void {
    this.state = 'failed';
    this.canRetry = reason === 'nomatch' || reason === 'failed';
    this.messageKey = { denied: 'VOICE.DENIED', unavailable: 'VOICE.UNAVAILABLE', nomatch: 'VOICE.NO_MATCH', failed: 'VOICE.FAILED' }[reason];
    this.cdr.markForCheck();
  }

  cancel(): void {
    this.done = true;
    void this.voice.stop();
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
