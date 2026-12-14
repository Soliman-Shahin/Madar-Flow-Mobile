import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, map } from 'rxjs';
import { MoneyService } from 'src/app/core/money/money.service';
import { TokenService } from 'src/app/modules/auth/services';
import { LinkOldSheetComponent } from 'src/app/modules/money/components/link-old-sheet.component';
import { ledgerDetailSheet } from 'src/app/shared/ui/sheet/sheet-options';

/**
 * One quiet line when some records belong to no account (made before accounts existed): they are
 * not in any balance. It opens a sheet that says what linking does, then links them. Hidden for
 * good once the person says "later".
 */
@Component({
  selector: 'app-unlinked-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule, AsyncPipe],
  styleUrls: ['./unlinked-bar.component.scss'],
  template: `
    @if (view$ | async; as v) {
      @if (v.show) {
        <button type="button" class="ub" (click)="open(v.count, v.net)">
          <ion-icon name="link-outline" aria-hidden="true"></ion-icon>
          <span class="ub__text">{{ 'ACCOUNTS.OLD_TITLE' | translate: { n: v.count } }}</span>
          <span class="ub__action">{{ 'ACCOUNTS.OLD_ACTION' | translate }}</span>
        </button>
      }
    }
  `,
})
export class UnlinkedBarComponent {
  private readonly money = inject(MoneyService);
  private readonly token = inject(TokenService);
  private readonly modal = inject(ModalController);
  private readonly hidden$ = new BehaviorSubject<boolean>(this.isHidden());

  readonly view$ = this.money.picture$.pipe(
    map((p) => ({ count: p?.unlinked.count ?? 0, net: p?.unlinked.net ?? 0, show: !!p && p.accounts.length > 0 && p.unlinked.count > 0 && !this.hidden$.value }))
  );

  private key(): string {
    return `madarflow.old-link-hidden.v1.${String(this.token.getUserId() ?? '')}`;
  }

  private isHidden(): boolean {
    try {
      return localStorage.getItem(this.key()) === '1';
    } catch {
      return false;
    }
  }

  async open(count: number, net: number): Promise<void> {
    const accounts = (this.money.picture?.accounts ?? []).map((l) => l.account);
    const sheet = await this.modal.create({
      component: LinkOldSheetComponent,
      componentProps: { accounts, count, net, defaultId: this.money.defaultAccountId() },
      backdropDismiss: true,
      ...ledgerDetailSheet(),
    });
    await sheet.present();
    const { data, role } = await sheet.onDidDismiss<{ accountId: string } | null>();
    if (role === 'link' && data) {
      await this.money.linkUnlinked(data.accountId);
    } else if (role === 'later') {
      try {
        localStorage.setItem(this.key(), '1');
      } catch {
        /* storage unavailable: the bar just comes back */
      }
      this.hidden$.next(true);
      await this.money.refresh();
    }
  }
}
