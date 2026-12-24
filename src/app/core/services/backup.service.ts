import { Injectable, inject } from '@angular/core';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { AccountService } from 'src/app/core/accounts/account.service';
import { VaultService } from 'src/app/core/vault/vault.service';
import { BudgetService } from 'src/app/core/budgets/budget.service';
import { BudgetLimits } from 'src/app/core/budgets/budget.types';
import {
  ExportOutcome,
  FileShareService,
} from 'src/app/modules/settings/export/file-share.service';
import { Observable, catchError, filter, firstValueFrom, from, of, timeout } from 'rxjs';
import { DatabaseService } from './database.service';
import { SyncService } from './sync.service';
import { OfflineStorageService } from './offline-storage.service';
import { EncryptionService } from './encryption.service';
import { StorageService } from 'src/app/modules/auth/services/storage.service';
import { GoogleDriveService } from './google-drive.service';
import { TokenService } from 'src/app/modules/auth/services/token.service';
import { ExpenseService } from './expense.service';
import { debugLog } from 'src/app/shared/utils/debug-log.util';

export interface BackupData {
  version: string;
  timestamp: Date;
  encrypted: boolean;
  data: {
    expenses: any[];
    /** Accounts; absent in backups made before accounts existed. */
    accounts?: any[];
    /** Transfers between accounts; absent in older backups. */
    transfers?: any[];
    /** Vault items and monthly limits; absent in older backups. */
    vault?: any[];
    budgets?: BudgetLimits;
    categories: any[];
    user: any;
    settings?: any;
  };
  profileImage?: string; // Base64 encoded image
  metadata: {
    deviceInfo?: string;
    appVersion: string;
    totalExpenses: number;
    totalCategories: number;
  };
}

