import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NotificationTextPipe } from './notification-text.pipe';

describe('NotificationTextPipe', () => {
  let pipe: NotificationTextPipe;
  let translate: TranslateService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()] });
    translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      NOTIFICATION_TEXT: {
        SESSION_LIMIT_TITLE: 'Signed out on another device',
        SESSION_LIMIT_MESSAGE: '{{devices}} signed out; plan allows {{max}}.',
      },
    });
    translate.use('en');
    pipe = TestBed.runInInjectionContext(() => new NotificationTextPipe());
  });

  it('translates the session-limit notice and fills it from metadata', () => {
    const item = {
      title: 'server title',
      message: 'server message',
      event: 'security.session_limit',
      metadata: { endedDevices: ['Laptop', 'Phone'], maxDevices: 1 },
    };
    expect(pipe.transform(item, 'title')).toBe('Signed out on another device');
    expect(pipe.transform(item, 'message')).toBe(
      'Laptop, Phone signed out; plan allows 1.'
    );
  });

  it('keeps the server text for events it does not know', () => {
    const item = { title: 'Hello', message: 'Broadcast', event: 'general.admin_broadcast' };
    expect(pipe.transform(item, 'title')).toBe('Hello');
    expect(pipe.transform(item, 'message')).toBe('Broadcast');
  });

  it('says when the plan ends, and keeps the server text without a date', () => {
    translate.setTranslation('en', { NOTIFICATION_TEXT: { PLAN_EXPIRING_MESSAGE: 'Ends on {{date}}.' } }, true);
    const item = { title: 't', message: 'Expires in 7 days.', event: 'subscription.expiring', metadata: { expiresAt: '2027-01-07T12:00:00.000Z' } };
    expect(pipe.transform(item, 'message')).toBe('Ends on Jan 7, 2027.');
    expect(pipe.transform({ ...item, metadata: {} }, 'message')).toBe('Expires in 7 days.');
  });

  it('keeps the server text when a translation is missing', () => {
    const item = { title: 'Server login', message: 'Server msg', event: 'security.new_login' };
    expect(pipe.transform(item, 'title')).toBe('Server login');
  });
});
