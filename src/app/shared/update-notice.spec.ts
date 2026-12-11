import { TestBed } from '@angular/core/testing';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RELOAD_PAGE, UpdateNotice } from './update-notice';

function setup(enabled = true) {
  const versionUpdates = new Subject<VersionEvent>();
  const unrecoverable = new Subject<{ type: 'UNRECOVERABLE_STATE'; reason: string }>();
  const updates = {
    isEnabled: enabled,
    versionUpdates,
    unrecoverable,
    checkForUpdate: vi.fn().mockResolvedValue(false),
    activateUpdate: vi.fn().mockResolvedValue(true),
  };
  const reload = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      { provide: SwUpdate, useValue: updates },
      { provide: RELOAD_PAGE, useValue: reload },
    ],
  });
  const fixture = TestBed.createComponent(UpdateNotice);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, updates, versionUpdates, unrecoverable, reload };
}

const ready: VersionEvent = {
  type: 'VERSION_READY',
  currentVersion: { hash: 'old' },
  latestVersion: { hash: 'new' },
};

describe('UpdateNotice', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('stays hidden until a new version is ready', () => {
    const { fixture, el, versionUpdates } = setup();
    expect(el.textContent?.trim()).toBe('');
    versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'new' } });
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('');
    versionUpdates.next(ready);
    fixture.detectChanges();
    expect(el.textContent).toContain('A new version of Pinwall is ready.');
  });

  it('switches to the new version and reloads on Reload', async () => {
    const { fixture, el, versionUpdates, updates, reload } = setup();
    versionUpdates.next(ready);
    fixture.detectChanges();
    const button = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Reload'),
    )!;
    button.click();
    await fixture.whenStable();
    expect(updates.activateUpdate).toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });

  it('can be dismissed', () => {
    const { fixture, el, versionUpdates } = setup();
    versionUpdates.next(ready);
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button[aria-label^="Dismiss"]')!.click();
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('');
  });

  it('reloads when the saved copy cannot be recovered', () => {
    const { unrecoverable, reload } = setup();
    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'files gone' });
    expect(reload).toHaveBeenCalled();
  });

  it('checks again when the tab becomes visible', () => {
    const { updates } = setup();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(updates.checkForUpdate).toHaveBeenCalled();
  });

  it('does nothing without a service worker (dev mode)', () => {
    const { updates } = setup(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(updates.checkForUpdate).not.toHaveBeenCalled();
  });
});
