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
      import('./components/transfers-page/transfers-page.component').then((m) => m.TransfersPageComponent),
    data: { title: 'TRANSFERS.TITLE' },
  },
  {
    path: 'inbox',
    loadComponent: () =>
      import('./components/capture-inbox-page/capture-inbox-page.component').then((m) => m.CaptureInboxPageComponent),
    data: { title: 'CAPTURE.TITLE' },
  },
  // the accounts list now lives in the Money tab
  { path: '', pathMatch: 'full', redirectTo: '/money' },
];
