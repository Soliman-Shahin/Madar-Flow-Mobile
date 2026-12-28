import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PlanCardComponent } from './plan-card.component';

describe('plan description language', () => {
  it('uses the Arabic text for a shipped plan and the server text otherwise', () => {
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()] });
    const t = TestBed.inject(TranslateService);
    t.setTranslation('ar', { SUBSCRIPTION: { PLAN_ABOUT: { free: 'وصف' } } });
    const card = TestBed.runInInjectionContext(() => new PlanCardComponent());
    card.plan = { slug: 'free', description: 'From the server' } as any;

    t.use('en');
    expect(card.description).toBe('From the server');
    t.use('ar');
    expect(card.description).toBe('وصف');
    card.plan = { slug: 'custom', description: 'From the server' } as any;
    expect(card.description).toBe('From the server');
  });
});
