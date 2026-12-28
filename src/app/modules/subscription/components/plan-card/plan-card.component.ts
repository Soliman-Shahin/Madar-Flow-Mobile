import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
  Plan,
  PlanSlug,
  Permission,
} from '../../../../shared/models/plan.model';
import { OrbitLinesComponent } from '../../../../shared/ui/orbit-lines/orbit-lines.component';
import { StorePackage } from '../../../../core/services/store-purchases.gateway';

@Component({
  selector: 'app-plan-card',
  templateUrl: './plan-card.component.html',
  styleUrls: ['./plan-card.component.scss'],
  standalone: true,
  imports: [CommonModule, IonicModule, TranslateModule, OrbitLinesComponent],
})
export class PlanCardComponent {
  @Input() plan!: Plan;
  @Input() isCurrentPlan = false;
  @Input() isPopular = false;
  /** A plan below the current one: offering it as an "upgrade" would be wrong. */
  @Input() isLowerPlan = false;
  /** True when this device buys through the store (Google Play). */
  @Input() storeMode = false;
  /** Store offers that grant this plan, with the store's own prices. */
  @Input() storePackages: StorePackage[] = [];
  @Output() upgrade = new EventEmitter<Plan>();
  @Output() purchase = new EventEmitter<StorePackage>();

  /** When the current plan ends, if it does. */
  @Input() expiresAt: Date | string | null = null;

  private readonly t = inject(TranslateService);

  get expiryText(): string {
    const d = new Date(this.expiresAt ?? '');
    return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat(this.t.currentLang || undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  }

  /** The server writes descriptions in English only, so Arabic has its own for the plans we ship. */
  // shortcut: an Admin edit does not reach Arabic; add an Arabic field to the plan if they start changing
  get description(): string {
    if (!this.t.currentLang?.startsWith('ar')) return this.plan.description;
    const key = `SUBSCRIPTION.PLAN_ABOUT.${this.plan.slug}`;
    const text = this.t.instant(key);
    return text === key ? this.plan.description : text;
  }

  onPurchase(pkg: StorePackage) {
    this.purchase.emit(pkg);
  }

  get isPaidPlan(): boolean {
    return this.plan.slug !== PlanSlug.FREE;
  }

  onUpgrade() {
    this.upgrade.emit(this.plan);
  }

  getFeatureTranslationKey(permission: Permission): string {
    // Convert permission to translation key
    // e.g., "category:create" -> "PLAN_FEATURES.CATEGORY_CREATE"
    const key = permission.replace(':', '_').toUpperCase();
    return `PLAN_FEATURES.${key}`;
  }

  getPlanColor(): string {
    const colors: Record<PlanSlug, string> = {
      [PlanSlug.FREE]: 'medium',
      [PlanSlug.BASIC]: 'primary',
      [PlanSlug.PRO]: 'secondary',
      [PlanSlug.ENTERPRISE]: 'tertiary',
    };
    return colors[this.plan.slug] || 'medium';
  }

  formatLimit(limit: number | null): string {
    return limit === null ? '∞' : limit.toString();
  }
}
