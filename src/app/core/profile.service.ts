import { Injectable, signal } from '@angular/core';
import { randomId } from './ids';

/** Colours that mark people (avatars, "editing" rings). White text on each passes WCAG AA. */
export const PERSON_COLORS = ['#c2255c', '#1864ab', '#237a36', '#c2410c', '#6741d9', '#0b7285'];

const ADJECTIVES = [
  'Brave',
  'Calm',
  'Clever',
  'Curious',
  'Gentle',
  'Happy',
  'Lucky',
  'Quick',
  'Quiet',
  'Sunny',
  'Swift',
  'Witty',
];
const ANIMALS = [
  'Badger',
  'Crane',
  'Falcon',
  'Fox',
  'Heron',
  'Lynx',
  'Otter',
  'Owl',
  'Panda',
  'Puffin',
  'Seal',
  'Wren',
];

export interface Profile {
  /** Random id used for votes, so each person votes once per note. Never leaves the boards. */
  id: string;
  name: string;
  color: string;
}

const STORAGE_KEY = 'pinwall:profile';

/** Who you are on boards: a display name and colour, chosen at random and editable. No account. */
@Injectable({ providedIn: 'root' })
export class ProfileService {
  readonly profile = signal<Profile>(load());

  rename(name: string): void {
    const value = name.replace(/\s+/g, ' ').trim().slice(0, 30);
    if (value) this.save({ ...this.profile(), name: value });
  }

  recolor(color: string): void {
    if (PERSON_COLORS.includes(color)) this.save({ ...this.profile(), color });
  }

  private save(profile: Profile): void {
    this.profile.set(profile);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Storage unavailable: the profile lasts for this visit.
    }
  }
}

function load(): Profile {
  try {
    const saved = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? 'null',
    ) as Partial<Profile> | null;
    if (
      saved &&
      typeof saved.id === 'string' &&
      typeof saved.name === 'string' &&
      saved.name.trim() &&
      typeof saved.color === 'string' &&
      PERSON_COLORS.includes(saved.color)
    ) {
      return { id: saved.id.slice(0, 32), name: saved.name.slice(0, 30), color: saved.color };
    }
  } catch {
    // Fall through to a fresh profile.
  }
  const profile = {
    id: randomId(16),
    name: `${pick(ADJECTIVES)} ${pick(ANIMALS)}`,
    color: pick(PERSON_COLORS),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // See above.
  }
  return profile;
}

function pick<T>(list: readonly T[]): T {
  return list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];
}
