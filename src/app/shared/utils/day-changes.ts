import { Observable, distinctUntilChanged, fromEvent, map, skip, startWith } from 'rxjs';
import { localDateKey } from './ledger-day.util';

/** Emits when the app is opened again on another day than the one it was left on. */
export function dayChanges(): Observable<string> {
  return fromEvent(document, 'visibilitychange').pipe(
    startWith(null),
    map(() => localDateKey(new Date())),
    distinctUntilChanged(),
    skip(1)
  );
}
