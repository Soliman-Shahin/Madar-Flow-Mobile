import { fakeAsync, tick } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { ExpenseService } from 'src/app/core/services/expense.service';
import { PlanService } from 'src/app/core/services/plan.service';
import { CategoryService } from 'src/app/modules/categories/services';
import { bare, settle, stub } from 'src/testing/bare';
import { AddCategoryComponent } from '../add-category/add-category.component';
import { CategoriesComponent } from './categories.component';
import { ProfileService } from 'src/app/modules/profile/services/profile.service';

describe('CategoriesComponent', () => {
  let list: any[];
  let service: any;
  let plan: any;
  let reconciled: Subject<void>;

  function open() {
    list = Array.from({ length: 25 }, (_, i) => ({ _id: `c${i}`, title: `Cat ${i}`, type: i % 2 ? 'income' : 'outcome' }));
    reconciled = new Subject();
    service = {
      // the way the server answers: never more than the limit it was asked for
      getCategories: jasmine.createSpy('get').and.callFake((p: any) => {
        const data = list.slice(p.skip, p.skip + p.limit);
        return of({ data, total: data.length });
      }),
      updateOrder: jasmine.createSpy('order').and.returnValue(of(undefined)),
      deleteCategory: jasmine.createSpy('delete').and.callFake(() => of({})),
    };
    plan = { currentPlan$: of({ usage: { categories: { used: 25, limit: null, percentage: 0 } } }), canAddCategory: () => true };
    const x = bare(CategoriesComponent, [
      stub(CategoryService, service), stub(PlanService, plan),
      stub(ExpenseService, { expenseReconciled$: reconciled, getCategoryUsage: () => of({ counts: { c1: 2 }, expenses: [] }) }),
      stub(ProfileService, { getProfile: () => ({ currency: 'EGP' }) }),
    ]);
    x.c.ngOnInit();
    return x;
  }
  const shown = (c: CategoriesComponent) => { let r: any; c.response$.subscribe((v) => (r = v)).unsubscribe(); return r.data.map((x: any) => x._id); };
  const asked = () => service.getCategories.calls.mostRecent().args[0];

  it('shows every category, not only the first ten, and once each after coming back', () => {
    const { c } = open();
    expect(shown(c).length).toBe(25);
    c.ionViewWillEnter();
    c.ionViewWillEnter();
    expect(shown(c).length).toBe(25);
    reconciled.next();
    expect([c.usageCount('c1'), c.usageCount('c2'), c.usageCount(undefined)]).toEqual([2, 0, 0]);
    expect([1, 2, 3, 31].map((n) => c.usageLabelKey(n))).toEqual(['CATEGORIES.USAGE_ONE', 'CATEGORIES.USAGE_TWO', 'CATEGORIES.USAGE_OTHER', 'CATEGORIES.USAGE_MANY']);
  });

  it('splits the month by category, and not over a filtered list', () => {
    const { c } = open();
    const at = new Date().toISOString();
    const month = c.monthSummary(list, [{ category: 'c0', amount: 30, date: at }, { category: 'c2', amount: 10, date: at }, { category: 'c1', amount: 99, date: at }])!;
    expect([month.total, month.share('c0'), month.parts.map((p) => p.id)]).toEqual([40, 75, ['c0', 'c2']]); // c1 is income
    const gone = { _id: 'gone', type: 'outcome' };
    expect(c.monthSummary(list, [{ category: 'c0', amount: 30, date: at }, { category: gone, amount: 10, date: at }])!.parts).toEqual([{ id: 'c0', value: 30, color: null }, { id: 'gone', value: 10, color: null }]);
    c.activeType = 'outcome';
    expect(c.monthSummary(list, [{ category: 'c0', amount: 5, date: at }])!.total).toBe(5);
    c.activeType = 'income';
    expect(c.monthSummary(list, [{ category: 'c0', amount: 5, date: at }])).toBeNull();
  });

  it('keeps the search and the type through a refresh, and clears both', fakeAsync(() => {
    const { c } = open();
    c.toggleReorder();
    c.filter({ target: { value: ' Food ' } });
    c.filterByType({ detail: { value: 'income' } });
    expect(c.reorderMode).toBeFalse(); // saving the order of a filtered list would shuffle the rest
    c.doRefresh({ target: { complete: () => undefined } } as any);
    tick(600);
    expect([asked().q, asked().type]).toEqual(['food', 'income']);
    c.filterByType({ detail: { value: 'all' } });
    expect([c.activeType, asked().type]).toEqual(['all', undefined]);
    c.clearFilters();
    expect([asked().q, c.hasActiveFilters()]).toEqual([undefined, false]);
  }));

  it('saves the new order of the whole list, and goes back when the server refuses', () => {
    const { c, toast } = open();
    const complete = jasmine.createSpy();
    c.handleReorder({ detail: { from: 0, to: 2, complete } } as any);
    const sent = service.updateOrder.calls.mostRecent().args[0];
    expect(sent.length).toBe(25);
    expect(sent.slice(0, 3)).toEqual([{ categoryId: 'c1', order: 0 }, { categoryId: 'c2', order: 1 }, { categoryId: 'c0', order: 2 }]);
    expect(complete).toHaveBeenCalled();
    service.updateOrder.and.returnValue(throwError(() => new Error('offline')));
    c.handleReorder({ detail: { from: 0, to: 1, complete } } as any);
    expect(toast.presentErrorToast).toHaveBeenCalled();
    expect(shown(c).slice(0, 2)).toEqual(['c0', 'c1']);
  });

  it('edits and deletes the category whose menu was opened', async () => {
    const { c, sheet, router, toast } = open();
    sheet.answers = [{ press: 'CATEGORY.EDIT' }, { press: 'COMMON.DELETE' }];
    await c.presentActionSheet(list[3]);
    expect(router.navigate).toHaveBeenCalledWith(['/categories/edit', 'c3']);
    await c.presentActionSheet(list[4]);
    await settle();
    await settle();
    expect(service.deleteCategory).toHaveBeenCalledOnceWith('c4');
    expect(shown(c)).not.toContain('c4');
    expect(toast.presentSuccessToast).toHaveBeenCalled();
    service.deleteCategory.and.returnValue(throwError(() => new Error('in use')));
    c.deleteCategory('c5');
    expect(shown(c)).toContain('c5');
  });

  it('opens the form, or the plans when the limit is reached', () => {
    const { c, router } = open();
    c.navigateToAdd();
    expect(router.navigate).toHaveBeenCalledWith(['/categories/create']);
    plan.canAddCategory = () => false;
    c.ionViewWillEnter();
    c.navigateToAdd();
    expect(router.navigate.calls.mostRecent().args[0]).toEqual(['/subscription']);
  });
});

