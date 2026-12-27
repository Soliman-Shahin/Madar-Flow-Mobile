import { dayChanges } from './day-changes';

describe('dayChanges', () => {
  afterEach(() => jasmine.clock().uninstall());

  it('tells once when the app is opened on another day', () => {
    jasmine.clock().install().mockDate(new Date(2026, 11, 31, 23, 50));
    const reopen = () => document.dispatchEvent(new Event('visibilitychange'));
    const days: string[] = [];
    const sub = dayChanges().subscribe((d) => days.push(d));
    reopen();
    expect(days).toEqual([]);
    jasmine.clock().mockDate(new Date(2027, 0, 1, 0, 5));
    reopen();
    reopen();
    sub.unsubscribe();
    expect(days).toEqual(['2027-01-01']);
  });
});
