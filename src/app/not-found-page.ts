import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="main" class="lost">
      <p class="tape">404</p>
      <h1>This page fell off the wall.</h1>
      <p>
        Board links look like <span class="mono">/b/…#key</span>. Check that the whole link was
        copied.
      </p>
      <a class="btn primary" routerLink="/">Back to your boards</a>
    </main>
  `,
  styles: `
    .lost {
      max-width: 560px;
      margin: 12vh auto;
      padding: 0 1.25rem;
      display: grid;
      gap: 1rem;
      justify-items: start;
    }
    h1 {
      font-size: clamp(2rem, 6vw, 3rem);
    }
    p {
      margin: 0;
      color: var(--ink-soft);
    }
  `,
})
export class NotFoundPage {}
