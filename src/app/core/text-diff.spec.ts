import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { diffText, transformIndex } from './text-diff';
import { positionAt, positionBetween } from './order';
import { isBoardId, isBoardKey, randomId } from './ids';

describe('diffText', () => {
  it('finds a single insert, delete or replace', () => {
    expect(diffText('abc', 'abc')).toBeNull();
    expect(diffText('abc', 'abXc')).toEqual({ index: 2, remove: 0, insert: 'X' });
    expect(diffText('abc', 'ac')).toEqual({ index: 1, remove: 1, insert: '' });
    expect(diffText('hello world', 'hello there')).toEqual({
      index: 6,
      remove: 5,
      insert: 'there',
    });
    expect(diffText('aaa', 'aaaa')).toEqual({ index: 3, remove: 0, insert: 'a' });
  });

  it('turns a typed string into the same Y.Text', () => {
    const text = new Y.Doc().getText();
    let value = '';
    for (const next of ['H', 'Hi', 'Hi!', 'Hey!', 'Hey there!', 'Hey']) {
      const change = diffText(value, next)!;
      text.delete(change.index, change.remove);
      text.insert(change.index, change.insert);
      value = next;
      expect(text.toString()).toBe(next);
    }
  });
});

describe('transformIndex', () => {
  it('moves the caret past remote text inserted before it', () => {
    expect(transformIndex([{ insert: 'abc' }], 5)).toBe(8);
    expect(transformIndex([{ retain: 2 }, { insert: 'xy' }], 5)).toBe(7);
  });

  it('leaves the caret alone for edits after it', () => {
    expect(transformIndex([{ retain: 9 }, { insert: 'xy' }], 5)).toBe(5);
    expect(transformIndex([{ retain: 6 }, { delete: 3 }], 5)).toBe(5);
  });

  it('pulls the caret back for deletes before it, clamping inside the deleted range', () => {
    expect(transformIndex([{ delete: 2 }], 5)).toBe(3);
    expect(transformIndex([{ retain: 3 }, { delete: 10 }], 5)).toBe(3);
  });
});

describe('ordering', () => {
  it('places items between, before and after', () => {
    expect(positionBetween(null, null)).toBe(1);
    expect(positionBetween(null, 4)).toBe(3);
    expect(positionBetween(4, null)).toBe(5);
    expect(positionBetween(1, 2)).toBe(1.5);
    expect(positionAt([1, 2, 3], 0)).toBe(0);
    expect(positionAt([1, 2, 3], 2)).toBe(2.5);
    expect(positionAt([1, 2, 3], 99)).toBe(4);
  });
});

describe('ids', () => {
  it('makes base58 ids of the right length', () => {
    const id = randomId(12);
    expect(isBoardId(id)).toBe(true);
    expect(isBoardKey(randomId(22))).toBe(true);
    expect(isBoardId('0OIl00000000')).toBe(false);
    expect(new Set(Array.from({ length: 200 }, () => randomId(12))).size).toBe(200);
  });
});
