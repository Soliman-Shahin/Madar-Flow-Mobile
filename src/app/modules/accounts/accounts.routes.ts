import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'capture-apps',
    loadComponent: () =>
      import('./components/capture-apps-page/capture-apps-page.component').then((m) => m.CaptureAppsPageComponent),
    data: { title: 'CAPTURE.APPS_TITLE' },
  },
  {
    path: 'transfers',
    loadComponent: () =>
      import('./components/accounts-page/accounts-page.component').then((m) => m.AccountsPageComponent),
    data: { title: 'TRANSFERS.TITLE', tab: 'transfers' },
  },
  {
    path: 'inbox',
    loadComponent: () =>
      import('./components/capture-inbox-page/capture-inbox-page.component').then((m) => m.CaptureInboxPageComponent),
    data: { title: 'CAPTURE.TITLE' },
  },
  {
    path: '',
    loadComponent: () =>
      import('./components/accounts-page/accounts-page.component').then((m) => m.AccountsPageComponent),
    data: { title: 'ACCOUNTS.TITLE' },
  },
];
