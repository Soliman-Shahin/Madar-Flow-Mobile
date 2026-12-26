import { isApiUrl } from '../../modules/auth/helper/authInterceptor';
import { inject } from '@angular/core';
import {
  HttpRequest,
  HttpHandlerFn,
  HttpEvent,
  HttpInterceptorFn,
  HttpErrorResponse,
} from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ConnectionService } from '../services/connection.service';
import { ToastService } from '../../shared/services/toast.service';
import { TranslateService } from '@ngx-translate/core';
import { TokenService } from '../../modules/auth/services/token.service';

/** Same message twice within this window is shown once. */
const TOAST_DEDUPE_MS = 5000;
let lastToast = { message: '', at: 0 };

type Say = (key: string, fallback: string, params?: object) => string;

function handleAccountLocked(error: HttpErrorResponse, t: Say): string {
  const n = error.error?.attemptsRemaining;
  if (n !== undefined) {
    return t('HTTP_ERRORS.LOCKED_ATTEMPTS', `Too many failed sign-in attempts. Attempts left before the account is locked: ${n}.`, { n });
  }
  const minutes = error.error?.lockoutMinutes || 15;
  return t('HTTP_ERRORS.LOCKED', `The account is locked for a while. Try again in ${minutes} minutes.`, { n: minutes });
}

function handleRateLimit(error: HttpErrorResponse, t: Say): string {
  const seconds = parseInt(error.headers?.get('Retry-After') ?? '', 10);
  if (seconds > 0) {
    const n = Math.ceil(seconds / 60);
    return t('HTTP_ERRORS.RATE_LIMIT_MINUTES', `Too many requests. Try again in ${n} minutes.`, { n });
  }
  return t('HTTP_ERRORS.RATE_LIMIT', 'Too many requests. Please try again later.');
}

function extractValidationErrors(error: HttpErrorResponse, t: Say): string {
  const errors = error.error?.errors || error.error?.details;
  if (Array.isArray(errors)) {
    return errors.map((e: any) => e.message || e).join(', ');
  }
  if (typeof errors === 'object' && errors !== null) {
    return Object.values(errors).flat().join(', ');
  }
  return error.error?.message || t('HTTP_ERRORS.VALIDATION', 'Please check what you entered.');
}

async function handleError(
  error: HttpErrorResponse,
  request: HttpRequest<unknown>,
  toastService: ToastService,
  translate: TranslateService,
  sessionEnded: boolean
): Promise<void> {
  const t: Say = (key, fallback, params) => {
    const v = translate.instant(key, params);
    return v && v !== key ? v : fallback;
  };
  // Online receipt reading is an optional extra: when it fails the app reads
  // the receipt on the device instead, so the person must not see an error.
  if (request.url.includes('/receipts/extract')) return;

  let errorMessage = t('HTTP_ERRORS.UNEXPECTED', 'Something went wrong. Please try again.');
  let shouldShowToast = true;

  switch (error.status) {
    case 0:
      errorMessage = t('HTTP_ERRORS.NO_INTERNET', 'No internet connection. Please check your network.');
      break;
    case 400:
      errorMessage =
        error.error?.message || t('HTTP_ERRORS.BAD_REQUEST', 'Invalid request. Please check your input.');
      break;
    case 401:
      // The renewal interceptor owns recovery: it refreshes, or ends the session
      // and opens the sign-in screen. A 401 that leaves the session alive (a call
      // made before the saved session was restored, or while the app is locked)
      // is not something the person needs to be told about.
      errorMessage = t('HTTP_ERRORS.SESSION_EXPIRED', 'Your session has ended. Please sign in again.');
      if (!sessionEnded) shouldShowToast = false;
      break;
    case 403:
      errorMessage =
        error.error?.message ||
        t('HTTP_ERRORS.FORBIDDEN', "You don't have permission to access this resource.");
      // Forbidden is an authorization result, not a reason to destroy the session.
      break;
    case 404:
      errorMessage =
        error.error?.message || t('HTTP_ERRORS.NOT_FOUND', 'This item was not found.');
      break;
    case 422:
      errorMessage = extractValidationErrors(error, t);
      break;
    case 423:
      errorMessage = handleAccountLocked(error, t);
      break;
    case 429:
      errorMessage = handleRateLimit(error, t);
      break;
    case 500:
    case 502:
    case 503:
    case 504:
      errorMessage = t('HTTP_ERRORS.SERVER', 'Server error. Please try again later.');
      break;
    default:
      errorMessage = error.error?.message || error.message || errorMessage;
  }

  // Hide toasts for background processes and polling
  if (
    request.url.includes('/health') ||
    request.url.includes('/sync') ||
    request.headers.has('X-Skip-Retry') ||
    request.headers.has('X-Silent-Error')
  ) {
    shouldShowToast = false;
  }

  console.error('HTTP Error:', {
    status: error.status,
    message: errorMessage,
    url: new URL(request.url, window.location.origin).pathname,
  });

  if (shouldShowToast) {
    const now = Date.now();
    if (lastToast.message === errorMessage && now - lastToast.at < TOAST_DEDUPE_MS) return;
    lastToast = { message: errorMessage, at: now };
    await toastService.presentErrorToast('top', errorMessage);
  }
}

export const errorInterceptor: HttpInterceptorFn = (
  req: HttpRequest<unknown>,
  next: HttpHandlerFn
): Observable<HttpEvent<unknown>> => {
  if (!isApiUrl(req.url)) return next(req);
  const toastService = inject(ToastService);
  const connection = inject(ConnectionService);
  const translate = inject(TranslateService);
  const tokens = inject(TokenService);
  // Only a person who had a session when the call started can lose it during
  // the call; anonymous calls never announce an expired session.
  const hadSession = tokens.hasRestoredSession() || !!tokens.getAccessToken();

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      // Existing offline/local-data UI owns disconnected navigation, including
      // network layers that report 5xx while the device is disconnected.
      if (!connection.isOnline() || !navigator.onLine) {
        return throwError(() => error);
      }
      const sessionEnded =
        hadSession && !tokens.hasRestoredSession() && !tokens.getAccessToken();
      handleError(error, req, toastService, translate, sessionEnded);
      return throwError(() => error);
    })
  );
};
