import { ActivatedRoute } from '@angular/router';
import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { PlanService } from 'src/app/core/services/plan.service';
import { StorePurchasesService } from 'src/app/core/services/store-purchases.service';
import { bare, stub } from 'src/testing/bare';
import { SubscriptionPage } from './subscription.page';

describe('SubscriptionPage', () => {
  const free: any = { slug: 'free', name: 'Free', order: 0 };
  const pro: any = { slug: 'pro', name: 'Pro', order: 1 };
  let plans: any; let store: any; let mine: any;
  function open(params: any = {}) {
    mine = { context: { planSlug: 'free' }, upgradeAvailable: true };
    plans = { getAvailablePlans: jasmine.createSpy().and.resolveTo([free, pro]), getMyPlan: jasmine.createSpy().and.callFake(async () => mine), upgradePlan: jasmine.createSpy().and.resolveTo() };
    store = { isAvailable: () => true, loadPackages: async () => ['p'], packagesFor: () => ['p'], purchase: jasmine.createSpy(), restore: jasmine.createSpy() };
    const x = bare(SubscriptionPage, [stub(PlanService, plans), stub(StorePurchasesService, store), stub(ActivatedRoute, { queryParams: of(params) })]);
    void x.c.ngOnInit();
    flushMicrotasks();
    const said = () => x.toast.show.calls.mostRecent()?.args[0].message;
    return { ...x, said };
  }

  it('says why the person was sent here', fakeAsync(() => {
    for (const [reason, message] of [['limit_reached', 'SUBSCRIPTION.LIMIT_REACHED_MSG'], ['limit_exceeded', 'SUBSCRIPTION.LIMIT_REACHED_MSG'], ['permission_denied', 'SUBSCRIPTION.FEATURE_LOCKED_MSG'], ['expired', 'SUBSCRIPTION.PLAN_EXPIRED']]) {
      const { said } = open({ reason });
      tick(500);
      expect(said()).withContext(reason).toBe(message);
      TestBed.resetTestingModule();
    }
  }));

  it('changes the plan once, and refuses what the server does not sell', fakeAsync(() => {
    const { c, said, router } = open({ from: 'settings' });
    expect([c.isCurrentPlan(free), c.isLowerPlan(free), c.storeMode, c.packagesFor(pro).length, !!c.getPlanColor(pro.slug)]).toEqual([true, false, true, 1, true]);
    const upgrade = (p: any) => { void c.onUpgrade(p); flushMicrotasks(); return said(); };
    mine = { context: { planSlug: 'pro' }, upgradeAvailable: true };
    void c.onUpgrade(pro); void c.onUpgrade(pro);
    flushMicrotasks();
    expect(plans.upgradePlan).toHaveBeenCalledOnceWith('pro');
    expect([said(), c.isLowerPlan(free)]).toEqual(['SUBSCRIPTION.UPGRADE_SUCCESS', true]);
    expect(upgrade(free)).toBe('SUBSCRIPTION.DOWNGRADE_CONTACT_SUPPORT');
    expect(upgrade(pro)).toBe('SUBSCRIPTION.ALREADY_ON_PLAN');
    plans.upgradePlan.and.rejectWith(new Error());
    expect(upgrade({ slug: 'other' })).toBe('SUBSCRIPTION.UPGRADE_FAILED');
    c.currentPlan = { ...mine, upgradeAvailable: false };
    expect(upgrade({ slug: 'other' })).toBe('SUBSCRIPTION.UPGRADE_UNAVAILABLE');
    expect(c.orderedPlans.map((p): string => p.slug)).toEqual(['pro', 'free']);
    c.goBack();
    expect(router.navigate).toHaveBeenCalledWith(['/settings']);
    c.segmentChanged({ detail: { value: 'usage' } });
    expect(c.selectedSegment).toBe('usage');
  }));

  it('reports each end of a purchase and a restore', fakeAsync(() => {
    const { c, said, toast } = open();
    for (const [outcome, message] of [['pending', 'SUBSCRIPTION.PURCHASE_PENDING'], ['failed', 'SUBSCRIPTION.PURCHASE_FAILED'], ['active', 'SUBSCRIPTION.UPGRADE_SUCCESS']]) {
      store.purchase.and.resolveTo(outcome);
      void c.onPurchase(pro, 'p' as any);
      flushMicrotasks();
      expect(said()).withContext(outcome).toBe(message);
    }
    const count = toast.show.calls.count();
    store.purchase.and.resolveTo('cancelled');
    void c.onPurchase(pro, 'p' as any);
    flushMicrotasks();
    expect([toast.show.calls.count(), c.isChangingPlan]).toEqual([count, false]);
    for (const [outcome, message] of [['restored', 'SUBSCRIPTION.RESTORE_DONE'], ['nothing', 'SUBSCRIPTION.RESTORE_NONE'], ['failed', 'SUBSCRIPTION.RESTORE_FAILED']]) {
      store.restore.and.resolveTo(outcome);
      void c.onRestore();
      flushMicrotasks();
      expect(said()).withContext(outcome).toBe(message);
    }
    plans.getMyPlan.and.rejectWith(new Error());
    let drawn = true;
    spyOn((c as any).changeDetectorRef, 'markForCheck').and.callFake(() => { drawn = c.isLoading; });
    void c.loadData();
    flushMicrotasks();
    expect([c.loadError, c.isLoading, said()]).toEqual([true, false, 'SUBSCRIPTION.LOAD_FAILED']);
    expect(drawn).withContext('still loading on screen').toBeFalse();
  }));
});
