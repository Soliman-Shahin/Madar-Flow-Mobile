import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { AlertController, IonicModule } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { BudgetService } from 'src/app/core/budgets/budget.service';
import { BudgetLevel, budgetLevel, monthSpentByCategory } from 'src/app/core/budgets/budget-status';
import { DatabaseService } from 'src/app/core/services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';

interface Row {
  id: string;
  title: string;
  spent: number;
  limit: number | null;
  ratio: number;
  level: BudgetLevel;
}

/** A monthly limit per spending category, and how much of it is used. */
@Component({
  selector: 'app-budgets-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonicModule, TranslateModule],
  styleUrls: ['../accounts/accounts.shared.scss'],
  template: `
    <ion-header mode="ios" class="mf-page-header" translucent="false">
      <ion-toolbar class="title-toolbar">
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/categories" [text]="''"></ion-back-button>
        </ion-buttons>
        <ion-title>
          <div class="header-title-container">
            <span class="main-title">{{ 'BUDGET.TITLE' | translate }}</span>
            <span class="sub-title">{{ 'BUDGET.SUB' | translate }}</span>
          </div>
        </ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content [fullscreen]="true" class="ac">
      <div class="ac__body">
        @if (loaded && !rows.length) {
          <section class="mf-empty mf-empty--page">
            <ion-icon class="mf-empty__icon" name="pie-chart-outline" aria-hidden="true"></ion-icon>
            <h2 class="mf-empty__title">{{ 'BUDGET.EMPTY_TITLE' | translate }}</h2>
            <p class="mf-empty__hint">{{ 'BUDGET.EMPTY' | translate }}</p>
          </section>
        } @else {
          <p class="ac__note">{{ 'BUDGET.HINT' | translate }}</p>
          <ul class="ac__list">
            @for (r of rows; track r.id) {
              <li>
                <button type="button" class="ac__row" (click)="edit(r)" [attr.aria-label]="r.title">
                  <span class="ac__text">
                    <span class="ac__name">{{ r.title }}</span>
                    <span class="ac__sub">
                      @if (r.limit) {
                        {{ 'BUDGET.USED' | translate: { spent: num(r.spent), limit: num(r.limit), currency: currency } }}
                      } @else {
                        {{ 'BUDGET.NO_LIMIT' | translate: { spent: num(r.spent), currency: currency } }}
                      }
                    </span>
                    @if (r.limit) {
                      <span class="bd__bar" role="progressbar" [attr.aria-valuenow]="pct(r)" aria-valuemin="0" aria-valuemax="100">
                        <span class="bd__fill" [attr.data-level]="r.level" [style.width.%]="pct(r)"></span>
                      </span>
                    }
                  </span>
                </button>
              </li>
            }
          </ul>
        }
      </div>
    </ion-content>
  `,
})
export class BudgetsPageComponent implements OnInit, OnDestroy {
  private readonly db = inject(DatabaseService);
  private readonly token = inject(TokenService);
  private readonly budgets = inject(BudgetService);
  private readonly profile = inject(ProfileService);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private sub?: Subscription;

  rows: Row[] = [];
  loaded = false;
  currency = '';

  async ngOnInit(): Promise<void> {
    this.currency = this.profile.getProfile()?.currency ?? '';
    this.sub = this.budgets.limits$.subscribe(() => void this.refresh());
    this.budgets.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  num(n: number): string {
    return new Intl.NumberFormat(this.t.currentLang || undefined, { maximumFractionDigits: 2 }).format(n);
  }

  pct(r: Row): number {
    return Math.min(100, Math.round(r.ratio * 100));
  }

  private async refresh(): Promise<void> {
    const owner = String(this.token.getUserId() ?? '');
    const [cats, exps] = await Promise.all([
      this.db.categories.where('ownerUserId').equals(owner).toArray(),
      this.db.expenses.where('ownerUserId').equals(owner).toArray(),
    ]);
    const spent = monthSpentByCategory(exps as any[], cats as any[]);
    const limits = this.budgets.limits;
    const seen = new Set<string>();
    this.rows = (cats as any[])
      .filter((c) => !c._isDeleted && c.type !== 'income' && c._id && !seen.has(String(c._id)) && seen.add(String(c._id)))
      .map((c): Row => {
        const id = String(c._id);
        const limit = limits[id] ?? null;
        const s = spent[id] ?? 0;
        return { id, title: String(c.title ?? ''), spent: s, limit, ratio: limit ? s / limit : 0, level: limit ? budgetLevel(s, limit) : 'ok' };
      })
      .sort((a, b) => Number(!!b.limit) - Number(!!a.limit) || b.spent - a.spent);
    this.loaded = true;
    this.cdr.markForCheck();
  }

  async edit(r: Row): Promise<void> {
    const alert = await this.alerts.create({
      header: r.title,
      message: this.t.instant('BUDGET.SET_HINT'),
      inputs: [{ name: 'amount', type: 'number', min: 0, value: r.limit ?? undefined, placeholder: this.currency }],
      buttons: [
        { text: this.t.instant('COMMON.CANCEL'), role: 'cancel' },
        ...(r.limit ? [{ text: this.t.instant('BUDGET.REMOVE'), handler: () => { this.budgets.set(r.id, null); } }] : []),
        { text: this.t.instant('COMMON.OK'), handler: (v: { amount?: string }) => { this.budgets.set(r.id, Number(v?.amount) || null); } },
      ],
    });
    await alert.present();
  }
}