export interface BackupMetadata {
  id: string;
  name: string;
  timestamp: Date;
  size: number; // in bytes
  encrypted: boolean;
  itemCount: number;
  hasProfileImage: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class BackupService {
  private readonly BACKUP_VERSION = '1.0.0';
  private readonly BACKUP_STORAGE_KEY = 'backup_history';
  private readonly MAX_BACKUP_HISTORY = 10;
  private readonly AUTO_BACKUP_KEY = 'auto_backup_settings';
  private readonly AUTO_BACKUP_INTERVAL = 24 * 60 * 60 * 1000; // 24 hours in milliseconds
  private readonly GOOGLE_DRIVE_SETTINGS_KEY = 'google_drive_backup_settings';

  private autoBackupTimer: any;

  private readonly accountService = inject(AccountService);
  private readonly transferService = inject(TransferService);
  private readonly vaultService = inject(VaultService);
  private readonly budgetService = inject(BudgetService);
  private readonly db = inject(DatabaseService);
  private readonly sync = inject(SyncService);
  private readonly fileShare = inject(FileShareService);

  constructor(
    private offlineStorage: OfflineStorageService,
    private encryptionService: EncryptionService,
    private storageService: StorageService,
    private googleDriveService: GoogleDriveService,
    private tokenService: TokenService,
    private expenseService: ExpenseService
  ) {
    this.initAutoBackup();
  }

  createFullBackup(
    encrypt: boolean = false,
    password?: string
  ): Observable<BackupData> {
    return from(this.buildBackup(encrypt, password));
  }

  /**
   * Everything is read from this phone after bringing it up to date: the list the server gives
   * without a filter is only the newest page. Offline, it is what the phone has.
   */
  private async buildBackup(
    encrypt: boolean,
    password?: string
  ): Promise<BackupData> {
    const owner = this.tokenService.getUserId();
    if (!owner) throw new Error('Authenticated user is required');
    await this.bringUpToDate();

    const [allExpenses, allCategories, accounts, transfers, vault, budgets] =
      await Promise.all([
        firstValueFrom(this.offlineStorage.getEntities<any>('expense')),
        firstValueFrom(this.offlineStorage.getEntities<any>('category')),
        this.accountService.load(),
        this.transferService.load(),
        this.vaultService.load(),
        this.budgetService.load(),
      ]);
    if (String(this.tokenService.getUserId()) !== String(owner))
      throw new Error('Signed-in account changed');
    const expenses = allExpenses.filter((e) => !e._isDeleted);
    // A deleted category still says whether its transactions are income: keep it with them.
    const used = new Set(
      expenses.map((e) => String(e.category?._id ?? e.category))
    );
    const categories = allCategories.filter(
      (c) => !c._isDeleted || used.has(String(c._id)) || used.has(String(c._clientId))
    );

    const backup: BackupData = {
      version: this.BACKUP_VERSION,
      timestamp: new Date(),
      encrypted: false,
      data: {
        expenses,
        categories,
        accounts,
        transfers,
        vault,
        budgets,
        user: { _id: owner },
        settings: {},
      },
      profileImage: await this.getProfileImage(),
      metadata: {
        appVersion: this.BACKUP_VERSION,
        totalExpenses: expenses.length,
        totalCategories: categories.length,
      },
    };
    const result = encrypt ? await this.encryptBackup(backup, password) : backup;
    this.saveBackupMetadata(result);
    return result;
  }

  /** Sends what is waiting and gets what is new. False when any part of it did not work. */
  private async bringUpToDate(): Promise<boolean> {
    try {
      const limit = 60_000;
      // one that is already running would make ours return at once
      await firstValueFrom(
        this.sync.syncMetadata$.pipe(filter((m) => !m.isSyncing), timeout(limit))
      );
      const records = await firstValueFrom(
        this.sync.syncAll().pipe(timeout(limit), catchError(() => of(false)))
      );
      if (!records) return false;
      const stores = await Promise.all([
        this.accountService.sync(),
        this.transferService.sync(),
        this.vaultService.sync(),
        this.budgetService.sync(),
      ]);
      return stores.every(Boolean);
    } catch {
      return false;
    }
  }

  /** Saves the file: a download in the browser, the share sheet on a phone. */
  exportBackup(backup: BackupData, title: string): Promise<ExportOutcome> {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return this.fileShare.deliver(
      `madar-flow-backup-${timestamp}.json`,
      'application/json',
      JSON.stringify(backup, null, 2),
      title
    );
  }

  /**
   * Import backup from file
   */
  async importBackup(
    fileContent: string,
    password?: string
  ): Promise<BackupData> {
    try {
      const backup: BackupData = JSON.parse(fileContent);

      if (backup.version !== this.BACKUP_VERSION || !backup.data) {
        throw new Error('Invalid backup file format');
      }

      if (backup.encrypted) {
        const decrypted = await this.decryptBackup(backup, password);
        this.validateBackupData(decrypted);
        return decrypted;
      }

      this.validateBackupData(backup);
      return backup;
    } catch (error) {
      const safeError = new Error('Failed to import backup');
      (safeError as any).code =
        (error as any)?.message === 'Backup decryption failed'
          ? 'BACKUP_CRYPTO_FAILURE'
          : 'BACKUP_INVALID';
      throw safeError;
    }
  }

  private validateBackupData(backup: BackupData): void {
    if (
      !Array.isArray(backup.data?.expenses) ||
      !Array.isArray(backup.data?.categories)
    ) {
      throw new Error('Invalid backup file format');
    }
    for (const entities of [backup.data.expenses, backup.data.categories]) {
      const ids = new Set<string>();
      const clientIds = new Set<string>();
      for (const entity of entities) {
        if (
          !entity ||
          typeof entity !== 'object' ||
          (!entity._id && !entity._clientId)
        ) {
          throw new Error('Invalid backup file format');
        }
        if (entity._id && ids.has(String(entity._id)))
          throw new Error('Invalid backup file format');
        if (entity._clientId && clientIds.has(String(entity._clientId)))
          throw new Error('Invalid backup file format');
        if (entities === backup.data.expenses) {
          if (
            typeof entity.amount !== 'number' ||
            !Number.isFinite(entity.amount) ||
            entity.amount <= 0 ||
            typeof entity.description !== 'string' ||
            typeof entity.date !== 'string' ||
            Number.isNaN(new Date(entity.date).getTime())
          )
            throw new Error('Invalid backup file format');
        } else if (typeof entity.title !== 'string' || !entity.title.trim()) {
          throw new Error('Invalid backup file format');
        }
        if (entity._id) ids.add(String(entity._id));
        if (entity._clientId) clientIds.add(String(entity._clientId));
      }
    }
    if (
      backup.data.user !== null &&
      backup.data.user !== undefined &&
      typeof backup.data.user !== 'object'
    ) {
      throw new Error('Invalid backup file format');
    }
  }

  assertRestoreOwnership(backup: BackupData): void {
    const currentUserId = this.tokenService.getUserId();
    const backupOwnerId = backup.data.user?._id;
    if (!currentUserId || !backupOwnerId) {
      const error = new Error('Backup ownership cannot be verified');
      (error as any).code = 'BACKUP_OWNER_UNKNOWN';
      throw error;
    }
    if (String(currentUserId) !== String(backupOwnerId)) {
      const error = new Error('Backup belongs to another account');
      (error as any).code = 'BACKUP_OWNER_MISMATCH';
      throw error;
    }
  }

  /**
   * Brings back what the backup has and the account does not. Everything here now stays.
   * It is one transaction: either all of it is back or nothing changed.
   */
  restoreFromBackup(
    backup: BackupData,
    includeProfileImage: boolean = true
  ): Observable<boolean> {
    return from(this.restore(backup, includeProfileImage));
  }

  private async restore(
    backup: BackupData,
    includeProfileImage: boolean
  ): Promise<boolean> {
    // Without the account's latest records, one that is only missing on this phone
    // would be added a second time.
    if (!(await this.bringUpToDate())) {
      const error = new Error('The account could not be reached');
      (error as any).code = 'BACKUP_NEEDS_CONNECTION';
      throw error;
    }
    this.assertRestoreOwnership(backup);
    const { data } = backup;
    try {
      const db = this.db;
      await db.transaction(
        'rw',
        [db.expenses, db.categories, db.syncOperations, db.accounts, db.transfers, db.assets, db.budgets],
        async () => {
          const categoryIds = await this.offlineStorage.restoreMissing(
            data.expenses,
            data.categories
          );
          await this.accountService.restoreFromBackup(data.accounts);
          await this.transferService.restoreFromBackup(data.transfers);
          await this.vaultService.restoreFromBackup(data.vault);
          await this.budgetService.restoreFromBackup(data.budgets, categoryIds);
        }
      );
    } catch (error) {
      console.error('Error restoring backup:', error);
      return false;
    }
    if (includeProfileImage && backup.profileImage)
      await this.restoreProfileImage(backup.profileImage);
    await Promise.all([
      this.offlineStorage.loadSyncQueue(),
      this.accountService.load(),
      this.transferService.load(),
      this.vaultService.load(),
      this.budgetService.load(),
    ]);
    this.expenseService.notifyExpenseReconciled();
    // Safe on this phone already; the account gets it now or with the next sync.
    void this.bringUpToDate();
    return true;
  }

  /**
   * Get backup history metadata
   */
  getBackupHistory(): BackupMetadata[] {
    const history = this.storageService.get<BackupMetadata[]>(
      this.BACKUP_STORAGE_KEY
    );
    return history || [];
  }

  // ==================== PRIVATE HELPERS ====================

  private saveBackupMetadata(backup: BackupData): void {
    const history = this.getBackupHistory();

    const metadata: BackupMetadata = {
      id: this.generateId(),
      name: `Backup ${new Date(backup.timestamp).toLocaleDateString()}`,
      timestamp: backup.timestamp,
      size: JSON.stringify(backup).length,
      encrypted: backup.encrypted,
      itemCount:
        backup.metadata.totalExpenses + backup.metadata.totalCategories,
      hasProfileImage: !!backup.profileImage,
    };

    history.unshift(metadata);

    if (history.length > this.MAX_BACKUP_HISTORY) {
      history.splice(this.MAX_BACKUP_HISTORY);
    }

    this.storageService.set(this.BACKUP_STORAGE_KEY, history);
  }

  private async encryptBackup(
    backup: BackupData,
    password?: string
  ): Promise<BackupData> {
    const encryptedData = await this.encryptionService.encrypt(
      backup.data,
      password
    );
    // the service answers a failure with an empty text: never save that as a backup
    if (!encryptedData) throw new Error('Backup encryption failed');

    return {
      ...backup,
      encrypted: true,
      data: encryptedData as any,
    };
  }

  private async decryptBackup(
    backup: BackupData,
    password?: string
  ): Promise<BackupData> {
    if (!backup.encrypted) return backup;

    const payload = backup.data as any;
    let decryptedData: any;
    try {
      decryptedData = await this.encryptionService.decrypt(
        payload,
        password,
        true
      );
    } catch {
      const error = new Error('Backup decryption failed');
      (error as any).code = 'BACKUP_CRYPTO_FAILURE';
      throw error;
    }
    if (!decryptedData) {
      const error = new Error('Backup decryption failed');
      (error as any).code = 'BACKUP_CRYPTO_FAILURE';
      throw error;
    }

    return {
      ...backup,
      encrypted: false,
      data: decryptedData,
    };
  }

  private async getProfileImage(): Promise<string | undefined> {
    try {
      const userImage = this.storageService.get<string>('user_profile_image');
      return userImage || undefined;
    } catch (error) {
      console.warn('No profile image found:', error);
      return undefined;
    }
  }

  private async restoreProfileImage(imageData: string): Promise<void> {
    try {
      this.storageService.set('user_profile_image', imageData);
    } catch (error) {
      console.error('Error restoring profile image:', error);
    }
  }

  private generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
  }

