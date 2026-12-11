import { Location } from '@angular/common';
import { inject } from '@angular/core';
import { NavigationError } from '@angular/router';

/** Browsers word a failed lazy-loaded chunk differently; these cover Chromium, Firefox and Safari. */
const STALE_CHUNK =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;

export function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return STALE_CHUNK.test(message);
}

/**
 * After a deploy, a tab that was already open still runs the old app, whose page chunks are
 * gone from the server: the next navigation fails and nothing happens on click. Load that
 * address fresh instead, once per address per tab so a real outage cannot loop.
 * Use with provideRouter(routes, withNavigationErrorHandler(reloadOnStaleChunk)).
 */
export function reloadOnStaleChunk(event: NavigationError): void {
  if (!isStaleChunkError(event.error)) return;
  const key = `stale-chunk-reload:${event.url}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    return; // no storage: better to show the error than risk a reload loop
  }
  location.assign(inject(Location).prepareExternalUrl(event.url));
}
