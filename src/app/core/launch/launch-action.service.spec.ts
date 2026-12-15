import { TestBed } from '@angular/core/testing';
import { TokenService } from 'src/app/modules/auth/services';
import { QuickAddService } from 'src/app/shared/services/quick-add.service';
import { LaunchActionService } from './launch-action.service';
import { parseAddUrl, parseLaunchKind } from './launch-action';

describe('parseLaunchKind', () => {
  it('knows the three buttons of the widget and nothing else', () => {
    expect(parseLaunchKind('expense')).toBe('expense');
    expect(parseLaunchKind('income')).toBe('income');
    expect(parseLaunchKind('scan')).toBe('scan');
    expect(parseLaunchKind('delete-everything')).toBeNull();
    expect(parseLaunchKind(undefined)).toBeNull();
    expect(parseLaunchKind(3)).toBeNull();
  });
});

describe('parseAddUrl', () => {
  it('reads the three widget buttons from their address', () => {
    expect(parseAddUrl('madarflow://add?kind=expense')).toBe('expense');
    expect(parseAddUrl('madarflow://add?kind=income')).toBe('income');
    expect(parseAddUrl('madarflow://add?kind=scan')).toBe('scan');
  });

  it('ignores anything else', () => {
    expect(parseAddUrl('madarflow://add?kind=delete')).toBeNull();
    expect(parseAddUrl('madarflow://add')).toBeNull();
    expect(parseAddUrl('madarflow://capture?kind=expense')).toBeNull();
    expect(parseAddUrl('https://add?kind=expense')).toBeNull();
    expect(parseAddUrl('nonsense')).toBeNull();
    expect(parseAddUrl(undefined)).toBeNull();
  });
});

describe('LaunchActionService', () => {
  let opened: (string | undefined)[];
  let signedIn: boolean;
  let service: LaunchActionService;

  beforeEach(() => {
    opened = [];
    signedIn = true;
    TestBed.configureTestingModule({
      providers: [
        { provide: QuickAddService, useValue: { requestAdd: async (start?: string) => void opened.push(start) } },
        { provide: TokenService, useValue: { isBiometricUnlockRequired: () => false, getUserId: () => (signedIn ? 'u1' : null) } },
      ],
    });
    service = TestBed.inject(LaunchActionService);
  });

  it('opens the form for a signed-in person, once', async () => {
    await service.accept('income');
    await service.tryRun();
    expect(opened).toEqual(['income']);
  });

  it('ignores a request that is not one of the widget buttons', async () => {
    await service.accept('transfer-all-money');
    expect(opened).toEqual([]);
  });

  it('waits while the app lock is up and opens the form after the unlock, not before', async () => {
    service.setLocked(true);
    await service.accept('scan');
    expect(opened).toEqual([]);
    service.setLocked(false);
    await Promise.resolve();
    expect(opened).toEqual(['scan']);
  });

  it('waits for the sign-in, and drops the request when the person signs out', async () => {
    signedIn = false;
    await service.accept('expense');
    expect(opened).toEqual([]);
    service.clear();
    signedIn = true;
    await service.tryRun();
    expect(opened).toEqual([]);
  });
});
