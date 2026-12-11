import { describe, expect, it } from 'vitest';
import { isStaleChunkError } from './stale-chunk';

describe('isStaleChunkError', () => {
  it('recognises a missing lazy chunk in each browser', () => {
    expect(
      isStaleChunkError(
        new TypeError('Failed to fetch dynamically imported module: https://x/chunk-A.js'),
      ),
    ).toBe(true);
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module'))).toBe(
      true,
    );
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
  });

  it('ignores other navigation errors', () => {
    expect(isStaleChunkError(new Error('Cannot match any routes'))).toBe(false);
    expect(isStaleChunkError('NG04002')).toBe(false);
  });
});
