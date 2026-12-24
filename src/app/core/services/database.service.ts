import { Injectable } from '@angular/core';
import Dexie, { Table } from 'dexie';
import { SyncOperation } from 'src/app/shared/models/sync.model';
import { StoredReceipt } from 'src/app/core/receipts/receipt.types';
import { VaultAsset } from 'src/app/core/vault/vault.types';
import { Account } from 'src/app/core/accounts/account.types';
import { CaptureItem } from 'src/app/core/capture/capture.types';
import { MerchantCategory } from 'src/app/core/capture/merchant-category.service';
import { Transfer } from 'src/app/core/transfers/transfer.types';
import { Budget, localBudgetId } from 'src/app/core/budgets/budget.types';

@Injectable({
  providedIn: 'root',
})
export class DatabaseService extends Dexie {
  // Define tables
  expenses!: Table<any, string>;
  categories!: Table<any, string>;
  users!: Table<any, string>;
  syncOperations!: Table<SyncOperation, string>;
  /** Receipt pictures and details, kept on this device only. */
  receipts!: Table<StoredReceipt, string>;
  /** Vault items (gold, cash, certificates...); synced to the account. */
  assets!: Table<VaultAsset, string>;
  /** Accounts (cash, bank, wallet...); synced to the account. */
  accounts!: Table<Account, string>;
  /** Detected payments waiting for review; kept on this device only. */
  captureInbox!: Table<CaptureItem, string>;
  /** Money moved between accounts; synced to the account. */
  transfers!: Table<Transfer, string>;
  budgets!: Table<Budget, string>;
  /** Category chosen per merchant, so the next payment arrives with it suggested; this device only. */
  merchantCategories!: Table<MerchantCategory, string>;

  constructor() {
    super('MadarFlowDB');

    // Define database schema
    this.version(1).stores({
      expenses: '_id, _syncStatus, _lastModified, category, user, _isDeleted',
      categories: '_id, _syncStatus, _lastModified, type, user, _isDeleted',
      users: '_id, _syncStatus, _lastModified',
      syncOperations: 'id, entityType, timestamp, status',
    });
    this.version(2).stores({
      expenses:
        '_id, ownerUserId, [_clientId+ownerUserId], [ownerUserId+_syncStatus], _syncStatus, _lastModified, category, user, _isDeleted',
      categories:
        '_id, ownerUserId, [_clientId+ownerUserId], [ownerUserId+_syncStatus], _syncStatus, _lastModified, type, user, _isDeleted',
      users: '_id, _syncStatus, _lastModified',
      syncOperations:
        'id, ownerUserId, [ownerUserId+status], entityType, timestamp, status',
    });
    // Additive: a table for receipt thumbnails. Existing tables are untouched.
    this.version(3).stores({
      receipts: 'id, ownerUserId',
    });
    // Additive: the vault.
    this.version(4).stores({
      assets: 'id, ownerUserId, [ownerUserId+synced], type',
    });
    // Additive: accounts.
    this.version(5).stores({
      accounts: 'id, ownerUserId, [ownerUserId+synced]',
    });
    // Additive: the review inbox.
    this.version(6).stores({
      captureInbox: 'id, ownerUserId, [ownerUserId+state], fingerprint',
    });
    // Additive: transfers between accounts.
    this.version(7).stores({
      transfers: 'id, ownerUserId, [ownerUserId+synced]',
    });
    // Additive: learned categories per merchant.
    this.version(8).stores({
      merchantCategories: 'id, ownerUserId',
    });
    // Additive: monthly budgets, kept in the account.
    this.version(9).stores({
      budgets: 'id, ownerUserId, [ownerUserId+synced]',
    });
    // The person becomes part of a budget's id, so two people on one phone keep their own.
    this.version(10).upgrade(async (tx) => {
      const budgets = tx.table<Budget, string>('budgets');
      const rows = await budgets.toArray();
      await budgets.clear();
      await budgets.bulkPut(rows.map((b) => ({ ...b, id: localBudgetId(b.ownerUserId, b.id) })));
    });
  }

  /**
   * Helper to get table dynamically by name
   */
  getTable(entityType: string): Table<any, string> {
    switch (entityType.toLowerCase()) {
      case 'expense':
      case 'expenses':
        return this.expenses;
      case 'category':
      case 'categories':
        return this.categories;
      case 'user':
      case 'users':
        return this.users;
      default:
        throw new Error(`Table for entity type ${entityType} not found`);
    }
  }
}
