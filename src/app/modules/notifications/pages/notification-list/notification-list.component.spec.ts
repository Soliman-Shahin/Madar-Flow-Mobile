import { BehaviorSubject, of, throwError } from 'rxjs';
import { bare, stub } from 'src/testing/bare';
import { NotificationService } from 'src/app/core/services/notification.service';
import { NotificationListComponent } from './notification-list.component';

describe('NotificationListComponent', () => {
  it('groups by day, marks read and survives a failure', () => {
    const at = (days: number) => { const d = new Date(); d.setHours(12, 5, 0, 0); d.setDate(d.getDate() - days); return d; };
    const items: any[] = [{ id: 'n1', createdAt: at(0), isRead: false }, { id: 'n2', createdAt: at(1), isRead: true }, { id: 'n3', createdAt: at(400), isRead: true }];
    const fail = throwError(() => new Error());
    const service = { notifications$: new BehaviorSubject<any[]>([]), load: jasmine.createSpy().and.returnValue(of(items)), loadMore: jasmine.createSpy().and.returnValue(of(items)), markAllRead: jasmine.createSpy().and.returnValue(fail), markRead: jasmine.createSpy().and.returnValue(fail) };
    const { c } = bare(NotificationListComponent, [stub(NotificationService, service)]);
    c.ngOnInit();
    expect(c.groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([['TODAY', ['n1']], ['YESTERDAY', ['n2']], ['EARLIER', ['n3']]]);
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
});
