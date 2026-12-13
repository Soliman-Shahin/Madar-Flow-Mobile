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
  styleUrls: ['../../accounts.shared.scss'],
  template: `
    <ion-header mode="ios" class="mf-page-header" translucent="false">
      <ion-toolbar class="title-toolbar">
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/accounts/inbox" [text]="''"></ion-back-button>
        </ion-buttons>
        <ion-title>
          <div class="header-title-container">
            <span class="main-title">{{ 'CAPTURE.APPS_TITLE' | translate }}</span>
          </div>
        </ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="refresh()" [attr.aria-label]="'CAPTURE.APPS_REFRESH' | translate">
            <ion-icon slot="icon-only" name="refresh-outline"></ion-icon>
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content [fullscreen]="true" class="ac">
      <div class="ac__body">
        <p class="ac__note">{{ 'CAPTURE.APPS_INTRO' | translate }}</p>
        @if (apps.length) {
          <ul class="ac__list">
            @for (a of apps; track a.package) {
              <li>
                <div class="ac__row" role="group">
                  <span class="ac__text">
                    <span class="ac__name">{{ a.label }}</span>
                    <span class="ac__sub" dir="ltr">{{ a.package }}</span>
                  </span>
                  <ion-toggle class="ac__toggle" [checked]="chosen.has(a.package)" (ionChange)="toggle(a, $event.detail.checked)" [attr.aria-label]="a.label"></ion-toggle>
                </div>
              </li>
            }
          </ul>
        } @else {
          <section class="mf-empty">
            <ion-icon class="mf-empty__icon" name="apps-outline" aria-hidden="true"></ion-icon>
            <h2 class="mf-empty__title">{{ 'CAPTURE.APPS_EMPTY_TITLE' | translate }}</h2>
            <p class="mf-empty__hint">{{ 'CAPTURE.APPS_EMPTY' | translate }}</p>
          </section>
        }
      </div>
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
