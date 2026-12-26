import { AfterViewInit, DestroyRef, Directive, ElementRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';

/** Ionic names the input inside every search bar "search text" in English and takes no other label. */
@Directive({ selector: 'ion-searchbar', standalone: true })
export class SearchLabelDirective implements AfterViewInit {
  private readonly host = inject<ElementRef<HTMLIonSearchbarElement>>(ElementRef);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  ngAfterViewInit(): void {
    this.translate
      .stream('SEARCH')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(async (label: string) => {
        const input = await this.host.nativeElement.getInputElement?.();
        input?.setAttribute('aria-label', label);
      });
  }
}
