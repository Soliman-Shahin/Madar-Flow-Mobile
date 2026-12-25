import { HttpClient } from '@angular/common/http';
import { Provider, Type, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { ActionSheetController, AlertController, LoadingController, MenuController, ModalController, ToastController } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, EMPTY, of } from 'rxjs';
import { ErrorHandlerService } from 'src/app/core/services/error-handler.service';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { LoadingService } from 'src/app/core/services/loading.service';
import { SessionLifecycleService } from 'src/app/core/services/session-lifecycle.service';
import { AuthService, TokenService } from 'src/app/modules/auth/services';
import { CategoryService } from 'src/app/modules/categories/services';
import { ThemeService } from 'src/app/shared/services';
import { AlertService } from 'src/app/shared/services/alert.service';
import { ComponentStateService } from 'src/app/shared/services/component-state.service';
import { ToastService } from 'src/app/shared/services/toast.service';
import { TranslationService } from 'src/app/shared/services/translation.service';

export const stub = (provide: unknown, useValue: object = {}): Provider => ({ provide, useValue });

/** Stands in for an Ionic overlay controller: `answers` are what the person does with each one opened, `opened` is what it was given. */
export class Overlays {
  opened: any[] = [];
  answers: { role?: string; data?: any; press?: string; type?: any }[] = [];
  dismissed: any[][] = [];
  dismiss = (...args: any[]) => Promise.resolve(!!this.dismissed.push(args));
  create = async (options: any) => {
    this.opened.push(options);
    const answer = this.answers.shift() ?? { role: 'cancel' };
    const button = options.buttons?.find((b: any) => b.text === answer.press);
    if (answer.press && !button) throw new Error(`no button "${answer.press}" in ${options.buttons?.map((b: any) => b.text)}`);
    return {
      present: async () => void button?.handler?.(answer.type),
      dismiss: async () => true,
      onDidDismiss: async () => ({ role: answer.role ?? button?.role, data: answer.data }),
    };
  };
}

/** Lets everything already promised finish. */
export const settle = () => new Promise<void>((done) => setTimeout(done));

/** One screen's class without its Ionic markup, on the services every screen shares. The later `providers` win. */
export function bare<T>(component: Type<T>, providers: Provider[] = [], inputs: Partial<T> = {}) {
  const loading = signal(false);
  const error = signal<string | null>(null);
  const modal = new Overlays();
  const alert = new Overlays();
  const sheet = new Overlays();
  const toast = jasmine.createSpyObj('toast', ['presentSuccessToast', 'presentErrorToast', 'presentWarningToast', 'presentInfoToast', 'show']);
  const router = jasmine.createSpyObj('router', { navigate: Promise.resolve(true), navigateByUrl: Promise.resolve(true) });
  const confirm = jasmine.createSpy('confirm').and.resolveTo(true);
  TestBed.configureTestingModule({
    imports: [component, TranslateModule.forRoot()],
    providers: [
      stub(ActivatedRoute, { params: of({}), queryParams: of({}), data: of({}), snapshot: { queryParams: {} } }),
      stub(Router, router), stub(HttpClient), stub(MenuController, { open: async () => true }), stub(ToastController),
      stub(LoadingController, new Overlays()), stub(ModalController, modal), stub(AlertController, alert), stub(ActionSheetController, sheet),
      stub(LoadingService, { show: () => undefined, hide: () => undefined }), stub(SessionLifecycleService),
      stub(ThemeService, { getPreference: () => 'auto' }),
      stub(TranslationService, { getCurrentLanguage: () => 'en' }),
      stub(AuthService, { user$: new BehaviorSubject(null), isLoggedIn$: of(true), isLoggedIn: true, currentUser: null, sessionRestored: signal(true) }),
      stub(TokenService, { getUserId: () => 'u1' }),
      stub(ErrorHandlerService, { handleError: () => undefined }),
      stub(ComponentStateService, { loading, error, setLoading: (v: boolean) => loading.set(v), setError: (v: string | null) => error.set(v) }),
      stub(ToastService, toast),
      stub(AlertService, {
        showConfirm: confirm,
        showDeleteConfirm: async (_name: string, yes: () => Promise<void>) => void ((await confirm()) && (await yes())),
      }),
      stub(ExpenseService, { expenseReconciled$: EMPTY }),
      stub(CategoryService),
      ...providers,
    ],
  });
  TestBed.overrideComponent(component, { set: { template: '', templateUrl: undefined, styles: [], styleUrls: [], imports: [], providers: [] } });
  const fixture = TestBed.createComponent(component);
  Object.assign(fixture.componentInstance as object, inputs);
  return { c: fixture.componentInstance, fixture, modal, alert, sheet, toast, router, confirm, loading, error };
}
