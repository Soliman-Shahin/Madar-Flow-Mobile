import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { catchError, throwError } from 'rxjs';
import { isApiUrl } from '../../modules/auth/helper/authInterceptor';

/**
 * The API writes its error messages in English only. In the Arabic app the message is replaced by the
 * translation of its stable code, or removed so that each screen shows its own translated fallback.
 */
export function localizeApiError(error: HttpErrorResponse, translate: TranslateService): void {
  const lang = translate.currentLang || translate.defaultLang;
  const body = error.error?.error ?? error.error;
  if (lang !== 'ar' || typeof body?.message !== 'string' || /[\u0600-\u06FF]/.test(body.message)) return;
  const code = body.message === 'Email already used' ? 'EMAIL_USED' : body.code;
  const key = `HTTP_ERRORS.CODE.${code}`;
  const text = translate.instant(key);
  // the plan screens have no fallback of their own for a refused request
  const forbidden = error.status === 403 ? translate.instant('HTTP_ERRORS.FORBIDDEN') : undefined;
  body.message = text !== key ? text : forbidden;
  // field messages are English too; an object of counts or dates stays
  if (Array.isArray(body.details)) delete body.details;
  if (Array.isArray(body.errors)) delete body.errors;
}

/** Keep this last in the chain: every other interceptor and screen then reads the replaced message. */
export const localizeErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const translate = inject(TranslateService);
  if (!isApiUrl(req.url)) return next(req);
  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      localizeApiError(error, translate);
      return throwError(() => error);
    })
  );
};
