import { Dialog } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { ProfileService } from './core/profile.service';
import { ThemeService } from './core/theme.service';
import { ProfileDialog } from './shared/profile-dialog';
import { PinLogo } from './shared/pin-logo';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, PinLogo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="topbar">
      <a class="brand" routerLink="/" aria-label="Pinwall, your boards">
        <app-pin-logo />
        <span class="wordmark">pinwall</span>
      </a>
      <span class="tagline mono">peer to peer · offline · no accounts</span>
      <div class="actions">
        <button
          type="button"
          class="btn small me"
          (click)="editProfile()"
          [attr.aria-label]="'You appear as ' + profile.profile().name + '. Change name or colour'"
        >
          <span class="dot" [style.background]="profile.profile().color" aria-hidden="true"></span>
          <span class="me-name">{{ profile.profile().name }}</span>
        </button>
        <button
          type="button"
          class="btn small icon"
          (click)="theme.toggle()"
          [attr.aria-label]="
            theme.theme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
          "
        >
          <span aria-hidden="true">{{ theme.theme() === 'dark' ? '☀' : '☾' }}</span>
        </button>
      </div>
    </header>
    <router-outlet />
    <footer class="foot mono">
      <span>Boards live in your browser and travel peer to peer, end-to-end encrypted.</span>
      <a href="https://github.com/Ash-oezstzzf/pinwall" rel="noopener noreferrer" target="_blank"
        >Source on GitHub (MIT)</a
      >
    </footer>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100vh;
    }
    .skip-link {
      position: absolute;
      left: 1rem;
      top: -4rem;
      z-index: 10;
      padding: 0.5rem 0.8rem;
      border: 2px solid var(--line);
      background: var(--surface);
      font-weight: 700;
    }
    .skip-link:focus {
      top: 0.75rem;
    }
    .topbar {
      display: flex;
      align-items: center;
      gap: 1rem;
      padding: 0.7rem clamp(1rem, 3vw, 2rem);
      border-bottom: 2.5px solid var(--line);
      background: var(--paper);
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      text-decoration: none;
    }
    .wordmark {
      font-size: 1.55rem;
      font-weight: 700;
      letter-spacing: -0.04em;
    }
    .tagline {
      font-size: 0.78rem;
      color: var(--ink-soft);
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      margin-left: auto;
    }
    .dot {
      width: 14px;
      height: 14px;
      border: 2px solid var(--line);
      border-radius: 50%;
      flex: none;
    }
    .me-name {
      max-width: 14ch;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .foot {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.5rem 1.5rem;
      margin-top: auto;
      padding: 1rem clamp(1rem, 3vw, 2rem);
      border-top: 2px dashed var(--line-soft);
      font-size: 0.78rem;
      color: var(--ink-soft);
    }
    @media (max-width: 720px) {
      .tagline {
        display: none;
      }
    }
    @media (max-width: 420px) {
      .me-name {
        display: none;
      }
      .wordmark {
        font-size: 1.3rem;
      }
    }
  `,
})
export class App {
  protected readonly theme = inject(ThemeService);
  protected readonly profile = inject(ProfileService);
  private readonly dialog = inject(Dialog);

  editProfile(): void {
    this.dialog.open(ProfileDialog, {
      ariaLabelledBy: 'profile-title',
      autoFocus: 'first-tabbable',
    });
  }
}