describe('AddCategoryComponent', () => {
  let service: any;
  function open(id?: string) {
    service = {
      createCategory: jasmine.createSpy('create').and.returnValue(of({})),
      updateCategory: jasmine.createSpy('update').and.returnValue(of({})),
      getCategory: jasmine.createSpy('get').and.returnValue(of({ title: 'Old', icon: 'cart', color: '#1', type: 'income' })),
    };
    const x = bare(AddCategoryComponent, [stub(CategoryService, service)]);
    (x.c as any).activatedRoute.params = of(id ? { id } : {});
    x.c.ngOnInit();
    return x;
  }

  it('creates one category, also when tapped again while the page is closing', fakeAsync(() => {
    const { c, router } = open();
    c.addCategory();
    expect(service.createCategory).not.toHaveBeenCalled(); // no title yet
    c.categoryForm.patchValue({ title: '  Food ' });
    c.selectColor('#abc');
    c.selectIcon('cart');
    c.addCategory();
    tick(500);
    c.addCategory();
    expect(service.createCategory).toHaveBeenCalledOnceWith({ title: 'Food', color: '#abc', icon: 'cart', type: 'outcome' });
    tick(2000);
    expect(router.navigate).toHaveBeenCalledWith(['/categories/list']);
  }));

  it('says why a category was refused and lets the person try again', fakeAsync(() => {
    const { c } = open();
    let vm: any; c.vm$.subscribe((v) => (vm = v));
    c.categoryForm.patchValue({ title: 'Food' });
    service.createCategory.and.returnValue(throwError(() => ({ status: 500 })));
    c.addCategory();
    expect(vm).toEqual({ isLoading: false, errorMessage: 'COMMON.ERRORS.DEFAULT' });
    c.addCategory();
    expect(service.createCategory).toHaveBeenCalledTimes(2);
    tick(2000);
  }));

  it('edits: nothing is sent until something changed, and a late load does not undo typing', fakeAsync(() => {
    const { c, router } = open('c9');
    expect(c.categoryForm.value.title).toBe('Old');
    c.updateCategory();
    expect(service.updateCategory).not.toHaveBeenCalled();
    c.selectColor('#fff');
    c.loadCategory();
    expect(c.categoryForm.value.color).toBe('#fff');
    service.updateCategory.and.returnValue(throwError(() => new Error('x')));
    c.updateCategory();
    expect(router.navigate).not.toHaveBeenCalled();
    service.updateCategory.and.returnValue(of({}));
    c.updateCategory();
    expect(service.updateCategory).toHaveBeenCalledWith('c9', { title: 'Old', icon: 'cart', color: '#fff', type: 'income' });
    expect(router.navigate).toHaveBeenCalledWith(['/categories/list']);
    tick(300);
  }));
});
