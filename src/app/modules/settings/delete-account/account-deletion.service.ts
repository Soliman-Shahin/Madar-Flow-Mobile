import { Injectable, inject } from '@angular/core';
import { HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ApiService } from 'src/app/core/services/api.service';
import { ConnectionService } from 'src/app/core/services/connection.service';
import { OfflineStorageService } from 'src/app/core/services/offline-storage.service';
import { BiometricService } from 'src/app/core/services/biometric.service';
import { BiometricSignInService } from 'src/app/modules/auth/services/biometric-signin.service';
import { TokenService } from 'src/app/modules/auth/services';
import { AccountService } from 'src/app/core/accounts/account.service';
import { TransferService } from 'src/app/core/transfers/transfer.service';
import { CaptureInboxService } from 'src/app/core/capture/capture-inbox.service';
import { MerchantCategoryService } from 'src/app/core/capture/merchant-category.service';
import { CaptureNativeService } from 'src/app/core/capture/capture-native.service';
import { ExpenseDraftService } from 'src/app/core/services/expense-draft.service';
import { VaultService } from 'src/app/core/vault/vault.service';
import { ReceiptStoreService } from 'src/app/core/receipts/receipt-store.service';
import { AuthService } from 'src/app/modules/auth/services/auth.service';

export const ACCOUNT_DELETION_CONFIRMATION = 'DELETE';

export type AccountDeletionFailure =
  | 'offline'
  | 'wrong-password'
  | 'staff'
  | 'failed';

export class AccountDeletionFailed extends Error {
  constructor(readonly reason: AccountDeletionFailure) {
    super(reason);
  }
}

@Injectable({ providedIn: 'root' })
export class AccountDeletionService {
  private api = inject(ApiService);
  private connection = inject(ConnectionService);
  private offlineStorage = inject(OfflineStorageService);
  private biometric = inject(BiometricService);
  private biometricSignIn = inject(BiometricSignInService);
  private auth = inject(AuthService);
  private token = inject(TokenService);
  private accounts = inject(AccountService);
  private transfers = inject(TransferService);
  private captureInbox = inject(CaptureInboxService);
  private merchants = inject(MerchantCategoryService);
  private captureNative = inject(CaptureNativeService);
  private vault = inject(VaultService);
  private receipts = inject(ReceiptStoreService);
  private drafts = inject(ExpenseDraftService);

  /**
   * Permanently deletes the signed-in account on the server, then removes
   * every trace of it from this device and returns to the login screen.
   */
  async deleteAccount(password?: string): Promise<void> {
    if (!this.connection.isOnline())
      throw new AccountDeletionFailed('offline');
    // read before the session is gone: the per-person local data is found by it
    const ownerId = this.token.getUserId() ? String(this.token.getUserId()) : null;

    try {
      await firstValueFrom(
        this.api.post(
          '/user/me/delete',
          {
            ...(password ? { password } : {}),
            confirmation: ACCOUNT_DELETION_CONFIRMATION,
          },
          { headers: new HttpHeaders({ 'X-Silent-Error': 'true' }) }
        )
      );
    } catch (error: unknown) {
      const status = (error as { status?: number })?.status;
      if (status === 0) throw new AccountDeletionFailed('offline');
      if (status === 422) throw new AccountDeletionFailed('wrong-password');
      if (status === 403) throw new AccountDeletionFailed('staff');
      throw new AccountDeletionFailed('failed');
    }

    // The server account is gone; local cleanup is best effort and must
    // never block the user from leaving the deleted session.
    await this.clearLocalData(ownerId);
    await firstValueFrom(this.auth.logout());
  }

  private async clearLocalData(ownerId: string | null): Promise<void> {
    const tasks: Promise<unknown>[] = [
      firstValueFrom(this.offlineStorage.clearOfflineData()),
      this.biometricSignIn.clearLocalEnrollment(),
      this.biometric.setEnabled(false),
      // data kept only on this phone, or synced copies of the deleted account
      ...(ownerId
        ? [
            this.accounts.clearOwner(ownerId),
            this.transfers.clearOwner(ownerId),
            this.captureInbox.clearOwner(ownerId),
            this.merchants.clearOwner(ownerId),
            this.vault.clearOwner(ownerId),
            this.receipts.clearOwner(ownerId),
          ]
        : []),
      // stop reading notifications and forget the chosen apps
      this.captureNative.clearAll(),
      Promise.resolve().then(() => this.drafts.clear(ownerId)),
    ];
    await Promise.allSettled(tasks);
  }
}
