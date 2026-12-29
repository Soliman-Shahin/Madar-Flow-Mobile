import {
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  inject,
  OnInit,
  ViewChild,
} from '@angular/core';
import { AlertController, IonicModule } from '@ionic/angular';
import {
  BackupService,
  BackupMetadata,
} from 'src/app/core/services/backup.service';
import { BaseComponent } from '../../base/base.component';
import { Capacitor } from '@capacitor/core';
import { DatePipe } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { takeUntil } from 'rxjs';
import {
  DriveBackupService,
  DriveCopy,
  DriveError,
} from 'src/app/core/services/drive-backup.service';
import { PlanService } from 'src/app/core/services/plan.service';
import { Permission, PlanSlug } from 'src/app/shared/models/plan.model';
import { UpgradePromptComponent } from '../upgrade-prompt/upgrade-prompt.component';
import { OrbitLinesComponent } from 'src/app/shared/ui/orbit-lines/orbit-lines.component';

@Component({
  selector: 'app-backup-restore',
  templateUrl: './backup-restore.component.html',
  styleUrls: ['./backup-restore.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [
    OrbitLinesComponent,IonicModule, DatePipe, TranslateModule, UpgradePromptComponent],
})
export class BackupRestoreComponent extends BaseComponent implements OnInit {
  @ViewChild('fileInput') fileInput!: ElementRef<HTMLInputElement>;

  backupHistory: BackupMetadata[] = [];
  loadingMessage = '';
  readonly drive = inject(DriveBackupService);
  private readonly planService = inject(PlanService);
  readonly PlanSlug = PlanSlug;
  readonly onWeb = !Capacitor.isNativePlatform();
  driveAllowed = true;
  driveCopies: DriveCopy[] = [];
  constructor(
    private backupService: BackupService,
    private alertController: AlertController
  ) {
    super();
  }

  override ngOnInit() {
    super.ngOnInit();

    this.loadHistory();
    this.planService.currentPlan$
      .pipe(takeUntil(this.destroy$))
      .subscribe((plan) => {
        this.driveAllowed =
          !plan || this.planService.hasPermission(Permission.BACKUP_GDRIVE);
        this.cdr.markForCheck();
      });
    if (this.drive.supported) {
      this.drive.load();
      void this.loadDriveCopies();
    }
  }

  /** Connects a Google account, or asks the same one again. The first copy is made at once. */
  connectDrive(account?: string) {
    return this.driveTask(async () => {
      await this.drive.connect(account);
      if (!this.drive.state()?.lastAt) await this.drive.backupNow();
      return 'BACKUP.DRIVE_CONNECTED';
    });
  }

  backupToDrive() {
    return this.driveTask(async () => {
      await this.drive.backupNow();
      return 'BACKUP.DRIVE_SAVED';
    });
  }

  restoreFromDrive(id: string) {
    return this.confirmRestore(
      () =>
        void this.driveTask(async () => {
          await this.drive.restore(id);
          return 'BACKUP.SUCCESS_RESTORE';
        })
    );
  }

  async disconnectDrive() {
    const alert = await this.alertController.create({
      header: this.translateService.instant('BACKUP.DRIVE_DISCONNECT'),
      message: this.translateService.instant('BACKUP.DRIVE_DISCONNECT_MSG'),
      cssClass: 'custom-alert backup-restore-alert',
      buttons: [
        {
          text: this.translateService.instant('COMMON.CANCEL'),
          role: 'cancel',
          cssClass: 'backup-restore-alert-action',
        },
        {
          text: this.translateService.instant('BACKUP.DRIVE_DISCONNECT'),
          cssClass: 'backup-restore-alert-action',
          handler: () => {
            this.drive.disconnect();
            this.driveCopies = [];
            this.cdr.markForCheck();
          },
        },
      ],
    });
    await alert.present();
  }

  private async driveTask(work: () => Promise<string>): Promise<void> {
    if (this.isLoading) return;
    this.setLoading(true);
    this.loadingMessage = this.translateService.instant('COMMON.LOADING');
    try {
      const done = await work();
      this.toastService.presentSuccessToast(
        'bottom',
        this.translateService.instant(done)
      );
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code !== 'CANCELLED')
        this.toastService.presentErrorToast(
          'bottom',
          this.translateService.instant(
            error instanceof DriveError
              ? `BACKUP.DRIVE_PROBLEM_${error.code}`
              : code === 'BACKUP_NEEDS_CONNECTION'
              ? 'BACKUP.RESTORE_NEEDS_CONNECTION'
              : code === 'BACKUP_OWNER_MISMATCH'
              ? 'BACKUP.OWNER_MISMATCH'
              : 'BACKUP.FAILED_RESTORE'
          )
        );
    } finally {
      this.setLoading(false);
      void this.loadDriveCopies();
    }
  }

  private async loadDriveCopies() {
    if (!this.drive.state()) return;
    // offline, the list that is already here stays
    this.driveCopies = await this.drive.list().catch(() => this.driveCopies);
    this.cdr.markForCheck();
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
        {
          name: 'again',
          type: 'password',
          placeholder: this.translateService.instant('BACKUP.PASSWORD_AGAIN'),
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
            // nobody can open the file with a mistyped password, so it is asked for twice
            if ((data.password || '') !== (data.again || '')) {
              this.toastService.presentWarningToast(
                'bottom',
                this.translateService.instant('AUTH.PASSWORD_MISMATCH')
              );
              return false;
            }
            if (data.password) this.performBackup(true, data.password);
            else void this.confirmPlainBackup();
            return true;
          },
        },
      ],
    });

    await alert.present();
  }

  /** The file holds every record: one without a password is made only after a clear yes. */
  private async confirmPlainBackup() {
    const alert = await this.alertController.create({
      header: this.translateService.instant('BACKUP.PLAIN_TITLE'),
      message: this.translateService.instant('BACKUP.PLAIN_MSG'),
      cssClass: 'custom-alert backup-restore-alert',
      buttons: [
        {
          text: this.translateService.instant('COMMON.CANCEL'),
          role: 'cancel',
          cssClass: 'backup-restore-alert-action',
        },
        {
          text: this.translateService.instant('BACKUP.PLAIN_ACTION'),
          cssClass: 'backup-restore-alert-action',
          handler: () => this.performBackup(false),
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

        // Export immediately
        try {
          const outcome = await this.backupService.exportBackup(
            backup,
            this.translateService.instant('BACKUP.TITLE')
          );
          // closing the share sheet means the file was not kept anywhere
          if (outcome === 'cancelled') return;
          this.loadHistory();
          this.cdr.markForCheck();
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
        await this.confirmRestore(() => void this.performRestore(content));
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

  private async confirmRestore(restore: () => void) {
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
          handler: () => restore(),
        },
      ],
    });

    await alert.present();
  }
}