  /**
   * Initialize auto backup functionality
   */
  private initAutoBackup(): void {
    const autoBackupSettings = this.getAutoBackupSettings();
    if (autoBackupSettings.enabled) {
      this.scheduleAutoBackup();
    }
  }

  /**
   * Get auto backup settings
   */
  getAutoBackupSettings(): {
    enabled: boolean;
    frequency: number;
    lastBackup?: Date;
  } {
    const settings = this.storageService.get<{
      enabled: boolean;
      frequency: number;
      lastBackup?: Date;
    }>(this.AUTO_BACKUP_KEY);
    return settings || { enabled: false, frequency: this.AUTO_BACKUP_INTERVAL };
  }

  /**
   * Enable or disable auto backup
   */
  setAutoBackupEnabled(enabled: boolean, frequency?: number): void {
    const settings = this.getAutoBackupSettings();
    settings.enabled = enabled;
    if (frequency) {
      settings.frequency = frequency;
    }
    this.storageService.set(this.AUTO_BACKUP_KEY, settings);

    if (enabled) {
      this.scheduleAutoBackup();
    } else {
      this.cancelAutoBackup();
    }
  }

  /**
   * Schedule automatic backup
   */
  private scheduleAutoBackup(minDelay = 0): void {
    this.cancelAutoBackup(); // Clear any existing timer

    const settings = this.getAutoBackupSettings();
    const now = new Date().getTime();
    const lastBackup = settings.lastBackup
      ? new Date(settings.lastBackup).getTime()
      : 0;
    const timeSinceLastBackup = now - lastBackup;
    const timeUntilNextBackup = Math.max(
      minDelay,
      settings.frequency - timeSinceLastBackup
    );

    // After a failure (often: not signed in yet when the app opens) it tries again soon.
    this.autoBackupTimer = setTimeout(
      () =>
        void this.performAutoBackup()
          .catch((error) => console.error('❌ Auto backup failed:', error))
          .then(() => {
            if (this.getAutoBackupSettings().enabled)
              this.scheduleAutoBackup(60_000);
          }),
      timeUntilNextBackup
    );
  }

