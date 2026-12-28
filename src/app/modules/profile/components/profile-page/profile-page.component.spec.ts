import { BehaviorSubject, of, throwError } from 'rxjs';
import { PlanService } from 'src/app/core/services/plan.service';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';
import { AlertService } from 'src/app/shared/services/alert.service';
import { bare, settle, stub } from 'src/testing/bare';
import { ProfilePageComponent } from './profile-page.component';

describe('ProfilePageComponent', () => {
  let profile$: BehaviorSubject<any>;
  let service: any;
  const saved = { username: 'Sara', email: 's@example.com', phone: '', currency: 'EGP', createdAt: '2025-03-04', avatarUrl: 'x.png',
    salary: [{ label: 'Salary', amount: 9000, accountId: 'bank' }, { label: 'Rent', amount: 500 }] };

  function open(value: any = saved) {
    profile$ = new BehaviorSubject(value);
    service = {
      profile$, getProfile: () => profile$.value, fetchProfile: () => of(value),
      updateProfile: jasmine.createSpy('update').and.callFake((p: any) => of({ ...value, ...p })),
      uploadAvatar: jasmine.createSpy('upload').and.returnValue(of({ avatarUrl: 'new.png' })),
      removeAvatar: jasmine.createSpy('remove').and.returnValue(of({})),
    };
    const x = bare(ProfilePageComponent, [stub(ProfileService, service), stub(PlanService, { currentPlan$: of(null), getMyPlan: () => Promise.resolve() })]);
    x.c.ngOnInit();
    let vm: any;
    x.c.vm$.subscribe((v) => (vm = v));
    return { ...x, vm: () => vm };
  }
  const labels = (c: ProfilePageComponent) => c.details.value.map((d: any) => d.label);

  it('saves the personal details trimmed, once per tap, and shows a failure', () => {
    const { c, toast, vm } = open();
    c.personalForm.patchValue({ username: '  Sara Ali ', phone: ' 01012345678 ' });
    c.personalForm.markAsDirty();
    expect(c.hasUnsavedChanges()).toBeTrue();
    c.savePersonal();
    expect(service.updateProfile).toHaveBeenCalledOnceWith({ username: 'Sara Ali', email: 's@example.com', phone: '01012345678' });
    expect([c.personalForm.value.username, c.isPersonalFormDirty, c.avatarInitial]).toEqual(['Sara Ali', false, 'S']);
    service.updateProfile.and.returnValue(throwError(() => new Error('x')));
    c.savePersonal();
    expect([vm().errorMessage, vm().isLoadingPersonal]).toEqual(['PROFILE.TOASTS.PERSONAL_FAILED', false]);
    c.personalForm.patchValue({ username: ' ' });
    service.updateProfile.calls.reset();
    c.savePersonal();
    expect(service.updateProfile).not.toHaveBeenCalled();
    expect(toast.presentErrorToast).toHaveBeenCalledWith('top', 'PROFILE.TOASTS.PERSONAL_INVALID');
  });

  it('takes a phone typed with Arabic digits, and shows the saved name until the new one is saved', () => {
    const { c } = open();
    c.personalForm.patchValue({ username: 'Mona', phone: '٠١٠١٢٣٤٥٦٧٨' });
    c.personalForm.markAsDirty();
    expect([c.personalForm.valid, c.avatarInitial]).toEqual([true, 'S']);
    c.savePersonal();
    expect(service.updateProfile.calls.mostRecent().args[0].phone).toBe('01012345678');
    expect(c.personalForm.value.phone).toBe('01012345678');
  });

  it('saves the income list in the order shown and keeps the account each one lands in', () => {
    const { c, toast } = open();
    expect([c.salaryTotal, c.totalSalary, c.savedSalaryTotal]).toEqual([9500, 9500, 9500]);
    const complete = jasmine.createSpy();
    c.onReorder({ detail: { from: 0, to: 0, complete } } as any);
    c.onReorder({ detail: { from: 0, to: 1, complete } } as any);
    expect(labels(c)).toEqual(['Rent', 'Salary']);
    c.addDetail();
    c.details.at(2).patchValue({ label: 'salary', amount: 1 });
    c.saveSalary(); // the same name twice
    expect(service.updateProfile).not.toHaveBeenCalled();
    c.removeDetail(c.details.at(2).value.id);
    c.saveSalary();
    expect(service.updateProfile).toHaveBeenCalledOnceWith({ currency: 'EGP', salary: [{ label: 'Rent', amount: 500 }, { label: 'Salary', amount: 9000, accountId: 'bank' }] });
    expect(toast.presentSuccessToast).toHaveBeenCalledWith('top', 'PROFILE.TOASTS.SALARY_SAVED');
  });

  it('adds a second income without a name, so it does not start as a duplicate', () => {
    const { c } = open({ ...saved, salary: [{ label: 'LEDGER.SAMPLE_SALARY', amount: 5 }] });
    c.addDetail();
    expect([labels(c), c.salaryForm.get('details')!.errors]).toEqual([['LEDGER.SAMPLE_SALARY', ''], null]);
    c.addDetail(); // two empty names are missing, not duplicated
    expect([c.salaryForm.get('details')!.errors, c.salaryForm.invalid]).toEqual([null, true]);
    c.removeDetail(c.details.at(2).value.id);
    c.details.at(1).patchValue({ label: 'Rent', amount: 1e20 });
    expect(c.salaryForm.invalid).toBeTrue();
    c.details.at(1).patchValue({ amount: 500 });
    expect(c.salaryForm.valid).toBeTrue();
  });

  it('keeps the account of an income that is renamed, also when saved twice', () => {
    const { c } = open();
    for (const name of ['Pay', 'Wage']) {
      c.details.at(0).patchValue({ label: name });
      c.saveSalary();
      expect(service.updateProfile.calls.mostRecent().args[0].salary[0]).toEqual({ label: name, amount: 9000, accountId: 'bank' });
      profile$.next({ ...profile$.value, ...service.updateProfile.calls.mostRecent().args[0] });
    }
  });

  it('does not stay loading when an income has only spaces for a name', () => {
    const { c, vm, loading } = open();
    c.details.at(0).patchValue({ label: '   ' });
    c.saveSalary();
    expect([vm().isLoadingSalary, loading()]).toEqual([false, false]);
    c.details.at(0).patchValue({ label: 'Pay' });
    c.saveSalary();
    expect(service.updateProfile).toHaveBeenCalledTimes(1);
  });

  it('never replaces what is being typed, and asks before losing it', async () => {
    const { c, confirm } = open();
    c.personalForm.patchValue({ username: 'Typing' });
    c.personalForm.markAsDirty();
    profile$.next({ ...saved, username: 'Server' });
    expect(c.personalForm.value.username).toBe('Typing');
    const alerts = { showConfirm: confirm } as unknown as AlertService;
    confirm.and.resolveTo(false);
    expect(await c.confirmLeave(alerts)).toBeFalse();
    confirm.and.resolveTo(true);
    expect(await c.confirmLeave(alerts)).toBeTrue();
    expect(c.personalForm.value.username).toBe('Server');
    expect(await c.confirmLeave(alerts)).toBeTrue();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('says what is missing from the profile', () => {
    const { c } = open();
    expect([c.profileCompletion, c.missingProfileItems, c.getMemberSince()]).toEqual([80, ['PROFILE.COMPLETION.ADD_PHONE'], 'Mar 2025']);
    // the next-step row opens where that item is filled in
    c.completeProfile('PROFILE.COMPLETION.ADD_PHONE');
    expect(c.editing).toEqual({ personal: true, salary: false });
    c.completeProfile('PROFILE.COMPLETION.ADD_SALARY');
    expect(c.editing.salary).toBeTrue();
    // an income with an amount counts wherever it is in the list
    profile$.next({ ...saved, salary: [{ label: 'Salary', amount: 0 }, { label: 'Rent', amount: 500 }] });
    expect(c.profileCompletion).toBe(80);
    profile$.next(null);
    expect([c.profileCompletion, c.avatarUrl, c.details.length, c.getMemberSince()]).toEqual([0, null, 1, '']);
  });

  it('crops the chosen picture and uploads it; refuses other files', async () => {
    const { c, toast, vm } = open();
    const pick = async (file: File) => { const input = { files: [file], value: 'x' }; await c.onAvatarSelected({ target: input } as any); return input; };
    await pick(new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    await pick(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'a.png', { type: 'image/png' }));
    await pick(new File(['not an image'], 'a.png', { type: 'image/png' }));
    expect(toast.presentErrorToast.calls.allArgs().map((a: any[]) => a[1])).toEqual(['PROFILE.TOASTS.INVALID_FILE_TYPE', 'PROFILE.TOASTS.FILE_TOO_LARGE', 'PROFILE.TOASTS.AVATAR_PROCESSING_FAILED']);
    expect(c.cropEditorOpen).toBeFalse();
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 200 });
    canvas.getContext('2d')!.fillRect(390, 0, 10, 200); // the rest is see-through
    const png = new File([await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!)))], 'a.png', { type: 'image/png' });
    expect((await pick(png)).value).toBe('');
    expect(c.cropEditorOpen).toBeTrue();
    const surface = Object.assign(document.createElement('canvas'), { width: 280, height: 280 });
    document.body.append(surface);
    c.cropCanvasRef = { nativeElement: surface };
    spyOn(surface, 'setPointerCapture');
    const at = (clientX: number) => ({ currentTarget: surface, pointerId: 1, clientX, clientY: 0 }) as any;
    c.onCropZoom({ target: { value: '9' } } as any);
    expect(c.cropZoom).toBe(3);
    c.onCropPointerDown(at(0));
    c.onCropPointerMove(at(9999)); // cannot be dragged off the picture
    expect((c as any).cropPanX).toBeCloseTo((560 * 3 - 280) / 2, 5);
    c.onCropPointerUp(at(9999));
    surface.remove();
    await c.confirmAvatarCrop();
    const sent: File = service.uploadAvatar.calls.mostRecent().args[0];
    expect(sent.type).toBe('image/jpeg');
    const seen = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }).getContext('2d')!;
    seen.drawImage(await createImageBitmap(sent), 0, 0);
    expect(Math.min(...seen.getImageData(256, 256, 1, 1).data)).toBeGreaterThan(250); // white, not black
    expect([c.avatarUrl, c.cropEditorOpen, vm().isLoadingAvatar]).toEqual(['new.png', false, false]);
    await pick(png);
    c.cancelAvatarCrop();
    await c.confirmAvatarCrop();
    expect(service.uploadAvatar).toHaveBeenCalledTimes(1);
  });

  it('removes the picture only after a yes', async () => {
    const { c, sheet, confirm, vm } = open();
    confirm.and.resolveTo(false);
    sheet.answers = [{ press: 'PROFILE.REMOVE_AVATAR' }, { press: 'PROFILE.CHANGE_AVATAR' }];
    await c.openAvatarActions();
    await settle();
    expect(service.removeAvatar).not.toHaveBeenCalled();
    await c.openAvatarActions();
    confirm.and.resolveTo(true);
    service.removeAvatar.and.returnValue(of(null));
    await c.removeAvatar();
    expect([c.avatarUrl, vm().errorMessage]).toEqual(['x.png', 'PROFILE.TOASTS.AVATAR_REMOVE_FAILED']);
    service.removeAvatar.and.returnValue(of({}));
    await c.removeAvatar();
    expect(c.avatarUrl).toBeNull();
  });
});
