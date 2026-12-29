import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CAPTURE_URL_PREFIX } from 'src/app/core/capture/capture-url';
import { ToastService } from 'src/app/shared/services/toast.service';

/**
 * How to send a bank message to the app from the iPhone's Shortcuts app. iOS gives no access to
 * notifications or text messages, so a Shortcut of the person's own hands the message over.
 */
import { OrbitLinesComponent } from 'src/app/shared/ui/orbit-lines/orbit-lines.component';

@Component({
  selector: 'app-shortcuts-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    OrbitLinesComponent,IonicModule, TranslateModule, RouterLink],
  templateUrl: './shortcuts.page.html',
  styleUrls: ['./shortcuts.page.scss'],
})
export class ShortcutsPage {
  private readonly toast = inject(ToastService);
  private readonly t = inject(TranslateService);
  readonly link = CAPTURE_URL_PREFIX;

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.link);
      await this.toast.presentInfoToast('bottom', this.t.instant('SHORTCUTS.COPIED'));
    } catch {
      await this.toast.presentErrorToast('bottom', this.t.instant('SHORTCUTS.COPY_FAILED'));
    }
  }
}
