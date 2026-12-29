import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { take } from 'rxjs/operators';

@Component({
  selector: 'app-auth-callback',
  template: `
    <div
      style="display: flex; align-items: center; justify-content: center; height: 100vh; background: var(--ion-background-color, #fff);"
    >
      <div style="text-align: center;">
        <span class="mf-orbit" aria-hidden="true" style="--s: 56px; margin: 0 auto 20px;"></span>
        <p
          style="color: var(--ion-text-color, #000); font-size: 16px; margin: 0;"
        >
          Completing sign in...
        </p>
      </div>
    </div>
  `,
  standalone: true,
})
export class AuthCallbackComponent implements OnInit {
  private completed = false;
  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private authService: AuthService
  ) {}

  ngOnInit() {
    this.route.queryParams.pipe(take(1)).subscribe((params) => {
      const code = typeof params['code'] === 'string' ? params['code'] : '';
      if (code) {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname
        );
        this.authService.exchangeGoogleCode(code).subscribe({
          next: () => {
            this.completed = true;
            const next = this.authService.twoFactorChallenge()
              ? '/auth/login'
              : '/home';
            void this.router.navigateByUrl(next, { replaceUrl: true });
          },
          error: () => this.fail('auth_failed'),
        });
      } else {
        this.fail('auth_failed');
      }
    });
  }

  private fail(error: string): void {
    if (this.completed) return;
    this.completed = true;
    void this.router.navigate(['/auth/login'], {
      queryParams: { error },
      replaceUrl: true,
    });
  }
}
