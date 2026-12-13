import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./components/accounts-page/accounts-page.component').then((m) => m.AccountsPageComponent),
    data: { title: 'ACCOUNTS.TITLE' },
  },
];
