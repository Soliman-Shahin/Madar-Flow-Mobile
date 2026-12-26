import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { environment } from '../../../environments/environment';
import { localizeErrorInterceptor } from './localize-error.interceptor';

describe('localizeErrorInterceptor', () => {
  const message = (lang: string, body: object, status = 400): string | undefined => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [provideHttpClient(withInterceptors([localizeErrorInterceptor])), provideHttpClientTesting()],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ar', { HTTP_ERRORS: { FORBIDDEN: 'ممنوع', CODE: { EMAIL_USED: 'الإيميل مستخدم' } } });
    translate.use(lang);
    let seen: HttpErrorResponse | undefined;
    const url = `${environment.apiUrl}/x`;
    TestBed.inject(HttpClient).get(url).subscribe({ error: (e) => (seen = e) });
    TestBed.inject(HttpTestingController).expectOne(url).flush(body, { status, statusText: 'x' });
    return seen?.error.error.message;
  };

  it('replaces an English message in Arabic and leaves English as it is', () => {
    const used = () => ({ error: { code: 'CONFLICT', message: 'Email already used' } });
    expect(message('ar', used(), 409)).toBe('الإيميل مستخدم');
    expect(message('en', used(), 409)).toBe('Email already used');
  });

  it('removes a message it has no translation for, except when access is refused', () => {
    const other = () => ({ error: { code: 'SOMETHING', message: 'English text' } });
    expect(message('ar', other())).toBeUndefined();
    expect(message('ar', other(), 403)).toBe('ممنوع');
  });
});
