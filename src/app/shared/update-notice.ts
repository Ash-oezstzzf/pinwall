import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  InjectionToken,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';

/** Reloads the page; a token so tests can replace it. */
export const RELOAD_PAGE = new InjectionToken<() => void>('RELOAD_PAGE', {
  factory: () => {
    const location = inject(DOCUMENT).location;
    return () => location.reload();
  },
});

/** How often an open tab asks the server for a newer version. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000;

/**
 * Pinwall works offline, so the service worker keeps serving the copy it saved. A new version
 * downloads in the background but only starts once every tab is closed, and nothing said so.
 * This notice appears as soon as a new version is ready; Reload switches to it. Boards live in
 * IndexedDB, so reloading loses nothing.
 */
@Component({
  selector: 'app-update-notice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The live region is always there (so the message is announced); the card only once ready.
  template: `
    <div role="status" aria-live="polite">
      @if (ready()) {
        <div class="card">
          <span>A new version of Pinwall is ready.</span>
          <button type="button" class="btn small primary" (click)="reload()">Reload</button>
          <button
            type="button"
            class="btn small icon"
            (click)="ready.set(false)"
            aria-label="Dismiss: keep using this version for now"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .card {
      position: fixed;
      left: 50%;
      bottom: max(1rem, env(safe-area-inset-bottom));
      z-index: 70;
      transform: translateX(-50%);
      width: max-content;
      max-width: calc(100vw - 2rem);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 0.75rem;
      padding: 0.6rem 0.75rem 0.6rem 1rem;
      border: 2.5px solid var(--line);
      border-radius: 12px;
      background: var(--surface);
      color: var(--ink);
      box-shadow: 4px 4px 0 var(--line);
      font-weight: 600;
    }
  `,
})
export class UpdateNotice {
  private readonly updates = inject(SwUpdate);
  private readonly document = inject(DOCUMENT);
  private readonly reloadPage = inject(RELOAD_PAGE);
  readonly ready = signal(false);

  constructor() {
    if (!this.updates.isEnabled) return;
    const destroyRef = inject(DestroyRef);
    this.updates.versionUpdates
      .pipe(
        filter((event) => event.type === 'VERSION_READY'),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe(() => this.ready.set(true));
    // The saved copy is broken (its files are gone from the server): only a reload recovers.
    this.updates.unrecoverable
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.reloadPage());

    // Ask again when the user comes back to the tab and every half hour while it stays open,
    // so a phone that keeps Pinwall open for days still finds out.
    const check = () => void this.updates.checkForUpdate().catch(() => undefined);
    const onVisible = () => {
      if (this.document.visibilityState === 'visible') check();
    };
    this.document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, UPDATE_CHECK_MS);
    destroyRef.onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    });
  }

  async reload(): Promise<void> {
    try {
      await this.updates.activateUpdate();
    } finally {
      this.reloadPage();
    }
  }
}
