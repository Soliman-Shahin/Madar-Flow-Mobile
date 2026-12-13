import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { CaptureNativeService, SeenApp } from 'src/app/core/capture/capture-native.service';

/** The person picks which apps' notifications are read. Everything else is ignored unread. */
@Component({
  selector: 'app-capture-apps-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule],
  template: `
    <ion-content class="ion-padding">
      <p class="ion-text-wrap" role="note">{{ 'CAPTURE.APPS_INTRO' | translate }}</p>
      <ion-list lines="full">
        @for (a of apps; track a.package) {
          <ion-item>
            <ion-toggle [checked]="chosen.has(a.package)" (ionChange)="toggle(a, $event.detail.checked)" justify="space-between">
              <ion-label class="ion-text-wrap">
                <h2>{{ a.label }}</h2>
                <p dir="ltr" class="ion-text-start">{{ a.package }}</p>
              </ion-label>
            </ion-toggle>
          </ion-item>
        } @empty {
          <p class="ion-text-center ion-padding ion-text-wrap">{{ 'CAPTURE.APPS_EMPTY' | translate }}</p>
        }
      </ion-list>
      <ion-button expand="block" fill="outline" (click)="refresh()">{{ 'CAPTURE.APPS_REFRESH' | translate }}</ion-button>
    </ion-content>
  `,
})
export class CaptureAppsPageComponent implements OnInit {
  private readonly native = inject(CaptureNativeService);
  private readonly cdr = inject(ChangeDetectorRef);
  apps: SeenApp[] = [];
  chosen = new Set<string>();

  async ngOnInit(): Promise<void> {
    this.chosen = new Set(this.native.allowedApps());
    await this.refresh();
  }

  async refresh(): Promise<void> {
    try {
      this.apps = await this.native.seenApps();
    } catch {
      this.apps = [];
    }
    this.cdr.markForCheck();
  }

  async toggle(a: SeenApp, on: boolean): Promise<void> {
    if (on) this.chosen.add(a.package);
    else this.chosen.delete(a.package);
    await this.native.setAllowedApps([...this.chosen]);
  }
}
