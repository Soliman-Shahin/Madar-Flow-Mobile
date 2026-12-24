import { Permission } from '../../../../shared/models/plan.model';
import { PlanCardComponent } from './plan-card.component';

describe('PlanCardComponent', () => {
  it('does not sell Google Drive backup, which the app no longer has', () => {
    const card = new PlanCardComponent();
    card.plan = { features: [Permission.BACKUP_LOCAL, Permission.BACKUP_GDRIVE] } as never;
    expect(card.features).toEqual([Permission.BACKUP_LOCAL]);
  });
});