  /**
   * Cancel scheduled auto backup
   */
  private cancelAutoBackup(): void {
    if (this.autoBackupTimer) {
      clearTimeout(this.autoBackupTimer);
      this.autoBackupTimer = null;
    }
  }

  /**
   * Perform automatic backup
   */
  private async performAutoBackup(): Promise<void> {
    const backup = await firstValueFrom(this.createFullBackup(false));
    // Save backup to local storage
    const backupJson = JSON.stringify(backup);
    const blob = new Blob([backupJson], { type: 'application/json' });

    // Store in IndexedDB or localStorage
    this.storageService.set('last_auto_backup', {
      timestamp: new Date(),
      size: blob.size,
      data: backupJson,
    });

    // Update last backup time
    const settings = this.getAutoBackupSettings();
    settings.lastBackup = new Date();
    this.storageService.set(this.AUTO_BACKUP_KEY, settings);

    // Upload to Google Drive if enabled
    const driveSettings = this.getGoogleDriveSettings();
    if (driveSettings.enabled && this.googleDriveService.isSignedIn()) {
      const fileName = `auto-backup-${new Date().toISOString()}.json`;
      this.googleDriveService.uploadBackup(fileName, backupJson).subscribe({
        next: (file) => {
          debugLog(
            '✅ Auto backup uploaded to Google Drive:',
            file.name
          );
        },
        error: (error) => {
          console.error(
            '❌ Failed to upload backup to Google Drive:',
            error
          );
        },
      });
    }

    debugLog('✅ Auto backup completed successfully');
  }

