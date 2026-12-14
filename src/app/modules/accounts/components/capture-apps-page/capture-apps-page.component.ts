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
  templateUrl: './capture-apps-page.component.html',
  styleUrls: ['./capture-apps-page.component.scss'],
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
