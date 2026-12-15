import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';

/**
 * The disclosure shown before the person is sent to turn on Notification
 * access. It says what is read, from which apps, what is kept, and how to stop.
 * Only the explicit button counts as agreement; closing the sheet does not.
 */
@Component({
  selector: 'app-capture-consent',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'CAPTURE.CONSENT_TITLE' | translate }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <p>{{ 'CAPTURE.CONSENT_WHAT' | translate }}</p>
      <p>{{ 'CAPTURE.CONSENT_KEEP' | translate }}</p>
      <p>{{ 'CAPTURE.CONSENT_STOP' | translate }}</p>
      <ion-button expand="block" (click)="agree()">{{ 'CAPTURE.CONSENT_AGREE' | translate }}</ion-button>
      <ion-button expand="block" fill="clear" color="medium" (click)="decline()">{{ 'CAPTURE.CONSENT_DECLINE' | translate }}</ion-button>
    </ion-content>
  `,
})
export class CaptureConsentComponent {
  // not named `modal`: Ionic puts the sheet element on a property of that name
  private readonly modalCtrl = inject(ModalController);
  agree(): void {
    void this.modalCtrl.dismiss(null, 'confirm');
  }
  decline(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
