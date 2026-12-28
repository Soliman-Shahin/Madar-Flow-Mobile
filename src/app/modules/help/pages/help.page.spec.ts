import { signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AppSettingsService } from 'src/app/core/services/app-settings.service';
import { AppVersionService } from 'src/app/core/services/app-version.service';
import { bare, stub } from 'src/testing/bare';
import { HelpPageComponent } from './help.page';

describe('HelpPageComponent', () => {
  it('opens in the language already in use', () => {
    const settings = { support: signal({ hours: { ar: 'يوميًا', en: 'Daily' } }), faq: signal([{ question: { ar: 'سؤال', en: 'Question' }, answer: { ar: 'إجابة', en: 'Answer' } }]) };
    const { c } = bare(HelpPageComponent, [
      stub(AppSettingsService, settings), stub(AppVersionService),
      stub(TranslateService, { currentLang: 'ar', onLangChange: of() }),
    ]);
    expect([c.support().hours, c.faqs()[0].question, c.faqs()[0].answer]).toEqual(['يوميًا', 'سؤال', 'إجابة']);
  });
});
