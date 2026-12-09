import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { BoardModel, seedSample } from '../core/board-model';
import { groupNotes } from './agents';
import { DemoClient } from './demo-client';
import { Runner } from './runner';

describe('demo model on the sample board', () => {
  it('groups the notes that share a theme, so the public demo shows something sensible', async () => {
    const model = new BoardModel(new Y.Doc());
    model.initialize('Sample', 'retro');
    seedSample(model, 'Sam');
    const result = await groupNotes(new Runner(new DemoClient(0)), model.view(''));
    expect(result.kind).toBe('groups');
    if (result.kind !== 'groups') return;
    const sets = result.groups.map((g) => [...g.notes].sort());
    expect(sets).toContainEqual(
      [
        'Great pairing sessions across time zones',
        'Pair on the flaky checkout test before Friday',
      ].sort(),
    );
    expect(sets).toContainEqual(
      [
        'Shipped the new sign-up flow a week early',
        'Write down how we deploy, step by step',
      ].sort(),
    );
  });
});
