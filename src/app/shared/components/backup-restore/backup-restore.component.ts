import {
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  OnInit,
  ViewChild,
} from '@angular/core';
import { AlertController, IonicModule } from '@ionic/angular';
import {
  BackupService,
  BackupMetadata,
} from 'src/app/core/services/backup.service';
import { BaseComponent } from '../../base/base.component';
import { DatePipe } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-backup-restore',
  templateUrl: './backup-restore.component.html',
  styleUrls: ['./backup-restore.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [IonicModule, DatePipe, TranslateModule],
})
export class BackupRestoreComponent extends BaseComponent implements OnInit {
  @ViewChild('fileInput') fileInput!: ElementRef<HTMLInputElement>;

  backupHistory: BackupMetadata[] = [];
  loadingMessage = '';
  constructor(
    private backupService: BackupService,
    private alertController: AlertController
  ) {
    super();
  }

  override ngOnInit() {
    super.ngOnInit();

    this.loadHistory();
  }

  loadHistory() {
    this.backupHistory = this.backupService.getBackupHistory();
  }

  async createBackup() {
    const alert = await this.alertController.create({
      header: this.translateService.instant('BACKUP.CREATE_ALERT_TITLE'),
      message: this.translateService.instant('BACKUP.CREATE_ALERT_MSG'),
      cssClass: 'custom-alert backup-restore-alert',
      inputs: [
        {
          name: 'password',
          type: 'password',
          placeholder: this.translateService.instant(
            'BACKUP.PASSWORD_PLACEHOLDER'
          ),
        },
      ],
      buttons: [
        {
          text: this.translateService.instant('COMMON.CANCEL'),
          role: 'cancel',
          cssClass: 'backup-restore-alert-action',
        },
        {
          text: this.translateService.instant('COMMON.CREATE'),
          cssClass: 'backup-restore-alert-action',
          handler: (data: any) => {
            this.performBackup(!!data.password, data.password);
          },
        },
      ],
    });

    await alert.present();
  }

  private performBackup(encrypt: boolean, password?: string) {
    this.setLoading(true);
    this.loadingMessage = this.translateService.instant('COMMON.LOADING');

    this.backupService.createFullBackup(encrypt, password).subscribe({
      next: async (backup) => {
        this.setLoading(false);
        this.loadHistory();

        // Export immediately
        try {
          const outcome = await this.backupService.exportBackup(
            backup,
            this.translateService.instant('BACKUP.TITLE')
          );
          // closing the share sheet means the file was not kept anywhere
          if (outcome === 'cancelled') return;
          this.toastService.presentSuccessToast(
            'bottom',
            this.translateService.instant('BACKUP.SUCCESS_CREATE')
          );
        } catch (error) {
          this.toastService.presentWarningToast(
            'bottom',
            this.translateService.instant('BACKUP.FAILED_CREATE')
          );
        }
      },
      error: (error) => {
        this.setLoading(false);
        this.toastService.presentErrorToast(
          'bottom',
          this.translateService.instant('BACKUP.FAILED_CREATE')
        );
        console.error(error);
      },
    });
  }

  triggerImport() {
    this.fileInput.nativeElement.click();
  }

