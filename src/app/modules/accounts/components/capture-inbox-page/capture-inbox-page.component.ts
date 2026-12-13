import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { CaptureItem } from 'src/app/core/capture/capture.types';
import { ExpenseFormComponent } from 'src/app/home/components/expense-form/expense-form.component';
import { ledgerFormSheet } from 'src/app/shared/ui/sheet/sheet-options';

/** Detected payments waiting for the person: accept (opens the form to pick a category) or dismiss. */
@Component({
  selector: 'app-capture-inbox-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule],
  template: `
    <ion-content class="ion-padding">
      @for (c of items; track c.id) {
        <ion-item>
          <ion-label>
            <h2>{{ c.title || ('CAPTURE.UNTITLED' | translate) }}</h2>
            <p dir="ltr">{{ c.type === 'income' ? '+' : '-' }}{{ c.amount }} {{ c.currency }} · {{ c.occurredAt.slice(0, 16).replace('T', ' ') }}</p>
          </ion-label>
          <ion-button slot="end" fill="clear" (click)="accept(c)">{{ 'CAPTURE.ACCEPT' | translate }}</ion-button>
          <ion-button slot="end" fill="clear" color="medium" (click)="dismiss(c)">{{ 'CAPTURE.DISMISS' | translate }}</ion-button>
        </ion-item>
      } @empty {
        <p class="ion-text-center">{{ 'CAPTURE.EMPTY' | translate }}</p>
      }
    </ion-content>
  `,
})
export class CaptureInboxPageComponent implements OnInit, OnDestroy {
  private readonly inbox = inject(CaptureInboxService);
  private readonly modal = inject(ModalController);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;
  items: CaptureItem[] = [];

  async ngOnInit(): Promise<void> {
    this.sub = this.inbox.pending$.subscribe((list) => {
      this.items = list;
      this.cdr.markForCheck();
    });
    await this.inbox.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  dismiss(c: CaptureItem): Promise<void> {
    return this.inbox.resolve(c.id, 'dismissed');
  }

  async accept(c: CaptureItem): Promise<void> {
    const modal = await this.modal.create({
      component: ExpenseFormComponent,
      ...ledgerFormSheet(),
      componentProps: {
        prefill: {
          amount: c.amount,
          description: c.title,
          date: c.occurredAt,
          accountId: c.accountId ?? null,
          type: c.type,
          source: c.origin === 'share' || c.origin === 'shortcut' ? 'manual' : c.origin,
          captureRef: c.fingerprint,
        },
        onClose: () => modal.dismiss(),
      },
    });
    await modal.present();
    const result = await modal.onDidDismiss();
    if (result.role === 'confirm') await this.inbox.resolve(c.id, 'accepted');
  }
}
