import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'transfers',
    loadComponent: () =>
      import('./components/transfers-page/transfers-page.component').then((m) => m.TransfersPageComponent),
    data: { title: 'TRANSFERS.TITLE' },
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
