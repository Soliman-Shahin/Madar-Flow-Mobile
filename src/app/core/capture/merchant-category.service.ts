import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../services/database.service';
import { TokenService } from 'src/app/modules/auth/services';
import { merchantKey } from './merchant-key';
import { afterConfirm, isTrusted } from './merchant-trust';

export interface MerchantCategory {
  id: string;
  ownerUserId: string;
  merchant: string;
  category: string;
  /** Times in a row the person confirmed it with this category. */
  confirms?: number;
  /** Largest amount confirmed. */
  maxAmount?: number;
  updatedAt: string;
}

/**
 * Remembers which category the person chose for a merchant, so the next
 * payment from it arrives with that category suggested. Kept on this phone,
 * per person; the person still confirms every payment.
 */
@Injectable({ providedIn: 'root' })
export class MerchantCategoryService {
  private readonly db = inject(DatabaseService);
  private readonly token = inject(TokenService);

  private owner(): string | null {
    const id = this.token.getUserId();
    return id ? String(id) : null;
  }

  /** The category last chosen for this merchant, if it still exists. */
  async suggest(title: string | undefined | null): Promise<string | null> {
    const owner = this.owner();
    const key = merchantKey(title);
    if (!owner || !key) return null;
    const rule = await this.db.merchantCategories.get(`${owner}:${key}`);
    if (!rule) return null;
    const category = await this.db.categories.get(rule.category);
    if (!category || category._isDeleted || (category.ownerUserId && category.ownerUserId !== owner)) {
      await this.db.merchantCategories.delete(rule.id);
      return null;
    }
    return rule.category;
  }

  async learn(title: string | undefined | null, categoryId: string | undefined | null, amount?: number): Promise<void> {
    const owner = this.owner();
    const key = merchantKey(title);
    if (!owner || !key || !categoryId) return;
    const id = `${owner}:${key}`;
    const prev = await this.db.merchantCategories.get(id);
    await this.db.merchantCategories.put({
      id,
      ownerUserId: owner,
      merchant: key,
      ...afterConfirm(prev, categoryId, amount),
      updatedAt: new Date().toISOString(),
    });
  }

  /**
   * The category to record a payment under without asking, when this merchant has been
   * confirmed often enough and the amount is in line with what was confirmed before.
   */
  async trustedCategory(title: string | undefined | null, amount: number): Promise<string | null> {
    const key = merchantKey(title);
    const owner = this.owner();
    if (!owner || !key) return null;
    const rule = await this.db.merchantCategories.get(`${owner}:${key}`);
    if (!isTrusted(rule, amount)) return null;
    // the same checks as a suggestion: the category must still exist
    return this.suggest(title);
  }

  /** An automatic record was wrong: ask again next time. */
  async distrust(title: string | undefined | null): Promise<void> {
    const owner = this.owner();
    const key = merchantKey(title);
    if (!owner || !key) return;
    const id = `${owner}:${key}`;
    const prev = await this.db.merchantCategories.get(id);
    if (prev) await this.db.merchantCategories.put({ ...prev, confirms: 0, updatedAt: new Date().toISOString() });
  }

  async clearOwner(ownerUserId: string): Promise<void> {
    await this.db.merchantCategories.where('ownerUserId').equals(ownerUserId).delete();
  }
}
