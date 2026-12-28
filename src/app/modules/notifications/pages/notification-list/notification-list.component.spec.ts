import { Router } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { bare, stub } from 'src/testing/bare';
import { NotificationService } from 'src/app/core/services/notification.service';
import { NotificationListComponent } from './notification-list.component';

describe('NotificationListComponent', () => {
  it('lists them, marks read and survives a failure', () => {
    const at = (days: number) => { const d = new Date(); d.setHours(12, 5, 0, 0); d.setDate(d.getDate() - days); return d; };
    const items: any[] = [{ id: 'n1', createdAt: at(0), isRead: false }, { id: 'n2', createdAt: at(1), isRead: true }, { id: 'n3', createdAt: at(400), isRead: true }];
    const fail = throwError(() => new Error());
    const service = { notifications$: new BehaviorSubject<any[]>([]), load: jasmine.createSpy().and.returnValue(of(items)), loadMore: jasmine.createSpy().and.returnValue(of(items)), markAllRead: jasmine.createSpy().and.returnValue(fail), markRead: jasmine.createSpy().and.returnValue(fail) };
    const { c } = bare(NotificationListComponent, [stub(NotificationService, service)]);
    c.ngOnInit();
    expect([c.pending.length, c.rest.map((i) => i.id)]).toEqual([0, ['n1', 'n2', 'n3']]);
    expect([c.hasUnread, c.loading, c.timeLabel(at(0)), c.timeLabel('x'), c.timeLabel(undefined)]).toEqual([true, false, '12:05 PM', '', '']);
    expect(c.timeLabel(at(400))).toContain(String(at(400).getFullYear()));
    c.markRead(items[0]); c.markRead(items[1]);
    expect(service.markRead).toHaveBeenCalledOnceWith('n1');
    c.markAllRead();
    expect(c.markAllError).toBeTrue();
    const event = { target: { complete: jasmine.createSpy() } };
    c.loadMore(event);
    service.loadMore.and.returnValue(fail);
    c.loadMore(event);
    service.load.and.returnValue(fail);
    c.load(true, event);
    expect([c.error, event.target.complete.calls.count()]).withContext('a failed refresh keeps the list').toEqual([false, 3]);
    c.notifications = [];
    c.load(true);
    expect(c.error).toBeTrue();
    expect(c.iconFor('warning' as any, 'security.login')).toBe('shield-checkmark-outline');
    expect(c.toneFor('warning' as any)).toBeTruthy();
    c.ngOnDestroy();
  });

  it('puts unread ones with something to do on top, three at most', () => {
    const note = (id: string, event: string, isRead = false, metadata?: object): any => ({ id, event, isRead, metadata, createdAt: new Date() });
    const items = [
      note('login', 'security.new_login'),
      note('seen', 'subscription.expiring', true),
      note('conflict', 'sync.conflict', false, { conflictId: 'c1', entityType: 'expense' }),
      note('broken', 'sync.conflict'),
      note('plan', 'subscription.expiring'),
      note('fail', 'sync.repeated_failure'),
    ];
    const service = { notifications$: new BehaviorSubject<any[]>([]), load: () => of(items), markRead: jasmine.createSpy().and.returnValue(of(null)) };
    const router = { navigateByUrl: jasmine.createSpy() };
    const { c } = bare(NotificationListComponent, [stub(NotificationService, service), stub(Router, router)]);
    c.ngOnInit();
    expect(c.pending.map((p) => [p.item.id, p.action.url])).toEqual([['login', '/settings/sessions'], ['conflict', '/settings/conflicts'], ['plan', '/subscription']]);
    expect(c.rest.map((i) => i.id)).toEqual(['seen', 'broken', 'fail']);
    c.act(c.pending[0].item, c.pending[0].action);
    expect(service.markRead).toHaveBeenCalledOnceWith('login');
    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/settings/sessions');
    expect(c.actionFor(items[5])?.url).toBe('/settings/sync');
    c.ngOnDestroy();
  });
});
