import { firstValueFrom, throwError } from 'rxjs';
import { CategoryService } from './categories.service';

it('keeps the id it sent, so a lost answer does not make a second category', async () => {
  const service = Object.create(CategoryService.prototype) as any;
  const sent: any[] = [];
  const saved: any[] = [];
  service.connectionService = { isOnline: () => true };
  service.apiService = {
    post: (_path: string, body: any) => {
      sent.push(body);
      return throwError(() => ({ status: 0 }));
    },
  };
  service._saveOffline = (type: string, data: any) => {
    saved.push({ type, data });
    return [data];
  };

  await firstValueFrom(service.createCategoryWithPayload({ title: 'a' }));

  const id = sent[0]._clientId;
  expect(id).toMatch(/^offline_/);
  expect(saved).toEqual([{ type: 'CREATE', data: { title: 'a', _id: id, _clientId: id } }]);
});
