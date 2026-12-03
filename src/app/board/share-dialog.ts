import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';

export interface ShareData {
  url: string;
  p2p: boolean;
}

/** Closes with the new peer-to-peer setting, or undefined if it did not change. */
@Component({
  selector: 'app-share-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dialog share" role="dialog" aria-labelledby="share-title">
      <h2 id="share-title">Invite people to this board</h2>
      <p>
        Anyone with this link can see and edit the board. The part after
        <span class="mono">#</span> is the board's secret key: browsers never send it to a server,
        so only people you give the link to can read it.
      </p>
      <div class="link-row">
        <label class="visually-hidden" for="share-link">Board link</label>
        <input
          id="share-link"
          class="input mono"
          readonly
          [value]="data.url"
          (focus)="$any($event.target).select()"
        />
        <button type="button" class="btn primary" (click)="copy()">
          {{ copied() ? 'Copied ✓' : 'Copy link' }}
        </button>
      </div>
      <p class="status" role="status">{{ copied() ? 'Link copied to the clipboard.' : '' }}</p>

      <label class="toggle">
        <input type="checkbox" [checked]="p2p()" (change)="p2p.set($any($event.target).checked)" />
        <span>
          <strong>Sync with other devices (peer to peer)</strong>
          <span class="hint">
            Browsers find each other through public Nostr relays, then talk directly over encrypted
            WebRTC. The relays only see an encrypted handshake. Turn this off to keep the board in
            this browser's tabs.
          </span>
        </span>
      </label>

      <div class="dialog-actions">
        <button type="button" class="btn" (click)="close()">Done</button>
      </div>
    </div>
  `,
  styles: `
    .link-row {
      display: flex;
      gap: 0.5rem;
    }
    .link-row .input {
      flex: 1;
      min-width: 0;
      font-size: 0.82rem;
    }
    .status {
      min-height: 1.2em;
      margin: 0.4rem 0 0.6rem !important;
      font-size: 0.85rem;
    }
    .toggle {
      display: flex;
      gap: 0.7rem;
      align-items: flex-start;
      padding: 0.8rem;
      border: 2px solid var(--line);
      border-radius: var(--radius);
      background: var(--paper);
      cursor: pointer;
    }
    .toggle input {
      width: 20px;
      height: 20px;
      margin-top: 0.15rem;
      accent-color: var(--accent);
      flex: none;
    }
    .toggle strong {
      display: block;
    }
    .hint {
      display: block;
      margin-top: 0.25rem;
      color: var(--ink-soft);
      font-size: 0.88rem;
    }
    @media (max-width: 480px) {
      .link-row {
        flex-direction: column;
      }
    }
  `,
})
export class ShareDialog {
  private readonly ref = inject<DialogRef<boolean | undefined>>(DialogRef);
  protected readonly data = inject<ShareData>(DIALOG_DATA);
  protected readonly copied = signal(false);
  protected readonly p2p = signal(this.data.p2p);

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.data.url);
      this.copied.set(true);
    } catch {
      const input = document.getElementById('share-link') as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }
  }

  close(): void {
    this.ref.close(this.p2p() === this.data.p2p ? undefined : this.p2p());
  }
}
