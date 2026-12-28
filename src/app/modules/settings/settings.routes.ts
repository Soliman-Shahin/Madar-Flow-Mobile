import { Routes } from '@angular/router';
import { APP_ROUTES } from 'src/app/core/constants';
import type { SecurityPage } from './security/security.page';

export const routes: Routes = [
  {
    path: 'sessions',
    loadComponent: () =>
      import('./sessions/sessions.page').then((m) => m.SessionsPage),
  },
  {
    path: 'security',
    loadComponent: () =>
      import('./security/security.page').then((m) => m.SecurityPage),
    canDeactivate: [(page: SecurityPage) => page.confirmLeave()],
  },
  {
    path: '',
    redirectTo: APP_ROUTES.SETTINGS.LIST,
    pathMatch: 'full',
  },
  {
    path: APP_ROUTES.SETTINGS.LIST,
    loadComponent: () =>
      import('./list/settings-list.component').then(
        (m) => m.SettingsListComponent
      ),
  },
  {
    path: APP_ROUTES.SETTINGS.SYNC,
    loadComponent: () =>
      import('./sync/pages/sync-settings/sync-settings.page').then(
        (m) => m.SyncSettingsPage
      ),
  },
  {
    path: APP_ROUTES.SETTINGS.CONFLICTS,
    loadComponent: () =>
      import('./sync/pages/conflict-resolution/conflict-resolution.page').then(
        (m) => m.ConflictResolutionPage
      ),
  },
  {
    path: APP_ROUTES.SETTINGS.BACKUP,
    loadComponent: () =>
      import('./backup/backup.page').then((m) => m.BackupSettingsPage),
  },
  {
    path: APP_ROUTES.SETTINGS.EXPORT,
    loadComponent: () =>
      import('./export/data-export.page').then((m) => m.DataExportPage),
  },
  {
    path: 'shortcuts',
    loadComponent: () =>
      import('./shortcuts/shortcuts.page').then((m) => m.ShortcutsPage),
  },
  {
    path: 'smart-tracking',
    loadComponent: () =>
      import('./smart-tracking/smart-tracking.page').then((m) => m.SmartTrackingPage),
  },
  {
    path: APP_ROUTES.SETTINGS.NOTIFICATION_PREFERENCES,
    loadComponent: () =>
      import('./notification-preferences/notification-preferences.page').then(
        (m) => m.NotificationPreferencesPage
      ),
  },
  {
    path: APP_ROUTES.SETTINGS.DELETE_ACCOUNT,
    loadComponent: () =>
      import('./delete-account/delete-account.page').then(
        (m) => m.DeleteAccountPage
      ),
  },
];