  async onFileSelected(event: any) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e: any) => {
      const content = e.target.result;
      await this.processImport(content);
    };
    reader.readAsText(file);

    // Reset input
    event.target.value = '';
  }

  private async processImport(content: string) {
    try {
      // Try to parse first to check if encrypted
      let backupData;
      try {
        backupData = JSON.parse(content);
      } catch {
        this.toastService.presentErrorToast(
          'bottom',
          this.translateService.instant('BACKUP.INVALID_FILE')
        );
        return;
      }

      if (backupData.encrypted) {
        // For encrypted backup, show password prompt
        await this.showPasswordPrompt(content);
      } else {
        // For unencrypted backup, ask for confirmation
        await this.showRestoreConfirmation(content);
      }
    } catch (error) {
      this.toastService.presentErrorToast(
        'bottom',
        this.translateService.instant('BACKUP.INVALID_FILE')
      );
    }
  }

  private async performRestore(content: string, password?: string) {
    this.setLoading(true);
    this.loadingMessage = this.translateService.instant('COMMON.LOADING');

    try {
      const backup = await this.backupService.importBackup(content, password);
      this.backupService.assertRestoreOwnership(backup);

      this.backupService.restoreFromBackup(backup).subscribe({
        next: (success) => {
          this.setLoading(false);
          if (success) {
            this.toastService.presentSuccessToast(
              'bottom',
              this.translateService.instant('BACKUP.SUCCESS_RESTORE')
            );
            // Optional: Reload app or navigate to home
          } else {
            this.toastService.presentErrorToast(
              'bottom',
              this.translateService.instant('BACKUP.FAILED_RESTORE')
            );
          }
        },
        error: (error) => {
          this.setLoading(false);
          this.toastService.presentErrorToast(
            'bottom',
            this.translateService.instant(
              error?.code === 'BACKUP_NEEDS_CONNECTION'
                ? 'BACKUP.RESTORE_NEEDS_CONNECTION'
                : 'BACKUP.FAILED_RESTORE'
            )
          );
          console.error(error);
        },
      });
    } catch (error: unknown) {
      this.setLoading(false);
      const code = (error as { code?: string })?.code;
      const messageKey =
        code === 'BACKUP_OWNER_MISMATCH'
          ? 'BACKUP.OWNER_MISMATCH'
          : code === 'BACKUP_OWNER_UNKNOWN'
          ? 'BACKUP.OWNER_UNKNOWN'
          : code === 'BACKUP_INVALID'
          ? 'BACKUP.INVALID_FILE'
          : 'BACKUP.WRONG_PASSWORD';
      this.toastService.presentErrorToast(
        'bottom',
        this.translateService.instant(messageKey)
      );
    }
  }

  async shareBackup(backupMetadata: BackupMetadata) {
    // Since we don't store the full backup content in history (too large),
    // we can't re-export from history directly without reading from storage/file.
    // For now, we'll just show info.
    // Ideally, we should store backups in files and keep paths in metadata.
    this.toastService.presentInfoToast(
      'bottom',
      this.translateService.instant('COMMON.NOT_SUPPORTED')
    );
  }

  formatSize(bytes: number): string {
    return this.backupService.formatFileSize(bytes);
  }

  private async showPasswordPrompt(content: string) {
    const alert = await this.alertController.create({
      header: this.translateService.instant('BACKUP.DECRYPT_ALERT_TITLE'),
      message: this.translateService.instant('BACKUP.DECRYPT_ALERT_MSG'),
      cssClass: 'custom-alert backup-restore-alert',
      inputs: [
        {
          name: 'password',
          type: 'password',
          placeholder: this.translateService.instant(
            'BACKUP.PASSWORD_PLACEHOLDER'
          ),
        },
      ],
      buttons: [
        {
          text: this.translateService.instant('COMMON.CANCEL'),
          role: 'cancel',
          cssClass: 'backup-restore-alert-action',
        },
        {
              text: this.translateService.instant('BACKUP.RESTORE_ACTION'),
              cssClass: 'backup-restore-alert-action',
          handler: (data: any) => {
            if (data.password) {
              this.performRestore(content, data.password);
              return true;
            } else {
              this.toastService.presentWarningToast(
                'bottom',
                this.translateService.instant('BACKUP.PASSWORD_REQUIRED')
              );
              return false;
            }
          },
        },
      ],
    });

    await alert.present();
  }

  private async showRestoreConfirmation(content: string) {
    const alert = await this.alertController.create({
      header: this.translateService.instant('BACKUP.RESTORE_CONFIRM_TITLE'),
      message: this.translateService.instant('BACKUP.RESTORE_CONFIRM_MSG'),
      cssClass: 'custom-alert backup-restore-alert',
      buttons: [
        {
          text: this.translateService.instant('COMMON.CANCEL'),
          role: 'cancel',
          cssClass: 'backup-restore-alert-action',
        },
        {
          text: this.translateService.instant('BACKUP.RESTORE_ACTION'),
          cssClass: 'backup-restore-alert-action',
          handler: () => {
            this.performRestore(content);
          },
        },
      ],
    });

    await alert.present();
  }
}
