import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { PERSON_COLORS, ProfileService } from '../core/profile.service';

@Component({
  selector: 'app-profile-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="dialog" (submit)="save($event)">
      <h2 id="profile-title">How others see you</h2>
      <p>
        Shown next to your notes and on the boards you have open. No account; it stays on this
        device.
      </p>
      <label class="field">
        Display name
        <input
          class="input"
          name="name"
          maxlength="30"
          required
          autocomplete="nickname"
          [value]="name()"
          (input)="name.set($any($event.target).value)"
        />
      </label>
      <fieldset class="colors">
        <legend>Colour</legend>
        @for (c of colors; track c) {
          <label class="color">
            <input
              type="radio"
              name="color"
              [value]="c"
              [checked]="color() === c"
              (change)="color.set(c)"
            />
            <span class="chip" [style.background]="c"></span>
            <span class="visually-hidden">Colour {{ $index + 1 }}</span>
          </label>
        }
      </fieldset>
      <div class="dialog-actions">
        <button type="button" class="btn" (click)="ref.close()">Cancel</button>
        <button type="submit" class="btn primary" [disabled]="!name().trim()">Save</button>
      </div>
    </form>
  `,
  styles: `
    .colors {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
      margin: 1rem 0 0;
      padding: 0;
      border: 0;
    }
    legend {
      font-weight: 600;
      margin-bottom: 0.4rem;
    }
    .color {
      position: relative;
      cursor: pointer;
    }
    .color input {
      position: absolute;
      opacity: 0;
      inset: 0;
    }
    .chip {
      display: block;
      width: 36px;
      height: 36px;
      border: 2.5px solid var(--line);
      border-radius: 50%;
    }
    .color input:checked + .chip {
      box-shadow:
        0 0 0 3px var(--surface),
        0 0 0 6px var(--line);
    }
    .color input:focus-visible + .chip {
      outline: 3px solid var(--focus);
      outline-offset: 5px;
    }
  `,
})
export class ProfileDialog {
  protected readonly ref = inject(DialogRef);
  private readonly profiles = inject(ProfileService);
  protected readonly colors = PERSON_COLORS;
  protected readonly name = signal(this.profiles.profile().name);
  protected readonly color = signal(this.profiles.profile().color);

  save(event: Event): void {
    event.preventDefault();
    this.profiles.rename(this.name());
    this.profiles.recolor(this.color());
    this.ref.close();
  }
}
