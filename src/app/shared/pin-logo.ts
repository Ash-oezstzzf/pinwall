import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-pin-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 64 64" width="34" height="34" aria-hidden="true" focusable="false">
      <rect
        x="10"
        y="14"
        width="44"
        height="42"
        rx="3"
        fill="var(--note-sun)"
        stroke="var(--note-line)"
        stroke-width="4"
        transform="rotate(-7 32 34)"
      />
      <path
        d="M20 34h22M20 43h14"
        stroke="var(--note-line)"
        stroke-width="4"
        stroke-linecap="round"
        transform="rotate(-7 32 34)"
      />
      <circle
        cx="32"
        cy="15"
        r="9"
        fill="var(--accent)"
        stroke="var(--note-line)"
        stroke-width="4"
      />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
  `,
})
export class PinLogo {}