  /**
   * Get last auto backup
   */
  getLastAutoBackup(): { timestamp: Date; size: number; data: string } | null {
    return this.storageService.get('last_auto_backup') || null;
  }

  /**
   * Get Google Drive backup settings
   */
  getGoogleDriveSettings(): { enabled: boolean; email?: string } {
    const settings = this.storageService.get<{
      enabled: boolean;
      email?: string;
    }>(this.GOOGLE_DRIVE_SETTINGS_KEY);
    return settings || { enabled: false };
  }

  /**
   * Enable or disable Google Drive backup
   */
  setGoogleDriveEnabled(enabled: boolean): void {
    const email = this.googleDriveService.getUserEmail();
    this.storageService.set(this.GOOGLE_DRIVE_SETTINGS_KEY, {
      enabled,
      email: email || undefined,
    });
  }

  /**
   * Initialize Google Drive
   */
  async initializeGoogleDrive(clientId: string): Promise<void> {
    await this.googleDriveService.initializeGoogleDrive(clientId);
  }

  /**
   * Sign in to Google Drive
   */
  async signInToGoogleDrive(): Promise<boolean> {
    const success = await this.googleDriveService.signIn();
    if (success) {
      this.setGoogleDriveEnabled(true);
    }
    return success;
  }

  /**
   * Sign out from Google Drive
   */
  async signOutFromGoogleDrive(): Promise<void> {
    await this.googleDriveService.signOut();
    this.setGoogleDriveEnabled(false);
  }

  /**
   * Check if signed in to Google Drive
   */
  isSignedInToGoogleDrive(): boolean {
    return this.googleDriveService.isSignedIn();
  }

  /**
   * List backups from Google Drive
   */
  listGoogleDriveBackups(): Observable<any[]> {
    return this.googleDriveService.listBackups();
  }

  /**
   * Download backup from Google Drive
   */
  downloadGoogleDriveBackup(fileId: string): Observable<string> {
    return this.googleDriveService.downloadBackup(fileId);
  }

  /**
   * Delete backup from Google Drive
   */
  deleteGoogleDriveBackup(fileId: string): Observable<boolean> {
    return this.googleDriveService.deleteBackup(fileId);
  }

  /**
   * Format file size for display
   */
  formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  }
}
